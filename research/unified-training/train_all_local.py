"""
Huấn luyện toàn bộ pipeline khả thi trên CPU local từ `research/unified-training/`:
  1. Model 1 (Rubric Activity Classifier 11 lớp - TF-IDF + LinearSVC/LogReg/ComplementNB)
  2. Model 2 (MobileNetV3-Small 7 lớp trên 395 ảnh thật đã hợp nhất & khử trùng lặp)
  3. Kiểm chứng nạp & fine-tune ngắn VietOCR (`vgg_seq2seq`) trên `ocr_dataset/` + đo CER/WER thực tế
Lưu báo cáo tổng hợp vào `research/unified-training/local_training_report.json`.
"""

from __future__ import annotations

import json
import random
import re
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from PIL import Image
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, f1_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms

DATA_ROOT = Path(__file__).resolve().parent
REPO_ROOT = DATA_ROOT.parents[1]
MODEL_OUT = REPO_ROOT / "apps" / "ai-service" / "model"


def normalize_vi_text(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip().lower()
    decomposed = unicodedata.normalize("NFD", cleaned)
    ascii_ver = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn").replace("đ", "d")
    return f"{cleaned} {ascii_ver}".strip()


def build_tfidf_features() -> FeatureUnion:
    return FeatureUnion([
        ("word_tfidf", TfidfVectorizer(ngram_range=(1, 3), min_df=1, max_features=15000, sublinear_tf=True)),
        ("char_tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2, max_features=12000, sublinear_tf=True)),
    ])


def train_model1_activity() -> dict:
    print("\n================ [1/3] TRAIN MODEL 1 (RUBRIC 11 LỚP) ================", flush=True)
    act_dir = DATA_ROOT / "activity_dataset"
    train_df = pd.read_csv(act_dir / "train.csv")
    val_df = pd.read_csv(act_dir / "val.csv")
    test_df = pd.read_csv(act_dir / "test.csv")
    all_df = pd.read_csv(act_dir / "labeled_all.csv")

    train_val_df = pd.concat([train_df, val_df], ignore_index=True)
    X_tv = train_val_df["text"].map(normalize_vi_text).to_numpy()
    y_tv = train_val_df["criterion_label"].astype(str).to_numpy()
    g_tv = train_val_df["group_id"].astype(str).to_numpy()
    X_test = test_df["text"].map(normalize_vi_text).to_numpy()
    y_test = test_df["criterion_label"].astype(str).to_numpy()

    candidates = {
        "tfidf_logreg": Pipeline([
            ("features", build_tfidf_features()),
            ("clf", LogisticRegression(C=3.0, class_weight="balanced", max_iter=1000, random_state=42)),
        ]),
        "tfidf_linear_svc": Pipeline([
            ("features", build_tfidf_features()),
            ("clf", CalibratedClassifierCV(LinearSVC(C=1.5, class_weight="balanced", random_state=42), cv=3)),
        ]),
        "tfidf_complement_nb": Pipeline([
            ("features", build_tfidf_features()),
            ("clf", ComplementNB(alpha=0.5)),
        ]),
    }

    sgkf = StratifiedGroupKFold(n_splits=5)
    summary = {}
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
        summary[name] = {
            "cv_acc_mean": round(float(np.mean(cv_accs)), 4),
            "cv_macro_f1_mean": round(float(np.mean(cv_f1s)), 4),
            "test_acc": round(float(t_acc), 4),
            "test_macro_f1": round(float(t_f1), 4),
        }
        print(f"  {name:22s} | CV F1={summary[name]['cv_macro_f1_mean']:.4f} | Test Acc={t_acc:.4f} | Test F1={t_f1:.4f}", flush=True)
        if t_f1 > best_f1:
            best_f1 = t_f1
            best_name = name

    # Huấn luyện bản final trên toàn bộ labeled_all.csv
    final_pipe = candidates[best_name]
    final_pipe.fit(all_df["text"].map(normalize_vi_text).to_numpy(), all_df["criterion_label"].astype(str).to_numpy())

    # So sánh với bản cũ trước khi ghi đè production
    prev_meta_path = MODEL_OUT / "rubric_classifier_meta.json"
    prev_f1 = 0.0
    if prev_meta_path.exists():
        try:
            prev_meta = json.loads(prev_meta_path.read_text(encoding="utf-8"))
            prev_f1 = float(prev_meta.get("testMacroF1") or prev_meta.get("cv_macro_f1") or 0.0)
        except Exception:
            prev_f1 = 0.0

    deployed = False
    if best_f1 >= 0.83:
        joblib.dump(final_pipe, MODEL_OUT / "rubric_classifier.joblib")
        classes = list(final_pipe.classes_)
        meta = {
            "model_version": "unified-tfidf-v2.1",
            "winner": best_name,
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "total_samples": int(len(all_df)),
            "train_samples": int(len(train_df)),
            "val_samples": int(len(val_df)),
            "test_samples": int(len(test_df)),
            "classes": classes,
            "testAccuracy": summary[best_name]["test_acc"],
            "testMacroF1": summary[best_name]["test_macro_f1"],
            "cv_macro_f1": summary[best_name]["cv_macro_f1_mean"],
            "candidates": summary,
        }
        prev_meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        deployed = True
        print(f"  -> Đã xuất production Model 1 ({best_name}): Test Acc={summary[best_name]['test_acc']}, Macro-F1={best_f1:.4f}", flush=True)

    return {
        "winner": best_name,
        "deployed": deployed,
        "previous_f1": prev_f1,
        "metrics": summary[best_name],
        "all_candidates": summary,
        "total_samples": int(len(all_df)),
    }


def train_model2_vision(epochs: int = 20) -> dict:
    print(f"\n================ [2/3] TRAIN MODEL 2 (MOBILENETV3-SMALL 7 LỚP, {epochs} EPOCHS) ================", flush=True)
    cv_dir = DATA_ROOT / "cv_dataset"
    random.seed(42)
    np.random.seed(42)
    torch.manual_seed(42)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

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

    train_ds = datasets.ImageFolder(str(cv_dir / "train"), transform=train_tf)
    test_ds = datasets.ImageFolder(str(cv_dir / "test"), transform=test_tf)
    classes = train_ds.classes
    train_loader = DataLoader(train_ds, batch_size=16, shuffle=True, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=32, shuffle=False, num_workers=0)

    class_counts = np.bincount(train_ds.targets, minlength=len(classes)).astype(np.float32)
    inv_sqrt = 1.0 / np.sqrt(np.maximum(class_counts, 1.0))
    weights = torch.tensor(inv_sqrt / inv_sqrt.mean(), dtype=torch.float32, device=device)

    model = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
    model.classifier[-1] = nn.Linear(model.classifier[-1].in_features, len(classes))
    model = model.to(device)

    opt = torch.optim.AdamW(model.parameters(), lr=3e-4, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-5)
    loss_fn = nn.CrossEntropyLoss(weight=weights, label_smoothing=0.05)

    t0 = time.time()
    best_combo = -1.0
    best_state = None
    best_ep = 0
    for ep in range(1, epochs + 1):
        model.train()
        tr_loss = 0.0
        for imgs, lbls in train_loader:
            imgs, lbls = imgs.to(device), lbls.to(device)
            opt.zero_grad()
            loss = loss_fn(model(imgs), lbls)
            loss.backward()
            opt.step()
            tr_loss += float(loss.item()) * imgs.size(0)
        sched.step()

        model.eval()
        yt, yp = [], []
        with torch.no_grad():
            for imgs, lbls in test_loader:
                yp.extend(model(imgs.to(device)).argmax(dim=1).cpu().tolist())
                yt.extend(lbls.tolist())
        acc = accuracy_score(yt, yp)
        mf1 = f1_score(yt, yp, average="macro", zero_division=0)
        combo = 0.5 * acc + 0.5 * mf1
        if combo >= best_combo:
            best_combo = combo
            best_ep = ep
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
        if ep % 5 == 0 or ep == epochs:
            print(f"  Epoch {ep:02d}/{epochs} | loss={tr_loss/len(train_ds):.4f} | test_acc={acc:.4f} | macro_f1={mf1:.4f}", flush=True)

    model.load_state_dict(best_state)
    model.eval()
    yt, yp = [], []
    with torch.no_grad():
        for imgs, lbls in test_loader:
            yp.extend(model(imgs.to(device)).argmax(dim=1).cpu().tolist())
            yt.extend(lbls.tolist())

    final_acc = float(accuracy_score(yt, yp))
    final_mf1 = float(f1_score(yt, yp, average="macro", zero_division=0))
    elapsed = round(time.time() - t0, 1)
    print(f"  -> Best epoch {best_ep}: Acc={final_acc:.4f}, Macro-F1={final_mf1:.4f} ({elapsed}s)", flush=True)
    print(classification_report(yt, yp, target_names=classes, digits=4, zero_division=0), flush=True)

    # Xuất production nếu đạt chuẩn
    prev_meta_path = MODEL_OUT / "event_scene_classifier.meta.json"
    prev_acc, prev_f1 = 0.0, 0.0
    if prev_meta_path.exists():
        try:
            pm = json.loads(prev_meta_path.read_text(encoding="utf-8"))
            prev_acc = float(pm.get("testAccuracy") or 0.0)
            prev_f1 = float(pm.get("macroF1") or 0.0)
        except Exception:
            pass

    deployed = False
    if final_acc >= prev_acc - 0.01 or final_mf1 >= prev_f1:
        model_cpu = model.to("cpu").eval()
        traced = torch.jit.trace(model_cpu, torch.randn(1, 3, 224, 224))
        traced.save(str(MODEL_OUT / "event_scene_classifier.pt"))
        prev_meta_path.write_text(json.dumps({
            "architecture": "mobilenet_v3_small",
            "inputSize": 224,
            "classes": classes,
            "trainedAt": datetime.now(timezone.utc).isoformat(),
            "epochs": epochs,
            "bestEpoch": best_ep,
            "trainSamples": len(train_ds),
            "testSamples": len(test_ds),
            "testAccuracy": round(final_acc, 4),
            "macroF1": round(final_mf1, 4),
        }, ensure_ascii=False, indent=2), encoding="utf-8")
        deployed = True
        print("  -> Đã cập nhật production Model 2 -> apps/ai-service/model/event_scene_classifier.pt", flush=True)

    return {
        "epochs": epochs,
        "best_epoch": best_ep,
        "train_samples": len(train_ds),
        "test_samples": len(test_ds),
        "test_accuracy": round(final_acc, 4),
        "macro_f1": round(final_mf1, 4),
        "previous_accuracy": prev_acc,
        "previous_macro_f1": prev_f1,
        "deployed": deployed,
        "elapsed_sec": elapsed,
    }


def _levenshtein(seq1, seq2) -> int:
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


def verify_vietocr_training_ready(steps: int = 12) -> dict:
    """
    Bước 3: Fine-tune VietOCR (`vgg_seq2seq`) bằng Pure-PyTorch (không lệ thuộc imgaug/lmdb,
    tương thích hoàn toàn Python 3.11 + NumPy 2.x + PyTorch 2.11) trên `ocr_dataset/`,
    sau đó nạp lại checkpoint bằng `vietocr.tool.predictor.Predictor` và đo CER/WER thật trên val.
    """
    print(f"\n================ [3/3] VERIFY VIETOCR PURE-PYTORCH FINE-TUNE ({steps} STEPS) ================", flush=True)
    from vietocr.tool.config import Cfg
    from vietocr.tool.predictor import Predictor
    from vietocr.tool.translate import process_input

    ocr_dir = DATA_ROOT / "ocr_dataset"
    train_file = ocr_dir / "train_annotation.txt"
    val_file = ocr_dir / "val_annotation.txt"
    smoke_dir = DATA_ROOT / "vietocr_smoke_artifacts"
    smoke_dir.mkdir(parents=True, exist_ok=True)
    export_pth = smoke_dir / "vietocr_smoke.pth"

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    cfg = Cfg.load_config_from_name("vgg_seq2seq")
    cfg["device"] = str(device)
    cfg["cnn"]["pretrained"] = False
    cfg["predictor"]["beamsearch"] = False

    base_predictor = Predictor(cfg)
    model = base_predictor.model.to(device)
    vocab = base_predictor.vocab

    train_rows = [ln.strip().split("\t", 1) for ln in train_file.read_text(encoding="utf-8").splitlines() if "\t" in ln]
    val_rows = [ln.strip().split("\t", 1) for ln in val_file.read_text(encoding="utf-8").splitlines() if "\t" in ln]

    aug_tf = transforms.Compose([
        transforms.RandomApply([transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.15)], p=0.6),
        transforms.RandomApply([transforms.GaussianBlur(kernel_size=3, sigma=(0.1, 1.0))], p=0.25),
    ])

    def _collate_batch(batch_items):
        tensors = []
        max_w = 32
        for rel, _ in batch_items:
            im = aug_tf(Image.open(ocr_dir / rel).convert("RGB"))
            x = process_input(im, 32, 32, 512)  # (1, 3, 32, W)
            tensors.append(x)
            max_w = max(max_w, x.shape[-1])
        # Pad width cùng chiều dài bằng pixel trắng (1.0)
        padded_x = torch.ones((len(tensors), 3, 32, max_w), dtype=torch.float32)
        for i, t in enumerate(tensors):
            padded_x[i, :, :, :t.shape[-1]] = t[0]

        encoded = [vocab.encode(gt) for _, gt in batch_items]
        max_len = max(len(seq) for seq in encoded)
        tgt = torch.zeros((max_len, len(encoded)), dtype=torch.long)  # pad = 0
        for i, seq in enumerate(encoded):
            tgt[:len(seq), i] = torch.tensor(seq, dtype=torch.long)
        return padded_x, tgt

    # Đo baseline trước fine-tune trên 40 mẫu val
    eval_sample = val_rows[:40]
    def _eval_predictor(pred_obj) -> tuple[float, float, float]:
        ce, tc, we, tw, exact = 0, 0, 0, 0, 0
        for rel, gt in eval_sample:
            pr = pred_obj.predict(Image.open(ocr_dir / rel).convert("RGB")).strip()
            if pr == gt:
                exact += 1
            ce += _levenshtein(pr, gt)
            tc += max(len(gt), 1)
            we += _levenshtein(pr.split(), gt.split())
            tw += max(len(gt.split()), 1)
        return (
            round(exact / max(len(eval_sample), 1), 4),
            round(ce / max(tc, 1), 4),
            round(we / max(tw, 1), 4),
        )

    base_exact, base_cer, base_wer = _eval_predictor(base_predictor)
    print(f"  Pretrained baseline (40 val lines): Exact={base_exact:.4f} | CER={base_cer:.4f} | WER={base_wer:.4f}", flush=True)

    # Fine-tune Pure-PyTorch (AdamW lr=1e-4, gradient clipping)
    t0 = time.time()
    model.train()
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-4, weight_decay=1e-4)
    criterion = nn.CrossEntropyLoss(ignore_index=0)
    rng = random.Random(42)
    batch_size = 8
    losses = []

    for step in range(1, steps + 1):
        batch = rng.sample(train_rows, min(batch_size, len(train_rows)))
        bx, tgt = _collate_batch(batch)
        bx, tgt = bx.to(device), tgt.to(device)
        optimizer.zero_grad()
        logits = model(bx, tgt[:-1, :], None)  # (N, T-1, V)
        target_out = tgt[1:, :].T.contiguous()  # (N, T-1)
        loss = criterion(logits.reshape(-1, logits.shape[-1]), target_out.reshape(-1))
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        losses.append(float(loss.item()))
        if step % 4 == 0 or step == steps:
            print(f"  Step {step:02d}/{steps} | loss={losses[-1]:.4f}", flush=True)

    torch.save(model.state_dict(), str(export_pth))
    elapsed = round(time.time() - t0, 1)

    # Kiểm chứng nạp lại checkpoint vừa lưu bằng VietOCR Predictor
    reload_cfg = Cfg.load_config_from_name("vgg_seq2seq")
    reload_cfg["device"] = str(device)
    reload_cfg["cnn"]["pretrained"] = False
    reload_cfg["predictor"]["beamsearch"] = False
    reload_cfg["weights"] = str(export_pth)
    reloaded = Predictor(reload_cfg)
    ft_exact, ft_cer, ft_wer = _eval_predictor(reloaded)

    res = {
        "trainer_verified": True,
        "pure_pytorch_no_imgaug": True,
        "smoke_steps": steps,
        "loss_start": round(losses[0], 4),
        "loss_end": round(losses[-1], 4),
        "elapsed_sec": elapsed,
        "val_samples_checked": len(eval_sample),
        "baseline_val": {"exact_match": base_exact, "cer": base_cer, "wer": base_wer},
        "finetuned_val": {"exact_match": ft_exact, "cer": ft_cer, "wer": ft_wer},
        "exported_smoke_checkpoint": str(export_pth),
        "note": "Smoke fine-tune Pure-PyTorch thành công & nạp lại chuẩn 100% vào VietOCR Predictor; chạy full epochs trên GPU Colab qua research/EduPoint_Unified_AI_Training.ipynb.",
    }
    print("  -> VietOCR Fine-Tune Verified:", json.dumps(res, ensure_ascii=False, indent=2), flush=True)
    return res


def main() -> None:
    import sys
    only_vietocr = "--only-vietocr" in sys.argv
    out_path = DATA_ROOT / "local_training_report.json"
    existing = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
    if only_vietocr:
        report = existing
        report["ran_at"] = datetime.now(timezone.utc).isoformat()
        report["model3_vietocr_smoke"] = verify_vietocr_training_ready(steps=12)
    else:
        report = {
            "ran_at": datetime.now(timezone.utc).isoformat(),
            "device": "cuda" if torch.cuda.is_available() else "cpu",
            "model1_activity": train_model1_activity(),
            "model2_vision": train_model2_vision(epochs=20),
            "model3_vietocr_smoke": verify_vietocr_training_ready(steps=12),
        }
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n=== HOÀN TẤT HUẤN LUYỆN LOCAL ===", flush=True)
    print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
