"""
Local-First Vietnamese Document OCR Engine (CPU 8GB RAM Optimized).

Kiến trúc 2 giai đoạn nhẹ cho CPU:
1. Text Detection: RapidOCR (ONNX Runtime PP-OCRv4 Detector) — cắt vùng chữ tốt
   trên giấy khen nền hoa văn, khung màu và con dấu đỏ (~200-350 MB RAM).
2. Vietnamese Recognition: VietOCR (vgg_seq2seq trên CPU, greedy decode) — đọc
   chuẩn dấu tiếng Việt (à, á, ạ, đ, ậ...) trên từng dòng đã cắt.
3. Layout-Aware Reconstruction: sắp xếp các box theo (y_center, x_left) và gom
   cùng dòng để giữ nguyên cấu trúc nhãn-giá trị cho Lớp 4.

Tuân thủ D8/D9: chạy 100% nội bộ, không gửi ảnh hoặc PII ra API bên ngoài.
"""

from __future__ import annotations

import logging
import os
import re
import threading
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import numpy as np
from PIL import Image, ImageOps

try:
    import cv2
except ImportError:
    cv2 = None

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class OcrTextBox:
    text: str
    confidence: float
    bbox: tuple[int, int, int, int]  # (x1, y1, x2, y2) in original image coords


@dataclass(frozen=True)
class EngineOcrResult:
    text: str
    available: bool
    engine: str
    confidence: Optional[float] = None
    elapsed_ms: int = 0
    boxes: list[OcrTextBox] = field(default_factory=list)
    error: Optional[str] = None


_LOCK = threading.Lock()
# Giới hạn tối đa 1 lượt suy luận OCR đồng thời trên CPU 8GB để tránh nhân đôi RAM PyTorch.
_OCR_CONCURRENCY_SEMAPHORE = threading.Semaphore(int(os.getenv("MAX_CONCURRENT_OCR", "1")))
_RAPIDOCR_INSTANCE: Any = None
_RAPIDOCR_ERROR: Optional[str] = None
_VIETOCR_INSTANCE: Any = None
_VIETOCR_ERROR: Optional[str] = None


def is_rapidocr_installed() -> bool:
    try:
        import rapidocr_onnxruntime  # noqa: F401

        return True
    except ImportError:
        return False


def is_vietocr_installed() -> bool:
    try:
        import vietocr  # noqa: F401

        return True
    except ImportError:
        return False


def _get_rapidocr() -> tuple[Any, Optional[str]]:
    global _RAPIDOCR_INSTANCE, _RAPIDOCR_ERROR
    if _RAPIDOCR_INSTANCE is not None or _RAPIDOCR_ERROR is not None:
        return _RAPIDOCR_INSTANCE, _RAPIDOCR_ERROR
    with _LOCK:
        if _RAPIDOCR_INSTANCE is not None or _RAPIDOCR_ERROR is not None:
            return _RAPIDOCR_INSTANCE, _RAPIDOCR_ERROR
        try:
            from rapidocr_onnxruntime import RapidOCR

            _RAPIDOCR_INSTANCE = RapidOCR()
        except Exception as exc:
            _RAPIDOCR_ERROR = f"Không khởi tạo được RapidOCR ONNX: {exc}"
            logger.warning(_RAPIDOCR_ERROR)
    return _RAPIDOCR_INSTANCE, _RAPIDOCR_ERROR


def _get_vietocr() -> tuple[Any, Optional[str]]:
    global _VIETOCR_INSTANCE, _VIETOCR_ERROR
    if _VIETOCR_INSTANCE is not None or _VIETOCR_ERROR is not None:
        return _VIETOCR_INSTANCE, _VIETOCR_ERROR
    with _LOCK:
        if _VIETOCR_INSTANCE is not None or _VIETOCR_ERROR is not None:
            return _VIETOCR_INSTANCE, _VIETOCR_ERROR
        try:
            from vietocr.tool.config import Cfg
            from vietocr.tool.predictor import Predictor

            model_name = os.getenv("VIETOCR_MODEL", "vgg_seq2seq")
            model_dir = Path(__file__).resolve().parents[1] / "model"
            local_cfg = model_dir / f"vietocr_{model_name}.yml"
            local_weights = model_dir / f"vietocr_{model_name}.pth"
            if local_cfg.exists():
                config = Cfg.load_config_from_file(str(local_cfg))
            else:
                config = Cfg.load_config_from_name(model_name)
            if local_weights.exists():
                config["weights"] = str(local_weights)
            config["device"] = "cpu"
            # Tắt beamsearch để nhanh gấp 3-4 lần trên CPU 8GB mà vẫn giữ độ chính xác cao.
            config["predictor"]["beamsearch"] = False
            config["cnn"]["pretrained"] = False
            _VIETOCR_INSTANCE = Predictor(config)
        except Exception as exc:
            _VIETOCR_ERROR = f"Không khởi tạo được VietOCR: {exc}"
            logger.warning(_VIETOCR_ERROR)
    return _VIETOCR_INSTANCE, _VIETOCR_ERROR


def _poly_to_bbox(poly: Any) -> tuple[int, int, int, int]:
    xs = [float(pt[0]) for pt in poly]
    ys = [float(pt[1]) for pt in poly]
    return int(round(min(xs))), int(round(min(ys))), int(round(max(xs))), int(round(max(ys)))


def reconstruct_layout_lines(boxes: list[OcrTextBox]) -> str:
    """Sắp xếp các box theo hàng ngang (y_center) và từ trái sang phải (x1)."""
    if not boxes:
        return ""
    enriched = []
    for box in boxes:
        x1, y1, x2, y2 = box.bbox
        height = max(1, y2 - y1)
        y_center = (y1 + y2) / 2.0
        enriched.append((y_center, x1, height, box))
    enriched.sort(key=lambda item: (item[0], item[1]))

    rows: list[list[tuple[float, int, int, OcrTextBox]]] = []
    for item in enriched:
        y_center, _x1, height, _box = item
        if not rows:
            rows.append([item])
            continue
        last_row = rows[-1]
        row_y = sum(entry[0] for entry in last_row) / len(last_row)
        row_h = min(min(entry[2] for entry in last_row), height)
        if abs(y_center - row_y) <= max(8.0, 0.55 * row_h):
            last_row.append(item)
        else:
            rows.append([item])

    lines: list[str] = []
    for row in rows:
        row.sort(key=lambda entry: entry[1])
        parts = [entry[3].text.strip() for entry in row if entry[3].text.strip()]
        if parts:
            lines.append("  ".join(parts))
    return "\n".join(lines).strip()


def _crop_with_padding(
    image: Image.Image,
    bbox: tuple[int, int, int, int],
    pad_x: int = 4,
    pad_y: int = 3,
) -> Image.Image:
    w, h = image.size
    x1, y1, x2, y2 = bbox
    cx1 = max(0, x1 - pad_x)
    cy1 = max(0, y1 - pad_y)
    cx2 = min(w, x2 + pad_x)
    cy2 = min(h, y2 + pad_y)
    if cx2 <= cx1:
        cx2 = min(w, cx1 + 1)
    if cy2 <= cy1:
        cy2 = min(h, cy1 + 1)
    return image.crop((cx1, cy1, cx2, cy2))


def _is_mostly_vertical_boxes(raw_result: list[Any], viet_mode: bool) -> bool:
    """Phát hiện ảnh bị xoay ngang 90/270 độ dựa trên tỷ lệ bounding box chữ."""
    if not raw_result or len(raw_result) < 3:
        return False
    vertical_count = 0
    total_checked = 0
    for item in raw_result:
        poly = item if viet_mode else (item[0] if isinstance(item, (list, tuple)) and len(item) >= 1 else None)
        if poly is None:
            continue
        x1, y1, x2, y2 = _poly_to_bbox(poly)
        w = max(1, x2 - x1)
        h = max(1, y2 - y1)
        if w * h < 120:
            continue
        total_checked += 1
        if h > w * 1.15:
            vertical_count += 1
    return total_checked >= 3 and (vertical_count / total_checked) >= 0.55


def _clean_ocr_text_line(text: str) -> str:
    cleaned = unicodedata.normalize("NFC", str(text or "")).strip()
    # Bỏ dấu ? / ~ / | lạc ở đầu chữ do viền khung hoặc con dấu đỏ bị nhận nhầm
    cleaned = re.sub(r"(?:^|\s)[?~|]+(?=[A-Za-zÀ-ỹĐđ])", lambda m: " " if m.group(0).startswith(" ") else "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _enhance_image_for_detection(image: Image.Image) -> Image.Image:
    """Tăng tương phản cục bộ (CLAHE) để RapidOCR cắt box chữ rõ trên nền hoa văn / thiếu sáng."""
    if cv2 is None:
        return image
    try:
        rgb = np.asarray(image)
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        l_enh = clahe.apply(l_ch)
        merged = cv2.merge((l_enh, a_ch, b_ch))
        return Image.fromarray(cv2.cvtColor(merged, cv2.COLOR_LAB2RGB), mode="RGB")
    except Exception:
        return image


def _suppress_red_stamp_crop(crop: Image.Image) -> Image.Image:
    """Làm mờ mực con dấu đỏ và tăng tương phản chữ đen cho các dòng OCR yếu."""
    if cv2 is None:
        return crop
    try:
        rgb = np.asarray(crop.convert("RGB"))
        r = rgb[:, :, 0].astype(np.int16)
        g = rgb[:, :, 1].astype(np.int16)
        b = rgb[:, :, 2].astype(np.int16)
        # Mực đỏ có R vượt trội so với G và B -> kéo sáng lên gần nền trắng bằng kênh R
        red_mask = (r - g > 35) & (r - b > 35) & (r > 90)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        gray[red_mask] = np.clip(r[red_mask] + 35, 0, 255).astype(np.uint8)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(4, 4))
        enhanced = clahe.apply(gray)
        return Image.fromarray(enhanced, mode="L").convert("RGB")
    except Exception:
        return crop


def _run_ocr_on_normalized(
    normalized: Image.Image,
    rapid_engine: Any,
    viet_predictor: Any,
    actual_engine: str,
    max_side: int,
) -> tuple[list[OcrTextBox], list[float], Optional[str]]:
    orig_w, orig_h = normalized.size
    scale = 1.0
    det_base = _enhance_image_for_detection(normalized)
    work_img = det_base
    longest = max(orig_w, orig_h)
    if longest > max_side:
        scale = max_side / float(longest)
        work_img = det_base.resize(
            (max(1, round(orig_w * scale)), max(1, round(orig_h * scale))),
            Image.Resampling.LANCZOS,
        )
    elif longest < 950:
        scale = min(1150.0 / float(max(1, longest)), 1.8)
        work_img = det_base.resize(
            (max(1, round(orig_w * scale)), max(1, round(orig_h * scale))),
            Image.Resampling.LANCZOS,
        )

    np_img = np.asarray(work_img)
    with _OCR_CONCURRENCY_SEMAPHORE:
        if viet_predictor is not None:
            raw_result, _elapse = rapid_engine(np_img, use_det=True, use_cls=False, use_rec=False)
        else:
            raw_result, _elapse = rapid_engine(np_img)

        if not raw_result:
            return [], [], "OCR đã chạy nhưng không phát hiện vùng chữ rõ ràng trên ảnh."

        inv_scale = 1.0 / scale
        boxes: list[OcrTextBox] = []
        confidences: list[float] = []

        if viet_predictor is not None:
            valid_bboxes: list[tuple[int, int, int, int]] = []
            crops: list[Image.Image] = []
            for poly in raw_result:
                if poly is None:
                    continue
                wx1, wy1, wx2, wy2 = _poly_to_bbox(poly)
                ox1 = max(0, int(round(wx1 * inv_scale)))
                oy1 = max(0, int(round(wy1 * inv_scale)))
                ox2 = min(orig_w, int(round(wx2 * inv_scale)))
                oy2 = min(orig_h, int(round(wy2 * inv_scale)))
                if ox2 - ox1 < 4 or oy2 - oy1 < 4:
                    continue
                valid_bboxes.append((ox1, oy1, ox2, oy2))
                crops.append(_crop_with_padding(normalized, (ox1, oy1, ox2, oy2), pad_x=5, pad_y=3))

            if crops:
                try:
                    batch_res = viet_predictor.predict_batch(crops, return_prob=True)
                    texts_out, probs_out = list(batch_res[0]), list(batch_res[1])
                except Exception as exc:
                    logger.debug("VietOCR predict_batch failed, fallback to per-crop: %s", exc)
                    texts_out, probs_out = [], []
                    for crop in crops:
                        try:
                            t, p = viet_predictor.predict(crop, return_prob=True)
                            texts_out.append(t)
                            probs_out.append(p)
                        except Exception:
                            texts_out.append("")
                            probs_out.append(0.0)

                # Đọc lại riêng các dòng yếu (< 72%) bằng ảnh khử dấu đỏ + padding rộng hơn
                weak_indices = [
                    idx
                    for idx, (raw_t, raw_p) in enumerate(zip(texts_out, probs_out))
                    if not str(raw_t or "").strip()
                    or ((float(raw_p) * 100.0 if float(raw_p or 0) <= 1.0 else float(raw_p or 0)) < 72.0)
                ]
                if weak_indices and cv2 is not None:
                    retry_crops = [
                        _suppress_red_stamp_crop(
                            _crop_with_padding(normalized, valid_bboxes[idx], pad_x=8, pad_y=5)
                        )
                        for idx in weak_indices
                    ]
                    try:
                        r_texts, r_probs = viet_predictor.predict_batch(retry_crops, return_prob=True)
                        for idx, rt, rp in zip(weak_indices, r_texts, r_probs):
                            old_p = float(probs_out[idx] or 0.0)
                            old_pct = old_p * 100.0 if old_p <= 1.0 else old_p
                            new_p = float(rp or 0.0)
                            new_pct = new_p * 100.0 if new_p <= 1.0 else new_p
                            if str(rt or "").strip() and (
                                not str(texts_out[idx] or "").strip() or new_pct > old_pct + 2.5
                            ):
                                texts_out[idx] = rt
                                probs_out[idx] = rp
                    except Exception:
                        pass

                for bbox, raw_t, raw_p in zip(valid_bboxes, texts_out, probs_out):
                    final_text = _clean_ocr_text_line(str(raw_t or ""))
                    if not final_text:
                        continue
                    prob_val = float(raw_p) if raw_p is not None else 0.85
                    conf_pct = round(prob_val * 100.0, 1) if prob_val <= 1.0 else round(prob_val, 1)
                    boxes.append(OcrTextBox(text=final_text, confidence=conf_pct, bbox=bbox))
                    confidences.append(conf_pct)
        else:
            for item in raw_result:
                if not item or len(item) < 3:
                    continue
                poly, rapid_text, rapid_conf = item[0], _clean_ocr_text_line(str(item[1] or "")), float(item[2] or 0.0)
                wx1, wy1, wx2, wy2 = _poly_to_bbox(poly)
                ox1 = max(0, int(round(wx1 * inv_scale)))
                oy1 = max(0, int(round(wy1 * inv_scale)))
                ox2 = min(orig_w, int(round(wx2 * inv_scale)))
                oy2 = min(orig_h, int(round(wy2 * inv_scale)))
                if ox2 - ox1 < 4 or oy2 - oy1 < 4 or not rapid_text:
                    continue
                conf_pct = round(rapid_conf * 100.0, 1) if rapid_conf <= 1.0 else round(rapid_conf, 1)
                boxes.append(OcrTextBox(text=rapid_text, confidence=conf_pct, bbox=(ox1, oy1, ox2, oy2)))
                confidences.append(conf_pct)

    return boxes, confidences, None


def recognize_pil_image(
    image: Image.Image,
    mode: str = "rapidocr_vietocr",
    max_side: int = 1600,
) -> EngineOcrResult:
    """
    Chạy OCR local trên 1 ảnh PIL (có tự phát hiện ảnh xoay ngang 90/270 độ để xoay lại).
    mode:
      - 'rapidocr_vietocr': PP-OCRv4 Det (ONNX) + VietOCR (vgg_seq2seq)
      - 'rapidocr': PP-OCRv4 Det + Rec (ONNX thuần, siêu nhẹ ~250MB RAM)
    """
    started = time.perf_counter()
    normalized = ImageOps.exif_transpose(image).convert("RGB")

    rapid_engine, rapid_err = _get_rapidocr()
    if rapid_engine is None:
        return EngineOcrResult(
            text="",
            available=False,
            engine=mode,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
            error=rapid_err or "RapidOCR chưa khả dụng.",
        )

    use_vietocr = mode == "rapidocr_vietocr"
    viet_predictor = None
    actual_engine = "rapidocr"
    if use_vietocr:
        viet_predictor, _viet_err = _get_vietocr()
        if viet_predictor is not None:
            actual_engine = "rapidocr_vietocr"

    try:
        boxes, confidences, det_err = _run_ocr_on_normalized(
            normalized, rapid_engine, viet_predictor, actual_engine, max_side
        )
    except Exception as exc:
        return EngineOcrResult(
            text="",
            available=False,
            engine=actual_engine,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
            error=f"RapidOCR xử lý thất bại: {exc}",
        )

    # Nếu ảnh bị xoay ngang (đa số box có chiều cao > chiều rộng) hoặc đọc rất kém -> thử xoay 90° & 270°
    best_mean = (sum(confidences) / len(confidences)) if confidences else 0.0
    vertical_ratio = (
        sum(1 for b in boxes if (b.bbox[3] - b.bbox[1]) > (b.bbox[2] - b.bbox[0]) * 1.15) / len(boxes)
        if boxes
        else 0.0
    )
    if (vertical_ratio >= 0.45) or (len(boxes) >= 3 and best_mean < 52.0):
        for angle in (90, 270):
            try:
                rotated = normalized.rotate(angle, expand=True)
                r_boxes, r_confs, _ = _run_ocr_on_normalized(
                    rotated, rapid_engine, viet_predictor, actual_engine, max_side
                )
                r_mean = (sum(r_confs) / len(r_confs)) if r_confs else 0.0
                r_vert = (
                    sum(1 for b in r_boxes if (b.bbox[3] - b.bbox[1]) > (b.bbox[2] - b.bbox[0]) * 1.15) / len(r_boxes)
                    if r_boxes
                    else 1.0
                )
                # Ưu tiên góc xoay có box nằm ngang rõ ràng và confidence cao hơn đáng kể
                if r_boxes and (
                    (r_vert < vertical_ratio - 0.15 and r_mean >= best_mean - 5.0)
                    or r_mean > best_mean + 8.0
                ):
                    boxes, confidences, det_err = r_boxes, r_confs, None
                    best_mean = r_mean
                    vertical_ratio = r_vert
            except Exception:
                continue

    if not boxes:
        return EngineOcrResult(
            text="",
            available=True,
            engine=actual_engine,
            confidence=0.0,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
            boxes=[],
            error=det_err or "OCR đã chạy nhưng không phát hiện vùng chữ rõ ràng trên ảnh.",
        )

    reconstructed = reconstruct_layout_lines(boxes)
    mean_conf = round(sum(confidences) / len(confidences), 1) if confidences else None
    elapsed_ms = int((time.perf_counter() - started) * 1000)

    return EngineOcrResult(
        text=reconstructed,
        available=True,
        engine=actual_engine,
        confidence=mean_conf,
        elapsed_ms=elapsed_ms,
        boxes=boxes,
        error=None if reconstructed else "OCR đã chạy nhưng không đọc được văn bản rõ ràng.",
    )
