import asyncio
import base64
import json
import re
import sqlite3
import time
import unicodedata
import urllib.parse
from difflib import SequenceMatcher
from pathlib import Path
from typing import Optional
from urllib.parse import parse_qs, urlparse

import httpx
from bs4 import BeautifulSoup

from .config import settings
from .schemas import WebVerificationResult
from .unorouter_client import UnoRouterClient

# Thứ tự ưu tiên khi nhiều kết quả cùng đạt ngưỡng:
# official (trường ĐH, tổ chức uy tín) > news (báo chí) > social (MXH) > public (khác)
_TIER_RANK = {"official": 0, "news": 1, "social": 2, "public": 3}


# Hồ sơ nhận diện trường/địa phương để chặn lấy nhầm bài của trường khác (vd DUE bị nhầm sang HUST Hà Nội hoặc UTE)
_INSTITUTION_PROFILES: dict[str, dict[str, tuple[str, ...]]] = {
    "due": {
        "tokens": ("due", "dai hoc kinh te", "dh kinh te", "kinh te da nang", "kinh te dhdn", "c-res"),
        "domains": ("due.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "dut": {
        "tokens": ("dut", "bkdn", "bach khoa da nang", "dh bach khoa da nang", "dai hoc bach khoa da nang"),
        "domains": ("dut.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "ute": {
        "tokens": ("ute", "su pham ky thuat", "dh su pham ky thuat", "dai hoc su pham ky thuat"),
        "domains": ("ute.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "ued": {
        "tokens": ("ued", "su pham da nang", "dai hoc su pham da nang"),
        "domains": ("ued.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "ufl": {
        "tokens": ("ufl", "ngoai ngu da nang", "dai hoc ngoai ngu da nang"),
        "domains": ("ufl.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "vku": {
        "tokens": ("vku", "viet han", "cntt viet han"),
        "domains": ("vku.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "smp": {
        "tokens": ("smp", "y duoc da nang", "khoa y duoc dhdn"),
        "domains": ("smp.udn.vn",),
        "region": ("da nang", "dhdn", "udn"),
    },
    "hust": {
        "tokens": ("hust", "bach khoa ha noi", "dhbk ha noi", "dai hoc bach khoa ha noi"),
        "domains": ("hust.edu.vn",),
        "region": ("ha noi",),
    },
    "hcmut": {
        "tokens": ("hcmut", "bach khoa tp hcm", "bach khoa tphcm", "dai hoc bach khoa tphcm"),
        "domains": ("hcmut.edu.vn",),
        "region": ("tp hcm", "tphcm", "ho chi minh"),
    },
    "uit": {
        "tokens": ("uit", "cong nghe thong tin tphcm"),
        "domains": ("uit.edu.vn",),
        "region": ("tp hcm", "tphcm", "ho chi minh"),
    },
}

_CONFLICTING_CITIES_FOR_DANANG = (
    "ha noi", "tp hcm", "tphcm", "ho chi minh", "can tho", "hai phong", "thai nguyen",
    "bach khoa ha noi", "cao dang quoc te ha noi", "quoc gia ha noi", "thuong mai ha noi",
)

# Từ đệm & cụm văn mẫu khen thưởng chung chung — KHÔNG đủ đặc thù để coi là tên một sự kiện công khai riêng biệt
_GENERIC_STOPWORDS: frozenset[str] = frozenset({
    "chuong", "trinh", "hoat", "dong", "da", "tham", "gia", "va", "voi", "cua",
    "cho", "tai", "trong", "cac", "nhung", "nam", "hoc", "truong", "dai", "ban",
    "chap", "hanh", "doan", "hoi", "sinh", "vien", "thanh", "tich", "xuat", "sac",
    "tot", "cong", "tac", "can", "bo", "lop", "phong", "trao", "nien", "hoan",
    "nhiem", "vu", "lien", "chi", "chu", "khen", "thuong", "giay", "chung", "nhan",
    "tich", "cuc", "dong", "gop", "duoc", "tang", "cap", "ve", "quyet", "dinh",
    "so", "kinh", "te", "bach", "khoa", "da", "nang", "dhdn", "udn", "due", "dut",
    "ute", "ued", "ufl", "vku", "smp", "hieu", "truong", "khoa", "bo", "giao", "duc",
    "dao", "tao", "tieu", "bieu", "xac", "du", "thi", "vong",
})

# Dấu hiệu bài báo viết riêng về cá nhân/giải thưởng cụ thể khác (tránh ghép nhầm bài tuyên dương giảng viên/cán bộ khác)
_PERSONAL_AWARD_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:ths|ts|pgs|gs)\.?\s+[A-ZÀ-Ỹ][a-zà-ỹ]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]+){1,3}", re.UNICODE),
    re.compile(r"\b(?:giai\s+thuong\s+26/3|nha\s+giao\s+tieu\s+bieu|can\s+bo\s+doan\s+tieu\s+bieu)\b", re.IGNORECASE),
)

_GENERIC_PORTAL_TITLES: tuple[str, ...] = (
    "tin tuc chi tiet", "thong bao chi tiet", "trang chu", "chi tiet tin", "tin tuc su kien",
)

_SKIP_PAGE_FETCH_DOMAINS: tuple[str, ...] = (
    "facebook.com", "fb.com", "instagram.com", "tiktok.com", "youtube.com", "youtu.be", "linkedin.com", "x.com", "twitter.com",
)


class WebSearchVerifierService:
    ACCEPT_THRESHOLD = 0.50      # ngưỡng nhận một kết quả (hạ xuống để bắt tên sự kiện ngắn)
    BOOST_THRESHOLD = 0.65       # ngưỡng được cộng điểm tin cậy
    OFFICIAL_BOOST = 20          # nguồn chính thống (DUT/đại học/đoàn - hội/tổ chức uy tín)
    NEWS_BOOST = 15              # báo chí, trang tin có kiểm duyệt
    OTHER_BOOST = 10             # mạng xã hội, blog, nguồn công khai khác

    @staticmethod
    def _build_queries(
        clean_activity: str,
        year: Optional[str] = None,
        organizer: Optional[str] = None,
    ) -> list[str]:
        """Tạo danh sách từ khóa tiến dần: ưu tiên cổng trường (site:) -> tên đầy đủ -> rút gọn -> không dấu."""
        year_part = f" {year}" if (year and year not in clean_activity) else ""
        org_part = f" {organizer}" if organizer else ""

        # Sửa nhẹ một số lỗi OCR viết tắt tên trường phổ biến tại ĐHĐN
        fixed_ocr = re.sub(r"\bdute\b", "DUE", clean_activity, flags=re.IGNORECASE)
        fixed_ocr = re.sub(r"\bdutn\b", "DUT", fixed_ocr, flags=re.IGNORECASE)

        # Rút gọn từ khóa cốt lõi: bỏ từ dẫn/đệm dài ("chương trình", "hoạt động", "giao lưu", "lần thứ...", "năm học...")
        core = re.sub(
            r"\b(?:đã\s+tham\s+gia|chương\s+trình|hoạt\s+động|chiến\s+dịch|giao\s+lưu|"
            r"lần\s+thứ\s+[ivxlcdm\d]+|năm\s+học\s+\d{4}\s*[-–]\s*\d{4})\b",
            " ",
            fixed_ocr,
            flags=re.IGNORECASE,
        )
        core = re.sub(r"\s+", " ", core).strip()
        if len(core) < 6:
            core = fixed_ocr

        # Phiên bản không dấu (cứu trường hợp OCR đọc sai dấu tiếng Việt như "tinh nguyên", "Đà Nằng")
        ascii_core = WebSearchVerifierService._normalize(core).strip()

        # Nếu nhận diện được trường cụ thể (DUE/DUT/UTE/UED/UFL/VKU), thêm truy vấn site:<domain> ưu tiên nguồn chính thống (+20đ)
        target_insts = WebSearchVerifierService._detect_target_institutions(f"{fixed_ocr} {organizer or ''}")
        site_queries: list[str] = []
        for inst_id in target_insts:
            domains = _INSTITUTION_PROFILES.get(inst_id, {}).get("domains", ())
            if domains:
                site_queries.append(f"site:{domains[0]} {core}{year_part}".strip())
                break

        raw_queries = [
            *site_queries,
            f"{fixed_ocr}{org_part}{year_part}".strip(),
            f"{core}{year_part}".strip(),
            f"{ascii_core}{year_part}".strip() if ascii_core else "",
            f"{core}{year_part} kết quả danh sách".strip(),
        ]
        seen: set[str] = set()
        queries: list[str] = []
        for q in raw_queries:
            key = q.lower()
            if q and key not in seen:
                seen.add(key)
                queries.append(q)
        return queries

    @staticmethod
    def _build_year_agnostic_queries(
        clean_activity: str,
        organizer: Optional[str] = None,
    ) -> list[str]:
        """Tạo từ khóa KHÔNG gắn năm để truy vết sự kiện gốc (phát hiện nghi vấn sửa năm trên minh chứng)."""
        fixed_ocr = re.sub(r"\bdute\b", "DUE", clean_activity, flags=re.IGNORECASE)
        fixed_ocr = re.sub(r"\bdutn\b", "DUT", fixed_ocr, flags=re.IGNORECASE)
        # Bỏ mọi năm 20xx trong tên để tìm bài gốc ở các năm trước
        no_year = re.sub(r"\b20\d{2}\b", " ", fixed_ocr)
        core = re.sub(
            r"\b(?:đã\s+tham\s+gia|chương\s+trình|hoạt\s+động|chiến\s+dịch|giao\s+lưu|"
            r"triển\s+khai\s+mô\s+hình|lần\s+thứ\s+[ivxlcdm\d]+|năm\s+học\s+\d{4}\s*[-–]\s*\d{4})\b",
            " ",
            no_year,
            flags=re.IGNORECASE,
        )
        core = re.sub(r"\s+", " ", core).strip()
        if len(core) < 6:
            core = re.sub(r"\s+", " ", no_year).strip() or fixed_ocr

        target_insts = WebSearchVerifierService._detect_target_institutions(f"{fixed_ocr} {organizer or ''}")
        inst_short = ""
        for inst_id in target_insts:
            inst_short = inst_id.upper()
            break
        short_part = f" {inst_short}" if (inst_short and inst_short.lower() not in core.lower()) else ""
        org_part = f" {organizer}" if organizer else ""

        no_year_clean = re.sub(r"\s+", " ", no_year).strip()
        raw_queries = [
            f"{core}{short_part}".strip(),
            f"{no_year_clean}{short_part}".strip(),
            f"{core}{org_part}".strip(),
            core,
        ]
        seen: set[str] = set()
        queries: list[str] = []
        for q in raw_queries:
            key = q.lower()
            if q and key not in seen:
                seen.add(key)
                queries.append(q)
        return queries

    @staticmethod
    def _extract_expected_years(activity_name: str, year: Optional[str]) -> set[str]:
        years = set(re.findall(r"\b(20\d{2})\b", activity_name or ""))
        if year and re.fullmatch(r"20\d{2}", str(year).strip()):
            years.add(str(year).strip())
        return years

    @staticmethod
    def _extract_candidate_years(text: str) -> set[str]:
        """Rút trích năm từ văn bản (gồm cả chuỗi tương đối của Google như '2 năm trước' / '2 years ago')."""
        years = set(re.findall(r"\b(20\d{2})\b", text or ""))
        rel = re.search(r"\b(\d{1,2})\s+(?:năm\s+trước|years?\s+ago)\b", text or "", flags=re.IGNORECASE)
        if rel:
            from datetime import datetime
            delta = int(rel.group(1))
            if 1 <= delta <= 15:
                years.add(str(datetime.now().year - delta))
        return years

    @staticmethod
    def _distinctive_tokens(text: str) -> list[str]:
        """Lọc các từ đặc thù thật sự định danh sự kiện (loại bỏ từ đệm hành chính & văn mẫu khen thưởng)."""
        norm = WebSearchVerifierService._normalize(text)
        tokens: list[str] = []
        for w in norm.split():
            if len(w) <= 1 or w.isdigit():
                continue
            if w in _GENERIC_STOPWORDS:
                continue
            tokens.append(w)
        return tokens

    @staticmethod
    def _is_generic_commendation(activity_name: str) -> bool:
        """Nhận diện câu văn mẫu khen thưởng chung chung không có tên sự kiện/cuộc thi/chiến dịch đặc thù."""
        distinctive = WebSearchVerifierService._distinctive_tokens(activity_name)
        # Nếu có tên viết tắt/tên riêng tiếng Anh viết hoa rõ (vd HRM, AI, STEM, ICPC, NEO-UP) thì vẫn tra cứu được
        acronyms = re.findall(r"\b[A-Z]{3,}\b", activity_name or "")
        acronyms = [a for a in acronyms if a.lower() not in _GENERIC_STOPWORDS]
        if acronyms:
            return False
        return len(set(distinctive)) < 2

    @staticmethod
    def _is_personal_award_mismatch(activity_name: str, title: str, snippet: str) -> bool:
        """Chặn bài báo tuyên dương 1 cá nhân/giải thưởng cụ thể (vd 'ThS. Văn Công Vũ - Giải thưởng 26/3') khi minh chứng không nhắc tới."""
        combined_raw = f"{title} {snippet}"
        combined_norm = WebSearchVerifierService._normalize(combined_raw)
        act_norm = WebSearchVerifierService._normalize(activity_name)
        for pat in _PERSONAL_AWARD_PATTERNS:
            for m in pat.finditer(combined_raw):
                matched_phrase = WebSearchVerifierService._normalize(m.group(0)).strip()
                if matched_phrase and matched_phrase not in act_norm:
                    return True
        if "giai thuong 26 3" in combined_norm and "26 3" not in act_norm and "26/3" not in (activity_name or ""):
            return True
        return False

    @staticmethod
    async def _fetch_page_years(article_url: str) -> set[str]:
        """Tải nhanh phần đầu trang báo/cổng trường để đọc ngày đăng thực tế (vd 28/03/2024 trên due.udn.vn) khi snippet bị ẩn ngày."""
        host = (urlparse(article_url).hostname or "").lower().rstrip(".")
        if not host or any(WebSearchVerifierService._matches(host, d) for d in _SKIP_PAGE_FETCH_DOMAINS):
            return set()
        try:
            headers = {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                "Accept-Language": "vi-VN,vi;q=0.9",
            }
            async with httpx.AsyncClient(timeout=4.5, follow_redirects=True) as client:
                resp = await client.get(article_url, headers=headers)
                if resp.status_code != 200:
                    return set()
                html = resp.text[:65000]
                soup = BeautifulSoup(html, "html.parser")
                years: set[str] = set()
                # 1. Meta tags chuẩn ngày xuất bản
                for meta in soup.find_all("meta"):
                    prop = str(meta.get("property") or meta.get("name") or "").lower()
                    if any(k in prop for k in ("published", "pubdate", "date", "modified")):
                        content = str(meta.get("content") or "")
                        years.update(re.findall(r"\b(20\d{2})\b", content))
                if years:
                    return years
                # 2. Phần văn bản đầu trang (nơi cổng trường ĐH hiển thị ngày đăng dạng dd/mm/yyyy)
                for tag in soup(["script", "style", "nav", "footer"]):
                    tag.decompose()
                top_text = soup.get_text(" ", strip=True)[:2500]
                for dm in re.finditer(r"\b(?:0?[1-9]|[12]\d|3[01])[/\-](?:0?[1-9]|1[0-2])[/\-](20\d{2})\b", top_text):
                    years.add(dm.group(1))
                return years
        except Exception:
            return set()

    @staticmethod
    async def _finalize_matched_candidate(
        *,
        query_used: str,
        tier: str,
        match_score: float,
        title: str,
        article_url: str,
        snippet: str,
        expected_years: set[str],
    ) -> WebVerificationResult:
        """Kiểm chứng năm thống nhất cho mọi tầng (Serper/Bing/DDG): tải ngày đăng thực tế nếu snippet thiếu năm, không bao giờ tự cộng điểm mù."""
        found_years = set(WebSearchVerifierService._extract_candidate_years(f"{title} {snippet} {article_url}"))
        if expected_years and not (found_years & expected_years):
            page_years = await WebSearchVerifierService._fetch_page_years(article_url)
            if page_years:
                found_years.update(page_years)

        sorted_years = sorted(found_years)
        if expected_years and found_years and not (found_years & expected_years):
            exp_str = "/".join(sorted(expected_years))
            return WebVerificationResult(
                searched=True,
                queryUsed=query_used,
                articleTitle=title,
                articleUrl=article_url,
                snippet=snippet[:500],
                matchScore=round(match_score, 2),
                confidenceBoost=0,
                yearMismatch=True,
                yearUnverified=False,
                matchedYears=sorted_years,
                warning=(
                    f"Phát hiện lệch năm: Minh chứng ghi năm {exp_str} nhưng bài viết đối chứng đăng năm {'/'.join(sorted_years)}."
                ),
            )

        year_unverified = bool(expected_years) and not bool(found_years & expected_years)
        boost = 0
        if not year_unverified and match_score >= WebSearchVerifierService.BOOST_THRESHOLD:
            boost = (
                WebSearchVerifierService.OFFICIAL_BOOST
                if tier == "official"
                else WebSearchVerifierService.NEWS_BOOST
                if tier == "news"
                else WebSearchVerifierService.OTHER_BOOST
            )
        warn_msg = (
            f"Tìm thấy bài viết có liên quan nhưng chưa xác nhận được năm {'/'.join(sorted(expected_years))}. "
            "Vui lòng bấm vào link nguồn bên dưới để đối chiếu ngày đăng thực tế (kiểm tra nghi vấn sửa năm)."
            if year_unverified
            else None
        )
        return WebVerificationResult(
            searched=True,
            queryUsed=query_used,
            articleTitle=title,
            articleUrl=article_url,
            snippet=snippet[:500],
            matchScore=round(match_score, 2),
            confidenceBoost=boost,
            yearMismatch=False,
            yearUnverified=year_unverified,
            matchedYears=sorted_years or None,
            warning=warn_msg,
        )

    @staticmethod
    def _is_year_compatible(expected_years: set[str], title: str, snippet: str, url: str) -> bool:
        """Chặn lấy nhầm sự kiện cùng tên nhưng khác năm (vd giấy 2025 không lấy bài chỉ ghi 2026 hoặc 2024)."""
        if not expected_years:
            return True
        found_years = WebSearchVerifierService._extract_candidate_years(f"{title} {snippet} {url}")
        if not found_years:
            return True
        return bool(found_years & expected_years)

    @staticmethod
    def _cache_get(cache_key: str) -> Optional[WebVerificationResult]:
        try:
            db_path = Path(settings.WEB_VERIFY_CACHE_PATH)
            if not db_path.exists():
                return None
            with sqlite3.connect(str(db_path)) as conn:
                row = conn.execute(
                    "SELECT payload_json, expires_at FROM web_verify_cache WHERE cache_key = ?",
                    (cache_key,),
                ).fetchone()
                if row and float(row[1]) > time.time():
                    return WebVerificationResult(**json.loads(row[0]))
        except Exception:
            return None
        return None

    @staticmethod
    def _cache_set(cache_key: str, result: WebVerificationResult, ttl_seconds: int = 7 * 24 * 3600) -> None:
        try:
            db_path = Path(settings.WEB_VERIFY_CACHE_PATH)
            db_path.parent.mkdir(parents=True, exist_ok=True)
            with sqlite3.connect(str(db_path)) as conn:
                conn.execute(
                    "CREATE TABLE IF NOT EXISTS web_verify_cache ("
                    "cache_key TEXT PRIMARY KEY, payload_json TEXT NOT NULL, expires_at REAL NOT NULL)"
                )
                conn.execute(
                    "INSERT OR REPLACE INTO web_verify_cache (cache_key, payload_json, expires_at) VALUES (?, ?, ?)",
                    (cache_key, json.dumps(result.model_dump(), ensure_ascii=False), time.time() + ttl_seconds),
                )
        except Exception:
            pass

    @staticmethod
    async def _verify_with_gemini_grounding(
        clean_activity: str,
        year: Optional[str] = None,
        organizer: Optional[str] = None,
    ) -> Optional[WebVerificationResult]:
        """Dùng Gemini API + Google Search Grounding (chỉ gửi tên sự kiện/đơn vị/năm, 0 gửi PII) để đối chiếu nguồn."""
        api_key = (settings.GEMINI_API_KEY or "").strip()
        if not api_key or not settings.GEMINI_SEARCH_ENABLED:
            return None

        cache_key = WebSearchVerifierService._normalize(f"gemini|{clean_activity}|{year or ''}|{organizer or ''}")
        cached = WebSearchVerifierService._cache_get(cache_key)
        if cached is not None:
            return cached

        prompt = (
            "Bạn là hệ thống xác minh sự kiện sinh viên tại Việt Nam. Hãy dùng Google Search để kiểm tra xem sự kiện sau "
            "có thực sự diễn ra đúng trường/đơn vị tổ chức và đúng năm hay không.\n"
            f"- Tên sự kiện: {clean_activity}\n"
            f"- Năm dự kiến: {year or 'không rõ'}\n"
            f"- Đơn vị tổ chức (nếu có): {organizer or 'không rõ'}\n"
            "QUY TẮC NGHIÊM NGẶT: Không lấy nhầm sự kiện của trường khác (ví dụ DUE - ĐH Kinh tế ĐHĐN khác hoàn toàn UTE - ĐH Sư phạm Kỹ thuật, DUT - ĐH Bách khoa ĐHĐN, HUST - Bách khoa Hà Nội).\n"
            "Chỉ trả về 1 đối tượng JSON thuần (không markdown) có dạng: "
            '{"verified": true/false, "matchScore": 0.0-1.0, "summary": "Tóm tắt ngắn tiếng Việt kèm ngày/địa điểm/đơn vị tổ chức tìm thấy"}'
        )

        models_to_try = [m for m in (settings.GEMINI_SEARCH_MODEL, settings.GEMINI_SEARCH_FALLBACK_MODEL) if m]
        try:
            async with httpx.AsyncClient(timeout=18.0, follow_redirects=True) as client:
                for model in models_to_try:
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                    resp = await client.post(
                        url,
                        headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                        json={
                            "contents": [{"parts": [{"text": prompt}]}],
                            "tools": [{"google_search": {}}],
                            "generationConfig": {"temperature": 0.1},
                        },
                    )
                    if resp.status_code != 200:
                        continue
                    data = resp.json()
                    cand = (data.get("candidates") or [{}])[0]
                    parts = cand.get("content", {}).get("parts", [])
                    text_out = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
                    json_match = re.search(r"\{[\s\S]*\}", text_out)
                    parsed: dict = {}
                    if json_match:
                        try:
                            parsed = json.loads(json_match.group(0))
                        except Exception:
                            parsed = {}

                    gm = cand.get("groundingMetadata") or {}
                    chunks = gm.get("groundingChunks") or []
                    picked_url = None
                    picked_title = None
                    picked_tier = "public"
                    for ch in chunks:
                        web_info = ch.get("web") or {}
                        u = (web_info.get("uri") or "").strip()
                        t = (web_info.get("title") or "").strip()
                        if not u:
                            continue
                        tier = WebSearchVerifierService._source_tier(u) or "public"
                        if not WebSearchVerifierService._is_institution_compatible(clean_activity, t, text_out, u):
                            continue
                        if picked_url is None or _TIER_RANK.get(tier, 9) < _TIER_RANK.get(picked_tier, 9):
                            picked_url, picked_title, picked_tier = u, t, tier

                    verified = bool(parsed.get("verified")) and bool(picked_url)
                    if verified and picked_url:
                        match_score = float(parsed.get("matchScore") or 0.85)
                        match_score = max(0.5, min(1.0, match_score))
                        boost = (
                            WebSearchVerifierService.OFFICIAL_BOOST
                            if picked_tier == "official"
                            else WebSearchVerifierService.NEWS_BOOST
                            if picked_tier == "news"
                            else WebSearchVerifierService.OTHER_BOOST
                        )
                        result = WebVerificationResult(
                            searched=True,
                            queryUsed=f"[Gemini Grounding] {clean_activity}{f' {year}' if year and year not in clean_activity else ''}",
                            articleTitle=picked_title or clean_activity,
                            articleUrl=picked_url,
                            snippet=str(parsed.get("summary") or text_out)[:500],
                            matchScore=round(match_score, 2),
                            confidenceBoost=boost,
                        )
                        WebSearchVerifierService._cache_set(cache_key, result)
                        return result
                    return None
        except Exception:
            return None
        return None

    @staticmethod
    async def _verify_with_serper(
        clean_activity: str,
        queries: list[str],
        expected_years: set[str],
        organizer: Optional[str] = None,
    ) -> Optional[WebVerificationResult]:
        """Tầng 2: Google Search thật qua Serper.dev (2.500 lượt miễn phí, chuẩn tiếng Việt gl=vn/hl=vi, hỗ trợ 2 pha bắt sửa năm)."""
        api_key = (settings.SERPER_API_KEY or "").strip()
        if not api_key:
            return None

        cache_key = WebSearchVerifierService._normalize(
            f"serper4|{clean_activity}|{organizer or ''}|{'-'.join(sorted(expected_years))}"
        )
        cached = WebSearchVerifierService._cache_get(cache_key)
        if cached is not None:
            return cached

        inst_context = f"{clean_activity} {organizer or ''}".strip()

        def _collect(organic: list, q_text: str, check_years: Optional[set[str]]) -> list[tuple[str, float, str, str, str]]:
            found: list[tuple[str, float, str, str, str]] = []
            for item in organic:
                title = str(item.get("title") or "").strip()
                article_url = str(item.get("link") or "").strip()
                raw_snippet = str(item.get("snippet") or "").strip()
                date_str = str(item.get("date") or "").strip()
                snippet = f"{date_str} · {raw_snippet}".strip(" ·") if date_str else raw_snippet
                if not article_url:
                    continue
                tier = WebSearchVerifierService._source_tier(article_url)
                if tier is None:
                    continue
                if not WebSearchVerifierService._is_institution_compatible(inst_context, title, snippet, article_url):
                    continue
                if WebSearchVerifierService._is_personal_award_mismatch(clean_activity, title, snippet):
                    continue
                if check_years and not WebSearchVerifierService._is_year_compatible(check_years, title, snippet, article_url):
                    continue
                decoded_url = urllib.parse.unquote(article_url).replace("-", " ").replace("_", " ")
                match_score = max(
                    WebSearchVerifierService._similarity(clean_activity, f"{title} {snippet} {decoded_url}"),
                    WebSearchVerifierService._similarity(q_text.replace("site:", ""), f"{title} {snippet} {decoded_url}"),
                )
                if match_score < WebSearchVerifierService.ACCEPT_THRESHOLD:
                    continue
                found.append((tier, match_score, title, article_url, snippet))
            return found

        candidates: list[tuple[str, float, str, str, str]] = []
        query_used = queries[0] if queries else clean_activity
        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                # Pha 1: Tìm đúng năm trên minh chứng
                for q in queries[:3]:
                    query_used = q
                    resp = await client.post(
                        "https://google.serper.dev/search",
                        headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
                        json={"q": q, "gl": "vn", "hl": "vi", "num": 10},
                    )
                    if resp.status_code != 200:
                        continue
                    organic = resp.json().get("organic") or []
                    found = _collect(organic, q, expected_years)
                    if found:
                        candidates = found
                        break

                if candidates:
                    candidates.sort(key=lambda item: (_TIER_RANK.get(item[0], 9), -item[1]))
                    top_pool = candidates[:5]
                    judge = await UnoRouterClient.judge_web_candidates(
                        activity_name=clean_activity,
                        organizer=organizer,
                        expected_years=expected_years,
                        candidates=[
                            {"title": c[2], "url": c[3], "snippet": c[4]}
                            for c in top_pool
                        ],
                    )
                    if judge is not None:
                        picked_idx = judge.get("matchedIndex")
                        if picked_idx is None:
                            # LLM Judge khẳng định không bài nào trong top Google khớp thật -> loại bỏ false-positive
                            candidates = []
                        else:
                            tier, match_score, title, article_url, snippet = top_pool[picked_idx]
                            judge_tag = f"[Google/Serper + UnoRouter/{judge.get('modelUsed', 'llm')}] {query_used}"
                            if judge.get("yearMismatch"):
                                res_jm = WebVerificationResult(
                                    searched=True,
                                    queryUsed=judge_tag,
                                    articleTitle=title,
                                    articleUrl=article_url,
                                    snippet=snippet[:500],
                                    matchScore=round(max(match_score, float(judge.get("confidence") or 0.0)), 2),
                                    confidenceBoost=0,
                                    yearMismatch=True,
                                    yearUnverified=False,
                                    warning=judge.get("reasonVi") or "Phát hiện nghi vấn lệch năm giữa minh chứng và nguồn web.",
                                )
                                WebSearchVerifierService._cache_set(cache_key, res_jm)
                                return res_jm
                            blended_score = round(max(match_score, float(judge.get("confidence") or 0.0)), 2)
                            result = await WebSearchVerifierService._finalize_matched_candidate(
                                query_used=judge_tag,
                                tier=tier,
                                match_score=blended_score,
                                title=title,
                                article_url=article_url,
                                snippet=snippet,
                                expected_years=expected_years,
                            )
                            WebSearchVerifierService._cache_set(cache_key, result)
                            return result
                    if candidates:
                        tier, match_score, title, article_url, snippet = candidates[0]
                        result = await WebSearchVerifierService._finalize_matched_candidate(
                            query_used=f"[Google/Serper] {query_used}",
                            tier=tier,
                            match_score=match_score,
                            title=title,
                            article_url=article_url,
                            snippet=snippet,
                            expected_years=expected_years,
                        )
                        WebSearchVerifierService._cache_set(cache_key, result)
                        return result

                # Pha 2: Không tìm thấy ở năm ghi trên minh chứng -> truy vết KHÔNG gắn năm để lật tẩy sửa năm
                if expected_years:
                    fallback_queries = WebSearchVerifierService._build_year_agnostic_queries(
                        clean_activity, organizer
                    )
                    for fq in fallback_queries[:3]:
                        resp = await client.post(
                            "https://google.serper.dev/search",
                            headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
                            json={"q": fq, "gl": "vn", "hl": "vi", "num": 10},
                        )
                        if resp.status_code != 200:
                            continue
                        organic = resp.json().get("organic") or []
                        found_any = [c for c in _collect(organic, fq, None) if c[1] >= 0.55]
                        if not found_any:
                            continue
                        found_any.sort(key=lambda item: (-item[1], _TIER_RANK.get(item[0], 9)))
                        tier, match_score, title, article_url, snippet = found_any[0]
                        found_years = sorted(set(re.findall(r"\b(20\d{2})\b", f"{title} {snippet} {article_url}")))
                        exp_str = "/".join(sorted(expected_years))
                        if found_years and not (set(found_years) & expected_years):
                            res_mismatch = WebVerificationResult(
                                searched=True,
                                queryUsed=f"[Google/Serper] {fq}",
                                articleTitle=title,
                                articleUrl=article_url,
                                snippet=snippet[:500],
                                matchScore=round(match_score, 2),
                                confidenceBoost=0,
                                yearMismatch=True,
                                yearUnverified=False,
                                matchedYears=found_years,
                                warning=(
                                    f"Phát hiện nghi vấn sửa năm: Minh chứng ghi năm {exp_str} "
                                    f"nhưng nguồn công khai cho thấy sự kiện này diễn ra vào năm {'/'.join(found_years)}."
                                ),
                            )
                            WebSearchVerifierService._cache_set(cache_key, res_mismatch)
                            return res_mismatch
                        else:
                            res_unverified = WebVerificationResult(
                                searched=True,
                                queryUsed=f"[Google/Serper] {fq}",
                                articleTitle=title,
                                articleUrl=article_url,
                                snippet=snippet[:500],
                                matchScore=round(match_score, 2),
                                confidenceBoost=0,
                                yearMismatch=False,
                                yearUnverified=True,
                                matchedYears=found_years or None,
                                warning=(
                                    f"Tìm thấy nguồn khớp tên sự kiện nhưng KHÔNG tìm thấy bài đăng cho năm {exp_str}. "
                                    "Vui lòng bấm vào link nguồn bên dưới để đối chiếu ngày đăng thực tế (kiểm tra nghi vấn sửa năm)."
                                ),
                            )
                            WebSearchVerifierService._cache_set(cache_key, res_unverified)
                            return res_unverified
        except Exception:
            return None
        return None

    @staticmethod
    def _decode_bing_url(href: str) -> str:
        if "bing.com/ck/a" not in href:
            return href
        u = parse_qs(urlparse(href).query).get("u", [""])[0]
        if u.startswith("a1"):
            b64 = u[2:]
            b64 += "=" * (-len(b64) % 4)
            try:
                return base64.urlsafe_b64decode(b64).decode("utf-8", errors="ignore")
            except Exception:
                return href
        return href

    @staticmethod
    def _parse_bing_candidates(
        activity_name: str,
        soup: BeautifulSoup,
        expected_years: Optional[set[str]] = None,
        institution_context: Optional[str] = None,
    ) -> list[tuple[str, float, str, str, str]]:
        candidates: list[tuple[str, float, str, str, str]] = []
        inst_text = institution_context or activity_name
        for item in soup.select("li.b_algo"):
            anchor = item.select_one("h2 a")
            snip_node = item.select_one(".b_caption p") or item.select_one(".b_caption")
            if not anchor:
                continue
            title = anchor.get_text(" ", strip=True)
            raw_href = anchor.get("href")
            article_url = WebSearchVerifierService._decode_bing_url(
                raw_href if isinstance(raw_href, str) else ""
            )
            snippet = snip_node.get_text(" ", strip=True) if snip_node else ""
            tier = WebSearchVerifierService._source_tier(article_url)
            if tier is None:
                continue
            if not WebSearchVerifierService._is_institution_compatible(inst_text, title, snippet, article_url):
                continue
            if WebSearchVerifierService._is_personal_award_mismatch(activity_name, title, snippet):
                continue
            if expected_years and not WebSearchVerifierService._is_year_compatible(expected_years, title, snippet, article_url):
                continue
            decoded_url = urllib.parse.unquote(article_url).replace("-", " ").replace("_", " ")
            match_score = WebSearchVerifierService._similarity(activity_name, f"{title} {snippet} {decoded_url}")
            if match_score < WebSearchVerifierService.ACCEPT_THRESHOLD:
                continue
            candidates.append((tier, match_score, title, article_url, snippet))
        return candidates

    @staticmethod
    async def _verify_with_bing(
        clean_activity: str,
        queries: list[str],
        expected_years: set[str],
        organizer: Optional[str] = None,
    ) -> Optional[WebVerificationResult]:
        """Tầng 3: Bing Search Việt Nam 2 pha (không cần API key, có ngày đăng trong snippet giúp bắt lệch năm)."""
        cache_key = WebSearchVerifierService._normalize(
            f"bing3|{clean_activity}|{organizer or ''}|{'-'.join(sorted(expected_years))}"
        )
        cached = WebSearchVerifierService._cache_get(cache_key)
        if cached is not None:
            return cached

        inst_context = f"{clean_activity} {organizer or ''}".strip()
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
        }
        candidates: list[tuple[str, float, str, str, str]] = []
        query_used = queries[0] if queries else clean_activity

        try:
            async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
                # Pha 1: Xoay vòng các từ khóa có gắn năm trên minh chứng
                for q in queries[:4]:
                    query_used = q
                    url = f"https://www.bing.com/search?q={urllib.parse.quote_plus(q)}&setlang=vi&cc=VN"
                    resp = await client.get(url, headers=headers)
                    if resp.status_code != 200:
                        continue
                    soup = BeautifulSoup(resp.text, "html.parser")
                    found = WebSearchVerifierService._parse_bing_candidates(
                        clean_activity, soup, expected_years, institution_context=inst_context
                    )
                    if not found and q != clean_activity and not q.startswith("site:"):
                        found = WebSearchVerifierService._parse_bing_candidates(
                            q, soup, expected_years, institution_context=inst_context
                        )
                    if found:
                        candidates = found
                        break

                if candidates:
                    candidates.sort(key=lambda item: (_TIER_RANK.get(item[0], 9), -item[1]))
                    tier, match_score, title, article_url, snippet = candidates[0]
                    res_ok = await WebSearchVerifierService._finalize_matched_candidate(
                        query_used=f"[Bing] {query_used}",
                        tier=tier,
                        match_score=match_score,
                        title=title,
                        article_url=article_url,
                        snippet=snippet,
                        expected_years=expected_years,
                    )
                    WebSearchVerifierService._cache_set(cache_key, res_ok)
                    return res_ok

                # Pha 2: Không thấy ở năm ghi trên minh chứng -> xoay vòng từ khóa KHÔNG gắn năm để lật tẩy sửa năm
                if expected_years:
                    fallback_queries = WebSearchVerifierService._build_year_agnostic_queries(
                        clean_activity, organizer
                    )
                    for fq in fallback_queries[:4]:
                        url = f"https://www.bing.com/search?q={urllib.parse.quote_plus(fq)}&setlang=vi&cc=VN"
                        resp = await client.get(url, headers=headers)
                        if resp.status_code != 200:
                            continue
                        soup = BeautifulSoup(resp.text, "html.parser")
                        found_any = WebSearchVerifierService._parse_bing_candidates(
                            clean_activity, soup, expected_years=None, institution_context=inst_context
                        )
                        if not found_any and fq != clean_activity:
                            found_any = WebSearchVerifierService._parse_bing_candidates(
                                fq, soup, expected_years=None, institution_context=inst_context
                            )
                        found_any = [c for c in found_any if c[1] >= 0.55]
                        if not found_any:
                            continue
                        found_any.sort(key=lambda item: (-item[1], _TIER_RANK.get(item[0], 9)))
                        tier, match_score, title, article_url, snippet = found_any[0]
                        found_years = sorted(set(re.findall(r"\b(20\d{2})\b", f"{title} {snippet} {article_url}")))
                        exp_str = "/".join(sorted(expected_years))
                        if found_years and not (set(found_years) & expected_years):
                            res_mismatch = WebVerificationResult(
                                searched=True,
                                queryUsed=fq,
                                articleTitle=title,
                                articleUrl=article_url,
                                snippet=snippet[:500],
                                matchScore=round(match_score, 2),
                                confidenceBoost=0,
                                yearMismatch=True,
                                yearUnverified=False,
                                matchedYears=found_years,
                                warning=(
                                    f"Phát hiện nghi vấn sửa năm: Minh chứng ghi năm {exp_str} "
                                    f"nhưng nguồn công khai cho thấy sự kiện này diễn ra vào năm {'/'.join(found_years)}."
                                ),
                            )
                            WebSearchVerifierService._cache_set(cache_key, res_mismatch)
                            return res_mismatch
                        else:
                            res_unverified = WebVerificationResult(
                                searched=True,
                                queryUsed=fq,
                                articleTitle=title,
                                articleUrl=article_url,
                                snippet=snippet[:500],
                                matchScore=round(match_score, 2),
                                confidenceBoost=0,
                                yearMismatch=False,
                                yearUnverified=True,
                                matchedYears=found_years or None,
                                warning=(
                                    f"Tìm thấy nguồn khớp tên sự kiện nhưng KHÔNG tìm thấy bài đăng cho năm {exp_str}. "
                                    "Vui lòng bấm vào link nguồn bên dưới để đối chiếu ngày đăng thực tế (kiểm tra nghi vấn sửa năm)."
                                ),
                            )
                            WebSearchVerifierService._cache_set(cache_key, res_unverified)
                            return res_unverified
        except Exception:
            return None
        return None

    @staticmethod
    async def verify_event(
        activity_name: str,
        year: Optional[str] = None,
        organizer: Optional[str] = None,
        certificate_number: Optional[str] = None,
    ) -> WebVerificationResult:
        clean_activity = re.sub(r"[\"']", "", activity_name).strip()
        if not clean_activity:
            return WebVerificationResult(errorDetails="Không có tên hoạt động để tra cứu.")

        # Chặn tra cứu các câu văn mẫu khen thưởng chung chung ("Đã có thành tích xuất sắc trong công tác cán bộ lớp, Đoàn, Hội...")
        # để tránh ghép nhầm bài báo tuyên dương cá nhân/sự kiện không liên quan
        if WebSearchVerifierService._is_generic_commendation(clean_activity):
            clean_cert = (certificate_number or "").strip()
            if clean_cert and len(clean_cert) >= 5 and (settings.SERPER_API_KEY or "").strip():
                try:
                    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
                        resp = await client.post(
                            "https://google.serper.dev/search",
                            headers={"X-API-KEY": settings.SERPER_API_KEY.strip(), "Content-Type": "application/json"},
                            json={"q": f'"{clean_cert}"', "gl": "vn", "hl": "vi", "num": 5},
                        )
                        if resp.status_code == 200:
                            cert_norm = WebSearchVerifierService._normalize(clean_cert)
                            for item in (resp.json().get("organic") or []):
                                title = str(item.get("title") or "").strip()
                                link = str(item.get("link") or "").strip()
                                snip = str(item.get("snippet") or "").strip()
                                if cert_norm and cert_norm in WebSearchVerifierService._normalize(f"{title} {snip} {link}"):
                                    tier = WebSearchVerifierService._source_tier(link)
                                    if tier in ("official", "news"):
                                        return WebVerificationResult(
                                            searched=True,
                                            queryUsed=f'[Google/Serper] "{clean_cert}"',
                                            articleTitle=title,
                                            articleUrl=link,
                                            snippet=snip[:500],
                                            matchScore=0.92,
                                            confidenceBoost=WebSearchVerifierService.OFFICIAL_BOOST if tier == "official" else WebSearchVerifierService.NEWS_BOOST,
                                        )
                except Exception:
                    pass
            return WebVerificationResult(
                searched=True,
                queryUsed=clean_activity,
                confidenceBoost=0,
                warning=(
                    "Nội dung giấy khen mang tính khen thưởng nội bộ chung chung (không gắn tên sự kiện công khai đặc thù). "
                    "Hệ thống bỏ qua tra cứu báo mạng để tránh ghép nhầm bài viết không liên quan; "
                    "Cán bộ Khoa sẽ đối chiếu theo số Quyết định / sổ khen thưởng nội bộ."
                ),
            )

        expected_years = WebSearchVerifierService._extract_expected_years(clean_activity, year)
        queries = WebSearchVerifierService._build_queries(clean_activity, year, organizer)

        # Tầng 1 (Tốt nhất): Gemini API + Google Search Grounding (khi có GEMINI_API_KEY)
        gemini_result = await WebSearchVerifierService._verify_with_gemini_grounding(
            clean_activity, year, organizer
        )
        if gemini_result is not None and gemini_result.articleUrl:
            gemini_result.searchEngine = gemini_result.searchEngine or "gemini_grounding"
            return gemini_result

        # Tầng 2 (Rất tốt): Google Search thật qua Serper.dev (khi có SERPER_API_KEY)
        serper_result = await WebSearchVerifierService._verify_with_serper(
            clean_activity, queries, expected_years, organizer
        )
        if serper_result is not None and serper_result.articleUrl:
            serper_result.searchEngine = serper_result.searchEngine or "serper_google"
            return serper_result

        # Tầng 3 (Miễn phí, ổn định, có ngày đăng trong snippet): Bing Search Việt Nam 2 pha
        bing_result = await WebSearchVerifierService._verify_with_bing(
            clean_activity, queries, expected_years, organizer
        )
        if bing_result is not None and bing_result.articleUrl:
            bing_result.searchEngine = bing_result.searchEngine or "bing"
            return bing_result

        # Tầng 4 (Dự phòng miễn phí không cần key): DuckDuckGo HTML đa truy vấn + cache SQLite 7 ngày
        ddg_cache_key = WebSearchVerifierService._normalize(f"ddg3|{clean_activity}|{organizer or ''}|{'-'.join(sorted(expected_years))}")
        cached_ddg = WebSearchVerifierService._cache_get(ddg_cache_key)
        if cached_ddg is not None:
            cached_ddg.searchEngine = cached_ddg.searchEngine or "duckduckgo"
            return cached_ddg

        inst_context = f"{clean_activity} {organizer or ''}".strip()
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
        }
        candidates: list[tuple[str, float, str, str, str]] = []
        query_used = queries[0]
        last_error: Optional[str] = None

        try:
            async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
                # Pha 1: Tìm đúng năm trên minh chứng (giới hạn 2 truy vấn tốt nhất để tránh DuckDuckGo rate-limit 202)
                for idx, q in enumerate(queries[:2]):
                    if idx > 0:
                        await asyncio.sleep(0.6)
                    query_used = q
                    url = f"https://html.duckduckgo.com/html/?q={urllib.parse.quote_plus(q)}"
                    response = await client.get(url, headers=headers)
                    if response.status_code == 202:
                        await asyncio.sleep(1.2)
                        response = await client.get(url, headers=headers)
                    if response.status_code >= 400 or response.status_code == 202:
                        last_error = f"HTTP {response.status_code}"
                        continue
                    soup = BeautifulSoup(response.text, "html.parser")
                    found = WebSearchVerifierService._parse_candidates(
                        clean_activity, soup, expected_years, institution_context=inst_context
                    )
                    if not found and q != clean_activity and not q.startswith("site:"):
                        found = WebSearchVerifierService._parse_candidates(
                            q, soup, expected_years, institution_context=inst_context
                        )
                    if found:
                        candidates = found
                        break

                # Pha 2: Nếu không tìm thấy ở năm ghi trên minh chứng -> truy vết KHÔNG gắn năm
                # để lật tẩy trường hợp sửa năm (vd bài thật năm 2024 nhưng minh chứng sửa thành 2026)
                if not candidates and expected_years:
                    fallback_queries = WebSearchVerifierService._build_year_agnostic_queries(
                        clean_activity, organizer
                    )
                    fallback_candidates: list[tuple[str, float, str, str, str]] = []
                    fallback_query_used = fallback_queries[0] if fallback_queries else query_used
                    for fq in fallback_queries[:2]:
                        await asyncio.sleep(0.7)
                        fallback_query_used = fq
                        url = f"https://html.duckduckgo.com/html/?q={urllib.parse.quote_plus(fq)}"
                        response = await client.get(url, headers=headers)
                        if response.status_code == 202:
                            await asyncio.sleep(1.5)
                            response = await client.get(url, headers=headers)
                        if response.status_code >= 400 or response.status_code == 202:
                            continue
                        soup = BeautifulSoup(response.text, "html.parser")
                        found_any_year = WebSearchVerifierService._parse_candidates(
                            clean_activity, soup, expected_years=None, institution_context=inst_context
                        )
                        if not found_any_year and fq != clean_activity:
                            found_any_year = WebSearchVerifierService._parse_candidates(
                                fq, soup, expected_years=None, institution_context=inst_context
                            )
                        # Giữ các bài khớp tên đủ cao (>= 0.55)
                        found_any_year = [c for c in found_any_year if c[1] >= 0.55]
                        if found_any_year:
                            fallback_candidates = found_any_year
                            break

                    if fallback_candidates:
                        fallback_candidates.sort(key=lambda item: (-item[1], _TIER_RANK.get(item[0], 9)))
                        tier, match_score, title, article_url, snippet = fallback_candidates[0]
                        found_years = sorted(set(re.findall(r"\b(20\d{2})\b", f"{title} {snippet} {article_url}")))
                        exp_str = "/".join(sorted(expected_years))
                        if found_years and not (set(found_years) & expected_years):
                            warn_msg = (
                                f"Phát hiện nghi vấn sửa năm: Minh chứng ghi năm {exp_str} "
                                f"nhưng nguồn công khai cho thấy sự kiện này diễn ra vào năm {'/'.join(found_years)}."
                            )
                            res_mismatch = WebVerificationResult(
                                searched=True,
                                queryUsed=fallback_query_used,
                                articleTitle=title,
                                articleUrl=article_url,
                                snippet=snippet[:500],
                                matchScore=round(match_score, 2),
                                confidenceBoost=0,
                                yearMismatch=True,
                                yearUnverified=False,
                                matchedYears=found_years,
                                warning=warn_msg,
                            )
                            WebSearchVerifierService._cache_set(ddg_cache_key, res_mismatch)
                            return res_mismatch
                        else:
                            warn_msg = (
                                f"Tìm thấy nguồn khớp tên sự kiện nhưng KHÔNG tìm thấy bài đăng cho năm {exp_str}. "
                                "Vui lòng bấm vào link nguồn bên dưới để đối chiếu ngày đăng thực tế (kiểm tra nghi vấn sửa năm)."
                            )
                            res_unverified = WebVerificationResult(
                                searched=True,
                                queryUsed=fallback_query_used,
                                articleTitle=title,
                                articleUrl=article_url,
                                snippet=snippet[:500],
                                matchScore=round(match_score, 2),
                                confidenceBoost=0,
                                yearMismatch=False,
                                yearUnverified=True,
                                matchedYears=found_years or None,
                                warning=warn_msg,
                            )
                            WebSearchVerifierService._cache_set(ddg_cache_key, res_unverified)
                            return res_unverified
        except httpx.TimeoutException:
            return WebVerificationResult(searched=True, queryUsed=query_used, errorDetails="Tra cứu web hết thời gian chờ.")
        except httpx.HTTPError as error:
            return WebVerificationResult(searched=True, queryUsed=query_used, errorDetails=f"Tra cứu web thất bại: {error}")

        if not candidates:
            return WebVerificationResult(
                searched=True,
                queryUsed=queries[0],
                confidenceBoost=0,
                errorDetails=last_error,
            )

        # Ưu tiên nguồn chính thống trước, sau đó tới điểm khớp cao nhất.
        candidates.sort(key=lambda item: (_TIER_RANK.get(item[0], 9), -item[1]))
        tier, match_score, title, article_url, snippet = candidates[0]
        ddg_result = await WebSearchVerifierService._finalize_matched_candidate(
            query_used=f"[DuckDuckGo] {query_used}",
            tier=tier,
            match_score=match_score,
            title=title,
            article_url=article_url,
            snippet=snippet,
            expected_years=expected_years,
        )
        ddg_result.searchEngine = ddg_result.searchEngine or "duckduckgo"
        WebSearchVerifierService._cache_set(ddg_cache_key, ddg_result)
        return ddg_result

    @staticmethod
    def _detect_target_institutions(text: str) -> set[str]:
        norm = f" {WebSearchVerifierService._normalize(text)} "
        matched: set[str] = set()
        for inst_id, prof in _INSTITUTION_PROFILES.items():
            for tok in prof["tokens"]:
                if f" {tok} " in norm or (len(tok) >= 5 and tok in norm):
                    matched.add(inst_id)
                    break
        return matched

    @staticmethod
    def _is_institution_compatible(
        activity_name: str,
        title: str,
        snippet: str,
        article_url: str,
    ) -> bool:
        """Kiểm tra tính nhất quán về trường/địa phương giữa tên hoạt động và bài viết tìm được."""
        target_insts = WebSearchVerifierService._detect_target_institutions(activity_name)
        if not target_insts:
            return True

        cand_text = f" {WebSearchVerifierService._normalize(f'{title} {snippet} {article_url}')} "
        host = (urlparse(article_url).hostname or "").lower().rstrip(".")

        # 1. Chặn ngay nếu bài viết thuộc tên miền hoặc nhắc rõ một trường KHÁC
        for inst_id, prof in _INSTITUTION_PROFILES.items():
            if inst_id in target_insts:
                continue
            if any(WebSearchVerifierService._matches(host, d) for d in prof["domains"]):
                return False
            if any(len(tok) >= 5 and tok in cand_text for tok in prof["tokens"]):
                return False

        # 2. Nếu là trường thuộc Đà Nẵng (DUE/DUT/UTE/UED/UFL/VKU/SMP), chặn bài viết rõ ràng ở Hà Nội / TP.HCM / tỉnh khác
        danang_insts = {"due", "dut", "ute", "ued", "ufl", "vku", "smp"}
        if target_insts & danang_insts:
            if any(city in cand_text for city in _CONFLICTING_CITIES_FOR_DANANG) and "da nang" not in cand_text and "dhdn" not in cand_text:
                return False

        # 3. Bắt buộc bài viết phải nhắc CHÍNH XÁC tên miền hoặc từ khóa của chính trường mục tiêu
        # (KHÔNG nới lỏng theo vùng Đà Nẵng/ĐHĐN để tránh DUE bị nhầm sang UTE hay DUT)
        for inst_id in target_insts:
            prof = _INSTITUTION_PROFILES[inst_id]
            if any(WebSearchVerifierService._matches(host, d) for d in prof["domains"]):
                return True
            if any((f" {tok} " in cand_text) or (len(tok) >= 5 and tok in cand_text) for tok in prof["tokens"]):
                return True
        return False

    @staticmethod
    def _parse_candidates(
        activity_name: str,
        soup: BeautifulSoup,
        expected_years: Optional[set[str]] = None,
        institution_context: Optional[str] = None,
    ) -> list[tuple[str, float, str, str, str]]:
        """Trích xuất và lọc kết quả tìm kiếm từ trang DuckDuckGo HTML."""
        candidates: list[tuple[str, float, str, str, str]] = []
        inst_text = institution_context or activity_name
        for result in soup.select(".result"):
            title_anchor = result.select_one(".result__title a")
            snippet_node = result.select_one(".result__snippet")
            if not title_anchor:
                continue
            title = title_anchor.get_text(" ", strip=True)
            raw_href = title_anchor.get("href")
            article_url = WebSearchVerifierService._resolve_result_url(
                raw_href if isinstance(raw_href, str) else ""
            )
            snippet = snippet_node.get_text(" ", strip=True) if snippet_node else ""
            tier = WebSearchVerifierService._source_tier(article_url)
            if tier is None:
                continue
            if not WebSearchVerifierService._is_institution_compatible(inst_text, title, snippet, article_url):
                continue
            if WebSearchVerifierService._is_personal_award_mismatch(activity_name, title, snippet):
                continue
            if expected_years and not WebSearchVerifierService._is_year_compatible(expected_years, title, snippet, article_url):
                continue
            decoded_url = urllib.parse.unquote(article_url).replace("-", " ").replace("_", " ")
            match_score = WebSearchVerifierService._similarity(activity_name, f"{title} {snippet} {decoded_url}")
            if match_score < WebSearchVerifierService.ACCEPT_THRESHOLD:
                continue
            candidates.append((tier, match_score, title, article_url, snippet))
        return candidates

    @staticmethod
    def _resolve_result_url(raw_url: str) -> str:
        parsed = urlparse(raw_url)
        if parsed.path.startswith("/l/"):
            target = parse_qs(parsed.query).get("uddg", [])
            if target:
                return target[0]
        if raw_url.startswith("//"):
            return f"https:{raw_url}"
        return raw_url

    @staticmethod
    def _parse_domains(value: str) -> list[str]:
        return [item.strip().lower().rstrip(".") for item in value.split(",") if item.strip()]

    @staticmethod
    def _matches(host: str, domain: str) -> bool:
        return host == domain or host.endswith(f".{domain}")

    @staticmethod
    def _source_tier(url: str) -> Optional[str]:
        """Phân loại nguồn: official / news / social / public; None nếu không hợp lệ.

        Chấp nhận mọi tên miền công khai khi `ALLOW_ALL_PUBLIC_SOURCES` bật.
        """
        host = (urlparse(url).hostname or "").lower().rstrip(".")
        if not host or "." not in host:
            return None
        official = WebSearchVerifierService._parse_domains(settings.OFFICIAL_SOURCE_DOMAINS)
        if settings.DUT_DOMAIN.lower().rstrip(".") not in official:
            official.append(settings.DUT_DOMAIN.lower().rstrip("."))
        if any(WebSearchVerifierService._matches(host, domain) for domain in official):
            return "official"
        if not settings.ALLOW_ALL_PUBLIC_SOURCES:
            return None
        if any(WebSearchVerifierService._matches(host, domain) for domain in WebSearchVerifierService._parse_domains(settings.NEWS_SOURCE_DOMAINS)):
            return "news"
        if any(WebSearchVerifierService._matches(host, domain) for domain in WebSearchVerifierService._parse_domains(settings.SOCIAL_SOURCE_DOMAINS)):
            return "social"
        return "public"

    @staticmethod
    def _normalize(value: str) -> str:
        decomposed = unicodedata.normalize("NFD", value.casefold())
        normalized = "".join(c for c in decomposed if unicodedata.category(c) != "Mn")
        return re.sub(r"[^a-z0-9 ]", " ", normalized.replace("đ", "d"))

    @staticmethod
    def _similarity(activity_name: str, candidate: str) -> float:
        activity = WebSearchVerifierService._normalize(activity_name)
        result = WebSearchVerifierService._normalize(candidate)
        if not activity or not result:
            return 0.0

        # Loại từ đệm chung chung và văn mẫu khen thưởng để tránh trùng ngẫu nhiên sang bài tuyên dương khác
        act_words = [w for w in activity.split() if len(w) > 1]
        res_words = [w for w in result.split() if len(w) > 1]
        if not act_words or not res_words:
            return 0.0

        meaningful_act = {w for w in act_words if len(w) > 2 and w not in _GENERIC_STOPWORDS}
        res_set = set(res_words)
        # Bắt buộc phải khớp tỷ lệ đáng kể các từ ĐẶC THÙ (tên sự kiện/CLB/cuộc thi), không tính điểm chỉ nhờ trùng từ văn mẫu
        if meaningful_act:
            distinctive_overlap = len(meaningful_act & res_set) / len(meaningful_act)
            if distinctive_overlap < 0.45:
                return round(distinctive_overlap * 0.5, 4)
        else:
            return 0.0

        # Bigram (cặp 2 từ liền nhau) bảo toàn nghĩa từ ghép tiếng Việt ("moi truong", "vat dung", "than thien"...)
        act_bigrams = {f"{act_words[i]} {act_words[i + 1]}" for i in range(len(act_words) - 1)}
        res_bigrams = {f"{res_words[i]} {res_words[i + 1]}" for i in range(len(res_words) - 1)}
        bigram_overlap = len(act_bigrams & res_bigrams) / len(act_bigrams) if act_bigrams else 0.0
        unigram_overlap = distinctive_overlap

        if len(act_words) >= 4:
            # Tên sự kiện dài: bắt buộc phải khớp cụm từ liền nhau (bigram) lẫn từ đặc thù
            if bigram_overlap < 0.25:
                return round(bigram_overlap * 0.5 + unigram_overlap * 0.25, 4)
            score = max(bigram_overlap * 0.5 + unigram_overlap * 0.5, min(bigram_overlap, unigram_overlap))
            return round(score, 4)

        sequence = SequenceMatcher(None, activity, result).ratio()
        return round(max(sequence, unigram_overlap, bigram_overlap), 4)
