# EduPoint Mobile App (Sinh viên — Expo Go)

Ứng dụng di động **EduPoint** dành riêng cho vai trò **Sinh viên (`STUDENT`)**, tương thích trực tiếp với **Expo Go** trên iOS và Android.

## 1. Cài đặt & Khởi chạy

```bash
cd apps/mobile
npm install
npx expo start
```

Mở **Expo Go** trên điện thoại (cùng mạng Wi-Fi với máy Mac) và quét mã QR hiện trên Terminal.

> Nếu mạng Wi-Fi chặn giao tiếp LAN hoặc Expo bị kẹt cache sau khi cập nhật:
> ```bash
> rm -rf .expo && npx expo start -c
> ```

## 2. Kết nối tới Backend (LAN)

Lấy địa chỉ IP Wi-Fi của máy Mac:

```bash
ipconfig getifaddr en0
```

Tại màn hình **Đăng nhập** trên điện thoại, bấm icon **bánh răng ⚙️** góc trên bên phải:

- **Chạy với Backend chính (`apps/backend`):**
  - Bật Backend: `cd apps/backend && npm run start:dev` (cổng mặc định `PORT=3001`, lắng nghe `0.0.0.0`).
  - Trên điện thoại chọn nút **Backend chính (:3001)** (hoặc nhập `http://<IP_MAC>:3001/api`) → bấm **Kiểm tra kết nối** → **Lưu cấu hình**.
  - Tài khoản mẫu (nếu đã chạy `seed-mock-term`): `test.student@dut.udn.vn` / `Test@12345`.

- **Chạy với Backend Simulator (`tools/simulator/`):**
  - Bật Simulator: `node tools/simulator/cli.mjs panel` (Control Panel `:4100`, Backend Sim `:3100`).
  - Trên điện thoại chọn nút **Simulator DB (:3100)** (tự lấy IP LAN từ Expo) → **Kiểm tra kết nối** → **Lưu cấu hình**.
  - Tài khoản mẫu: `sim.sv.0001@sv.dut.udn.vn` / `Sim@Student123`.

## 3. Các phân hệ đã hoàn thiện

- **Xác thực & Bảo mật (`app/login.tsx`, `app/first-login.tsx`):** Đăng nhập, tự động chặn `STAFF`/`ADMIN`, bắt buộc đổi mật khẩu lần đầu (`isFirstLogin`), cấu hình Server LAN.
- **Trang chủ (`app/(tabs)/home.tsx`):** Chọn học kỳ, đếm ngược hạn nộp (tính gia hạn riêng), điểm tự chấm/chính thức, thẻ Hoạt động xác nhận, CLB (`TC4`), Ban cán sự (`TC14`), Học vụ (`TC1, 3, 7`), chuông Thông báo.
- **Phiếu tự chấm 16 tiêu chí (`app/(tabs)/scores.tsx`):** Accordion 5 khung điểm (`20+25+20+25+10=100`), nhập điểm `-`/`+`/chip nhanh, kẹp trần khung/100đ, Lưu nháp, Preflight & Nộp phiếu.
- **Minh chứng & Camera (`app/(tabs)/evidence.tsx`, `app/evidence/create.tsx`, `app/evidence/[id].tsx`):** Chụp ảnh bằng Camera + tự nén (`<= 8 MB`), chọn thư viện/PDF, kiểm tra nhanh AI, lọc 10 tiêu chí bắt buộc, gắn `activityId` chống cộng đôi, xem ảnh full-screen, Rút/Xóa, Nộp bổ sung.
- **Phúc khảo (`app/(tabs)/appeals.tsx`):** Gửi đơn phúc khảo kèm tối đa 3 ảnh/PDF, xem tiến trình, bảng so sánh trước/sau (`Rev 1 → Rev 2`), xem trực tiếp tệp đính kèm có `Authorization` token.
- **Cá nhân (`app/account.tsx`) & Thông báo (`app/notifications.tsx`):** Lịch sử điểm qua các kỳ, Báo sai thông tin hồ sơ, Đổi mật khẩu, Thông báo lọc `Tất cả / Chưa đọc` & điều hướng thông minh theo `targetPath`.

## 4. Checklist Demo 5 phút trên Expo Go

1. Bật Simulator (`:4100` & `:3100`) và Expo (`npx expo start`).
2. Vào ⚙️ kiểm tra kết nối `:3100/api` → Đăng nhập `sim.sv.0001@sv.dut.udn.vn`.
3. Kiểm tra **Trang chủ**: xem đồng hồ đếm ngược, kéo xuống refresh, bấm chuông **Thông báo**.
4. Vào **Phiếu điểm**: mở Khung I–V, chỉnh điểm bằng `-`/`+`, bấm **Lưu** và **Nộp phiếu** (xem Bottom Sheet kiểm tra).
5. Vào **Minh chứng**: bấm **Chụp / Thêm**, chụp ảnh thật bằng Camera, thử **Kiểm tra nhanh bằng AI**, lưu và mở chi tiết để phóng to ảnh.
6. Vào **Phúc khảo** (khi kỳ đã công bố) & **Cá nhân** (Avatar góc trên phải): xem Lịch sử điểm, thử Báo sai hồ sơ.
