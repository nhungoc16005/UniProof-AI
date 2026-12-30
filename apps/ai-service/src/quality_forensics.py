# ==============================================================================
# LỚP 0, 1, 2, 6: TIẾP NHẬN, KIỂM TRA CHẤT LƯỢNG & PHÂN TÍCH GIAN LẬN ẢNH (FORENSICS)
# ==============================================================================

import io
import hashlib
import math
from typing import Tuple, List
from PIL import Image, ImageChops
import numpy as np

try:
    import cv2
except ImportError:
    cv2 = None

try:
    import imagehash
except ImportError:
    imagehash = None

from .config import settings
from .schemas import DocumentMarkCheckResult, QualityCheckResult, ForensicCheckResult


class QualityAndForensicsService:

    @staticmethod
    def inspect_quality(image_bytes: bytes) -> QualityCheckResult:
        """
        Lớp 0 & 1: Kiểm tra định dạng, kích thước, độ mờ nét (Laplacian blur), độ sáng.
        """
        # Kiểm tra dung lượng
        size_mb = len(image_bytes) / (1024 * 1024)
        if size_mb > 8.0:
            return QualityCheckResult(
                passed=False,
                blurScore=0.0,
                brightness=0.0,
                skewAngle=0.0,
                errorDetails=f"Dung lượng tệp {size_mb:.1f}MB vượt quá giới hạn 8MB quy định."
            )

        try:
            pil_image = Image.open(io.BytesIO(image_bytes))
            pil_image.verify()  # Kiểm tra tính toàn vẹn của tệp ảnh
            # Reopen sau verify vì verify đóng tệp
            pil_image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        except Exception as e:
            return QualityCheckResult(
                passed=False,
                blurScore=0.0,
                brightness=0.0,
                skewAngle=0.0,
                errorDetails=f"Định dạng tệp không hợp lệ hoặc bị hỏng: {str(e)}"
            )

        # Chuyển sang numpy array
        np_image = np.array(pil_image)
        
        # 1. Tính độ sáng trung bình (Brightness)
        brightness = float(np.mean(np_image))
        
        # 2. Tính độ mờ nét (Laplacian Blur Variance)
        blur_score = 150.0  # Fallback nếu cv2 chưa cài
        skew_angle = 0.0

        if cv2 is not None:
            gray = cv2.cvtColor(np_image, cv2.COLOR_RGB2GRAY)
            laplacian = cv2.Laplacian(gray, cv2.CV_64F)
            blur_score = float(laplacian.var())

            # Ước lượng góc nghiêng méo (Skew angle via MinAreaRect trên Canny edges)
            try:
                edges = cv2.Canny(gray, 50, 150, apertureSize=3)
                pts = np.argwhere(edges > 0)
                if len(pts) > 50:
                    rect = cv2.minAreaRect(pts)
                    raw_angle = float(rect[-1])
                    # OpenCV >= 4.5 trả góc trong (0, 90] (góc 90° là ảnh hoàn toàn thẳng, KHÔNG phải nghiêng 90°!).
                    # Quy chuẩn về góc lệch thực tế trong [-45, +45] so với trục ngang/dọc gần nhất.
                    if raw_angle > 45.0:
                        angle = raw_angle - 90.0
                    elif raw_angle < -45.0:
                        angle = -(90.0 + raw_angle)
                    else:
                        angle = -raw_angle
                    skew_angle = round(float(angle), 2)
            except Exception:
                skew_angle = 0.0

        # Đánh giá đạt chuẩn chất lượng
        is_too_dark = brightness < 35.0
        is_too_bright = brightness > 245.0
        is_too_blurry = blur_score < settings.BLUR_LAPLACIAN_THRESHOLD
        sharpness_score = min(
            100.0,
            blur_score / max(settings.BLUR_LAPLACIAN_THRESHOLD * 2, 1) * 100,
        )
        brightness_score = max(0.0, 100.0 - abs(brightness - 140.0) / 140.0 * 100)
        skew_score = max(0.0, 100.0 - min(abs(skew_angle), 45.0) / 45.0 * 100)
        quality_score = round(
            sharpness_score * 0.7 + brightness_score * 0.2 + skew_score * 0.1,
            1,
        )
        quality_passed = (
            not is_too_blurry
            and not is_too_dark
            and not is_too_bright
            and quality_score >= 70
        )

        if is_too_blurry or quality_score < 70:
            return QualityCheckResult(
                passed=quality_passed,
                blurScore=round(blur_score, 2),
                brightness=round(brightness, 2),
                skewAngle=skew_angle,
                qualityScore=quality_score,
                errorDetails=(
                    "Ảnh chưa đạt ngưỡng chất lượng 70/100. Vui lòng chụp lại rõ, đủ sáng và ít nghiêng hơn."
                    if quality_score < 70
                    else "Ảnh quá mờ nét, không thể đọc rõ thông tin. Vui lòng chụp lại rõ ràng hơn."
                )
            )

        if is_too_dark or is_too_bright:
            return QualityCheckResult(
                passed=False,
                blurScore=round(blur_score, 2),
                brightness=round(brightness, 2),
                skewAngle=skew_angle,
                qualityScore=quality_score,
                errorDetails="Ảnh quá tối hoặc bị lóa sáng quá mức. Vui lòng chụp lại với ánh sáng đều."
            )

        return QualityCheckResult(
            passed=True,
            blurScore=round(blur_score, 2),
            brightness=round(brightness, 2),
            skewAngle=skew_angle,
            qualityScore=quality_score,
            errorDetails=None
        )

    @staticmethod
    def inspect_document_marks(image_bytes: bytes) -> DocumentMarkCheckResult:
        if cv2 is None:
            return DocumentMarkCheckResult(
                signatureStatus="UNAVAILABLE",
                sealStatus="UNAVAILABLE",
                signatureEvidence="OpenCV chưa khả dụng; không phân tích được vùng chữ ký.",
                sealEvidence="OpenCV chưa khả dụng; không phân tích được vùng dấu.",
            )

        try:
            image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            rgb = np.array(image)
            height, width = rgb.shape[:2]
            hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
            # Đỏ mực dấu tiêu chuẩn (không nới lỏng để tránh nhận nhầm ảnh rác/áo đỏ/logo)
            lower_red = cv2.inRange(hsv, np.array([0, 60, 50]), np.array([13, 255, 255]))
            upper_red = cv2.inRange(hsv, np.array([162, 60, 50]), np.array([180, 255, 255]))
            red_mask = cv2.bitwise_or(lower_red, upper_red)

            # Nối khe hở nhỏ trên viền tròn (trường hợp nét chữ ký xanh đè cắt ngang vòng tròn)
            min_dim = min(width, height)
            kernel_size = max(5, min(19, int(round(min_dim * 0.014)) | 1))
            ellipse_kernel = cv2.getStructuringElement(
                cv2.MORPH_ELLIPSE, (kernel_size, kernel_size)
            )
            clustered_red = cv2.morphologyEx(red_mask, cv2.MORPH_CLOSE, ellipse_kernel)
            clustered_contours, _ = cv2.findContours(
                clustered_red, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
            )

            min_box_side = max(26, int(min_dim * 0.07) if height >= 400 else int(min_dim * 0.04))
            max_box_side = int(min_dim * 0.45)
            seal_found = False

            for contour in clustered_contours:
                bx, by, bw, bh = cv2.boundingRect(contour)
                if bw < min_box_side or bh < min_box_side:
                    continue
                if bw > max_box_side and bh > max_box_side and min_dim >= 400:
                    continue
                # Con dấu đóng thật không nằm ở dải header logo 35% trên cùng của giấy tờ
                # (tránh nhận nhầm huy hiệu Đoàn / logo tròn nhỏ ở đầu trang; vẫn cho phép ảnh crop cận dấu)
                center_y = by + bh / 2.0
                if height >= 400 and center_y < height * 0.35 and bh < height * 0.35:
                    continue
                aspect = bw / max(bh, 1)
                if not (0.74 <= aspect <= 1.35):
                    continue

                # 1) Độ tròn của bao lồi (hình tròn lý tưởng = 1.0)
                hull = cv2.convexHull(contour)
                hull_area = cv2.contourArea(hull)
                hull_perim = cv2.arcLength(hull, True)
                if hull_perim <= 0:
                    continue
                circularity = 4.0 * math.pi * hull_area / (hull_perim * hull_perim)
                if circularity < 0.72:
                    continue

                # 2) Con dấu rỗng ruột: mật độ pixel đỏ gốc nằm trong 5%..55%
                roi_red = red_mask[by:by + bh, bx:bx + bw]
                raw_red_pixels = int(np.count_nonzero(roi_red))
                density = raw_red_pixels / max(bw * bh, 1)
                if not (0.05 <= density <= 0.55):
                    continue

                # 3) Nền bên trong hộp con dấu phải là nền giấy sáng (loại sân khấu/áo/đồ vật đỏ)
                roi_hsv = hsv[by:by + bh, bx:bx + bw]
                non_red = roi_red == 0
                if np.count_nonzero(non_red) < bw * bh * 0.30:
                    continue
                bg_v = float(np.mean(roi_hsv[:, :, 2][non_red]))
                bg_s = float(np.mean(roi_hsv[:, :, 1][non_red]))
                if bg_v < 150 or bg_s > 55:
                    continue

                # 4) Vành ngoài vòng tròn phải phủ ít nhất 7/8 cung 45 độ quanh tâm
                cx, cy = bw / 2.0, bh / 2.0
                radius = min(bw, bh) / 2.0
                ys, xs = np.nonzero(roi_red)
                dist = np.sqrt((xs - cx) ** 2 + (ys - cy) ** 2)
                ring = (dist >= radius * 0.60) & (dist <= radius * 1.08)
                if np.count_nonzero(ring) < max(24, int(radius * 1.3)):
                    continue
                angles = (np.degrees(np.arctan2(ys[ring] - cy, xs[ring] - cx)) + 360.0) % 360.0
                sectors = set((angles // 45).astype(int).tolist())
                if len(sectors) >= 7:
                    seal_found = True
                    break

            gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
            signature_region = gray[int(height * 0.68):, :]
            edges = cv2.Canny(signature_region, 50, 150)
            lines = cv2.HoughLinesP(
                edges,
                rho=1,
                theta=np.pi / 180,
                threshold=18,
                minLineLength=max(24, int(width * 0.035)),
                maxLineGap=8,
            )
            flat_lines = [] if lines is None else np.asarray(lines).reshape(-1, 4)
            signature_lines = [
                coords
                for coords in flat_lines
                if abs(float(coords[3] - coords[1])) >= 2
                and abs(float(coords[3] - coords[1])) <= signature_region.shape[0] * 0.65
            ]
            signature_found = len(signature_lines) >= 3

            return DocumentMarkCheckResult(
                signatureStatus="PRESENT" if signature_found else "NOT_DETECTED",
                sealStatus="PRESENT" if seal_found else "NOT_DETECTED",
                signatureEvidence=(
                    "Có các nét mảnh giao nhau ở vùng cuối trang; đây chỉ là dấu hiệu hình ảnh, không xác thực chữ ký."
                    if signature_found
                    else "Không phát hiện cụm nét giống chữ ký ở vùng cuối trang; không thể kết luận chữ ký vắng mặt."
                ),
                sealEvidence=(
                    "Có cụm mực đỏ gần tròn; đây chỉ là dấu hiệu hình ảnh, không xác thực con dấu."
                    if seal_found
                    else "Không phát hiện cụm mực đỏ gần tròn; dấu màu khác hoặc dấu mờ có thể bị bỏ sót."
                ),
            )
        except (OSError, ValueError, cv2.error) as error:
            return DocumentMarkCheckResult(
                signatureStatus="UNAVAILABLE",
                sealStatus="UNAVAILABLE",
                signatureEvidence=f"Không phân tích được vùng chữ ký: {error}",
                sealEvidence=f"Không phân tích được vùng dấu: {error}",
            )

    @staticmethod
    def inspect_forensics(image_bytes: bytes) -> ForensicCheckResult:
        """
        Lớp 2 & 6: Băm SHA-256, pHash phát hiện chụp lại màn hình, ELA quét dán đè can thiệp số.
        """
        # 1. Băm SHA-256
        sha256_hash = hashlib.sha256(image_bytes).hexdigest()

        # 2. Perceptual Hash (pHash)
        phash_str = "0000000000000000"
        try:
            pil_image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            if imagehash is not None:
                phash_str = str(imagehash.phash(pil_image))
            else:
                # Basic fallback hash
                resized = pil_image.resize((8, 8), Image.Resampling.LANCZOS).convert("L")
                pixels = list(resized.tobytes())
                avg = sum(pixels) / len(pixels)
                bits = "".join(["1" if p > avg else "0" for p in pixels])
                phash_str = f"{int(bits, 2):016x}"
        except Exception:
            pass

        # 3. Error Level Analysis (ELA) phát hiện vùng ảnh bị chỉnh sửa ghép số / dán chữ
        ela_score, is_tampered, warnings = QualityAndForensicsService._run_ela(image_bytes)

        return ForensicCheckResult(
            sha256=sha256_hash,
            pHash=phash_str,
            elaAnomalyScore=round(ela_score, 3),
            isTampered=is_tampered,
            warnings=warnings
        )

    @staticmethod
    def _run_ela(image_bytes: bytes) -> Tuple[float, bool, List[str]]:
        """
        Error Level Analysis (ELA): Nén lại ảnh JPEG ở mức chất lượng 90%.
        Ảnh nguyên bản có độ sai khác nén đồng đều. Ảnh có vùng dán ghép số/chữ
        sẽ xuất hiện các đốm pixel sai khác cường độ cao bất thường.
        """
        warnings = []
        try:
            original = Image.open(io.BytesIO(image_bytes)).convert("RGB")
            buffer = io.BytesIO()
            original.save(buffer, "JPEG", quality=90)
            buffer.seek(0)
            resaved = Image.open(buffer)

            # Tính độ sai biệt giữa ảnh gốc và ảnh nén lại
            diff = ImageChops.difference(original, resaved)

            # Tính điểm bất thường ELA (chuẩn hóa về 0.0 - 1.0)
            diff_array = np.array(diff)
            high_diff_pixels = np.sum(diff_array > 30)
            total_pixels = diff_array.size
            ela_ratio = float(high_diff_pixels / total_pixels) if total_pixels > 0 else 0.0

            is_tampered = ela_ratio > settings.ELA_ANOMALY_THRESHOLD
            if is_tampered:
                warnings.append("Phát hiện vùng chữ/số có dấu hiệu dán đè hoặc can thiệp kỹ thuật số (ELA Anomaly).")

            return ela_ratio, is_tampered, warnings
        except Exception as e:
            return 0.0, False, [f"Lỗi trong quá trình quét ELA: {str(e)}"]

    @staticmethod
    def detect_synthetic_graphic(image_bytes: bytes) -> Tuple[bool, str | None]:
        """
        Phát hiện ảnh chứng nhận đồ họa phẳng tự vẽ bằng phần mềm (Paint/Word/script vector)
        thay vì bản chụp/scan giấy chứng nhận thật:
        1. Tỷ lệ các ô 8x8 phẳng tuyệt đối (std < 0.35) rất cao (>= 0.78) do đổ màu RGB thuần.
        2. Vùng mực đỏ con dấu (nếu có) là hình vẽ vector đơn sắc (độ lệch chuẩn kênh V/S cực thấp < 8.0),
           không có kết cấu hạt mực đóng trên giấy thật.
        """
        try:
            image = Image.open(io.BytesIO(image_bytes))
            # Kiểm tra thẻ EXIF / PNG Info phát hiện phần mềm đồ họa chỉnh sửa
            graphic_tools = ("canva", "photoshop", "illustrator", "figma", "mspaint", "paint.net", "gimp", "coreldraw")
            meta_strings: list[str] = []
            for k, v in (image.info or {}).items():
                if isinstance(v, (str, bytes)):
                    meta_strings.append(f"{k}:{v!s}".lower())
            try:
                exif = image.getexif()
                for tag_id in (305, 11, 270, 315):  # Software, ProcessingSoftware, ImageDescription, Artist
                    val = exif.get(tag_id)
                    if val:
                        meta_strings.append(str(val).lower())
            except Exception:
                pass
            combined_meta = " ".join(meta_strings)
            for tool in graphic_tools:
                if tool in combined_meta:
                    return True, f"Phát hiện metadata tệp được xuất từ phần mềm thiết kế đồ họa ({tool.upper()}); không phải ảnh chụp/scan gốc."

            rgb = np.array(image.convert("RGB"))
            height, width = rgb.shape[:2]
            if width < 800 or height < 550:
                return False, None

            gray = np.mean(rgb, axis=2)
            h_trim = (height // 8) * 8
            w_trim = (width // 8) * 8
            blocks = gray[:h_trim, :w_trim].reshape(h_trim // 8, 8, w_trim // 8, 8)
            block_stds = blocks.std(axis=(1, 3))
            flat_block_ratio = float(np.mean(block_stds < 0.35))

            if flat_block_ratio < 0.78:
                return False, None

            # Kiểm tra vùng mực đỏ của con dấu (seal) xem có phải nét vẽ vector đơn sắc không
            vector_seal = False
            if cv2 is not None:
                hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
                lower_red = cv2.inRange(hsv, np.array([0, 70, 40]), np.array([12, 255, 255]))
                upper_red = cv2.inRange(hsv, np.array([165, 70, 40]), np.array([180, 255, 255]))
                red_mask = cv2.bitwise_or(lower_red, upper_red)
                red_pixels = hsv[red_mask > 0]
                if len(red_pixels) > 150:
                    sat_std = float(np.std(red_pixels[:, 1]))
                    val_std = float(np.std(red_pixels[:, 2]))
                    if sat_std < 10.0 and val_std < 10.0:
                        vector_seal = True

            # Hoặc toàn bộ ảnh có nhiễu nền bằng 0 trên các ô phẳng
            zero_noise_ratio = float(np.mean(block_stds == 0.0))
            if vector_seal or zero_noise_ratio >= 0.72:
                reason = (
                    f"Phát hiện ảnh đồ họa phẳng tự tạo (tỷ lệ nền phẳng không nhiễu cảm biến {round(flat_block_ratio * 100)}%"
                    + (", con dấu là nét vẽ vector đơn sắc" if vector_seal else "")
                    + "); không phải ảnh chụp hoặc bản scan chứng nhận gốc."
                )
                return True, reason
            return False, None
        except Exception:
            return False, None
