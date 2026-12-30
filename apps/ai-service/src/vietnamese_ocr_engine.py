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
_ORIENTATION_MODEL: Any = None
_ORIENTATION_ANGLES: list[int] = [0, 45, 90, 135, 180, 225, 270, 315]
_ORIENTATION_INPUT_SIZE: int = 224
_ORIENTATION_LOAD_ATTEMPTED = False


def _predict_orientation_360(image: Image.Image) -> tuple[int, float]:
    """Dự đoán góc xoay (8 góc 360°) bằng MobileNetV3 TorchScript đã train trên Kaggle."""
    global _ORIENTATION_MODEL, _ORIENTATION_ANGLES, _ORIENTATION_INPUT_SIZE, _ORIENTATION_LOAD_ATTEMPTED
    if not _ORIENTATION_LOAD_ATTEMPTED:
        _ORIENTATION_LOAD_ATTEMPTED = True
        model_dir = Path(__file__).resolve().parents[1] / "model"
        ori_path = model_dir / "orientation_360_best.pt"
        meta_path = model_dir / "orientation_360_best.meta.json"
        if ori_path.exists():
            try:
                import json as _json
                import torch

                _ORIENTATION_MODEL = torch.jit.load(str(ori_path), map_location="cpu").eval()
                if meta_path.exists():
                    meta = _json.loads(meta_path.read_text(encoding="utf-8"))
                    if isinstance(meta.get("angles"), list) and meta["angles"]:
                        _ORIENTATION_ANGLES = [int(a) for a in meta["angles"]]
                    if meta.get("inputSize"):
                        _ORIENTATION_INPUT_SIZE = int(meta["inputSize"])
            except Exception as exc:
                logger.debug("Không tải được orientation_360_best.pt: %s", exc)
                _ORIENTATION_MODEL = None
    if _ORIENTATION_MODEL is None:
        return 0, 0.0
    try:
        import torch

        im = image.convert("RGB").resize((_ORIENTATION_INPUT_SIZE, _ORIENTATION_INPUT_SIZE), Image.Resampling.BILINEAR)
        arr = np.asarray(im, dtype=np.float32) / 255.0
        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        norm = ((arr - mean) / std).transpose((2, 0, 1))
        tensor = torch.from_numpy(norm).unsqueeze(0)
        with torch.no_grad():
            probs = torch.softmax(_ORIENTATION_MODEL(tensor), dim=-1)[0].cpu().numpy()
        idx = int(np.argmax(probs))
        return int(_ORIENTATION_ANGLES[idx]), float(probs[idx])
    except Exception:
        return 0, 0.0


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
    """Sắp xếp các box theo hàng ngang (y_center) và từ trái sang phải (x1), tách cột khi khoảng cách ngang lớn."""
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

    page_span_x = max(1, max(b.bbox[2] for b in boxes) - min(b.bbox[0] for b in boxes))
    lines: list[str] = []
    for row in rows:
        row.sort(key=lambda entry: entry[1])
        avg_h = sum(entry[2] for entry in row) / len(row)
        # Ngưỡng tách cột tự co giãn theo bề rộng văn bản (tách được cả ảnh nhỏ ~570px lẫn ảnh lớn ~2000px)
        column_gap_threshold = max(min(180.0, 0.16 * page_span_x), 3.6 * avg_h)
        groups: list[list[OcrTextBox]] = []
        for entry in row:
            box = entry[3]
            text = box.text.strip()
            if not text:
                continue
            if not groups:
                groups.append([box])
                continue
            prev_box = groups[-1][-1]
            x_gap = box.bbox[0] - prev_box.bbox[2]
            if x_gap > column_gap_threshold:
                groups.append([box])
            else:
                groups[-1].append(box)
        for group in groups:
            parts = [b.text.strip() for b in group if b.text.strip()]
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


_VI_OCR_POST_FIXES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bĐÀ\s+N[ẰẮẲẴẠ]NG\b"), "ĐÀ NẴNG"),
    (re.compile(r"\bĐà\s+N[ằắẳẵạ]ng\b"), "Đà Nẵng"),
    (re.compile(r"\bGIẤY\s+CHỨNG\s+NH[ẠÁÀẢÃ]N\b"), "GIẤY CHỨNG NHẬN"),
    (re.compile(r"\bGIẤY\s+[Iil|]\s+KHEN\b"), "GIẤY KHEN"),
    (re.compile(r"\bCHỨNG\s+NH[ẠÁÀẢÃ]N\b"), "CHỨNG NHẬN"),
    (re.compile(r"\bChứng\s+nh[ạáàảã]n\b"), "Chứng nhận"),
    (re.compile(r"\bHIẾN\s+M[ẨẬÁÀẢÃ]U\b"), "HIẾN MÁU"),
    (re.compile(r"\bTÌNH\s+NGUY[ỆẾỀỂỄE]N\b"), "TÌNH NGUYỆN"),
    (re.compile(r"\bSINH\s+VI[ÊE]N\b"), "SINH VIÊN"),
    (re.compile(r"\bĐẠI\s+H[ỌOÔỔỖỘ]C\b"), "ĐẠI HỌC"),
    (re.compile(r"\bNGHIÊN\s+CỨU\s+KHOA\s+H[ỌOÔ]C\b"), "NGHIÊN CỨU KHOA HỌC"),
    (re.compile(r"\bKHOA\s+QUÁN\s+TRỊ\b"), "KHOA QUẢN TRỊ"),
    (re.compile(r"\bQUÁN\s+TRỊ\s+KINH\s+DOANH\b"), "QUẢN TRỊ KINH DOANH"),
    (re.compile(r"\bđạl\b"), "đạt"),
    (re.compile(r"\bĐạl\b"), "Đạt"),
    (re.compile(r"\bthành\s+lích\b"), "thành tích"),
    (re.compile(r"\bhọc\s+lập\b"), "học tập"),
    (re.compile(r"\bQĐ-DHKT\b"), "QĐ-ĐHKT"),
]

_VIETNAMESE_DIACRITIC_RE = re.compile(
    r"[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ"
    r"ÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]"
)


def _looks_like_ornament_gibberish(token: str) -> bool:
    """Phát hiện chuỗi giả chữ sinh ra từ họa tiết viền lặp (VD: HHHHHEH, HEHEHEHES, CARKERERNAR, opogon)."""
    letters = re.sub(r"[^A-Za-z]", "", token)
    if len(letters) < 4:
        return False
    low = letters.lower()
    # Một ký tự lặp chiếm quá nửa chuỗi (VD: HHHHHEH, 0000000)
    max_char_freq = max(low.count(ch) for ch in set(low))
    if max_char_freq / len(low) >= 0.55:
        return True
    # Lặp cụm 2-3 ký tự liên tiếp (VD: HEHEHEHES, ERERN, HAHAHA)
    if re.search(r"([a-z]{2,3})\1{2,}", low):
        return True
    # Độ đa dạng ký tự rất thấp trên chuỗi dài >= 7 ký tự (VD: CHEARHANDHOO, HOHECHANAHO, CARKERERNAR)
    if len(low) >= 7 and (len(set(low)) / len(low)) <= 0.58:
        return True
    # Cụm chữ dài >= 8 không có dấu cách, toàn phụ âm/lặp vô nghĩa
    if len(low) >= 9 and re.search(r"(?:er|he|ha|ho|ar|an|og|oo){3,}", low):
        return True
    return False


def _detect_lower_red_stamps(rgb: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Phát hiện các cụm con dấu tròn/oval mực đỏ ở nửa dưới trang (tách biệt với viền khung đỏ/vàng và tiêu đề đỏ)."""
    if cv2 is None or rgb.ndim != 3:
        return []
    h, w = rgb.shape[:2]
    if h < 120 or w < 120:
        return []
    r = rgb[:, :, 0].astype(np.int16)
    g = rgb[:, :, 1].astype(np.int16)
    b = rgb[:, :, 2].astype(np.int16)
    # Mực dấu đỏ chuẩn: R cao hơn G và B rõ rệt, đồng thời G không vượt B như viền hoa văn vàng/cam
    red_mask = ((r - g > 38) & (r - b > 38) & (r > 85) & ((g - b) < 35)).astype(np.uint8)

    # Loại bỏ các đường khung viền đỏ chạy dọc/ngang suốt chiều rộng hoặc chiều cao trang (> 28% cạnh)
    cleaned_mask = red_mask.copy()
    row_red_frac = cleaned_mask.mean(axis=1)
    col_red_frac = cleaned_mask.mean(axis=0)
    border_rows = np.where(row_red_frac > 0.28)[0]
    border_cols = np.where(col_red_frac > 0.28)[0]
    pad_band = max(8, int(round(min(w, h) * 0.012)))
    for ry in border_rows:
        cleaned_mask[max(0, ry - pad_band) : min(h, ry + pad_band + 1), :] = 0
    for cx in border_cols:
        cleaned_mask[:, max(0, cx - pad_band) : min(w, cx + pad_band + 1)] = 0

    y_start = int(h * 0.45)
    y_end = int(h * 0.93)
    x_start = int(w * 0.08)
    x_end = int(w * 0.92)
    inner = np.zeros_like(cleaned_mask)
    inner[y_start:y_end, x_start:x_end] = cleaned_mask[y_start:y_end, x_start:x_end]
    if int(inner.sum()) < max(300, int(0.0005 * w * h)):
        return []

    k_size = max(13, min(21, int(round(min(w, h) * 0.013))))
    if k_size % 2 == 0:
        k_size += 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_size, k_size))
    closed = cv2.morphologyEx(inner, cv2.MORPH_CLOSE, kernel)
    num_labels, _labels, stats, _centroids = cv2.connectedComponentsWithStats(closed)

    page_area = float(w * h)
    stamps: list[tuple[int, int, int, int]] = []
    for label_idx in range(1, num_labels):
        sx, sy, sw, sh, area = (int(v) for v in stats[label_idx])
        if area < 0.0025 * page_area or area > 0.14 * page_area:
            continue
        aspect = sw / max(1.0, float(sh))
        if not (0.45 <= aspect <= 2.3):
            continue
        raw_red_pixels = int(inner[sy : sy + sh, sx : sx + sw].sum())
        if raw_red_pixels / max(1.0, float(sw * sh)) < 0.06:
            continue
        stamps.append((sx, sy, sx + sw, sy + sh))

    # Gộp các vùng con dấu lồng nhau hoặc chạm nhau (VD: chữ đỏ bên trong và vòng tròn đỏ bao ngoài)
    merged: list[tuple[int, int, int, int]] = []
    for box in sorted(stamps, key=lambda b: (b[2] - b[0]) * (b[3] - b[1]), reverse=True):
        placed = False
        for idx, prev in enumerate(merged):
            if _bbox_overlap_ratio(box, prev) > 0.0 or _bbox_overlap_ratio(prev, box) > 0.0:
                merged[idx] = (
                    min(prev[0], box[0]),
                    min(prev[1], box[1]),
                    max(prev[2], box[2]),
                    max(prev[3], box[3]),
                )
                placed = True
                break
        if not placed:
            merged.append(box)
    return merged


def _bbox_overlap_ratio(inner: tuple[int, int, int, int], outer: tuple[int, int, int, int]) -> float:
    ix1 = max(inner[0], outer[0])
    iy1 = max(inner[1], outer[1])
    ix2 = min(inner[2], outer[2])
    iy2 = min(inner[3], outer[3])
    if ix2 <= ix1 or iy2 <= iy1:
        return 0.0
    inter = float((ix2 - ix1) * (iy2 - iy1))
    inner_area = max(1.0, float((inner[2] - inner[0]) * (inner[3] - inner[1])))
    return inter / inner_area


def _is_red_stamp_interior_box(
    rgb: np.ndarray,
    bbox: tuple[int, int, int, int],
    stamp_bboxes: list[tuple[int, int, int, int]],
    img_w: int,
) -> bool:
    """Trả về True nếu box là chữ mực đỏ nằm bên trong con dấu tròn (không phải chữ đen bị dấu đè lên)."""
    if not stamp_bboxes:
        return False
    x1, y1, x2, y2 = bbox
    bw = x2 - x1
    if bw >= int(img_w * 0.24):
        return False
    if not any(_bbox_overlap_ratio(bbox, stamp) >= 0.50 for stamp in stamp_bboxes):
        return False
    patch = rgb[y1:y2, x1:x2]
    if patch.size == 0:
        return False
    r = patch[:, :, 0].astype(np.int16)
    g = patch[:, :, 1].astype(np.int16)
    b = patch[:, :, 2].astype(np.int16)
    red_ink = (r - g > 30) & (r - b > 30) & (r > 80) & ((g - b) < 40)
    dark_non_red = (r < 120) & (g < 120) & (b < 145) & (~red_ink)
    red_cnt = int(red_ink.sum())
    dark_cnt = int(dark_non_red.sum())
    fg_cnt = max(1, red_cnt + dark_cnt)
    return (red_cnt / fg_cnt >= 0.45) and (dark_cnt / max(1, patch.shape[0] * patch.shape[1]) < 0.06)


def _is_noise_or_border_box(
    text: str,
    confidence: float,
    bbox: tuple[int, int, int, int],
    rgb: np.ndarray,
    img_w: int,
    img_h: int,
) -> bool:
    """Lọc box rác do khung viền hoa văn, họa tiết góc hoặc nét dọc bị nhận nhầm thành chữ."""
    stripped = text.strip()
    if not stripped:
        return True
    x1, y1, x2, y2 = bbox
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)
    cx = (x1 + x2) / 2.0
    cy = (y1 + y2) / 2.0

    alnum = re.sub(r"[^A-Za-zÀ-ỹĐđ0-9]", "", stripped)
    if not alnum:
        return True

    has_diacritics = bool(_VIETNAMESE_DIACRITIC_RE.search(stripped))
    has_digits = any(ch.isdigit() for ch in stripped)
    words = stripped.split()

    # 1. Chuỗi lặp 1 ký tự duy nhất (VD: 00000000000, HHHHHH)
    if len(alnum) >= 4 and len(set(alnum.lower())) == 1:
        return True

    # 2. Mảnh dọc mảnh (tỉ lệ cao/rộng > 1.45) chỉ có 1-2 ký tự trên trang chữ ngang
    if len(alnum) <= 2 and bh > bw * 1.45:
        return True

    # 3. Ký tự đơn lẻ phi số với confidence thấp hoặc tỷ lệ dọc (VD: y, E, V, l, g)
    if len(stripped) == 1 and not stripped.isdigit() and (confidence < 88.0 or bh > bw * 1.15):
        return True

    # 4. Độ tin cậy rất thấp trên từ rác không có dấu tiếng Việt và không chứa số
    if confidence < 48.0 and not has_diacritics and not has_digits and (len(words) == 1 or len(alnum) <= 4):
        return True

    # 5. Box có hoa văn khung viền màu vàng/cam đặc trưng + confidence chưa cao
    patch = rgb[y1:y2, x1:x2]
    if patch.size > 0 and not has_diacritics and confidence < 74.0:
        pr = patch[:, :, 0].astype(np.int16)
        pg = patch[:, :, 1].astype(np.int16)
        pb = patch[:, :, 2].astype(np.int16)
        dark_or_colored = (pr < 175) | (pg < 175) | (pb < 175)
        gold_ornament = (pr > 125) & (pg > 85) & (pr - pb > 42) & (pg - pb > 22)
        gold_ratio = int(gold_ornament.sum()) / max(1, int(dark_or_colored.sum()))
        if gold_ratio >= 0.42:
            return True

    # 6. Họa tiết góc / dải viền ngoài trang sinh giả chữ đơn lẻ (opogon, moogo, DO, OG, CARKERERNAR...)
    in_outer_corner = (
        (cx < 0.24 * img_w or cx > 0.76 * img_w)
        and (cy < 0.28 * img_h or cy > 0.78 * img_h)
    )
    in_outer_edge = (
        cy < 0.14 * img_h
        or cy > 0.88 * img_h
        or cx < 0.10 * img_w
        or cx > 0.90 * img_w
    )
    if in_outer_corner or in_outer_edge:
        if len(alnum) <= 1 and confidence < 90.0:
            return True
        if len(words) == 1 and not has_diacritics and not has_digits and confidence < 80.0:
            if stripped.islower() or len(alnum) <= 2 or _looks_like_ornament_gibberish(alnum):
                return True

    # 7. Chuỗi giả chữ lặp dị dạng ở mọi vị trí khi độ tin cậy < 68%
    if len(words) == 1 and not has_diacritics and not has_digits and confidence < 68.0:
        if _looks_like_ornament_gibberish(alnum):
            return True

    return False


def _recover_text_under_red_stamps(
    normalized: Image.Image,
    rgb: np.ndarray,
    stamp_bboxes: list[tuple[int, int, int, int]],
    existing_boxes: list[OcrTextBox],
    rapid_engine: Any,
    viet_predictor: Any,
    scale: float,
) -> list[OcrTextBox]:
    """Khôi phục dòng chữ đen/xanh bị con dấu đỏ đè lên (VD: tên người ký) bằng cách khử mực đỏ cục bộ quanh dấu."""
    if cv2 is None or not stamp_bboxes or viet_predictor is None:
        return []
    orig_w, orig_h = normalized.size
    recovered: list[OcrTextBox] = []

    for sx1, sy1, sx2, sy2 in stamp_bboxes:
        rx1 = max(0, sx1 - int(0.08 * orig_w))
        ry1 = max(0, sy1 - int(0.04 * orig_h))
        rx2 = min(orig_w, sx2 + int(0.28 * orig_w))
        ry2 = min(orig_h, sy2 + int(0.08 * orig_h))
        roi_rgb = rgb[ry1:ry2, rx1:rx2]
        if roi_rgb.size == 0 or roi_rgb.shape[0] < 32 or roi_rgb.shape[1] < 32:
            continue

        r = roi_rgb[:, :, 0].astype(np.int16)
        g = roi_rgb[:, :, 1].astype(np.int16)
        b = roi_rgb[:, :, 2].astype(np.int16)
        dark_neutral = (r < 95) & (g < 95) & (b < 115)
        red_only = ((r - g > 26) & (r - b > 26) & (r > 80) & ((g - b) < 42) & (~dark_neutral)).astype(np.uint8)
        red_dilated = cv2.dilate(red_only, np.ones((3, 3), np.uint8), iterations=1)
        erase_mask = (red_dilated > 0) & (~dark_neutral)

        gray = cv2.cvtColor(roi_rgb, cv2.COLOR_RGB2GRAY)
        bg_val = int(np.percentile(gray, 82))
        clean_gray = gray.copy()
        clean_gray[erase_mask] = np.clip(
            np.maximum(r[erase_mask] + 35, bg_val - 8),
            0,
            255,
        ).astype(np.uint8)
        clean_pil = Image.fromarray(clean_gray, mode="L").convert("RGB")

        roi_w, roi_h = clean_pil.size
        det_w = max(1, round(roi_w * scale))
        det_h = max(1, round(roi_h * scale))
        work_roi = clean_pil.resize((det_w, det_h), Image.Resampling.LANCZOS) if scale != 1.0 else clean_pil
        try:
            raw_polys, _ = rapid_engine(np.asarray(work_roi), use_det=True, use_cls=False, use_rec=False)
        except Exception:
            continue
        if not raw_polys:
            continue

        inv_scale = 1.0 / scale
        cand_bboxes: list[tuple[int, int, int, int]] = []
        cand_crops: list[Image.Image] = []
        for poly in raw_polys:
            if poly is None:
                continue
            wx1, wy1, wx2, wy2 = _poly_to_bbox(poly)
            lx1 = max(0, int(round(wx1 * inv_scale)))
            ly1 = max(0, int(round(wy1 * inv_scale)))
            lx2 = min(roi_w, int(round(wx2 * inv_scale)))
            ly2 = min(roi_h, int(round(wy2 * inv_scale)))
            if lx2 - lx1 < 24 or ly2 - ly1 < 12:
                continue
            gx1, gy1, gx2, gy2 = rx1 + lx1, ry1 + ly1, rx1 + lx2, ry1 + ly2
            gbbox = (gx1, gy1, gx2, gy2)
            # Bỏ qua nếu đã bị một box đủ tự tin (>= 76%) bao phủ; ngược lại cho phép thay thế box yếu bị dấu đỏ phá hỏng
            overlapping_strong = [
                prev for prev in existing_boxes + recovered
                if _bbox_overlap_ratio(gbbox, prev.bbox) >= 0.35 and prev.confidence >= 76.0
            ]
            if overlapping_strong:
                continue
            # Bỏ qua nếu vùng này trên ảnh gốc thực chất chỉ là chữ dấu đỏ
            if _is_red_stamp_interior_box(rgb, gbbox, stamp_bboxes, orig_w):
                continue
            # Bắt buộc có nét mực tối thực (chữ đen/xanh bị dấu đè), tránh bắt nhầm bóng mờ của vòng dấu
            orig_patch = rgb[gy1:gy2, gx1:gx2]
            pr = orig_patch[:, :, 0].astype(np.int16)
            pg = orig_patch[:, :, 1].astype(np.int16)
            pb = orig_patch[:, :, 2].astype(np.int16)
            dark_ink = (pr < 120) & (pg < 120) & (pb < 145) & (~((pr - pg > 30) & (pr - pb > 30)))
            if int(dark_ink.sum()) / max(1, orig_patch.shape[0] * orig_patch.shape[1]) < 0.025:
                continue
            cand_bboxes.append(gbbox)
            cand_crops.append(_crop_polygon_aligned(clean_pil, poly, inv_scale, roi_w, roi_h, pad_x=6, pad_y=4))

        if not cand_crops:
            continue
        try:
            r_texts, r_probs = viet_predictor.predict_batch(cand_crops, return_prob=True)
        except Exception:
            continue
        for gbbox, rt, rp in zip(cand_bboxes, r_texts, r_probs):
            cleaned_text = _clean_ocr_text_line(str(rt or ""))
            if not cleaned_text:
                continue
            prob_val = float(rp) if rp is not None else 0.0
            conf_pct = round(prob_val * 100.0, 1) if prob_val <= 1.0 else round(prob_val, 1)
            if conf_pct < 72.0:
                continue
            if _is_noise_or_border_box(cleaned_text, conf_pct, gbbox, rgb, orig_w, orig_h):
                continue
            recovered.append(OcrTextBox(text=cleaned_text, confidence=conf_pct, bbox=gbbox))

    return recovered


_CURLY_QUOTE_MISREAD_RE = re.compile(
    r"^[4U]([ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴĐ]"
    r"[A-ZÀ-ỸĐ0-9-]*(?:\s+[A-ZÀ-ỸĐ0-9-]+)+)\?$"
)


def _clean_ocr_text_line(text: str) -> str:
    cleaned = unicodedata.normalize("NFC", str(text or "")).strip()
    # Bỏ dấu ? / ~ / | lạc ở đầu chữ do viền khung hoặc con dấu đỏ bị nhận nhầm
    cleaned = re.sub(r"(?:^|\s)[?~|]+(?=[A-Za-zÀ-ỹĐđ])", lambda m: " " if m.group(0).startswith(" ") else "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    # Khôi phục cặp dấu ngoặc kép cong (“...”) bị VietOCR ép thành 4/U ở đầu và ? ở cuối cụm in hoa
    cleaned = _CURLY_QUOTE_MISREAD_RE.sub(r'"\1"', cleaned)
    for pat, repl in _VI_OCR_POST_FIXES:
        cleaned = pat.sub(repl, cleaned)
    return cleaned


def _enhance_image_for_detection(image: Image.Image) -> Image.Image:
    """Tăng tương phản cục bộ (CLAHE) và tự động làm nét Unsharp Mask khi ảnh bị mờ/rung tay."""
    if cv2 is None:
        return image
    try:
        rgb = np.asarray(image)
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        lap_var = float(cv2.Laplacian(l_ch, cv2.CV_64F).var())
        clip = 2.4 if lap_var < 120.0 else 1.8
        clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=(8, 8))
        l_enh = clahe.apply(l_ch)
        if lap_var < 120.0:
            # Ảnh mờ / rung tay -> Unsharp Mask nhẹ giúp RapidOCR bắt được dòng chữ mờ
            blurred = cv2.GaussianBlur(l_enh, (0, 0), sigmaX=1.3)
            l_enh = cv2.addWeighted(l_enh, 1.55, blurred, -0.55, 0)
        merged = cv2.merge((l_enh, a_ch, b_ch))
        return Image.fromarray(cv2.cvtColor(merged, cv2.COLOR_LAB2RGB), mode="RGB")
    except Exception:
        return image


def _suppress_red_stamp_crop(crop: Image.Image) -> Image.Image:
    """Khôi phục dòng chữ yếu/mờ/bị dấu đỏ đè: Upscale 2x cho chữ nhỏ + khử mực đỏ + CLAHE + Unsharp Mask."""
    if cv2 is None:
        return crop
    try:
        work = crop.convert("RGB")
        # Phóng to 2x (Lanczos) cho các dòng chữ nhỏ/mờ (height < 32px) để VietOCR đọc rõ dấu
        if work.height < 32 and work.width < 1200:
            work = work.resize((work.width * 2, work.height * 2), Image.Resampling.LANCZOS)
        rgb = np.asarray(work)
        r = rgb[:, :, 0].astype(np.int16)
        g = rgb[:, :, 1].astype(np.int16)
        b = rgb[:, :, 2].astype(np.int16)
        # Mực đỏ có R vượt trội so với G và B -> kéo sáng lên nền trắng nhưng bảo toàn nét mực đen cắt qua dấu
        dark_neutral = (r < 95) & (g < 95) & (b < 115)
        red_mask = (r - g > 30) & (r - b > 30) & (r > 85) & (~dark_neutral)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        bg_val = int(np.percentile(gray, 82))
        gray[red_mask] = np.clip(np.maximum(r[red_mask] + 35, bg_val - 8), 0, 255).astype(np.uint8)
        clahe = cv2.createCLAHE(clipLimit=2.4, tileGridSize=(4, 4))
        enhanced = clahe.apply(gray)
        # Unsharp Mask cứu nét chữ mờ/rung tay
        blur = cv2.GaussianBlur(enhanced, (0, 0), sigmaX=1.1)
        sharpened = cv2.addWeighted(enhanced, 1.50, blur, -0.50, 0)
        return Image.fromarray(sharpened, mode="L").convert("RGB")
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

                # Đọc lại riêng các dòng yếu (< 78%) hoặc dòng chữ nhỏ/mờ (height < 26px) bằng ảnh phục hồi mờ + upscale 2x + khử dấu đỏ
                weak_indices = [
                    idx
                    for idx, (raw_t, raw_p) in enumerate(zip(texts_out, probs_out))
                    if not str(raw_t or "").strip()
                    or ((float(raw_p) * 100.0 if float(raw_p or 0) <= 1.0 else float(raw_p or 0)) < 78.0)
                    or crops[idx].height < 26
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

                orig_rgb = np.asarray(normalized)
                stamp_bboxes = _detect_lower_red_stamps(orig_rgb)

                for bbox, raw_t, raw_p in zip(valid_bboxes, texts_out, probs_out):
                    final_text = _clean_ocr_text_line(str(raw_t or ""))
                    if not final_text:
                        continue
                    prob_val = float(raw_p) if raw_p is not None else 0.85
                    conf_pct = round(prob_val * 100.0, 1) if prob_val <= 1.0 else round(prob_val, 1)
                    if _is_red_stamp_interior_box(orig_rgb, bbox, stamp_bboxes, orig_w):
                        continue
                    if _is_noise_or_border_box(final_text, conf_pct, bbox, orig_rgb, orig_w, orig_h):
                        continue
                    boxes.append(OcrTextBox(text=final_text, confidence=conf_pct, bbox=bbox))
                    confidences.append(conf_pct)

                # Khôi phục dòng chữ đen/xanh bị con dấu tròn đỏ đè lên (VD: họ tên người ký, chức vụ bị dấu đè)
                if stamp_bboxes:
                    recovered_boxes = _recover_text_under_red_stamps(
                        normalized,
                        orig_rgb,
                        stamp_bboxes,
                        boxes,
                        rapid_engine,
                        viet_predictor,
                        scale,
                    )
                    for rbox in recovered_boxes:
                        replaced = False
                        for idx, prev in enumerate(boxes):
                            if _bbox_overlap_ratio(rbox.bbox, prev.bbox) >= 0.35 or _bbox_overlap_ratio(prev.bbox, rbox.bbox) >= 0.35:
                                if prev.confidence < 76.0 and rbox.confidence >= prev.confidence + 6.0:
                                    boxes[idx] = rbox
                                    confidences[idx] = rbox.confidence
                                replaced = True
                                break
                        if not replaced:
                            boxes.append(rbox)
                            confidences.append(rbox.confidence)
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

    # Bước 0: Xoay 360° 2 tầng — dùng MobileNetV3-Small tiền xoay góc chéo (45°,135°,225°,315°) hoặc góc 90/270° (>=78%)
    # Với góc 180°, chỉ tiền xoay khi rất tự tin (>=90%), còn lại để tầng kiểm tra điểm tiếng Việt 4 góc phần tư quyết định chính xác!
    pred_angle, pred_conf = _predict_orientation_360(normalized)
    should_prerotate = (
        (pred_angle in (45, 135, 225, 315) and pred_conf >= 0.72)
        or (pred_angle in (90, 270) and pred_conf >= 0.78)
        or (pred_angle == 180 and pred_conf >= 0.90)
    )
    if should_prerotate:
        try:
            normalized = _rotate_pil_clean(normalized, -pred_angle)
            logger.debug("Orientation-360 pre-rotated by %d deg (conf=%.2f)", -pred_angle, pred_conf)
        except Exception:
            pass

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
