import base64
import io
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw
import numpy as np

from src.schemas import OcrCompareRequest
from src.vietnamese_ocr_engine import (
    OcrTextBox,
    _clean_ocr_text_line,
    _detect_lower_red_stamps,
    _is_noise_or_border_box,
    _is_red_stamp_interior_box,
    reconstruct_layout_lines,
)


class LayoutReconstructionTests(unittest.TestCase):
    def test_reconstructs_same_row_left_to_right_and_orders_rows_top_to_bottom(self):
        boxes = [
            OcrTextBox(text="102230027", confidence=98.0, bbox=(180, 120, 320, 150)),
            OcrTextBox(text="Nguyễn Văn A", confidence=96.5, bbox=(180, 62, 360, 92)),
            OcrTextBox(text="Họ và tên:", confidence=97.0, bbox=(20, 60, 160, 90)),
            OcrTextBox(text="MSSV:", confidence=99.0, bbox=(20, 118, 120, 148)),
        ]
        result = reconstruct_layout_lines(boxes)
        self.assertEqual(
            result,
            "Họ và tên:  Nguyễn Văn A\nMSSV:  102230027",
        )

    def test_splits_widely_separated_columns_into_distinct_lines(self):
        boxes = [
            OcrTextBox(text="Vào sổ khen thưởng", confidence=91.1, bbox=(268, 1208, 538, 1246)),
            OcrTextBox(text="ĐẠI HỌC", confidence=91.2, bbox=(1115, 1191, 1265, 1235)),
            OcrTextBox(text="QĐ số: 4746/QĐ-ĐHKT", confidence=91.3, bbox=(245, 1248, 562, 1279)),
            OcrTextBox(text="KINH TẾ", confidence=91.1, bbox=(1115, 1231, 1269, 1285)),
        ]
        result = reconstruct_layout_lines(boxes)
        self.assertEqual(
            result,
            "Vào sổ khen thưởng\nĐẠI HỌC\nQĐ số: 4746/QĐ-ĐHKT\nKINH TẾ",
        )

    def test_empty_boxes_returns_empty_string(self):
        self.assertEqual(reconstruct_layout_lines([]), "")


class BorderAndStampFilterTests(unittest.TestCase):
    def test_filters_ornament_border_and_single_char_noise_but_keeps_real_text(self):
        rgb = np.full((1500, 2000, 3), 245, dtype=np.uint8)
        # Vùng hoa văn vàng ở viền trên
        rgb[200:280, 70:890] = (210, 165, 55)

        self.assertTrue(_is_noise_or_border_box("CRANCHERKER", 51.3, (72, 205, 889, 288), rgb, 2000, 1500))
        self.assertTrue(_is_noise_or_border_box("00000000000", 44.7, (1264, 200, 1980, 260), rgb, 2000, 1500))
        self.assertTrue(_is_noise_or_border_box("opogon", 76.7, (166, 299, 370, 349), rgb, 2000, 1500))
        self.assertTrue(_is_noise_or_border_box("y", 39.3, (1829, 321, 1904, 498), rgb, 2000, 1500))
        self.assertTrue(_is_noise_or_border_box("HEHEHEHES", 35.7, (130, 1386, 758, 1444), rgb, 2000, 1500))

        self.assertFalse(
            _is_noise_or_border_box(
                "QĐ số: 4746/QĐ-ĐHKT", 91.3, (245, 1248, 562, 1279), rgb, 2000, 1500
            )
        )
        self.assertFalse(
            _is_noise_or_border_box(
                "Sinh viên: Lê Huyền Trang", 92.1, (624, 728, 1398, 814), rgb, 2000, 1500
            )
        )

    def test_detects_lower_red_stamp_and_excludes_pure_red_stamp_text_only(self):
        image = Image.new("RGB", (1000, 800), (245, 240, 230))
        draw = ImageDraw.Draw(image)
        # Viền đỏ chạy quanh mép trang (không được tính là con dấu)
        draw.rectangle((40, 40, 960, 760), outline=(195, 40, 40), width=8)
        # Con dấu tròn đỏ ở nửa dưới bên phải
        draw.ellipse((550, 500, 710, 660), outline=(200, 35, 35), width=10)
        draw.rectangle((585, 560, 675, 600), fill=(200, 35, 35))
        # Chữ đen nằm đè lên một phần con dấu (giả lập PHÓ HIỆU TRƯỞNG)
        draw.rectangle((610, 515, 790, 545), fill=(25, 25, 25))
        rgb = np.asarray(image)

        stamps = _detect_lower_red_stamps(rgb)
        self.assertEqual(len(stamps), 1)
        # Box thuần mực đỏ bên trong dấu -> loại bỏ
        self.assertTrue(_is_red_stamp_interior_box(rgb, (580, 555, 680, 605), stamps, 1000))
        # Box chữ đen cắt qua dấu -> giữ lại
        self.assertFalse(_is_red_stamp_interior_box(rgb, (605, 510, 795, 550), stamps, 1000))

    def test_clean_ocr_text_line_fixes_common_certificate_typos(self):
        self.assertEqual(_clean_ocr_text_line("GIẤY I KHEN"), "GIẤY KHEN")
        self.assertEqual(
            _clean_ocr_text_line("LỚP 49K30.2 - KHOA QUÁN TRỊ KINH DOANH"),
            "LỚP 49K30.2 - KHOA QUẢN TRỊ KINH DOANH",
        )
        self.assertEqual(
            _clean_ocr_text_line("Đã đạl thành lích học lập loại Giỏi năm học 2024-2025"),
            "Đã đạt thành tích học tập loại Giỏi năm học 2024-2025",
        )
        self.assertEqual(_clean_ocr_text_line("QĐ số: 4746/QĐ-DHKT"), "QĐ số: 4746/QĐ-ĐHKT")
        self.assertEqual(_clean_ocr_text_line("4ÁNH TRĂNG CHO EM?"), '"ÁNH TRĂNG CHO EM"')
        self.assertEqual(_clean_ocr_text_line("UÁNH TRĂNG CHO EM?"), '"ÁNH TRĂNG CHO EM"')

    def test_vision_refusal_filter_rejects_no_image_responses(self):
        from src.unorouter_client import _is_vision_refusal_or_non_ocr

        self.assertTrue(_is_vision_refusal_or_non_ocr("Mình chưa thấy hình ảnh nào được đính kèm trong tin nhắn."))
        self.assertTrue(_is_vision_refusal_or_non_ocr("I cannot see any image attached to this message."))
        self.assertFalse(_is_vision_refusal_or_non_ocr("GIẤY CHỨNG NHẬN\nĐồng chí: Lê Trung Nhật\nChi đoàn: 49K30.2"))


class CompareEndpointSchemaTests(unittest.TestCase):
    def test_compare_request_defaults_to_tesseract_and_rapidocr_vietocr(self):
        image = Image.new("RGB", (100, 40), "white")
        ImageDraw.Draw(image).text((5, 5), "DUT", fill="black")
        buf = io.BytesIO()
        image.save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        req = OcrCompareRequest(fileBytesBase64=b64)
        self.assertEqual(req.engines, ["tesseract", "rapidocr_vietocr"])

    def test_extracts_vietnamese_uppercase_name_and_english_certificate_name_and_date(self):
        from src.ocr_extractor import OcrExtractorService

        vn_cert = (
            "MẠNG LƯỚI TÌNH NGUYỆN QUỐC GIA MIỀN NAM\n"
            "GIẤY CHỨNG NHẬN\n"
            "Chứng nhận Tình nguyện viên Online Mùa Hè Xanh\n"
            "NGUYỄN THỊ THÙY LINH\n"
            "TRƯỜNG ĐẠI HỌC KINH TẾ - ĐẠI HỌC ĐÀ NẴNG"
        )
        self.assertEqual(OcrExtractorService._extract_name(vn_cert), "NGUYỄN THỊ THÙY LINH")

        en_cert = (
            "CERTIFICATE of Participation\n"
            "This is to certify that\n"
            "Trần Đức Long\n"
            "has participated in the Da Nang Code League 2024\n"
            "08?Jun 2024"
        )
        self.assertEqual(OcrExtractorService._extract_name(en_cert), "Trần Đức Long")
        self.assertEqual(OcrExtractorService._extract_date(en_cert), "2024-06-08")


if __name__ == "__main__":
    unittest.main()
