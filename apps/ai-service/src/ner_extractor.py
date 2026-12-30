"""
Model NER Hiểu Ngữ Cảnh Offline (Hướng 2) cho trích xuất thực thể từ văn bản OCR chứng chỉ:
- Tự động nạp trọng số ONNX INT8 (`apps/ai-service/model/ner_certificate_quantized/model_quantized.onnx`)
  hoặc fallback sang PyTorch safetensors nếu có trong cùng thư mục.
- Nếu chưa cài trọng số NER (chưa train xong trên Kaggle), trả `None` êm ái để
  `OcrExtractorService` chạy tiếp bằng bộ Regex dự phòng — 100% tương thích ngược.
- Chạy 100% offline trên CPU (~30–50ms/chứng chỉ), KHÔNG gửi bất kỳ PII nào ra ngoài.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any, Optional

import numpy as np

logger = logging.getLogger(__name__)

TOKEN_RE = re.compile(r"\w+(?:[./\-]\w+)*|[^\w\s]", re.UNICODE)

DEFAULT_MODEL_DIR = Path(__file__).resolve().parent.parent / "model" / "ner_certificate_quantized"


class CertificateNerExtractor:
    """Bộ trích xuất thực thể ngữ cảnh (PERSON, EVENT, ORG, DATE, ROLE) chạy 100% offline."""

    _loaded: bool = False
    _backend: Optional[str] = None  # "onnx" | "torch" | None
    _ort_session: Any = None
    _torch_model: Any = None
    _tokenizer: Any = None
    _id2label: dict[int, str] = {}
    _max_len: int = 256
    _input_names: set[str] = set()

    @classmethod
    def _ensure_loaded(cls, model_dir: Path = DEFAULT_MODEL_DIR) -> bool:
        if cls._loaded:
            return cls._backend is not None
        cls._loaded = True

        if not model_dir.exists():
            return False

        config_path = model_dir / "config.json"
        if not config_path.exists():
            return False

        try:
            cfg = json.loads(config_path.read_text(encoding="utf-8"))
            raw_id2label = cfg.get("id2label") or {}
            cls._id2label = {int(k): str(v) for k, v in raw_id2label.items()}
            meta_path = model_dir / "ner_meta.json"
            if meta_path.exists():
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                cls._max_len = int(meta.get("maxLength") or 256)
        except Exception as err:
            logger.warning("Không đọc được config NER tại %s: %s", model_dir, err)
            return False

        # Nạp tokenizer offline (HuggingFace fast tokenizer)
        try:
            from transformers import AutoTokenizer

            cls._tokenizer = AutoTokenizer.from_pretrained(str(model_dir), local_files_only=True, use_fast=True)
        except Exception as err:
            logger.warning("Không nạp được tokenizer NER tại %s: %s", model_dir, err)
            return False

        # Ưu tiên 1: ONNX INT8 / FP32 (nhanh nhất trên CPU, ~30-50ms)
        onnx_candidates = [model_dir / "model_quantized.onnx", model_dir / "model.onnx"]
        onnx_file = next((p for p in onnx_candidates if p.exists()), None)
        if onnx_file is not None:
            try:
                import onnxruntime as ort

                sess_opts = ort.SessionOptions()
                sess_opts.intra_op_num_threads = 2
                cls._ort_session = ort.InferenceSession(
                    str(onnx_file), sess_options=sess_opts, providers=["CPUExecutionProvider"]
                )
                cls._input_names = {inp.name for inp in cls._ort_session.get_inputs()}
                cls._backend = "onnx"
                logger.info("Đã nạp Model NER ONNX offline: %s", onnx_file.name)
                return True
            except Exception as err:
                logger.warning("Lỗi nạp NER ONNX (%s), thử fallback PyTorch: %s", onnx_file.name, err)

        # Ưu tiên 2: PyTorch checkpoint (model.safetensors / pytorch_model.bin)
        if (model_dir / "model.safetensors").exists() or (model_dir / "pytorch_model.bin").exists():
            try:
                import torch
                from transformers import AutoModelForTokenClassification

                cls._torch_model = AutoModelForTokenClassification.from_pretrained(
                    str(model_dir), local_files_only=True
                ).eval()
                cls._backend = "torch"
                logger.info("Đã nạp Model NER PyTorch offline tại %s", model_dir)
                return True
            except Exception as err:
                logger.warning("Không nạp được NER PyTorch tại %s: %s", model_dir, err)

        return False

    @classmethod
    def is_available(cls) -> bool:
        return cls._ensure_loaded()

    @classmethod
    def extract_entities(cls, raw_text: str) -> Optional[dict[str, str]]:
        """Trả về dict thực thể chính xác nhất theo ngữ cảnh: {person, event, organizer, date_text, role}."""
        if not raw_text or len(raw_text.strip()) < 10:
            return None
        if not cls._ensure_loaded():
            return None

        matches = list(TOKEN_RE.finditer(raw_text))
        if not matches:
            return None
        tokens = [m.group(0) for m in matches]
        char_spans = [(m.start(), m.end()) for m in matches]

        try:
            enc = cls._tokenizer(
                tokens,
                is_split_into_words=True,
                truncation=True,
                max_length=cls._max_len,
                return_tensors="np",
            )
            word_ids = enc.word_ids(batch_index=0)

            if cls._backend == "onnx":
                feeds = {}
                if "input_ids" in cls._input_names:
                    feeds["input_ids"] = enc["input_ids"].astype(np.int64)
                if "attention_mask" in cls._input_names:
                    feeds["attention_mask"] = enc["attention_mask"].astype(np.int64)
                if "token_type_ids" in cls._input_names and "token_type_ids" in enc:
                    feeds["token_type_ids"] = enc["token_type_ids"].astype(np.int64)
                logits = cls._ort_session.run(None, feeds)[0][0]
            else:
                import torch

                with torch.no_grad():
                    t_ids = torch.tensor(enc["input_ids"], dtype=torch.long)
                    t_mask = torch.tensor(enc["attention_mask"], dtype=torch.long)
                    logits = cls._torch_model(input_ids=t_ids, attention_mask=t_mask).logits[0].cpu().numpy()

            # Softmax để lấy độ tin cậy trung bình của từng span thực thể
            shifted = logits - np.max(logits, axis=-1, keepdims=True)
            exp_l = np.exp(shifted)
            probs = exp_l / np.sum(exp_l, axis=-1, keepdims=True)
            pred_ids = np.argmax(probs, axis=-1)
            pred_confs = np.max(probs, axis=-1)
        except Exception as err:
            logger.warning("Suy luận Model NER gặp lỗi, fallback Regex: %s", err)
            return None

        # Gộp subword đầu tiên về word-level BIO
        word_tags: list[str] = ["O"] * len(tokens)
        word_confs: list[float] = [0.0] * len(tokens)
        seen_wids: set[int] = set()
        for tok_idx, wid in enumerate(word_ids):
            if wid is None or wid in seen_wids or wid >= len(tokens):
                continue
            seen_wids.add(wid)
            word_tags[wid] = cls._id2label.get(int(pred_ids[tok_idx]), "O")
            word_confs[wid] = float(pred_confs[tok_idx])

        # Giải mã span liên tục (lấy thẳng lát cắt văn bản gốc để bảo toàn dấu câu & khoảng trắng chuẩn!)
        grouped: dict[str, list[tuple[float, str]]] = {}
        cur_type: Optional[str] = None
        cur_start = -1
        cur_confs: list[float] = []

        def _flush(end_idx: int) -> None:
            nonlocal cur_type, cur_start, cur_confs
            if cur_type is not None and cur_start >= 0 and end_idx > cur_start:
                c_start = char_spans[cur_start][0]
                c_end = char_spans[end_idx - 1][1]
                val = re.sub(r"\s+", " ", raw_text[c_start:c_end]).strip(" :.-—\"'“”")
                avg_conf = sum(cur_confs) / max(1, len(cur_confs))
                if val and avg_conf >= 0.55:
                    grouped.setdefault(cur_type, []).append((avg_conf, val))
            cur_type, cur_start, cur_confs = None, -1, []

        for idx, tag in enumerate(word_tags):
            if tag.startswith("B-"):
                _flush(idx)
                cur_type = tag[2:]
                cur_start = idx
                cur_confs = [word_confs[idx]]
            elif tag.startswith("I-") and cur_type == tag[2:]:
                cur_confs.append(word_confs[idx])
            else:
                _flush(idx)
        _flush(len(word_tags))

        def _pick_best(key: str, min_len: int = 3) -> Optional[str]:
            cands = [(conf, val) for conf, val in grouped.get(key, []) if len(val) >= min_len]
            if not cands:
                return None
            # Ưu tiên thực thể có độ tin cậy cao nhất (kèm ưu tiên độ dài hợp lý khi conf ngang nhau)
            cands.sort(key=lambda x: (round(x[0], 2), len(x[1])), reverse=True)
            return cands[0][1]

        out: dict[str, Any] = {}
        person_cands = [val for _c, val in sorted(grouped.get("PERSON", []), key=lambda x: (round(x[0], 2), len(x[1])), reverse=True) if len(val) >= 4]
        if person_cands:
            out["person"] = person_cands[0]
            out["persons"] = list(dict.fromkeys(person_cands))
        if ev := _pick_best("EVENT", 5):
            out["event"] = ev
        if org := _pick_best("ORG", 4):
            out["organizer"] = org
        if dt := _pick_best("DATE", 6):
            out["date_text"] = dt
        if role := _pick_best("ROLE", 4):
            out["role"] = role
        return out or None
