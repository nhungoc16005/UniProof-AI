# Hướng dẫn Deploy Public EduPoint (0 đồng — Không cần thẻ Visa)

Kiến trúc chuẩn đã tối ưu cho dự án (không bị xóa DB sau 30 ngày, không cần thẻ Visa, không phụ thuộc Docker Space):
- **Database + Lưu ảnh minh chứng:** **Supabase** (PostgreSQL + Supabase Storage, bucket mặc định `evidence`).
- **Frontend (`apps/web`):** **Vercel** (Free, chạy 24/7).
- **Backend (`apps/backend`):** **Render Web Service** (Free, Region **Singapore**, 512 MB RAM).
- **AI Service (`apps/ai-service`):** Chạy trên máy Mac + **Cloudflare Tunnel (`cloudflared`)** lúc demo (khi tắt máy Mac, đổi `AI_MODE=MOCK` trên Render để web vẫn test mượt 24/7).

---

## Bước 1 — Supabase (Database & Storage)
1. Đăng nhập `https://supabase.com/dashboard` → mở project của bạn (khuyến nghị region **Singapore `ap-southeast-1`**).
2. **Kiểm tra Storage bucket:**
   - Vào **Storage** → tạo bucket tên đúng là **`evidence`** *(khớp mặc định `process.env.SUPABASE_EVIDENCE_BUCKET || 'evidence'` trong `apps/backend/src/evidence/evidence.service.ts`)*.
   - Nếu bạn muốn dùng tên bucket khác, nhớ điền đúng biến `SUPABASE_EVIDENCE_BUCKET` trên Render.
3. **Lấy thông tin kết nối:**
   - Vào **Project Settings → API**: copy **`Project URL`** (`SUPABASE_URL`) và **`service_role` key** (`SUPABASE_SERVICE_ROLE_KEY`).
   - Vào **Connect / Database**: copy **cả 2 từ mục Pooler (IPv4)** — tránh lỗi Prisma `P1001` trên Render:
     - **`DATABASE_URL`**: chuỗi **Transaction Pooler** (`aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true`) — dùng cho API.
     - **`DIRECT_URL`**: chuỗi **Session Pooler** (`aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`, **không** thêm `?pgbouncer=true`) — dùng cho `prisma migrate deploy` trên Render.
     - ⚠️ *Mẹo sống còn:* **KHÔNG** dán `Direct Connection` (`db.<ref>.supabase.co:5432`) vào `DIRECT_URL` trên Render vì nó dùng **IPv6**, còn Render chạy **IPv4** nên rất dễ lỗi **`P1001: Can't reach database server`**!
4. **Chạy migration & seed dữ liệu demo (nếu là DB mới):**
   - *Mẹo nhỏ nếu tạo Project Supabase mới tinh:* Vào **Supabase Dashboard → Database → Extensions → bật `vector`** trước khi chạy `migrate deploy` (để migration baseline `20261018000000` qua mượt, sau đó migration `20261223000100` sẽ tự dọn sạch nó). *(Nếu dùng Supabase cũ đã có dữ liệu thì bỏ qua bước này.)*
   ```bash
   cd apps/backend
   DATABASE_URL="<POOLER_URL>" DIRECT_URL="<DIRECT_URL>" npx prisma migrate deploy
   DATABASE_URL="<POOLER_URL>" DIRECT_URL="<DIRECT_URL>" npm run prisma:seed
   ```
   *(Kiểm tra các tài khoản demo trong `apps/backend/prisma/seed.ts` — nhớ đổi mật khẩu trước khi gửi link công khai nếu cần.)*

---

## Bước 2 — Render (Backend `apps/backend`, Region Singapore)
1. Đăng nhập `https://dashboard.render.com` bằng **GitHub**.
2. Chọn **New + → Blueprint** (hoặc **Web Service**) → chọn repo **`UniProof-AI`**, nhánh **`feat/deploy-ready-20261226`** *(Render sẽ tự đọc file [render.yaml](../render.yaml) ở root)*.
   - `Root Directory`: `apps/backend`
   - `Build Command`: `npm ci && npx prisma generate && npm run build && npx prisma migrate deploy`
   - `Start Command`: `npm run start:prod`
   - `Health Check Path`: **`/api/health/live`** *(trả HTTP `200 { status: "ok" }` public; còn `/api/health` là endpoint yêu cầu quyền `ADMIN`)*.
3. Điền đầy đủ biến môi trường (xem mẫu tại [apps/backend/.env.production.example](../apps/backend/.env.production.example)):
   - `NODE_ENV=production`
   - `NODE_OPTIONS=--max-old-space-size=400` *(giữ RAM an toàn dưới mức 512 MB của Render Free)*
   - `DATABASE_URL`, `DIRECT_URL` *(từ Bước 1)*
   - `JWT_SECRET` *(Render tự sinh qua `generateValue: true`)*
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_EVIDENCE_BUCKET=evidence`
   - `AI_MODE=MOCK` *(để `MOCK` trước cho dễ test thông luồng, sau đó đổi sang `ASSIST` ở Bước 4)*
   - `AI_PIPELINE_TOKEN` *(tự đặt chuỗi bí mật dài, phải khớp với `apps/ai-service/.env`)*
   - `CORS_ORIGINS` *(tạm điền `http://localhost:5173`, sẽ bổ sung link Vercel sau Bước 3)*
4. Sau khi deploy xanh, kiểm tra `https://<ten-backend>.onrender.com/api/health/live` trả `{"status":"ok"}`.
5. **Mẹo chống ngủ Render Free:**
   - Gói Free tự ngủ sau ~15 phút không có request; mở link `/api/health/live` trước giờ bảo vệ 2 phút để server tỉnh dậy (mất ~30–50 giây).
   - Hoặc tạo monitor miễn phí trên **UptimeRobot** ping `https://<ten-backend>.onrender.com/api/health/live` mỗi 10 phút.

---

## Bước 3 — Vercel (Frontend `apps/web`)
1. Đăng nhập `https://vercel.com` bằng **GitHub** → **Add New → Project** → chọn repo **`UniProof-AI`** (nhánh **`feat/deploy-ready-20261226`**).
2. Thiết lập Build:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `apps/web` *(đã có sẵn [apps/web/vercel.json](../apps/web/vercel.json) rewrite SPA tránh lỗi 404 khi F5)*
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Thêm biến môi trường (mẫu: [apps/web/.env.production.example](../apps/web/.env.production.example)):
   - `VITE_API_URL=https://<ten-backend>.onrender.com/api` *(KHÔNG có dấu `/` ở cuối)*
4. Bấm **Deploy** → nhận link `https://<ten-app>.vercel.app`.
5. **Quay lại Render → Environment của `edupoint-backend`**, cập nhật:
   ```text
   CORS_ORIGINS=https://<ten-app>.vercel.app,http://localhost:5173
   ```
   rồi bấm **Save & Deploy / Restart** để Backend cho phép gọi từ Vercel.

> **Lưu ý Git LFS trên Vercel & Render:** Giữ **Git LFS tắt (OFF)** trên cả **Render** và **Vercel** vì FE và BE không sử dụng các file model Python (~550 MB) — tránh tiêu tốn hạn mức băng thông 1 GB/tháng của GitHub LFS Free.

---

## Bước 4 — AI Service (Máy Mac + Cloudflare Tunnel)

> **Cloudflare Tunnel (`./scripts/start-ai-tunnel.sh`)** là đường ống HTTPS nối trực tiếp từ Backend Render vào máy Mac đang chạy trọn bộ 4 model mới (**`ConvNeXt-Small 384`**, **`NER XLM-R ONNX INT8`**, **`VietOCR Fine-tuned`**, **`Orientation 360°`**).
1. Cài `cloudflared` (nếu chưa có):
   ```bash
   brew install cloudflared
   ```
2. Đảm bảo file `apps/ai-service/.env` đã có `AI_PIPELINE_TOKEN` khớp với Render (xem mẫu [apps/ai-service/.env.production.example](../apps/ai-service/.env.production.example); tuỳ chọn thêm `GEMINI_API_KEY` / `SERPER_API_KEY` cho Web Search tầng 1–2; **giữ nguyên** model mặc định trong `apps/ai-service/src/config.py`).
3. Chạy đúng 1 lệnh:
   ```bash
   ./scripts/start-ai-tunnel.sh
   ```
4. Copy link **`https://<ten-random>.trycloudflare.com`** hiện trên terminal:
   - Dán vào `AI_PIPELINE_URL` trên Render (KHÔNG có dấu `/` ở cuối).
   - Đổi `AI_MODE=ASSIST` trên Render → bấm **Save & Restart**.
5. **Khi tắt máy Mac / không demo:** Vào Render đổi `AI_MODE=MOCK` (10 giây) để thầy hoặc bạn bè vào web chấm điểm 24/7 vẫn mượt, không báo lỗi kết nối AI. *(Bấm `Ctrl+C` trong terminal sẽ tự dọn sạch cả `uvicorn` lẫn `cloudflared`.)*

---

## Bước 5 — Checklist Smoke-Test sau Deploy (& Mobile Expo Go 4G)
1. **Healthcheck:** Mở `https://<ten-backend>.onrender.com/api/health/live` → thấy `{"status":"ok"}`.
2. **SPA Routing trên Vercel:** Vào `https://<ten-app>.vercel.app`, đăng nhập thử, mở `/student/scores`, `/officer/queue`, `/admin/results` rồi bấm **F5** → không bị 404.
3. **Upload ảnh lên Supabase Storage:** Đăng nhập SV, tải 1 ảnh minh chứng → mở lại xem ảnh hiển thị bình thường qua Signed URL.
4. **AI Mock / AI Thật:**
   - Khi `AI_MODE=MOCK`: phân tích nhanh hoạt động bình thường cả khi tắt máy Mac.
   - Khi bật `./scripts/start-ai-tunnel.sh` + `AI_MODE=ASSIST`: upload ảnh kiểm tra OCR, `XLM-RoBERTa`, `NER ONNX INT8`, Forensics (bên Khoa/Admin), `ConvNeXt-Small 384`, và link đối chiếu Google/DuckDuckGo.
5. **Bảo mật 2 chiều:** Kiểm tra màn hình SV **không** thấy `forensicCheck`/ELA/`anomalyFlags`/`pipelineRuns`.
6. **Mobile Expo Go bằng 4G:** Đặt biến `EXPO_PUBLIC_API_URL=https://<ten-backend>.onrender.com/api` (khớp `apps/mobile/src/lib/api.ts`) khi chạy Expo Go, hoặc nhập trực tiếp URL Backend Render trong màn hình cấu hình API URL trên app — SV có thể truy cập bằng 4G bất kỳ đâu không cần cùng Wi-Fi!
