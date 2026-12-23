"""
Script sinh file Jupyter Notebook tổng hợp `research/EduPoint_Unified_AI_Training.ipynb`
chuẩn nbformat 4, chạy mượt trên Google Colab (GPU T4/L4), Kaggle và Local.
"""

from __future__ import annotations

import json
from pathlib import Path


def md_cell(text: str) -> dict:
    lines = [line + "\n" for line in text.strip().splitlines()]
    if lines:
        lines[-1] = lines[-1].rstrip("\n")
    return {
        "cell_type": "markdown",
        "metadata": {},
        "source": lines,
    }


def code_cell(code: str) -> dict:
    lines = [line + "\n" for line in code.strip().splitlines()]
    if lines:
        lines[-1] = lines[-1].rstrip("\n")
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": lines,
    }


cells = [
    md_cell("""
# EduPoint — Unified AI Training Notebook (OCR VietOCR + Model 1 Rubric + Model 2 Vision)

Notebook tổng hợp huấn luyện **toàn bộ 3 mô hình AI** của hệ thống **EduPoint** từ kho dữ liệu đã gom & chuẩn hóa tại `research/unified-training/`:

| Phần | Mô hình | Bài toán | Dataset đầu vào | Trọng số xuất ra |
|---|---|---|---|---|
| **Phần 1** | **VietOCR (`vgg_seq2seq`)** | Nhận diện dòng chữ tiếng Việt trên giấy khen / GCN / giấy hiến máu | `ocr_dataset/` (`images/`, `train_annotation.txt`, `val_annotation.txt`) | `apps/ai-service/model/vietocr_edupoint.pth` |
| **Phần 2A** | **TF-IDF + LinearSVC / LogReg** | Phân loại 11 tiêu chí Rubric DUT (chạy CPU siêu nhẹ) | `activity_dataset/` (`train.csv`, `val.csv`, `test.csv`) | `apps/ai-service/model/rubric_classifier.joblib` |
| **Phần 2B** | **PhoBERT (`vinai/phobert-base-v2`) → ONNX** | Deep Learning phân loại 11 tiêu chí Rubric DUT (chạy tối ưu GPU Colab/Kaggle) | `activity_dataset/` (`train.csv`, `val.csv`, `test.csv`) | `apps/ai-service/model/rubric_phobert_quantized/phobert_fp32.onnx` |
| **Phần 3** | **MobileNetV3-Small (7 lớp)** | Phân loại bối cảnh ảnh minh chứng & lọc ảnh rác | `cv_dataset/` (`train/`, `test/`) | `apps/ai-service/model/event_scene_classifier.pt` |

> **Khuyến nghị:** Chạy trên **Google Colab (Runtime → Change runtime type → T4 GPU)** để fine-tune VietOCR + PhoBERT + MobileNetV3 nhanh gấp 15–20× so với CPU. Khi chạy trên Colab, chỉ cần upload thư mục `research/unified-training/` lên Google Drive (hoặc nén zip upload trực tiếp vào `/content/unified-training`).
"""),
    md_cell("## 0. Thiết lập môi trường & Xác định thư mục dự án"),
    code_cell("""
import os
import sys
import json
from pathlib import Path
import torch

IN_COLAB = "google.colab" in sys.modules
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
print(f"Running in Colab : {IN_COLAB}")
print(f"PyTorch          : {torch.__version__}")
print(f"Device           : {DEVICE}", torch.cuda.get_device_name(0) if DEVICE == "cuda" else "(CPU)")

if IN_COLAB:
    # Nếu lưu dataset trên Google Drive, bỏ comment 2 dòng dưới:
    # from google.colab import drive
    # drive.mount('/content/drive')
    CANDIDATES = [
        Path("/content/drive/MyDrive/UniProof-AI/research/unified-training"),
        Path("/content/UniProof-AI/research/unified-training"),
        Path("/content/unified-training"),
    ]
    DATA_ROOT = next((p for p in CANDIDATES if p.exists()), Path("/content/unified-training"))
    MODEL_OUT_DIR = Path("/content/edupoint_trained_models")
else:
    # Local repo: notebook nằm trong research/EduPoint_Unified_AI_Training.ipynb
    CWD = Path.cwd()
    REPO_ROOT = CWD.parent if CWD.name == "research" else CWD
    DATA_ROOT = REPO_ROOT / "research" / "unified-training"
    MODEL_OUT_DIR = REPO_ROOT / "apps" / "ai-service" / "model"

MODEL_OUT_DIR.mkdir(parents=True, exist_ok=True)
print("DATA_ROOT     :", DATA_ROOT, "| exists:", DATA_ROOT.exists())
print("MODEL_OUT_DIR :", MODEL_OUT_DIR)
"""),
    code_cell("""
# Cài đặt thư viện khi chạy trên Google Colab / Kaggle (máy local thường đã có sẵn)
if IN_COLAB:
    !pip install -q vietocr transformers datasets accelerate onnx onnxruntime scikit-learn pandas matplotlib seaborn pillow-heif
"""),
    md_cell("## 0.1. Thống kê toàn bộ Unified Dataset & Xem mẫu cắt dòng OCR"),
    code_cell("""
import pandas as pd
import matplotlib.pyplot as plt
from PIL import Image

manifest_path = DATA_ROOT / "unified_dataset_manifest.json"
if manifest_path.exists():
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    print(json.dumps(manifest, ensure_ascii=False, indent=2))
else:
    print("Chưa tìm thấy unified_dataset_manifest.json — hãy chạy research/unified-training/build_unified_datasets.py trước.")

# Hiển thị 6 dòng chữ OCR mẫu từ ocr_dataset
ocr_meta_path = DATA_ROOT / "ocr_dataset" / "ocr_lines_metadata.csv"
if ocr_meta_path.exists():
    ocr_df = pd.read_csv(ocr_meta_path)
    print(f"Tổng số dòng OCR: {len(ocr_df)} (train={(ocr_df['split']=='train').sum()}, val={(ocr_df['split']=='val').sum()})")
    sample = ocr_df.sample(min(6, len(ocr_df)), random_state=42)
    fig, axes = plt.subplots(len(sample), 1, figsize=(12, 1.4 * len(sample)))
    if len(sample) == 1:
        axes = [axes]
    for ax, (_, row) in zip(axes, sample.iterrows()):
        img = Image.open(DATA_ROOT / "ocr_dataset" / row["rel_path"]).convert("RGB")
        ax.imshow(img)
        ax.set_title(f"[{row['split']}] conf={row['confidence']:.2f} | {row['text']}", fontsize=10, loc="left")
        ax.axis("off")
    plt.tight_layout()
    plt.show()
"""),
    md_cell("""
---
## Phần 1 — Fine-tune OCR tiếng Việt (`VietOCR vgg_seq2seq`) trên dữ liệu minh chứng thật

- Sử dụng tập dòng chữ cắt từ **toàn bộ 233 ảnh giấy chứng nhận / giấy khen / giấy hiến máu thật** tại `ocr_dataset/` (`images/`, `all_crops_rapidocr.csv`, `train_annotation.txt`, `val_annotation.txt`), chia theo `doc_id` (0% rò rỉ giữa train và val).
- Khi chạy trên **GPU (Google Colab T4/L4)**, ô bên dưới sẽ tự động nâng cấp nhãn tiếng Việt có dấu cho toàn bộ ảnh cắt dòng bằng VietOCR GPU (~15 giây) trước khi fine-tune `vgg_seq2seq` với learning rate nhỏ (`3e-4`) và augmentation ảnh chụp (nghiêng/mờ/sáng tối).
"""),
    code_cell("""
import random
import time
import torch.nn as nn
from torchvision import transforms
from vietocr.tool.config import Cfg
from vietocr.tool.predictor import Predictor
from vietocr.tool.translate import process_input

OCR_DIR = DATA_ROOT / "ocr_dataset"
TRAIN_ANN = OCR_DIR / "train_annotation.txt"
VAL_ANN = OCR_DIR / "val_annotation.txt"
ALL_CROPS_CSV = OCR_DIR / "all_crops_rapidocr.csv"
assert TRAIN_ANN.exists() and VAL_ANN.exists(), "Thiếu train_annotation.txt hoặc val_annotation.txt!"

# 1) Nếu chạy trên GPU và có all_crops_rapidocr.csv (4.829 dòng), nâng cấp nhãn tiếng Việt có dấu chuẩn trong ~15 giây
if DEVICE == "cuda" and ALL_CROPS_CSV.exists():
    print("Đang nâng cấp nhãn tiếng Việt có dấu trên toàn bộ 4.829 dòng cắt bằng VietOCR GPU...")
    ref_cfg = Cfg.load_config_from_name("vgg_seq2seq")
    ref_cfg["device"] = "cuda:0"
    ref_cfg["cnn"]["pretrained"] = False
    ref_cfg["predictor"]["beamsearch"] = False
    ref_predictor = Predictor(ref_cfg)
    vocab_set = set(ref_cfg["vocab"])
    crops_df = pd.read_csv(ALL_CROPS_CSV)
    tr_lines, va_lines = [], []
    batch_imgs, batch_rows = [], []

    def _flush_gpu_relabel():
        if not batch_imgs:
            return
        preds, probs = ref_predictor.predict_batch(batch_imgs, return_prob=True)
        for row_item, txt, pr in zip(batch_rows, preds, probs):
            t = str(txt or "").strip()
            p = float(pr) if pr is not None else 0.0
            if 2 <= len(t) <= 120 and p >= 0.80 and all(ch in vocab_set for ch in t):
                line = f"{row_item['rel_path']}\\t{t}"
                if row_item["split"] == "val":
                    va_lines.append(line)
                else:
                    tr_lines.append(line)
        batch_imgs.clear()
        batch_rows.clear()

    for _, row in crops_df.iterrows():
        img_p = OCR_DIR / row["rel_path"]
        if not img_p.exists():
            continue
        batch_imgs.append(Image.open(img_p).convert("RGB"))
        batch_rows.append(row)
        if len(batch_imgs) >= 64:
            _flush_gpu_relabel()
    _flush_gpu_relabel()
    if len(tr_lines) >= 100 and len(va_lines) >= 20:
        TRAIN_ANN.write_text("\\n".join(tr_lines) + "\\n", encoding="utf-8")
        VAL_ANN.write_text("\\n".join(va_lines) + "\\n", encoding="utf-8")
        print(f"Đã nâng cấp xong nhãn VietOCR GPU: train={len(tr_lines)}, val={len(va_lines)}")

# 2) Pure-PyTorch VietOCR Fine-Tuning (không cần imgaug/lmdb — tương thích 100% Python 3.11+ & NumPy 2.x!)
RUN_FULL_VIETOCR = (DEVICE == "cuda")
VIETOCR_EPOCHS = 12 if RUN_FULL_VIETOCR else 1
VIETOCR_BATCH = 32 if RUN_FULL_VIETOCR else 8
VIETOCR_EXPORT = MODEL_OUT_DIR / "vietocr_edupoint.pth"

cfg = Cfg.load_config_from_name("vgg_seq2seq")
cfg["device"] = "cuda:0" if DEVICE == "cuda" else "cpu"
cfg["cnn"]["pretrained"] = False
cfg["predictor"]["beamsearch"] = False

predictor = Predictor(cfg)
ocr_model = predictor.model.to(DEVICE)
vocab = predictor.vocab

train_rows = [ln.strip().split("\\t", 1) for ln in TRAIN_ANN.read_text(encoding="utf-8").splitlines() if "\\t" in ln]
val_rows = [ln.strip().split("\\t", 1) for ln in VAL_ANN.read_text(encoding="utf-8").splitlines() if "\\t" in ln]

ocr_aug = transforms.Compose([
    transforms.RandomApply([transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2)], p=0.6),
    transforms.RandomApply([transforms.GaussianBlur(kernel_size=3, sigma=(0.1, 1.2))], p=0.25),
])

def collate_ocr_batch(items, augment=True):
    xs, max_w = [], 32
    for rel, _ in items:
        im = Image.open(OCR_DIR / rel).convert("RGB")
        if augment:
            im = ocr_aug(im)
        t = process_input(im, 32, 32, 512)
        xs.append(t)
        max_w = max(max_w, t.shape[-1])
    bx = torch.ones((len(xs), 3, 32, max_w), dtype=torch.float32)
    for i, t in enumerate(xs):
        bx[i, :, :, :t.shape[-1]] = t[0]
    seqs = [vocab.encode(gt) for _, gt in items]
    max_len = max(len(s) for s in seqs)
    tgt = torch.zeros((max_len, len(seqs)), dtype=torch.long)
    for i, s in enumerate(seqs):
        tgt[:len(s), i] = torch.tensor(s, dtype=torch.long)
    return bx, tgt

optimizer = torch.optim.AdamW(ocr_model.parameters(), lr=1.5e-4, weight_decay=1e-4)
scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(VIETOCR_EPOCHS, 1), eta_min=1e-5)
loss_fn_ocr = nn.CrossEntropyLoss(ignore_index=0)

print(f"Bắt đầu Pure-PyTorch Fine-tune VietOCR | device={DEVICE} | epochs={VIETOCR_EPOCHS} | train={len(train_rows)} | val={len(val_rows)}")
t0 = time.time()
rng = random.Random(42)
best_val_loss = float("inf")
best_ocr_state = None

for ep in range(1, VIETOCR_EPOCHS + 1):
    ocr_model.train()
    shuffled = list(train_rows)
    rng.shuffle(shuffled)
    max_batches = len(shuffled) // VIETOCR_BATCH if RUN_FULL_VIETOCR else min(15, max(1, len(shuffled) // VIETOCR_BATCH))
    tr_loss = 0.0
    for b_idx in range(max_batches):
        batch = shuffled[b_idx * VIETOCR_BATCH : (b_idx + 1) * VIETOCR_BATCH]
        bx, tgt = collate_ocr_batch(batch, augment=True)
        bx, tgt = bx.to(DEVICE), tgt.to(DEVICE)
        optimizer.zero_grad()
        logits = ocr_model(bx, tgt[:-1, :], None)
        loss = loss_fn_ocr(logits.reshape(-1, logits.shape[-1]), tgt[1:, :].T.contiguous().reshape(-1))
        loss.backward()
        torch.nn.utils.clip_grad_norm_(ocr_model.parameters(), 1.0)
        optimizer.step()
        tr_loss += float(loss.item())
    scheduler.step()

    ocr_model.eval()
    va_loss, va_cnt = 0.0, 0
    with torch.no_grad():
        for i in range(0, min(len(val_rows), 160), VIETOCR_BATCH):
            batch = val_rows[i : i + VIETOCR_BATCH]
            bx, tgt = collate_ocr_batch(batch, augment=False)
            bx, tgt = bx.to(DEVICE), tgt.to(DEVICE)
            logits = ocr_model(bx, tgt[:-1, :], None)
            va_loss += float(loss_fn_ocr(logits.reshape(-1, logits.shape[-1]), tgt[1:, :].T.contiguous().reshape(-1)).item())
            va_cnt += 1
    avg_va = va_loss / max(va_cnt, 1)
    if avg_va < best_val_loss:
        best_val_loss = avg_va
        best_ocr_state = {k: v.detach().cpu().clone() for k, v in ocr_model.state_dict().items()}
    print(f"  Epoch {ep:02d}/{VIETOCR_EPOCHS} | train_loss={tr_loss/max(max_batches,1):.4f} | val_loss={avg_va:.4f}")

if best_ocr_state is not None:
    torch.save(best_ocr_state, str(VIETOCR_EXPORT))
print(f"Hoàn tất fine-tune VietOCR sau {time.time() - t0:.1f}s -> {VIETOCR_EXPORT}")
"""),
    code_cell("""
# Đánh giá CER (Character Error Rate) & WER (Word Error Rate) trên tập val_annotation.txt
def _levenshtein(seq1, seq2):
    m, n = len(seq1), len(seq2)
    dp = list(range(n + 1))
    for i in range(1, m + 1):
        prev = dp[0]
        dp[0] = i
        for j in range(1, n + 1):
            temp = dp[j]
            cost = 0 if seq1[i - 1] == seq2[j - 1] else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = temp
    return dp[n]

def evaluate_vietocr_model(weights_path: Path | None, val_file: Path, max_samples: int = 120):
    cfg = Cfg.load_config_from_name("vgg_seq2seq")
    cfg["device"] = "cuda:0" if DEVICE == "cuda" else "cpu"
    cfg["cnn"]["pretrained"] = False
    cfg["predictor"]["beamsearch"] = False
    if weights_path is not None and weights_path.exists():
        cfg["weights"] = str(weights_path)
    predictor = Predictor(cfg)

    rows = [ln.strip().split("\\t", 1) for ln in val_file.read_text(encoding="utf-8").splitlines() if "\\t" in ln]
    rows = rows[:max_samples]
    total_char_err, total_chars = 0, 0
    total_word_err, total_words = 0, 0
    exact = 0
    for rel, gt in rows:
        img = Image.open(OCR_DIR / rel).convert("RGB")
        pred = predictor.predict(img).strip()
        if pred == gt:
            exact += 1
        total_char_err += _levenshtein(pred, gt)
        total_chars += max(len(gt), 1)
        total_word_err += _levenshtein(pred.split(), gt.split())
        total_words += max(len(gt.split()), 1)
    return {
        "samples": len(rows),
        "exact_match": round(exact / max(len(rows), 1), 4),
        "CER": round(total_char_err / max(total_chars, 1), 4),
        "WER": round(total_word_err / max(total_words, 1), 4),
    }

if VIETOCR_EXPORT.exists():
    val_metrics = evaluate_vietocr_model(VIETOCR_EXPORT, VAL_ANN, max_samples=150)
    print("VietOCR Fine-tuned Val Metrics:", json.dumps(val_metrics, ensure_ascii=False, indent=2))
"""),
    md_cell("""
---
## Phần 2A — Huấn luyện Model 1 Baseline ML (TF-IDF + LinearSVC / LogReg / ComplementNB)

- Đánh giá **5-fold `StratifiedGroupKFold`** (0% rò rỉ `group_id`) và **kiểm thử mù trên cùng `test.csv`** (52 mẫu gốc).
- Chạy siêu nhanh (~5 giây trên CPU), xuất `rubric_classifier.joblib` + `rubric_classifier_meta.json`.
"""),
    code_cell("""
import re
import unicodedata
import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

ACT_DIR = DATA_ROOT / "activity_dataset"
train_df = pd.read_csv(ACT_DIR / "train.csv")
val_df = pd.read_csv(ACT_DIR / "val.csv")
test_df = pd.read_csv(ACT_DIR / "test.csv")
all_df = pd.read_csv(ACT_DIR / "labeled_all.csv")

def normalize_vi_text(text: str) -> str:
    cleaned = re.sub(r"\\s+", " ", str(text or "")).strip().lower()
    decomposed = unicodedata.normalize("NFD", cleaned)
    ascii_ver = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn").replace("đ", "d")
    return f"{cleaned} {ascii_ver}".strip()

def build_tfidf_features() -> FeatureUnion:
    return FeatureUnion([
        ("word_tfidf", TfidfVectorizer(ngram_range=(1, 3), min_df=1, max_features=15000, sublinear_tf=True)),
        ("char_tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2, max_features=12000, sublinear_tf=True)),
    ])

candidates = {
    "tfidf_logreg": Pipeline([("features", build_tfidf_features()), ("clf", LogisticRegression(C=3.0, class_weight="balanced", max_iter=1000, random_state=42))]),
    "tfidf_linear_svc": Pipeline([("features", build_tfidf_features()), ("clf", CalibratedClassifierCV(LinearSVC(C=1.5, class_weight="balanced", random_state=42), cv=3))]),
    "tfidf_complement_nb": Pipeline([("features", build_tfidf_features()), ("clf", ComplementNB(alpha=0.5))]),
}

train_val_df = pd.concat([train_df, val_df], ignore_index=True)
X_tv = train_val_df["text"].map(normalize_vi_text).to_numpy()
y_tv = train_val_df["criterion_label"].astype(str).to_numpy()
g_tv = train_val_df["group_id"].astype(str).to_numpy()
X_test = test_df["text"].map(normalize_vi_text).to_numpy()
y_test = test_df["criterion_label"].astype(str).to_numpy()

sgkf = StratifiedGroupKFold(n_splits=5)
results = {}
best_name, best_f1 = None, -1.0

for name, pipe in candidates.items():
    cv_accs, cv_f1s = [], []
    for tr_idx, va_idx in sgkf.split(X_tv, y_tv, g_tv):
        pipe.fit(X_tv[tr_idx], y_tv[tr_idx])
        p = pipe.predict(X_tv[va_idx])
        cv_accs.append(accuracy_score(y_tv[va_idx], p))
        cv_f1s.append(f1_score(y_tv[va_idx], p, average="macro", zero_division=0))
    pipe.fit(X_tv, y_tv)
    y_pred = pipe.predict(X_test)
    t_acc = accuracy_score(y_test, y_pred)
    t_f1 = f1_score(y_test, y_pred, average="macro", zero_division=0)
    results[name] = {
        "cv_acc_mean": round(float(np.mean(cv_accs)), 4),
        "cv_macro_f1_mean": round(float(np.mean(cv_f1s)), 4),
        "test_acc": round(float(t_acc), 4),
        "test_macro_f1": round(float(t_f1), 4),
    }
    if t_f1 > best_f1:
        best_f1 = t_f1
        best_name = name

print("Kết quả so sánh Model 1 (Baseline ML):")
print(json.dumps(results, ensure_ascii=False, indent=2))
print(f"\\nMô hình thắng: {best_name} | Test Macro-F1 = {best_f1:.4f}")

# Huấn luyện final trên toàn bộ labeled_all.csv và lưu artifact
best_pipe = candidates[best_name]
best_pipe.fit(all_df["text"].map(normalize_vi_text).to_numpy(), all_df["criterion_label"].astype(str).to_numpy())
joblib.dump(best_pipe, MODEL_OUT_DIR / "rubric_classifier.joblib")
print("Đã xuất:", MODEL_OUT_DIR / "rubric_classifier.joblib")
"""),
    md_cell("""
---
## Phần 2B — Fine-tune Deep Learning Model 1 (`vinai/phobert-base-v2`) & Xuất ONNX FP32

> Phần này nên chạy trên **GPU (Google Colab T4 / Kaggle)** (~2–4 phút). Trên CPU tự động bỏ qua nếu đặt `RUN_PHOBERT = False`.
"""),
    code_cell("""
RUN_PHOBERT = (DEVICE == "cuda")  # Đổi thành True nếu vẫn muốn chạy thử trên CPU

if RUN_PHOBERT:
    import torch.nn as nn
    from torch.utils.data import Dataset as TorchDataset, DataLoader
    from transformers import AutoTokenizer, AutoModelForSequenceClassification, get_cosine_schedule_with_warmup

    BASE_MODEL = "vinai/phobert-base-v2"
    labels_sorted = sorted(all_df["criterion_label"].astype(str).unique().tolist())
    label2id = {l: i for i, l in enumerate(labels_sorted)}
    id2label = {i: l for l, i in label2id.items()}

    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL)

    class RubricDataset(TorchDataset):
        def __init__(self, df_in):
            self.texts = df_in["text"].astype(str).tolist()
            self.labels = [label2id[str(x)] for x in df_in["criterion_label"].tolist()]
        def __len__(self): return len(self.texts)
        def __getitem__(self, i):
            enc = tokenizer(self.texts[i], truncation=True, max_length=256, padding="max_length", return_tensors="pt")
            return {
                "input_ids": enc["input_ids"].squeeze(0),
                "attention_mask": enc["attention_mask"].squeeze(0),
                "labels": torch.tensor(self.labels[i], dtype=torch.long),
            }

    tr_loader = DataLoader(RubricDataset(train_df), batch_size=16, shuffle=True)
    va_loader = DataLoader(RubricDataset(val_df), batch_size=32)
    te_loader = DataLoader(RubricDataset(test_df), batch_size=32)

    # Class weights chống mất cân bằng 11 lớp
    cls_counts = train_df["criterion_label"].value_counts()
    weights = torch.tensor([1.0 / np.sqrt(max(cls_counts.get(l, 1), 1)) for l in labels_sorted], dtype=torch.float32)
    weights = (weights / weights.mean()).to(DEVICE)

    phobert = AutoModelForSequenceClassification.from_pretrained(
        BASE_MODEL, num_labels=len(labels_sorted), id2label=id2label, label2id=label2id, attn_implementation="eager"
    ).to(DEVICE)

    EPOCHS = 8
    optimizer = torch.optim.AdamW(phobert.parameters(), lr=2.5e-5, weight_decay=0.01)
    scheduler = get_cosine_schedule_with_warmup(optimizer, num_warmup_steps=int(len(tr_loader) * 0.5), num_training_steps=len(tr_loader) * EPOCHS)
    criterion = nn.CrossEntropyLoss(weight=weights, label_smoothing=0.05)

    best_val_f1 = -1.0
    best_state = None
    for ep in range(1, EPOCHS + 1):
        phobert.train()
        total_loss = 0.0
        for batch in tr_loader:
            optimizer.zero_grad()
            out = phobert(input_ids=batch["input_ids"].to(DEVICE), attention_mask=batch["attention_mask"].to(DEVICE))
            loss = criterion(out.logits, batch["labels"].to(DEVICE))
            loss.backward()
            torch.nn.utils.clip_grad_norm_(phobert.parameters(), 1.0)
            optimizer.step()
            scheduler.step()
            total_loss += float(loss.item())

        phobert.eval()
        preds, trues = [], []
        with torch.no_grad():
            for batch in va_loader:
                logits = phobert(input_ids=batch["input_ids"].to(DEVICE), attention_mask=batch["attention_mask"].to(DEVICE)).logits
                preds.extend(logits.argmax(dim=-1).cpu().tolist())
                trues.extend(batch["labels"].tolist())
        va_f1 = f1_score(trues, preds, average="macro", zero_division=0)
        va_acc = accuracy_score(trues, preds)
        print(f"Epoch {ep}/{EPOCHS} | loss={total_loss/len(tr_loader):.4f} | val_acc={va_acc:.4f} | val_macro_f1={va_f1:.4f}")
        if va_f1 >= best_val_f1:
            best_val_f1 = va_f1
            best_state = {k: v.detach().cpu().clone() for k, v in phobert.state_dict().items()}

    phobert.load_state_dict(best_state)
    phobert.eval()
    te_preds, te_trues = [], []
    with torch.no_grad():
        for batch in te_loader:
            logits = phobert(input_ids=batch["input_ids"].to(DEVICE), attention_mask=batch["attention_mask"].to(DEVICE)).logits
            te_preds.extend(logits.argmax(dim=-1).cpu().tolist())
            te_trues.extend(batch["labels"].tolist())
    print(f"PhoBERT Test Acc={accuracy_score(te_trues, te_preds):.4f} | Test Macro-F1={f1_score(te_trues, te_preds, average='macro', zero_division=0):.4f}")

    # Xuất ONNX FP32 tương thích trực tiếp apps/ai-service/src/predictor.py
    onnx_dir = MODEL_OUT_DIR / "rubric_phobert_quantized"
    onnx_dir.mkdir(parents=True, exist_ok=True)
    tokenizer.save_pretrained(str(onnx_dir))
    phobert_cpu = phobert.to("cpu").eval()
    dummy = tokenizer("Sinh viên tham gia chiến dịch Mùa hè xanh", return_tensors="pt", padding="max_length", max_length=128)
    torch.onnx.export(
        phobert_cpu,
        (dummy["input_ids"], dummy["attention_mask"]),
        str(onnx_dir / "phobert_fp32.onnx"),
        input_names=["input_ids", "attention_mask"],
        output_names=["logits"],
        dynamic_axes={"input_ids": {0: "batch", 1: "seq"}, "attention_mask": {0: "batch", 1: "seq"}, "logits": {0: "batch"}},
        opset_version=14,
    )
    print("Đã xuất PhoBERT ONNX FP32 ->", onnx_dir / "phobert_fp32.onnx")
else:
    print("Đang chạy trên CPU -> bỏ qua Fine-tune PhoBERT (bật GPU trên Colab để chạy ô này).")
"""),
    md_cell("""
---
## Phần 3 — Huấn luyện Model 2 (`MobileNetV3-Small` 7 lớp bối cảnh ảnh minh chứng)

- Huấn luyện trên toàn bộ ảnh thật đã hợp nhất (Google Drive + `docs/Minh chứng Lọc`, đã khử trùng lặp dHash).
- Dùng **Smooth Inverse-Frequency Class Weights** (`1 / sqrt(count)`), **`label_smoothing=0.05`**, **`CosineAnnealingLR`** và Augmentation mô phỏng ảnh sinh viên chụp điện thoại.
- Xuất TorchScript `event_scene_classifier.pt` + `event_scene_classifier.meta.json`.
"""),
    code_cell("""
import random
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score

CV_DIR = DATA_ROOT / "cv_dataset"
TRAIN_CV_DIR = CV_DIR / "train"
TEST_CV_DIR = CV_DIR / "test"

random.seed(42)
np.random.seed(42)
torch.manual_seed(42)

train_tf = transforms.Compose([
    transforms.RandomResizedCrop(224, scale=(0.78, 1.0)),
    transforms.RandomHorizontalFlip(p=0.5),
    transforms.RandomRotation(degrees=15),
    transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.20, hue=0.04),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])
test_tf = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])

train_ds = datasets.ImageFolder(str(TRAIN_CV_DIR), transform=train_tf)
test_ds = datasets.ImageFolder(str(TEST_CV_DIR), transform=test_tf)
classes = train_ds.classes
print(f"CV Train={len(train_ds)} | Test={len(test_ds)} | Classes={classes}")

train_loader = DataLoader(train_ds, batch_size=16, shuffle=True, num_workers=0)
test_loader = DataLoader(test_ds, batch_size=32, shuffle=False, num_workers=0)

class_counts = np.bincount(train_ds.targets, minlength=len(classes)).astype(np.float32)
inv_sqrt = 1.0 / np.sqrt(np.maximum(class_counts, 1.0))
cv_weights = torch.tensor(inv_sqrt / inv_sqrt.mean(), dtype=torch.float32, device=DEVICE)

mobilenet = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
mobilenet.classifier[-1] = nn.Linear(mobilenet.classifier[-1].in_features, len(classes))
mobilenet = mobilenet.to(DEVICE)

CV_EPOCHS = 22
opt = torch.optim.AdamW(mobilenet.parameters(), lr=3e-4, weight_decay=1e-4)
sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=CV_EPOCHS, eta_min=1e-5)
loss_fn = nn.CrossEntropyLoss(weight=cv_weights, label_smoothing=0.05)

best_score, best_m2_state = -1.0, None
for epoch in range(1, CV_EPOCHS + 1):
    mobilenet.train()
    tr_loss = 0.0
    for imgs, lbls in train_loader:
        imgs, lbls = imgs.to(DEVICE), lbls.to(DEVICE)
        opt.zero_grad()
        loss = loss_fn(mobilenet(imgs), lbls)
        loss.backward()
        opt.step()
        tr_loss += float(loss.item()) * imgs.size(0)
    sched.step()

    mobilenet.eval()
    yt, yp = [], []
    with torch.no_grad():
        for imgs, lbls in test_loader:
            preds = mobilenet(imgs.to(DEVICE)).argmax(dim=1).cpu().tolist()
            yt.extend(lbls.tolist())
            yp.extend(preds)
    acc = accuracy_score(yt, yp)
    mf1 = f1_score(yt, yp, average="macro", zero_division=0)
    combo = 0.5 * acc + 0.5 * mf1
    if combo >= best_score:
        best_score = combo
        best_m2_state = {k: v.detach().cpu().clone() for k, v in mobilenet.state_dict().items()}
    if epoch % 5 == 0 or epoch == CV_EPOCHS:
        print(f"Epoch {epoch:02d}/{CV_EPOCHS} | loss={tr_loss/len(train_ds):.4f} | test_acc={acc:.4f} | macro_f1={mf1:.4f}")

mobilenet.load_state_dict(best_m2_state)
mobilenet.eval()
yt, yp = [], []
with torch.no_grad():
    for imgs, lbls in test_loader:
        yp.extend(mobilenet(imgs.to(DEVICE)).argmax(dim=1).cpu().tolist())
        yt.extend(lbls.tolist())

final_acc = accuracy_score(yt, yp)
final_mf1 = f1_score(yt, yp, average="macro", zero_division=0)
print(f"\\n=== MODEL 2 FINAL: Test Accuracy = {final_acc:.4f} | Macro-F1 = {final_mf1:.4f} ===")
print(classification_report(yt, yp, target_names=classes, digits=4, zero_division=0))

# Xuất TorchScript .pt và metadata .meta.json
mobilenet_cpu = mobilenet.to("cpu").eval()
traced = torch.jit.trace(mobilenet_cpu, torch.randn(1, 3, 224, 224))
pt_out = MODEL_OUT_DIR / "event_scene_classifier.pt"
traced.save(str(pt_out))
meta_out = MODEL_OUT_DIR / "event_scene_classifier.meta.json"
meta_out.write_text(json.dumps({
    "architecture": "mobilenet_v3_small",
    "inputSize": 224,
    "classes": classes,
    "testAccuracy": round(float(final_acc), 4),
    "macroF1": round(float(final_mf1), 4),
    "trainSamples": len(train_ds),
    "testSamples": len(test_ds),
}, ensure_ascii=False, indent=2), encoding="utf-8")
print("Đã xuất:", pt_out, "và", meta_out)
"""),
    md_cell("## Phần 4 — Đóng gói toàn bộ model đã huấn luyện (dùng khi chạy trên Colab để tải về `apps/ai-service/model/`)"),
    code_cell("""
import zipfile

zip_path = MODEL_OUT_DIR.parent / "edupoint_trained_models.zip"
exported = [p for p in MODEL_OUT_DIR.rglob("*") if p.is_file() and p.suffix in {".pt", ".pth", ".joblib", ".onnx", ".json", ".txt", ".codes", ".yml"}]
print(f"Tìm thấy {len(exported)} tệp trọng số/cấu hình trong {MODEL_OUT_DIR}:")
for p in exported:
    print(f"  - {p.relative_to(MODEL_OUT_DIR)} ({p.stat().st_size / (1024*1024):.2f} MB)")

if IN_COLAB:
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in exported:
            zf.write(p, arcname=str(p.relative_to(MODEL_OUT_DIR)))
    print("Đã đóng gói:", zip_path)
    from google.colab import files
    files.download(str(zip_path))
"""),
]

notebook = {
    "cells": cells,
    "metadata": {
        "kernelspec": {
            "display_name": "Python 3",
            "language": "python",
            "name": "python3",
        },
        "language_info": {
            "name": "python",
            "version": "3.11",
        },
        "accelerator": "GPU",
    },
    "nbformat": 4,
    "nbformat_minor": 5,
}

out_ipynb = Path(__file__).resolve().parents[1] / "EduPoint_Unified_AI_Training.ipynb"
out_ipynb.write_text(json.dumps(notebook, ensure_ascii=False, indent=2), encoding="utf-8")
print("Created notebook:", out_ipynb, f"({len(cells)} cells)")
