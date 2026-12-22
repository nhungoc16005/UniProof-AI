
# EduPoint

Hệ thống hỗ trợ đánh giá điểm rèn luyện theo kỳ: sinh viên tự đánh giá và nộp minh chứng, Khoa thẩm định/chốt/gửi kết quả, CTSV công bố/phúc khảo/hiệu chỉnh/chốt kỳ. AI hỗ trợ gợi ý; điểm chính thức theo quyết định người có quyền.

Tài liệu bắt đầu tại **[docs/README.md](docs/README.md)**. Hướng dẫn làm việc cho Codex ở **[AGENTS.md](AGENTS.md)**.

| Thành phần | Nguồn |
|---|---|
| Web React/Vite/TypeScript | [apps/web](apps/web) |
| NestJS API, JWT và Prisma | [apps/backend](apps/backend) |
| Schema/migrations PostgreSQL | [apps/backend/prisma](apps/backend/prisma) |
| Mobile/AI/research scaffold | Xem phân loại trong [kiến trúc](docs/PROJECT_OVERVIEW.md) |

Đọc [workflow](docs/PROJECT_OVERVIEW.md), [quy tắc](docs/BUSINESS_RULES.md), [API](docs/API_CONTRACT.md), [feature specs](docs/README.md), [audit/backlog](docs/BACKLOG.md) và [test plan](docs/TEST_PLAN.md) trước khi thay đổi. Sau mỗi công việc, cập nhật docs liên quan và [CHANGELOG](docs/CHANGELOG.md).

Script build/dev nằm trong package.json từng ứng dụng; root chưa có orchestration hoàn chỉnh. Backend khởi động worker poll DB/gọi AI, nên không start chỉ để audit hoặc xem tài liệu. Kiểm tra thuần được chỉ dẫn tại TEST_PLAN; không dùng `npm test` backend trong audit vì có integration ghi fixture.

Docker local dùng PostgreSQL 17 với volume riêng cho PG17 (đã gỡ extension `pgvector` và tính năng RAG quy chế ở Giai đoạn 2). Để dựng DB mới từ baseline Prisma và chạy integration, xem [quy trình PostgreSQL cách ly](docs/TEST_PLAN.md#postgresql-17-local).

### Kiểm thử toàn trình với Mock AI & Dữ liệu kỳ test cô lập
- Bật `AI_MODE=MOCK` (tuỳ chọn `AI_MOCK_DEFAULT_SCENARIO=GREEN`) trong `apps/backend/.env` để giả lập đầy đủ kết quả AI chuẩn `schemaVersion: '1.0'` mà không cần chạy `apps/ai-service`.
- Đặt từ khóa trong tên tệp tải lên để kích hoạt kịch bản: `mock_green`, `mock_yellow`, `mock_red`, `mock_dup`, `mock_slow`, `mock_timeout`, `mock_error`.
- Dữ liệu test cô lập theo kỳ (`TEST_MOCK_FLOW`): chạy `npm --prefix apps/backend run seed:mock-term` để bơm dữ liệu mẫu và `npm --prefix apps/backend run purge:mock-term` để xóa sạch toàn bộ dữ liệu có tiền tố `TEST_` theo đúng thứ tự ngược khóa ngoại.

Bộ tài liệu khởi tạo 2026-11-15 được cập nhật đồng bộ qua các đợt hoàn thiện đến 2026-12-23 (Giai đoạn 1–4 dọn schema, AI Mock & script test cô lập).
