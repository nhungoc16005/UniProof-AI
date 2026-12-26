import base64
import binascii
import io
import os
import re
from datetime import date
from urllib.parse import urlparse

import httpx
from PIL import Image

from .config import settings
from .face_verifier import FaceAndVisionService
from .llm_assistant import sanitize_event_text_for_llm
from .ocr_extractor import OcrExtractorService
from .predictor import CRITERION_HUMAN_NAMES, CRITERION_LABEL_TO_CODE, predict_rubric_criterion
from .qr_verifier import QrVerifierService
from .quality_forensics import QualityAndForensicsService
from .template_matcher import TemplateMatcher
from .unorouter_client import UnoRouterClient
from .schemas import (
    EvidenceType,
    FaceVerificationResult,
    DocumentCheckItem,
    DocumentMarkCheckResult,
    ForensicCheckResult,
    OcrExtractionResult,
    QrVerificationResult,
    TemplateMatchResult,
    TierClassification,
    UnifiedInspectionRequest,
    UnifiedInspectionResponse,
    WebVerificationResult,
)
from .web_search_verifier import WebSearchVerifierService


class UnifiedPipelineOrchestrator:
    MAX_FILE_BYTES = 8 * 1024 * 1024

    @classmethod
    async def process(cls, req: UnifiedInspectionRequest) -> UnifiedInspectionResponse:
        file_bytes_list = await cls._collect_files(req)
        activity_name = (req.activityName or "").strip()
        files_processed = len(file_bytes_list)
        file_bytes = file_bytes_list[0]
        image_bytes = cls._image_for_inspection(file_bytes)
        quality = QualityAndForensicsService.inspect_quality(image_bytes)
        if not quality.passed:
            document_checks = cls._document_checks(req, quality)
            return UnifiedInspectionResponse(
                success=True,
                evidenceId=req.evidenceId,
                evidenceType=req.evidenceType,
                pipelineMode="DOCUMENT_PIPELINE",
                qualityCheck=quality,
                forensicCheck=None,
                ocrExtraction=OcrExtractionResult(
                    rawText="",
                    available=False,
                    errorDetails="Đã dừng pipeline vì chất lượng tệp không đạt; vui lòng chụp lại rõ hơn.",
                ),
                webVerification=WebVerificationResult(searched=False),
                documentChecks=document_checks,
                aiConfidenceScore=0.0,
                tier=TierClassification.RED,
                classification=cls._classification(TierClassification.RED),
                recommendation=(
                    "Tệp chưa đạt yêu cầu chất lượng. Hãy tải ảnh rõ nét, đủ sáng và không bị nghiêng; "
                    "OCR, đối chiếu và chấm tiêu chí chưa được thực hiện."
                ),
                breakdown={
                    "qualityPassed": False,
                    "qualityScore": quality.qualityScore,
                    "ocrAvailable": False,
                    "stoppedAt": "QUALITY_GATE",
                    "webSearchSkipped": True,
                },
                scoreBreakdown=cls._score_breakdown(
                    0.0, document_checks, quality=quality,
                    ocr=OcrExtractionResult(rawText="", available=False),
                    web=WebVerificationResult(searched=False), qr=None,
                    forensics=None, unresolved=True,
                ),
                filesProcessed=files_processed,
            )
        forensics = QualityAndForensicsService.inspect_forensics(image_bytes)
        is_duplicate, duplicate_match_type, duplicate_matched_hash = cls._check_duplicate(
            forensics, req.previousHashes
        )
        is_event_photo = req.evidenceType == EvidenceType.ANH_SU_KIEN.value
        if len(file_bytes_list) == 1:
            ocr = OcrExtractorService.extract_and_parse(
                file_bytes,
                req.evidenceType,
                req.declaredStudent.fullName,
                req.declaredStudent.studentCode,
                activity_name,
                req.declaredStudent.citizenId,
                ocr_engine=req.ocrEngine,
            )
        else:
            ocr = OcrExtractorService.extract_and_parse_many(
                file_bytes_list,
                req.evidenceType,
                req.declaredStudent.fullName,
                req.declaredStudent.studentCode,
                activity_name,
                req.declaredStudent.citizenId,
                ocr_engine=req.ocrEngine,
            )
        # Bước chuẩn hóa tên hoạt động / sự kiện & kiểm tra lại phân loại Rubric bằng AI API (0% PII qua tường lửa PII 3 lớp)
        refined_label: dict | None = None
        if not is_event_photo and ocr and ocr.available and len((ocr.rawText or "").strip()) >= 15:
            sanitized_for_label = sanitize_event_text_for_llm(
                ocr.rawText,
                "",
                declared_student_name=req.declaredStudent.fullName or "",
                declared_student_code=req.declaredStudent.studentCode or "",
                declared_citizen_id=req.declaredStudent.citizenId or "",
                ocr_extracted_name=ocr.studentNameExtracted or "",
                ocr_extracted_code=ocr.studentCodeExtracted or "",
            )
            refined_label = await UnoRouterClient.refine_activity_label(
                sanitized_ocr_text=sanitized_for_label,
                evidence_type=req.evidenceType,
                local_candidate=ocr.activityNameExtracted,
            )
            if refined_label and refined_label.get("activityName"):
                ocr.activityNameExtracted = str(refined_label["activityName"])
                if activity_name:
                    from difflib import SequenceMatcher as _SeqMatcher
                    ratio = round(
                        _SeqMatcher(
                            None,
                            OcrExtractorService._normalize(activity_name),
                            OcrExtractorService._normalize(ocr.activityNameExtracted),
                        ).ratio()
                        * 100,
                        1,
                    )
                    ocr.activityNameMatchRatio = ratio
                    ocr.activityNameMismatch = ratio < 50
        recognition_ambiguous = not is_event_photo and ocr.recognitionAmbiguous
        code_mismatch = not is_event_photo and not recognition_ambiguous and ocr.codeMismatch
        name_mismatch = (
            not is_event_photo
            and not recognition_ambiguous
            and ocr.studentNameExtracted is not None
            and ocr.nameMatchRatio < 70
        )
        activity_name_mismatch = (
            not is_event_photo
            and ocr.activityNameExtracted is not None
            and ocr.activityNameMismatch
        )
        citizen_id_mismatch = (
            not is_event_photo
            and req.evidenceType == EvidenceType.GIAY_HIEN_MAU.value
            and ocr.citizenIdMatched is False
        )
        term_match = cls._issued_date_matches_term(ocr.issuedDateExtracted, req)
        term_mismatch = term_match is False
        synthetic_graphic, synthetic_reason = (False, None)
        if not is_event_photo and ocr and ocr.available and len((ocr.rawText or "").strip()) >= 120:
            synthetic_graphic, synthetic_reason = QualityAndForensicsService.detect_synthetic_graphic(image_bytes)
            if synthetic_graphic and synthetic_reason:
                forensics.isTampered = True
                if synthetic_reason not in forensics.warnings:
                    forensics.warnings.append(synthetic_reason)
        identity_mismatch = code_mismatch or name_mismatch or citizen_id_mismatch
        skip_public_search = identity_mismatch or term_mismatch or is_duplicate or synthetic_graphic

        # Bước 1: Quét mã QR trên chứng nhận (nếu có) để mở đường dẫn xác minh công khai.
        qr = None
        if not is_event_photo:
            qr = await QrVerifierService.verify(
                QrVerifierService.decode(image_bytes),
                activity_name or None,
                req.declaredStudent.fullName,
                ocr.organizerExtracted,
            )

        # Bước 2: Tra cứu nguồn hoạt động công khai (cổng tin DUT / bài báo).
        if req.enableWebSearch and not skip_public_search:
            ocr_act = (ocr.activityNameExtracted or "").strip() if ocr else ""
            decl_act = (activity_name or "").strip()
            filename_noise_re = re.compile(
                r"^(?:gemini[\s_]*generated|img[\s_\-\d]|dsc[\s_\-\d]|screenshot|ảnh chụp|z\d{10,}|"
                r"photo|image|download|tải xuống|att\.|locket[\s_]|[0-9a-f]{12,})",
                re.IGNORECASE,
            )
            if len(ocr_act) >= 5:
                search_activity = ocr_act
            elif decl_act and not filename_noise_re.search(decl_act):
                search_activity = decl_act
            else:
                search_activity = ""

            year = str(req.participationDate.year) if req.participationDate else None
            if not year and ocr and ocr.issuedDateExtracted and len(ocr.issuedDateExtracted) >= 4:
                if ocr.issuedDateExtracted[:4].isdigit():
                    year = ocr.issuedDateExtracted[:4]
            if year and year in search_activity:
                year = None

            raw_org = (ocr.organizerExtracted or "").strip() if ocr else ""
            raw_org = re.sub(r"^(?:đơn\s*vị\s*tổ\s*chức|ban\s*tổ\s*chức)\s*[:\-]?\s*", "", raw_org, flags=re.IGNORECASE).strip()
            has_valid_org_kw = bool(re.search(r"trường|đại\s*học|đoàn|hội|khoa|clb|câu\s*lạc\s*bộ|bệnh\s*viện|dut|due|ued|vku|đhđn", raw_org, re.IGNORECASE))
            clean_org = (
                raw_org
                if (has_valid_org_kw and 4 <= len(raw_org) <= 45 and "cộng hòa" not in raw_org.lower() and "cong hoa" not in raw_org.lower())
                else None
            )

            web = await WebSearchVerifierService.verify_event(
                search_activity,
                year,
                clean_org,
                certificate_number=ocr.certificateNumber if ocr else None,
            )
        elif skip_public_search:
            web = WebVerificationResult(
                searched=False,
                errorDetails="Đã bỏ qua tra cứu công khai do thông tin định danh hoặc ngày cấp không khớp.",
            )
        else:
            web = WebVerificationResult(searched=False)

        scene_vision = FaceAndVisionService.analyze_scene_vision(
            ocr.rawText if ocr else "",
            activity_name,
            bool(ocr and ocr.available),
            image_bytes=image_bytes,
        )

        rubric_pred = predict_rubric_criterion(
            ocr.rawText if ocr and ocr.available else "",
            (ocr.activityNameExtracted if ocr else "") or activity_name or "",
        )
        # Nếu AI API (0% PII) đã thẩm định nhãn tiêu chí Rubric (và không bị local guard chặn học vụ tự động), áp dụng kết quả API
        if (
            refined_label
            and refined_label.get("rubricLabel")
            and (rubric_pred is None or rubric_pred.get("predictedLabel") != "HOC_VU_TU_DONG")
        ):
            api_lbl = str(refined_label["rubricLabel"])
            api_conf = float(refined_label.get("confidence") or 0.9)
            api_code = CRITERION_LABEL_TO_CODE.get(api_lbl)
            api_name = CRITERION_HUMAN_NAMES.get(api_lbl, api_lbl)
            rubric_pred = {
                **(rubric_pred or {}),
                "predictedLabel": api_lbl,
                "predictedCriterionCode": api_code,
                "predictedLabelName": api_name,
                "isAutoAcademic": api_lbl == "HOC_VU_TU_DONG",
                "confidence": round(api_conf, 4),
                "topCandidates": [
                    {
                        "label": api_lbl,
                        "criterionCode": api_code,
                        "labelName": api_name,
                        "probability": round(api_conf, 4),
                    },
                    *[
                        c
                        for c in ((rubric_pred or {}).get("topCandidates") or [])
                        if c.get("label") != api_lbl
                    ][:2],
                ],
                "modelName": f"api_verified:{refined_label.get('modelUsed', 'llm')}",
                "inferenceBackend": "llm_api_verified",
            }
        # Khi ảnh chụp sự kiện ít/không có chữ OCR, dùng Model 2 (7 lớp) gợi ý tiêu chí Rubric dự phòng
        _scene_to_rubric = {
            "SU_KIEN_TINH_NGUYEN": ("MUC_12", "12", "Mục 12 (Phục vụ cộng đồng / Tình nguyện / Hiến máu)"),
            "SU_KIEN_VAN_NGHE_THE_THAO": ("MUC_9", "9", "Mục 9 (Văn hóa / Văn nghệ / Thể thao)"),
            "SU_KIEN_HOI_TRUONG": ("MUC_8", "8", "Mục 8 (Giáo dục chính trị / Kỹ năng mềm / Nội quy)"),
            "SU_KIEN_CLB_NGAY_HOI": ("MUC_4", "4", "Mục 4 (CLB học thuật / NCKH / Khởi nghiệp)"),
            "GIAY_HIEN_MAU": ("MUC_12", "12", "Mục 12 (Phục vụ cộng đồng / Tình nguyện / Hiến máu)"),
        }
        ocr_text_len = len((ocr.rawText or "").strip()) if ocr else 0
        if (
            scene_vision.sceneClass in _scene_to_rubric
            and (scene_vision.sceneConfidence or 0.0) >= 0.55
            and (rubric_pred is None or (ocr_text_len < 30 and float(rubric_pred.get("confidence") or 0.0) < 0.50))
        ):
            lbl, code, lname = _scene_to_rubric[scene_vision.sceneClass]
            s_conf = round(float(scene_vision.sceneConfidence or 0.65), 4)
            rubric_pred = {
                "predictedLabel": lbl,
                "predictedCriterionCode": code,
                "predictedLabelName": lname,
                "confidence": s_conf,
                "topCandidates": [
                    {
                        "label": lbl,
                        "criterionCode": code,
                        "labelName": lname,
                        "probability": s_conf,
                    }
                ],
                "modelName": "efficientnet_b0_multimodal_scene",
                "modelVersion": "2.0.0",
                "inferenceBackend": "torchscript",
                "lowDiacriticOcr": False,
            }

        common = {
            "success": True,
            "evidenceId": req.evidenceId,
            "evidenceType": req.evidenceType,
            "qualityCheck": quality,
            "forensicCheck": forensics,
            "webVerification": web,
            "sceneVision": scene_vision,
            "filesProcessed": files_processed,
            "isDuplicate": is_duplicate,
            "duplicateMatchType": duplicate_match_type,
            "matchedHash": duplicate_matched_hash,
            "rubricPrediction": rubric_pred,
        }

        if is_event_photo:
            face = (
                FaceAndVisionService.verify_face_in_event(image_bytes)
                if settings.FACE_MATCHING_ENABLED
                else FaceVerificationResult(
                    status="NOT_CHECKED",
                    statusMessage="Đã tắt xử lý khuôn mặt theo cấu hình; không thực hiện phát hiện hoặc đối chiếu.",
                )
            )
            exif = FaceAndVisionService.extract_exif(image_bytes, req.participationDate)
            scene = scene_vision
            is_event_junk = (
                scene.sceneClass == "KHONG_PHAI_MINH_CHUNG"
                and (scene.sceneConfidence or 0.0) >= 0.72
            )
            event_scene_ok = bool(scene.sceneClass and scene.sceneClass.startswith("SU_KIEN_"))
            event_rows: list[dict] = [
                {
                    "component": "base",
                    "label": "Điểm nền tiếp nhận ảnh sự kiện",
                    "weight": 20.0,
                    "score": 0.0 if (is_duplicate or is_event_junk) else 20.0,
                    "detail": "Tệp ảnh sự kiện hợp lệ",
                    "source": "pipeline policy",
                    "status": "FAIL" if (is_duplicate or is_event_junk) else "PASS",
                },
                {
                    "component": "quality",
                    "label": "Chất lượng ảnh (độ nét / ánh sáng)",
                    "weight": 15.0,
                    "score": 15.0 if quality.passed and not (is_duplicate or is_event_junk) else 0.0,
                    "detail": f"Đạt ({quality.qualityScore}/100 · nét {round(quality.blurScore)})" if quality.passed else "Chưa đạt chuẩn chất lượng",
                    "source": "qualityCheck",
                    "status": "PASS" if quality.passed else "FAIL",
                },
                {
                    "component": "scene_model2",
                    "label": "Bối cảnh ảnh sự kiện (Model 2)",
                    "weight": 20.0,
                    "score": 20.0 if event_scene_ok and not (is_duplicate or is_event_junk) else 0.0,
                    "detail": (
                        f"Nhận diện {scene.sceneClass} ({round((scene.sceneConfidence or 0) * 100)}%)"
                        if event_scene_ok
                        else ("Ảnh không thuộc bối cảnh sự kiện (ảnh rác)" if is_event_junk else "Chưa rõ bối cảnh sự kiện")
                    ),
                    "source": "sceneVision",
                    "status": "PASS" if event_scene_ok else ("FAIL" if is_event_junk else "REVIEW"),
                },
                {
                    "component": "banner_ocr",
                    "label": "Chữ băng rôn / màn chiếu khớp hoạt động",
                    "weight": 15.0,
                    "score": 15.0 if scene.matchesActivity and not (is_duplicate or is_event_junk) else 0.0,
                    "detail": "OCR đọc được tên hoạt động trên phông nền" if scene.matchesActivity else "Chưa đọc khớp chữ trên băng rôn/màn chiếu",
                    "source": "ocrExtraction",
                    "status": "PASS" if scene.matchesActivity else "REVIEW",
                },
                {
                    "component": "exif_date",
                    "label": "Thời gian chụp EXIF khớp ngày tham gia (±2 ngày)",
                    "weight": 15.0,
                    "score": 15.0 if exif.matchesDeclaredDate and not (is_duplicate or is_event_junk) else 0.0,
                    "detail": f"EXIF: {exif.captureDate}" if exif.matchesDeclaredDate else "Thiếu EXIF hoặc không khớp ngày tham gia",
                    "source": "exifData",
                    "status": "PASS" if exif.matchesDeclaredDate else "REVIEW",
                },
                {
                    "component": "public_source",
                    "label": "Đối chiếu nguồn sự kiện công khai",
                    "weight": 15.0,
                    "score": min(15.0, float(web.confidenceBoost or 0.0)) if not (is_duplicate or is_event_junk) else 0.0,
                    "detail": web.articleTitle or "Chưa tìm thấy bài viết công khai khớp sự kiện",
                    "source": "webVerification",
                    "status": "PASS" if (web.confidenceBoost or 0) >= 10 else "REVIEW",
                },
                {
                    "component": "tamper_penalty",
                    "label": "Phân tích chỉnh sửa ảnh (Forensics)",
                    "weight": 25.0,
                    "score": -25.0 if forensics.isTampered else 0.0,
                    "detail": "Phát hiện dấu hiệu chỉnh sửa (-25đ)" if forensics.isTampered else "Chưa phát hiện chỉnh sửa",
                    "source": "forensicCheck",
                    "status": "FAIL" if forensics.isTampered else "PASS",
                },
            ]
            raw_event_score = sum(r["score"] for r in event_rows)
            # D2/D3/D7 (P1-M5-03): Ảnh sự kiện luôn HITL (trần 85, không bao giờ GREEN).
            score = 0.0 if (is_duplicate or is_event_junk) else max(0.0, min(85.0, raw_event_score))
            if raw_event_score > 85.0 and not (is_duplicate or is_event_junk):
                event_rows.append({
                    "component": "hitl_cap",
                    "label": "Khóa trần HITL ảnh sự kiện (tối đa 85đ)",
                    "weight": 0.0,
                    "score": round(85.0 - raw_event_score, 1),
                    "detail": "Ảnh chụp sự kiện không nhận diện khuôn mặt nên luôn chuyển Cán bộ Khoa xác nhận",
                    "source": "pipeline policy",
                    "status": "REVIEW",
                })
            has_all_event_signals = bool(
                (scene.matchesActivity or event_scene_ok)
                and exif.matchesDeclaredDate
                and (web.articleUrl or web.confidenceBoost)
                and not forensics.isTampered
                and not is_event_junk
            )
            if is_duplicate or is_event_junk or score < 60:
                tier = TierClassification.RED
            elif has_all_event_signals and score >= 75:
                tier = TierClassification.YELLOW_STRONG
            else:
                tier = TierClassification.YELLOW_WEAK if score >= 60 else TierClassification.RED
            return UnifiedInspectionResponse(
                **common,
                pipelineMode="EVENT_PHOTO_PIPELINE",
                ocrExtraction=ocr,
                faceVerification=face,
                exifData=exif,
                aiConfidenceScore=round(score, 1),
                tier=tier,
                classification=cls._classification(tier),
                recommendation=(
                    f"Model 2 phát hiện ảnh không thuộc bối cảnh sự kiện ({scene.sceneClass} · {round((scene.sceneConfidence or 0) * 100)}%). Vui lòng tải lại ảnh minh chứng hợp lệ."
                    if is_event_junk
                    else "Ảnh đã qua phân tích chất lượng, Model 2 bối cảnh sự kiện, OCR băng rôn, EXIF và tra cứu nguồn công khai. "
                    "AI không xử lý khuôn mặt theo cấu hình (D3); mọi ảnh sự kiện luôn chuyển cán bộ xác minh (HITL, trần 85đ)."
                ),
                breakdown={
                    "scoringProfile": "EVENT_PHOTO",
                    "scoringProfileLabel": "Ảnh chụp tại sự kiện (Trần HITL 85đ)",
                    "qualityPassed": quality.passed,
                    "facesDetected": face.facesDetected,
                    "sceneMatched": scene.matchesActivity,
                    "dateMatched": exif.matchesDeclaredDate,
                    "webBoost": web.confidenceBoost,
                    "tampered": forensics.isTampered,
                    "eventRankRule": "HANG_B_ALL_SIGNALS" if has_all_event_signals else "HANG_C_PARTIAL_SIGNALS",
                },
                scoreBreakdown=event_rows,
            )

        document_marks = QualityAndForensicsService.inspect_document_marks(image_bytes)
        template_match = TemplateMatcher.match(image_bytes, req.evidenceType)
        document_checks = cls._document_checks(
            req,
            quality,
            forensics=forensics,
            ocr=ocr,
            web=web,
            qr=qr,
            document_marks=document_marks,
            template_match=template_match,
            code_mismatch=code_mismatch,
            name_mismatch=name_mismatch,
            term_match=term_match,
            activity_name_mismatch=activity_name_mismatch,
            citizen_id_mismatch=citizen_id_mismatch,
            duplicate_checked=req.previousHashes is not None,
            duplicate_match_type=duplicate_match_type,
        )
        authenticity_check_keys = {check.key for check in document_checks}
        unresolved_authenticity_checks = [
            check.key
            for check in document_checks
            if check.key in authenticity_check_keys and check.status != "PASS"
        ]
        is_non_evidence_junk = (
            scene_vision.sceneClass == "KHONG_PHAI_MINH_CHUNG"
            and (scene_vision.sceneConfidence or 0.0) >= 0.72
            and ocr_text_len < 40
        )
        fatal_red = identity_mismatch or term_mismatch or is_duplicate or synthetic_graphic or is_non_evidence_junk

        scoring_profile, profile_label, score, profile_breakdown, profile_tier, authenticity_review_required = (
            cls._compute_document_profile_score(
                req=req,
                quality=quality,
                ocr=ocr,
                web=web,
                qr=qr,
                forensics=forensics,
                document_marks=document_marks,
                scene_vision=scene_vision,
                recognition_ambiguous=recognition_ambiguous,
                fatal_red=fatal_red,
                is_non_evidence_junk=is_non_evidence_junk,
            )
        )
        tier = TierClassification.RED if fatal_red else profile_tier
        if is_non_evidence_junk:
            recommendation = (
                f"Model 2 (EfficientNet-B0) phát hiện ảnh không thuộc minh chứng hoặc sự kiện "
                f"(KHONG_PHAI_MINH_CHUNG · {round((scene_vision.sceneConfidence or 0) * 100)}%). "
                "Vui lòng kiểm tra và tải lại ảnh minh chứng hợp lệ."
            )
        elif synthetic_graphic:
            recommendation = (
                f"{synthetic_reason} Hệ thống phân loại ĐỎ (0 điểm) do tài liệu là ảnh đồ họa tự dựng, "
                "cần cán bộ kiểm tra bản gốc."
            )
        elif is_duplicate:
            recommendation = (
                f"Tệp trùng với minh chứng đã lưu trong cùng học kỳ (dạng {duplicate_match_type}); "
                "phân loại ĐỎ và chuyển cán bộ kiểm tra để loại trừ gian lận nộp lại."
            )
        elif citizen_id_mismatch:
            recommendation = (
                "Số CCCD đọc được trên giấy hiến máu không khớp hồ sơ sinh viên; phân loại ĐỎ "
                "và cần cán bộ đối chiếu ảnh gốc để loại trừ lỗi OCR."
            )
        elif code_mismatch:
            recommendation = (
                "MSSV đọc được trên giấy không khớp hồ sơ sinh viên; phân loại ĐỎ và bỏ qua tra cứu công khai. "
                "Cần đối chiếu ảnh gốc để loại trừ lỗi OCR trước khi chốt kết quả."
            )
        elif name_mismatch:
            recommendation = (
                "Tên đọc được trên giấy khác đáng kể với hồ sơ; phân loại ĐỎ và cần cán bộ đối chiếu ảnh gốc "
                "để loại trừ lỗi OCR."
            )
        elif term_mismatch:
            recommendation = (
                "Ngày cấp trên giấy nằm ngoài khoảng ngày của học kỳ đang xét; phân loại ĐỎ, cần cán bộ xác minh."
            )
        elif not ocr.available:
            recommendation = (
                "Chưa chạy được OCR trên máy chủ. Cần cài Tesseract OCR với gói ngôn ngữ vie+eng; "
                "kết quả hiện chỉ gồm kiểm tra chất lượng và dấu hiệu kỹ thuật."
            )
        elif not ocr.rawText:
            recommendation = "OCR không đọc được nội dung; cán bộ cần kiểm tra trực tiếp tệp gốc."
        elif forensics.isTampered:
            recommendation = "Có dấu hiệu ảnh bất thường theo ELA; không tự động kết luận giả mạo, cần cán bộ kiểm tra."
        elif authenticity_review_required:
            recommendation = (
                "Các bước OCR/danh tính, trùng lặp, dấu hiệu chỉnh sửa, chữ ký/con dấu, nguồn công khai hoặc phôi "
                "còn cần xem xét; không xếp XANH và cần cán bộ xác minh trước khi chốt."
            )
        else:
            recommendation = "Đã phân tích chất lượng, OCR, dấu hiệu kỹ thuật và nguồn công khai; cán bộ quyết định kết quả cuối."
        return UnifiedInspectionResponse(
            **common,
            pipelineMode="DOCUMENT_PIPELINE",
            ocrExtraction=ocr,
            documentMarks=document_marks,
            templateMatch=template_match,
            documentChecks=document_checks,
            qrVerification=qr,
            aiConfidenceScore=round(score, 1),
            tier=tier,
            classification=cls._classification(tier),
            recommendation=recommendation,
            breakdown={
                "scoringProfile": scoring_profile,
                "scoringProfileLabel": profile_label,
                "qualityPassed": quality.passed,
                "qualityScore": quality.qualityScore,
                "ocrAvailable": ocr.available,
                "ocrRecognitionConfidence": ocr.recognitionConfidence,
                "ocrRecognitionMethod": ocr.recognitionMethod,
                "ocrRecognitionAmbiguous": ocr.recognitionAmbiguous,
                "nameMatchRatio": ocr.nameMatchRatio,
                "studentNameMismatch": name_mismatch,
                "studentCodeMatched": ocr.codeMatched,
                "studentCodeMismatch": code_mismatch,
                "termDateMatched": term_match,
                "termDateMismatch": term_mismatch,
                "activityNameExtracted": ocr.activityNameExtracted,
                "activityNameMatchRatio": ocr.activityNameMatchRatio,
                "activityNameMismatch": activity_name_mismatch,
                "citizenIdExtracted": ocr.citizenIdExtracted,
                "citizenIdMatched": ocr.citizenIdMatched,
                "citizenIdMismatch": citizen_id_mismatch,
                "filesProcessed": files_processed,
                "webBoost": web.confidenceBoost,
                "qrDetected": bool(qr and qr.detected),
                "qrUrl": qr.verificationUrl if qr else None,
                "qrMatchScore": qr.matchScore if qr else None,
                "qrMatched": qr.matchesDeclared if qr else None,
                "qrBoost": qr.confidenceBoost if qr else 0,
                "tampered": forensics.isTampered,
                "syntheticGraphicMismatch": synthetic_graphic,
                "syntheticGraphicReason": synthetic_reason,
                "templateMatchStatus": template_match.status,
                "templateMatchId": template_match.matchedTemplateId,
                "authenticityReviewRequired": authenticity_review_required,
                "unresolvedAuthenticityChecks": unresolved_authenticity_checks,
                **(
                    {"stoppedAt": "IDENTITY_CHECK", "webSearchSkipped": True}
                    if skip_public_search
                    else {}
                ),
            },
            scoreBreakdown=profile_breakdown,
        )

    @staticmethod
    def _issued_date_matches_term(
        issued_date: str | None,
        request: UnifiedInspectionRequest,
    ) -> bool | None:
        if not issued_date or not request.termStartDate or not request.termEndDate:
            return None
        try:
            issued = date.fromisoformat(issued_date)
        except ValueError:
            return None
        return request.termStartDate.date() <= issued <= request.termEndDate.date()

    @staticmethod
    def _document_checks(
        request: UnifiedInspectionRequest,
        quality,
        *,
        forensics=None,
        ocr: OcrExtractionResult | None = None,
        web: WebVerificationResult | None = None,
        qr: QrVerificationResult | None = None,
        document_marks: DocumentMarkCheckResult | None = None,
        template_match: TemplateMatchResult | None = None,
        code_mismatch: bool = False,
        name_mismatch: bool = False,
        term_match: bool | None = None,
        activity_name_mismatch: bool = False,
        citizen_id_mismatch: bool = False,
        duplicate_checked: bool = False,
        duplicate_match_type: str | None = None,
    ) -> list[DocumentCheckItem]:
        if not quality.passed:
            quality_status = "FAIL"
        else:
            quality_status = "PASS"
        quality_check = DocumentCheckItem(
            key="quality",
            label="Chất lượng ảnh",
            status=quality_status,
            details=(
                f"{quality.qualityScore}/100 (ngưỡng 70), độ nét Laplacian "
                f"{quality.blurScore}, độ sáng {quality.brightness}, góc nghiêng {quality.skewAngle}°."
            ),
        )
        missing_identity_fields = []
        if ocr:
            if not (ocr.studentNameExtracted or "").strip():
                missing_identity_fields.append("tên sinh viên")
            if (
                request.declaredStudent.studentCode
                and not (ocr.studentCodeExtracted or "").strip()
            ):
                missing_identity_fields.append("MSSV")
        ocr_has_text = bool(ocr and ocr.available and ocr.rawText)
        ocr_needs_review = bool(
            ocr
            and (
                not ocr_has_text
                or ocr.recognitionAmbiguous
                or missing_identity_fields
            )
        )
        if ocr and ocr.rawText:
            if ocr.recognitionAmbiguous:
                ocr_details = (
                    f"Đã nhận dạng {len(ocr.rawText)} ký tự nhưng các candidate bất đồng "
                    "ở trường định danh; cần đối chiếu ảnh gốc."
                )
            elif missing_identity_fields:
                ocr_details = (
                    f"Đã nhận dạng {len(ocr.rawText)} ký tự nhưng chưa trích xuất được "
                    f"{', '.join(missing_identity_fields)}; cần đối chiếu ảnh gốc."
                )
            else:
                ocr_details = (
                    f"Đã nhận dạng {len(ocr.rawText)} ký tự và trích xuất được "
                    "các trường định danh yêu cầu."
                )
        else:
            ocr_details = (
                (ocr.errorDetails or "OCR không đọc được nội dung.")
                if ocr
                else "Pipeline dừng trước OCR do chất lượng ảnh."
            )
        checks = [
            quality_check,
            DocumentCheckItem(
                key="duplicate",
                label="Trùng lặp",
                status=(
                    "FAIL" if duplicate_match_type
                    else "PASS" if duplicate_checked
                    else "NOT_CHECKED"
                ),
                details=(
                    f"Tệp trùng với minh chứng đã lưu trong cùng học kỳ (dạng {duplicate_match_type})."
                    if duplicate_match_type
                    else "Đã đối chiếu SHA-256/pHash với kho hồ sơ cùng học kỳ; không phát hiện trùng."
                    if duplicate_checked
                    else "Đã tính SHA-256/pHash nhưng chưa có dữ liệu kho để đối chiếu."
                ),
            ),
            DocumentCheckItem(
                key="ocr",
                label="OCR và trích xuất",
                status=(
                    "REVIEW" if ocr_needs_review
                    else "PASS" if ocr_has_text
                    else "REVIEW" if ocr
                    else "NOT_CHECKED"
                ),
                details=ocr_details,
            ),
            DocumentCheckItem(
                key="identity",
                label="Đối chiếu danh tính",
                status=(
                    "REVIEW" if ocr and ocr.recognitionAmbiguous
                    else "FAIL" if code_mismatch or name_mismatch
                    else "PASS" if ocr and ocr.nameMatchRatio >= 85
                    and (not request.declaredStudent.studentCode or ocr.codeMatched)
                    else "REVIEW"
                ),
                details=(
                    "Các candidate OCR đọc tên hoặc MSSV không nhất quán; cần đối chiếu trực tiếp ảnh gốc."
                    if ocr and ocr.recognitionAmbiguous
                    else "MSSV trên giấy không khớp hồ sơ."
                    if code_mismatch
                    else "Tên trên giấy khác đáng kể so với hồ sơ (khớp dưới 70%)."
                    if name_mismatch
                    else (
                        f"Tỷ lệ khớp tên {ocr.nameMatchRatio}%; MSSV "
                        f"{'khớp' if ocr.codeMatched else 'chưa đối chiếu được'}."
                        if ocr
                        else "Chưa đủ dữ liệu OCR để đối chiếu tên/MSSV."
                    )
                ),
            ),
            DocumentCheckItem(
                key="term",
                label="Ngày cấp và học kỳ",
                status="PASS" if term_match is True else "FAIL" if term_match is False else "REVIEW",
                details=(
                    "Ngày cấp nằm trong khoảng ngày học kỳ."
                    if term_match is True
                    else "Ngày cấp nằm ngoài khoảng ngày học kỳ."
                    if term_match is False
                    else "Chưa đủ ngày cấp hoặc khoảng ngày học kỳ để đối chiếu."
                ),
            ),
            DocumentCheckItem(
                key="activity",
                label="Tên hoạt động trên form ↔ OCR",
                status=(
                    "REVIEW" if activity_name_mismatch
                    else "PASS" if ocr and ocr.activityNameExtracted
                    and ocr.activityNameMatchRatio >= 50
                    else "NOT_CHECKED"
                ),
                details=(
                    f"Tên hoạt động đọc được khác đáng kể so với form (khớp {ocr.activityNameMatchRatio}%)."
                    if activity_name_mismatch
                    else (
                        f"Tên hoạt động đọc được khớp form ({ocr.activityNameMatchRatio}%): "
                        f"\"{ocr.activityNameExtracted}\"."
                        if ocr and ocr.activityNameExtracted and request.activityName
                        else (
                            f"OCR đọc được tên hoạt động \"{ocr.activityNameExtracted}\" "
                            "(form không khai báo nên không đối chiếu)."
                            if ocr and ocr.activityNameExtracted
                            else "OCR không trích được tên hoạt động trên giấy để đối chiếu với form."
                        )
                    )
                ),
            ),
            DocumentCheckItem(
                key="citizen_id",
                label="Đối chiếu CCCD (giấy hiến máu)",
                status=(
                    "FAIL" if citizen_id_mismatch
                    else "PASS" if ocr and ocr.citizenIdMatched is True
                    else "REVIEW" if request.evidenceType == EvidenceType.GIAY_HIEN_MAU.value
                    and ocr and ocr.citizenIdExtracted
                    else "NOT_CHECKED"
                ),
                details=(
                    "Số CCCD trên giấy không khớp hồ sơ sinh viên."
                    if citizen_id_mismatch
                    else "Số CCCD trên giấy khớp hồ sơ; giá trị đã được ẩn."
                    if ocr and ocr.citizenIdMatched is True
                    else "Đọc được CCCD trên giấy nhưng hồ sơ chưa có CCCD để đối chiếu."
                    if request.evidenceType == EvidenceType.GIAY_HIEN_MAU.value
                    and ocr and ocr.citizenIdExtracted
                    else "Chỉ áp dụng đối chiếu CCCD cho giấy hiến máu."
                ),
            ),
            DocumentCheckItem(
                key="alteration",
                label="Dấu hiệu chỉnh sửa",
                status="REVIEW" if forensics else "NOT_CHECKED",
                details=(
                    "Chưa chạy ELA."
                    if forensics is None
                    else "ELA có tín hiệu bất thường; cần người kiểm tra, không thể tự kết luận giả mạo."
                    if forensics.isTampered
                    else "Không thấy tín hiệu ELA vượt ngưỡng; điều này không chứng minh giấy là thật."
                ),
            ),
            DocumentCheckItem(
                key="signature_seal",
                label="Chữ ký và dấu",
                status="REVIEW" if document_marks else "NOT_CHECKED",
                details=(
                    f"Chữ ký: {document_marks.signatureStatus} — {document_marks.signatureEvidence} "
                    f"Dấu: {document_marks.sealStatus} — {document_marks.sealEvidence}"
                    if document_marks
                    else "Chưa phân tích do ảnh không đạt cổng chất lượng."
                ),
            ),
            DocumentCheckItem(
                key="source",
                label="Nguồn hoạt động công khai",
                status=(
                    "PASS" if web and web.articleUrl
                    else "REVIEW" if web and web.searched
                    else "NOT_CHECKED"
                ),
                details=(
                    f"Tìm thấy nguồn trên tên miền DUT: {web.articleTitle} — {web.articleUrl}."
                    if web and web.articleUrl
                    else "Đã tra cứu nhưng không tìm thấy nguồn phù hợp; điều này không chứng minh hoạt động không tồn tại."
                    if web and web.searched
                    else (web.errorDetails or "Không thực hiện tra cứu nguồn công khai.")
                    if web
                    else "Chưa chạy tra cứu do chất lượng ảnh không đạt."
                ),
            ),
            DocumentCheckItem(
                key="qr",
                label="Mã QR & tra cứu website",
                status=(
                    "PASS" if qr and qr.fetched and qr.matchesDeclared
                    else "REVIEW" if qr and qr.fetched and qr.matchesDeclared is False
                    else "NOT_CHECKED"
                ),
                details=(
                    f"QR mở trang {qr.verificationUrl} khớp thông tin khai báo (cộng {qr.confidenceBoost} điểm)."
                    if qr and qr.fetched and qr.matchesDeclared
                    else f"Trang trong QR không khớp thông tin khai báo: {qr.verificationUrl}."
                    if qr and qr.fetched
                    else (qr.errorDetails or "Không tìm thấy mã QR trên tệp.")
                    if qr
                    else "Chưa quét mã QR do ảnh không đạt cổng chất lượng."
                ),
            ),
            DocumentCheckItem(
                key="template",
                label="Phôi/chủ thể cấp",
                status=(
                    "PASS" if template_match and template_match.status == "MATCH"
                    else "REVIEW" if template_match and template_match.status in {"MISMATCH", "UNKNOWN"}
                    else "NOT_CHECKED"
                ),
                details=(
                    template_match.evidence
                    if template_match
                    else "Chưa đối chiếu phôi do ảnh không đạt cổng chất lượng."
                ),
            ),
        ]
        point_by_key = {
            "quality": settings.SCORE_WEIGHT_QUALITY if quality.passed else 0.0,
            "ocr": settings.SCORE_WEIGHT_OCR if ocr_has_text else 0.0,
            "identity": (settings.SCORE_WEIGHT_NAME if ocr and ocr.nameMatchRatio >= 85 else 0.0)
            + (settings.SCORE_WEIGHT_STUDENT_CODE if ocr and ocr.codeMatched else 0.0),
            "source": min(web.confidenceBoost, settings.SCORE_WEIGHT_WEB) if web else 0.0,
            "qr": min(qr.confidenceBoost, settings.SCORE_WEIGHT_QR) if qr and qr.matchesDeclared else 0.0,
            "alteration": -settings.SCORE_PENALTY_TAMPER if forensics and forensics.isTampered else 0.0,
        }
        for check in checks:
            check.score_delta = point_by_key.get(check.key, 0.0)
            if check.key == "identity" and check.status != "PASS":
                check.score_delta = 0.0
        return checks

    @classmethod
    async def _collect_files(cls, req: UnifiedInspectionRequest) -> list[bytes]:
        """Gom byte của tất cả tệp đính kèm để OCR không bỏ sót tệp nào (P0-B)."""
        collected: list[bytes] = []
        if req.fileBytesBase64:
            collected.append(await cls._extract_bytes(req.fileBytesBase64, None))
        if req.fileUrl:
            collected.append(await cls._extract_bytes(None, req.fileUrl))
        for url in req.fileUrls or []:
            if url and url != req.fileUrl:
                collected.append(await cls._extract_bytes(None, url))
        if not collected:
            raise ValueError("Yêu cầu phải có fileBytesBase64 hoặc fileUrl.")
        return collected

    PHASH_UNAVAILABLE = "0" * 16

    @staticmethod
    def _phash_distance(left: str, right: str) -> int:
        try:
            return bin(int(left, 16) ^ int(right, 16)).count("1")
        except (ValueError, TypeError):
            return 999

    @classmethod
    def _usable_phash(cls, value: str | None) -> str | None:
        """pHash toàn số 0 là sentinel 'không tính được'; không dùng để so trùng (tránh trùng giả)."""
        text = str(value or "")
        if not text or text == cls.PHASH_UNAVAILABLE:
            return None
        return text

    @classmethod
    def _check_duplicate(
        cls,
        forensics: ForensicCheckResult,
        previous_hashes: list[dict[str, str]] | None,
    ) -> tuple[bool, str | None, str | None]:
        """So SHA-256 (trùng tuyệt đối) và pHash (trùng gần đúng) với kho đã lưu (P0-C)."""
        if not forensics or not previous_hashes:
            return False, None, None
        current_sha = (forensics.sha256 or "").lower()
        current_phash = cls._usable_phash(forensics.pHash)
        for item in previous_hashes:
            if not isinstance(item, dict):
                continue
            previous_sha = str(item.get("sha256") or "").lower()
            if current_sha and previous_sha and previous_sha == current_sha:
                return True, "EXACT", previous_sha
        if not current_phash:
            return False, None, None
        for item in previous_hashes:
            if not isinstance(item, dict):
                continue
            previous_phash = cls._usable_phash(item.get("pHash"))
            if previous_phash and cls._phash_distance(current_phash, previous_phash) <= 10:
                return True, "SIMILAR", str(item.get("sha256") or previous_phash)
        return False, None, None

    @classmethod
    async def _extract_bytes(cls, b64_string: str | None, url: str | None) -> bytes:
        if b64_string:
            encoded = b64_string.split(",", 1)[-1] if b64_string.startswith("data:") else b64_string
            try:
                content = base64.b64decode(encoded, validate=True)
            except (ValueError, binascii.Error) as error:
                raise ValueError("Tệp minh chứng không phải Base64 hợp lệ.") from error
        elif url:
            if url.startswith("data:"):
                encoded = url.split(",", 1)[-1]
                try:
                    content = base64.b64decode(encoded, validate=True)
                except (ValueError, binascii.Error) as error:
                    raise ValueError("Tệp minh chứng không phải Base64 hợp lệ.") from error
            else:
                parsed = urlparse(url)
                allowed_hosts = {
                    host.strip().lower()
                    for host in os.getenv("AI_ALLOWED_FILE_HOSTS", "").split(",")
                    if host.strip()
                }
                host = (parsed.hostname or "").lower()
                is_local = host in {"localhost", "127.0.0.1"} or host.endswith(".test")
                if (parsed.scheme != "https" and not (is_local and parsed.scheme in {"http", "https"})) or not (
                    host.endswith(".supabase.co") or host in allowed_hosts or is_local
                ):
                    raise ValueError("URL tệp phải là HTTPS từ Supabase hoặc AI_ALLOWED_FILE_HOSTS.")
                try:
                    async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
                        async with client.stream("GET", url) as response:
                            response.raise_for_status()
                            length = int(response.headers.get("content-length", "0") or "0")
                            if length > cls.MAX_FILE_BYTES:
                                raise ValueError("Tệp minh chứng vượt giới hạn 8 MB.")
                            chunks = []
                            size = 0
                            async for chunk in response.aiter_bytes():
                                size += len(chunk)
                                if size > cls.MAX_FILE_BYTES:
                                    raise ValueError("Tệp minh chứng vượt giới hạn 8 MB.")
                                chunks.append(chunk)
                            content = b"".join(chunks)
                except httpx.HTTPError as error:
                    raise ValueError(f"Không tải được tệp minh chứng: {error}") from error
        else:
            raise ValueError("Yêu cầu phải có fileBytesBase64 hoặc fileUrl.")

        if not content:
            raise ValueError("Tệp minh chứng rỗng.")
        if len(content) > cls.MAX_FILE_BYTES:
            raise ValueError("Tệp minh chứng vượt giới hạn 8 MB.")
        return content

    @staticmethod
    def _image_for_inspection(file_bytes: bytes) -> bytes:
        if file_bytes.startswith(b"%PDF"):
            try:
                import fitz
            except ImportError as error:
                raise ValueError("Chưa cài PyMuPDF để đọc tệp PDF.") from error
            try:
                document = fitz.open(stream=file_bytes, filetype="pdf")
                if not document.page_count:
                    raise ValueError("PDF không có trang.")
                page = document.load_page(0)
                return page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False).tobytes("png")
            except (RuntimeError, ValueError) as error:
                raise ValueError(f"Không thể đọc trang đầu của PDF: {error}") from error
        try:
            with Image.open(io.BytesIO(file_bytes)) as image:
                image.verify()
        except Exception as error:
            raise ValueError(f"Định dạng minh chứng không phải ảnh/PDF hợp lệ: {error}") from error
        return file_bytes

    @staticmethod
    def _resolve_document_profile(
        evidence_type: str,
        ocr: OcrExtractionResult,
        scene_vision,
    ) -> tuple[str, str]:
        et = str(evidence_type or "").upper()
        norm_text = FaceAndVisionService._normalize_vi_text(ocr.rawText if ocr else "")
        if et == EvidenceType.GIAY_HIEN_MAU.value or (scene_vision and scene_vision.sceneClass == "GIAY_HIEN_MAU"):
            return "BLOOD_DONATION", "Giấy chứng nhận hiến máu (XANH ≥ 85đ)"
        if et == EvidenceType.DANH_SACH_THAM_GIA.value or (
            re.search(r"\b(danh\s+sach\s+(sinh\s+vien|tham\s+gia|co\s+vu)|kem\s+theo\s+danh\s+sach)\b", norm_text)
            and re.search(r"\b(stt|mssv|ma\s+sv|lop)\b", norm_text)
        ):
            return "PARTICIPATION_LIST", "Ảnh chụp danh sách tham gia (Bắt buộc MSSV · XANH ≥ 85đ)"
        if et == EvidenceType.VE_CHECKIN.value:
            return "EVENT_TICKET", "Vé điện tử / Check-in (XANH ≥ 85đ)"
        return "CERTIFICATE", "Giấy chứng nhận / Giấy khen (XANH ≥ 80đ khi có nguồn)"

    @classmethod
    def _compute_document_profile_score(
        cls,
        *,
        req: UnifiedInspectionRequest,
        quality,
        ocr: OcrExtractionResult,
        web: WebVerificationResult,
        qr: QrVerificationResult | None,
        forensics: ForensicCheckResult,
        document_marks: DocumentMarkCheckResult,
        scene_vision,
        recognition_ambiguous: bool,
        fatal_red: bool,
        is_non_evidence_junk: bool,
    ) -> tuple[str, str, float, list[dict], TierClassification, bool]:
        profile, label = cls._resolve_document_profile(req.evidenceType, ocr, scene_vision)
        name_ok = bool(ocr.nameMatchRatio >= 85 and not recognition_ambiguous)
        code_ok = bool(ocr.codeMatched and not recognition_ambiguous)
        ocr_ok = bool(ocr.available and (ocr.rawText or "").strip())
        has_seal = document_marks.sealStatus == "PRESENT"
        has_sig = document_marks.signatureStatus == "PRESENT"
        has_mark = has_seal or has_sig
        qr_ok = bool(qr and qr.matchesDeclared)
        web_boost = float(web.confidenceBoost or 0.0)
        tamper_penalty = -settings.SCORE_PENALTY_TAMPER if forensics.isTampered else 0.0

        rows: list[dict] = []
        cap_score: float | None = None
        cap_reason: str | None = None
        green_threshold = 80.0

        if profile == "BLOOD_DONATION":
            green_threshold = 85.0
            blood_vol = ocr.bloodDonation.bloodVolumeMl if ocr.bloodDonation else None
            blood_signal_ok = bool(blood_vol or (scene_vision and scene_vision.sceneClass == "GIAY_HIEN_MAU") or "hien mau" in FaceAndVisionService._normalize_vi_text(ocr.rawText))
            cccd_or_web = 10.0 if (ocr.citizenIdMatched is True or web_boost >= 10) else 0.0
            rows = [
                {"component": "base", "label": "Điểm nền tiếp nhận hồ sơ", "weight": 25.0, "score": 25.0, "detail": "Tệp giấy hiến máu hợp lệ", "source": "pipeline policy", "status": "PASS"},
                {"component": "quality", "label": "Chất lượng ảnh (độ nét / phân giải)", "weight": 15.0, "score": 15.0 if quality.passed else 0.0, "detail": f"Ảnh rõ nét ({quality.qualityScore}/100 · nét {round(quality.blurScore)})" if quality.passed else "Chưa đạt chất lượng", "source": "qualityCheck", "status": "PASS" if quality.passed else "FAIL"},
                {"component": "blood_ocr", "label": "Nhận diện Giấy hiến máu & thể tích máu", "weight": 15.0, "score": 15.0 if (ocr_ok and blood_signal_ok) else 0.0, "detail": f"Đọc được thông tin hiến máu{f' ({blood_vol} ml)' if blood_vol else ''}" if (ocr_ok and blood_signal_ok) else "Chưa đọc rõ nội dung hiến máu", "source": "ocrExtraction", "status": "PASS" if (ocr_ok and blood_signal_ok) else "REVIEW"},
                {"component": "name_match", "label": "Khớp họ tên sinh viên (≥ 85%)", "weight": 20.0, "score": 20.0 if name_ok else 0.0, "detail": f"Tỷ lệ khớp {round(ocr.nameMatchRatio)}%", "source": "OCR + hồ sơ sinh viên", "status": "PASS" if name_ok else "REVIEW"},
                {"component": "document_marks", "label": "Con dấu đỏ Bệnh viện / Hội Chữ thập đỏ", "weight": 15.0, "score": 15.0 if has_seal else (8.0 if has_sig else 0.0), "detail": "Có dấu đỏ xác nhận" if has_seal else ("Có chữ ký, chưa rõ dấu đỏ" if has_sig else "Chưa phát hiện dấu đỏ/chữ ký"), "source": "documentMarks", "status": "PASS" if has_seal else "REVIEW"},
                {"component": "cccd_or_source", "label": "Khớp CCCD / Nguồn đợt hiến máu", "weight": 10.0, "score": cccd_or_web, "detail": "Khớp CCCD hoặc có nguồn đợt hiến máu" if cccd_or_web > 0 else "Chưa có CCCD đối chiếu (tùy chọn)", "source": "webVerification", "status": "PASS" if cccd_or_web > 0 else "NOT_CHECKED"},
                {"component": "tamper_penalty", "label": "Phân tích chỉnh sửa ảnh (Forensics)", "weight": 25.0, "score": tamper_penalty, "detail": "Phát hiện dấu hiệu chỉnh sửa (-25đ)" if forensics.isTampered else "Chưa phát hiện chỉnh sửa", "source": "forensicCheck", "status": "FAIL" if forensics.isTampered else "PASS"},
            ]
            if not (name_ok and has_seal):
                cap_score = 84.0
                cap_reason = "Thiếu dấu đỏ rõ hoặc chưa khớp tên ≥ 85% -> khóa trần 84đ (VÀNG MẠNH)"

        elif profile == "PARTICIPATION_LIST":
            green_threshold = 85.0
            src_or_seal = min(15.0, max(web_boost, 15.0 if has_seal else 0.0))
            rows = [
                {"component": "base", "label": "Điểm nền tiếp nhận danh sách", "weight": 20.0, "score": 20.0, "detail": "Tệp danh sách tham gia hợp lệ", "source": "pipeline policy", "status": "PASS"},
                {"component": "quality", "label": "Chất lượng ảnh (độ nét / phân giải)", "weight": 15.0, "score": 15.0 if quality.passed else 0.0, "detail": f"Ảnh rõ nét ({quality.qualityScore}/100 · nét {round(quality.blurScore)})" if quality.passed else "Chưa đạt chất lượng", "source": "qualityCheck", "status": "PASS" if quality.passed else "FAIL"},
                {"component": "ocr", "label": "OCR tiêu đề hoạt động / quyết định", "weight": 10.0, "score": 10.0 if ocr_ok else 0.0, "detail": "Đọc được tiêu đề danh sách từ ảnh" if ocr_ok else "Chưa đọc được nội dung", "source": "ocrExtraction", "status": "PASS" if ocr_ok else "FAIL"},
                {"component": "name_match", "label": "Khớp họ tên sinh viên (≥ 85%)", "weight": 20.0, "score": 20.0 if name_ok else 0.0, "detail": f"Tỷ lệ khớp {round(ocr.nameMatchRatio)}%", "source": "OCR + hồ sơ sinh viên", "status": "PASS" if name_ok else "REVIEW"},
                {"component": "student_code", "label": "Khớp MSSV trên danh sách (bắt buộc)", "weight": 20.0, "score": 20.0 if code_ok else 0.0, "detail": f"Khớp MSSV {ocr.studentCodeExtracted}" if code_ok else "Chưa đọc khớp MSSV trên danh sách", "source": "OCR + hồ sơ sinh viên", "status": "PASS" if code_ok else "REVIEW"},
                {"component": "public_source", "label": "Đối chiếu nguồn web / Dấu đỏ quyết định", "weight": 15.0, "score": src_or_seal, "detail": web.articleTitle or ("Có dấu đỏ xác nhận" if has_seal else "Chưa có nguồn web/dấu đỏ"), "source": "webVerification", "status": "PASS" if src_or_seal >= 10 else "REVIEW"},
                {"component": "tamper_penalty", "label": "Phân tích chỉnh sửa ảnh (Forensics)", "weight": 25.0, "score": tamper_penalty, "detail": "Phát hiện dấu hiệu chỉnh sửa (-25đ)" if forensics.isTampered else "Chưa phát hiện chỉnh sửa", "source": "forensicCheck", "status": "FAIL" if forensics.isTampered else "PASS"},
            ]
            if not code_ok:
                cap_score = 74.0
                cap_reason = "Ảnh danh sách thiếu MSSV khớp hồ sơ -> khóa trần 74đ (VÀNG YẾU, chờ cán bộ)"

        elif profile == "EVENT_TICKET":
            green_threshold = 85.0
            id_ok = name_ok or code_ok
            rows = [
                {"component": "base", "label": "Điểm nền tiếp nhận vé điện tử", "weight": 20.0, "score": 20.0, "detail": "Tệp vé / check-in hợp lệ", "source": "pipeline policy", "status": "PASS"},
                {"component": "quality", "label": "Chất lượng ảnh rõ nét", "weight": 15.0, "score": 15.0 if quality.passed else 0.0, "detail": f"Ảnh rõ nét ({quality.qualityScore}/100)" if quality.passed else "Chưa đạt chất lượng", "source": "qualityCheck", "status": "PASS" if quality.passed else "FAIL"},
                {"component": "ocr", "label": "OCR tên sự kiện & thời gian", "weight": 15.0, "score": 15.0 if ocr_ok else 0.0, "detail": "Đọc được thông tin sự kiện trên vé" if ocr_ok else "Chưa đọc được chữ", "source": "ocrExtraction", "status": "PASS" if ocr_ok else "FAIL"},
                {"component": "identity", "label": "Khớp tên / MSSV trên vé", "weight": 20.0, "score": 20.0 if id_ok else 0.0, "detail": f"Khớp tên {round(ocr.nameMatchRatio)}%" + (f" · MSSV {ocr.studentCodeExtracted}" if code_ok else ""), "source": "OCR + hồ sơ sinh viên", "status": "PASS" if id_ok else "REVIEW"},
                {"component": "qr", "label": "Mã QR / Mã vé xác minh", "weight": 15.0, "score": 15.0 if qr_ok else 0.0, "detail": "QR hợp lệ & khớp hoạt động" if qr_ok else "Không có hoặc chưa xác minh được mã QR", "source": "qrVerification", "status": "PASS" if qr_ok else "REVIEW"},
                {"component": "public_source", "label": "Đối chiếu nguồn sự kiện công khai", "weight": 15.0, "score": min(15.0, web_boost), "detail": web.articleTitle or "Chưa tìm thấy bài viết sự kiện", "source": "webVerification", "status": "PASS" if web_boost >= 10 else "REVIEW"},
                {"component": "tamper_penalty", "label": "Phân tích chỉnh sửa ảnh (Forensics)", "weight": 25.0, "score": tamper_penalty, "detail": "Phát hiện dấu hiệu chỉnh sửa (-25đ)" if forensics.isTampered else "Chưa phát hiện chỉnh sửa", "source": "forensicCheck", "status": "FAIL" if forensics.isTampered else "PASS"},
            ]
            if not (id_ok and (qr_ok or web_boost >= 10)):
                cap_score = 79.0
                cap_reason = "Thiếu mã QR hoặc nguồn web đối chứng -> khóa trần 79đ (VÀNG MẠNH)"

        else:
            # CERTIFICATE (Giấy chứng nhận / Giấy khen / Giấy xác nhận): MSSV & QR là thưởng tùy chọn (+10/+10), XANH >= 80 khi nguồn OK
            green_threshold = 80.0
            web_pts = min(20.0, web_boost)
            rows = [
                {"component": "base", "label": "Điểm nền tiếp nhận hồ sơ", "weight": 25.0, "score": 25.0, "detail": "Mặc định khi tệp hợp lệ", "source": "pipeline policy", "status": "PASS"},
                {"component": "quality", "label": "Chất lượng ảnh (độ nét / phân giải)", "weight": 15.0, "score": 15.0 if quality.passed else 0.0, "detail": f"Ảnh rõ nét ({quality.qualityScore}/100 · nét {round(quality.blurScore)})" if quality.passed else "Chưa đạt chất lượng", "source": "qualityCheck", "status": "PASS" if quality.passed else "FAIL"},
                {"component": "ocr", "label": "Trích xuất văn bản OCR tiếng Việt", "weight": 10.0, "score": 10.0 if ocr_ok else 0.0, "detail": "Đọc được nội dung chữ từ giấy" if ocr_ok else "Chưa đọc được chữ", "source": "ocrExtraction", "status": "PASS" if ocr_ok else "FAIL"},
                {"component": "name_match", "label": "Khớp họ tên sinh viên (≥ 85%)", "weight": 20.0, "score": 20.0 if name_ok else 0.0, "detail": f"Tỷ lệ khớp {round(ocr.nameMatchRatio)}%", "source": "OCR + hồ sơ sinh viên", "status": "PASS" if name_ok else "REVIEW"},
                {"component": "document_marks", "label": "Con dấu đỏ / Chữ ký xác nhận", "weight": 10.0, "score": 10.0 if has_mark else 0.0, "detail": ("Có dấu đỏ & chữ ký" if (has_seal and has_sig) else ("Có dấu đỏ" if has_seal else ("Có chữ ký" if has_sig else "Chưa thấy rõ dấu đỏ/chữ ký"))), "source": "documentMarks", "status": "PASS" if has_mark else "REVIEW"},
                {"component": "public_source", "label": "Đối chiếu nguồn web công khai", "weight": 20.0, "score": web_pts, "detail": (f"{web.articleTitle} (+{int(web_pts)}đ)" if web_pts > 0 and web.articleTitle else (f"Khớp nguồn công khai (+{int(web_pts)}đ)" if web_pts > 0 else "Chưa tìm thấy nguồn web khớp")), "source": "webVerification", "status": "PASS" if web_pts >= 15 else ("REVIEW" if web_pts > 0 else "NOT_CHECKED")},
                {"component": "student_code_bonus", "label": "Khớp MSSV (cộng thêm nếu có)", "weight": 10.0, "score": 10.0 if code_ok else 0.0, "detail": f"Khớp MSSV {ocr.studentCodeExtracted}" if code_ok else "Không có MSSV trên giấy (không bị trừ điểm)", "source": "OCR + hồ sơ sinh viên", "status": "PASS" if code_ok else "NOT_CHECKED"},
                {"component": "qr_bonus", "label": "Mã QR xác minh (cộng thêm nếu có)", "weight": 10.0, "score": 10.0 if qr_ok else 0.0, "detail": "QR hợp lệ & khớp hoạt động" if qr_ok else "Không có mã QR trên giấy (không bị trừ điểm)", "source": "qrVerification", "status": "PASS" if qr_ok else "NOT_CHECKED"},
                {"component": "tamper_penalty", "label": "Phân tích chỉnh sửa ảnh (Forensics)", "weight": 25.0, "score": tamper_penalty, "detail": "Phát hiện dấu hiệu chỉnh sửa (-25đ)" if forensics.isTampered else "Chưa phát hiện chỉnh sửa", "source": "forensicCheck", "status": "FAIL" if forensics.isTampered else "PASS"},
            ]
            has_source_ok = bool(web_pts >= 15.0 or qr_ok)
            if not (name_ok and has_source_ok):
                cap_score = 79.0
                cap_reason = (
                    "Chưa có nguồn web chính thống/báo chí hoặc QR xác minh -> khóa trần 79đ (VÀNG MẠNH, chờ cán bộ)"
                    if name_ok
                    else "Chưa khớp tên sinh viên ≥ 85% -> khóa trần 79đ (chờ cán bộ)"
                )

        if fatal_red:
            for r in rows:
                r["score"] = 0.0
            final_score = 20.0 if is_non_evidence_junk else 0.0
            return profile, label, final_score, rows, TierClassification.RED, True

        raw_total = sum(r["score"] for r in rows)
        final_score = max(0.0, min(100.0, raw_total))
        review_required = False
        # Nếu chưa có QR xác thực trực tiếp trên cổng trường (Câu hỏi 2: "Sinh viên có tham gia" vẫn chờ danh sách/cán bộ),
        # không bao giờ hiển thị 100/100 tuyệt đối -> khóa trần 92đ (vẫn XANH hợp lệ, chừa 8đ cho bước xác nhận tham gia thực tế)
        if cap_score is None and not qr_ok and final_score > 92.0:
            rows.append({
                "component": "participation_cap",
                "label": "Chờ xác nhận danh sách tham gia (trần 92đ)",
                "weight": 0.0,
                "score": round(92.0 - final_score, 1),
                "detail": "Chưa có mã QR xác thực gốc / danh sách điểm danh từ Trường — không cấp 100/100 tuyệt đối",
                "source": "pipeline policy",
                "status": "REVIEW",
            })
            final_score = 92.0
        elif cap_score is not None and final_score > cap_score:
            rows.append({
                "component": "policy_cap",
                "label": f"Giới hạn trần theo quy tắc ({int(cap_score)}đ)",
                "weight": 0.0,
                "score": round(cap_score - final_score, 1),
                "detail": cap_reason or "Cần cán bộ xác minh trước khi xếp XANH",
                "source": "pipeline policy",
                "status": "REVIEW",
            })
            final_score = cap_score
            review_required = True

        # Mức ĐỎ luôn < 60 theo yêu cầu nghiệp vụ!
        if final_score < 60.0:
            tier = TierClassification.RED
            review_required = True
        elif final_score >= green_threshold and not review_required:
            tier = TierClassification.GREEN
        elif final_score >= (70.0 if profile == "CERTIFICATE" else 75.0):
            tier = TierClassification.YELLOW_STRONG
            review_required = True
        else:
            tier = TierClassification.YELLOW_WEAK
            review_required = True

        return profile, label, round(final_score, 1), rows, tier, review_required

    @staticmethod
    def _score_breakdown(score: float, checks: list[DocumentCheckItem], *, quality, ocr, web, qr, forensics, unresolved: bool) -> list[dict]:
        status_by_key = {check.key: check.status for check in checks}
        status_by_component = {"quality": "quality", "ocr": "ocr", "identity": "identity", "public_source": "source", "qr": "qr", "tamper_penalty": "alteration"}
        components = [
            ("quality", settings.SCORE_WEIGHT_QUALITY, settings.SCORE_WEIGHT_QUALITY if quality.passed else 0.0, "qualityCheck"),
            ("ocr", settings.SCORE_WEIGHT_OCR, settings.SCORE_WEIGHT_OCR if ocr.available and ocr.rawText else 0.0, "ocrExtraction"),
            ("identity", settings.SCORE_WEIGHT_NAME + settings.SCORE_WEIGHT_STUDENT_CODE, (settings.SCORE_WEIGHT_NAME if ocr.nameMatchRatio >= 85 else 0.0) + (settings.SCORE_WEIGHT_STUDENT_CODE if ocr.codeMatched else 0.0), "OCR + hồ sơ sinh viên"),
            ("public_source", settings.SCORE_WEIGHT_WEB, min(web.confidenceBoost, settings.SCORE_WEIGHT_WEB), "webVerification"),
            ("qr", settings.SCORE_WEIGHT_QR, min(qr.confidenceBoost, settings.SCORE_WEIGHT_QR) if qr and qr.matchesDeclared else 0.0, "qrVerification"),
            ("tamper_penalty", settings.SCORE_PENALTY_TAMPER, -settings.SCORE_PENALTY_TAMPER if forensics and forensics.isTampered else 0.0, "forensicCheck"),
        ]
        rows = [{"component": key, "weight": weight, "score": round(points, 1), "source": source, "status": status_by_key.get(status_by_component[key], "NOT_CHECKED")} for key, weight, points, source in components]
        residual = round(score - sum(row["score"] for row in rows), 1)
        rows.insert(0, {"component": "base_and_routing", "weight": settings.SCORE_WEIGHT_BASE, "score": residual, "source": "pipeline policy", "status": "REVIEW" if unresolved else "PASS"})
        return rows

    @staticmethod
    def _cap_unresolved_score(score: float, checks: list[DocumentCheckItem]) -> tuple[float, bool]:
        unresolved = any(check.status != "PASS" for check in checks)
        if unresolved and score >= 90:
            return 89.0, True
        return score, unresolved

    @staticmethod
    def _tier(score: float) -> TierClassification:
        if score >= 90:
            return TierClassification.GREEN
        if score >= 75:
            return TierClassification.YELLOW_STRONG
        if score >= 60:
            return TierClassification.YELLOW_WEAK
        return TierClassification.RED

    @staticmethod
    def _classification(tier: TierClassification) -> str:
        if tier == TierClassification.GREEN:
            return "HANG_A"
        if tier == TierClassification.YELLOW_STRONG:
            return "HANG_B"
        return "HANG_C"
