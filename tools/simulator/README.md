# EduPoint Simulator (`tools/simulator/`)

Bộ công cụ chuẩn bị dữ liệu & giả lập kiểm thử chạy song song hoàn toàn độc lập:
- **Database riêng:** `edupoint_sim_db` trên PostgreSQL local (có khóa bảo vệ từ chối mọi DB không bắt đầu bằng `edupoint_sim`, host remote/Supabase hoặc trùng `edupoint_db`).
- **Backend riêng:** chạy từ `apps/backend/dist/main.js` ở cổng **`:3100`**, `AI_MODE=MOCK`, lưu tệp upload tạm trong `tools/simulator/.uploads/`.
- **Không đụng dự án gốc:** toàn bộ mã nguồn chỉ nằm trong `tools/simulator/`.

## 1. Cách khuyên dùng: Bảng Điều Khiển Test trực quan (`panel`)

```bash
# Terminal 1: Mở Bảng Điều Khiển Test (tự khởi tạo edupoint_sim_db + BE sim :3100 ở AI_MODE=MOCK)
node tools/simulator/cli.mjs panel
# → Mở http://127.0.0.1:4100

# Terminal 2: Mở Frontend EduPoint song song trỏ vào Backend sim (:3100)
VITE_API_URL=http://127.0.0.1:3100/api npm --prefix apps/web run dev -- --port 5174
# → Mở http://localhost:5174
```

Trên `http://127.0.0.1:4100`, giao diện mặc định chia đôi **Trái (Bảng điều khiển) / Phải (EduPoint `:5174`)** và tự động reload/chuyển trang sau mỗi thao tác:
- **Thanh công cụ trên cùng:**
  - `🤖 AI: MOCK / ASSIST (8000)`: chuyển nhanh giữa AI giả lập (`MOCK`) và AI Python thật (`ASSIST` cổng `8000`).
  - `↩️ Quay lại trước khi bấm (Undo)` & `💾 Lưu mốc thủ công`: tự động chụp `pg_dump` + `.uploads` trước mọi nút ghi dữ liệu (tối đa 10 mốc trong `.snapshots/`), khôi phục cả DB lẫn ảnh minh chứng khi bấm Undo.
- **Test Sinh viên:** 4 bộ **Preset 16/16 tiêu chí** (`all16_clean`, `all16_errors`, `violations`, `default_pass_clean`) + 5 gói Học vụ cơ bản, **3 chế độ minh chứng** (`ALL`/`PARTIAL`/`NONE`), test hết hạn/gia hạn, chuyển trạng thái kỳ (`CLOSED`/`correctionOnly`/`ACTIVE`), đẩy nhanh tới đã công bố, và ca bị Khoa trừ `TC6`/`TC11` kèm lý do.
- **Test Khoa / Staff:** **`🎯 Bơm trọn bộ 18 SV phủ 100% mọi trường hợp & bất cập`** (17 CNTT `SV01–SV17` + 1 Điện `SV18` test IDOR), bơm `N` SV, bơm hoạt động & căn cứ `DEFAULT_PASS`, chuẩn bị đơn phúc khảo, test hết hạn/gia hạn chấm Khoa (`REVIEW`), ca **Duyệt nhanh phần sạch (`Approve-by-Exception`)**, ca **Phúc khảo REJECTED đúng đường UI thật**, và ca **Trả sinh viên có sẵn minh chứng REJECTED**.
- **Test Admin / CTSV:** Cho Khoa duyệt & bàn giao CTSV, tạo job AI lỗi (`TIMEOUT` & `500`), SV báo sai hồ sơ, phúc khảo chờ nhắc Khoa, khóa 1 SV giữa kỳ (`isActive=false`), bơm đủ 3 lô Import (Học vụ / CLB `TC4` / BCS `TC14`), và chuẩn bị đủ điều kiện chốt `CLOSED`.

## 2. Các lệnh CLI khác

Chạy tại `tools/simulator/`:

```bash
node cli.mjs db:init     # Tạo DB edupoint_sim_db & dựng schema từ schema.prisma
node cli.mjs db:reset    # Reset sạch edupoint_sim_db và xóa .uploads
node cli.mjs db:drop     # Xóa hẳn edupoint_sim_db
node cli.mjs serve       # Chỉ bật Backend sim tại :3100
node cli.mjs stop        # Dừng Backend sim đang chạy nền
node cli.mjs run --count=100 --concurrency=10 --until=full   # Chạy tự động toàn trình
npm test                 # Chạy unit test khóa bảo vệ DB
```
