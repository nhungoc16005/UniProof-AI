"""
Gom toàn bộ dataset của EduPoint từ mọi nguồn trong repository vào `research/unified-training/`:
  1. cv_dataset/       : Hợp nhất ảnh thật 7 lớp từ Google Drive (333 ảnh) + docs/Minh chứng Lọc (khử trùng dHash)
  2. ocr_dataset/      : Cắt dòng chữ thực tế (line-crop) bằng RapidOCR + VietOCR trên toàn bộ ảnh giấy tờ thật
                         xuất đúng định dạng VietOCR (`images/*.jpg`, `train_annotation.txt`, `val_annotation.txt`)
  3. activity_dataset/ : Hợp nhất toàn bộ mẫu văn bản phân loại 11 tiêu chí Rubric DUT (giữ nguyên tập test gốc
                         52 mẫu để đánh giá mù công bằng, mở rộng tập train bằng mẫu OCR thật mới & song ngữ)
"""

from __future__ import annotations

import csv
import hashlib
import json
import os
import random
import re
import shutil
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Optional

import cv2
import imagehash
import numpy as np
import pandas as pd
import yaml
from PIL import Image, ImageOps

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "apps" / "ai-service"))

from src.vietnamese_ocr_engine import (
    _clean_ocr_text_line,
    _crop_polygon_aligned,
    _estimate_page_skew_deg,
    _get_rapidocr,
    _get_vietocr,
    _rotate_pil_clean,
)

OUT_ROOT = Path(__file__).resolve().parent
CV_OUT = OUT_ROOT / "cv_dataset"
OCR_OUT = OUT_ROOT / "ocr_dataset"
ACT_OUT = OUT_ROOT / "activity_dataset"

EXISTING_CV_DIR = REPO_ROOT / "research" / "image-classification" / "datasets"
MCL_DIR = REPO_ROOT / "docs" / "Minh chứng Lọc"
EXISTING_ACT_DIR = REPO_ROOT / "research" / "activity-classification" / "datasets"
VIETOCR_CFG_PATH = REPO_ROOT / "apps" / "ai-service" / "model" / "vietocr_vgg_seq2seq.yml"
MODEL2_PT_PATH = REPO_ROOT / "apps" / "ai-service" / "model" / "event_scene_classifier.pt"
MODEL2_META_PATH = REPO_ROOT / "apps" / "ai-service" / "model" / "event_scene_classifier.meta.json"

IMG_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".jfif", ".heic", ".avif", ".bmp"}
CV_CLASSES = [
    "GIAY_HIEN_MAU",
    "GIAY_KHEN_GCN",
    "KHONG_PHAI_MINH_CHUNG",
    "SU_KIEN_CLB_NGAY_HOI",
    "SU_KIEN_HOI_TRUONG",
    "SU_KIEN_TINH_NGUYEN",
    "SU_KIEN_VAN_NGHE_THE_THAO",
]


def load_rgb_image(path: Path) -> Optional[Image.Image]:
    try:
        img = Image.open(path)
        img = ImageOps.exif_transpose(img).convert("RGB")
        return img
    except Exception:
        return None


def compute_dhash(img: Image.Image) -> str:
    return str(imagehash.dhash(img))


def save_normalized_jpg(img: Image.Image, dest: Path, max_side: int = 1600) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    w, h = img.size
    if max(w, h) > max_side:
        scale = max_side / float(max(w, h))
        img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
    img.save(dest, format="JPEG", quality=92, optimize=True)


def load_model2_classifier():
    import torch
    from torchvision import transforms

    if not MODEL2_PT_PATH.exists() or not MODEL2_META_PATH.exists():
        return None, None, None
    meta = json.loads(MODEL2_META_PATH.read_text(encoding="utf-8"))
    classes = meta["classes"]
    model = torch.jit.load(str(MODEL2_PT_PATH), map_location="cpu")
    model.eval()
    tfm = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])
    return model, classes, tfm


def predict_model2(img: Image.Image, model, classes, tfm) -> tuple[str, float]:
    import torch

    if model is None:
        return "GIAY_KHEN_GCN", 0.5
    with torch.no_grad():
        x = tfm(img).unsqueeze(0)
        logits = model(x)
        probs = torch.softmax(logits, dim=1)[0]
        idx = int(torch.argmax(probs).item())
        return classes[idx], float(probs[idx].item())


def build_cv_dataset(force_rebuild: bool = False) -> tuple[dict, list[tuple[Path, str, str]]]:
    """Bước 1: Gom 333 ảnh chuẩn từ Google Drive + toàn bộ ảnh mới duy nhất từ docs/Minh chứng Lọc."""
    summary_path = CV_OUT / "cv_dataset_summary.json"
    if not force_rebuild and summary_path.exists():
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        doc_images_for_ocr: list[tuple[Path, str, str]] = []
        for split in ("train", "test"):
            for cls in ("GIAY_KHEN_GCN", "GIAY_HIEN_MAU"):
                for p in sorted((CV_OUT / split / cls).glob("*.jpg")):
                    doc_images_for_ocr.append((p, p.stem, cls))
        print(
            f"[1/3] Tái sử dụng CV dataset đã gom: {summary['total_images']} ảnh thật "
            f"(train={summary['total_train']}, test={summary['total_test']})",
            flush=True,
        )
        return summary, doc_images_for_ocr

    print("[1/3] Đang gom và khử trùng lặp CV dataset (7 lớp)...", flush=True)
    if CV_OUT.exists():
        shutil.rmtree(CV_OUT)
    for split in ("train", "test"):
        for cls in CV_CLASSES:
            (CV_OUT / split / cls).mkdir(parents=True, exist_ok=True)

    seen_hashes: set[str] = set()
    counts = {cls: {"train": 0, "test": 0, "new_from_mcl": 0} for cls in CV_CLASSES}
    doc_images_for_ocr: list[tuple[Path, str, str]] = []  # (path, doc_id, class_name)

    # 1A. Giữ nguyên 100% tập train/test chuẩn từ Google Drive (333 ảnh)
    for split in ("train", "test"):
        for cls in CV_CLASSES:
            src_dir = EXISTING_CV_DIR / split / cls
            if not src_dir.exists():
                continue
            for img_path in sorted(src_dir.glob("*.jpg")):
                img = load_rgb_image(img_path)
                if img is None:
                    continue
                h = compute_dhash(img)
                seen_hashes.add(h)
                dst = CV_OUT / split / cls / img_path.name
                shutil.copy2(img_path, dst)
                counts[cls][split] += 1
                if cls in {"GIAY_KHEN_GCN", "GIAY_HIEN_MAU"}:
                    doc_images_for_ocr.append((dst, img_path.stem, cls))

    # 1B. Đọc metadata từ docs/Minh chứng Lọc/dataset-local để hỗ trợ gán nhãn chính xác
    pilot_doc_types: dict[str, str] = {}
    source_map_path = MCL_DIR / "dataset-local" / "source_map.csv"
    pilot_ann_path = MCL_DIR / "dataset-local" / "pilot_annotations.csv"
    if source_map_path.exists() and pilot_ann_path.exists():
        sm_df = pd.read_csv(source_map_path)
        pa_df = pd.read_csv(pilot_ann_path)
        id_to_rel = dict(zip(sm_df["sample_id"].astype(str), sm_df["source_relative_path"].astype(str)))
        for _, row in pa_df.iterrows():
            sid = str(row.get("sample_id") or "")
            dt = str(row.get("document_type") or "").strip().upper()
            rel = id_to_rel.get(sid)
            if rel and dt:
                pilot_doc_types[rel.lower()] = dt

    model2, m2_classes, m2_tfm = load_model2_classifier()

    # Thu thập ảnh mới duy nhất từ docs/Minh chứng Lọc (trừ dataset-local)
    new_by_class: dict[str, list[tuple[Image.Image, str]]] = defaultdict(list)
    for dp, _, fns in os.walk(MCL_DIR):
        if "dataset-local" in dp:
            continue
        for fn in sorted(fns):
            p = Path(dp) / fn
            if p.suffix.lower() not in IMG_EXTS:
                continue
            img = load_rgb_image(p)
            if img is None:
                continue
            h = compute_dhash(img)
            if h in seen_hashes:
                continue
            seen_hashes.add(h)

            rel_key = str(p.relative_to(MCL_DIR)).replace("\\", "/").lower()
            base_lower = fn.lower()
            hint_dt = pilot_doc_types.get(rel_key) or pilot_doc_types.get(base_lower)

            if hint_dt == "GIAY_HIEN_MAU" or "hien mau" in base_lower or "hiến máu" in base_lower:
                cls = "GIAY_HIEN_MAU"
            elif hint_dt in {"GIAY_CHUNG_NHAN", "GIAY_KHEN", "GIAY_XAC_NHAN"}:
                cls = "GIAY_KHEN_GCN"
            else:
                pred_cls, pred_conf = predict_model2(img, model2, m2_classes, m2_tfm)
                cls = pred_cls if pred_conf >= 0.55 else "GIAY_KHEN_GCN"

            doc_tag = f"mcl_{hashlib.md5(rel_key.encode('utf-8')).hexdigest()[:10]}"
            new_by_class[cls].append((img, doc_tag))

    rng = random.Random(42)
    total_new = 0
    for cls, items in new_by_class.items():
        rng.shuffle(items)
        n_test = max(1, round(len(items) * 0.2)) if len(items) >= 4 else 0
        for idx, (img, doc_tag) in enumerate(items):
            split = "test" if idx < n_test else "train"
            fname = f"{cls.lower()}_{doc_tag}.jpg"
            dst = CV_OUT / split / cls / fname
            save_normalized_jpg(img, dst)
            counts[cls][split] += 1
            counts[cls]["new_from_mcl"] += 1
            total_new += 1
            if cls in {"GIAY_KHEN_GCN", "GIAY_HIEN_MAU"}:
                doc_images_for_ocr.append((dst, f"{cls.lower()}_{doc_tag}", cls))

    total_train = sum(v["train"] for v in counts.values())
    total_test = sum(v["test"] for v in counts.values())
    summary = {
        "total_images": total_train + total_test,
        "total_train": total_train,
        "total_test": total_test,
        "new_unique_from_minh_chung_loc": total_new,
        "per_class": counts,
    }
    (CV_OUT / "cv_dataset_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"  -> Hoàn tất CV dataset: {summary['total_images']} ảnh thật "
        f"(train={total_train}, test={total_test}, mới từ Minh chứng Lọc={total_new})",
        flush=True,
    )
    return summary, doc_images_for_ocr


def build_ocr_line_dataset(doc_images: list[tuple[Path, str, str]]) -> tuple[dict, list[dict]]:
    """
    Bước 2:
    - Copy toàn bộ 233 ảnh tài liệu thật vào `ocr_dataset/raw_documents/` để dùng trên Colab GPU.
    - Chạy RapidOCR ONNX siêu nhanh (~0.25s/ảnh) trên TOÀN BỘ 233 ảnh để cắt hàng nghìn ảnh dòng chữ
      vào `ocr_dataset/images/*.jpg` + giữ nhãn RapidOCR (`all_crops_rapidocr.csv`).
    - Chạy thêm VietOCR tiếng Việt có dấu trên tập chọn lọc (tối đa 30 ảnh đa dạng gồm cả GIAY_HIEN_MAU
      & GIAY_KHEN_GCN) để tạo ngay bộ `train_annotation.txt` / `val_annotation.txt` chuẩn dấu tiếng Việt
      cho train/smoke-test local ngay lập tức, đồng thời cung cấp toàn bộ ảnh cắt dòng cho Colab GPU.
    """
    print(f"[2/3] Đang gom & cắt dòng chữ OCR trên toàn bộ {len(doc_images)} ảnh tài liệu thật...", flush=True)
    if OCR_OUT.exists():
        shutil.rmtree(OCR_OUT)
    img_dir = OCR_OUT / "images"
    raw_docs_dir = OCR_OUT / "raw_documents"
    img_dir.mkdir(parents=True, exist_ok=True)
    raw_docs_dir.mkdir(parents=True, exist_ok=True)

    cfg = yaml.safe_load(VIETOCR_CFG_PATH.read_text(encoding="utf-8"))
    vocab_set = set(cfg["vocab"])

    rapid, rapid_err = _get_rapidocr()
    vietocr, viet_err = _get_vietocr()
    if rapid is None:
        raise RuntimeError(f"RapidOCR chưa sẵn sàng: {rapid_err}")

    rng = random.Random(42)
    shuffled_docs = list(doc_images)
    rng.shuffle(shuffled_docs)
    n_val_docs = max(2, int(round(len(shuffled_docs) * 0.15)))
    val_doc_set = {doc_id for _, doc_id, _ in shuffled_docs[:n_val_docs]}

    # Chọn 40 ảnh đại diện đa dạng (toàn bộ 25+ GIAY_HIEN_MAU + đại diện train/val GIAY_KHEN_GCN)
    # để chạy full OCR (RapidOCR rec + 8 ảnh VietOCR chuẩn dấu) cho bộ nhãn local ~600+ dòng chữ;
    # toàn bộ ~193 ảnh còn lại chạy chế độ RapidOCR Detection-Only siêu nhanh (~0.2s/ảnh) để cắt ĐỦ 100%
    # ảnh dòng chữ từ cả 233 tài liệu vào `images/` & `all_crops_rapidocr.csv` cho GPU Colab nâng cấp nhãn!
    hm_docs = [doc_id for _, doc_id, cls in shuffled_docs if cls == "GIAY_HIEN_MAU"]
    gcn_val_docs = [doc_id for _, doc_id, cls in shuffled_docs if cls == "GIAY_KHEN_GCN" and doc_id in val_doc_set]
    gcn_tr_docs = [doc_id for _, doc_id, cls in shuffled_docs if cls == "GIAY_KHEN_GCN" and doc_id not in val_doc_set]
    full_rec_docs = set(hm_docs[:12] + gcn_val_docs[:8] + gcn_tr_docs[:20])
    vietocr_priority_docs = set(hm_docs[:3] + gcn_val_docs[:2] + gcn_tr_docs[:3])

    train_ann: list[str] = []
    val_ann: list[str] = []
    meta_rows: list[dict] = []
    all_rapid_rows: list[dict] = []
    doc_full_texts: list[dict] = []

    skipped_chars = 0
    skipped_low_conf = 0
    vietocr_lines_done = 0

    for doc_idx, (img_path, doc_id, src_cls) in enumerate(doc_images, start=1):
        img = load_rgb_image(img_path)
        if img is None:
            continue

        # Lưu bản chuẩn hóa vào raw_documents để Colab GPU dùng trực tiếp
        save_normalized_jpg(img, raw_docs_dir / f"{doc_id}.jpg", max_side=1200)

        w0, h0 = img.size
        if max(w0, h0) > 960:
            s = 960.0 / float(max(w0, h0))
            img = img.resize((max(1, int(w0 * s)), max(1, int(h0 * s))), Image.Resampling.LANCZOS)

        np_rgb = np.array(img)
        bgr = cv2.cvtColor(np_rgb, cv2.COLOR_RGB2BGR)
        do_rec = doc_id in full_rec_docs
        try:
            if do_rec:
                result, _ = rapid(bgr, use_det=True, use_cls=False, use_rec=True)
            else:
                result, _ = rapid(bgr, use_det=True, use_cls=False, use_rec=False)
        except Exception:
            result = None
        if not result:
            continue

        orig_w, orig_h = img.size

        def _extract_poly(item):
            # Khi use_rec=True: item = [poly, text, score]; khi use_rec=False: item = poly (4x2)
            if do_rec and isinstance(item, (list, tuple)) and len(item) >= 2 and isinstance(item[1], str):
                return item[0], item[1], (float(item[2]) if len(item) > 2 and item[2] is not None else 0.0)
            return item, "", 0.0

        def sort_key(item):
            poly, _, _ = _extract_poly(item)
            ys = [p[1] for p in poly]
            xs = [p[0] for p in poly]
            return (round(min(ys) / 18.0), min(xs))

        result_sorted = sorted(result, key=sort_key)
        split = "val" if doc_id in val_doc_set else "train"
        use_viet = (vietocr is not None) and (doc_id in vietocr_priority_docs)
        doc_lines: list[str] = []

        for line_idx, item in enumerate(result_sorted):
            poly, raw_rapid_text, rapid_conf = _extract_poly(item)
            rapid_text = _clean_ocr_text_line(raw_rapid_text) if raw_rapid_text else ""
            try:
                crop_pil = _crop_polygon_aligned(img, poly, inv_scale=1.0, orig_w=orig_w, orig_h=orig_h)
            except Exception:
                continue
            if crop_pil is None:
                continue
            cw, ch = crop_pil.size
            if cw < 24 or ch < 12 or cw / max(ch, 1) > 45:
                continue

            rel_name = f"images/{doc_id}_L{line_idx:03d}.jpg"
            crop_pil.save(OCR_OUT / rel_name, format="JPEG", quality=92)
            all_rapid_rows.append({
                "rel_path": rel_name,
                "rapid_text": rapid_text,
                "rapid_conf": round(rapid_conf, 4),
                "doc_id": doc_id,
                "source_class": src_cls,
                "split": split,
                "width": cw,
                "height": ch,
            })

            if not do_rec:
                continue

            clean_text = rapid_text
            conf = rapid_conf
            label_engine = "rapidocr"

            if use_viet and line_idx < 10:
                try:
                    vt, vp = vietocr.predict(crop_pil, return_prob=True)
                    clean_text = _clean_ocr_text_line(vt)
                    conf = float(vp) if vp is not None and not np.isnan(vp) else 0.0
                    label_engine = "vietocr"
                    vietocr_lines_done += 1
                except Exception:
                    pass

            if clean_text:
                doc_lines.append(clean_text)

            # Đưa vào tập huấn luyện chuẩn VietOCR nếu hợp lệ theo vocab và độ tin cậy cao
            min_thr = 0.78 if label_engine == "vietocr" else 0.88
            if len(clean_text) < 2 or len(clean_text) > 120:
                continue
            if conf < min_thr:
                skipped_low_conf += 1
                continue
            if any(ch_c not in vocab_set for ch_c in clean_text):
                skipped_chars += 1
                continue

            ann_line = f"{rel_name}\t{clean_text}"
            if split == "val":
                val_ann.append(ann_line)
            else:
                train_ann.append(ann_line)

            meta_rows.append({
                "rel_path": rel_name,
                "text": clean_text,
                "confidence": round(conf, 4),
                "label_engine": label_engine,
                "doc_id": doc_id,
                "source_class": src_cls,
                "split": split,
                "width": cw,
                "height": ch,
            })

        if doc_lines:
            doc_full_texts.append({
                "doc_id": doc_id,
                "source_class": src_cls,
                "text": "\n".join(doc_lines),
            })

        if doc_idx % 25 == 0 or doc_idx == len(doc_images):
            print(
                f"  -> OCR tiến độ {doc_idx}/{len(doc_images)} ảnh | tổng crop={len(all_rapid_rows)} | "
                f"nhãn chuẩn: train={len(train_ann)}, val={len(val_ann)} (vietocr={vietocr_lines_done})",
                flush=True,
            )

    (OCR_OUT / "train_annotation.txt").write_text("\n".join(train_ann) + "\n", encoding="utf-8")
    (OCR_OUT / "val_annotation.txt").write_text("\n".join(val_ann) + "\n", encoding="utf-8")
    pd.DataFrame(meta_rows).to_csv(OCR_OUT / "ocr_lines_metadata.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame(all_rapid_rows).to_csv(OCR_OUT / "all_crops_rapidocr.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame(doc_full_texts).to_csv(OCR_OUT / "ocr_documents_fulltext.csv", index=False, encoding="utf-8-sig")

    summary = {
        "source_documents": len(doc_images),
        "documents_with_text": len(doc_full_texts),
        "total_cropped_images": len(all_rapid_rows),
        "total_labeled_lines": len(train_ann) + len(val_ann),
        "train_lines": len(train_ann),
        "val_lines": len(val_ann),
        "vietocr_refined_lines": vietocr_lines_done,
        "train_docs": len(shuffled_docs) - len(val_doc_set),
        "val_docs": len(val_doc_set),
        "skipped_low_conf": skipped_low_conf,
        "skipped_out_of_vocab": skipped_chars,
        "vietocr_vocab_size": len(vocab_set),
    }
    (OCR_OUT / "ocr_dataset_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"  -> Hoàn tất OCR dataset: {summary['total_cropped_images']} ảnh cắt dòng, "
        f"{summary['total_labeled_lines']} nhãn hợp lệ (train={summary['train_lines']}, val={summary['val_lines']})",
        flush=True,
    )
    return summary, doc_full_texts


def _strip_accents(s: str) -> str:
    d = unicodedata.normalize("NFD", (s or "").lower())
    return "".join(c for c in d if unicodedata.category(c) != "Mn").replace("đ", "d")


def infer_high_precision_criterion(text: str, source_class: str) -> Optional[str]:
    """Chỉ gán nhãn tự động cho các mẫu OCR thật có tín hiệu quy chế DUT cực kỳ rõ ràng (precision cao)."""
    norm = _strip_accents(text)
    if len(norm) < 25:
        return None
    if source_class == "GIAY_HIEN_MAU" or "hien mau" in norm:
        return "MUC_12"
    if any(k in norm for k in ("nghien cuu khoa hoc", "nckh", "olympic", "hackathon", "code league", "lap trinh", "acm", "icpc")):
        return "MUC_5"
    if any(k in norm for k in ("tinh nguyen", "mua he xanh", "tiep suc mua thi", "xuan tinh nguyen", "thien nguyen", "hien mau", "marathon", "than thien moi truong", "giam rac nhua")):
        return "MUC_12"
    if any(k in norm for k in ("van nghe", "the thao", "hoi thao", "giai bong", "ca mua nhac", "giao luu van hoa")):
        return "MUC_9"
    if any(k in norm for k in ("ban to chuc", "cong tac vien", "cong tac to chuc", "ho tro to chuc")):
        return "MUC_13"
    if any(k in norm for k in ("tuyen truyen phap luat", "an toan giao thong", "phong chong ma tuy", "te nan xa hoi")):
        return "MUC_10"
    if any(k in norm for k in ("sinh hoat cong dan", "ky nang mem", "tap huan ky nang", "giao duc chinh tri")):
        return "MUC_8"
    if any(k in norm for k in ("cau lac bo hoc thuat", "clb hoc thuat", "khoi nghiep", "startup")):
        return "MUC_4"
    return None


def _redact_pii(text: str) -> str:
    """Ẩn danh cơ bản tên/MSSV/CCCD khi đưa text OCR vào dataset huấn luyện Model 1."""
    out = re.sub(r"\b\d{9,12}\b", "[MSSV_CCCD]", text)
    out = re.sub(
        r"(?im)^(họ\s*(?:và\s*)?tên|sinh\s*viên|ông/bà|chứng\s*nhận\s*sinh\s*viên)\s*[:\-].*$",
        r"\1: [SINH_VIEN]",
        out,
    )
    return re.sub(r"\s+", " ", out).strip()


def build_activity_dataset(doc_full_texts: list[dict]) -> dict:
    """
    Bước 3: Gom dataset phân loại 11 tiêu chí Rubric DUT:
    - Giữ nguyên 100% tập val.csv (52 mẫu) & test.csv (52 mẫu) chuẩn gốc để so sánh công bằng.
    - Mở rộng tập train.csv bằng các mẫu OCR thật mới (đã ẩn danh PII) + các mẫu song ngữ thực tế.
    """
    print("[3/3] Đang gom Activity Classification dataset (11 lớp Rubric DUT)...", flush=True)
    ACT_OUT.mkdir(parents=True, exist_ok=True)

    train_base = pd.read_csv(EXISTING_ACT_DIR / "train.csv")
    val_base = pd.read_csv(EXISTING_ACT_DIR / "val.csv")
    test_base = pd.read_csv(EXISTING_ACT_DIR / "test.csv")

    existing_texts_norm = set(
        _strip_accents(t)[:120]
        for df in (train_base, val_base, test_base)
        for t in df["text"].astype(str).tolist()
    )

    added_rows: list[dict] = []
    # 3A. Thêm mẫu từ OCR tài liệu thật vừa trích xuất (chỉ đưa vào train, không chạm val/test!)
    for item in doc_full_texts:
        lbl = infer_high_precision_criterion(item["text"], item["source_class"])
        if not lbl:
            continue
        redacted = _redact_pii(item["text"])
        key = _strip_accents(redacted)[:120]
        if len(redacted) < 30 or key in existing_texts_norm:
            continue
        existing_texts_norm.add(key)
        added_rows.append({
            "doc_id": f"UOCR-{item['doc_id']}",
            "group_id": f"uocr_{item['doc_id']}",
            "text": redacted[:1200],
            "criterion_label": lbl,
            "label_source": "UNIFIED_REAL_OCR",
        })

    # 3B. Thêm các mẫu song ngữ Anh-Việt thực tế hay gặp ở ĐHĐN (Marathon, Volunteer, Hackathon, Cultural Festival)
    bilingual_real_samples = [
        ("MUC_12", "GIẤY CHỨNG NHẬN TÌNH NGUYỆN VIÊN VOLUNTEER CERTIFICATE đã hoàn thành xuất sắc nhiệm vụ tại for duty finishing his/her role as volunteer at VnExpress Marathon Da Nang 2025"),
        ("MUC_12", "GIẤY CHỨNG NHẬN Đã tham gia và có những đóng góp tích cực cho Chương trình Triển khai mô hình Sinh viên với vật dụng thân thiện môi trường ĐOÀN TRƯỜNG ĐẠI HỌC KINH TẾ"),
        ("MUC_12", "GIẤY CHỨNG NHẬN TÌNH NGUYỆN VIÊN Chiến dịch Mùa hè xanh và hoạt động phục vụ cộng đồng năm học 2025 2026 tình nguyện vì cộng đồng"),
        ("MUC_9", "GIẤY CHỨNG NHẬN ĐÃ THAM GIA NGÀY HỘI GIAO LƯU VĂN HÓA QUỐC TẾ DUE 2025 Hội Sinh viên Đại học Đà Nẵng giao lưu văn hóa văn nghệ"),
        ("MUC_5", "CERTIFICATE OF ACHIEVEMENT Hackathon Da Nang Code League 2025 cuộc thi lập trình sinh viên nghiên cứu khoa học công nghệ"),
        ("MUC_13", "GIẤY CHỨNG NHẬN Đã tham gia và có đóng góp tích cực cho công tác tổ chức Chương trình Chào đón Tân sinh viên Ban tổ chức Cộng tác viên"),
    ]
    for idx, (lbl, txt) in enumerate(bilingual_real_samples, start=1):
        key = _strip_accents(txt)[:120]
        if key not in existing_texts_norm:
            existing_texts_norm.add(key)
            added_rows.append({
                "doc_id": f"BILING-{idx:03d}",
                "group_id": f"biling_{idx:03d}",
                "text": txt,
                "criterion_label": lbl,
                "label_source": "BILINGUAL_CURATED",
            })

    cols = list(train_base.columns)
    norm_added = []
    for row in added_rows:
        norm_row = {c: row.get(c, "") for c in cols}
        norm_added.append(norm_row)

    train_merged = pd.concat([train_base, pd.DataFrame(norm_added, columns=cols)], ignore_index=True) if norm_added else train_base.copy()
    all_merged = pd.concat([train_merged, val_base, test_base], ignore_index=True)

    train_merged.to_csv(ACT_OUT / "train.csv", index=False, encoding="utf-8-sig")
    val_base.to_csv(ACT_OUT / "val.csv", index=False, encoding="utf-8-sig")
    test_base.to_csv(ACT_OUT / "test.csv", index=False, encoding="utf-8-sig")
    all_merged.to_csv(ACT_OUT / "labeled_all.csv", index=False, encoding="utf-8-sig")

    summary = {
        "total_labeled": int(len(all_merged)),
        "train_count": int(len(train_merged)),
        "val_count": int(len(val_base)),
        "test_count": int(len(test_base)),
        "added_to_train": int(len(norm_added)),
        "criterion_distribution_train": train_merged["criterion_label"].value_counts().to_dict(),
        "criterion_distribution_all": all_merged["criterion_label"].value_counts().to_dict(),
        "label_sources": all_merged["label_source"].value_counts().to_dict() if "label_source" in all_merged.columns else {},
    }
    (ACT_OUT / "activity_dataset_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"  -> Hoàn tất Activity dataset: tổng {summary['total_labeled']} mẫu "
        f"(train={summary['train_count']} [+{summary['added_to_train']} mới], val={summary['val_count']}, test={summary['test_count']})",
        flush=True,
    )
    return summary


def main() -> None:
    OUT_ROOT.mkdir(parents=True, exist_ok=True)
    cv_summary, doc_images = build_cv_dataset()
    ocr_summary, doc_full_texts = build_ocr_line_dataset(doc_images)
    act_summary = build_activity_dataset(doc_full_texts)

    master = {
        "cv_dataset": cv_summary,
        "ocr_dataset": ocr_summary,
        "activity_dataset": act_summary,
    }
    (OUT_ROOT / "unified_dataset_manifest.json").write_text(
        json.dumps(master, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("\n=== HOÀN TẤT GOM TOÀN BỘ DATASET ===", flush=True)
    print(json.dumps(master, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
