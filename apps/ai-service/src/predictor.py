"""
Rubric Criterion ML Predictor (CPU 8GB Lightweight Inference).

Ưu tiên tải lazy mô hình Transformer đã lượng tử hóa ONNX INT8 (train trên Kaggle):
  - Biến môi trường RUBRIC_ONNX_DIR, hoặc các thư mục mặc định trong apps/ai-service/model/:
    rubric_xlmr_quantized / rubric_minilm_quantized / rubric_phobert_quantized
  - Áp dụng hiệu chuẩn nhiệt độ (Temperature Scaling) từ rubric_classifier_meta.json.
Nếu chưa có tệp ONNX INT8, tự động fallback về rubric_classifier.joblib (TF-IDF + Linear).
Chỉ dùng hỗ trợ gợi ý tiêu chí và giải thích cho cán bộ; không tự chốt điểm.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import unicodedata
from pathlib import Path
from typing import Any, Optional

import numpy as np

logger = logging.getLogger(__name__)

MODEL_DIR = Path(__file__).resolve().parents[1] / "model"
MODEL_PATH = MODEL_DIR / "rubric_classifier.joblib"
META_PATH = MODEL_DIR / "rubric_classifier_meta.json"
ONNX_CANDIDATE_DIRS = (
    MODEL_DIR / "rubric_xlmr_quantized",
    MODEL_DIR / "rubric_phobert_quantized",
    MODEL_DIR / "rubric_minilm_quantized",
)

ORDERED_LABELS: list[str] = [
    "KHONG_HOP_LE",
    "MUC_4",
    "MUC_5",
    "MUC_8",
    "MUC_9",
    "MUC_10",
    "MUC_12",
    "MUC_13",
    "MUC_14",
    "MUC_15",
    "MUC_16",
]

CRITERION_LABEL_TO_CODE: dict[str, Optional[str]] = {
    "MUC_4": "4",
    "MUC_5": "5",
    "MUC_8": "8",
    "MUC_9": "9",
    "MUC_10": "10",
    "MUC_12": "12",
    "MUC_13": "13",
    "MUC_14": "14",
    "MUC_15": "15",
    "MUC_16": "16",
    "KHONG_HOP_LE": None,
}

CRITERION_HUMAN_NAMES: dict[str, str] = {
    "MUC_4": "Mục 4 (CLB học thuật / NCKH / Khởi nghiệp)",
    "MUC_5": "Mục 5 (NCKH / Olympic / Cuộc thi học thuật)",
    "MUC_8": "Mục 8 (Giáo dục chính trị / Kỹ năng mềm / Nội quy)",
    "MUC_9": "Mục 9 (Văn hóa / Văn nghệ / Thể thao)",
    "MUC_10": "Mục 10 (Tuyên truyền / Phòng chống tội phạm / TNXH)",
    "MUC_12": "Mục 12 (Phục vụ cộng đồng / Tình nguyện / Hiến máu)",
    "MUC_13": "Mục 13 (Ban tổ chức / Cộng tác viên)",
    "MUC_14": "Mục 14 (Cán bộ lớp / Đoàn / Hội hoàn thành tốt nhiệm vụ)",
    "MUC_15": "Mục 15 (Cán bộ lớp / Đoàn / Hội xuất sắc được khen thưởng)",
    "MUC_16": "Mục 16 (Cán bộ đoàn thể được khen thưởng cấp Trường trở lên)",
    "KHONG_HOP_LE": "Không thuộc tiêu chí tính điểm ngoại khóa",
    "HOC_VU_TU_DONG": "Minh chứng liên quan đến học vụ tự động, không thể tự phân loại",
}

_EXTRACURRICULAR_OVERRIDE_RE = re.compile(
    r"(?:"
    r"nghien\s+cuu\s+khoa\s+hoc|\bnckh\b|olympic|cuoc\s+thi\s+hoc\s+thuat|dat\s+giai|"
    r"cau\s+lac\s+bo|\bclb\b|khoi\s+nghiep|doi\s+moi\s+sang\s+tao|"
    r"tinh\s+nguyen|hien\s+mau|van\s+nghe|the\s+thao|giai\s+chay|hoi\s+thao|"
    r"tuyen\s+truyen|sinh\s+hoat\s+cong\s+dan|ky\s+nang\s+mem|mua\s+he\s+xanh|tiep\s+suc\s+mua\s+thi|"
    r"ban\s+to\s+chuc|cong\s+tac\s+vien|can\s+bo\s+(?:lop|doan|hoi)|bi\s+thu|lop\s+truong|"
    r"ban\s+chap\s+hanh|cong\s+tac\s+doan|cong\s+tac\s+hoi|phong\s+trao\s+(?:thanh\s+nien|sinh\s+vien)|"
    r"sinh\s+vien\s+5\s+tot"
    r")",
    re.IGNORECASE,
)

_AUTO_ACADEMIC_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (
        re.compile(
            r"(?:thanh\s+tich\s+(?:hoc\s+tap|xuat\s+sac\s+trong\s+hoc\s+tap)|"
            r"ket\s+qua\s+hoc\s+tap|xep\s+loai\s+hoc\s+luc|hoc\s+luc\s+loai|"
            r"hoc\s+bong\s+khuyen\s+khich\s+hoc\s+tap|khen\s+thuong\s+hoc\s+tap|"
            r"sinh\s+vien\s+(?:gioi|xuat\s+sac)\s+nam\s+hoc|"
            r"bang\s+diem|diem\s+trung\s+binh\s+(?:chung|hoc\s+ky|tich\s+luy)|\bgpa\b)",
            re.IGNORECASE,
        ),
        "Giấy khen/bảng điểm kết quả học tập thuộc tiêu chí học vụ tự động (Mục 3).",
    ),
    (
        re.compile(
            r"(?:di\s+hoc\s+day\s+du|diem\s+danh\s+chuyen\s+can|xac\s+nhan\s+chuyen\s+can|"
            r"khong\s+vi\s+pham\s+(?:quy\s+che|ky\s+luat|noi\s+quy))",
            re.IGNORECASE,
        ),
        "Nội dung chuyên cần/kỷ luật thuộc tiêu chí học vụ tự động (Mục 1/7).",
    ),
)


def detect_auto_academic_evidence(ocr_text: str, activity_name: str = "") -> Optional[str]:
    """Phát hiện minh chứng thuộc nhóm học vụ tự động (học tập, bảng điểm, chuyên cần, kỷ luật) không do Model 1 phân loại."""
    raw = f"{activity_name or ''}\n{ocr_text or ''}".strip()
    if not raw:
        return None
    normalized = _normalize_vi_text(raw)
    if _EXTRACURRICULAR_OVERRIDE_RE.search(normalized):
        return None
    for pat, reason in _AUTO_ACADEMIC_PATTERNS:
        if pat.search(normalized):
            return reason
    return None

_LOCK = threading.Lock()
_BACKEND: Optional[str] = None  # "onnx" | "joblib" | None
_MODEL: Any = None
_ONNX_SESSION: Any = None
_ONNX_TOKENIZER: Any = None
_ONNX_LABELS: list[str] = []
_META: dict[str, Any] = {}
_LOAD_ATTEMPTED = False


def _normalize_vi_text(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip().lower()
    decomposed = unicodedata.normalize("NFD", cleaned)
    ascii_ver = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn").replace("đ", "d")
    return f"{cleaned} {ascii_ver}".strip()


def _resolve_onnx_model_file(directory: Path) -> Optional[Path]:
    for fname in ("model.onnx", "phobert_fp32.onnx", "model_quantized.onnx"):
        cand = directory / fname
        if cand.exists():
            return cand
    return None


def _resolve_onnx_dir() -> Optional[Path]:
    env_dir = os.environ.get("RUBRIC_ONNX_DIR", "").strip()
    if env_dir:
        p = Path(env_dir)
        if _resolve_onnx_model_file(p) is not None:
            return p
    for cand in ONNX_CANDIDATE_DIRS:
        if _resolve_onnx_model_file(cand) is not None:
            return cand
    return None


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=-1, keepdims=True)


def _ensure_loaded() -> tuple[Optional[str], dict[str, Any]]:
    global _BACKEND, _MODEL, _ONNX_SESSION, _ONNX_TOKENIZER, _ONNX_LABELS, _META, _LOAD_ATTEMPTED
    if _LOAD_ATTEMPTED:
        return _BACKEND, _META
    with _LOCK:
        if _LOAD_ATTEMPTED:
            return _BACKEND, _META
        _LOAD_ATTEMPTED = True

        # 1. Ưu tiên Transformer ONNX INT8 (tự train trên Kaggle)
        onnx_dir = _resolve_onnx_dir()
        if onnx_dir is not None:
            try:
                import onnxruntime as ort
                from transformers import AutoTokenizer

                sess_opts = ort.SessionOptions()
                sess_opts.intra_op_num_threads = max(1, min(4, os.cpu_count() or 2))
                sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                onnx_file = _resolve_onnx_model_file(onnx_dir)
                _ONNX_SESSION = ort.InferenceSession(
                    str(onnx_file),
                    sess_options=sess_opts,
                    providers=["CPUExecutionProvider"],
                )
                _ONNX_TOKENIZER = AutoTokenizer.from_pretrained(str(onnx_dir))
                onnx_meta = onnx_dir / "rubric_classifier_meta.json"
                if onnx_meta.exists():
                    _META = json.loads(onnx_meta.read_text(encoding="utf-8"))
                # Đọc chính xác ánh xạ id2label từ config.json của HuggingFace ONNX (tránh lệch thứ tự alphabet vs số)
                _ONNX_LABELS = []
                cfg_path = onnx_dir / "config.json"
                if cfg_path.exists():
                    cfg_data = json.loads(cfg_path.read_text(encoding="utf-8"))
                    id2label = cfg_data.get("id2label")
                    if isinstance(id2label, dict) and id2label:
                        _ONNX_LABELS = [str(id2label[str(i)]) for i in sorted(int(k) for k in id2label.keys())]
                if not _ONNX_LABELS:
                    _ONNX_LABELS = list(
                        _META.get("testMetrics", {}).get("confusion_matrix", {}).get("labels") or ORDERED_LABELS
                    )
                _BACKEND = "onnx"
                logger.info("Loaded Rubric Transformer ONNX INT8 from %s", onnx_dir)
                return _BACKEND, _META
            except Exception as exc:
                logger.warning("Không tải được ONNX INT8 tại %s (%s); fallback về joblib.", onnx_dir, exc)
                _ONNX_SESSION = None
                _ONNX_TOKENIZER = None

        # 2. Fallback về TF-IDF + Classifier (.joblib)
        if not MODEL_PATH.exists():
            return None, {}
        try:
            import joblib

            _MODEL = joblib.load(MODEL_PATH)
            if META_PATH.exists():
                _META = json.loads(META_PATH.read_text(encoding="utf-8"))
            _BACKEND = "joblib"
        except Exception as exc:
            logger.warning("Không tải được rubric_classifier.joblib: %s", exc)
            _MODEL = None
            _BACKEND = None
    return _BACKEND, _META


def is_rubric_model_available() -> bool:
    backend, _ = _ensure_loaded()
    return backend is not None


def _diacritic_ratio(text: str) -> float:
    letters = [ch for ch in str(text or "") if ch.isalpha()]
    if not letters:
        return 0.0
    accented = sum(1 for ch in letters if ord(ch) > 127)
    return accented / len(letters)


def _format_for_onnx(ocr_text: str, activity_name: str = "") -> str:
    """Đồng bộ định dạng chuỗi lúc chạy thật với định dạng huấn luyện Dataset v3."""
    raw = str(ocr_text or "").strip()
    act = str(activity_name or "").strip()
    if raw.startswith(("Hoạt động:", "Nội dung minh chứng:", "Quy chế", "Nội dung phản hồi", "Tin tức:")):
        if act and not raw.startswith("Hoạt động:"):
            return f"Hoạt động: {act}\n{raw}"
        return raw

    lines: list[str] = []
    for line in raw.splitlines():
        s = re.sub(r"\s+", " ", line).strip()
        if len(s) < 2:
            continue
        # Bỏ dòng nhiễu OCR lặp ký tự rác (vd: GGGGGGGG...)
        if len(s) >= 8 and len(set(s.replace(" ", ""))) <= 2:
            continue
        lines.append(s)

    joined = " | ".join(lines) if lines else raw
    if act and joined:
        return f"Hoạt động: {act}\nNội dung minh chứng: {joined}"
    if joined:
        return f"Nội dung minh chứng: {joined}"
    return act


def _predict_onnx(combined: str, meta: dict[str, Any]) -> tuple[list[str], list[float]]:
    enc = _ONNX_TOKENIZER(
        combined,
        return_tensors="np",
        truncation=True,
        padding=True,
        max_length=256,
    )
    input_names = {inp.name for inp in _ONNX_SESSION.get_inputs()}
    ort_inputs = {
        k: v.astype(np.int64)
        for k, v in enc.items()
        if k in input_names
    }
    logits = _ONNX_SESSION.run(None, ort_inputs)[0]
    temperature = float(meta.get("temperature") or 1.0)
    temperature = max(0.2, min(5.0, temperature))
    probs = _softmax(logits / temperature)[0]
    labels = _ONNX_LABELS or meta.get("testMetrics", {}).get("confusion_matrix", {}).get("labels") or ORDERED_LABELS
    return [str(lbl) for lbl in labels], [float(p) for p in probs]


def predict_rubric_criterion(ocr_text: str, activity_name: str = "") -> Optional[dict[str, Any]]:
    """Dự đoán tiêu chí Rubric DUT phù hợp nhất từ nội dung OCR + tên hoạt động."""
    raw_combined = f"{activity_name or ''}\n{ocr_text or ''}".strip()
    if not raw_combined:
        return None
    low_diacritic = _diacritic_ratio(raw_combined) < 0.03

    auto_academic_reason = detect_auto_academic_evidence(ocr_text, activity_name)
    if auto_academic_reason is not None:
        return {
            "predictedLabel": "HOC_VU_TU_DONG",
            "predictedCriterionCode": None,
            "predictedLabelName": CRITERION_HUMAN_NAMES["HOC_VU_TU_DONG"],
            "isAutoAcademic": True,
            "autoAcademicReason": auto_academic_reason,
            "confidence": 0.95,
            "topCandidates": [
                {
                    "label": "HOC_VU_TU_DONG",
                    "criterionCode": None,
                    "labelName": CRITERION_HUMAN_NAMES["HOC_VU_TU_DONG"],
                    "probability": 0.95,
                }
            ],
            "modelName": "auto_academic_guard",
            "modelVersion": "1.0.0",
            "inferenceBackend": "rule_guard",
            "lowDiacriticOcr": low_diacritic,
        }

    backend, meta = _ensure_loaded()
    if backend is None:
        return None
    try:
        if backend == "onnx":
            onnx_input = _format_for_onnx(ocr_text, activity_name)
            classes, probs = _predict_onnx(onnx_input, meta)
        else:
            normalized = _normalize_vi_text(raw_combined)
            probs = [float(p) for p in _MODEL.predict_proba([normalized])[0]]
            classes = [str(c) for c in _MODEL.classes_]
    except Exception as exc:
        logger.debug("Rubric ML prediction failed (%s): %s", backend, exc)
        return None

    ranked = sorted(zip(classes, probs), key=lambda item: float(item[1]), reverse=True)
    top_label, top_prob = ranked[0]
    top_candidates = [
        {
            "label": label,
            "criterionCode": CRITERION_LABEL_TO_CODE.get(label),
            "labelName": CRITERION_HUMAN_NAMES.get(label, label),
            "probability": round(float(prob), 4),
        }
        for label, prob in ranked[:3]
    ]
    return {
        "predictedLabel": top_label,
        "predictedCriterionCode": CRITERION_LABEL_TO_CODE.get(top_label),
        "predictedLabelName": CRITERION_HUMAN_NAMES.get(top_label, top_label),
        "confidence": round(float(top_prob), 4),
        "topCandidates": top_candidates,
        "modelName": meta.get("modelName", "tfidf_logreg"),
        "modelVersion": meta.get("modelVersion", "1.0.0"),
        "inferenceBackend": backend,
        "lowDiacriticOcr": low_diacritic,
    }
