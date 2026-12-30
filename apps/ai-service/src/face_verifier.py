import io
import json
import re
import unicodedata
from datetime import datetime
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Optional

from PIL import Image

from .schemas import BoundingBox, ExifMetadataResult, FaceVerificationResult, SceneVisionResult
from .config import settings

try:
    import cv2
except ImportError:
    cv2 = None

_SCENE_MODEL_PATH = Path(__file__).resolve().parents[1] / "model" / "event_scene_classifier.pt"
_SCENE_META_PATH = Path(__file__).resolve().parents[1] / "model" / "event_scene_classifier.meta.json"
_SCENE_MODEL: Any = None
_SCENE_CLASSES: list[str] = []
_SCENE_INPUT_SIZE: int = 224
_SCENE_ARCH_LABEL: str = "EfficientNet-B0"
_SCENE_LOAD_ATTEMPTED = False


def _format_arch_label(raw: str) -> str:
    s = str(raw or "").strip().lower()
    if "efficientnet_b0" in s:
        return "EfficientNet-B0"
    if "efficientnet" in s:
        return raw.replace("_", "-").title()
    if "convnext" in s:
        return raw.replace("_", "-").title()
    if "mobilenet" in s:
        return raw.replace("_", "-").title()
    return raw.strip() or "EfficientNet-B0"


def _load_scene_classifier() -> tuple[Any, list[str]]:
    global _SCENE_MODEL, _SCENE_CLASSES, _SCENE_INPUT_SIZE, _SCENE_ARCH_LABEL, _SCENE_LOAD_ATTEMPTED
    if _SCENE_LOAD_ATTEMPTED:
        return _SCENE_MODEL, _SCENE_CLASSES
    _SCENE_LOAD_ATTEMPTED = True
    if not _SCENE_MODEL_PATH.exists():
        return None, []
    try:
        import torch

        _SCENE_MODEL = torch.jit.load(str(_SCENE_MODEL_PATH), map_location="cpu").eval()
        if _SCENE_META_PATH.exists():
            meta = json.loads(_SCENE_META_PATH.read_text(encoding="utf-8"))
            _SCENE_CLASSES = [str(c) for c in meta.get("classes", [])]
            _SCENE_INPUT_SIZE = int(meta.get("inputSize", 224) or 224)
            _SCENE_ARCH_LABEL = _format_arch_label(str(meta.get("architecture", "efficientnet_b0")))
    except Exception:
        _SCENE_MODEL = None
        _SCENE_CLASSES = []
    return _SCENE_MODEL, _SCENE_CLASSES


class FaceAndVisionService:
    @staticmethod
    def extract_exif(image_bytes: bytes, declared_date: Optional[datetime] = None) -> ExifMetadataResult:
        try:
            image = Image.open(io.BytesIO(image_bytes))
            tags = image.getexif()
            capture_date = tags.get(36867) or tags.get(306)
            camera_model = tags.get(272)
            matches = None
            if capture_date and declared_date:
                try:
                    captured = datetime.strptime(str(capture_date)[:10], "%Y:%m:%d").date()
                    matches = abs((captured - declared_date.date()).days) <= 2
                except ValueError:
                    matches = None
            return ExifMetadataResult(
                captureDate=str(capture_date) if capture_date else None,
                cameraModel=str(camera_model) if camera_model else None,
                matchesDeclaredDate=matches,
            )
        except (OSError, ValueError):
            return ExifMetadataResult(matchesDeclaredDate=None)

    @staticmethod
    def verify_face_in_event(event_photo_bytes: bytes) -> FaceVerificationResult:
        if not settings.FACE_MATCHING_ENABLED:
            return FaceVerificationResult(
                status="NOT_CHECKED",
                facesDetected=0,
                matchedFaceBoundingBox=None,
                statusMessage="Đã tắt xử lý khuôn mặt theo cấu hình; không thực hiện phát hiện hoặc đối chiếu.",
            )
        if cv2 is None:
            return FaceVerificationResult(status="NOT_CHECKED", statusMessage="OpenCV chưa được cài; không thể phát hiện khuôn mặt.")
        try:
            image = Image.open(io.BytesIO(event_photo_bytes)).convert("RGB")
            import numpy as np

            gray = cv2.cvtColor(np.array(image), cv2.COLOR_RGB2GRAY)
            classifier = getattr(cv2, "CascadeClassifier", None)
            data = getattr(cv2, "data", None)
            cascade_path = getattr(data, "haarcascades", None)
            if classifier is None or not cascade_path:
                return FaceVerificationResult(status="NOT_CHECKED", statusMessage="Bản OpenCV hiện tại không hỗ trợ Haar Cascade.")
            cascade = classifier(cascade_path + "haarcascade_frontalface_default.xml")
            if cascade.empty():
                return FaceVerificationResult(status="NOT_CHECKED", statusMessage="Không tải được mô hình phát hiện khuôn mặt OpenCV.")
            faces = cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(40, 40))
            boxes = [tuple(int(value) for value in face) for face in faces]
            best_box = None
            if boxes:
                x, y, width, height = max(boxes, key=lambda box: box[2] * box[3])
                best_box = BoundingBox(x=x, y=y, width=width, height=height)
            return FaceVerificationResult(
                status="REVIEW",
                facesDetected=len(boxes),
                matched=False,
                bestSimilarityScore=0,
                matchedFaceBoundingBox=best_box,
                confidenceBoost=0,
                identityComparisonAvailable=False,
                statusMessage="Chỉ phát hiện khuôn mặt; chưa có mô hình đối chiếu danh tính với ảnh hồ sơ.",
            )
        except (OSError, ValueError):
            return FaceVerificationResult(status="NOT_CHECKED", statusMessage="Không đọc được ảnh để phát hiện khuôn mặt.")

    @staticmethod
    def _preprocess_cv_image(image_bytes: bytes):
        """Tiền xử lý ảnh khớp chuẩn ImageNet Resize + CenterCrop theo inputSize trong meta.json (224/300/384)."""
        import numpy as np
        import torch

        img_size = int(_SCENE_INPUT_SIZE or 224)
        resize_short = int(round(img_size * 1.142857))
        im = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = im.size
        short = min(w, h)
        if short > 0:
            scale = float(resize_short) / float(short)
            nw, nh = max(img_size, int(round(w * scale))), max(img_size, int(round(h * scale)))
            im = im.resize((nw, nh), Image.Resampling.BILINEAR)
        nw, nh = im.size
        left = max(0, (nw - img_size) // 2)
        top = max(0, (nh - img_size) // 2)
        im = im.crop((left, top, left + img_size, top + img_size))

        arr = np.asarray(im, dtype=np.float32) / 255.0
        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
        norm = ((arr - mean) / std).transpose((2, 0, 1))
        return torch.from_numpy(norm).unsqueeze(0)

    @staticmethod
    def classify_visual_scene_probs(image_bytes: Optional[bytes]) -> Optional[dict[str, float]]:
        if not image_bytes:
            return None
        model, classes = _load_scene_classifier()
        if model is None or not classes:
            return None
        try:
            import torch

            tensor = FaceAndVisionService._preprocess_cv_image(image_bytes)
            with torch.no_grad():
                logits = model(tensor)
                probs = torch.softmax(logits, dim=-1)[0].cpu().numpy()
            return {cls_name: float(probs[i]) for i, cls_name in enumerate(classes)}
        except Exception:
            return None

    @staticmethod
    def classify_visual_scene(image_bytes: Optional[bytes]) -> Optional[tuple[str, float]]:
        probs = FaceAndVisionService.classify_visual_scene_probs(image_bytes)
        if not probs:
            return None
        best_cls = max(probs, key=probs.get)
        return best_cls, round(float(probs[best_cls]), 4)

    @staticmethod
    def _normalize_vi_text(value: str) -> str:
        folded = "".join(
            c for c in unicodedata.normalize("NFD", (value or "").replace("đ", "d").replace("Đ", "D").casefold())
            if unicodedata.category(c) != "Mn"
        )
        return re.sub(r"[^a-z0-9\s]", " ", folded)

    @staticmethod
    def _score_ocr_scene_cues(ocr_text: str) -> dict[str, float]:
        """Tính điểm bằng chứng văn bản OCR (trên giấy tờ / màn chiếu / băng rôn) cho từng lớp trong 7 lớp."""
        norm = re.sub(r"\s+", " ", FaceAndVisionService._normalize_vi_text(ocr_text)).strip()
        scores = {
            "GIAY_HIEN_MAU": 0.0,
            "GIAY_KHEN_GCN": 0.0,
            "KHONG_PHAI_MINH_CHUNG": 0.0,
            "SU_KIEN_CLB_NGAY_HOI": 0.0,
            "SU_KIEN_HOI_TRUONG": 0.0,
            "SU_KIEN_TINH_NGUYEN": 0.0,
            "SU_KIEN_VAN_NGHE_THE_THAO": 0.0,
        }
        if len(norm) < 4:
            return scores

        cue_rules: dict[str, list[tuple[str, float]]] = {
            "GIAY_HIEN_MAU": [
                (r"\bhien\s+mau\s+tinh\s+nguyen\b", 3.0),
                (r"\bgiay\s+chung\s+nhan\s+hien\s+mau\b", 3.5),
                (r"\b(huyet\s+hoc|truyen\s+mau|luong\s+mau)\b", 2.0),
                (r"\b(250|350|450)\s*ml\b", 2.0),
                (r"\bhoi\s+chu\s+thap\s+do\b", 1.2),
            ],
            "GIAY_KHEN_GCN": [
                (r"\b(giay\s+chung\s+nhan|giay\s+khen|bang\s+khen)\b", 3.0),
                (r"\b(certificate|certified|certifies|certification\s+code)\b", 2.8),
                (r"\b(khen\s+thuong|dat\s+giai|trao\s+tang|ban\s+to\s+chuc\s+chung\s+nhan)\b", 2.2),
                (r"\b(valid\s+from|academy|coursera|udemy|hubspot|google\s+cloud)\b", 1.5),
                (r"\b(da\s+tham\s+gia|hoan\s+thanh\s+xuat\s+sac)\b", 1.2),
            ],
            "SU_KIEN_TINH_NGUYEN": [
                (r"\b(tinh\s+nguyen\s+he|mua\s+he\s+xanh|xuan\s+tinh\s+nguyen|tiep\s+suc\s+mua\s+thi)\b", 3.2),
                (r"\b(chien\s+dich\s+sinh\s+vien\s+tinh\s+nguyen|le\s+ra\s+quan)\b", 3.0),
                (r"\b(tinh\s+nguyen|thien\s+nguyen|tu\s+thien|vi\s+cong\s+dong|don\s+rac|trong\s+cay)\b", 2.2),
                (r"\b(trao\s+qua|an\s+sinh|hien\s+mau\s+nhan\s+dao)\b", 1.8),
            ],
            "SU_KIEN_VAN_NGHE_THE_THAO": [
                (r"\b(giai\s+bong\s+da|bong\s+da|bong\s+chuyen|bong\s+ro|cau\s+long|viet\s+da|marathon)\b", 3.2),
                (r"\b(the\s+thao|chay\s+bo|run\b|cup\s*202\d|sv7|championship|tournament|sport)\b", 2.6),
                (r"\b(van\s+nghe|hoi\s+dien|gala|am\s+nhac|concert|music|flashmob|dance|ca\s+nhac)\b", 2.6),
            ],
            "SU_KIEN_CLB_NGAY_HOI": [
                (r"\b(ngay\s+hoi\s+viec\s+lam|job\s+fair|ngay\s+hoi\s+cau\s+lac\s+bo|club\s+day)\b", 3.0),
                (r"\b(cau\s+lac\s+bo|clb|tuyen\s+thanh\s+vien|hoi\s+trai|gian\s+hang)\b", 2.2),
                (r"\b(ngay\s+hoi|trien\s+lam|festival|hackathon|techshow|chao\s+tan\s+sinh\s+vien|open\s+day)\b", 2.0),
            ],
            "SU_KIEN_HOI_TRUONG": [
                (r"\b(hoi\s+thao|hoi\s+nghi|toa\s+dam|talkshow|seminar|workshop|dien\s+dan)\b", 2.6),
                (r"\b(tuan\s+sinh\s+hoat\s+cong\s+dan|le\s+khai\s+giang|giao\s+ban|dai\s+hoi)\b", 2.4),
            ],
        }

        for cls_name, rules in cue_rules.items():
            for pat, weight in rules:
                if re.search(pat, norm):
                    scores[cls_name] += weight

        # Nếu là giấy hiến máu rõ ràng thì không cộng nhầm vào GIAY_KHEN_GCN vì tiêu đề có "giấy chứng nhận"
        if scores["GIAY_HIEN_MAU"] >= 2.5:
            scores["GIAY_KHEN_GCN"] *= 0.25
        return scores

    @staticmethod
    def classify_multimodal_scene(
        image_bytes: Optional[bytes],
        ocr_text: str = "",
    ) -> Optional[dict[str, Any]]:
        """
        Hướng A — Multimodal Late Fusion (Model 2 EfficientNet-B0 + OCR Backdrop/Document):
        Kết hợp xác suất hình ảnh 7 lớp với bằng chứng văn bản OCR đọc từ giấy tờ hoặc phông nền/băng rôn.
        """
        probs_vision = FaceAndVisionService.classify_visual_scene_probs(image_bytes)
        if not probs_vision:
            return None

        vision_cls = max(probs_vision, key=probs_vision.get)
        vision_conf = float(probs_vision[vision_cls])

        ocr_scores = FaceAndVisionService._score_ocr_scene_cues(ocr_text)
        max_ocr_cls = max(ocr_scores, key=ocr_scores.get)
        max_ocr_score = float(ocr_scores[max_ocr_cls])
        total_ocr_score = sum(ocr_scores.values())

        # Không có tín hiệu văn bản nghiệp vụ rõ -> giữ nguyên 100% Vision (bảo toàn lọc ảnh rác 100%)
        if max_ocr_score < 1.5 or (probs_vision.get("KHONG_PHAI_MINH_CHUNG", 0.0) >= 0.80 and max_ocr_score < 2.8):
            return {
                "sceneClass": vision_cls,
                "confidence": round(vision_conf, 4),
                "visionClass": vision_cls,
                "visionConfidence": round(vision_conf, 4),
                "fusionApplied": False,
                "ocrTopClass": None,
                "probs": probs_vision,
            }

        # Nếu ảnh hiện trường sự kiện (tổng xác suất SU_KIEN_* >= 0.45), chỉ để nhóm SU_KIEN_* cạnh tranh qua OCR backdrop
        event_mass = sum(v for k, v in probs_vision.items() if k.startswith("SU_KIEN_"))
        doc_mass = probs_vision.get("GIAY_KHEN_GCN", 0.0) + probs_vision.get("GIAY_HIEN_MAU", 0.0)
        filtered_ocr = dict(ocr_scores)
        if event_mass >= 0.55 and max_ocr_cls in ("GIAY_KHEN_GCN", "GIAY_HIEN_MAU") and doc_mass < 0.25:
            filtered_ocr["GIAY_KHEN_GCN"] = 0.0
            filtered_ocr["GIAY_HIEN_MAU"] = 0.0
        elif doc_mass >= 0.65:
            # Khi hình ảnh rõ ràng là giấy tờ (GIAY_KHEN_GCN / GIAY_HIEN_MAU),
            # từ khóa hoạt động trong nội dung giấy ("CLB", "tình nguyện", "hội thảo", "bóng đá")
            # chỉ mô tả nội dung hoạt động, KHÔNG chia xác suất sang SU_KIEN_* làm tụt độ tin cậy giấy khen!
            for k in list(filtered_ocr.keys()):
                if k.startswith("SU_KIEN_"):
                    filtered_ocr[k] = 0.0

        f_max_cls = max(filtered_ocr, key=filtered_ocr.get)
        f_max_score = float(filtered_ocr[f_max_cls])
        f_total = sum(filtered_ocr.values())
        if f_max_score < 1.5 or f_total <= 0:
            return {
                "sceneClass": vision_cls,
                "confidence": round(vision_conf, 4),
                "visionClass": vision_cls,
                "visionConfidence": round(vision_conf, 4),
                "fusionApplied": False,
                "ocrTopClass": None,
                "probs": probs_vision,
            }

        probs_ocr = {k: (filtered_ocr[k] / f_total) for k in probs_vision}
        # Trọng số Late Fusion thích nghi theo độ mạnh tín hiệu chữ OCR đọc được
        if f_max_score >= 2.6:
            alpha = 0.62
        elif f_max_score >= 2.0:
            alpha = 0.52
        else:
            alpha = 0.38

        probs_fused = {
            k: (1.0 - alpha) * probs_vision[k] + alpha * probs_ocr.get(k, 0.0)
            for k in probs_vision
        }
        fused_cls = max(probs_fused, key=probs_fused.get)
        fused_conf = float(probs_fused[fused_cls])
        return {
            "sceneClass": fused_cls,
            "confidence": round(fused_conf, 4),
            "visionClass": vision_cls,
            "visionConfidence": round(vision_conf, 4),
            "fusionApplied": fused_cls != vision_cls,
            "ocrTopClass": f_max_cls,
            "probs": probs_fused,
        }

    @staticmethod
    def analyze_scene_vision(
        ocr_text: str,
        declared_activity: str,
        ocr_available: bool,
        image_bytes: Optional[bytes] = None,
    ) -> SceneVisionResult:
        mm_pred = FaceAndVisionService.classify_multimodal_scene(image_bytes, ocr_text if ocr_available else "")
        cv_pred = (mm_pred["sceneClass"], mm_pred["confidence"]) if mm_pred else None
        fusion_tag = " + OCR Fusion" if (mm_pred and mm_pred.get("fusionApplied")) else ""
        cv_suffix = f" · CV {_SCENE_ARCH_LABEL}{fusion_tag}: {cv_pred[0]} ({round(cv_pred[1] * 100)}%)" if cv_pred else ""
        if cv_pred and cv_pred[0] == "KHONG_PHAI_MINH_CHUNG" and cv_pred[1] >= 0.70:
            return SceneVisionResult(
                detectedBannerText=(ocr_text or "")[:500] or None,
                sceneContext=f"Model CV nhận diện ảnh không thuộc bối cảnh sự kiện/minh chứng{cv_suffix}",
                sceneClass=cv_pred[0],
                sceneConfidence=cv_pred[1],
                fusionApplied=bool(mm_pred and mm_pred.get("fusionApplied")),
                matchesActivity=False,
                available=True,
            )
        if not ocr_available:
            return SceneVisionResult(
                sceneContext=f"OCR chưa khả dụng{cv_suffix}",
                sceneClass=cv_pred[0] if cv_pred else None,
                sceneConfidence=cv_pred[1] if cv_pred else None,
                fusionApplied=False,
                matchesActivity=None,
                available=False,
            )
        text = re.sub(r"\s+", " ", ocr_text).strip()
        if not text:
            return SceneVisionResult(
                sceneContext=f"OCR không tìm thấy chữ trên ảnh{cv_suffix}",
                sceneClass=cv_pred[0] if cv_pred else None,
                sceneConfidence=cv_pred[1] if cv_pred else None,
                fusionApplied=False,
                matchesActivity=False,
                available=True,
            )
        normalize = lambda value: re.sub(
            r"[^a-z0-9 ]",
            "",
            "".join(
                c for c in unicodedata.normalize("NFD", value.casefold())
                if unicodedata.category(c) != "Mn"
            ),
        )
        activity_words = set(normalize(declared_activity).split())
        text_words = set(normalize(text).split())
        relevant = {word for word in activity_words if len(word) > 2}
        overlap = len(relevant & text_words) / len(relevant) if relevant else 0.0
        sequence_score = SequenceMatcher(None, normalize(declared_activity), normalize(text)).ratio()
        return SceneVisionResult(
            detectedBannerText=text[:500],
            sceneContext=f"Văn bản OCR trích xuất từ ảnh sự kiện{cv_suffix}",
            sceneClass=cv_pred[0] if cv_pred else None,
            sceneConfidence=cv_pred[1] if cv_pred else None,
            fusionApplied=bool(mm_pred and mm_pred.get("fusionApplied")),
            matchesActivity=overlap >= 0.3 or sequence_score >= 0.35,
            available=True,
        )
