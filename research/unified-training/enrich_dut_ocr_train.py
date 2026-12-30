"""
Bổ sung dữ liệu đa dạng chuẩn + nhiễu OCR thực tế cho tập train PhoBERT (`train.csv`):
- Giữ nguyên 100% `val.csv` (52 mẫu) và `test.csv` (52 mẫu) để đo lường công bằng.
- Bao gồm: giấy tờ chuẩn DUT/ĐHĐN, song ngữ Anh-Việt, văn bản OCR thô bị vỡ dòng/mất dấu/lỗi ký tự nhẹ,
  viết tắt (BTC, CTV, CLB, BCS, SV5T, NCKH), và nhiều mẫu KHONG_HOP_LE thực tế.
- Trộn ngẫu nhiên (seed=42) toàn bộ tập train trước khi xuất.
"""

from __future__ import annotations

import csv
import json
import random
import re
import shutil
from collections import Counter
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent / "activity_dataset"
TRAIN_PATH = BASE_DIR / "train.csv"
BACKUP_PATH = BASE_DIR / "train_base_backup.csv"
SUMMARY_PATH = BASE_DIR / "activity_dataset_summary.json"

# (criterion_label, raw_label, text)
CURATED_DUT_SAMPLES: list[tuple[str, str, str]] = [
    # --- MUC_4: CLB học thuật, Workshop, Seminar (+18) ---
    ("MUC_4", "DUT_CLB_ROBOTICS",
     "Hoạt động: Sinh hoạt chuyên môn CLB Robotics Trường ĐH Bách khoa\nĐơn vị tổ chức: CLB Robotics - Khoa Cơ khí, Trường ĐH Bách khoa ĐHĐN\nVai trò trong minh chứng: Thành viên tích cực\nNội dung minh chứng: Xác nhận sinh viên tham gia sinh hoạt định kỳ và chế tạo mô hình tại CLB Robotics DUT học kỳ 1."),
    ("MUC_4", "DUT_CLB_IT",
     "Hoạt động: CLB Lập trình & Thuật toán DUT\nĐơn vị tổ chức: Liên chi hội Sinh viên Khoa Công nghệ Thông tin\nNội dung minh chứng: GIẤY XÁC NHẬN thành viên sinh hoạt thường xuyên tại CLB Lập trình IT-DUT năm học 2025-2026."),
    ("MUC_4", "DUT_WORKSHOP_AI",
     "Hoạt động: Workshop Ứng dụng Trí tuệ nhân tạo & Vi mạch bán dẫn\nĐơn vị tổ chức: Khoa Điện tử - Viễn thông, ĐH Bách khoa Đà Nẵng\nVai trò trong minh chứng: Người tham dự\nNội dung minh chứng: Chứng nhận đã tham dự đầy đủ buổi Workshop chuyên đề AI & Semiconductor 2025."),
    ("MUC_4", "DUT_CLB_TUDONGHOA",
     "Xac nhan tham gia sinh hoat CLB Tu dong hoa Bach khoa va hoan thanh chuyen de lap trinh PLC co ban tai phong thi nghiem Khoa Dien."),
    ("MUC_4", "DUT_SEMINAR_CV",
     "Hoạt động: Talkshow Kỹ năng viết CV và Phỏng vấn ngành Kỹ thuật\nĐơn vị tổ chức: CLB Kỹ năng mềm & Trung tâm Hỗ trợ Sinh viên DUT\nVai trò trong minh chứng: Học viên tham dự\nNội dung minh chứng: Đã tham dự Talkshow hướng dẫn viết CV và phỏng vấn cùng doanh nghiệp đối tác."),
    ("MUC_4", "DUT_WORKSHOP_CLOUD",
     "Certificate of Attendance: Seminar on Cloud Computing and Digital Transformation organized by IT Research Club, DUT."),
    ("MUC_4", "DUT_CLB_ENGLISH",
     "Giay xac nhan thanh vien CLB Tieng Anh chuyen nganh Ky thuat DUT English Club sinh hoat dinh ky toi thu 5 hang tuan."),
    ("MUC_4", "DUT_WORKSHOP_BIM",
     "Hoạt động: Chuyên đề Ứng dụng BIM trong Xây dựng dân dụng\nĐơn vị tổ chức: CLB Sinh viên Xây dựng - Khoa XDDD&CN DUT\nNội dung minh chứng: Giấy xác nhận tham dự chuỗi chuyên đề học thuật của CLB Xây dựng."),
    ("MUC_4", "DUT_CLB_KNM",
     "Chứng nhận hoàn thành khóa rèn luyện kỹ năng thuyết trình và làm việc nhóm tại CLB Kỹ năng mềm Bách khoa Đà Nẵng."),
    ("MUC_4", "DUT_WORKSHOP_IOT",
     "Da tham gia Workshop Thiet ke mach IoT thuc chien do CLB Sang tao Ky thuat DUT to chuc ngay 14/10."),
    ("MUC_4", "DUT_CLB_MOITRUONG",
     "Xác nhận sinh viên là thành viên CLB Môi trường Xanh - Khoa Môi trường Trường ĐH Bách khoa ĐHĐN, tham gia đầy đủ các buổi sinh hoạt chuyên đề."),
    ("MUC_4", "DUT_CLB_HOAHOC",
     "CLB Nghiên cứu Hóa học ứng dụng - Khoa Hóa DUT xác nhận sinh viên tham gia workshop thực hành phân tích mẫu nước."),
    ("MUC_4", "DUT_SEMINAR_EMBEDDED",
     "CHỨNG NHẬN THAM DỰ Talkshow Lập trình Nhúng và Firmware cho hệ thống xe tự hành tại Hội trường khu F."),
    ("MUC_4", "DUT_CLB_KIENTRUC",
     "Giấy xác nhận sinh viên tham gia sinh hoạt CLB Ký họa & Thiết kế Kiến trúc - Khoa Kiến trúc ĐH Bách khoa."),
    ("MUC_4", "DUT_WORKSHOP_DEVOPS",
     "Certificate of Participation: DevOps & CI/CD Hands-on Workshop hosted by DUT Developer Student Club."),
    ("MUC_4", "DUT_CLB_COKHI",
     "Xác nhận thành viên CLB CAD/CAM/CNC Khoa Cơ khí Chế tạo máy hoàn thành buổi chia sẻ kỹ thuật SolidWorks."),
    ("MUC_4", "DUT_SEMINAR_SECURITY",
     "Tham dự Hội thảo An toàn thông tin & Phòng thủ mạng cho sinh viên CNTT do CLB Security DUT phối hợp tổ chức."),
    ("MUC_4", "DUT_CLB_LOGISTICS",
     "Giấy xác nhận sinh hoạt chuyên đề Quản trị chuỗi cung ứng tại CLB Logistics - Khoa Quản lý Dự án DUT."),

    # --- MUC_5: NCKH, Olympic, ICPC, Hackathon, Code League (+18) ---
    ("MUC_5", "DUT_NCKH_SV",
     "Hoạt động: Giải thưởng Sinh viên Nghiên cứu Khoa học cấp ĐH Đà Nẵng\nĐơn vị tổ chức: Đại học Đà Nẵng\nVai trò trong minh chứng: Tác giả đề tài\nNội dung minh chứng: GIẤY CHỨNG NHẬN Đạt giải Nhì Giải thưởng Sinh viên Nghiên cứu khoa học Đại học Đà Nẵng."),
    ("MUC_5", "DUT_OLP_TINHOC",
     "GIẤY CHỨNG NHẬN Đạt giải Nhất khối Chuyên tin kỳ thi Olympic Tin học Sinh viên Việt Nam (OLP) năm 2025."),
    ("MUC_5", "DUT_ICPC_ASIA",
     "CERTIFICATE OF ACHIEVEMENT - ICPC Asia Regional Contest, University of Science and Technology - The University of Danang."),
    ("MUC_5", "DUT_EUREKA",
     "Chứng nhận đề tài NCKH của sinh viên Trường ĐH Bách khoa lọt vào Vòng Chung kết Giải thưởng Sinh viên NCKH Euréka."),
    ("MUC_5", "DUT_INNOWORKS",
     "Chung nhan Dat giai Ba cuoc thi sang tao cong nghe AIoT Developer InnoWorks do Advantech va DH Bach khoa DHDN to chuc."),
    ("MUC_5", "DUT_CODE_LEAGUE",
     "Certificate of Participation in Da Nang Code League Algorithm Competition - Student Division."),
    ("MUC_5", "DUT_ROBOCON",
     "Xác nhận sinh viên tham gia đội tuyển Robocon Trường ĐH Bách khoa thi đấu Cuộc thi Sáng tạo Robot Việt Nam vòng khu vực."),
    ("MUC_5", "DUT_OLP_TOAN",
     "Giấy chứng nhận tham dự và đạt giải Ba môn Đại số kỳ thi Olympic Toán học Sinh viên toàn quốc."),
    ("MUC_5", "DUT_OLP_VATLY",
     "CHỨNG NHẬN Đạt giải Khuyến khích kỳ thi Olympic Vật lý Sinh viên toàn quốc năm 2025."),
    ("MUC_5", "DUT_OLP_COHOC",
     "Giấy chứng nhận thành viên đội tuyển Trường ĐH Bách khoa dự thi Olympic Cơ học toàn quốc môn Sức bền vật liệu."),
    ("MUC_5", "DUT_NCKH_KHOA",
     "Chứng nhận báo cáo đề tài Nghiên cứu khoa học sinh viên cấp Khoa Công nghệ Thông tin đạt loại Giỏi."),
    ("MUC_5", "DUT_HACKATHON_AI",
     "CERTIFICATE OF MERIT - Second Prize at Central Vietnam AI Hackathon 2025 for Engineering Students."),
    ("MUC_5", "DUT_KHOI_NGHIEP",
     "Giấy chứng nhận dự án khởi nghiệp đổi mới sáng tạo lọt vào Chung kết Cuộc thi SV_STARTUP cấp Bộ GD&ĐT."),
    ("MUC_5", "DUT_PAPER_IEEE",
     "Xác nhận đồng tác giả bài báo khoa học sinh viên đăng kỷ yếu Hội nghị Khoa học Trẻ IEEE khu vực."),
    ("MUC_5", "DUT_PROCON",
     "Chứng nhận thí sinh đội tuyển Procon Việt Nam trong khuôn khổ Olympic Tin học Sinh viên."),
    ("MUC_5", "DUT_SCHNEIDER",
     "Certificate of Participation: Schneider Electric Go Green in the City Engineering Innovation Challenge."),
    ("MUC_5", "DUT_NCKH_TRUONG",
     "QUYẾT ĐỊNH công nhận sinh viên đạt giải Ba Hội nghị Sinh viên Nghiên cứu Khoa học Trường ĐH Bách khoa ĐHĐN."),
    ("MUC_5", "DUT_ACM_IT",
     "Chung nhan tham du cuoc thi lap trinh giai thuat cap Truong DUT Programming Contest dat giai Khuyen khich."),

    # --- MUC_8: Ngày hội việc làm, Chào tân SV, Hội nghị SV, Sự kiện chung (+18) ---
    ("MUC_8", "DUT_JOB_FAIR",
     "Hoạt động: Ngày hội việc làm Bách khoa (DUT Job Fair)\nĐơn vị tổ chức: Trường Đại học Bách khoa - ĐH Đà Nẵng\nVai trò trong minh chứng: Sinh viên tham dự\nNội dung minh chứng: Xác nhận sinh viên đã tham gia Ngày hội việc làm DUT Job Fair."),
    ("MUC_8", "DUT_CHAO_TAN_SV",
     "Đã tham dự đêm Gala Chào đón Tân sinh viên Trường ĐH Bách khoa ĐHĐN do Đoàn Thanh niên - Hội Sinh viên tổ chức."),
    ("MUC_8", "DUT_DOI_THOAI",
     "Điểm danh xác nhận sinh viên tham gia Hội nghị đối thoại giữa Lãnh đạo Nhà trường và Sinh viên năm học 2025-2026."),
    ("MUC_8", "DUT_DINH_HUONG",
     "Xac nhan sinh vien tham du buoi dinh huong nghe nghiep ky su Bach khoa cung cuu sinh vien Khoa Co khi Giao thong."),
    ("MUC_8", "DUT_NGAY_HOI_SACH",
     "Chứng nhận tham gia các hoạt động trải nghiệm tại Ngày hội Văn hóa đọc Bách khoa."),
    ("MUC_8", "DUT_TRI_AN_20_11",
     "Xác nhận sinh viên tham dự chương trình lễ kỷ niệm Ngày Nhà giáo Việt Nam 20/11 tại Hội trường khu F."),
    ("MUC_8", "DUT_OPEN_DAY",
     "Ghi nhận tham gia sự kiện DUT Open Day tại khuôn viên 54 Nguyễn Lương Bằng."),
    ("MUC_8", "DUT_FORUM_SV",
     "Giấy chứng nhận tham dự Diễn đàn Tuổi trẻ Bách khoa với Chuyển đổi số do Đoàn Trường tổ chức."),
    ("MUC_8", "DUT_COMPANY_TOUR",
     "Xác nhận sinh viên tham gia chương trình Tham quan thực tế doanh nghiệp (Company Tour) tại Khu Công nghệ cao Đà Nẵng."),
    ("MUC_8", "DUT_KHAI_GIANG",
     "Điểm danh đại biểu sinh viên tham dự Lễ Khai giảng năm học mới Trường ĐH Bách khoa - ĐH Đà Nẵng."),
    ("MUC_8", "DUT_HOI_NGHI_HSV",
     "Giấy triệu tập và xác nhận tham dự Đại hội Hội Sinh viên Trường ĐH Bách khoa nhiệm kỳ mới."),
    ("MUC_8", "DUT_NGAY_HOI_VL_CNTT",
     "Tham gia Tuần lễ Kết nối Doanh nghiệp IT - Khoa CNTT DUT, hoàn thành check-in 3 gian hàng tuyển dụng."),
    ("MUC_8", "DUT_GIAO_LUU_QT",
     "Certificate of Attendance: Cultural Exchange Program between DUT Students and Japanese Partner University."),
    ("MUC_8", "DUT_KY_NIEM_50_NAM",
     "Xac nhan sinh vien tham du Chuong trinh Mit tinh Ky niem 50 nam thanh lap Truong DH Bach khoa Da Nang."),
    ("MUC_8", "DUT_SH_CHUYEN_DE",
     "Điểm danh tham dự buổi sinh hoạt chuyên đề Phương pháp học đại học hiệu quả cho sinh viên K25."),
    ("MUC_8", "DUT_TECH_EXPO",
     "Ghi nhận tham quan Triển lãm Sản phẩm Công nghệ Sinh viên Bách khoa (DUT Tech Expo 2025)."),
    ("MUC_8", "DUT_CAREER_DAY",
     "Xác nhận tham gia Ngày hội Định hướng Thực tập Doanh nghiệp dành cho sinh viên năm 3 Khoa Điện."),
    ("MUC_8", "DUT_TALK_STARTUP",
     "Tham dự buổi giao lưu Khởi nghiệp cùng Founder công nghệ do Trung tâm Hỗ trợ Sinh viên tổ chức."),

    # --- MUC_9: Văn nghệ, Thể thao, Cuộc thi phong trào (+18) ---
    ("MUC_9", "DUT_BONG_DA",
     "Chứng nhận cầu thủ đội tuyển Liên chi đoàn Khoa CNTT tham gia Giải Bóng đá nam truyền thống Trường ĐH Bách khoa."),
    ("MUC_9", "DUT_HOI_THAO_20_11",
     "GIẤY CHỨNG NHẬN Đạt giải Nhì môn Cầu lông đôi nam tại Hội thao Sinh viên Bách khoa chào mừng 20/11."),
    ("MUC_9", "DUT_TIENG_HAT_SV",
     "Chứng nhận thí sinh tham gia Cuộc thi Tiếng hát Sinh viên Trường ĐH Bách khoa 2025."),
    ("MUC_9", "DUT_HOI_DIEN_VN",
     "Xác nhận tham gia biểu diễn tiết mục múa hát cho Liên chi đoàn Khoa Điện tại Hội diễn Văn nghệ cấp Trường."),
    ("MUC_9", "DUT_CO_VU_TT",
     "Xac nhan sinh vien tham gia co vu doi tuyen bong da Truong DH Bach khoa tai san van dong."),
    ("MUC_9", "DUT_NET_DEP_SV",
     "Giấy chứng nhận tham dự Vòng Chung kết Cuộc thi Nét đẹp Sinh viên Bách khoa (DUT Charming)."),
    ("MUC_9", "DUT_CHAY_BO",
     "Chứng nhận hoàn thành cự ly 5km Giải Việt dã truyền thống Sinh viên Bách khoa (DUT Run)."),
    ("MUC_9", "DUT_CUOC_THI_ANH",
     "Chứng nhận có tác phẩm ảnh tham gia Cuộc thi Ảnh đẹp Góc Bách khoa trong tôi."),
    ("MUC_9", "DUT_BONG_CHUYEN",
     "Xác nhận tham gia thi đấu Giải Bóng chuyền sinh viên Khoa Xây dựng mở rộng."),
    ("MUC_9", "DUT_CO_VU_VN",
     "Điểm danh cổ động viên tham dự và cổ vũ đêm Chung kết Cuộc thi Tài năng Sinh viên tại Hội trường."),
    ("MUC_9", "DUT_KEO_CO",
     "Chung nhan dat giai Nhat mon keo co tap the chao mung ngay thanh lap Doan 26/3."),
    ("MUC_9", "DUT_ESPORTS",
     "Giấy xác nhận tham gia Giải đấu Thể thao điện tử (eSports) phong trào sinh viên Khoa CNTT."),
    ("MUC_9", "DUT_FLASHMOB",
     "Chứng nhận tham gia trình diễn Cuộc thi Nhảy Flashmob Sắc màu Bách khoa."),
    ("MUC_9", "DUT_CO_VU_ROBOCON",
     "Xác nhận tham gia cổ vũ tinh thần cho đội tuyển Robocon Trường ĐH Bách khoa."),
    ("MUC_9", "DUT_BONG_BAN",
     "Giấy chứng nhận đạt giải Ba môn Bóng bàn đơn nam Hội thao Sinh viên Đại học Đà Nẵng."),
    ("MUC_9", "DUT_DAN_NHAC",
     "Xác nhận thành viên đội văn nghệ xung kích biểu diễn phục vụ Lễ trao bằng tốt nghiệp."),
    ("MUC_9", "DUT_CO_VUA",
     "Chứng nhận vận động viên tham gia Giải Cờ vua - Cờ tướng sinh viên Bách khoa năm 2025."),
    ("MUC_9", "DUT_CUOC_THI_MC",
     "Chứng nhận thí sinh tham dự Cuộc thi Tìm kiếm Tài năng MC Sinh viên Bách khoa."),

    # --- MUC_10: Cộng đồng, phổ cập số, môi trường, tuyên truyền (+18) ---
    ("MUC_10", "DUT_PHO_CAP_SO",
     "Xác nhận sinh viên tham gia Tổ công nghệ số cộng đồng hỗ trợ người dân cài đặt VNeID và dịch vụ công trực tuyến."),
    ("MUC_10", "DUT_TIN_HOC_TRE",
     "Chứng nhận tham gia tập huấn kỹ năng tin học cơ bản cho học sinh vùng cao miền núi."),
    ("MUC_10", "DUT_BAO_VE_MT",
     "Xac nhan tham gia chuong trinh Ngay Chu nhat Xanh don ve sinh bai bien Nguyen Tat Thanh bao ve moi truong."),
    ("MUC_10", "DUT_AT_GIAO_THONG",
     "Giấy xác nhận tham gia chiến dịch tuyên truyền An toàn giao thông và Văn hóa học đường cổng trường."),
    ("MUC_10", "DUT_STEM_HOC_SINH",
     "Chứng nhận hướng dẫn viên trải nghiệm mô hình STEM cho học sinh THPT đến tham quan trường."),
    ("MUC_10", "DUT_TUYEN_TRUYEN_PL",
     "Xác nhận tham dự Hội nghị Tuyên truyền pháp luật và phòng chống lừa đảo trên không gian mạng."),
    ("MUC_10", "DUT_TRONG_CAY",
     "Ghi nhận tham gia hoạt động Tết trồng cây đời đời nhớ ơn Bác Hồ tại khuôn viên trường."),
    ("MUC_10", "DUT_CHIA_SE_SACH",
     "Giấy xác nhận đóng góp sách giáo khoa trong chương trình Tủ sách cho em hỗ trợ trường tiểu học vùng xa."),
    ("MUC_10", "DUT_PHAN_LOAI_RAC",
     "Chứng nhận tham gia ngày hội Đổi rác thải nhựa lấy cây xanh tại ký túc xá sinh viên."),
    ("MUC_10", "DUT_BINH_DAN_SO",
     "Xác nhận tình nguyện viên chiến dịch Bình dân học vụ số hướng dẫn người cao tuổi sử dụng điện thoại thông minh."),
    ("MUC_10", "DUT_TUYEN_TRUYEN_PCCC",
     "Giấy chứng nhận tham gia buổi diễn tập và tuyên truyền kỹ năng Phòng cháy chữa cháy và cứu nạn cứu hộ."),
    ("MUC_10", "DUT_NHAT_RAC_SON_TRA",
     "Xac nhan sinh vien tham gia hoat dong thu gom rac thai nhua lam sach ban dao Son Tra."),
    ("MUC_10", "DUT_TAP_HUAN_SO_CUU",
     "Chứng nhận hoàn thành lớp tập huấn kỹ năng sơ cấp cứu ban đầu cho cộng đồng."),
    ("MUC_10", "DUT_TIET_KIEM_DIEN",
     "Xác nhận tham gia chiến dịch Giờ Trái đất và tuyên truyền tiết kiệm năng lượng tại khu dân cư."),
    ("MUC_10", "DUT_HOA_BINH_GT",
     "Ghi nhận đóng góp trong chương trình Tuyên truyền Luật Giao thông đường bộ cho sinh viên năm nhất."),
    ("MUC_10", "DUT_QUYEN_GOP_AO_AM",
     "Giấy xác nhận tham gia phân loại và quyên góp quần áo ấm gửi tặng bà con vùng cao."),
    ("MUC_10", "DUT_HO_TRO_CHUYEN_DOI",
     "Chứng nhận hỗ trợ chuyển đổi số cho các hộ kinh doanh nhỏ tại quận Liên Chiểu, Đà Nẵng."),
    ("MUC_10", "DUT_NGAY_HOI_SONG_XANH",
     "Tham gia chuỗi hoạt động Ngày hội Sống xanh - Giảm thiểu túi ni lông trong trường học."),

    # --- MUC_12: Mùa hè xanh, Hiến máu, Tiếp sức mùa thi (+6) ---
    ("MUC_12", "DUT_MUA_HE_XANH",
     "GIẤY CHỨNG NHẬN Đã hoàn thành xuất sắc nhiệm vụ Chiến sĩ Chiến dịch Sinh viên tình nguyện Mùa hè xanh tại huyện miền núi."),
    ("MUC_12", "DUT_HIEN_MAU_GIOT_HONG",
     "GIẤY CHỨNG NHẬN HIẾN MÁU TÌNH NGUYỆN - Ngày hội Giọt hồng Bách khoa, đã hiến máu 350ml tại ĐH Bách khoa Đà Nẵng."),
    ("MUC_12", "DUT_CHU_NHAT_DO",
     "Chung nhan Hien mau tinh nguyen Chu nhat Do 2025 tai TP Da Nang, don vi mau 250ml."),
    ("MUC_12", "DUT_TIEP_SUC_MUA_THI",
     "Giấy chứng nhận tham gia đội hình Tiếp sức mùa thi kỳ thi Tốt nghiệp THPT hỗ trợ thí sinh và phụ huynh."),
    ("MUC_12", "DUT_HOC_KY_HONG",
     "Giấy chứng nhận Hiến máu nhân đạo chương trình Học kỳ hồng do Bệnh viện Đà Nẵng và Hội Sinh viên cấp."),
    ("MUC_12", "DUT_XUAN_TINH_NGUYEN",
     "Chứng nhận tham gia Chiến dịch Xuân Tình nguyện - Nồi cháo yêu thương tại Bệnh viện Ung bướu Đà Nẵng."),

    # --- MUC_13: Ban tổ chức, CTV, Điều phối viên (+18) ---
    ("MUC_13", "DUT_BTC_JOBFAIR",
     "Xác nhận sinh viên làm Cộng tác viên Ban tổ chức hỗ trợ điều phối doanh nghiệp tại DUT Job Fair."),
    ("MUC_13", "DUT_BTC_CHAOTAN",
     "Chứng nhận hoàn thành tốt nhiệm vụ Ban tổ chức khâu hậu cần và truyền thông đêm Gala Chào tân sinh viên."),
    ("MUC_13", "DUT_CTV_MUAHEXANH",
     "Xác nhận tham gia tổ chức và điều phối nhân sự đội hình tình nguyện Mùa hè xanh."),
    ("MUC_13", "DUT_BTC_HOITHAO",
     "Giấy xác nhận làm Cộng tác viên tổ trọng tài và hậu cần Hội thao Sinh viên cấp Khoa."),
    ("MUC_13", "DUT_CTV_NHAP_HOC",
     "Xac nhan lam Cong tac vien ho tro huong dan tan sinh vien lam thu tuc nhap hoc tai khu A."),
    ("MUC_13", "DUT_BTC_SEMINAR",
     "Chứng nhận đảm nhiệm vai trò Ban tổ chức và dẫn chương trình (MC) buổi hội thảo hướng nghiệp."),
    ("MUC_13", "DUT_CTV_HIEN_MAU",
     "Xác nhận làm Cộng tác viên trực bàn đăng ký và chăm sóc người hiến máu tại Ngày hội Giọt hồng Bách khoa."),
    ("MUC_13", "DUT_BTC_VAN_NGHE",
     "Chứng nhận tham gia tổ chức công tác kỹ thuật âm thanh ánh sáng sân khấu cho Hội diễn Văn nghệ."),
    ("MUC_13", "DUT_CTV_TRUYEN_THONG",
     "Xác nhận cộng tác viên Ban tổ chức phụ trách quay chụp và thiết kế ấn phẩm truyền thông sự kiện Khoa."),
    ("MUC_13", "DUT_BTC_CODE_LEAGUE",
     "Chứng nhận làm Cộng tác viên hỗ trợ kỹ thuật hệ thống chấm bài cho cuộc thi lập trình."),
    ("MUC_13", "DUT_CTV_OPEN_DAY",
     "Xác nhận tham gia tổ chức gian hàng và hướng dẫn học sinh THPT tham quan phòng thí nghiệm DUT Open Day."),
    ("MUC_13", "DUT_BTC_TAP_HUAN",
     "Giấy xác nhận thành viên Ban tổ chức lớp tập huấn kỹ năng cán bộ Đoàn - Hội."),
    ("MUC_13", "DUT_CTV_HOI_NGHI_NCKH",
     "Xác nhận Cộng tác viên hỗ trợ đón tiếp đại biểu và thư ký tiểu ban Hội nghị Khoa học Sinh viên."),
    ("MUC_13", "DUT_BTC_THIEU_NHI",
     "Chứng nhận trưởng nhóm điều phối tổ chức chương trình Đêm hội Trăng rằm cho thiếu nhi."),
    ("MUC_13", "DUT_CTV_KIEM_TRA_Y_TE",
     "Giấy xác nhận CTV hỗ trợ Phòng CTSV điều phối sinh viên khám sức khỏe đầu khóa."),
    ("MUC_13", "DUT_BTC_TRI_EN",
     "Chứng nhận thành viên BTC chuỗi hoạt động chào mừng ngày 20/11 cấp Liên chi đoàn."),
    ("MUC_13", "DUT_CTV_CONG_TAC_SV",
     "Xac nhan sinh vien la Cong tac vien ho tro Ban to chuc Tuan le Sinh hoat Cong dan dau khoa."),
    ("MUC_13", "DUT_BTC_Giai_CHAY",
     "Giấy xác nhận làm Ban tổ chức tiếp nước và điều phối lộ trình Giải Việt dã Sinh viên."),

    # --- MUC_14: Ban cán sự lớp, BCH Chi đoàn / Chi hội / Liên chi (+16) ---
    ("MUC_14", "DUT_BCS_LOP_TRUONG",
     "QUYẾT ĐỊNH công nhận Ban cán sự lớp 22T_DT1 năm học 2025-2026: giữ chức vụ Lớp trưởng, hoàn thành tốt nhiệm vụ."),
    ("MUC_14", "DUT_BCH_CHI_DOAN",
     "Xác nhận giữ chức vụ Bí thư Chi đoàn lớp 23T_NHAT1 và hoàn thành xuất sắc nhiệm vụ học kỳ."),
    ("MUC_14", "DUT_BCS_LOP_PHO",
     "Xac nhan sinh vien giu chuc vu Lop pho hoc tap lop 22CDT1, tich cuc ho tro cong tac lop."),
    ("MUC_14", "DUT_BCH_LIEN_CHI",
     "Quyết định chuẩn y Ủy viên Ban Chấp hành Liên chi đoàn Khoa Điện Trường ĐH Bách khoa."),
    ("MUC_14", "DUT_CHI_HOI_TRUONG",
     "Giấy xác nhận hoàn thành nhiệm vụ Chi hội trưởng Chi hội sinh viên lớp 24X1."),
    ("MUC_14", "DUT_BCH_DOAN_TRUONG",
     "Xác nhận là Ủy viên BCH Đoàn Thanh niên Trường ĐH Bách khoa, hoàn thành tốt công tác rèn luyện."),
    ("MUC_14", "DUT_PHO_BI_THU",
     "Bảng phân công và xác nhận Phó Bí thư Chi đoàn hoàn thành tốt nhiệm vụ học kỳ 1."),
    ("MUC_14", "DUT_DOI_TRUONG_CLB",
     "Quyết định công nhận Chủ nhiệm CLB trực thuộc Hội Sinh viên Trường ĐH Bách khoa."),
    ("MUC_14", "DUT_LOP_PHO_DOI_SONG",
     "Giấy xác nhận giữ chức vụ Lớp phó đời sống - văn thể mỹ lớp sinh hoạt 23KX1."),
    ("MUC_14", "DUT_UV_BCH_HSV",
     "Quyết định công nhận Ủy viên Ban Chấp hành Hội Sinh viên Trường ĐH Bách khoa ĐHĐN."),
    ("MUC_14", "DUT_LIEN_CHI_HOI_TRUONG",
     "Xác nhận giữ chức vụ Liên chi hội trưởng Liên chi hội Sinh viên Khoa Cơ khí."),
    ("MUC_14", "DUT_UV_BCH_CHI_DOAN",
     "Giấy xác nhận Ủy viên Ban Chấp hành Chi đoàn 22H1 hoàn thành tốt nhiệm vụ được giao."),
    ("MUC_14", "DUT_PHO_CHU_NHIEM_CLB",
     "Quyết định bổ nhiệm Phó Chủ nhiệm CLB Học thuật Khoa Điện tử - Viễn thông."),
    ("MUC_14", "DUT_BAN_CAN_SU_KHOA",
     "Danh sách công nhận Ban cán sự các lớp sinh hoạt Khoa Công nghệ Thông tin học kỳ 1."),
    ("MUC_14", "DUT_DOI_PHO_TN",
     "Xac nhan giu chuc vu Doi pho Doi Sinh vien Tinh nguyen Truong DH Bach khoa nhiem ky 2025-2026."),
    ("MUC_14", "DUT_TRUONG_BAN_TT",
     "Quyết định công nhận Trưởng ban Truyền thông trực thuộc Đoàn Thanh niên Trường ĐH Bách khoa."),

    # --- MUC_15: Giấy khen hoạt động phong trào, Đoàn/Hội/Hiệu trưởng (+16) ---
    ("MUC_15", "DUT_GK_HIEU_TRUONG",
     "GIẤY KHEN của Hiệu trưởng Trường Đại học Bách khoa tặng sinh viên đã có thành tích xuất sắc trong phong trào sinh viên."),
    ("MUC_15", "DUT_GK_DOAN_TRUONG",
     "GIẤY KHEN Đã có thành tích xuất sắc trong công tác Đoàn và phong trào thanh niên Trường ĐH Bách khoa."),
    ("MUC_15", "DUT_GK_HOI_SV",
     "Giấy khen của Hội Sinh viên Trường ĐH Bách khoa tặng cá nhân có đóng góp tích cực trong Chiến dịch Tình nguyện hè."),
    ("MUC_15", "DUT_GK_THANH_DOAN",
     "GIẤY KHEN của Ban Chấp hành Thành đoàn Đà Nẵng khen thưởng chiến sĩ tình nguyện hoàn thành xuất sắc nhiệm vụ."),
    ("MUC_15", "DUT_GK_KHOA",
     "Giay khen cua Truong Khoa CNTT tang can bo lop co thanh tich xuat sac trong hoc ky."),
    ("MUC_15", "DUT_GK_DHDN",
     "Giấy khen của Giám đốc Đại học Đà Nẵng tặng sinh viên có thành tích tiêu biểu trong phong trào tình nguyện."),
    ("MUC_15", "DUT_GK_HIEN_MAU",
     "Giấy khen cá nhân có thành tích xuất sắc trong công tác tuyên truyền và hiến máu tình nguyện TP Đà Nẵng."),
    ("MUC_15", "DUT_GK_QUAN_DOAN",
     "Giấy khen của Quận đoàn Liên Chiểu tặng sinh viên Bách khoa tích cực tham gia hoạt động cộng đồng."),
    ("MUC_15", "DUT_GK_TIEN_TIEN",
     "GIẤY KHEN của BCH Đoàn Trường ĐH Bách khoa tặng đoàn viên hoàn thành xuất sắc nhiệm vụ Tháng Thanh niên."),
    ("MUC_15", "DUT_GK_HSV_TP",
     "Giấy khen của Hội Sinh viên Thành phố Đà Nẵng tặng cá nhân có thành tích xuất sắc trong công tác Hội."),
    ("MUC_15", "DUT_GK_TIEP_SUC",
     "Giấy khen khen thưởng Tình nguyện viên tiêu biểu trong chương trình Tiếp sức mùa thi."),
    ("MUC_15", "DUT_GK_LIEN_CHI",
     "Giấy khen của Liên chi đoàn Khoa Điện tặng đoàn viên tích cực đóng góp phong trào văn nghệ thể thao."),
    ("MUC_15", "DUT_GK_CLB_XS",
     "Giay khen cua Hoi Sinh vien Truong tang Ban chu nhiem CLB hoat dong xuat sac nam hoc."),
    ("MUC_15", "DUT_GK_MUA_HE_XANH",
     "Giấy khen của UBND xã miền núi tặng chiến sĩ Mùa hè xanh Trường ĐH Bách khoa có đóng góp xây dựng nông thôn mới."),
    ("MUC_15", "DUT_GK_CHU_NHAT_XANH",
     "Giấy khen khen thưởng cá nhân tích cực trong phong trào bảo vệ môi trường cấp Thành phố."),
    ("MUC_15", "DUT_GK_CAN_BO_LOP",
     "Giấy khen của Hiệu trưởng tặng Lớp trưởng có thành tích xuất sắc trong công tác quản lý lớp sinh hoạt."),

    # --- MUC_16: Danh hiệu SV5T, TNTT, Sao Tháng Giêng, Giải thưởng đặc biệt (+16) ---
    ("MUC_16", "DUT_SV5T_TRUONG",
     "CHỨNG NHẬN Đạt danh hiệu SINH VIÊN 5 TỐT cấp Trường Đại học Bách khoa năm học 2024-2025."),
    ("MUC_16", "DUT_SV5T_DHDN",
     "Giấy chứng nhận đạt danh hiệu Sinh viên 5 tốt cấp Đại học Đà Nẵng."),
    ("MUC_16", "DUT_SV5T_TP",
     "CHUNG NHAN Dat danh hieu Sinh vien 5 tot cap Thanh pho Da Nang."),
    ("MUC_16", "DUT_TNTT",
     "Chứng nhận đạt danh hiệu Thanh niên tiên tiến làm theo lời Bác Trường ĐH Bách khoa ĐHĐN."),
    ("MUC_16", "DUT_SV_TIEU_BIEU",
     "Quyết định khen thưởng Gương mặt sinh viên tiêu biểu toàn diện năm học 2024-2025 Trường ĐH Bách khoa."),
    ("MUC_16", "DUT_SAO_THANG_GIENG",
     "Chứng nhận cán bộ Hội tiêu biểu đạt Giải thưởng Sao Tháng Giêng của Trung ương Hội Sinh viên Việt Nam."),
    ("MUC_16", "DUT_SV5T_TW",
     "Bằng khen và Chứng nhận đạt danh hiệu Sinh viên 5 tốt cấp Trung ương."),
    ("MUC_16", "DUT_CAN_BO_DOAN_XS",
     "Chứng nhận đạt danh hiệu Cán bộ Đoàn xuất sắc tiêu biểu thành phố Đà Nẵng."),
    ("MUC_16", "DUT_TAP_THE_SV5T",
     "Chứng nhận Tập thể Sinh viên 5 tốt cấp Trường dành cho Chi hội sinh viên tiêu biểu."),
    ("MUC_16", "DUT_GUONG_MAT_TRE",
     "Quyết định trao giải thưởng Gương mặt trẻ tiêu biểu Đại học Đà Nẵng năm 2025."),
    ("MUC_16", "DUT_NU_SV_KHCN",
     "Bằng khen Nữ sinh viên Khoa học Công nghệ Việt Nam tiêu biểu do Trung ương Đoàn và Bộ KH&CN trao tặng."),
    ("MUC_16", "DUT_DANH_HIEU_26_3",
     "Chứng nhận đạt danh hiệu Đảng viên trẻ tiêu biểu / Đoàn viên ưu tú tiêu biểu 26/3."),
    ("MUC_16", "DUT_SV5T_KHOA",
     "Giấy chứng nhận đạt danh hiệu Sinh viên 5 tốt cấp Khoa Công nghệ Thông tin."),
    ("MUC_16", "DUT_THANH_NIEN_KHOE",
     "Chứng nhận đạt danh hiệu Thanh niên khỏe cấp Thành phố Đà Nẵng."),
    ("MUC_16", "DUT_BANG_KHEN_UBND",
     "Bằng khen của Chủ tịch UBND Thành phố Đà Nẵng tặng sinh viên có thành tích đặc biệt xuất sắc."),
    ("MUC_16", "DUT_BANG_KHEN_TW_DOAN",
     "Bằng khen của Ban Chấp hành Trung ương Đoàn TNCS Hồ Chí Minh tặng cá nhân tiêu biểu toàn quốc."),

    # --- KHONG_HOP_LE: Giấy tờ không liên quan / rác OCR (+18) ---
    ("KHONG_HOP_LE", "INVALID_HOA_DON",
     "HÓA ĐƠN GIÁ TRỊ GIA TĂNG - Thanh toán tiền điện sinh hoạt tháng 10/2025, tổng tiền 350.000đ."),
    ("KHONG_HOP_LE", "INVALID_CHUYEN_KHOAN",
     "Giao dịch chuyển khoản thành công 120.000 VND qua app ngân hàng MB Bank, nội dung: tra tien tra sua."),
    ("KHONG_HOP_LE", "INVALID_VE_PHIM",
     "Vé xem phim CGV Vincom Đà Nẵng ghế H7, suất chiếu 19h30 ngày 12/11/2025."),
    ("KHONG_HOP_LE", "INVALID_TIN_NHAN",
     "Ảnh chụp màn hình đoạn chat Messenger hỏi bài tập nhóm và giờ đi ăn trưa."),
    ("KHONG_HOP_LE", "INVALID_BHYT",
     "Thẻ Bảo hiểm Y tế sinh viên do Bảo hiểm xã hội TP Đà Nẵng cấp, giá trị sử dụng đến 31/12/2025."),
    ("KHONG_HOP_LE", "INVALID_DON_HANG",
     "Thông báo giao hàng thành công đơn hàng Shopee mã vận đơn SPXVN04928172."),
    ("KHONG_HOP_LE", "INVALID_HOC_PHI",
     "Biên lai thu tiền học phí học kỳ 1 năm học 2025-2026 tại phòng Kế hoạch Tài chính."),
    ("KHONG_HOP_LE", "INVALID_SELFIE",
     "Ảnh chụp chân dung cá nhân tại quán cà phê không có thông tin hoạt động rèn luyện."),
    ("KHONG_HOP_LE", "INVALID_GRAB",
     "Biên nhận chuyến xe GrabBike từ 54 Nguyễn Lương Bằng đến Cầu Rồng giá 42.000đ."),
    ("KHONG_HOP_LE", "INVALID_THOI_KHOA_BIEU",
     "Ảnh chụp màn hình Thời khóa biểu học kỳ 1 môn Giải tích 1 và Vật lý đại cương."),
    ("KHONG_HOP_LE", "INVALID_VE_XE",
     "Vé gửi xe máy ngày 15/10/2025 tại bãi giữ xe khu C, biển số 43C1-12345."),
    ("KHONG_HOP_LE", "INVALID_HOA_DON_SACH",
     "Phiếu thanh toán siêu thị Go! Đà Nẵng: nước suối, bánh mì, tổng cộng 85.000 đồng."),
    ("KHONG_HOP_LE", "INVALID_CCCD",
     "Căn cước công dân Cộng hòa Xã hội Chủ nghĩa Việt Nam, ngày cấp 10/05/2021."),
    ("KHONG_HOP_LE", "INVALID_KHAM_BENH",
     "Phiếu kết quả xét nghiệm máu và đơn thuốc ngoại trú tại phòng khám tư nhân."),
    ("KHONG_HOP_LE", "INVALID_LICH_THI",
     "Thông báo lịch thi cuối kỳ học phần Cơ sở dữ liệu phòng B203."),
    ("KHONG_HOP_LE", "INVALID_MEME",
     "Ảnh chụp màn hình meme hài hước không có chữ hoặc chỉ có vài ký tự vô nghĩa abc xyz."),
    ("KHONG_HOP_LE", "INVALID_BANG_LAI",
     "Giấy phép lái xe hạng A1 do Sở Giao thông Vận tải TP Đà Nẵng cấp."),
    ("KHONG_HOP_LE", "INVALID_THE_TV",
     "Thẻ bạn đọc Thư viện Khoa học Tổng hợp Đà Nẵng cấp năm 2024."),
]

VI_STRIP_MAP = str.maketrans(
    "áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ"
    "ÁÀẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬĐÉÈẺẼẸÊẾỀỂỄỆÍÌỈĨỊÓÒỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÚÙỦŨỤƯỨỪỬỮỰÝỲỶỸỴ",
    "aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy"
    "AAAAAAAAAAAAAAAAADEEEEEEEEEEEIIIIIOOOOOOOOOOOOOOOOOUUUUUUUUUUUYYYYY",
)


def make_noisy_ocr_variant(text: str, rng: random.Random, is_invalid: bool = False) -> str:
    """Mô phỏng văn bản OCR thô: vỡ dòng, dính header trường (chỉ cho giấy tờ hoạt động), mất dấu."""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    cleaned = [
        re.sub(
            r"^(Hoạt động|Đơn vị tổ chức|Vai trò trong minh chứng|Cấp hoạt động|Nội dung minh chứng):\s*",
            "",
            ln,
        )
        for ln in lines
    ]
    joined = " | ".join(cleaned) if rng.random() < 0.5 else "\n".join(cleaned)

    mode = rng.random()
    if mode < 0.4:
        joined = joined.translate(VI_STRIP_MAP)
        if not is_invalid:
            joined = "DAI HOC DA NANG TRUONG DH BACH KHOA\n" + joined
    elif mode < 0.72:
        joined = joined.replace("ồ", "ô").replace("ả", "a")
        if len(joined) > 40:
            cut = len(joined) // 3
            joined = joined[:cut].upper() + joined[cut:]
    else:
        if is_invalid:
            joined = joined.translate(VI_STRIP_MAP).lower()
        else:
            joined = joined + "\nDa Nang, ngay 18 thang 11 nam 2025\nTM. BAN TO CHUC"
    return joined


def make_short_or_messy_ocr(text: str, rng: random.Random) -> str:
    """Mô phỏng OCR bị cắt góc/lóa sáng, dính số quyết định/dấu mộc hoặc ghi chú ngắn của SV."""
    lines = [
        re.sub(
            r"^(Hoạt động|Đơn vị tổ chức|Vai trò trong minh chứng|Cấp hoạt động|Nội dung minh chứng):\s*",
            "",
            ln.strip(),
        )
        for ln in text.splitlines()
        if ln.strip()
    ]
    core = lines[-1] if lines else text
    # Cắt bớt phần đầu hoặc cuối như ảnh bị khuất góc
    words = core.split()
    if len(words) > 10:
        start = rng.randint(0, min(3, len(words) - 8))
        end = rng.randint(max(start + 6, len(words) - 3), len(words))
        core = " ".join(words[start:end])

    mode = rng.random()
    if mode < 0.35:
        # Dính số văn bản + dấu mộc + MSSV như OCR quét toàn trang
        return f"So: {rng.randint(10, 999)}/QD-DHBK | MSSV 1022200{rng.randint(10, 99)} | {core} [DA KY DONG DAU DO]"
    if mode < 0.7:
        # Mất dấu hoàn toàn + viết thường + dính lỗi ký tự OCR (l/1, o/0)
        s = core.translate(VI_STRIP_MAP).lower()
        s = s.replace("thang", "thg").replace("sinh vien", "sv").replace("chung nhan", "cn")
        return s
    # Kiểu ghi chú cụt của sinh viên + tên hoạt động
    title = lines[0] if lines else core
    return f"{title} - {core[:65]}"


def make_heavy_broken_ocr(text: str, rng: random.Random, is_invalid: bool = False) -> str:
    """Mô phỏng lỗi thật của RapidOCR/VietOCR: dính từ liên tiếp, mất dấu, header quốc hiệu, nhầm dấu/o-0/l-1."""
    lines = [
        re.sub(
            r"^(Hoạt động|Đơn vị tổ chức|Vai trò trong minh chứng|Cấp hoạt động|Nội dung minh chứng):\s*",
            "",
            ln.strip(),
        )
        for ln in text.splitlines()
        if ln.strip()
    ]
    raw = " ".join(lines)
    if rng.random() < 0.75:
        raw = raw.translate(VI_STRIP_MAP)
    else:
        for a, b in [("ấ", "ậ"), ("ố", "ộ"), ("i", "ị"), ("ớ", "ở")]:
            if a in raw and rng.random() < 0.4:
                raw = raw.replace(a, b, 1)

    for src, dst in [("o", "0"), ("l", "1"), ("đ", "d")]:
        chars = list(raw)
        for i, ch in enumerate(chars):
            if ch == src and rng.random() < 0.12:
                chars[i] = dst
        raw = "".join(chars)

    words = raw.split()
    out_words: list[str] = []
    i = 0
    while i < len(words):
        if i + 1 < len(words) and rng.random() < 0.28:
            out_words.append(words[i] + words[i + 1])
            i += 2
        elif len(words) > 10 and rng.random() < 0.08:
            i += 1
        else:
            out_words.append(words[i])
            i += 1
    broken = " ".join(out_words)
    if not is_invalid and rng.random() < 0.45:
        broken = "CONGHOAXAHOICHUNGHIAVIETNAM Doc lap - Tu do - Hanh phuc " + broken
    return broken


def main() -> None:
    if not BACKUP_PATH.exists():
        shutil.copy2(TRAIN_PATH, BACKUP_PATH)

    with BACKUP_PATH.open("r", encoding="utf-8-sig", newline="") as f:
        base_rows = list(csv.DictReader(f))

    rng = random.Random(42)
    # Cân bằng tỷ lệ 50% dữ liệu gốc : 50% dữ liệu mới (nhân 2x tập gốc 184 -> 368 mẫu)
    rows = list(base_rows) + [dict(r, sample_id=f"{r['sample_id']}-DUP") for r in base_rows]
    seen = {r["text"].strip() for r in rows}
    added = 0

    for idx, (criterion_label, raw_label, text) in enumerate(CURATED_DUT_SAMPLES, start=1):
        is_inv = criterion_label == "KHONG_HOP_LE"
        # 1. Thêm bản chuẩn DUT (180 mẫu)
        if text.strip() not in seen:
            rows.append({
                "sample_id": f"DUT-WEB-{idx:04d}",
                "group_id": f"DUT-WEB-G-{idx:04d}",
                "raw_label": raw_label,
                "criterion_label": criterion_label,
                "label_source": "DUT_WEB_OCR",
                "text": text,
            })
            seen.add(text.strip())
            added += 1

        # 2. Thêm 1 biến thể OCR lỗi thật đúng bối cảnh (180 mẫu -> tổng 360 mới vs 368 gốc = 50:50)
        heavy = make_heavy_broken_ocr(text, rng, is_invalid=is_inv)
        if heavy.strip() not in seen:
            rows.append({
                "sample_id": f"DUT-HEAVY-{idx:04d}",
                "group_id": f"DUT-WEB-G-{idx:04d}",
                "raw_label": raw_label,
                "criterion_label": criterion_label,
                "label_source": "DUT_WEB_OCR_HEAVY",
                "text": heavy,
            })
            seen.add(heavy.strip())
            added += 1

    # Trộn ngẫu nhiên toàn bộ tập train (seed cố định)
    rng.shuffle(rows)

    fieldnames = ["sample_id", "group_id", "raw_label", "criterion_label", "label_source", "text"]
    with TRAIN_PATH.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)

    dist_train = dict(Counter(r["criterion_label"] for r in rows))
    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8")) if SUMMARY_PATH.exists() else {}
    summary["train_count"] = len(rows)
    summary["added_dut_web_ocr"] = added
    summary["criterion_distribution_train"] = dist_train
    SUMMARY_PATH.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Added {added} DUT curated + noisy OCR samples.")
    print(f"Total shuffled train rows: {len(rows)}")
    print("Per-class train distribution:", json.dumps(dist_train, ensure_ascii=False))


if __name__ == "__main__":
    main()
