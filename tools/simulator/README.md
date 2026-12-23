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

Trên `http://127.0.0.1:4100`, chọn tab vai trò muốn test (**Test Sinh viên**, **Test Khoa / Staff**, **Test Admin / CTSV**), bấm nút chuẩn bị dữ liệu rồi chuyển sang `http://localhost:5174` để tự bấm kiểm tra từng bước.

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
