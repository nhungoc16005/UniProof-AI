# F10 — Công bố và chốt kỳ

## Phần 5 · BL-065–070

ADMIN lọc Khoa để xem, chỉ công bố toàn trường. Danh sách điều kiện chỉ rõ hồ sơ còn thiếu. Kỳ CLOSED bật workflow có nút mở để đính chính và ô lý do trống. Sai quyền, lý do trắng, mở lặp hoặc đổi hạn khi đính chính đều bị từ chối. Kiểm tra hai yêu cầu mở đồng thời chỉ có một sự kiện TERM_REOPENED. Chốt ngay nếu không có thay đổi, hoặc sau khi Khoa gửi lại và Admin công bố phiên bản mới. Không tự mở lại nộp phiếu, ghi nhận không nộp, hoạt động và phúc khảo. Đối chiếu [kiểm thử](../TEST_PLAN.md#phase5) trước nghiệm thu tay.

## Phần 4 · Kiểm tra liên quan đến phúc khảo

Kiểm tra đóng kỳ sau hạn APPEAL ở cả ba trạng thái còn đơn chờ, đã mở lại chưa gửi, đã gửi lại chưa công bố. Cả ba đều phải bị chặn. Thử công bố lặp, chỉ sinh viên có bản mới được nhận thông báo. Xem [F11](11-appeals-and-corrections.md) và [kết quả](../TEST_PLAN.md#phase4).

## Phần 2 · 14/12/2026 · Tiêu chí nghiệm thu

Trước công bố Admin có thể khôi phục không nộp về chưa nộp. Sau công bố chặn trả thông thường và khôi phục ghi nhận này. Kiểm trường hợp không có nháp.

Áp dụng [DEC-019](../DECISIONS.md#dec-019) cho luồng mới. [Kết quả và phần còn chờ nghiệm thu](../TEST_PLAN.md#bl043-050).

| Thuộc tính | Giá trị |
|---|---|
| Phiên bản / đối chiếu | 1.0 / 2026-11-15, mã nguồn tại baseline `93fb66c` |
| Vai trò | ADMIN; STAFF/STUDENT xem theo quyền |
| Trạng thái | Đã có implementation; còn gap trong audit, chưa nghiệm thu toàn bộ |
| Quy tắc liên quan | [R-19](../BUSINESS_RULES.md#r-19), [R-20](../BUSINESS_RULES.md#r-20) |

Nguồn: [evaluation-workflow/workflow.service.ts](../../apps/backend/src/evaluation-workflow/workflow.service.ts), [criteria/criteria.service.ts](../../apps/backend/src/criteria/criteria.service.ts); [routes Web](../../apps/web/src/routes.tsx), [API client](../../apps/web/src/lib/apiClient.ts).

Gap: [BL-006](../BUSINESS_LOGIC_AUDIT.md#bl-006). Theo dõi trong [backlog](../BACKLOG.md); chưa áp dụng bản sửa.

## 1. Objective — Mục tiêu

Công bố snapshot có phiên bản và chốt khi hoàn tất xử lý cùng cửa sổ phúc khảo. Tài liệu mô tả nền hiện tại và tiêu chí cần kiểm chứng; các gap không được coi là đã đạt.

## 2. User Story — Người dùng và kết quả

CTSV xem blockers, công bố kết quả, xử lý tồn đọng rồi chốt kỳ; người dùng xem đúng bản đã công bố.

Luồng: ResultsReception / TermsMasterData → WorkflowController.conditions/publish/close → WorkflowService + transaction khóa Term → AssessmentPublication, AssessmentHandoff, Term, AuditLog, Notification.

## 3. Acceptance Criteria — Tiêu chí nghiệm thu

- **F10-AC-01:** Công bố chỉ khi đủ bàn giao/ghi nhận không nộp và không còn phúc khảo chờ.
- **F10-AC-02:** Publication chụp snapshot theo revision, không sửa đè lịch sử.
- **F10-AC-03:** Công bố chuyển kỳ REVIEWING.
- **F10-AC-04:** Chốt chỉ khi đủ publication mới nhất, hết thời gian phúc khảo có hiệu lực và không còn blockers.
- **F10-AC-05:** CLOSED chỉ xem, ADMIN mở lại có lý do để đính chính.

Các tiêu chí có gap audit là điều kiện cần đạt khi sửa, không phải tuyên bố hành vi hiện tại đã đúng. Chính sách chưa rõ theo [DECISIONS](../DECISIONS.md).

## 4. UI/UX — Giao diện và tương tác

Tiếp nhận & Công bố có blockers mở rộng; nút chốt dựa trên conditions nhưng server luôn kiểm tra lại.

Giữ ngữ cảnh người dùng/kỳ và cung cấp thao tác thử lại. Chỉ hiển thị nút khi có quyền, đồng thời server phải kiểm tra lại quyền và trạng thái.

Thông báo công bố dẫn sinh viên đến phiếu đúng kỳ để xem hạn phúc khảo hiệu lực. Hạn lấy từ nguồn cá nhân, lớp snapshot hoặc hạn kỳ theo resolver hiện hành.

## 5. API Contract — Hợp đồng API

Các route sau đều có prefix `/api` (trừ pipeline ngoài hệ thống):

- `GET /evaluation-workflow/:termId/conditions`
- `POST /evaluation-workflow/:termId/publish, /evaluation-workflow/:termId/close`
- `POST /terms/:id/close, /terms/:id/reopen`

Request, DTO, quyền khai báo và vị trí controller: [API_CONTRACT](../API_CONTRACT.md). Phân biệt các [response envelope](../API_CONTRACT.md#envelopes); quyền service có thể hẹp hơn decorator.

## 6. Error Handling — Xử lý lỗi

Lỗi validation/nghiệp vụ phải hiển thị lý do từ server; 401 yêu cầu đăng nhập lại, 403 chặn thao tác ngoài quyền, 409 tải lại dữ liệu khi xung đột. Khi lỗi mạng xảy ra sau thao tác ghi, tải lại trạng thái trước khi cho người dùng lặp thao tác. Không đổi lỗi tải thành kết quả thành công hoặc số liệu 0.

Đối chiếu gap audit trước khi cam kết hành vi lỗi đã được xử lý đầy đủ.

## 7. Edge Cases — Trường hợp biên

- Gia hạn APPEAL vượt hạn chung.
- Một revision chưa công bố.
- Publication correction đang mở.
- Công bố lặp.
- Kỳ lịch sử workflowEnabled=false.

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
| F10-TC-01 | Kiểm chứng: công bố chỉ khi đủ bàn giao/ghi nhận không nộp và không còn phúc khảo chờ | F10-AC-01 | Planned |
| F10-TC-02 | Kiểm chứng: publication chụp snapshot theo revision, không sửa đè lịch sử | F10-AC-02 | Planned |
| F10-TC-03 | Kiểm chứng: công bố chuyển kỳ REVIEWING | F10-AC-03 | Planned |
| F10-TC-04 | Kiểm chứng: chốt chỉ khi đủ publication mới nhất, hết thời gian phúc khảo có hiệu lực và không còn blockers | F10-AC-04 | Planned |
| F10-TC-05 | Kiểm chứng: CLOSED chỉ xem, ADMIN mở lại có lý do để đính chính | F10-AC-05 | Planned |

Bổ sung ca biên ở mục 7 và regression của từng BL liên quan; xem [TEST_PLAN](../TEST_PLAN.md) để chọn môi trường và bằng chứng. Không gán Passed nếu chưa chạy.

## 10. Definition of Done — Điều kiện hoàn thành

- [ ] Tất cả AC liên quan được chứng minh bằng kiểm tra phù hợp.
- [ ] Test happy path, sai quyền, trạng thái và ca biên liên quan đã có kết quả.
- [ ] Gap audit liên quan được xử lý hoặc có quyết định chấp nhận rõ ràng.
- [ ] API/quy tắc/spec/backlog và nhật ký được cập nhật theo thay đổi thực tế.
- [ ] Ghi rõ giới hạn kiểm chứng; không còn lỗi Critical/High chưa được xử lý hoặc chấp nhận trong phạm vi bàn giao.

## 11. Out of Scope — Ngoài phạm vi

Tự mở lại CLOSED hoặc cập nhật trực tiếp publication cũ.

Đợt khởi tạo tài liệu không thay đổi application code, schema hoặc dữ liệu và không tự thực hiện gợi ý sửa trong audit.


## Bổ sung F10 theo [DEC-018](../DECISIONS.md#dec-018)

Admin chỉ công bố toàn trường, lọc Khoa không thay phạm vi ghi. Thử hai Khoa lệch tiến độ, gửi facultyId, rồi công bố lặp khi đủ điều kiện. Nghiệm thu khi Web và API cùng áp dụng quy tắc. Xem [kiểm chứng và giới hạn](../TEST_PLAN.md#bl038-042).
