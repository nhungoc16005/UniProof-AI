"""
UnoRouter OpenAI-compatible Gateway Client (:free models) cho EduPoint AI Service.

Hai chức năng được kiểm soát chặt theo nguyên tắc an toàn & dự phòng (graceful fallback):
1. `judge_web_candidates(...)` (0% PII):
   - Chỉ gửi tên sự kiện công khai + đơn vị tổ chức + năm + top 5-6 ứng viên Google/Serper.
   - LLM đọc hiểu & thẩm định xem bài nào THẬT SỰ khớp đúng sự kiện, đúng trường, đúng năm
     (loại bỏ triệt để ghép nhầm trường khác hoặc bài tuyên dương cá nhân khác).
2. `vision_ocr_fallback(...)` (tùy chọn, mặc định chỉ chạy khi `UNOROUTER_VISION_FALLBACK_ENABLED=true`
   VÀ VietOCR đọc yếu < ngưỡng hoặc quá ngắn):
   - Gửi ảnh đã nén gọn (max 1280px JPEG) cho model Vision (:free) đọc lại văn bản tiếng Việt/song ngữ.
   - Nếu gặp 429 / timeout / lỗi mạng -> trả `None` êm ái để giữ nguyên kết quả VietOCR Offline.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import logging
import re
import time
from typing import Any, Optional

import httpx
from PIL import Image, ImageOps

from .config import settings

logger = logging.getLogger(__name__)

# Mạch ngắt nhanh (circuit breaker) ngắn hạn khi kênh :free bị 429 để tránh làm chậm pipeline
_RATE_LIMITED_UNTIL: float = 0.0
_VISION_MODEL_COOLDOWN_UNTIL: dict[str, float] = {}
_ACTIVITY_REFINE_CACHE: dict[str, dict[str, Any]] = {}

_VISION_REFUSAL_RE = re.compile(
    r"(?:chưa\s+thấy\s+(?:hình\s+)?ảnh|không\s+thấy\s+(?:hình\s+)?ảnh|không\s+nhận\s+được\s+(?:hình\s+)?ảnh|"
    r"không\s+có\s+(?:hình\s+)?ảnh|hãy\s+tải\s+lên\s+hoặc\s+dán\s+ảnh|"
    r"cannot\s+see\s+(?:any\s+)?image|no\s+image\s+(?:attached|provided)|please\s+(?:upload|provide)\s+an?\s+image)",
    re.IGNORECASE,
)


def _is_vision_refusal_or_non_ocr(text: str) -> bool:
    if not text or len(text.strip()) < 15:
        return True
    if _VISION_REFUSAL_RE.search(text):
        return True
    # Model lặp lại nguyên câu prompt thay vì đọc ảnh
    if "trích xuất nguyên văn toàn bộ chữ" in text.lower():
        return True
    return False


def _parse_models(csv_value: str) -> list[str]:
    return [m.strip() for m in (csv_value or "").split(",") if m.strip()]


def _extract_json_object(raw_text: str) -> Optional[dict[str, Any]]:
    if not raw_text:
        return None
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_text.strip(), flags=re.IGNORECASE)
    m = re.search(r"\{[\s\S]*\}", cleaned)
    if not m:
        return None
    try:
        parsed = json.loads(m.group(0))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


class UnoRouterClient:
    @staticmethod
    def is_configured() -> bool:
        return bool((settings.UNOROUTER_API_KEY or "").strip())

    @staticmethod
    async def judge_web_candidates(
        *,
        activity_name: str,
        organizer: Optional[str],
        expected_years: set[str],
        candidates: list[dict[str, str]],
    ) -> Optional[dict[str, Any]]:
        """
        Thẩm định ngữ nghĩa danh sách ứng viên từ Google/Serper (0% PII).
        Trả về dict: {matchedIndex: int|None, verified: bool, confidence: float, yearMismatch: bool, reasonVi: str, modelUsed: str}
        hoặc None nếu không khả dụng / timeout / 429 (để fallback sang bộ lọc Rule cục bộ).
        """
        global _RATE_LIMITED_UNTIL
        if not settings.UNOROUTER_WEB_JUDGE_ENABLED or not UnoRouterClient.is_configured():
            return None
        if not candidates or time.time() < _RATE_LIMITED_UNTIL:
            return None

        models = _parse_models(settings.UNOROUTER_TEXT_MODELS)[:2]
        if not models:
            return None

        cand_lines = []
        for idx, c in enumerate(candidates[:6]):
            cand_lines.append(
                f"[{idx}] Tiêu đề: {c.get('title', '')}\n"
                f"    URL: {c.get('url', '')}\n"
                f"    Trích đoạn: {c.get('snippet', '')[:260]}"
            )

        years_str = ", ".join(sorted(expected_years)) if expected_years else "không rõ"
        prompt = (
            "Bạn là bộ thẩm định nguồn sự kiện sinh viên tại Việt Nam. "
            "Hãy đối chiếu thông tin sự kiện với danh sách bài viết Google trả về và chọn bài KHỚP THẬT SỰ (nếu có).\n\n"
            f"- Tên sự kiện/hoạt động: {activity_name}\n"
            f"- Đơn vị tổ chức (nếu có): {organizer or 'không rõ'}\n"
            f"- Năm dự kiến: {years_str}\n\n"
            "DANH SÁCH ỨNG VIÊN:\n" + "\n".join(cand_lines) + "\n\n"
            "QUY TẮC NGHIÊM NGẶT:\n"
            "1. TUYỆT ĐỐI KHÔNG chọn bài của trường khác (ví dụ DUE ĐH Kinh tế ≠ DUT ĐH Bách khoa ≠ UTE ĐH Sư phạm Kỹ thuật ≠ HUST Hà Nội).\n"
            "2. TUYỆT ĐỐI KHÔNG chọn bài tuyên dương 1 cá nhân/giải thưởng khác không liên quan (ví dụ bài về ThS./giảng viên nhận Giải thưởng 26/3 khi hoạt động chỉ là giấy khen sinh viên chung chung).\n"
            "3. Nếu bài viết đúng sự kiện nhưng diễn ra ở năm KHÁC hẳn năm dự kiến -> vẫn chọn chỉ số bài đó, đặt verified=false và yearMismatch=true.\n"
            "4. Nếu KHÔNG có bài nào thật sự khớp -> đặt matchedIndex=null, verified=false.\n"
            'Chỉ trả về 1 JSON thuần (không giải thích ngoài JSON): '
            '{"matchedIndex": 0 hoặc null, "verified": true/false, "confidence": 0.0-1.0, "yearMismatch": true/false, "reasonVi": "lý do ngắn gọn <= 25 từ"}'
        )

        endpoint = f"{settings.UNOROUTER_BASE_URL.rstrip('/')}/chat/completions"
        headers = {
            "Authorization": f"Bearer {settings.UNOROUTER_API_KEY.strip()}",
            "Content-Type": "application/json",
            "User-Agent": "EduPoint-AI/1.0",
        }

        try:
            async with httpx.AsyncClient(timeout=settings.UNOROUTER_TIMEOUT_SECONDS, follow_redirects=True) as client:
                for model in models:
                    try:
                        resp = await client.post(
                            endpoint,
                            headers=headers,
                            json={
                                "model": model,
                                "messages": [{"role": "user", "content": prompt}],
                                "temperature": 0.0,
                                "max_tokens": 220,
                            },
                        )
                    except httpx.HTTPError:
                        continue
                    if resp.status_code == 429:
                        _RATE_LIMITED_UNTIL = time.time() + 18.0
                        logger.info("UnoRouter Web Judge gặp 429 trên %s -> fallback bộ lọc cục bộ.", model)
                        return None
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    msg = (data.get("choices") or [{}])[0].get("message") or {}
                    content = (msg.get("content") or "").strip()
                    parsed = _extract_json_object(content)
                    if not parsed:
                        continue
                    idx_val = parsed.get("matchedIndex")
                    if idx_val is not None:
                        try:
                            idx_val = int(idx_val)
                            if not (0 <= idx_val < len(candidates[:6])):
                                idx_val = None
                        except (TypeError, ValueError):
                            idx_val = None
                    conf = float(parsed.get("confidence") or 0.0)
                    conf = max(0.0, min(1.0, conf))
                    return {
                        "matchedIndex": idx_val,
                        "verified": bool(parsed.get("verified")) and idx_val is not None,
                        "confidence": round(conf, 2),
                        "yearMismatch": bool(parsed.get("yearMismatch")),
                        "reasonVi": str(parsed.get("reasonVi") or "").strip()[:220],
                        "modelUsed": model,
                    }
        except Exception as err:
            logger.debug("UnoRouter Web Judge lỗi, fallback cục bộ: %s", err)
        return None

    @staticmethod
    def _gemini_vision_ocr(b64_jpeg: str, prompt: str) -> Optional[tuple[str, str]]:
        """Tầng Vision OCR trực tiếp qua Gemini API (khi có GEMINI_API_KEY, không bị giới hạn 1 req/phút như kênh :free)."""
        api_key = (settings.GEMINI_API_KEY or "").strip()
        if not api_key:
            return None
        now = time.time()
        gemini_models = [
            m.strip()
            for m in (settings.GEMINI_SEARCH_MODEL, settings.GEMINI_SEARCH_FALLBACK_MODEL)
            if m and m.strip() and now >= _VISION_MODEL_COOLDOWN_UNTIL.get(f"gemini:{m.strip()}", 0.0)
        ]
        if not gemini_models:
            return None
        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": prompt},
                        {"inline_data": {"mime_type": "image/jpeg", "data": b64_jpeg}},
                    ]
                }
            ],
            "generationConfig": {"temperature": 0.0, "maxOutputTokens": 900},
        }
        try:
            with httpx.Client(timeout=max(12.0, settings.UNOROUTER_TIMEOUT_SECONDS + 4.0), follow_redirects=True) as client:
                for model in gemini_models:
                    url = (
                        f"https://generativelanguage.googleapis.com/v1beta/models/"
                        f"{model}:generateContent?key={api_key}"
                    )
                    try:
                        resp = client.post(url, json=payload)
                    except httpx.HTTPError:
                        continue
                    if resp.status_code == 429:
                        _VISION_MODEL_COOLDOWN_UNTIL[f"gemini:{model}"] = time.time() + 55.0
                        logger.info("Gemini Vision OCR gặp 429 trên %s -> thử model dự phòng.", model)
                        continue
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
                    text = "\n".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
                    text = re.sub(r"^```[^\n]*\n|\n```$", "", text).strip()
                    if _is_vision_refusal_or_non_ocr(text):
                        continue
                    return text, f"gemini:{model}"
        except Exception as err:
            logger.debug("Gemini Vision OCR lỗi -> chuyển sang UnoRouter: %s", err)
        return None

    @staticmethod
    def vision_ocr_fallback(pil_image: Image.Image) -> Optional[tuple[str, str]]:
        """
        Đọc chữ dự phòng bằng Vision LLM khi VietOCR offline đọc yếu
        hoặc nghi đọc nhầm font thư pháp / dấu ngoặc / chữ bị con dấu đỏ đè lên.
        Ưu tiên: 1) Gemini Vision (khi có GEMINI_API_KEY) -> 2) UnoRouter Vision (:free) -> 3) Giữ VietOCR Offline.
        """
        if not settings.UNOROUTER_VISION_FALLBACK_ENABLED:
            return None
        has_gemini = bool((settings.GEMINI_API_KEY or "").strip())
        has_unorouter = UnoRouterClient.is_configured()
        if not has_gemini and not has_unorouter:
            return None

        try:
            im = ImageOps.exif_transpose(pil_image).convert("RGB")
            # Tự động xoay thẳng ảnh bị chụp ngang 90/270° trước khi gửi Vision LLM
            try:
                from .vietnamese_ocr_engine import _predict_orientation_360, _rotate_pil_clean

                pred_angle, pred_conf = _predict_orientation_360(im)
                if (pred_angle in (90, 270) and pred_conf >= 0.78) or (pred_angle == 180 and pred_conf >= 0.90):
                    im = _rotate_pil_clean(im, -pred_angle)
            except Exception:
                pass
            if max(im.size) > 1280:
                scale = 1280.0 / max(im.size)
                im = im.resize((int(im.width * scale), int(im.height * scale)), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, format="JPEG", quality=88)
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        except Exception:
            return None

        prompt = (
            "Trích xuất nguyên văn toàn bộ chữ tiếng Việt và tiếng Anh có trên ảnh giấy chứng nhận / "
            "giấy khen / danh sách này, bao gồm cả dòng chữ đen bị con dấu đỏ đè lên, giữ nguyên "
            "dấu tiếng Việt và dấu ngoặc kép/đơn, mỗi dòng một dòng mới. Bỏ qua họa tiết khung viền "
            "và chữ mực đỏ bên trong con dấu tròn. Không thêm lời giải thích, không bịa nội dung."
        )

        # Tầng 1: Direct Gemini Vision (độ chính xác dấu tiếng Việt & chữ dưới dấu đỏ rất cao, ổn định hơn kênh :free 1 req/phút)
        if has_gemini:
            gemini_hit = UnoRouterClient._gemini_vision_ocr(b64, prompt)
            if gemini_hit:
                return gemini_hit

        if not has_unorouter:
            return None

        now = time.time()
        all_models = _parse_models(settings.UNOROUTER_VISION_MODELS)[:4]
        models = [m for m in all_models if now >= _VISION_MODEL_COOLDOWN_UNTIL.get(m, 0.0)]
        if not models:
            return None

        endpoint = f"{settings.UNOROUTER_BASE_URL.rstrip('/')}/chat/completions"
        headers = {
            "Authorization": f"Bearer {settings.UNOROUTER_API_KEY.strip()}",
            "Content-Type": "application/json",
            "User-Agent": "EduPoint-AI/1.0",
        }
        payload_messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                ],
            }
        ]

        try:
            with httpx.Client(timeout=max(10.0, settings.UNOROUTER_TIMEOUT_SECONDS + 4.0), follow_redirects=True) as client:
                for model in models:
                    try:
                        resp = client.post(
                            endpoint,
                            headers=headers,
                            json={
                                "model": model,
                                "messages": payload_messages,
                                "temperature": 0.0,
                                "max_tokens": 900,
                            },
                        )
                    except httpx.HTTPError:
                        continue
                    if resp.status_code == 429:
                        _VISION_MODEL_COOLDOWN_UNTIL[model] = time.time() + 55.0
                        logger.info("UnoRouter Vision OCR gặp 429 trên %s -> thử model dự phòng kế tiếp.", model)
                        continue
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    msg = (data.get("choices") or [{}])[0].get("message") or {}
                    text = (msg.get("content") or "").strip()
                    text = re.sub(r"^```[^\n]*\n|\n```$", "", text).strip()
                    if _is_vision_refusal_or_non_ocr(text):
                        logger.info("UnoRouter Vision OCR %s không đọc được ảnh (refusal/echo) -> bỏ qua.", model)
                        continue
                    return text, model
        except Exception as err:
            logger.debug("UnoRouter Vision OCR lỗi, giữ VietOCR Offline: %s", err)
        return None

    @staticmethod
    async def refine_activity_label(
        *,
        sanitized_ocr_text: str,
        evidence_type: str = "",
        local_candidate: Optional[str] = None,
    ) -> Optional[dict[str, Any]]:
        """
        Dùng LLM API (UnoRouter :free, 0% PII — văn bản đã qua tường lửa PII 3 lớp) để chuẩn hóa
        tên hoạt động / sự kiện chính xác từ nội dung OCR (tránh bám nhầm khẩu hiệu/tiêu ngữ như
        'HIẾN MÁU CỨU NGƯỜI MỘT NGHĨA CỬ CAO ĐẸP').
        Trả về dict: {activityName: str, modelUsed: str} hoặc None nếu lỗi/429/tắt cờ.
        """
        global _RATE_LIMITED_UNTIL
        has_gemini = bool((settings.GEMINI_API_KEY or "").strip())
        has_unorouter = UnoRouterClient.is_configured()
        if not settings.UNOROUTER_ACTIVITY_REFINE_ENABLED or (not has_gemini and not has_unorouter):
            return None
        cleaned_ocr = re.sub(r"\s+", " ", str(sanitized_ocr_text or "")).strip()
        if len(cleaned_ocr) < 15:
            return None

        cache_key = hashlib.sha256(f"{evidence_type}|{cleaned_ocr[:900]}".encode("utf-8")).hexdigest()
        if cache_key in _ACTIVITY_REFINE_CACHE:
            return _ACTIVITY_REFINE_CACHE[cache_key]

        prompt = (
            "Bạn là trợ lý chuẩn hóa tên hoạt động/sự kiện và phân loại tiêu chí Điểm rèn luyện (Rubric) cho sinh viên Việt Nam.\n"
            "Dựa trên văn bản OCR (đã ẩn thông tin cá nhân) dưới đây, hãy trả về:\n"
            "1) `activityName`: Tên hoạt động / sự kiện ngắn gọn, chính xác (<= 110 ký tự).\n"
            "2) `rubricLabel`: ĐÚNG 1 mã nhãn phù hợp nhất trong 12 mã sau:\n"
            "   - MUC_4: Tham gia CLB học thuật, nhóm nghiên cứu, khởi nghiệp đổi mới sáng tạo\n"
            "   - MUC_5: Tham gia / đạt giải nghiên cứu khoa học (NCKH), Olympic môn học, cuộc thi học thuật\n"
            "   - MUC_8: Giáo dục chính trị tư tưởng, kỹ năng mềm, hội thảo, talkshow, sinh hoạt công dân, hướng dẫn nội quy\n"
            "   - MUC_9: Văn hóa, văn nghệ, thể thao, hội thao, giải chạy, marathon\n"
            "   - MUC_10: Tuyên truyền pháp luật, phòng chống tội phạm, tệ nạn xã hội, an toàn giao thông\n"
            "   - MUC_12: Phục vụ cộng đồng, công ích, tình nguyện, hiến máu tình nguyện, Mùa hè xanh, Tiếp sức mùa thi\n"
            "   - MUC_13: Ban tổ chức (BTC), cộng tác viên (CTV), hỗ trợ tổ chức sự kiện của lớp/Khoa/Trường\n"
            "   - MUC_14: Hoàn thành tốt nhiệm vụ cán bộ lớp, Đoàn, Hội, CLB\n"
            "   - MUC_15: Cán bộ lớp/Đoàn/Hội hoàn thành xuất sắc nhiệm vụ và được khen thưởng (cấp Khoa/CLB/Liên chi)\n"
            "   - MUC_16: Cán bộ đoàn thể được khen thưởng cấp Trường / Đại học / Thành phố trở lên\n"
            "   - HOC_VU_TU_DONG: Giấy khen thành tích học tập loại Giỏi/Xuất sắc, học bổng khuyến khích học tập, bảng điểm/GPA, chuyên cần, không vi phạm quy chế\n"
            "   - KHONG_HOP_LE: Không phải minh chứng điểm rèn luyện hợp lệ\n\n"
            f"- Loại minh chứng dự kiến: {evidence_type or 'chưa rõ'}\n"
            f"- Gợi ý tên cục bộ hiện tại (có thể sai): {local_candidate or '(trống)'}\n"
            f"- Nội dung OCR đã ẩn PII:\n{cleaned_ocr[:1200]}\n\n"
            "QUY TẮC BẮT BUỘC:\n"
            "- TUYỆT ĐỐI KHÔNG lấy khẩu hiệu, tiêu ngữ, quốc hiệu làm `activityName` (VD: 'Hiến máu cứu người một nghĩa cử cao đẹp', 'Độc lập - Tự do - Hạnh phúc', 'Cộng hòa XHCN Việt Nam').\n"
            "- Nếu là Giấy chứng nhận hiến máu tình nguyện -> `activityName`: 'Hiến máu tình nguyện' (kèm ngắn gọn cơ sở tiếp nhận nếu rõ), `rubricLabel`: 'MUC_12'.\n"
            "- Tự sửa lỗi dấu gạch nối OCR rõ ràng (VD: '2023?2024' -> '2023-2024'). KHÔNG đưa họ tên sinh viên, MSSV, CCCD vào `activityName`.\n"
            'Chỉ trả về 1 JSON thuần (không giải thích ngoài JSON): '
            '{"activityName": "...", "rubricLabel": "MUC_12", "confidence": 0.95}'
        )

        valid_rubric_labels = {
            "MUC_4", "MUC_5", "MUC_8", "MUC_9", "MUC_10",
            "MUC_12", "MUC_13", "MUC_14", "MUC_15", "MUC_16",
            "HOC_VU_TU_DONG", "KHONG_HOP_LE",
        }

        def _accept_activity_name(raw_content: str, model_tag: str) -> Optional[dict[str, Any]]:
            parsed = _extract_json_object(raw_content)
            if not parsed:
                return None
            act_name = re.sub(r"\s+", " ", str(parsed.get("activityName") or "")).strip(" \"'“”")
            rubric_label = str(parsed.get("rubricLabel") or "").strip().upper()
            if rubric_label not in valid_rubric_labels:
                rubric_label = ""
            try:
                conf_val = float(parsed.get("confidence", 0.9))
                conf_val = max(0.5, min(0.99, conf_val))
            except (TypeError, ValueError):
                conf_val = 0.9
            valid_name = (
                4 <= len(act_name) <= 140
                and not re.search(
                    r"ngh[ĩi]a\s+c[ửu]\s+cao\s+[đd][ẹe]p|c[ộo]ng\s+h[òo]a\s+x[ãa]\s+h[ộo]i",
                    act_name,
                    re.IGNORECASE,
                )
            )
            if valid_name or rubric_label:
                result = {
                    "activityName": act_name if valid_name else None,
                    "rubricLabel": rubric_label or None,
                    "confidence": round(conf_val, 4),
                    "modelUsed": model_tag,
                }
                if len(_ACTIVITY_REFINE_CACHE) > 256:
                    _ACTIVITY_REFINE_CACHE.clear()
                _ACTIVITY_REFINE_CACHE[cache_key] = result
                return result
            return None

        # Ưu tiên 1: Gemini API (nhanh, hạn mức cao hơn UnoRouter :free 1 req/phút)
        if has_gemini:
            gemini_key = settings.GEMINI_API_KEY.strip()
            gemini_models = list(
                dict.fromkeys(
                    [
                        settings.GEMINI_SEARCH_MODEL,
                        "gemini-2.5-flash",
                        "gemini-2.0-flash",
                    ]
                )
            )
            try:
                async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
                    for gm in gemini_models:
                        if not gm:
                            continue
                        g_url = f"https://generativelanguage.googleapis.com/v1beta/models/{gm}:generateContent?key={gemini_key}"
                        try:
                            resp = await client.post(
                                g_url,
                                json={
                                    "contents": [{"parts": [{"text": prompt}]}],
                                    "generationConfig": {"temperature": 0.0, "maxOutputTokens": 140},
                                },
                            )
                        except httpx.HTTPError:
                            continue
                        if resp.status_code != 200:
                            continue
                        gdata = resp.json()
                        parts = (((gdata.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
                        content = "".join(str(p.get("text") or "") for p in parts).strip()
                        accepted = _accept_activity_name(content, f"gemini:{gm}")
                        if accepted:
                            return accepted
            except Exception as exc:
                logger.debug("Gemini Activity Refine lỗi, thử fallback UnoRouter: %s", exc)

        # Ưu tiên 2: UnoRouter OpenAI-compatible (:free models)
        if not has_unorouter or time.time() < _RATE_LIMITED_UNTIL:
            return None

        models = _parse_models(settings.UNOROUTER_TEXT_MODELS)[:3]
        if not models:
            return None

        endpoint = f"{settings.UNOROUTER_BASE_URL.rstrip('/')}/chat/completions"
        headers = {
            "Authorization": f"Bearer {settings.UNOROUTER_API_KEY.strip()}",
            "Content-Type": "application/json",
            "User-Agent": "EduPoint-AI/1.0",
        }

        try:
            async with httpx.AsyncClient(timeout=min(settings.UNOROUTER_TIMEOUT_SECONDS, 7.0), follow_redirects=True) as client:
                for model in models:
                    try:
                        resp = await client.post(
                            endpoint,
                            headers=headers,
                            json={
                                "model": model,
                                "messages": [{"role": "user", "content": prompt}],
                                "temperature": 0.0,
                                "max_tokens": 140,
                            },
                        )
                    except httpx.HTTPError:
                        continue
                    if resp.status_code == 429:
                        _RATE_LIMITED_UNTIL = time.time() + 18.0
                        logger.info("UnoRouter Activity Refine gặp 429 trên %s -> giữ nguyên tên từ NER/Regex.", model)
                        return None
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    msg = (data.get("choices") or [{}])[0].get("message") or {}
                    content = (msg.get("content") or "").strip()
                    accepted = _accept_activity_name(content, model)
                    if accepted:
                        return accepted
        except Exception as exc:
            logger.debug("UnoRouter Activity Refine lỗi: %s", exc)
        return None
