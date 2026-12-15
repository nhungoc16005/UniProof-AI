# F14 — Nhật ký, giám sát và xử lý AI

## Phần 5 · BL-070

ADMIN lọc TERM_REOPENED trong lịch sử, kiểm tra người mở, thời gian, mã kỳ, trạng thái cũ và mới, lý do và phạm vi CORRECTION_ONLY. Kiểm thử mở đồng thời chỉ có một log. Không xóa sự kiện khi đóng lại. [DEC-023](../DECISIONS.md#dec-023).

## Phần 4 · Kiểm tra liên quan đến phúc khảo

Kiểm tra APPEAL_CREATED, APPEAL_REMINDER và APPEAL_RESOLVED. Nhật ký tạo đơn chỉ ghi số tệp kèm thông tin nghiệp vụ, không ghi nội dung nhị phân. Số job AI giữ nguyên khi gửi đơn. Xem [F11](11-appeals-and-corrections.md) và [kết quả](../TEST_PLAN.md#phase4).

## Phần 3 · Tiêu chí nghiệm thu F14

Kiểm tra lịch sử hoạt động theo quyền, đặc biệt khi nhiều Khoa cùng tham gia. CRITERION_REOPENED lưu người mở, điểm và người chốt cũ, lý do cùng trạng thái mới.

Đối chiếu [F08](08-activities-and-attendance.md), [hợp đồng](../API_CONTRACT.md#phase3) và [kết quả kiểm thử](../TEST_PLAN.md#phase3).

## Phần 2 · 14/12/2026 · Tiêu chí nghiệm thu

Lịch sử nội bộ lưu phản hồi, lý do trả, phiên bản, tổng trước và sau, mã tiêu chí đổi điểm. Kiểm giữ nguyên điểm và ẩn lý do trả nội bộ trên phiếu SV.

Áp dụng [DEC-019](../DECISIONS.md#dec-019) cho luồng mới. [Kết quả và phần còn chờ nghiệm thu](../TEST_PLAN.md#bl043-050).

| Thuộc tính | Giá trị |
|---|---|
| Phiên bản / đối chiếu | 1.0 / 2026-11-15, mã nguồn tại baseline `93fb66c` |
| Vai trò | ADMIN giám sát; STAFF đọc lịch sử có phạm vi |
| Trạng thái | Đã có implementation; BL-008 và BL-022 đã được xử lý và kiểm chứng regression theo DEC-014 |
| Quy tắc liên quan | [R-26](../BUSINESS_RULES.md#r-26), [R-27](../BUSINESS_RULES.md#r-27), [R-28](../BUSINESS_RULES.md#r-28) |

Nguồn: [evidence/evidence-processing.worker.ts](../../apps/backend/src/evidence/evidence-processing.worker.ts), [audit-log/audit-log.service.ts](../../apps/backend/src/audit-log/audit-log.service.ts); [routes Web](../../apps/web/src/routes.tsx), [API client](../../apps/web/src/lib/apiClient.ts). Tài liệu kiến trúc 6 tầng AI & quy trình huấn luyện model A-Z: [AI_TRAINING_AND_ARCHITECTURE_GUIDE.md](../AI_TRAINING_AND_ARCHITECTURE_GUIDE.md).

Gap: [BL-008](../BUSINESS_LOGIC_AUDIT.md#bl-008) (Resolved), [BL-022](../BUSINESS_LOGIC_AUDIT.md#bl-022) (Resolved). Theo dõi trong [backlog](../BACKLOG.md).

## 1. Objective — Mục tiêu

Truy vết thay đổi và xử lý AI có lease, retry, kiểm tra version. Tài liệu mô tả nền hiện tại và tiêu chí cần kiểm chứng; các gap không được coi là đã đạt.

## 2. User Story — Người dùng và kết quả

Admin xem nhật ký/job lỗi và retry khi hợp lệ; Khoa xem lịch sử phiếu; worker chỉ lưu gợi ý còn hiệu lực.

Luồng: Monitoring / AiJobs / AuditLogs → AuditLogController, AiJobsController → service → AuditLog, AiProcessingJob, AiPipelineRun, AiPipelineStep; EvidenceProcessingWorker → pipeline /evidence/process → acceptResult → AiSuggestion.

## 3. Acceptance Criteria — Tiêu chí nghiệm thu

- **F14-AC-01:** Audit lưu actor, hành động, entity và giá trị phục vụ truy vết.
- **F14-AC-02:** Job được claim, ghi lease/attempt và xử lý recovery theo code.
- **F14-AC-03:** Kết quả AI muộn/khác version không ghi đè quyết định cán bộ.
- **F14-AC-04:** AI chỉ gợi ý trong rubric với điểm/confidence hợp lệ, không chốt officialScore.
- **F14-AC-05:** Timeout phải bao trùm đọc response và không để poller kẹt.
- **F14-AC-06:** Retry job theo điều kiện trạng thái và ghi audit.
- **F14-AC-07** (2026-12-14) — OCR thử xoay 180° khi có ít nhất ba vùng chữ nhưng thiếu dấu hiệu tài liệu. PDF xử lý từng trang, đọc lại trang có ảnh và dưới 20 từ hoặc thiếu văn bản. Giữ lớp chữ sẵn có nếu OCR bổ sung thất bại. Tách tên trong ngoặc kép qua hai dòng, ưu tiên ngày cấp và bỏ qua dòng ngày sinh hoặc ngày diễn ra có nhãn.
- **F14-AC-08** — Nếu không có tên khai báo, chỉ thêm tên tự tách có nhãn rõ hoặc trích dẫn khớp OCR. Thiếu căn cứ thì dùng toàn văn. Khi bật Groq theo DEC-015, chỉ thay nhãn lúc thiếu dự đoán cục bộ hoặc confidence dưới ngưỡng và Groq đạt ít nhất 0,70. Nhãn KHONG_HOP_LE đến từ Groq chuyển NEEDS_HUMAN_REVIEW, điểm gợi ý trống. Khi API lỗi giữ đường xử lý cục bộ. Không thay quy tắc điểm chính thức.

Cấu hình demo theo [DEC-017](../DECISIONS.md) dùng RapidOCR + VietOCR, PhoBERT V3 FP32 và Groq dự phòng. [Lượt đo 80%](../TEST_PLAN.md#groq80-20261214) chỉ xét điều kiện confidence thấp, đạt 27/33 theo nhãn sơ bộ. Tại đúng 0,80 không thay nhãn PhoBERT. Loại dòng thông tin người nhận và mã định danh, chỉ giữ đoạn có dấu hiệu nội dung sự kiện hoặc tổ chức. Nếu không còn đủ văn bản thì bỏ qua API. Cache phân biệt phiên bản prompt. Khi model chính bị giới hạn, thử model dự phòng. Nếu cả hai lỗi thì giữ dự đoán cục bộ. Ngoài điều kiện này, dịch vụ có thể yêu cầu giải thích khi nhãn không khớp, hai nhãn sát nhau hoặc cần xem xét vai trò. Kiểm tra nội dung sau lọc trước khi dùng dữ liệu thật vì có thể còn tên riêng khi thiếu hồ sơ đối chiếu.

Các tiêu chí có gap audit là điều kiện cần đạt khi sửa, không phải tuyên bố hành vi hiện tại đã đúng. Chính sách chưa rõ theo [DECISIONS](../DECISIONS.md).

## 4. UI/UX — Giao diện và tương tác

Giám sát & Nhật ký có tìm kiếm/phân trang backend, job có lỗi/attempt và thao tác retry hợp lệ.

Giữ ngữ cảnh người dùng/kỳ và cung cấp thao tác thử lại. Chỉ hiển thị nút khi có quyền, đồng thời server phải kiểm tra lại quyền và trạng thái.

## 5. API Contract — Hợp đồng API

Các route sau đều có prefix `/api` (trừ pipeline ngoài hệ thống):

- `GET /audit-logs, /health, /ai-jobs`
- `POST /ai-jobs/:id/retry`
- `GET /evaluation-workflow/:termId/students/:studentId/history`
- `pipeline ngoài hệ thống POST /evidence/process`

Request, DTO, quyền khai báo và vị trí controller: [API_CONTRACT](../API_CONTRACT.md). Phân biệt các [response envelope](../API_CONTRACT.md#envelopes); quyền service có thể hẹp hơn decorator.

## 6. Error Handling — Xử lý lỗi

Lỗi validation/nghiệp vụ phải hiển thị lý do từ server; 401 yêu cầu đăng nhập lại, 403 chặn thao tác ngoài quyền, 409 tải lại dữ liệu khi xung đột. Khi lỗi mạng xảy ra sau thao tác ghi, tải lại trạng thái trước khi cho người dùng lặp thao tác. Không đổi lỗi tải thành kết quả thành công hoặc số liệu 0.

Đối chiếu gap audit trước khi cam kết hành vi lỗi đã được xử lý đầy đủ.

## 7. Edge Cases — Trường hợp biên

- Mất worker sau claim.
- Response headers đến, body treo.
- AI trả tiêu chí ngoài rubric.
- Nguồn xác minh thêm khi đang PROCESSING.
- Pipeline thiếu cấu hình.

## 8. UI States — Trạng thái giao diện

| Trạng thái | Hành vi cần kiểm chứng |
|---|---|
| Loading | Có chỉ báo; không dùng dữ liệu kỳ trước như dữ liệu kỳ đang chọn |
| Empty | Giải thích không có dữ liệu/không có quyền thao tác theo phản hồi API |
| Ready | Hiển thị dữ liệu, quyền và hành động hợp lệ |
| Saving | Chống bấm lặp, giữ thông tin nhập |
| Success | Tải lại dữ liệu liên quan và hiển thị trạng thái mới |
| Error | Giữ dữ liệu hợp lệ đang có, thông báo nguyên nhân và cho thử lại |
| Read only | Giải thích trạng thái khóa/hết hạn theo quyền server |

Đây là checklist nghiệm thu; kiểm tra từng màn để đánh dấu đạt, không suy từ việc có component chung.

## 9. Test Cases — Kịch bản kiểm thử

| ID | Kịch bản | Liên kết | Trạng thái |
|---|---|---|---|
| F14-TC-01 | Kiểm chứng: audit lưu actor, hành động, entity và giá trị phục vụ truy vết | F14-AC-01 | Planned |
| F14-TC-02 | Kiểm chứng: job được claim, ghi lease/attempt và xử lý recovery theo code | F14-AC-02 | Planned |
| F14-TC-03 | Kiểm chứng: kết quả AI muộn/khác version không ghi đè quyết định cán bộ | F14-AC-03 | Planned |
| F14-TC-04 | Kiểm chứng: aI chỉ gợi ý trong rubric với điểm/confidence hợp lệ, không chốt officialScore | F14-AC-04 | Planned |
| F14-TC-05 | Kiểm chứng: timeout phải bao trùm đọc response và không để poller kẹt | F14-AC-05 | Planned |
| F14-TC-06 | Kiểm chứng: retry job theo điều kiện trạng thái và ghi audit | F14-AC-06 | Planned |
| F14-TC-07 | Xoay ảnh, PDF hỗn hợp, ngày cấp, confidence NaN | F14-AC-07 | Đã kiểm tra cục bộ |
| F14-TC-08 | Tên thiếu căn cứ, giữ nhãn tin cậy, Groq gợi ý không hợp lệ | F14-AC-08 | Đã kiểm tra với mock |
| F14-TC-09 | Nhãn người nhận cùng dòng và xuống dòng, dãy số ngắt quãng, biên 0,7999 và 0,80, fallback khi HTTP 429 | F14-AC-08 | Unit test và [lượt gọi thật](../TEST_PLAN.md#groq80-20261214) |

Bổ sung ca biên ở mục 7 và regression của từng BL liên quan; xem [TEST_PLAN](../TEST_PLAN.md) để chọn môi trường và bằng chứng. Không gán Passed nếu chưa chạy.

## 10. Definition of Done — Điều kiện hoàn thành

Các thay đổi OCR và gợi ý đã qua [kiểm thử thành phần](../TEST_PLAN.md#v4-20261214). Chưa kiểm thử worker và UI đầu cuối. V4 thử nghiệm chưa đạt chất lượng thay V3.

- [ ] Tất cả AC liên quan được chứng minh bằng kiểm tra phù hợp.
- [ ] Test happy path, sai quyền, trạng thái và ca biên liên quan đã có kết quả.
- [ ] Gap audit liên quan được xử lý hoặc có quyết định chấp nhận rõ ràng.
- [ ] API/quy tắc/spec/backlog và nhật ký được cập nhật theo thay đổi thực tế.
- [ ] Ghi rõ giới hạn kiểm chứng; không còn lỗi Critical/High chưa được xử lý hoặc chấp nhận trong phạm vi bàn giao.

## 11. Out of Scope — Ngoài phạm vi

Không khởi động backend để kiểm tra tài liệu: worker có thể ghi DB và gọi AI; Python/queue scaffold không được coi là pipeline đã chạy.

Đợt khởi tạo tài liệu không thay đổi application code, schema hoặc dữ liệu và không tự thực hiện gợi ý sửa trong audit.

