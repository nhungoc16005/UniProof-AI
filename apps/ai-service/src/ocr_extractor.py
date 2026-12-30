import io
import os
import re
import shutil
import unicodedata
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from pathlib import Path
import time
from typing import Any, Optional

from PIL import Image, ImageEnhance, ImageOps

from .config import settings
from .ner_extractor import CertificateNerExtractor
from .schemas import BloodDonationData, EvidenceType, OcrBoxItem, OcrExtractionResult
from .unorouter_client import UnoRouterClient
from .vietnamese_ocr_engine import (
    is_rapidocr_installed,
    recognize_pil_image,
)


@dataclass(frozen=True)
class _RecognitionResult:
    text: str
    available: bool
    error: Optional[str] = None
    confidence: Optional[float] = None
    method: Optional[str] = None
    ambiguous: bool = False
    word_count: int = 0
    elapsed_ms: Optional[int] = None
    boxes: list[OcrBoxItem] = field(default_factory=list)


_TESSERACT_CANDIDATES = (
    r"C:\Program Files\Tesseract-OCR\tesseract.exe",
    r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    "/usr/bin/tesseract",
    "/usr/local/bin/tesseract",
)


def resolve_tesseract_cmd() -> Optional[str]:
    """Tìm tesseract.exe ngay cả khi Tesseract không nằm trên PATH."""
    configured = os.getenv("TESSERACT_CMD")
    if configured and Path(configured).exists():
        return configured
    found = shutil.which("tesseract")
    if found:
        return found
    local_app_data = os.getenv("LOCALAPPDATA")
    candidates = list(_TESSERACT_CANDIDATES)
    if local_app_data:
        candidates.append(str(Path(local_app_data) / "Programs" / "Tesseract-OCR" / "tesseract.exe"))
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    return None


def resolve_tessdata_dir() -> Optional[str]:
    """Ưu tiên thư mục tessdata cấu hình qua env, sau đó thư mục tessdata của dự án."""
    configured = os.getenv("TESSERACT_TESSDATA_DIR")
    if configured and Path(configured).is_dir():
        return configured
    project_tessdata = Path(__file__).resolve().parent.parent / "tessdata"
    if project_tessdata.is_dir():
        return str(project_tessdata)
    return None


def configure_tesseract_environment() -> None:
    """Cấu hình pytesseract trỏ đúng tesseract.exe và tessdata (gồm gói vie+eng)."""
    try:
        import pytesseract
    except ImportError:
        return
    tesseract_cmd = resolve_tesseract_cmd()
    if tesseract_cmd:
        pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
    tessdata_dir = resolve_tessdata_dir()
    if tessdata_dir and not os.getenv("TESSDATA_PREFIX"):
        os.environ["TESSDATA_PREFIX"] = tessdata_dir


class OcrExtractorService:
    @staticmethod
    def _prepare_ocr_candidates(image: Image.Image) -> list[tuple[str, Image.Image]]:
        """Create bounded OCR variants without changing the caller's image."""
        normalized = ImageOps.exif_transpose(image).convert("L")
        original = normalized.copy()

        max_dimension = max(normalized.size)
        scale = max(1.0, min(2.0, 2400.0 / max_dimension))
        scaled_size = (
            max(1, round(normalized.width * scale)),
            max(1, round(normalized.height * scale)),
        )
        contrast = ImageOps.autocontrast(normalized)
        contrast = ImageEnhance.Contrast(contrast).enhance(1.35)
        contrast = contrast.resize(scaled_size, Image.Resampling.LANCZOS)
        candidates = [
            ("original_gray", original),
            ("contrast_upscaled", contrast),
        ]

        try:
            import cv2
            import numpy as np

            pixels = np.asarray(contrast)
            minimum_dimension = min(pixels.shape)
            block_size = min(31, minimum_dimension if minimum_dimension % 2 else minimum_dimension - 1)
            if block_size >= 3:
                threshold = cv2.adaptiveThreshold(
                    pixels,
                    255,
                    cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                    cv2.THRESH_BINARY,
                    block_size,
                    11,
                )
                candidates.append(("adaptive_threshold", Image.fromarray(threshold, mode="L")))
        except ImportError:
            pass
        return candidates

    @staticmethod
    def extract_and_parse(
        file_bytes: bytes,
        evidence_type: str = EvidenceType.GIAY_KHEN.value,
        declared_name: Optional[str] = None,
        declared_student_code: Optional[str] = None,
        declared_activity_name: Optional[str] = None,
        declared_citizen_id: Optional[str] = None,
        ocr_engine: str = "auto",
    ) -> OcrExtractionResult:
        recognition = OcrExtractorService._extract_text_detailed(
            file_bytes,
            ocr_engine=ocr_engine,
            declared_name=declared_name,
        )
        return OcrExtractorService.parse_text(
            recognition.text,
            recognition.available,
            recognition.error,
            evidence_type,
            declared_name,
            declared_student_code,
            declared_activity_name,
            declared_citizen_id,
            recognition_confidence=recognition.confidence,
            recognition_method=recognition.method,
            recognition_ambiguous=recognition.ambiguous,
            processing_time_ms=recognition.elapsed_ms,
            ocr_boxes=recognition.boxes or None,
        )

    @staticmethod
    def extract_and_parse_many(
        files: list[bytes],
        evidence_type: str = EvidenceType.GIAY_KHEN.value,
        declared_name: Optional[str] = None,
        declared_student_code: Optional[str] = None,
        declared_activity_name: Optional[str] = None,
        declared_citizen_id: Optional[str] = None,
        ocr_engine: str = "auto",
    ) -> OcrExtractionResult:
        """OCR mọi tệp đính kèm, gộp văn bản rồi trích xuất một lần.

        Đảm bảo không bỏ sót nội dung nằm ở tệp thứ hai trở đi (P0-B).
        """
        recognitions: list[_RecognitionResult] = []
        for file_bytes in files:
            recognitions.append(
                OcrExtractorService._extract_text_detailed(
                    file_bytes,
                    ocr_engine=ocr_engine,
                    declared_name=declared_name,
                )
            )
        texts = [result.text for result in recognitions if result.available and result.text]
        merged = "\n".join(texts).strip()
        if not texts:
            any_available = any(result.available for result in recognitions)
            return OcrExtractionResult(
                rawText="",
                available=any_available,
                errorDetails=next(
                    (
                        result.error
                        for result in recognitions
                        if result.error
                    ),
                    "OCR không đọc được nội dung từ các tệp minh chứng.",
                ),
            )
        confidence_samples = [
            (result.confidence, result.word_count)
            for result in recognitions
            if result.confidence is not None and result.word_count
        ]
        total_words = sum(count for _confidence, count in confidence_samples)
        confidence = (
            round(sum(value * count for value, count in confidence_samples) / total_words, 1)
            if total_words
            else None
        )
        methods = [result.method for result in recognitions if result.method]
        total_elapsed = sum(result.elapsed_ms for result in recognitions if result.elapsed_ms is not None)
        first_boxes = recognitions[0].boxes if recognitions else []
        ambiguous = (
            any(result.ambiguous for result in recognitions)
            or OcrExtractorService._fields_disagree(texts)
        )
        return OcrExtractorService.parse_text(
            merged,
            True,
            None,
            evidence_type,
            declared_name,
            declared_student_code,
            declared_activity_name,
            declared_citizen_id,
            recognition_confidence=confidence,
            recognition_method=";".join(dict.fromkeys(methods)) or None,
            recognition_ambiguous=ambiguous,
            processing_time_ms=total_elapsed or None,
            ocr_boxes=first_boxes or None,
        )

    @staticmethod
    def parse_text(
        raw_text: str,
        available: bool,
        error: Optional[str],
        evidence_type: str = EvidenceType.GIAY_KHEN.value,
        declared_name: Optional[str] = None,
        declared_student_code: Optional[str] = None,
        declared_activity_name: Optional[str] = None,
        declared_citizen_id: Optional[str] = None,
        recognition_confidence: Optional[float] = None,
        recognition_method: Optional[str] = None,
        recognition_ambiguous: bool = False,
        processing_time_ms: Optional[int] = None,
        ocr_boxes: Optional[list[OcrBoxItem]] = None,
    ) -> OcrExtractionResult:
        ner_fields = CertificateNerExtractor.extract_entities(raw_text) if available and raw_text else None

        regex_name = OcrExtractorService._extract_name(raw_text, declared_name)
        ner_persons: list[str] = list(ner_fields.get("persons") or []) if ner_fields else []
        if not ner_persons and ner_fields and ner_fields.get("person"):
            ner_persons = [str(ner_fields["person"])]
        if declared_name:
            name_pool = [*ner_persons, *([regex_name] if regex_name else [])]
            if name_pool:
                student_name = max(
                    name_pool,
                    key=lambda cand: OcrExtractorService._vietnamese_name_match_ratio(declared_name, cand),
                )
            else:
                student_name = None
        else:
            student_name = (ner_persons[0] if ner_persons else None) or regex_name

        student_code = OcrExtractorService._extract_student_code(raw_text)
        blood_data = None
        if evidence_type == EvidenceType.GIAY_HIEN_MAU.value or "hiến máu" in raw_text.lower():
            blood_data = OcrExtractorService._extract_blood_donation_data(raw_text)

        name_ratio = 0.0
        if declared_name and student_name:
            name_ratio = OcrExtractorService._vietnamese_name_match_ratio(declared_name, student_name)

        code_matched = bool(
            declared_student_code
            and student_code
            and declared_student_code.strip() == student_code.strip()
        )
        code_mismatch = bool(
            declared_student_code
            and student_code
            and declared_student_code.strip() != student_code.strip()
        )

        # Activity name: kết hợp Hybrid NER hiểu ngữ cảnh + Regex (nếu Regex chứa trọn vẹn NER với đầy đủ tiền tố sự kiện thì lấy bản đầy đủ hơn)
        ner_activity = ner_fields.get("event") if ner_fields else None
        regex_activity = OcrExtractorService._extract_activity_name(raw_text)
        if ner_activity and regex_activity and len(regex_activity) <= 140 and ner_activity.casefold() in regex_activity.casefold():
            ocr_activity_name = regex_activity
        else:
            ocr_activity_name = ner_activity or regex_activity
        if (
            evidence_type == EvidenceType.GIAY_HIEN_MAU.value
            or re.search(r"hi[ếê]n\s+m[áa]u", raw_text, re.IGNORECASE)
        ):
            if not ocr_activity_name or re.search(
                r"ngh[ĩi]a\s+c[ửu]\s+cao\s+[đd][ẹe]p|hi[ếê]n\s+m[áa]u\s+c[ứu]u\s+ng[ươư][ờo]i",
                ocr_activity_name,
                re.IGNORECASE,
            ):
                ocr_activity_name = "Hiến máu tình nguyện"
        if ocr_activity_name and "70.3" in raw_text:
            ocr_activity_name = re.sub(r"\b70[.,]?33?\b", "70.3", ocr_activity_name)
        activity_name_ratio = 0.0
        activity_name_mismatch = False
        if declared_activity_name and ocr_activity_name:
            activity_name_ratio = round(
                SequenceMatcher(
                    None,
                    OcrExtractorService._normalize(declared_activity_name),
                    OcrExtractorService._normalize(ocr_activity_name),
                ).ratio()
                * 100,
                1,
            )
            activity_name_mismatch = activity_name_ratio < 50

        # Organizer & Issued Date (NER phân biệt ngày cấp vs ngày sinh, rồi chuẩn hóa ISO qua _extract_date)
        ner_org = ner_fields.get("organizer") if ner_fields else None
        organizer_extracted = ner_org or OcrExtractorService._extract_organizer(raw_text)
        ner_date_iso = OcrExtractorService._extract_date(ner_fields["date_text"]) if (ner_fields and ner_fields.get("date_text")) else None
        issued_date_extracted = ner_date_iso or OcrExtractorService._extract_date(raw_text)

        # CCCD verification for blood donation
        citizen_id_matched: Optional[bool] = None
        citizen_id_extracted: Optional[str] = None
        if blood_data and blood_data.citizenId:
            citizen_id_extracted = blood_data.citizenId
            if declared_citizen_id:
                citizen_id_matched = declared_citizen_id.strip() == blood_data.citizenId.strip()

        return OcrExtractionResult(
            rawText=raw_text,
            available=available,
            errorDetails=error,
            studentNameExtracted=student_name,
            studentCodeExtracted=student_code,
            activityNameExtracted=ocr_activity_name,
            organizerExtracted=organizer_extracted,
            issuedDateExtracted=issued_date_extracted,
            certificateNumber=OcrExtractorService._extract_cert_number(raw_text),
            bloodDonation=blood_data,
            nameMatchRatio=name_ratio,
            codeMatched=code_matched,
            codeMismatch=code_mismatch,
            activityNameMatchRatio=activity_name_ratio,
            activityNameMismatch=activity_name_mismatch,
            citizenIdMatched=citizen_id_matched,
            citizenIdExtracted=citizen_id_extracted,
            recognitionConfidence=recognition_confidence,
            recognitionMethod=recognition_method,
            recognitionAmbiguous=recognition_ambiguous,
            processingTimeMs=processing_time_ms,
            ocrBoxes=ocr_boxes,
        )

    @staticmethod
    def _extract_text(file_bytes: bytes) -> tuple[str, bool, Optional[str]]:
        result = OcrExtractorService._extract_text_detailed(file_bytes)
        return result.text, result.available, result.error

    @staticmethod
    def _extract_text_detailed(
        file_bytes: bytes,
        ocr_engine: str = "auto",
        declared_name: Optional[str] = None,
    ) -> _RecognitionResult:
        started = time.perf_counter()
        images: list[Image.Image] = []
        if file_bytes.startswith(b"%PDF"):
            try:
                import fitz
            except ImportError:
                return _RecognitionResult("", False, "Chưa cài PyMuPDF để đọc tệp PDF.")
            try:
                document: Any = fitz.open(stream=file_bytes, filetype="pdf")
                max_pages = int(__import__("os").getenv("OCR_PDF_MAX_PAGES", "20"))
                pages = [document.load_page(index) for index in range(min(document.page_count, max_pages))]
                pdf_text = "\n".join(str(page.get_text()) for page in pages).strip()
                if pdf_text:
                    return _RecognitionResult(
                        pdf_text,
                        True,
                        method="pdf_text_layer",
                        word_count=len(pdf_text.split()),
                        elapsed_ms=int((time.perf_counter() - started) * 1000),
                    )
                images = []
                for page in pages:
                    image_data = page.get_pixmap(
                            matrix=fitz.Matrix(2, 2),
                            alpha=False,
                    ).tobytes("png")
                    images.append(Image.open(io.BytesIO(image_data)))
            except Exception as error:
                return _RecognitionResult("", False, f"Không đọc được PDF: {error}")
        else:
            try:
                images = [Image.open(io.BytesIO(file_bytes))]
            except Exception as error:
                return _RecognitionResult("", False, f"Không đọc được ảnh: {error}")

        resolved_engine = (
            os.getenv("OCR_ENGINE", "rapidocr_vietocr")
            if ocr_engine == "auto"
            else ocr_engine
        ).strip().lower()

        # Nếu bật chế độ ưu tiên UnoRouter Vision (UNOROUTER_VISION_PRIMARY=true) ở chế độ auto
        if (
            ocr_engine == "auto"
            and settings.UNOROUTER_VISION_FALLBACK_ENABLED
            and settings.UNOROUTER_VISION_PRIMARY
            and images
        ):
            vision_hit = UnoRouterClient.vision_ocr_fallback(images[0])
            if vision_hit:
                v_text, v_model = vision_hit
                return _RecognitionResult(
                    text=v_text,
                    available=True,
                    confidence=92.0,
                    method=f"unorouter_vision:{v_model}",
                    ambiguous=False,
                    word_count=len(v_text.split()),
                    elapsed_ms=int((time.perf_counter() - started) * 1000),
                )

        if resolved_engine in {"rapidocr_vietocr", "rapidocr"} and is_rapidocr_installed():
            engine_outputs = [
                recognize_pil_image(image, mode=resolved_engine)
                for image in images
            ]
            valid_outputs = [out for out in engine_outputs if out.available and out.text]
            if valid_outputs:
                merged_text = "\n".join(out.text for out in valid_outputs).strip()
                confs = [out.confidence for out in valid_outputs if out.confidence is not None]
                mean_conf = round(sum(confs) / len(confs), 1) if confs else None
                first_boxes = [
                    OcrBoxItem(
                        text=box.text,
                        confidence=box.confidence,
                        bbox=[box.bbox[0], box.bbox[1], box.bbox[2], box.bbox[3]],
                    )
                    for box in engine_outputs[0].boxes
                ]
                # Dự phòng Vision LLM trên UnoRouter khi:
                # 1) Điểm tin cậy trung bình dưới ngưỡng hoặc quá ngắn
                # 2) Có dòng con đọc yếu (< 72%, VD chữ bị con dấu đỏ đè lên)
                # 3) Đã có tên sinh viên khai báo nhưng tên OCR đọc ra chưa khớp >= 85% (VD font thư pháp Lê -> Tê)
                min_box_conf = min((b.confidence for b in first_boxes), default=100.0)
                local_name_mismatch = False
                if declared_name:
                    extracted_local_name = OcrExtractorService._extract_name(merged_text, declared_name)
                    if not extracted_local_name or (
                        OcrExtractorService._vietnamese_name_match_ratio(declared_name, extracted_local_name) < 85.0
                    ):
                        local_name_mismatch = True

                should_try_vision = (
                    ocr_engine == "auto"
                    and settings.UNOROUTER_VISION_FALLBACK_ENABLED
                    and bool(images)
                    and (
                        (mean_conf is not None and mean_conf < settings.UNOROUTER_VISION_MIN_CONFIDENCE)
                        or len(merged_text) < 35
                        or min_box_conf < 72.0
                        or local_name_mismatch
                    )
                )
                if should_try_vision:
                    vision_hit = UnoRouterClient.vision_ocr_fallback(images[0])
                    if vision_hit and len(vision_hit[0]) >= max(20, int(len(merged_text) * 0.65)):
                        v_text, v_model = vision_hit
                        return _RecognitionResult(
                            text=v_text,
                            available=True,
                            confidence=90.0,
                            method=f"unorouter_vision:{v_model}",
                            ambiguous=False,
                            word_count=len(v_text.split()),
                            elapsed_ms=int((time.perf_counter() - started) * 1000),
                            boxes=first_boxes,
                        )
                return _RecognitionResult(
                    text=merged_text,
                    available=True,
                    confidence=mean_conf,
                    method=valid_outputs[0].engine,
                    ambiguous=False,
                    word_count=len(merged_text.split()),
                    elapsed_ms=int((time.perf_counter() - started) * 1000),
                    boxes=first_boxes,
                )
            # Nếu VietOCR hoàn toàn không đọc được chữ ở chế độ auto -> thử Vision LLM dự phòng 1 lần
            if ocr_engine == "auto" and settings.UNOROUTER_VISION_FALLBACK_ENABLED and images:
                vision_hit = UnoRouterClient.vision_ocr_fallback(images[0])
                if vision_hit:
                    v_text, v_model = vision_hit
                    return _RecognitionResult(
                        text=v_text,
                        available=True,
                        confidence=88.0,
                        method=f"unorouter_vision:{v_model}",
                        ambiguous=False,
                        word_count=len(v_text.split()),
                        elapsed_ms=int((time.perf_counter() - started) * 1000),
                    )
            if ocr_engine in {"rapidocr_vietocr", "rapidocr"}:
                first_err = next((out.error for out in engine_outputs if out.error), None)
                any_avail = any(out.available for out in engine_outputs)
                return _RecognitionResult(
                    "",
                    any_avail,
                    first_err or "OCR không tìm thấy văn bản đọc được.",
                    method=resolved_engine,
                    elapsed_ms=int((time.perf_counter() - started) * 1000),
                )

        try:
            import pytesseract  # noqa: F401
        except ImportError:
            return _RecognitionResult(
                "",
                False,
                "Chưa cài pytesseract và Tesseract OCR; không thể trích xuất văn bản.",
                elapsed_ms=int((time.perf_counter() - started) * 1000),
            )

        configure_tesseract_environment()
        language = os.getenv("TESSERACT_LANGUAGES", "vie+eng")
        results = [
            OcrExtractorService._recognize_image(image, language)
            for image in images
        ]
        text_results = [result for result in results if result.available and result.text]
        if not text_results:
            if any(result.available for result in results):
                return _RecognitionResult(
                    "",
                    True,
                    "OCR đã chạy nhưng không tìm thấy văn bản đọc được.",
                    elapsed_ms=int((time.perf_counter() - started) * 1000),
                )
            error = next(
                (result.error for result in results if result.error),
                "Không tìm thấy chương trình Tesseract OCR trên máy chủ.",
            )
            return _RecognitionResult("", False, error, elapsed_ms=int((time.perf_counter() - started) * 1000))

        word_count = sum(result.word_count for result in text_results)
        confidence_results = [
            result for result in text_results
            if result.confidence is not None and result.word_count
        ]
        confidence = (
            round(
                sum(result.confidence * result.word_count for result in confidence_results)
                / sum(result.word_count for result in confidence_results),
                1,
            )
            if confidence_results
            else None
        )
        texts = [result.text for result in text_results]
        methods = [result.method for result in text_results if result.method]
        return _RecognitionResult(
            text="\n".join(texts).strip(),
            available=True,
            confidence=confidence,
            method=";".join(dict.fromkeys(methods)) or None,
            ambiguous=(
                any(result.ambiguous for result in text_results)
                or OcrExtractorService._fields_disagree(texts)
            ),
            word_count=word_count,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
        )

    @staticmethod
    def _recognize_image(image: Image.Image, language: str) -> _RecognitionResult:
        import pytesseract

        attempts = (
            ("original_gray", 3),
            ("contrast_upscaled", 6),
            ("adaptive_threshold", 11),
        )
        prepared = dict(OcrExtractorService._prepare_ocr_candidates(image))
        successful: list[tuple[str, int, str, float, int]] = []
        errors: list[str] = []
        invoked = False

        for candidate_name, page_mode in attempts:
            candidate = prepared.get(candidate_name)
            if candidate is None:
                continue
            try:
                data = pytesseract.image_to_data(
                    candidate,
                    lang=language,
                    config=f"--oem 1 --psm {page_mode}",
                    output_type=pytesseract.Output.DICT,
                    timeout=settings.TESSERACT_TIMEOUT_SECONDS,
                )
                invoked = True
            except pytesseract.TesseractNotFoundError:
                errors.append("Không tìm thấy chương trình Tesseract OCR trên máy chủ.")
                continue
            except pytesseract.TesseractError as error:
                errors.append(f"Tesseract OCR lỗi: {error}")
                continue
            except RuntimeError as error:
                errors.append(
                    "OCR quá thời gian xử lý; cán bộ cần kiểm tra trực tiếp tệp minh chứng."
                    if "timeout" in str(error).lower()
                    else "OCR gặp lỗi khi xử lý tệp; cán bộ cần kiểm tra trực tiếp tệp minh chứng."
                )
                continue

            words = [str(value).strip() for value in data.get("text", [])]
            confidences = data.get("conf", [])
            block_numbers = data.get("block_num", [])
            paragraph_numbers = data.get("par_num", [])
            line_numbers = data.get("line_num", [])
            lines: dict[tuple[str, str, str], list[str]] = {}
            valid_confidences: list[float] = []
            word_count = 0
            for index, word in enumerate(words):
                if not word:
                    continue
                word_count += 1
                block = str(block_numbers[index]) if index < len(block_numbers) else "1"
                paragraph = str(paragraph_numbers[index]) if index < len(paragraph_numbers) else "1"
                line = str(line_numbers[index]) if index < len(line_numbers) else "1"
                lines.setdefault((block, paragraph, line), []).append(word)
                if index < len(confidences):
                    try:
                        confidence = float(confidences[index])
                    except (TypeError, ValueError):
                        continue
                    if confidence >= 0:
                        valid_confidences.append(confidence)
            text = "\n".join(" ".join(line_words) for line_words in lines.values()).strip()
            if text:
                mean_confidence = (
                    sum(valid_confidences) / len(valid_confidences)
                    if valid_confidences
                    else 0.0
                )
                successful.append((
                    candidate_name,
                    page_mode,
                    text,
                    mean_confidence,
                    word_count,
                ))

        if not successful:
            if invoked:
                return _RecognitionResult(
                    "",
                    True,
                    "OCR đã chạy nhưng không tìm thấy văn bản đọc được.",
                )
            return _RecognitionResult(
                "",
                False,
                errors[0] if errors else "Không có candidate OCR khả dụng.",
            )

        selected = max(successful, key=lambda result: result[3])
        names = {
            name
            for _candidate, _page_mode, text, _confidence, _count in successful
            if (name := OcrExtractorService._extract_name(text))
        }
        student_codes = {
            code
            for _candidate, _page_mode, text, _confidence, _count in successful
            if (code := OcrExtractorService._extract_student_code(text))
        }
        return _RecognitionResult(
            text=selected[2],
            available=True,
            confidence=round(selected[3], 1),
            method=f"{selected[0]}:psm{selected[1]}",
            ambiguous=len(names) > 1 or len(student_codes) > 1,
            word_count=selected[4],
        )

    @staticmethod
    def _fields_disagree(texts: list[str]) -> bool:
        names = {
            name
            for text in texts
            if (name := OcrExtractorService._extract_name(text))
        }
        student_codes = {
            code
            for text in texts
            if (code := OcrExtractorService._extract_student_code(text))
        }
        return len(names) > 1 or len(student_codes) > 1

    @staticmethod
    def _normalize(value: str) -> str:
        decomposed = unicodedata.normalize("NFD", value.casefold())
        return re.sub(r"[^a-z0-9]", "", "".join(c for c in decomposed if unicodedata.category(c) != "Mn"))

    @staticmethod
    def _vietnamese_name_match_ratio(declared_name: str, extracted_name: str) -> float:
        """So khớp họ tên tiếng Việt theo từ và ưu tiên tên chính (từ cuối) để tránh trùng họ phổ biến bị đội %."""
        def _tokens(val: str) -> list[str]:
            decomposed = unicodedata.normalize("NFD", val.casefold())
            plain = "".join(c for c in decomposed if unicodedata.category(c) != "Mn").replace("đ", "d")
            return [tok for tok in re.sub(r"[^a-z]+", " ", plain).split() if tok]

        d_toks = _tokens(declared_name)
        e_toks = _tokens(extracted_name)
        if not d_toks or not e_toks:
            return 0.0

        def _tok_sim(a: str, b: str) -> float:
            if a == b:
                return 1.0
            if len(a) >= 4 and len(b) >= 4 and a[0] == b[0]:
                r = SequenceMatcher(None, a, b).ratio()
                if r >= 0.8:
                    return 0.85
            return 0.0

        given_sim = _tok_sim(d_toks[-1], e_toks[-1])
        used: set[int] = set()
        matched = 0.0
        for dt in d_toks:
            best_idx = -1
            best_s = 0.0
            for idx, et in enumerate(e_toks):
                if idx in used:
                    continue
                s = _tok_sim(dt, et)
                if s > best_s:
                    best_s = s
                    best_idx = idx
            if best_idx >= 0 and best_s > 0.0:
                used.add(best_idx)
                matched += best_s

        token_ratio = matched / max(len(d_toks), len(e_toks))
        if given_sim > 0.0:
            return round(min(100.0, token_ratio * 100.0), 1)
        # Tên chính (từ cuối) khác hẳn nhau -> trần tối đa 25% để không bao giờ bị đội lên 50-60% chỉ vì trùng họ Nguyễn
        return round(min(25.0, token_ratio * 60.0), 1)

    @staticmethod
    def _extract_name(text: str, declared_name: Optional[str] = None) -> Optional[str]:
        non_name_prefixes = (
            "tinh nguyen vien", "thanh vien", "ban to chuc", "tham gia",
            "hoan thanh", "dat giai", "cuoc thi", "chien dich", "chuong trinh",
            "da tham gia", "da hoan thanh", "giay chung nhan", "giay khen",
        )

        def _is_plausible_name(candidate: str) -> bool:
            words = candidate.split()
            if not (2 <= len(words) <= 6):
                return False
            if any(char.isdigit() for char in candidate):
                return False
            norm_spaces = re.sub(
                r"\s+",
                " ",
                "".join(
                    c for c in unicodedata.normalize("NFD", candidate.casefold())
                    if unicodedata.category(c) != "Mn"
                ).replace("đ", "d"),
            ).strip()
            return not any(norm_spaces.startswith(prefix) for prefix in non_name_prefixes)

        patterns = (
            r"(?:họ\s*và\s*tên|họ\s*tên|sinh\s*viên|đồng\s*chí|người\s*hiến|học\s*viên|"
            r"ho\s*va\s*ten|ho\s*ten|sinh\s*vien|dong\s*chi|nguoi\s*hien|hoc\s*vien)"
            r"\s*[:\-]\s*(.+?)(?=\s{2,}|\s+(?:mssv|mã\s*(?:số\s*)?sinh\s*viên|ma\s*(?:so\s*)?sinh\s*vien|cccd|cmnd|lớp|lop|chi\s*đoàn|chi\s*doan|đơn\s*vị|don\s*vi|chứng\s*nhận|chung\s*nhan|giấy\s*khen|giay\s*khen)\b|\n|$)",
            r"(?:this\s+is\s+to\s+certify\s+that|awarded\s+to|presented\s+to)\s*[:\-]?\s*\n?\s*([^\n,;]{4,60})",
            r"(?:chứng nhận|tặng)[ \t]+(?:sinh viên[ \t]+)?([^\n,;]{5,60})",
        )
        for pattern in patterns:
            match = re.search(pattern, text, re.IGNORECASE)
            if match:
                candidate = re.sub(r"\s+", " ", match.group(1)).strip(" :-")
                if _is_plausible_name(candidate):
                    return candidate
        if declared_name:
            expected = OcrExtractorService._normalize(declared_name)
            candidates = [
                re.sub(r"\s+", " ", line).strip(" :-")
                for line in text.splitlines()
                if len(line.split()) >= 2 and len(line.strip()) <= 80
            ]
            matches = [
                (SequenceMatcher(None, expected, OcrExtractorService._normalize(candidate)).ratio(), candidate)
                for candidate in candidates
            ]
            if matches:
                ratio, candidate = max(matches, key=lambda match: match[0])
                if ratio >= 0.75:
                    return candidate
        # Fallback: tìm dòng in hoa 2-5 từ tiếng Việt đứng riêng (phổ biến trên giấy khen/GCN).
        org_keywords = (
            "truong", "dai hoc", "khoa", "doan", "hoi", "mang luoi", "quy",
            "cong hoa", "doc lap", "giay chung nhan", "giay khen", "ban chap hanh",
            "uy ban", "certificate", "participation", "da nang", "viet nam", "chi doan",
        )
        for raw_line in text.splitlines():
            line = re.sub(r"\s+", " ", raw_line).strip(" :-—•*")
            if not _is_plausible_name(line):
                continue
            words = line.split()
            if not (2 <= len(words) <= 5):
                continue
            if line == line.upper() and any(ch.isalpha() for ch in line):
                norm_line = re.sub(
                    r"\s+",
                    " ",
                    "".join(
                        c for c in unicodedata.normalize("NFD", line.casefold())
                        if unicodedata.category(c) != "Mn"
                    ).replace("đ", "d"),
                )
                if not any(kw in norm_line for kw in org_keywords):
                    return line
        return None

    @staticmethod
    def _extract_student_code(text: str) -> Optional[str]:
        norm_text = "".join(
            ch for ch in unicodedata.normalize("NFD", text) if unicodedata.category(ch) != "Mn"
        ).replace("đ", "d").replace("Đ", "D")
        match = re.search(
            r"(?:MSSV|Ma\s*(?:sinh\s*vien|so\s*(?:SV|sinh\s*vien))|Student\s*ID)"
            r"(?:\s*\([^)]{1,16}\))?\s*[:.\-]?\s*(\d{8,12})",
            norm_text,
            re.IGNORECASE,
        )
        return match.group(1) if match else None

    @staticmethod
    def _extract_activity_name(text: str) -> Optional[str]:
        if not text:
            return None
        lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines() if ln.strip()]

        # 1. Nhãn tường minh ("Tên hoạt động: ...", "Tên đề tài: ...")
        field_match = re.search(
            r"(?:tên\s*(?:hoạt động|sự kiện|chương trình|đề tài)|hoạt động|sự kiện|"
            r"ten\s*(?:hoat dong|su kien|chuong trinh|de tai)|hoat dong|su kien)"
            r"\s*[:\-]\s*([^\n.;]{5,140})",
            text,
            re.IGNORECASE,
        )
        if field_match:
            return field_match.group(1).strip(" \"'“”")

        # 1b. Mẫu "BAN TỔ CHỨC SỰ KIỆN / CHƯƠNG TRÌNH / CUỘC THI <TÊN SỰ KIỆN> TRÂN TRỌNG GHI NHẬN / CẢM ƠN..."
        btc_event_match = re.search(
            r"(?:ban\s+t[ổồỏõọo]\s+ch[ứừửữựưủu]c)\s+"
            r"((?:s[ựựụu]\s+ki[ệềểễệe]n|ch[ươư]ng\s+tr[ìi]nh|cu[ộôồốổỗo]c\s+thi|gi[ảa]i(?:\s+ch[ạa]y)?|"
            r"ng[àa]y\s+h[ộô]i|chi[ếê]n\s+d[ịi]ch|h[ộô]i\s+(?:th[ảa]o|ngh[ịi]|thi|thao))"
            r"\s+[^\n.;:]{4,110}?)"
            r"(?=\s+(?:tr[âaàầảãạ]n\s+tr[ọo]ng|tr[àa]n\s+tr[ọo]ng|ghi\s+nh[ậa]n|ch[ứu]ng\s+nh[ậa]n|"
            r"c[ảa]m\s+[ơoô]n|k[íi]nh\s+t[ặa]ng|trao\s+t[ặa]ng|t[ặa]ng)\b|\n|$)",
            text,
            re.IGNORECASE,
        )
        if btc_event_match:
            ev = re.sub(r"\s+", " ", btc_event_match.group(1)).strip(" \"'“”:.-")
            # Chuẩn hóa lỗi OCR phổ biến trên số thập phân sự kiện (vd "IRONMAN 7033" -> "IRONMAN 70.3" khi văn bản có "70.3")
            if "70.3" in text:
                ev = re.sub(r"\b70[.,]?33?\b", "70.3", ev)
            if len(ev) >= 6:
                return ev[:160]

        # 2. Mẫu "ĐÃ THAM GIA / ĐÃ HOÀN THÀNH" đi kèm tên hoạt động ở cùng dòng hoặc dòng kế tiếp
        lead_in_re = re.compile(
            r"(?:(?:\b(?:tại|trong|cho|của|ở|at|in|for|of|the|as\s+a?\s*volunteer\s+at)\b)\s*$|"
            r"\b(?:xuất\s+sắc\s+nhiệm\s+vụ|nhiệm\s+vụ\s+(?:tại|tình\s+nguyện)|"
            r"đóng\s+góp\s+tích\s+cực|tích\s+cực\s+hỗ\s+trợ|"
            r"for\s+duty\s+finishing|completing\s+his|role\s+as\s+volunteer)\b)",
            re.IGNORECASE,
        )
        praise_prose_re = re.compile(
            r"^(?:c[ủu]a\s+b[ạa]n|kh[ôo]ng\s+ch[ỉi]|g[óo]p\s+ph[ầaá]n|lan\s+t[ỏo]a|v[àa]\s+s[ựu])\b",
            re.IGNORECASE,
        )
        meta_line_re = re.compile(
            r"^(?:ngày|lớp|mssv|mã\s*số|đơn\s*vị|khoa\s*:|đà\s*nẵng|da\s*nang|tm\.|"
            r"ban\s*chấp\s*hành|ký\s*tên|chứng\s*nhận|cảm\s*ơn|thank\s*you)\b",
            re.IGNORECASE,
        )
        for idx, line in enumerate(lines):
            # Bỏ qua câu văn cảm ơn dạng "Sự tham gia của bạn không chỉ góp phần..."
            if re.search(r"\bs[ựụu]\s+tham\s+gia\s+c[ủu]a\b", line, re.IGNORECASE):
                continue
            inline_after = re.search(
                r"(?:đã\s+tham\s+gia|đã\s+hoàn\s+thành|tích\s+cực\s+tham\s+gia|tham\s+gia(?:\s+hỗ\s+trợ)?)\s+([^\n.;]{6,140})",
                line,
                re.IGNORECASE,
            )
            if inline_after:
                candidate = inline_after.group(1).strip(" :.-")
                if praise_prose_re.search(candidate):
                    continue
                # Nếu phần sau "đã hoàn thành / đã tham gia" chỉ là câu dẫn song ngữ
                # (vd "xuất sắc nhiệm vụ tại / for duty finishing his/ her role as volunteer at") -> lấy DÒNG KẾ TIẾP
                if lead_in_re.search(candidate) and idx + 1 < len(lines):
                    next_line = lines[idx + 1].strip(" \"'“”:.-")
                    if len(next_line) >= 4 and not meta_line_re.search(next_line):
                        return next_line[:160]
                # Nếu sau "Đã tham gia" chỉ là danh từ chung (vd "Chương trình") còn tên thật nằm ở dòng dưới -> nối thêm dòng dưới
                if re.match(
                    r"^(?:chương\s*trình|cuộc\s*thi|hoạt\s*động|chiến\s*dịch|hội\s*thi|ngày\s*hội|hội\s*nghị|hội\s*thảo|hội\s*thao|giải\s*thưởng)$",
                    candidate.strip("\"'“”"),
                    re.IGNORECASE,
                ) and idx + 1 < len(lines):
                    next_line = lines[idx + 1].strip(" \"'“”:.-")
                    if len(next_line) >= 4 and not meta_line_re.search(next_line):
                        clean_cand = candidate.strip(" \"'“”")
                        return f"{clean_cand} {next_line}"[:160]

                # Nối tiếp dòng dưới khi dấu ngoặc kép chưa đóng hoặc dòng dưới bắt đầu bằng chữ thường (câu bị ngắt dòng)
                cur_idx = idx
                for _ in range(2):
                    if cur_idx + 1 >= len(lines):
                        break
                    nxt = lines[cur_idx + 1].strip()
                    if not nxt or meta_line_re.search(nxt):
                        break
                    unclosed_double = candidate.count('"') % 2 == 1
                    unclosed_curly = ("“" in candidate) and ("”" not in candidate)
                    lowercase_cont = bool(nxt) and nxt[0].islower()
                    if unclosed_double or unclosed_curly or lowercase_cont:
                        candidate = f"{candidate} {nxt}".strip()
                        cur_idx += 1
                        if unclosed_double and candidate.count('"') % 2 == 0:
                            break
                        if unclosed_curly and "”" in candidate:
                            break
                    else:
                        break

                # Nếu có cụm tên nằm trong ngoặc kép đã đóng và theo sau là địa điểm ("... 2026" tại địa bàn ...), cắt gọn tại dấu ngoặc đóng
                quoted_trim = re.match(r'^(.+?["”])(?:\s+(?:tại|ở|do|trong\s+khuôn\s+khổ)\b.*)?$', candidate, re.IGNORECASE)
                if quoted_trim:
                    candidate = quoted_trim.group(1)
                candidate = candidate.strip(" :.-")
                if len(candidate) >= 2 and ((candidate[0] == '"' and candidate[-1] == '"') or (candidate[0] == '“' and candidate[-1] == '”')):
                    candidate = candidate[1:-1].strip()
                if len(candidate) >= 6 and not lead_in_re.search(candidate) and not re.match(r"^(?:và|trong|tại|ngày|năm)\b", candidate, re.IGNORECASE):
                    return candidate[:160]
            if re.search(r"^(?:đã\s+tham\s+gia|đã\s+hoàn\s+thành|tham\s+gia|volunteer\s+in|participated\s+in)\b[:\s-]*$", line, re.IGNORECASE):
                if idx + 1 < len(lines):
                    next_line = lines[idx + 1].strip(" \"'“”:.-")
                    if len(next_line) >= 5 and not meta_line_re.search(next_line):
                        return next_line[:140]

        # 3. Từ khóa sự kiện / học thuật / phong trào phổ biến trên GCN (Việt + song ngữ quốc tế)
        activity_match = re.search(
            r"\b(?:chương trình|chuong trinh|cuộc thi|cuoc thi|hội thi|hoi thi|"
            r"hội nghị|hoi nghi|hội thảo|hoi thao|hội thao|hoi thao|"
            r"ngày hội|ngay hoi|chiến dịch|chien dich|giải thưởng|giai thuong|"
            r"giải chạy|giai chay|tọa đàm|toa dam|talkshow|workshop|"
            r"phong trào|phong trao|lớp tập huấn|lop tap huan|diễn đàn|dien dan|"
            r"hackathon|marathon|ironman|triathlon|festival|summit|bootcamp|challenge|tedx|olympic)"
            r"(?:\s+[^\n.;]{3,130})?",
            text,
            re.IGNORECASE,
        )
        if activity_match:
            # Nếu từ khóa (vd Marathon) nằm ở giữa dòng -> lấy cả dòng chứa sự kiện đó
            for line in lines:
                if activity_match.group(0).lower() in line.lower() and not meta_line_re.search(line):
                    if not lead_in_re.search(line) and len(line) <= 140:
                        return line.strip(" \"'“”")
            return activity_match.group(0).strip(" \"'“”")

        # 4. Fallback tiếng Anh (ví dụ World Cleanup Day 2026, Star Awards 2026)
        en_match = re.search(
            r"(?:volunteer\s+(?:in|at)|participated\s+in|in\s+the)\s+([^\n.;]{5,120})",
            text,
            re.IGNORECASE,
        )
        if en_match:
            return en_match.group(1).strip(" \"'“”?!")

        # 5. Fallback Giấy khen học tập / khen thưởng ("Đã đạt thành tích...", "Đã có thành tích...")
        achievement_match = re.search(
            r"((?:đã\s+)?(?:đạt|có)\s+thành\s+tích\s+[^\n.;]{5,140})",
            text,
            re.IGNORECASE,
        )
        if achievement_match:
            return re.sub(r"\s+", " ", achievement_match.group(1)).strip(" \"'“”:.-")[:160]

        return None

    @staticmethod
    def _extract_organizer(text: str) -> Optional[str]:
        if not text:
            return None
        skip_role_re = re.compile(
            r"(?:trưởng\s*ban\s*tổ\s*chức|head\s*of\s*(?:the\s*)?organizing|thay\s*mặt\s*ban\s*tổ\s*chức)",
            re.IGNORECASE,
        )
        # Cắt bỏ cụm động từ chứng nhận / cảm ơn đi liền phía sau tên đơn vị tổ chức (chấp nhận cả lỗi dấu OCR: tràn/trần trọng)
        tail_cut_re = re.compile(
            r"\s+(?:tr[âaàầảãạ]n\s+tr[ọo]ng|tr[àa]n\s+tr[ọo]ng|ghi\s+nh[ậa]n|ch[ứu]ng\s+nh[ậa]n|chung\s+nhan|"
            r"c[ảa]m\s+[ơoô]n|k[íi]nh\s+t[ặa]ng|trao\s+t[ặa]ng|certifies|certify)\b.*$",
            re.IGNORECASE,
        )
        for match in re.finditer(
            r"(?:đơn vị tổ chức|ban tổ chức|trường đại học|đoàn trường|hội sinh viên)\s*[:\-]?\s*([^\n]{0,120})",
            text,
            re.IGNORECASE,
        ):
            raw_cand = re.sub(r"\s+", " ", match.group(0)).strip(" :.-")
            if skip_role_re.search(raw_cand):
                continue
            cand = tail_cut_re.sub("", raw_cand).strip(" :.-")
            if "70.3" in text:
                cand = re.sub(r"\b70[.,]?33?\b", "70.3", cand)
            # Bỏ qua nếu sau khi cắt chỉ còn cụm chung chung "Ban tổ chức" / "Đơn vị tổ chức" không có tên tổ chức cụ thể
            if len(cand) < 5 or re.fullmatch(r"(?:ban\s+t[ổồỏõọo]\s+ch[ứừửữựưủu]c|đ[ơo]n\s+v[ịi]\s+t[ổồỏõọo]\s+ch[ứừửữựưủu]c)", cand, re.IGNORECASE):
                continue
            return cand

        # Fallback cho GCN sự kiện/thương hiệu: "Cảm ơn bạn đã là một phần của <Đơn vị>" / "part of <Đơn vị>"
        part_of = re.search(
            r"(?:một\s+phần\s+của|part\s+of)\s+([^\n.;,]{3,80})",
            text,
            re.IGNORECASE,
        )
        if part_of:
            return part_of.group(1).strip(" \"'“”.!")
        return None

    @staticmethod
    def _extract_date(text: str) -> Optional[str]:
        from datetime import date

        if not text:
            return None
        decomposed = unicodedata.normalize("NFD", text.casefold())
        normalized = "".join(
            character
            for character in decomposed
            if unicodedata.category(character) != "Mn"
        ).replace("đ", "d")

        def valid_iso(y: int, m: int, d: int) -> Optional[str]:
            if not (2018 <= y <= 2030):
                return None
            try:
                return date(y, m, d).isoformat()
            except ValueError:
                return None

        # 1. Ưu tiên mẫu tiếng Việt "ngày DD tháng MM năm YYYY" (chấp nhận OCR dính/sai dấu phẩy)
        for match in re.finditer(
            r"(?:ngay\s*|\b)(\d{1,2})\s*(?:[/.-]|thang)\s*(\d{1,2})\s*(?:[/.,-]|\s*,?\s*nam)\s*(\d{4})\b",
            normalized,
            re.IGNORECASE,
        ):
            day, month, year = (int(value) for value in match.groups())
            iso = valid_iso(year, month, day)
            if iso:
                return iso

        # 2. Mẫu tiếng Anh "DD Month YYYY"
        month_map = {
            "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
            "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
            "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
            "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
        }
        en_match = re.search(
            r"\b(\d{1,2})[\s,./?-]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s,./?-]+(\d{4})\b",
            normalized,
            re.IGNORECASE,
        )
        if en_match:
            day = int(en_match.group(1))
            month = month_map.get(en_match.group(2).lower(), 0)
            year = int(en_match.group(3))
            iso = valid_iso(year, month, day)
            if iso:
                return iso

        # 3. Mẫu chỉ có tháng/năm ("tháng 3 năm 2026", "tháng 03/2026", hoặc "Ngày cấp / Date Issued: 12/2026")
        month_only = re.search(
            r"(?:thang\s*(\d{1,2})\s*(?:[/.-]|nam)\s*(\d{4})|"
            r"(?:ngay\s*cap|date\s*issued|issued)\s*[:.\-/]?\s*(?:date\s*issued\s*[:.\-/]?\s*)?(\d{1,2})\s*[/.-]\s*(\d{4}))",
            normalized,
            re.IGNORECASE,
        )
        if month_only:
            m_str = month_only.group(1) or month_only.group(3)
            y_str = month_only.group(2) or month_only.group(4)
            month, year = int(m_str), int(y_str)
            iso = valid_iso(year, month, 1)
            if iso:
                return iso

        return None

    @staticmethod
    def _extract_cert_number(text: str) -> Optional[str]:
        match = re.search(
            r"(?:(?:QĐ|quyết\s+định)\s+số|số\s*(?:QĐ|quyết\s+định)?|QĐ)\s*[:.]?\s*"
            r"((?=[A-Za-zÀ-ỹĐđ0-9/.-]*\d)[A-Za-zÀ-ỹĐđ0-9/.-]{3,35})",
            text,
            re.IGNORECASE,
        )
        return match.group(1).strip(" .:-") if match else None

    @staticmethod
    def _extract_blood_donation_data(text: str) -> BloodDonationData:
        volume_match = re.search(r"\b(250|350|450)\s*(?:ml|mL)\b", text)
        citizen_match = re.search(r"(?:CCCD|CMND|Số định danh)\s*[:.]?\s*(\d{9,12})", text, re.IGNORECASE)
        birth_match = re.search(r"(?:Ngày sinh|Sinh ngày)\s*[:.]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})", text, re.IGNORECASE)
        donation_match = re.search(r"(?:Ngày hiến|Hiến ngày)\s*[:.]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})", text, re.IGNORECASE)
        return BloodDonationData(
            bloodVolumeMl=int(volume_match.group(1)) if volume_match else None,
            citizenId=citizen_match.group(1) if citizen_match else None,
            birthDate=birth_match.group(1) if birth_match else None,
            donationDate=donation_match.group(1) if donation_match else None,
        )
