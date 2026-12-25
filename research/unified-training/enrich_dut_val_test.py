"""
Bổ sung 88 mẫu hoạt động hoàn toàn mới (độc lập group_id với train.csv)
vào `val.csv` (+44 -> 96 mẫu) và `test.csv` (+44 -> 96 mẫu) để đạt chuẩn ~80/10/10.
Lưu bản gốc `val_base_backup.csv` và `test_base_backup.csv` trước khi ghi.
"""

from __future__ import annotations

import csv
import json
import random
import shutil
from collections import Counter
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent / "activity_dataset"
TRAIN_PATH = BASE_DIR / "train.csv"
VAL_PATH = BASE_DIR / "val.csv"
TEST_PATH = BASE_DIR / "test.csv"
VAL_BACKUP = BASE_DIR / "val_base_backup.csv"
TEST_BACKUP = BASE_DIR / "test_base_backup.csv"
SUMMARY_PATH = BASE_DIR / "activity_dataset_summary.json"

# 44 mẫu mới hoàn toàn cho VAL (4 mẫu x 11 lớp, khác hẳn tên hoạt động trong train/test)
VAL_NEW: list[tuple[str, str, str]] = [
    # MUC_4
    ("MUC_4", "VAL_CLB_1", "Xác nhận sinh viên tham gia sinh hoạt chuyên đề tại CLB Nhiếp ảnh Bách khoa (DUT Photography Club) học kỳ 2."),
    ("MUC_4", "VAL_CLB_2", "Hoạt động: Workshop Kỹ năng thiết kế mạch PCB đa lớp\nĐơn vị tổ chức: CLB Điện tử ứng dụng DUT\nNội dung minh chứng: Chứng nhận tham dự đầy đủ buổi thực hành."),
    ("MUC_4", "VAL_CLB_3", "Certificate of Attendance: UI/UX Product Design Seminar hosted by GDSC - DUT Chapter."),
    ("MUC_4", "VAL_CLB_4", "Giay xac nhan thanh vien sinh hoat dinh ky CLB Van hoa Doc Bach khoa Da Nang nam hoc 2025-2026."),
    # MUC_5
    ("MUC_5", "VAL_NCKH_1", "GIẤY CHỨNG NHẬN Đạt giải Nhì Cuộc thi Thiết kế Vi mạch bán dẫn khu vực miền Trung năm 2025."),
    ("MUC_5", "VAL_NCKH_2", "Certificate of Merit: Third Prize in ASEAN Student Science & Technology Innovation Contest."),
    ("MUC_5", "VAL_NCKH_3", "Quyết định công nhận đề tài Nghiên cứu khoa học sinh viên Khoa Cơ khí đạt giải Nhất cấp Khoa."),
    ("MUC_5", "VAL_NCKH_4", "Chung nhan thi sinh doi tuyen Olympic Hoa hoc Sinh vien toan quoc dat giai Ba."),
    # MUC_8
    ("MUC_8", "VAL_SK_1", "Xác nhận sinh viên tham dự Hội thảo Giới thiệu Chương trình Thực tập sinh Tài năng Bosch Vietnam tại ĐH Bách khoa."),
    ("MUC_8", "VAL_SK_2", "Điểm danh sinh viên tham gia Lễ Tốt nghiệp và Tri ân dành cho sinh viên khóa cuối tại Hội trường lớn."),
    ("MUC_8", "VAL_SK_3", "Ghi nhận tham dự Ngày hội Kết nối Doanh nghiệp Xây dựng & Kiến trúc (Construction Career Day DUT)."),
    ("MUC_8", "VAL_SK_4", "Xac nhan tham du buoi giao luu van hoa Viet - Han tai Truong DH Bach khoa Da Nang."),
    # MUC_9
    ("MUC_9", "VAL_VNTT_1", "Chứng nhận vận động viên đội tuyển Bóng rổ Khoa CNTT tham gia Giải Bóng rổ Sinh viên ĐH Đà Nẵng."),
    ("MUC_9", "VAL_VNTT_2", "GIẤY CHỨNG NHẬN Đạt giải Ba Cuộc thi Nhảy hiện đại Sinh viên các trường Đại học TP Đà Nẵng."),
    ("MUC_9", "VAL_VNTT_3", "Xác nhận tham gia biểu diễn hợp xướng trong Cuộc thi Giai điệu Tuổi hồng Bách khoa."),
    ("MUC_9", "VAL_VNTT_4", "Diem danh co dong vien tham gia co vu Giai Cau long truyen thong Sinh vien Bach khoa."),
    # MUC_10
    ("MUC_10", "VAL_CD_1", "Xác nhận sinh viên tham gia chiến dịch Khám bệnh và cấp phát thuốc miễn phí hỗ trợ người dân xã Hòa Bắc."),
    ("MUC_10", "VAL_CD_2", "Chứng nhận tình nguyện viên chương trình Hướng nghiệp và Tư vấn chọn ngành cho học sinh vùng sâu."),
    ("MUC_10", "VAL_CD_3", "Giấy xác nhận tham gia hoạt động Phân loại pin cũ và rác thải điện tử vì môi trường xanh."),
    ("MUC_10", "VAL_CD_4", "Xac nhan tham gia chuong trinh Tuyen truyen phong chong ma tuy hoc duong cho tan sinh vien."),
    # MUC_12
    ("MUC_12", "VAL_PVCĐ_1", "GIẤY CHỨNG NHẬN HIẾN MÁU TÌNH NGUYỆN 450ml tại Ngày hội Hành trình Đỏ thành phố Đà Nẵng."),
    ("MUC_12", "VAL_PVCĐ_2", "Chứng nhận Chiến sĩ đội hình tình nguyện Kỳ nghỉ hồng hỗ trợ sửa chữa điện dân dụng cho hộ nghèo."),
    ("MUC_12", "VAL_PVCĐ_3", "Giấy xác nhận tham gia Chiến dịch Tình nguyện Mùa đông biên giới tại huyện Tây Giang, Quảng Nam."),
    ("MUC_12", "VAL_PVCĐ_4", "Chung nhan hien mau nhan dao dot 2 nam 2025 tai Trung tam Huyet hoc Da Nang."),
    # MUC_13
    ("MUC_13", "VAL_BTC_1", "Xác nhận Cộng tác viên Ban tổ chức hỗ trợ điều phối âm thanh và ánh sáng Lễ Khai giảng."),
    ("MUC_13", "VAL_BTC_2", "Chứng nhận thành viên Ban tổ chức Cuộc thi Thiết kế Cầu thép sinh viên Khoa Xây dựng."),
    ("MUC_13", "VAL_BTC_3", "Giấy xác nhận làm Cộng tác viên tổ lễ tân đón tiếp doanh nghiệp tại Hội thảo Tuyển dụng Kỹ sư."),
    ("MUC_13", "VAL_BTC_4", "Xac nhan dieu phoi vien Ban to chuc Chuong trinh Ve nguon tham quan khu di tich."),
    # MUC_14
    ("MUC_14", "VAL_BCS_1", "Quyết định công nhận Lớp trưởng lớp sinh hoạt 24CDT2 Khoa Cơ khí hoàn thành tốt nhiệm vụ năm học."),
    ("MUC_14", "VAL_BCS_2", "Giấy xác nhận Bí thư Chi đoàn lớp 22X2 tích cực điều hành công tác đoàn viên học kỳ 1."),
    ("MUC_14", "VAL_BCS_3", "Quyết định chuẩn y Ủy viên BCH Liên chi hội Sinh viên Khoa Kiến trúc nhiệm kỳ 2025-2026."),
    ("MUC_14", "VAL_BCS_4", "Xac nhan giu chuc vu Lop pho Van the my lop 23H2 hoan thanh tot nhiem vu."),
    # MUC_15
    ("MUC_15", "VAL_GK_1", "GIẤY KHEN của Hiệu trưởng Trường ĐH Bách khoa tặng sinh viên có thành tích xuất sắc trong Chiến dịch Tình nguyện."),
    ("MUC_15", "VAL_GK_2", "Giấy khen của Đoàn Thanh niên Đại học Đà Nẵng tặng đoàn viên tiêu biểu trong công tác Đoàn."),
    ("MUC_15", "VAL_GK_3", "Giấy khen của Hội Sinh viên Trường tặng hội viên xuất sắc trong hoạt động hỗ trợ tân sinh viên."),
    ("MUC_15", "VAL_GK_4", "Giay khen cua Chu tich UBND phuong Hoa Khanh Bac tang sinh vien tich cuc tham gia giu gin trat tu do thi."),
    # MUC_16
    ("MUC_16", "VAL_DH_1", "CHỨNG NHẬN Đạt danh hiệu Sinh viên 5 tốt cấp Khoa Điện tử - Viễn thông năm học 2024-2025."),
    ("MUC_16", "VAL_DH_2", "Giấy chứng nhận đạt danh hiệu Thanh niên tiên tiến làm theo lời Bác cấp Đại học Đà Nẵng."),
    ("MUC_16", "VAL_DH_3", "Bằng khen của Bộ trưởng Bộ Giáo dục và Đào tạo tặng sinh viên đạt thành tích đặc biệt xuất sắc."),
    ("MUC_16", "VAL_DH_4", "Chung nhan dat giai thuong Can bo Hoi xuat sac tieu bieu cap Thanh pho Da Nang."),
    # KHONG_HOP_LE
    ("KHONG_HOP_LE", "VAL_INV_1", "Hóa đơn tiền internet VNPT tháng 11/2025 mã khách hàng DN019283, số tiền 220.000đ."),
    ("KHONG_HOP_LE", "VAL_INV_2", "Ảnh chụp màn hình kết quả trận đấu game Liên Quân Mobile không có thông tin hoạt động."),
    ("KHONG_HOP_LE", "VAL_INV_3", "Vé tàu hỏa tuyến Đà Nẵng - Huế ngày 20/10/2025 toa số 4 ghế 18."),
    ("KHONG_HOP_LE", "VAL_INV_4", "Biên lai đóng tiền quỹ lớp và tiền photo tài liệu môn học."),
]

# 44 mẫu mới hoàn toàn cho TEST (4 mẫu x 11 lớp, khác hẳn train và val)
TEST_NEW: list[tuple[str, str, str]] = [
    # MUC_4
    ("MUC_4", "TEST_CLB_1", "Giấy xác nhận sinh viên tham gia sinh hoạt chuyên môn tại CLB An toàn thông tin (DUT SecLab) học kỳ 1."),
    ("MUC_4", "TEST_CLB_2", "Hoạt động: Workshop Thực hành Docker & Kubernetes cho người mới\nĐơn vị tổ chức: CLB Phần mềm mã nguồn mở DUT\nNội dung minh chứng: Chứng nhận hoàn thành buổi thực hành."),
    ("MUC_4", "TEST_CLB_3", "Certificate of Participation: Embedded Linux & RTOS Technical Seminar organized by Electronics Club."),
    ("MUC_4", "TEST_CLB_4", "Xac nhan thanh vien CLB Ky thuat O to Khoa Co khi Giao thong tham gia buoi chia se cong nghe xe dien."),
    # MUC_5
    ("MUC_5", "TEST_NCKH_1", "GIẤY CHỨNG NHẬN Đạt giải Ba Cuộc thi Sáng tạo Khoa học Kỹ thuật dành cho Sinh viên miền Trung."),
    ("MUC_5", "TEST_NCKH_2", "Certificate of Achievement: Top 5 Finalist in Viettel Digital Talent Engineering Track 2025."),
    ("MUC_5", "TEST_NCKH_3", "Quyết định khen thưởng sinh viên có bài báo khoa học công bố trên Tạp chí Khoa học và Công nghệ ĐHĐN."),
    ("MUC_5", "TEST_NCKH_4", "Chung nhan tham du Vong Chung ket Quoc gia cuoc thi Lap trinh nhung RISC-V Challenge."),
    # MUC_8
    ("MUC_8", "TEST_SK_1", "Xác nhận sinh viên tham dự Buổi chia sẻ kinh nghiệm thực tập tại Tập đoàn FPT Software Đà Nẵng."),
    ("MUC_8", "TEST_SK_2", "Điểm danh sinh viên tham gia Chương trình Tọa đàm Đạo đức nghề nghiệp Kỹ sư xây dựng."),
    ("MUC_8", "TEST_SK_3", "Ghi nhận tham dự Tuần lễ Định hướng Sinh viên năm 2 Khoa Quản lý Dự án tại giảng đường H."),
    ("MUC_8", "TEST_SK_4", "Xac nhan tham du Ngay hoi Hien ke doi moi phuong phap hoc tap cho sinh vien Khoa Hoa."),
    # MUC_9
    ("MUC_9", "TEST_VNTT_1", "Chứng nhận vận động viên đội tuyển Bơi lội Trường ĐH Bách khoa dự Giải Bơi lội Sinh viên TP Đà Nẵng."),
    ("MUC_9", "TEST_VNTT_2", "GIẤY CHỨNG NHẬN Đạt giải Nhất Cuộc thi Sáng tác Video ngắn Tự hào sinh viên Bách khoa."),
    ("MUC_9", "TEST_VNTT_3", "Xác nhận tham gia biểu diễn Acoustic tại Đêm nhạc Gây quỹ Sinh viên vượt khó."),
    ("MUC_9", "TEST_VNTT_4", "Diem danh co dong vien tham gia co vu Giai Bong chuyen nam Truong DH Bach khoa."),
    # MUC_10
    ("MUC_10", "TEST_CD_1", "Xác nhận sinh viên tham gia đội hình Dạy học miễn phí cho trẻ em làng SOS Đà Nẵng."),
    ("MUC_10", "TEST_CD_2", "Chứng nhận tình nguyện viên tham gia Ngày hội Hiến tặng tóc và chia sẻ yêu thương cho bệnh nhân ung thư."),
    ("MUC_10", "TEST_CD_3", "Giấy xác nhận tham gia chiến dịch Thu gom và tái chế vỏ hộp sữa bảo vệ môi trường học đường."),
    ("MUC_10", "TEST_CD_4", "Xac nhan tham gia chuong trinh Huong dan nguoi cao tuoi phong tranh lua dao qua dien thoai."),
    # MUC_12
    ("MUC_12", "TEST_PVCĐ_1", "GIẤY CHỨNG NHẬN HIẾN MÁU TÌNH NGUYỆN 350ml tại Chương trình Chủ nhật Đỏ Đại học Đà Nẵng."),
    ("MUC_12", "TEST_PVCĐ_2", "Chứng nhận Chiến sĩ Tình nguyện Hoa Phượng Đỏ - Mùa hè xanh hỗ trợ chuyển đổi số nông thôn."),
    ("MUC_12", "TEST_PVCĐ_3", "Giấy xác nhận tham gia đội hình Thanh niên xung kích khắc phục hậu quả bão lũ tại Hòa Vang."),
    ("MUC_12", "TEST_PVCĐ_4", "Chung nhan tham gia chuong trinh Noi chao tinh thuong phat qua cho benh nhan ngheo."),
    # MUC_13
    ("MUC_13", "TEST_BTC_1", "Xác nhận Cộng tác viên Ban tổ chức hỗ trợ check-in QR code và phát tài liệu Hội thảo Khoa học Quốc tế."),
    ("MUC_13", "TEST_BTC_2", "Chứng nhận thành viên Ban tổ chức Giải chạy bộ vì cộng đồng Bách khoa 2025."),
    ("MUC_13", "TEST_BTC_3", "Giấy xác nhận làm Cộng tác viên kỹ thuật quay phim livestream Lễ Kỷ niệm thành lập Khoa."),
    ("MUC_13", "TEST_BTC_4", "Xac nhan dieu phoi vien Ban to chuc Chuong trinh Giao luu Sinh vien quoc te."),
    # MUC_14
    ("MUC_14", "TEST_BCS_1", "Quyết định công nhận Lớp trưởng lớp sinh hoạt 23KT1 Khoa Kiến trúc hoàn thành xuất sắc nhiệm vụ."),
    ("MUC_14", "TEST_BCS_2", "Giấy xác nhận Bí thư Chi đoàn lớp 24MT1 tích cực tổ chức sinh hoạt chi đoàn chủ điểm."),
    ("MUC_14", "TEST_BCS_3", "Quyết định chuẩn y Ủy viên BCH Hội Sinh viên Khoa Xây dựng Cầu đường nhiệm kỳ mới."),
    ("MUC_14", "TEST_BCS_4", "Xac nhan giu chuc vu Chi hoi pho Chi hoi sinh vien lop 22DT2 hoan thanh tot nhiem vu."),
    # MUC_15
    ("MUC_15", "TEST_GK_1", "GIẤY KHEN của Hiệu trưởng Trường ĐH Bách khoa tặng sinh viên có thành tích xuất sắc trong công tác Hội."),
    ("MUC_15", "TEST_GK_2", "Giấy khen của Thành đoàn Đà Nẵng tặng đoàn viên tiêu biểu trong Tháng Thanh niên tình nguyện."),
    ("MUC_15", "TEST_GK_3", "Giấy khen của Liên chi đoàn Khoa Cơ khí tặng sinh viên đạt thành tích xuất sắc phong trào thể thao."),
    ("MUC_15", "TEST_GK_4", "Giay khen cua Hoi Sinh vien TP Da Nang tang ca nhan co dong gop tich cuc trong Chien dich Tiep suc mua thi."),
    # MUC_16
    ("MUC_16", "TEST_DH_1", "CHỨNG NHẬN Đạt danh hiệu Sinh viên 5 tốt cấp Trường năm học 2025-2026."),
    ("MUC_16", "TEST_DH_2", "Giấy chứng nhận đạt danh hiệu Đảng viên trẻ tiêu biểu Trường ĐH Bách khoa ĐHĐN."),
    ("MUC_16", "TEST_DH_3", "Bằng khen của Trung ương Hội Sinh viên Việt Nam tặng cá nhân đạt thành tích đặc biệt xuất sắc."),
    ("MUC_16", "TEST_DH_4", "Chung nhan dat danh hieu Thanh nien tien tien lam theo loi Bac cap Thanh pho Da Nang."),
    # KHONG_HOP_LE
    ("KHONG_HOP_LE", "TEST_INV_1", "Hóa đơn mua nước uống Highlands Coffee Đà Nẵng ngày 03/11/2025 tổng tiền 65.000đ."),
    ("KHONG_HOP_LE", "TEST_INV_2", "Ảnh chụp màn hình lịch sử giao dịch ví MoMo nạp tiền điện thoại Viettel 50.000đ."),
    ("KHONG_HOP_LE", "TEST_INV_3", "Giấy chứng nhận đăng ký xe mô tô hai bánh do Công an quận Liên Chiểu cấp."),
    ("KHONG_HOP_LE", "TEST_INV_4", "Thông báo cước phí gửi hàng Giao Hàng Nhanh mã đơn GHN883712."),
]


def merge_split(
    backup_path: Path,
    target_path: Path,
    new_items: list[tuple[str, str, str]],
    prefix: str,
    train_texts: set[str],
) -> list[dict]:
    if not backup_path.exists():
        shutil.copy2(target_path, backup_path)
    with backup_path.open("r", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    seen = {r["text"].strip() for r in rows} | train_texts
    for idx, (label, raw_label, text) in enumerate(new_items, start=1):
        if text.strip() in seen:
            continue
        rows.append({
            "sample_id": f"{prefix}-{idx:04d}",
            "group_id": f"{prefix}-G-{idx:04d}",
            "raw_label": raw_label,
            "criterion_label": label,
            "label_source": "DUT_WEB_OCR_EVAL",
            "text": text,
        })
        seen.add(text.strip())
    random.Random(42).shuffle(rows)
    fieldnames = ["sample_id", "group_id", "raw_label", "criterion_label", "label_source", "text"]
    with target_path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return rows


def main() -> None:
    with TRAIN_PATH.open("r", encoding="utf-8-sig", newline="") as f:
        train_rows = list(csv.DictReader(f))
    train_texts = {r["text"].strip() for r in train_rows}

    val_rows = merge_split(VAL_BACKUP, VAL_PATH, VAL_NEW, "DUT-VAL", train_texts)
    val_texts = {r["text"].strip() for r in val_rows}
    test_rows = merge_split(TEST_BACKUP, TEST_PATH, TEST_NEW, "DUT-TEST", train_texts | val_texts)

    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8")) if SUMMARY_PATH.exists() else {}
    summary["train_count"] = len(train_rows)
    summary["val_count"] = len(val_rows)
    summary["test_count"] = len(test_rows)
    summary["total_labeled"] = len(train_rows) + len(val_rows) + len(test_rows)
    summary["criterion_distribution_val"] = dict(Counter(r["criterion_label"] for r in val_rows))
    summary["criterion_distribution_test"] = dict(Counter(r["criterion_label"] for r in test_rows))
    SUMMARY_PATH.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Split counts -> train: {len(train_rows)}, val: {len(val_rows)}, test: {len(test_rows)}, total: {summary['total_labeled']}")


if __name__ == "__main__":
    main()
