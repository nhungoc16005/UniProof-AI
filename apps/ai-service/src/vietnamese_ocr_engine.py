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


def _crop_polygon_aligned(
    image: Image.Image,
    poly: Any,
    inv_scale: float,
    orig_w: int,
    orig_h: int,
    pad_x: int = 5,
    pad_y: int = 3,
) -> Image.Image:
    """Cắt vùng chữ theo đa giác 4 điểm; nếu dòng chữ nghiêng >= 2°, nắn phẳng về ngang bằng warpPerspective."""
    wx1, wy1, wx2, wy2 = _poly_to_bbox(poly)
    bbox = (
        max(0, int(round(wx1 * inv_scale))),
        max(0, int(round(wy1 * inv_scale))),
        min(orig_w, int(round(wx2 * inv_scale))),
        min(orig_h, int(round(wy2 * inv_scale))),
    )
    if cv2 is None:
        return _crop_with_padding(image, bbox, pad_x=pad_x, pad_y=pad_y)
    try:
        pts = np.asarray(poly, dtype=np.float32).reshape(-1, 2) * float(inv_scale)
        if pts.shape[0] != 4:
            return _crop_with_padding(image, bbox, pad_x=pad_x, pad_y=pad_y)
        dx = float(pts[1, 0] - pts[0, 0])
        dy = float(pts[1, 1] - pts[0, 1])
        angle_deg = abs(float(np.degrees(np.arctan2(dy, dx))))
        if angle_deg < 2.0 or angle_deg > 75.0:
            return _crop_with_padding(image, bbox, pad_x=pad_x, pad_y=pad_y)

        width_top = float(np.linalg.norm(pts[1] - pts[0]))
        width_bot = float(np.linalg.norm(pts[2] - pts[3]))
        height_left = float(np.linalg.norm(pts[3] - pts[0]))
        height_right = float(np.linalg.norm(pts[2] - pts[1]))
        out_w = max(8, int(round(max(width_top, width_bot))))
        out_h = max(8, int(round(max(height_left, height_right))))
        if out_w > 2400 or out_h > 600:
            return _crop_with_padding(image, bbox, pad_x=pad_x, pad_y=pad_y)

        # Mở rộng nhẹ 4 đỉnh theo hướng cạnh để tránh cắt mất dấu tiếng Việt
        dst = np.array(
            [
                [pad_x, pad_y],
                [out_w + pad_x - 1, pad_y],
                [out_w + pad_x - 1, out_h + pad_y - 1],
                [pad_x, out_h + pad_y - 1],
            ],
            dtype=np.float32,
        )
        matrix = cv2.getPerspectiveTransform(pts, dst)
        rgb = np.asarray(image.convert("RGB"))
        warped = cv2.warpPerspective(
            rgb,
            matrix,
            (out_w + 2 * pad_x, out_h + 2 * pad_y),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_REPLICATE,
        )
        return Image.fromarray(warped, mode="RGB")
    except Exception:
        return _crop_with_padding(image, bbox, pad_x=pad_x, pad_y=pad_y)


def _estimate_page_skew_deg(raw_polys: Any) -> float:
    """Ước lượng góc nghiêng tinh (-45°..+45°) của cả trang từ các đa giác dòng chữ RapidOCR."""
    angles: list[float] = []
    if not raw_polys:
        return 0.0
    for item in raw_polys:
        poly = item[0] if isinstance(item, (list, tuple)) and len(item) >= 3 and isinstance(item[1], str) else item
        if poly is None:
            continue
        try:
            pts = np.asarray(poly, dtype=np.float32).reshape(-1, 2)
            if pts.shape[0] != 4:
                continue
            w = float(np.linalg.norm(pts[1] - pts[0]))
            h = float(np.linalg.norm(pts[3] - pts[0]))
            if max(w, h) < 25.0 or (max(w, h) / max(1.0, min(w, h))) < 1.6:
                continue
            if w >= h:
                dx, dy = float(pts[1, 0] - pts[0, 0]), float(pts[1, 1] - pts[0, 1])
            else:
                dx, dy = float(pts[3, 0] - pts[0, 0]), float(pts[3, 1] - pts[0, 1])
            deg = float(np.degrees(np.arctan2(dy, dx)))
            # Quy về [-45, +45] độ so với trục ngang/dọc gần nhất
            while deg > 45.0:
                deg -= 90.0
            while deg < -45.0:
                deg += 90.0
            angles.append(deg)
        except Exception:
            continue
    if len(angles) < 3:
        return 0.0
    return float(np.median(angles))


def _rotate_pil_clean(image: Image.Image, angle_ccw: float) -> Image.Image:
    """Xoay ảnh theo góc bất kỳ (ngược chiều kim đồng hồ) với nền sáng gần màu viền để không tạo viền đen."""
    arr = np.asarray(image.convert("RGB"))
    border = np.concatenate([arr[0, :, :], arr[-1, :, :], arr[:, 0, :], arr[:, -1, :]], axis=0)
    fill = tuple(int(v) for v in np.median(border, axis=0))
    return image.rotate(angle_ccw, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=fill)


def _vietnamese_readability_score(boxes: list[OcrTextBox], confidences: list[float]) -> float:
    """Điểm tổng hợp chất lượng OCR (confidence + tỷ lệ từ tiếng Việt hợp lệ) để phân biệt ảnh xuôi vs ngược 180°."""
    if not boxes or not confidences:
        return 0.0
    mean_conf = sum(confidences) / len(confidences)
    full_text = " ".join(b.text for b in boxes)
    tokens = re.findall(r"[A-Za-zÀ-ỹ0-9]+", full_text)
    if not tokens:
        return mean_conf * 0.5
    vi_hint_re = re.compile(
        r"\b(?:giấy|chứng|nhận|khen|sinh|viên|trường|đại|học|khoa|đoàn|hội|cộng|hòa|"
        r"độc|lập|ngày|tháng|năm|tham|gia|hoạt|động|tình|nguyện|hiến|máu|lớp|mssv|mã|"
        r"certificate|university|student|awarded)\b",
        re.IGNORECASE,
    )
    hint_hits = len(vi_hint_re.findall(full_text))
    # Thưởng mạnh khi nhận diện được từ khóa tài liệu tiếng Việt/Anh chuẩn (ảnh ngược 180° gần như = 0)
    hint_bonus = min(25.0, hint_hits * 4.5)
    # Phạt nhẹ nếu đa số dòng quá ngắn/rác
    avg_len = sum(len(b.text) for b in boxes) / len(boxes)
    len_bonus = min(6.0, avg_len * 0.25)
    return mean_conf + hint_bonus + len_bonus


def _run_ocr_on_normalized(
    normalized: Image.Image,
    rapid_engine: Any,
    viet_predictor: Any,
    actual_engine: str,
    max_side: int,
    allow_deskew: bool = True,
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

    # Nếu cả trang bị xoay nghiêng 3°..45°, nắn thẳng toàn trang trước khi cắt dòng để giữ đúng thứ tự đọc
    if allow_deskew:
        skew_deg = _estimate_page_skew_deg(raw_result)
        if 3.0 <= abs(skew_deg) <= 45.0:
            deskewed = _rotate_pil_clean(normalized, skew_deg)
            return _run_ocr_on_normalized(
                deskewed, rapid_engine, viet_predictor, actual_engine, max_side, allow_deskew=False
            )

    with _OCR_CONCURRENCY_SEMAPHORE:

        inv_scale = 1.0 / scale
        boxes: list[OcrTextBox] = []
        confidences: list[float] = []

        if viet_predictor is not None:
            valid_bboxes: list[tuple[int, int, int, int]] = []
            valid_polys: list[Any] = []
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
                valid_polys.append(poly)
                crops.append(_crop_polygon_aligned(normalized, poly, inv_scale, orig_w, orig_h, pad_x=5, pad_y=3))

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
                            _crop_polygon_aligned(normalized, valid_polys[idx], inv_scale, orig_w, orig_h, pad_x=8, pad_y=5)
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

    # Hỗ trợ đủ 360°: sau khi nắn góc tinh (-45°..+45°), kiểm tra các góc phần tư 90°, 180°, 270°
    best_mean = (sum(confidences) / len(confidences)) if confidences else 0.0
    best_score = _vietnamese_readability_score(boxes, confidences)
    vertical_ratio = (
        sum(1 for b in boxes if (b.bbox[3] - b.bbox[1]) > (b.bbox[2] - b.bbox[0]) * 1.15) / len(boxes)
        if boxes
        else 0.0
    )

    candidate_angles: list[int] = []
    if vertical_ratio >= 0.45:
        candidate_angles = [90, 270]
    elif not boxes or best_mean < 58.0:
        candidate_angles = [180, 90, 270]
    elif best_score < 92.0:
        # Ảnh nằm ngang nhưng điểm đọc hiểu tiếng Việt thấp -> có thể đang bị lộn ngược 180°
        candidate_angles = [180]

    for angle in candidate_angles:
        try:
            rotated = normalized.rotate(angle, expand=True)
            r_boxes, r_confs, _ = _run_ocr_on_normalized(
                rotated, rapid_engine, viet_predictor, actual_engine, max_side
            )
            if not r_boxes:
                continue
            r_mean = (sum(r_confs) / len(r_confs)) if r_confs else 0.0
            r_score = _vietnamese_readability_score(r_boxes, r_confs)
            r_vert = (
                sum(1 for b in r_boxes if (b.bbox[3] - b.bbox[1]) > (b.bbox[2] - b.bbox[0]) * 1.15) / len(r_boxes)
                if r_boxes
                else 1.0
            )
            if (
                (r_vert < vertical_ratio - 0.15 and r_score >= best_score - 4.0)
                or r_score > best_score + 6.0
            ):
                boxes, confidences, det_err = r_boxes, r_confs, None
                best_mean = r_mean
                best_score = r_score
                vertical_ratio = r_vert
                if r_score >= 95.0 and r_vert < 0.25:
                    break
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
