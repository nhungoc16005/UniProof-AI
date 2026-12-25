"""Bổ sung 40 hard-examples vào train.csv cho các cặp ranh giới hay nhầm (MUC_9 vs MUC_5, MUC_12 vs MUC_10, MUC_13 vs MUC_4, MUC_4 vs MUC_5).

Không chạm vào val.csv, test.csv, test_base_backup.csv để bảo toàn đánh giá công bằng.
"""

from __future__ import annotations

import zipfile
from pathlib import Path
import pandas as pd

DATASET_DIR = Path(__file__).resolve().parent / "activity_dataset"
ZIP_PATH = Path(__file__).resolve().parent / "edupoint_phobert_dataset_1096.zip"

HARD_EXAMPLES: list[tuple[str, str, str]] = [
    # --- 16 mẫu MUC_9 (Văn hóa / Văn nghệ / Thể thao / Cuộc thi tài năng & sáng tạo nghệ thuật) ---
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Sinh viên Tài năng Thanh lịch - Miss & Mister Bách khoa 2025\nVai trò trong minh chứng: Thí sinh tham gia\nCấp hoạt động: Cấp Trường\nNội dung minh chứng: GIẤY CHỨNG NHẬN Đã tham gia và hoàn thành tốt phần thi tại Cuộc thi Sinh viên Tài năng Thanh lịch Miss & Mister Bách khoa 2025.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Tìm kiếm Tài năng Âm nhạc Sinh viên - DUT Got Talent\nVai trò trong minh chứng: Người tham gia biểu diễn\nNội dung minh chứng: Chứng nhận tham gia vòng Bán kết Cuộc thi Tìm kiếm Tài năng Âm nhạc Sinh viên DUT Got Talent.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "GIẤY CHỨNG NHẬN Đạt giải Nhì Cuộc thi Sáng tác Video ngắn 'Nét đẹp Giảng đường Bách khoa' do Đoàn Thanh niên trường tổ chức.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Nhảy hiện đại và Vũ điệu Sinh viên Đà Nẵng 2025\nVai trò trong minh chứng: Thành viên đội thi\nNội dung minh chứng: Xác nhận đạt giải Khuyến khích tại Cuộc thi Nhảy hiện đại Sinh viên Đà Nẵng 2025.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Ảnh nghệ thuật 'Khoảnh khắc Sinh viên Đà Nẵng'\nVai trò trong minh chứng: Tác giả dự thi\nNội dung minh chứng: Chứng nhận tác phẩm được chọn trưng bày triển lãm tại Cuộc thi Ảnh nghệ thuật Khoảnh khắc Sinh viên.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Thiết kế Poster và Clip Cổ động Văn hóa Đọc\nVai trò trong minh chứng: Thí sinh dự thi\nNội dung minh chứng: Đã tham gia Cuộc thi Sáng tác Video và Thiết kế Poster chào mừng Ngày hội Sách và Văn hóa Đọc.",
    ),
    (
        "MUC_9",
        "muc9_giao_luu_van_hoa",
        "Hoạt động: Ngày hội Giao lưu Văn hóa Quốc tế Sinh viên Việt - Nhật - Hàn 2025\nVai trò trong minh chứng: Người tham gia\nNội dung minh chứng: ĐÃ THAM GIA NGÀY HỘI GIAO LƯU VĂN HÓA QUỐC TẾ SINH VIÊN TẠI ĐÀ NẴNG.",
    ),
    (
        "MUC_9",
        "muc9_giao_luu_van_hoa",
        "Giấy xác nhận tham gia Đêm nhạc Hội diễn Văn nghệ Chào tân sinh viên K25 và Giao lưu văn hóa các vùng miền.",
    ),
    (
        "MUC_9",
        "muc9_the_thao",
        "Hoạt động: Giải Bóng đá Nam Sinh viên Khoa Công nghệ Thông tin mở rộng 2025\nVai trò trong minh chứng: Vận động viên thi đấu\nNội dung minh chứng: Chứng nhận đạt Huy chương Đồng Giải Bóng đá Nam Sinh viên cấp Khoa.",
    ),
    (
        "MUC_9",
        "muc9_the_thao",
        "GIẤY CHỨNG NHẬN Vận động viên tham gia Giải Cầu lông - Bóng bàn Truyền thống Sinh viên Đại học Đà Nẵng năm 2025.",
    ),
    (
        "MUC_9",
        "muc9_the_thao",
        "Hoạt động: Giải Thể thao Điện tử Sinh viên - BK eSports Championship\nVai trò trong minh chứng: Tuyển thủ tham gia\nNội dung minh chứng: Xác nhận tham gia thi đấu vòng Chung kết Giải Thể thao Điện tử Sinh viên BK eSports.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Chung nhan tham gia Cuoc thi Tieng hat Sinh vien Bach khoa va Dem giao luu Am nhac Acoustic 2025.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Duyên dáng Sinh viên và Tài năng Hùng biện Văn hóa\nVai trò trong minh chứng: Thí sinh tham gia\nNội dung minh chứng: Đã tham gia và có đóng góp tích cực trong Cuộc thi Duyên dáng Sinh viên năm 2025.",
    ),
    (
        "MUC_9",
        "muc9_the_thao",
        "Giay xac nhan tham gia Giai Chay Viet da Sinh vien Toan thanh Da Nang cu ly 5km nam 2025.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Liên hoan Tuyên truyền Ca khúc Cách mạng và Văn nghệ Quần chúng\nVai trò trong minh chứng: Diễn viên quần chúng\nNội dung minh chứng: Xác nhận tham gia biểu diễn tiết mục hợp ca tại Liên hoan Ca khúc Cách mạng cấp Trường.",
    ),
    (
        "MUC_9",
        "muc9_cuoc_thi_van_nghe_tai_nang",
        "Hoạt động: Cuộc thi Flashmob và Cheerleading Sinh viên Đại học Bách khoa\nVai trò trong minh chứng: Thành viên đội nhảy\nNội dung minh chứng: Đạt giải Ba Cuộc thi Flashmob chào mừng Ngày thành lập Đoàn 26/3.",
    ),

    # --- 8 mẫu MUC_12 (Phục vụ cộng đồng / Tình nguyện / Xung kích / Từ thiện / Hiến máu) ---
    (
        "MUC_12",
        "muc12_tinh_nguyen_xung_kich",
        "Giấy xác nhận tham gia Đội hình Thanh niên Xung kích hỗ trợ dọn dẹp, khắc phục hậu quả thiên tai bão lũ tại huyện Hòa Vang.",
    ),
    (
        "MUC_12",
        "muc12_tu_thien_cong_dong",
        "Chung nhan tham gia chuong trinh tinh nguyen Noi chao tinh thuong, phat qua cho benh nhan ngheo tai Benh vien Ung buou Da Nang.",
    ),
    (
        "MUC_12",
        "muc12_tinh_nguyen_xung_kich",
        "Hoạt động: Chiến dịch Thanh niên Tình nguyện Mùa hè xanh 2025\nVai trò trong minh chứng: Chiến sĩ tình nguyện\nNội dung minh chứng: Giấy chứng nhận hoàn thành xuất sắc nhiệm vụ Chiến dịch Mùa hè xanh tại xã miền núi.",
    ),
    (
        "MUC_12",
        "muc12_tinh_nguyen_xung_kich",
        "Hoạt động: Chương trình Tiếp sức Mùa thi 2025\nVai trò trong minh chứng: Tình nguyện viên\nNội dung minh chứng: Xác nhận đã tham gia đội hình Tiếp sức Mùa thi hỗ trợ thí sinh và phụ huynh tại điểm thi THPT.",
    ),
    (
        "MUC_12",
        "muc12_hien_mau_tu_thien",
        "Giấy chứng nhận Hiến máu tình nguyện - Ngày hội Chủ nhật Đỏ: Đã hiến máu toàn phần thể tích 350ml vì cộng đồng.",
    ),
    (
        "MUC_12",
        "muc12_tu_thien_cong_dong",
        "Hoạt động: Ngày hội Hiến tặng tóc và Gây quỹ Chia sẻ yêu thương cho Bệnh nhân Ung thư\nVai trò trong minh chứng: Tình nguyện viên phục vụ cộng đồng\nNội dung minh chứng: Chứng nhận tình nguyện viên tham gia hoạt động thiện nguyện hỗ trợ bệnh nhân nghèo.",
    ),
    (
        "MUC_12",
        "muc12_hien_mau_tu_thien",
        "Hoạt động: Giải chạy Cộng đồng Gây quỹ Thiện nguyện Vì Trẻ em Vùng cao\nVai trò trong minh chứng: Volunteer\nNội dung minh chứng: Successfully completed volunteer duties at Danang Charity Run supporting local community.",
    ),
    (
        "MUC_12",
        "muc12_tu_thien_cong_dong",
        "Xac nhan tham gia chuong trinh Trung thu cho em, tang qua va to chuc tro choi cho tre em kho khan.",
    ),

    # --- 6 mẫu MUC_10 (Tuyên truyền pháp luật / Phòng chống tội phạm, TNXH, lừa đảo, ATGT) ---
    (
        "MUC_10",
        "muc10_tuyen_truyen_lua_dao",
        "Xác nhận tham gia chương trình Tuyên truyền kỹ năng nhận diện và phòng tránh lừa đảo qua điện thoại, không gian mạng cho người dân và sinh viên.",
    ),
    (
        "MUC_10",
        "muc10_tuyen_truyen_ma_tuy",
        "Hoạt động: Hội nghị Tuyên truyền Phòng chống Ma túy và Tệ nạn Xã hội học đường 2025\nVai trò trong minh chứng: Sinh viên tham dự\nNội dung minh chứng: Đã tham gia buổi tuyên truyền phổ biến pháp luật phòng chống ma túy, thuốc lá điện tử.",
    ),
    (
        "MUC_10",
        "muc10_tuyen_truyen_atgt",
        "Giấy chứng nhận tham gia Ngày hội Sinh viên với Văn hóa Giao thông và Tuyên truyền Luật An toàn giao thông đường bộ.",
    ),
    (
        "MUC_10",
        "muc10_tuyen_truyen_phap_luat",
        "Hoạt động: Diễn đàn Tuyên truyền An ninh mạng và Phòng chống Tội phạm Công nghệ cao\nVai trò trong minh chứng: Người tham gia\nNội dung minh chứng: Xác nhận tham gia tập huấn kiến thức pháp luật và phòng chống tội phạm công nghệ cao.",
    ),
    (
        "MUC_10",
        "muc10_tuyen_truyen_moi_truong",
        "Xac nhan tham gia chien dich Tuyen truyen bao ve moi truong, noi khong voi rac thai nhua tai khu vuc ki tuc xa.",
    ),
    (
        "MUC_10",
        "muc10_tuyen_truyen_phap_luat",
        "Hoạt động: Cuộc thi Tìm hiểu Pháp luật và Phòng chống Tác hại Rượu bia, Ma túy\nVai trò trong minh chứng: Thí sinh tham gia\nNội dung minh chứng: Chứng nhận hoàn thành bài thi tuyên truyền phổ biến giáo dục pháp luật năm 2025.",
    ),

    # --- 5 mẫu MUC_13 (Ban tổ chức / Cộng tác viên, kể cả khi đơn vị tổ chức là CLB/Đội/Hội) ---
    (
        "MUC_13",
        "muc13_btc_clb",
        "Hoạt động: Đêm nhạc Gây quỹ 'Thắp sáng Ước mơ' - CLB Kỹ năng mềm\nĐơn vị tổ chức: CLB Kỹ năng mềm Đại học Bách khoa\nVai trò trong minh chứng: Thành viên Ban Tổ Chức\nNội dung minh chứng: Chứng nhận đã tham gia công tác tổ chức và điều phối hậu cần thành công chương trình.",
    ),
    (
        "MUC_13",
        "muc13_btc_su_kien",
        "Hoạt động: Ngày hội Chào tân sinh viên K25\nVai trò trong minh chứng: Cộng tác viên hỗ trợ tổ chức\nNội dung minh chứng: Quyết định xác nhận danh sách Cộng tác viên Ban Tổ Chức hỗ trợ đón tiếp và điều phối sự kiện.",
    ),
    (
        "MUC_13",
        "muc13_btc_clb",
        "Hoạt động: Chương trình Sinh nhật Đội Công tác Xã hội lần thứ 15\nĐơn vị tổ chức: Ban Chấp hành Hội Sinh viên\nVai trò trong minh chứng: Tham gia tổ chức (Ban Hậu cần - Truyền thông)\nNội dung minh chứng: Xác nhận hoàn thành tốt nhiệm vụ thành viên Ban Tổ Chức chương trình.",
    ),
    (
        "MUC_13",
        "muc13_btc_su_kien",
        "Giay xac nhan la Cong tac vien Ban To Chuc Hoi thao Huong nghiep va Ngay hoi Viec lam DUT Job Fair 2025.",
    ),
    (
        "MUC_13",
        "muc13_btc_clb",
        "Hoạt động: Chuỗi Workshop Kỹ năng thuyết trình của CLB Hùng biện\nVai trò trong minh chứng: Điều phối viên Ban Tổ Chức\nNội dung minh chứng: Đã trực tiếp tham gia lập kế hoạch, truyền thông và điều phối tổ chức chuỗi sự kiện.",
    ),

    # --- 5 mẫu MUC_4 (Hội viên CLB học thuật / NCKH / Khởi nghiệp tiếng Anh & tiếng Việt) ---
    (
        "MUC_4",
        "muc4_club_en",
        "Hoạt động: ACM Student Chapter - Danang University of Science and Technology\nVai trò: Student Member\nNội dung: Official membership certificate confirming active participation in academic computing club activities.",
    ),
    (
        "MUC_4",
        "muc4_club_en",
        "Hoạt động: Google Developer Student Clubs (GDSC - DUT)\nVai trò trong minh chứng: Core Member\nNội dung minh chứng: Certificate of Membership recognizing active contribution to GDSC technical study jams and workshops.",
    ),
    (
        "MUC_4",
        "muc4_club_en",
        "Official membership confirmation: IEEE Power & Energy Society Student Branch Member for academic year 2025-2026.",
    ),
    (
        "MUC_4",
        "muc4_club_vi",
        "Hoạt động: Câu lạc bộ Nghiên cứu Khoa học và Khởi nghiệp Sinh viên (BK-Startup)\nVai trò trong minh chứng: Thành viên chính thức\nNội dung minh chứng: Giấy xác nhận là thành viên sinh hoạt định kỳ tại CLB Nghiên cứu Khoa học năm học 2025-2026.",
    ),
    (
        "MUC_4",
        "muc4_club_vi",
        "Xác nhận là hội viên Câu lạc bộ Học thuật Trí tuệ nhân tạo (AI Club) tham gia đầy đủ các buổi seminar chuyên đề.",
    ),
]


def main() -> None:
    train_path = DATASET_DIR / "train.csv"
    val_df = pd.read_csv(DATASET_DIR / "val.csv", encoding="utf-8-sig")
    test_df = pd.read_csv(DATASET_DIR / "test.csv", encoding="utf-8-sig")
    train_df = pd.read_csv(train_path, encoding="utf-8-sig")

    # Tránh thêm trùng nếu script được chạy lại
    train_df = train_df[~train_df["sample_id"].astype(str).str.startswith("HARD-EX-")].copy()

    val_test_texts = set(val_df["text"].astype(str)) | set(test_df["text"].astype(str))
    val_test_groups = set(val_df["group_id"].astype(str)) | set(test_df["group_id"].astype(str))

    new_rows = []
    for idx, (crit, raw_lbl, text) in enumerate(HARD_EXAMPLES, start=1):
        gid = f"grp_hard_{idx:04d}"
        assert text not in val_test_texts, f"Text overlap with val/test at {idx}"
        assert gid not in val_test_groups, f"Group overlap with val/test at {idx}"
        new_rows.append(
            {
                "sample_id": f"HARD-EX-{idx:04d}",
                "group_id": gid,
                "raw_label": raw_lbl,
                "criterion_label": crit,
                "label_source": "hard_example_targeted_2026",
                "text": text,
            }
        )

    out_df = pd.concat([train_df, pd.DataFrame(new_rows)], ignore_index=True)
    out_df.to_csv(train_path, index=False, encoding="utf-8-sig")

    # Đóng gói lại zip chuẩn
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for fname in ("train.csv", "val.csv", "test.csv", "test_base_backup.csv"):
            fpath = DATASET_DIR / fname
            if fpath.exists():
                zf.write(fpath, arcname=fname)

    print(f"train.csv: {len(train_df)} -> {len(out_df)} mẫu (+{len(new_rows)} hard examples)")
    print("Phân bố train.csv mới:", out_df["criterion_label"].value_counts().to_dict())
    print(f"Đã cập nhật zip: {ZIP_PATH} ({ZIP_PATH.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
