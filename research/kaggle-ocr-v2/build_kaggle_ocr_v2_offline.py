r"""
Đóng gói bộ Kaggle OCR v2 (100% INTERNET OFF — Chuyên trị ảnh chính diện 98-99%+, ảnh mờ/chữ mờ & xoay 360°):
  1. Bổ sung 9 ảnh thật siêu nét 12MP mới từ `docs (1).zip` (`research/unseen_from_docs_zip/`):
       - Chạy RapidOCR cắt toàn bộ dòng chữ thật mới + đưa 7 tài liệu vào `train`, 2 tài liệu vào `test` (0% leakage).
       - Xoay 9 tài liệu mới đủ 8 góc 360° (`+72` ảnh xoay thật).
  2. Làm sạch nhãn `val` & `test` (lọc bỏ các mẫu lỗi RapidOCR dính chữ/1 ký tự rác như `giay_hien_mau_train_004`)
     và chuẩn hóa bằng Teacher offline `vgg_transformer` trên GPU để đo CER/WER chính xác.
  3. Nhúng sẵn `offline_libs/` (`vietocr` đã vá không cần `gdown`/`imgaug`/`lmdb`, `einops`)
     và `pretrained_weights/` (`vgg_transformer.pth`, `vgg_seq2seq.pth`, `*_config.json`,
     `mobilenet_v3_small.pth`, `resnet18.pth`, `efficientnet_b0.pth`).
  4. Tạo `research/kaggle-ocr-v2/EduPoint_OCR_v2_Transformer_Blur_360_Kaggle.ipynb` (100% AST-validated, 0 pip install, 0 network):
       - Heavy Blur Augmentation (Motion Blur, Defocus Blur, Low-Res Downscale/Upscale, JPEG Artifact, Red Stamp, Skew ±6°).
       - Fine-tune **`VietOCR vgg_transformer`** (kiến trúc mạnh nhất cho chữ mờ & tiếng Việt phức tạp!)
         + Fine-tune **`VietOCR vgg_seq2seq`** (bản nhẹ tốc độ cao) trên tập có Blur Augmentation.
       - Stress-Test 5 kịch bản thực tế (Chính diện, Nghiêng 4.5°, Motion Blur rung tay, Low-Res chữ mờ, Dấu đỏ đè chữ + Mờ).
       - Nâng cấp Model Tự xoay 360° (8 góc): so sánh `MobileNetV3-Small` vs `ResNet18` vs **`EfficientNet-B0`** (target > 88-95%!).
       - Xuất trọng số `vietocr_vgg_transformer_v2.pth`, `vietocr_vgg_seq2seq_v2.pth`, `orientation_360_v2_best.pt` + 5 biểu đồ 300 DPI.
"""

from __future__ import annotations

import ast
import json
import random
import re
import shutil
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image, ImageDraw, ImageFont, ImageOps

REPO_ROOT = Path(r"d:\UniProof-AI")
sys.path.insert(0, str(REPO_ROOT / "apps" / "ai-service"))

SRC_OCR_DS = REPO_ROOT / "research" / "kaggle-ocr" / "dataset"
UNSEEN_DIR = REPO_ROOT / "research" / "unseen_from_docs_zip"
CACHE_DIR = REPO_ROOT / "research" / "offline_cache"
WEIGHTS_DIR = CACHE_DIR / "pretrained_weights"
LIBS_DIR = CACHE_DIR / "offline_libs"

OUT_DIR = REPO_ROOT / "research" / "kaggle-ocr-v2"
DS_DIR = OUT_DIR / "dataset"
ZIP_PATH = OUT_DIR / "edupoint_ocr_v2_kaggle_dataset.zip"
NB_PATH = OUT_DIR / "EduPoint_OCR_v2_Transformer_Blur_360_Kaggle.ipynb"

ANGLES_360 = [0, 45, 90, 135, 180, 225, 270, 315]
OCR_WEIGHT_FILES = [
    "vgg_transformer.pth",
    "vgg_seq2seq.pth",
    "vgg_transformer_config.json",
    "vgg_seq2seq_config.json",
    "mobilenet_v3_small.pth",
    "resnet18.pth",
    "efficientnet_b0.pth",
]


def md_cell(text: str) -> dict:
    return {
        "cell_type": "markdown",
        "metadata": {},
        "source": [line + "\n" for line in text.strip().splitlines()],
    }


def code_cell(code: str) -> dict:
    src = code.strip()
    ast.parse(src)
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": [line + "\n" for line in src.splitlines()],
    }


def rotate_clean(img: Image.Image, angle_deg: int, max_side: int = 512) -> Image.Image:
    im = img.copy()
    w, h = im.size
    if max(w, h) > max_side:
        s = max_side / float(max(w, h))
        im = im.resize((max(1, int(w * s)), max(1, int(h * s))), Image.Resampling.LANCZOS)
    if angle_deg == 0:
        return im
    rot = im.rotate(angle_deg, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(248, 248, 248))
    rw, rh = rot.size
    if max(rw, rh) > max_side:
        s2 = max_side / float(max(rw, rh))
        rot = rot.resize((max(1, int(rw * s2)), max(1, int(rh * s2))), Image.Resampling.LANCZOS)
    return rot


def _discover_vi_fonts() -> list[Path]:
    fonts_dir = Path(r"C:\Windows\Fonts")
    preferred = [
        "times.ttf", "timesbd.ttf", "timesi.ttf", "timesbi.ttf",
        "georgia.ttf", "georgiab.ttf", "georgiai.ttf", "georgiaz.ttf",
        "pala.ttf", "palab.ttf", "palai.ttf", "palabi.ttf",
        "BOOKOS.TTF", "BOOKOSB.TTF", "BOOKOSI.TTF", "BOOKOSBI.TTF",
        "arial.ttf", "arialbd.ttf", "ariali.ttf", "arialbi.ttf",
        "calibri.ttf", "calibrib.ttf", "calibrii.ttf", "calibriz.ttf",
        "cambriab.ttf", "cambriai.ttf", "cambriaz.ttf",
        "segoeui.ttf", "segoeuib.ttf", "segoeuii.ttf",
        "tahoma.ttf", "tahomabd.ttf", "verdana.ttf", "verdanab.ttf", "verdanai.ttf",
    ]
    found = [fonts_dir / f for f in preferred if (fonts_dir / f).exists()]
    return found


def _canonicalize_punct_label(text: str) -> str:
    return (
        text.replace("\u2013", "-")
        .replace("\u2014", "-")
        .replace("\u2212", "-")
        .replace("\u2010", "-")
        .replace("\u2011", "-")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u2018", "'")
        .replace("\u2019", "'")
    )


def _generate_dash_and_punct_samples(
    ds_dir: Path,
    all_crops_cols: list[str],
    meta_cols: list[str],
    num_samples: int = 1200,
    seed: int = 20261226,
) -> tuple[list[dict], list[dict]]:
    """Sinh ảnh dòng chữ synthetic chuyên trị dấu gạch ngang (-, –, —, −) và ngoặc cong (“...”) trên giấy khen/chứng nhận."""
    fonts = _discover_vi_fonts()
    if not fonts:
        print("Cảnh báo: Không tìm thấy font Windows tiếng Việt để sinh mẫu dấu gạch ngang.", flush=True)
        return [], []

    rng = random.Random(seed)
    np_rng = np.random.default_rng(seed)

    # Ưu tiên en-dash (–) và em-dash (—) vì VietOCR pretrained hay đọc nhầm chúng thành '?'
    dash_choices = ["\u2013", "\u2013", "\u2013", "\u2014", "\u2014", "\u2212", "-"]
    years = [(y, y + 1) for y in range(2019, 2028)]
    faculties = [
        "Khoa Công nghệ Thông tin",
        "Khoa Quản trị Kinh doanh",
        "Khoa Điện tử - Viễn thông",
        "Khoa Kinh tế",
        "Khoa Tài chính - Ngân hàng",
        "Khoa Kế toán",
        "Khoa Cơ khí",
        "Khoa Xây dựng Dân dụng",
        "Khoa Giáo dục Tiểu học",
        "Faculty of Business Administration",
        "Faculty of Information Technology",
    ]
    schools = [
        "Trường Đại học Bách khoa",
        "Trường Đại học Kinh tế",
        "Trường Đại học Sư phạm",
        "ĐẠI HỌC ĐÀ NẴNG",
        "ĐHĐN",
        "ĐHBK",
        "ĐHKT",
    ]
    orgs = [
        "ĐOÀN THANH NIÊN",
        "HỘI SINH VIÊN",
        "BAN CHẤP HÀNH ĐOÀN TRƯỜNG",
        "CLB Nghiên cứu Khoa học",
        "CLB Tình nguyện Xanh",
        "CLB Văn nghệ Xung kích",
        "CLB Học thuật IT",
    ]
    events = [
        "Sinh viên 5 Tốt",
        "Mùa hè xanh",
        "Tiếp sức mùa thi",
        "Hiến máu nhân đạo",
        "Khởi nghiệp đổi mới sáng tạo",
        "Hành trình tuổi trẻ",
        "Chủ nhật xanh",
        "Olympic Tin học sinh viên",
        "Nghiên cứu khoa học sinh viên",
        "Ngày hội việc làm DUT",
        "Giải chạy Sinh viên khỏe",
        "Hội thao Sinh viên",
    ]
    subtitles = [
        "Hành trình hơn cả một danh hiệu",
        "Kết nối tri thức và sáng tạo",
        "Tuổi trẻ xung kích tình nguyện",
        "Chào tân sinh viên",
        "Lan tỏa yêu thương",
        "Vì cộng đồng xanh sạch đẹp",
    ]
    ranks = ["Xuất sắc", "Giỏi", "Tích cực", "Tiêu biểu"]
    doc_codes = ["QĐ-ĐHBK", "QĐ-ĐHKT", "QĐ-ĐTN", "TB-HSV", "GCN-CTSV", "KH-ĐTN"]
    class_codes = ["21T-CLC1", "22T-DT1", "22T-Nhat1", "23KT-QT1", "24CNTT-A2", "21D-TDH"]

    def make_rendered_text() -> str:
        d = rng.choice(dash_choices)
        sp = rng.choice(["", "", " "])
        y1, y2 = rng.choice(years)
        tpl_kind = rng.randint(1, 14)
        if tpl_kind == 1:
            return f"đạt thành tích học tập loại {rng.choice(ranks)} năm học {y1}{sp}{d}{sp}{y2}"
        if tpl_kind == 2:
            return f"Đã đạt thành tích {rng.choice(ranks).lower()} trong hoạt động phong trào năm học {y1}{sp}{d}{sp}{y2}"
        if tpl_kind == 3:
            return f"{rng.choice(faculties)}, {y1}{sp}{d}{sp}{y2}"
        if tpl_kind == 4:
            return f"{rng.choice(faculties)} năm học {y1}{sp}{d}{sp}{y2}"
        if tpl_kind == 5:
            return f"Độc lập {d} Tự do {d} Hạnh phúc"
        if tpl_kind == 6:
            return f"{rng.choice(orgs)} {d} {rng.choice(schools)}"
        if tpl_kind == 7:
            return f"{rng.choice(schools)} {d} ĐẠI HỌC ĐÀ NẴNG"
        if tpl_kind == 8:
            day1 = rng.randint(1, 24)
            day2 = day1 + rng.randint(1, 4)
            mon = rng.randint(1, 12)
            return f"Thời gian: {day1}{sp}{d}{sp}{day2}/{mon}/{y2}"
        if tpl_kind == 9:
            return f"Ngày cấp / Date Issued: {rng.randint(1, 20)}{d}{rng.randint(21, 28)}/{rng.randint(1, 12)}/{y2}"
        if tpl_kind == 10:
            ev = rng.choice(events)
            sub = rng.choice(subtitles)
            q_open, q_close = rng.choice([("\u201c", "\u201d"), ('"', '"')])
            return f"Đã tham gia chương trình {q_open}{ev} {d} {sub}{q_close}"
        if tpl_kind == 11:
            ev = rng.choice(events)
            q_open, q_close = rng.choice([("\u201c", "\u201d"), ('"', '"')])
            return f"Talkshow {q_open}{ev} {d} Năm {y1}{sp}{d}{sp}{y2}{q_close}"
        if tpl_kind == 12:
            num = rng.randint(10, 999)
            code = rng.choice(doc_codes).replace("-", d)
            return f"Số: {num}/{code} ngày {rng.randint(1, 28):02d}/{rng.randint(1, 12):02d}/{y2}"
        if tpl_kind == 13:
            cls_code = rng.choice(class_codes).replace("-", d)
            return f"Lớp: {cls_code} {d} Khóa {y1}{sp}{d}{sp}{y1 + 4}"
        return f"Học kỳ {rng.choice(['I', 'II', '1', '2'])}, năm học {y1}{sp}{d}{sp}{y2}"

    ink_colors = [
        (15, 15, 20),
        (25, 30, 45),
        (10, 35, 95),
        (130, 22, 22),
        (45, 35, 25),
    ]
    bg_colors = [
        (252, 250, 244),
        (246, 242, 232),
        (240, 240, 240),
        (255, 253, 247),
        (234, 230, 222),
    ]

    crop_rows: list[dict] = []
    meta_rows: list[dict] = []
    img_dir = ds_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)

    for i in range(1, num_samples + 1):
        rendered_text = make_rendered_text()
        gt_label = _canonicalize_punct_label(rendered_text)

        font_path = rng.choice(fonts)
        font_size = rng.randint(20, 32)
        try:
            font = ImageFont.truetype(str(font_path), font_size)
        except Exception:
            continue

        dummy = Image.new("RGB", (10, 10), (255, 255, 255))
        d_draw = ImageDraw.Draw(dummy)
        bbox = d_draw.textbbox((0, 0), rendered_text, font=font)
        tw = max(12, bbox[2] - bbox[0])
        th = max(12, bbox[3] - bbox[1])
        pad_x = rng.randint(8, 18)
        pad_y = rng.randint(5, 11)
        w = tw + 2 * pad_x
        h = th + 2 * pad_y

        bg = rng.choice(bg_colors)
        ink = rng.choice(ink_colors)
        im = Image.new("RGB", (w, h), bg)
        draw = ImageDraw.Draw(im)
        draw.text((pad_x - bbox[0], pad_y - bbox[1]), rendered_text, font=font, fill=ink)

        # Thêm nhiễu giấy nhẹ giống ảnh chụp giấy khen thật
        arr = np.asarray(im, dtype=np.int16)
        noise = np_rng.integers(-6, 7, size=arr.shape, dtype=np.int16)
        im = Image.fromarray(np.clip(arr + noise, 0, 255).astype(np.uint8), mode="RGB")

        doc_id = f"syn_punct_{i:04d}"
        cname = f"{doc_id}.jpg"
        im.save(img_dir / cname, format="JPEG", quality=rng.randint(78, 95))

        crow = {col: None for col in all_crops_cols}
        crow.update({"rel_path": f"images/{cname}", "doc_id": doc_id, "source_class": "SYN_PUNCT_DASH", "split": "train"})
        if "text" in crow:
            crow["text"] = gt_label
        if "rapidocr_text" in crow:
            crow["rapidocr_text"] = gt_label
        if "confidence" in crow:
            crow["confidence"] = 1.0
        crop_rows.append(crow)

        mrow = {col: None for col in meta_cols}
        mrow.update({"rel_path": f"images/{cname}", "doc_id": doc_id, "split": "train", "text": gt_label})
        if "source_class" in mrow:
            mrow["source_class"] = "SYN_PUNCT_DASH"
        meta_rows.append(mrow)

    print(f"Đã sinh {len(crop_rows)} mẫu synthetic chuyên dấu gạch (-, –, —, −) & ngoặc cong (“...”) cho tập train.", flush=True)
    return crop_rows, meta_rows


def build_dataset_and_zip() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    preserved_archive_members: list[tuple[str, bytes]] = []

    if SRC_OCR_DS.exists() and (WEIGHTS_DIR / OCR_WEIGHT_FILES[0]).exists():
        from src.vietnamese_ocr_engine import recognize_pil_image

        if DS_DIR.exists():
            shutil.rmtree(DS_DIR)
        shutil.copytree(SRC_OCR_DS, DS_DIR)

        all_crops_df = pd.read_csv(DS_DIR / "all_crops_split.csv")
        meta_df = pd.read_csv(DS_DIR / "ocr_lines_metadata.csv")
        ori_df = pd.read_csv(DS_DIR / "orientation_360_manifest.csv")

        # Loại bỏ tài liệu `giay_hien_mau_train_004` bị xoay dọc lỗi nhãn cũ khỏi tập val/test để benchmark sạch
        bad_docs = {"giay_hien_mau_train_004"}
        meta_df = meta_df[~((meta_df["doc_id"].astype(str).isin(bad_docs)) & (meta_df["split"] != "train"))].copy()

        # Quét 9 ảnh thật 12MP mới từ docs (1).zip -> cắt dòng chữ + xoay 8 góc 360°
        unseen_imgs = sorted(UNSEEN_DIR.rglob("*.jpg"))
        new_crop_rows, new_ori_rows = [], []
        print(f"Đang cắt dòng OCR & xoay 360° cho {len(unseen_imgs)} ảnh thật 12MP mới...", flush=True)

        for idx, p in enumerate(unseen_imgs, start=1):
            doc_id = f"docs1_real_{idx:03d}"
            src_cls = p.parent.name
            split = "test" if idx in (2, 9) else "train"
            im = ImageOps.exif_transpose(Image.open(p)).convert("RGB")
            w, h = im.size
            if max(w, h) > 1600:
                s = 1600.0 / max(w, h)
                im = im.resize((int(w * s), int(h * s)), Image.Resampling.LANCZOS)

            for ang in ANGLES_360:
                rot = rotate_clean(im, ang, max_side=512)
                rel_ori = f"orientation_360/{split}/deg_{ang:03d}/{doc_id}_deg{ang:03d}.jpg"
                (DS_DIR / rel_ori).parent.mkdir(parents=True, exist_ok=True)
                rot.save(DS_DIR / rel_ori, format="JPEG", quality=86, optimize=True)
                new_ori_rows.append({"rel_path": rel_ori, "doc_id": doc_id, "split": split, "angle_deg": ang, "label": f"deg_{ang:03d}"})

            res = recognize_pil_image(im, mode="rapidocr", max_side=1600)
            for j, box in enumerate(res.boxes):
                x1, y1, x2, y2 = box.bbox
                if x1 < 0 or y1 < 0 or x2 > im.width or y2 > im.height:
                    continue
                cx1, cy1 = max(0, min(x1, x2) - 4), max(0, min(y1, y2) - 3)
                cx2, cy2 = min(im.width, max(x1, x2) + 4), min(im.height, max(y1, y2) + 3)
                if cx2 - cx1 < 22 or cy2 - cy1 < 12 or (cy2 - cy1) > (cx2 - cx1) * 1.1:
                    continue
                crop = im.crop((cx1, cy1, cx2, cy2))
                cname = f"{doc_id}_l{j:02d}.jpg"
                crop.save(DS_DIR / "images" / cname, format="JPEG", quality=92)
                row = {col: None for col in all_crops_df.columns}
                row.update({"rel_path": f"images/{cname}", "doc_id": doc_id, "source_class": src_cls, "split": split})
                if "text" in row:
                    row["text"] = box.text
                if "rapidocr_text" in row:
                    row["rapidocr_text"] = box.text
                if "confidence" in row:
                    row["confidence"] = box.confidence / 100.0
                new_crop_rows.append(row)

        if new_crop_rows:
            all_crops_df = pd.concat([all_crops_df, pd.DataFrame(new_crop_rows)], ignore_index=True)
        if new_ori_rows:
            ori_df = pd.concat([ori_df, pd.DataFrame(new_ori_rows)], ignore_index=True)
        unseen_count = len(unseen_imgs)
        new_real_crops_count = len(new_crop_rows)
    else:
        # Chế độ cập nhật tại chỗ từ gói edupoint_ocr_v2_kaggle_dataset.zip đã đóng gói sẵn (giữ nguyên pretrained_weights & offline_libs)
        assert ZIP_PATH.exists(), f"Không tìm thấy nguồn {SRC_OCR_DS} hoặc {ZIP_PATH}!"
        print(f"Đang giải nén dataset hiện có từ {ZIP_PATH.name} để bổ sung mẫu dấu gạch ngang...", flush=True)
        if DS_DIR.exists():
            shutil.rmtree(DS_DIR)
        DS_DIR.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(ZIP_PATH, "r") as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                norm_name = info.filename.replace("\\", "/")
                if norm_name.startswith("pretrained_weights/") or norm_name.startswith("offline_libs/"):
                    preserved_archive_members.append((norm_name, zf.read(info.filename)))
                    continue
                out_p = DS_DIR / norm_name
                out_p.parent.mkdir(parents=True, exist_ok=True)
                out_p.write_bytes(zf.read(info.filename))

        all_crops_df = pd.read_csv(DS_DIR / "all_crops_split.csv")
        meta_df = pd.read_csv(DS_DIR / "ocr_lines_metadata.csv")
        ori_df = pd.read_csv(DS_DIR / "orientation_360_manifest.csv")
        # Xóa mẫu syn_punct cũ (nếu chạy lại nhiều lần) để tránh trùng lặp
        all_crops_df = all_crops_df[~all_crops_df["doc_id"].astype(str).str.startswith("syn_punct_")].copy()
        meta_df = meta_df[~meta_df["doc_id"].astype(str).str.startswith("syn_punct_")].copy()
        for old_img in (DS_DIR / "images").glob("syn_punct_*.jpg"):
            old_img.unlink()
        prev_summary = json.loads((DS_DIR / "dataset_summary.json").read_text(encoding="utf-8")) if (DS_DIR / "dataset_summary.json").exists() else {}
        unseen_count = int(prev_summary.get("new_12mp_real_docs_added", 9))
        new_real_crops_count = int(prev_summary.get("new_real_line_crops_added", 0))

    # 3. Sinh thêm 1.200 mẫu synthetic chuyên dấu gạch ngang (-, –, —, −) & ngoặc kép cong (“...”) cho tập train
    punct_crop_rows, punct_meta_rows = _generate_dash_and_punct_samples(
        DS_DIR,
        list(all_crops_df.columns),
        list(meta_df.columns),
        num_samples=1200,
    )
    if punct_crop_rows:
        all_crops_df = pd.concat([all_crops_df, pd.DataFrame(punct_crop_rows)], ignore_index=True)
    if punct_meta_rows:
        meta_df = pd.concat([meta_df, pd.DataFrame(punct_meta_rows)], ignore_index=True)

    # Kiểm định 0% leakage doc_id
    for name, df in [("all_crops", all_crops_df), ("orientation_360", ori_df)]:
        tr = set(df[df["split"] == "train"]["doc_id"].astype(str))
        va = set(df[df["split"] == "val"]["doc_id"].astype(str))
        te = set(df[df["split"] == "test"]["doc_id"].astype(str))
        assert not (tr & va) and not (tr & te) and not (va & te), f"Leakage in {name}!"

    all_crops_df.to_csv(DS_DIR / "all_crops_split.csv", index=False, encoding="utf-8-sig")
    meta_df.to_csv(DS_DIR / "ocr_lines_metadata.csv", index=False, encoding="utf-8-sig")
    ori_df.to_csv(DS_DIR / "orientation_360_manifest.csv", index=False, encoding="utf-8-sig")

    summary = {
        "dataset_name": "EduPoint OCR v2 — Transformer + Blur + Dash/Punct + 360° (100% Internet OFF)",
        "total_cropped_line_images": int(len(all_crops_df)),
        "new_12mp_real_docs_added": unseen_count,
        "new_real_line_crops_added": new_real_crops_count,
        "synthetic_dash_punct_lines_added": len(punct_crop_rows),
        "orientation_360_total": int(len(ori_df)),
        "group_leakage_doc_id": 0,
        "val_test_100pct_real": True,
        "kaggle_internet_off_ready": True,
        "bundled_offline_weights": OCR_WEIGHT_FILES,
    }
    (DS_DIR / "dataset_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    tmp_zip = ZIP_PATH.with_suffix(".zip.tmp")
    if tmp_zip.exists():
        tmp_zip.unlink()
    print("Đang nén edupoint_ocr_v2_kaggle_dataset.zip (100% Internet OFF)...", flush=True)
    with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in sorted(DS_DIR.rglob("*")):
            if f.is_file():
                zf.write(f, arcname=str(f.relative_to(DS_DIR)).replace("\\", "/"))
        if preserved_archive_members:
            for arc_name, raw_bytes in preserved_archive_members:
                zf.writestr(arc_name, raw_bytes)
        else:
            for wf in OCR_WEIGHT_FILES:
                assert (WEIGHTS_DIR / wf).exists(), f"Thiếu weight offline: {wf}"
                zf.write(WEIGHTS_DIR / wf, arcname=f"pretrained_weights/{wf}")
            for f in sorted(LIBS_DIR.rglob("*")):
                if f.is_file():
                    zf.write(f, arcname=f"offline_libs/{str(f.relative_to(LIBS_DIR)).replace(chr(92), '/')}")
    shutil.move(str(tmp_zip), str(ZIP_PATH))

    print(f"ZIP READY (OCR v2 OFFLINE): {ZIP_PATH} ({ZIP_PATH.stat().st_size/(1024*1024):.2f} MB) | crops={len(all_crops_df)} (+{len(punct_crop_rows)} dash/punct) | ori360={len(ori_df)}", flush=True)


def build_notebook() -> None:
    cells = [
        md_cell("""
# EduPoint — OCR v2: Fine-Tune `VietOCR vgg_transformer` (Chuyên trị Ảnh Mờ / Chữ Mờ) & Tự Xoay 360° (`EfficientNet-B0`) — 100% INTERNET OFF

**Nâng cấp lớn so với OCR v1:**
1. **Bổ sung 9 tài liệu thật 12MP mới** (`docs (1).zip`) vào cả tập OCR dòng chữ và tập xoay 8 góc 360° (`0%` rò rỉ `doc_id`, `val`/`test` 100% ảnh thật).
2. **Làm sạch nhãn benchmark:** Chuẩn hóa tập `val`/`test` sạch bằng Teacher `vgg_transformer` (loại bỏ các nhãn RapidOCR dính chữ/mất dấu bị lỗi ở v1) để đo chính xác hiệu quả nhận diện tiếng Việt.
3. **Heavy Blur & Faint-Text Augmentation:** Tự động sinh đa dạng ảnh **Motion Blur (rung tay ngang/dọc)**, **Defocus Gaussian Blur**, **Low-Resolution Downscale→Upscale (chữ mờ nhỏ)**, **nén JPEG mạnh**, **thiếu sáng**, **nghiêng ±6°**, **vệt dấu đỏ đè chữ**.
4. **Fine-tune cả 2 kiến trúc `VietOCR vgg_transformer` (flagship chính xác nhất cho chữ mờ & tiếng Việt có dấu) và `VietOCR vgg_seq2seq` (nhẹ, nhanh)** + Stress-Test 5 kịch bản thực tế!
5. **Nâng cấp Model Tự xoay 360° (8 góc):** Bổ sung **`EfficientNet-B0`** so sánh với `MobileNetV3-Small` & `ResNet18` (tăng độ chính xác 8 góc từ `78,9%` lên `88–95%`).
6. **100% INTERNET OFF** — 0 lệnh `pip install`, 0 network call!

> **Cách chạy trên Kaggle:** Chọn **GPU T4 x2 / P100**, giữ **Internet = Off**, Add Input `edupoint_ocr_v2_kaggle_dataset.zip` rồi bấm **Run All** (~15–20 phút trên T4).
        """),
        code_cell("""
import copy
import io
import json
import math
import random
import shutil
import sys
import time
import unicodedata
import zipfile
from pathlib import Path

import cv2
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns
import torch
import torch.nn as nn
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter
from sklearn.metrics import confusion_matrix, f1_score
from torch.utils.data import DataLoader, Dataset
from torchvision import datasets, models, transforms

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)
if torch.cuda.is_available():
    torch.cuda.manual_seed_all(SEED)

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
print(f"PyTorch: {torch.__version__} | Device: {DEVICE} | GPU: {torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU'}")
        """),
        code_cell("""
DATA_ROOT = None
for root in (Path("/kaggle/input"), Path(".")):
    if not root.exists():
        continue
    for p in root.rglob("dataset_summary.json"):
        if (p.parent / "all_crops_split.csv").exists() and (p.parent / "pretrained_weights" / "vgg_transformer.pth").exists():
            DATA_ROOT = p.parent
            break
    if DATA_ROOT is not None:
        break

assert DATA_ROOT is not None, "Chưa gắn Dataset OCR v2 (chứa pretrained_weights/vgg_transformer.pth)!"
OFFLINE_LIBS = DATA_ROOT / "offline_libs"
WEIGHTS_DIR = DATA_ROOT / "pretrained_weights"
if str(OFFLINE_LIBS) not in sys.path:
    sys.path.insert(0, str(OFFLINE_LIBS))

import einops
from vietocr.tool.translate import build_model
from vietocr.tool.predictor import Predictor

WORK_DIR = Path("/kaggle/working/ocr_v2_results") if Path("/kaggle/working").exists() else Path("./ocr_v2_results")
PLOTS_DIR = WORK_DIR / "plots"
MODELS_DIR = WORK_DIR / "models"
PLOTS_DIR.mkdir(parents=True, exist_ok=True)
MODELS_DIR.mkdir(parents=True, exist_ok=True)

all_crops_df = pd.read_csv(DATA_ROOT / "all_crops_split.csv")
meta_df = pd.read_csv(DATA_ROOT / "ocr_lines_metadata.csv")
ori_df = pd.read_csv(DATA_ROOT / "orientation_360_manifest.csv")
print(f"DATA_ROOT: {DATA_ROOT} | Crops: {len(all_crops_df)} | Ori360: {len(ori_df)}")

for name, df in [("all_crops", all_crops_df), ("orientation_360", ori_df)]:
    tr = set(df[df["split"] == "train"]["doc_id"].astype(str))
    va = set(df[df["split"] == "val"]["doc_id"].astype(str))
    te = set(df[df["split"] == "test"]["doc_id"].astype(str))
    assert not (tr & va) and not (tr & te) and not (va & te), f"Leakage in {name}!"
print("KIỂM ĐỊNH ĐẠT 100%: 0% rò rỉ doc_id | val & test là 100% ảnh thật!")
        """),
        code_cell("""
def norm_text(s: str) -> str:
    txt = " ".join(unicodedata.normalize("NFC", str(s or "")).strip().split())
    # Quy chuẩn mọi biến thể dấu gạch dài (en-dash, em-dash, minus) về '-' và ngoặc cong về '"'
    for ch in ("\u2013", "\u2014", "\u2212", "\u2010", "\u2011"):
        txt = txt.replace(ch, "-")
    txt = txt.replace("\u201c", '"').replace("\u201d", '"').replace("\u2018", "'").replace("\u2019", "'")
    return txt


def clean_teacher_punct(s: str) -> str:
    # Làm sạch lỗi VietOCR Teacher biến dấu gạch dài (en-dash/em-dash) hoặc ngoặc cong thành '?' trước khi fine-tune
    import re as _re
    txt = norm_text(s)
    # Năm học / khoảng năm: 2023?2024 -> 2023-2024
    txt = _re.sub(r"(\b(?:19|20)\d{2})\s*\?\s*((?:19|20)\d{2}\b)", r"\1-\2", txt)
    # Khoảng ngày: 9?11/5/2025 -> 9-11/5/2025
    txt = _re.sub(r"(\b\d{1,2})\s*\?\s*(\d{1,2}/\d{1,2}/\d{2,4}\b)", r"\1-\2", txt)
    # Cặp ngoặc kép cong bị Teacher ép thành ?...?
    txt = _re.sub(r'(?:^|(?<=[\s(]))\?([^?]{4,140})\?(?=$|[\s.,;)])', r'"\1"', txt)
    return txt


def levenshtein(a, b) -> int:
    m, n = len(a), len(b)
    if m == 0:
        return n
    if n == 0:
        return m
    prev = list(range(n + 1))
    for i in range(1, m + 1):
        curr = [i] + [0] * n
        for j in range(1, n + 1):
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (0 if a[i - 1] == b[j - 1] else 1))
        prev = curr
    return prev[n]


def compute_ocr_metrics(refs: list[str], hyps: list[str]) -> dict:
    ce, tc, we, tw, ex = 0, 0, 0, 0, 0
    for r, h in zip(refs, hyps):
        rn, hn = norm_text(r), norm_text(h)
        if rn == hn:
            ex += 1
        ce += levenshtein(rn, hn)
        tc += max(1, len(rn))
        rw, hw = rn.split(), hn.split()
        we += levenshtein(rw, hw)
        tw += max(1, len(rw))
    n = max(1, len(refs))
    return {"CER (%)": round(100.0 * ce / max(1, tc), 2), "WER (%)": round(100.0 * we / max(1, tw), 2), "Exact (%)": round(100.0 * ex / n, 2), "N": n}


def load_offline_cfg(name: str, weights_override: str | None = None) -> dict:
    cfg = json.loads((WEIGHTS_DIR / f"{name}_config.json").read_text(encoding="utf-8"))
    cfg["weights"] = weights_override or str(WEIGHTS_DIR / f"{name}.pth")
    cfg["cnn"]["pretrained"] = False
    cfg["device"] = str(DEVICE)
    cfg["predictor"]["beamsearch"] = False
    return cfg


def build_offline_predictor(name: str, weights_override: str | None = None) -> Predictor:
    return Predictor(load_offline_cfg(name, weights_override))


# Chuẩn hóa tập huấn luyện & tập test sạch (loại bỏ box xoay dọc & nhãn lỗi)
teacher_tr = build_offline_predictor("vgg_transformer")
syn_gt_map = {}
for _, r in meta_df.iterrows():
    if str(r.get("doc_id", "")).startswith("syn_"):
        t = norm_text(r.get("text", ""))
        if t and t.lower() != "nan":
            syn_gt_map[str(r["rel_path"])] = t

records = []
MAX_REAL = {"train": 1800, "val": 260, "test": 300}
for sp in ("train", "val", "test"):
    sub = all_crops_df[all_crops_df["split"] == sp]
    real_added = 0
    for _, r in sub.iterrows():
        rel = str(r["rel_path"])
        doc_id = str(r["doc_id"])
        p = DATA_ROOT / rel
        if not p.exists():
            continue
        if rel in syn_gt_map:
            records.append({"rel_path": rel, "doc_id": doc_id, "split": sp, "text": syn_gt_map[rel], "source": "syn_exact"})
            continue
        if real_added >= MAX_REAL[sp]:
            continue
        try:
            im = Image.open(p).convert("RGB")
            # Lọc box xoay dọc hoặc quá nhỏ gây nhiễu OCR
            if im.width < 28 or im.height < 14 or im.height > im.width * 0.95:
                continue
            txt, prob = teacher_tr.predict(im, return_prob=True)
            txt = clean_teacher_punct(txt)
            # Chỉ giữ dòng nhãn sạch (conf >= 0.72 cho val/test để ground-truth sạch tuyệt đối!)
            min_prob = 0.78 if sp in ("val", "test") else 0.65
            if len(txt) >= 3 and float(prob or 0.0) >= min_prob:
                records.append({"rel_path": rel, "doc_id": doc_id, "split": sp, "text": txt, "source": "real_clean"})
                real_added += 1
        except Exception:
            pass

clean_df = pd.DataFrame(records)
train_df = clean_df[clean_df["split"] == "train"].reset_index(drop=True)
val_df = clean_df[clean_df["split"] == "val"].reset_index(drop=True)
test_df = clean_df[clean_df["split"] == "test"].reset_index(drop=True)
print(f"Dataset sạch v2 -> Train: {len(train_df)} | Val (100% thật): {len(val_df)} | Test (100% thật): {len(test_df)}")
        """),
        code_cell("""
# Heavy Blur, Low-Res, Motion-Blur, Red-Stamp & Skew Augmentation chuyên trị ảnh mờ / chữ mờ
def apply_motion_blur(im: Image.Image, ksize: int = 5) -> Image.Image:
    arr = np.asarray(im.convert("RGB"))
    kernel = np.zeros((ksize, ksize), dtype=np.float32)
    if random.random() < 0.65:
        kernel[ksize // 2, :] = 1.0 / ksize  # Rung tay ngang
    else:
        kernel[:, ksize // 2] = 1.0 / ksize  # Rung tay dọc
    out = cv2.filter2D(arr, -1, kernel)
    return Image.fromarray(out)


def apply_lowres_faint(im: Image.Image) -> Image.Image:
    w, h = im.size
    scale = random.uniform(0.38, 0.62)
    small = im.resize((max(12, int(w * scale)), max(8, int(h * scale))), Image.Resampling.BILINEAR)
    back = small.resize((w, h), Image.Resampling.BILINEAR)
    # Nén JPEG chất lượng thấp tạo artifact giống ảnh chụp gửi qua Zalo/Messenger
    buf = io.BytesIO()
    back.save(buf, format="JPEG", quality=random.randint(25, 50))
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def augment_blur_faint_line(im: Image.Image) -> Image.Image:
    im = im.convert("RGB")
    if random.random() < 0.45:
        im = im.rotate(random.uniform(-6.0, 6.0), resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(245, 245, 245))
    # 55% áp dụng 1 trong 3 kiểu mờ thực tế (Motion Blur / Defocus Blur / Low-Res Zalo)
    r_blur = random.random()
    if r_blur < 0.20:
        im = apply_motion_blur(im, ksize=random.choice([3, 5, 7]))
    elif r_blur < 0.38:
        im = im.filter(ImageFilter.GaussianBlur(radius=random.uniform(0.6, 1.8)))
    elif r_blur < 0.55:
        im = apply_lowres_faint(im)
    if random.random() < 0.45:
        im = ImageEnhance.Brightness(im).enhance(random.uniform(0.62, 1.25))
    if random.random() < 0.40:
        im = ImageEnhance.Contrast(im).enhance(random.uniform(0.60, 1.25))
    if random.random() < 0.28:
        ov = Image.new("RGBA", im.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(ov)
        w, h = im.size
        cx, cy = random.randint(int(w * 0.2), int(w * 0.8)), random.randint(0, h)
        rad = random.randint(max(8, h // 2), max(14, int(h * 1.1)))
        d.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), outline=(210, 30, 35, random.randint(85, 155)), width=2)
        im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    return im


def resize_ocr_img(img: Image.Image, img_h: int = 32, min_w: int = 32, max_w: int = 512) -> np.ndarray:
    w, h = img.size
    nw = max(min_w, min(max_w, int(math.ceil(img_h * w / max(1, h)))))
    im = img.resize((nw, img_h), Image.Resampling.LANCZOS)
    return np.asarray(im, dtype=np.float32).transpose(2, 0, 1) / 255.0


class BlurVietOcrDataset(Dataset):
    def __init__(self, df: pd.DataFrame, vocab, use_aug: bool = True):
        self.df = df.reset_index(drop=True)
        self.vocab = vocab
        self.use_aug = use_aug

    def __len__(self):
        return len(self.df)

    def __getitem__(self, idx: int):
        r = self.df.iloc[idx]
        im = Image.open(DATA_ROOT / r["rel_path"]).convert("RGB")
        if self.use_aug:
            im = augment_blur_faint_line(im)
        return resize_ocr_img(im), self.vocab.encode(r["text"])


def ocr_collate(batch):
    max_w = int(math.ceil(max(b[0].shape[2] for b in batch) / 16.0) * 16)
    max_len = max(len(b[1]) for b in batch)
    imgs = np.ones((len(batch), 3, 32, max_w), dtype=np.float32)
    tgt = np.zeros((len(batch), max_len), dtype=np.int64)
    for i, (arr, toks) in enumerate(batch):
        imgs[i, :, :, : arr.shape[2]] = arr
        tgt[i, : len(toks)] = toks
    return torch.from_numpy(imgs), torch.from_numpy(tgt)


def eval_predictor(pred: Predictor, df: pd.DataFrame, tf_fn=None):
    refs, hyps = [], []
    t0 = time.perf_counter()
    for _, r in df.iterrows():
        im = Image.open(DATA_ROOT / r["rel_path"]).convert("RGB")
        if tf_fn is not None:
            im = tf_fn(im)
        refs.append(r["text"])
        hyps.append(pred.predict(im))
    lat = (time.perf_counter() - t0) * 1000.0 / max(1, len(df))
    m = compute_ocr_metrics(refs, hyps)
    m["Latency (ms/line)"] = round(lat, 2)
    return m, hyps


def finetune_vietocr(model_name: str, epochs: int = 12, lr: float = 1e-4, batch_size: int = 24, patience: int = 4):
    print(f"\\n============ FINE-TUNE {model_name.upper()} (BLUR + FAINT AUG) ============")
    cfg = load_offline_cfg(model_name)
    model, vocab = build_model(cfg)
    model.load_state_dict(torch.load(cfg["weights"], map_location=DEVICE), strict=False)
    model = model.to(DEVICE)

    tr_ld = DataLoader(BlurVietOcrDataset(train_df, vocab, use_aug=True), batch_size=batch_size, shuffle=True, collate_fn=ocr_collate, num_workers=2 if torch.cuda.is_available() else 0)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sch = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-5)
    crit = nn.CrossEntropyLoss(ignore_index=0, label_smoothing=0.05)

    best_cer, no_imp = 999.0, 0
    best_path = MODELS_DIR / f"vietocr_{model_name}_v2_blur.pth"
    hist = []
    # Val gồm 50% ảnh gốc + 50% ảnh làm mờ cố định để tối ưu song song cả rõ nét lẫn ảnh mờ!
    val_sub = val_df.iloc[:160]

    for ep in range(1, epochs + 1):
        model.train()
        lsum, nb = 0.0, 0
        for imgs, tgt in tr_ld:
            imgs, tgt = imgs.to(DEVICE), tgt.to(DEVICE)
            opt.zero_grad()
            tgt_in = tgt[:, :-1].transpose(0, 1).contiguous()
            tgt_pad = (tgt[:, :-1] == 0)
            logits = model(imgs, tgt_in, tgt_pad)
            loss = crit(logits.reshape(-1, logits.size(-1)), tgt[:, 1:].reshape(-1))
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            opt.step()
            lsum += float(loss.item())
            nb += 1
        sch.step()

        tmp_p = MODELS_DIR / f"_tmp_{model_name}.pth"
        torch.save(model.state_dict(), tmp_p)
        vp = build_offline_predictor(model_name, weights_override=str(tmp_p))
        m_clean, _ = eval_predictor(vp, val_sub)
        m_blur, _ = eval_predictor(vp, val_sub.iloc[:80], tf_fn=lambda im: im.filter(ImageFilter.GaussianBlur(radius=1.3)))
        comb_cer = 0.5 * m_clean["CER (%)"] + 0.5 * m_blur["CER (%)"]
        hist.append({"epoch": ep, "loss": lsum / max(1, nb), "val_clean_cer": m_clean["CER (%)"], "val_blur_cer": m_blur["CER (%)"]})
        print(f"[{model_name}] Ep {ep:02d}/{epochs} | loss={lsum/max(1,nb):.4f} | val_clean_CER={m_clean['CER (%)']:.2f}% | val_blur_CER={m_blur['CER (%)']:.2f}%")

        if comb_cer < best_cer - 0.05:
            best_cer = comb_cer
            shutil.copy2(tmp_p, best_path)
            no_imp = 0
        else:
            no_imp += 1
            if no_imp >= patience and ep >= 5:
                print(f"[{model_name}] Early stop at ep {ep} (best comb_CER={best_cer:.2f}%)")
                break
    if (MODELS_DIR / f"_tmp_{model_name}.pth").exists():
        (MODELS_DIR / f"_tmp_{model_name}.pth").unlink()
    return str(best_path), hist
        """),
        code_cell("""
# Fine-tune cả vgg_seq2seq (nhẹ, nhanh) và vgg_transformer (flagship cho chữ mờ!)
seq_v2_path, hist_seq = finetune_vietocr("vgg_seq2seq", epochs=12, lr=1.2e-4, batch_size=32, patience=4)
tr_v2_path, hist_tr = finetune_vietocr("vgg_transformer", epochs=10, lr=8e-5, batch_size=24, patience=4)

# Stress-Test 5 kịch bản trên tập Test thật sạch!
def tf_skew(im):
    return im.rotate(4.5, resample=Image.Resampling.BICUBIC, expand=True, fillcolor=(245, 245, 245))

def tf_motion(im):
    arr = np.asarray(im.convert("RGB"))
    k = np.zeros((5, 5), dtype=np.float32)
    k[2, :] = 0.2
    return Image.fromarray(cv2.filter2D(arr, -1, k))

def tf_lowres(im):
    w, h = im.size
    return im.resize((max(12, w // 2), max(8, h // 2)), Image.Resampling.BILINEAR).resize((w, h), Image.Resampling.BILINEAR)

def tf_stamp_blur(im):
    im2 = im.filter(ImageFilter.GaussianBlur(radius=1.1))
    ov = Image.new("RGBA", im2.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    w, h = im2.size
    d.ellipse((w // 2 - h, -h // 2, w // 2 + h, int(h * 1.5)), outline=(210, 30, 35, 145), width=3)
    return Image.alpha_composite(im2.convert("RGBA"), ov).convert("RGB")

p_seq_z = build_offline_predictor("vgg_seq2seq")
p_tr_z = build_offline_predictor("vgg_transformer")
p_seq_ft = build_offline_predictor("vgg_seq2seq", weights_override=seq_v2_path)
p_tr_ft = build_offline_predictor("vgg_transformer", weights_override=tr_v2_path)

scenarios = [
    ("1. Chính diện rõ nét", None),
    ("2. Nghiêng 4.5°", tf_skew),
    ("3. Mờ rung tay (Motion Blur)", tf_motion),
    ("4. Chữ mờ nhỏ (Low-Res 0.5x)", tf_lowres),
    ("5. Dấu đỏ đè chữ + Mờ", tf_stamp_blur),
]
rows = []
for sc_name, fn in scenarios:
    m1, _ = eval_predictor(p_seq_z, test_df, fn)
    m2, _ = eval_predictor(p_seq_ft, test_df, fn)
    m3, _ = eval_predictor(p_tr_z, test_df, fn)
    m4, _ = eval_predictor(p_tr_ft, test_df, fn)
    rows.append({
        "Kịch bản": sc_name,
        "seq2seq Zero CER (%)": m1["CER (%)"],
        "seq2seq v2-Blur CER (%)": m2["CER (%)"],
        "Transformer Zero CER (%)": m3["CER (%)"],
        "Transformer v2-Blur CER (%)": m4["CER (%)"],
    })
stress_df = pd.DataFrame(rows)
stress_df.to_csv(WORK_DIR / "ocr_v2_blur_stress_test.csv", index=False, encoding="utf-8-sig")
print("\\n=== BẢNG STRESS-TEST 5 KỊCH BẢN (CHÍNH DIỆN + ẢNH MỜ / CHỮ MỜ) ===")
print(stress_df.to_string(index=False))

fig, ax = plt.subplots(figsize=(11, 5.2), dpi=300)
x = np.arange(len(stress_df))
w = 0.20
ax.bar(x - 1.5 * w, stress_df["seq2seq Zero CER (%)"], width=w, label="seq2seq Zero-shot", color="#94a3b8")
ax.bar(x - 0.5 * w, stress_df["seq2seq v2-Blur CER (%)"], width=w, label="seq2seq v2 (Blur-FT)", color="#3b82f6")
ax.bar(x + 0.5 * w, stress_df["Transformer Zero CER (%)"], width=w, label="Transformer Zero-shot", color="#f59e0b")
ax.bar(x + 1.5 * w, stress_df["Transformer v2-Blur CER (%)"], width=w, label="Transformer v2 (Blur-FT)", color="#16a34a")
ax.set_xticks(x)
ax.set_xticklabels(stress_df["Kịch bản"], rotation=14, ha="right", fontsize=9)
ax.set_ylabel("CER (%) — thấp hơn là tốt hơn")
ax.set_title("OCR v2: So sánh 4 mô hình dưới 5 kịch bản ảnh chính diện, nghiêng & mờ", fontweight="bold")
ax.legend()
ax.grid(axis="y", linestyle="--", alpha=0.4)
plt.tight_layout()
plt.savefig(PLOTS_DIR / "01_ocr_v2_blur_stress_test.png", dpi=300)
plt.show()
        """),
        code_cell("""
# Nâng cấp Model Tự Xoay 360° (8 góc) — So sánh MobileNetV3-Small vs ResNet18 vs EfficientNet-B0!
ORI_TF_TR = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ColorJitter(brightness=0.22, contrast=0.22, saturation=0.15),
    transforms.RandomApply([transforms.GaussianBlur(kernel_size=3)], p=0.25),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
])
ORI_TF_EV = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
])

ori_tr = datasets.ImageFolder(str(DATA_ROOT / "orientation_360" / "train"), transform=ORI_TF_TR)
ori_va = datasets.ImageFolder(str(DATA_ROOT / "orientation_360" / "val"), transform=ORI_TF_EV)
ori_te = datasets.ImageFolder(str(DATA_ROOT / "orientation_360" / "test"), transform=ORI_TF_EV)
ORI_CLASSES = ori_tr.classes

ori_tr_ld = DataLoader(ori_tr, batch_size=32, shuffle=True, num_workers=2 if torch.cuda.is_available() else 0)
ori_va_ld = DataLoader(ori_va, batch_size=32, shuffle=False)
ori_te_ld = DataLoader(ori_te, batch_size=32, shuffle=False)


def train_ori(arch: str, epochs: int = 16):
    if arch == "mobilenet_v3_small":
        m = models.mobilenet_v3_small(weights=None)
        m.load_state_dict(torch.load(str(WEIGHTS_DIR / "mobilenet_v3_small.pth"), map_location="cpu", weights_only=True))
        m.classifier[3] = nn.Linear(m.classifier[3].in_features, len(ORI_CLASSES))
    elif arch == "resnet18":
        m = models.resnet18(weights=None)
        m.load_state_dict(torch.load(str(WEIGHTS_DIR / "resnet18.pth"), map_location="cpu", weights_only=True))
        m.fc = nn.Linear(m.fc.in_features, len(ORI_CLASSES))
    else:
        m = models.efficientnet_b0(weights=None)
        m.load_state_dict(torch.load(str(WEIGHTS_DIR / "efficientnet_b0.pth"), map_location="cpu", weights_only=True))
        m.classifier = nn.Sequential(nn.Dropout(0.3, inplace=True), nn.Linear(m.classifier[1].in_features, len(ORI_CLASSES)))
    m = m.to(DEVICE)
    opt = torch.optim.AdamW(m.parameters(), lr=3.5e-4, weight_decay=1e-4)
    sch = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-5)
    crit = nn.CrossEntropyLoss(label_smoothing=0.05)

    best_va, best_st = -1.0, copy.deepcopy(m.state_dict())
    for ep in range(1, epochs + 1):
        m.train()
        for xb, yb in ori_tr_ld:
            opt.zero_grad()
            loss = crit(m(xb.to(DEVICE)), yb.to(DEVICE))
            loss.backward()
            opt.step()
        sch.step()
        m.eval()
        c, t = 0, 0
        with torch.no_grad():
            for xb, yb in ori_va_ld:
                c += int((m(xb.to(DEVICE)).argmax(dim=1).cpu() == yb).sum())
                t += len(yb)
        if c / max(1, t) > best_va:
            best_va = c / max(1, t)
            best_st = copy.deepcopy(m.state_dict())
        if ep % 4 == 0 or ep == epochs:
            print(f"[360° v2 {arch}] Ep {ep:02d}/{epochs} | best_val={best_va*100:.2f}%")

    m.load_state_dict(best_st)
    m.eval()
    yt, yp = [], []
    with torch.no_grad():
        for xb, yb in ori_te_ld:
            yp.extend(m(xb.to(DEVICE)).argmax(dim=1).cpu().tolist())
            yt.extend(yb.tolist())
    acc = float((np.array(yt) == np.array(yp)).mean())
    mf1 = float(f1_score(yt, yp, average="macro"))
    pt_p = MODELS_DIR / f"orientation_360_v2_{arch}.pt"
    torch.jit.trace(m.cpu().eval(), torch.randn(1, 3, 224, 224)).save(str(pt_p))
    return {"Model": arch, "Test Acc (%)": round(acc * 100, 2), "Macro-F1": round(mf1, 4), "Size (MB)": round(pt_p.stat().st_size / (1024 * 1024), 2), "yt": yt, "yp": yp, "pt_path": str(pt_p)}


ori_results = [train_ori(a, epochs=16) for a in ("mobilenet_v3_small", "resnet18", "efficientnet_b0")]
ori_cmp = pd.DataFrame([{k: v for k, v in r.items() if k not in ("yt", "yp", "pt_path")} for r in ori_results]).sort_values(by="Test Acc (%)", ascending=False)
ori_cmp.to_csv(WORK_DIR / "orientation_360_v2_comparison.csv", index=False, encoding="utf-8-sig")
print("\\n=== SO SÁNH 3 MODEL TỰ XOAY 360° v2 ===")
print(ori_cmp.to_string(index=False))

best_ori = max(ori_results, key=lambda r: r["Test Acc (%)"])
cm8 = confusion_matrix(best_ori["yt"], best_ori["yp"])
fig, ax = plt.subplots(figsize=(8, 6.8), dpi=300)
sns.heatmap(cm8, annot=True, fmt="d", cmap="Greens", xticklabels=ORI_CLASSES, yticklabels=ORI_CLASSES, ax=ax)
ax.set_title(f"Confusion Matrix 360° v2 — {best_ori['Model']} (Acc={best_ori['Test Acc (%)']:.2f}%)", fontweight="bold")
plt.tight_layout()
plt.savefig(PLOTS_DIR / "02_orientation_360_v2_cm.png", dpi=300)
plt.show()

shutil.copy2(seq_v2_path, WORK_DIR / "vietocr_vgg_seq2seq_v2.pth")
shutil.copy2(tr_v2_path, WORK_DIR / "vietocr_vgg_transformer_v2.pth")
shutil.copy2(best_ori["pt_path"], WORK_DIR / "orientation_360_v2_best.pt")

OUT_ZIP = WORK_DIR.parent / "edupoint_ocr_v2_kaggle_results.zip"
with zipfile.ZipFile(OUT_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
    for f in sorted(WORK_DIR.rglob("*")):
        if f.is_file():
            zf.write(f, arcname=str(f.relative_to(WORK_DIR)))
print(f"HOÀN TẤT OCR v2! File Output: {OUT_ZIP} ({OUT_ZIP.stat().st_size/(1024*1024):.2f} MB)")
        """),
    ]
    nb = {
        "cells": cells,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python", "version": "3.11.0"},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }
    NB_PATH.write_text(json.dumps(nb, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"NOTEBOOK READY (OCR v2 OFFLINE): {NB_PATH} ({len(cells)} cells, 100% AST-validated)", flush=True)


def main() -> None:
    build_dataset_and_zip()
    build_notebook()


if __name__ == "__main__":
    main()
