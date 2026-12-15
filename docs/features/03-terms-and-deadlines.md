# F03 — Kỳ đánh giá và gia hạn

## Phần 5 · BL-065–070

ADMIN lọc Khoa để xem, chỉ công bố toàn trường. Danh sách điều kiện chỉ rõ hồ sơ còn thiếu. Kỳ CLOSED bật workflow có nút mở để đính chính và ô lý do trống. Sai quyền, lý do trắng, mở lặp hoặc đổi hạn khi đính chính đều bị từ chối. Kiểm tra hai yêu cầu mở đồng thời chỉ có một sự kiện TERM_REOPENED. Chốt ngay nếu không có thay đổi, hoặc sau khi Khoa gửi lại và Admin công bố phiên bản mới. Không tự mở lại nộp phiếu, ghi nhận không nộp, hoạt động và phúc khảo. Đối chiếu [kiểm thử](../TEST_PLAN.md#phase5) trước nghiệm thu tay.

## Phần 3 · Tiêu chí nghiệm thu F03

Dùng hạn REVIEW hiệu lực của từng sinh viên để kiểm tra xác nhận, thu hồi và mở mục. Khi quá hạn, kiểm cả thao tác từng dòng lẫn theo lô.

Đối chiếu [F08](08-activities-and-attendance.md), [hợp đồng](../API_CONTRACT.md#phase3) và [kết quả kiểm thử](../TEST_PLAN.md#phase3).

## Phần 2 · 14/12/2026 · Tiêu chí nghiệm thu

Xét đúng thời điểm SUBMISSION và REVIEW của từng SV, kể cả gia hạn lớp và cá nhân. Thử đúng hạn và quá hạn 1 ms. Khóa chốt sớm, khóa gửi muộn.

Áp dụng [DEC-019](../DECISIONS.md#dec-019) cho luồng mới. [Kết quả và phần còn chờ nghiệm thu](../TEST_PLAN.md#bl043-050).

| Thuộc tính | Giá trị |
|---|---|
| Phiên bản / đối chiếu | 1.0 / 2026-11-15, mã nguồn tại baseline `93fb66c` |
| Vai trò | ADMIN; STAFF/STUDENT đọc kỳ và hạn có hiệu lực |
| Trạng thái | Đã có implementation; còn gap trong audit, chưa nghiệm thu toàn bộ |
| Quy tắc liên quan | [R-05](../BUSINESS_RULES.md#r-05), [R-06](../BUSINESS_RULES.md#r-06), [R-07](../BUSINESS_RULES.md#r-07) |

Nguồn: [criteria/criteria.service.ts](../../apps/backend/src/criteria/criteria.service.ts), [deadline-extensions/deadline-extensions.service.ts](../../apps/backend/src/deadline-extensions/deadline-extensions.service.ts), [evaluation-workflow/workflow.service.ts](../../apps/backend/src/evaluation-workflow/workflow.service.ts); [routes Web](../../apps/web/src/routes.tsx), [API client](../../apps/web/src/lib/apiClient.ts).

Gap: Đã giải quyết [BL-006](../BUSINESS_LOGIC_AUDIT.md#bl-006), [BL-010](../BUSINESS_LOGIC_AUDIT.md#bl-010), [BL-020](../BUSINESS_LOGIC_AUDIT.md#bl-020) tại Đợt 3. Đã có 16/16 test cô lập đạt trong [deadline-and-closure.test.cjs](../../apps/backend/test/deadline-and-closure.test.cjs).

## 1. Objective — Mục tiêu

Thiết lập vòng đời kỳ, danh sách sinh viên của kỳ và gia hạn có căn cứ. Tài liệu mô tả nền hiện tại và tiêu chí cần kiểm chứng; các gap không được coi là đã đạt.

## 2. User Story — Người dùng và kết quả

Admin cấu hình ngày, áp dụng rubric hiện hành và kích hoạt kỳ; gia hạn cho sinh viên/lớp và thu hồi gia hạn khi cần. Kỳ mới giữ nguyên rubric nếu không có thay đổi thực sự, theo DEC-006 trong [DECISIONS](../DECISIONS.md).

Luồng: TermsMasterData / DeadlineExtensionsDialog → CriteriaController, DeadlineExtensionsController → CriteriaService, WorkflowService.initialize, DeadlineExtensionsService → Term, AssessmentHandoff, AssessmentDeadlineExtension.

## 3. Acceptance Criteria — Tiêu chí nghiệm thu

- **F03-AC-01:** Ngày bắt đầu ≤ ngày kết thúc, và ngày bắt đầu ≤ hạn nộp ≤ hạn chấm ≤ hạn phúc khảo; code hiện không ràng buộc hạn phúc khảo ≤ ngày kết thúc.
- **F03-AC-02:** Kích hoạt cần rubric PUBLISHED và tạo snapshot sinh viên đang hoạt động, có lớp.
- **F03-AC-03:** Gia hạn lưu đối tượng, loại hạn, thời điểm và lý do; thu hồi giữ dấu vết.
- **F03-AC-04:** Quyền sửa/nộp/phúc khảo phải dùng hạn có hiệu lực.
- **F03-AC-05:** CLOSED chỉ xem; endpoint reopen chỉ cho ADMIN mở để đính chính có lý do.
- **F03-AC-06:** Mở kỳ mới không tự phát sinh yêu cầu thay nội dung rubric; dùng tiếp rubric hiện hành khi không có thay đổi, đồng thời giữ được lịch sử rubric áp dụng cho từng kỳ.

Các tiêu chí có gap audit là điều kiện cần đạt khi sửa, không phải tuyên bố hành vi hiện tại đã đúng. Chính sách chưa rõ theo [DECISIONS](../DECISIONS.md).

## 4. UI/UX — Giao diện và tương tác

Tab Kỳ đánh giá có ba hạn riêng; dialog gia hạn cần tìm được đầy đủ sinh viên thuộc kỳ.

Kỳ mới có bản PUBLISHED kế thừa và có thể kích hoạt trực tiếp. Khi còn bản sửa nháp, Admin xác nhận sử dụng bản đang ban hành. Thông báo gia hạn dẫn đến bảng điểm đúng kỳ.

Giữ ngữ cảnh người dùng/kỳ và cung cấp thao tác thử lại. Chỉ hiển thị nút khi có quyền, đồng thời server phải kiểm tra lại quyền và trạng thái.

## 5. API Contract — Hợp đồng API

Các route sau đều có prefix `/api` (trừ pipeline ngoài hệ thống):

- `GET/POST /terms`
- `PATCH /terms/:id`
- `POST /terms/:id/activate, /terms/:id/close, /terms/:id/reopen`
- `GET/POST /deadline-extensions`
- `GET /deadline-extensions/targets` (lọc đối tượng theo Roster kỳ `termId`, `targetType`, `q`, `page`, `pageSize`)
- `DELETE /deadline-extensions/:id`

Request, DTO, quyền khai báo và vị trí controller: [API_CONTRACT](../API_CONTRACT.md). Phân biệt các [response envelope](../API_CONTRACT.md#envelopes); quyền service có thể hẹp hơn decorator.

## 6. Error Handling — Xử lý lỗi

Lỗi validation/nghiệp vụ phải hiển thị lý do từ server; 401 yêu cầu đăng nhập lại, 403 chặn thao tác ngoài quyền, 409 tải lại dữ liệu khi xung đột. Khi lỗi mạng xảy ra sau thao tác ghi, tải lại trạng thái trước khi cho người dùng lặp thao tác. Không đổi lỗi tải thành kết quả thành công hoặc số liệu 0.

Đối chiếu gap audit trước khi cam kết hành vi lỗi đã được xử lý đầy đủ.

## 7. Edge Cases — Trường hợp biên

- Hết hạn đúng thời điểm.
- Gia hạn cá nhân và lớp cùng tồn tại.
- Sinh viên mới sau kích hoạt.
- Gia hạn còn hiệu lực lúc chốt kỳ.
- Trang chọn sinh viên vượt 100 dòng.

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
| F03-TC-01 | Kiểm chứng hai chuỗi ngày: start ≤ end và start ≤ submission ≤ review ≤ appeal; không tự thêm điều kiện appeal ≤ end | F03-AC-01 | Planned |
| F03-TC-02 | Kiểm chứng: kích hoạt cần rubric PUBLISHED và tạo snapshot sinh viên đang hoạt động, có lớp | F03-AC-02 | Planned |
| F03-TC-03 | Kiểm chứng: gia hạn lưu đối tượng, loại hạn, thời điểm và lý do; thu hồi giữ dấu vết; lọc đối tượng theo Roster kỳ (BL-020) | F03-AC-03; BL-020 | Partially verified (Unit/Component: BL-020 & revoke lock đạt 2 ca dialog thật gồm chuyển trang qua nút bấm đến trang 6 và chọn SV 105, 4 ca backend targets/DTO/100+ roster; chưa kiểm chứng DB/E2E tích hợp) |
| F03-TC-04 | Kiểm chứng: quyền sửa/nộp/phúc khảo dùng hạn hiệu lực, web không bị hạn gốc phủ định quyền gia hạn (BL-010); chốt kỳ bị chặn khi còn gia hạn phúc khảo hiệu lực (BL-006) | F03-AC-04; BL-006; BL-010 | Partially verified (Unit/Hook: BL-006 đạt 12 ca backend gồm 3 ca lock concurrency có barrier 2 chiều, BL-010 đạt 4 ca hook thật gồm RETURNED/hết hạn khi pending refresh/lỗi 500; chưa kiểm chứng DB/E2E tích hợp) |
| F03-TC-05 | Kiểm chứng: CLOSED chỉ xem; endpoint reopen chỉ cho ADMIN mở để đính chính có lý do | F03-AC-05 | Planned |
| F03-TC-06 | Mở kỳ với bản PUBLISHED kế thừa. Khi còn nháp, yêu cầu xác nhận đúng phiên bản và tạo roster theo bản đã chọn. | F03-AC-06; DEC-006; REQ-002 | Đạt trên PostgreSQL 17 |

Bổ sung ca biên ở mục 7 và regression của từng BL liên quan; xem [TEST_PLAN](../TEST_PLAN.md) để chọn môi trường và bằng chứng. Không gán Passed nếu chưa chạy.

## 10. Definition of Done — Điều kiện hoàn thành

- [ ] Tất cả AC liên quan được chứng minh bằng kiểm tra phù hợp.
- [ ] Test happy path, sai quyền, trạng thái và ca biên liên quan đã có kết quả.
- [ ] Gap audit liên quan được xử lý hoặc có quyết định chấp nhận rõ ràng.
- [ ] API/quy tắc/spec/backlog và nhật ký được cập nhật theo thay đổi thực tế.
- [ ] Ghi rõ giới hạn kiểm chứng; không còn lỗi Critical/High chưa được xử lý hoặc chấp nhận trong phạm vi bàn giao.

## 11. Out of Scope — Ngoài phạm vi

Tự mở lại kỳ CLOSED và tự đưa sinh viên mới vào roster chưa được hỗ trợ.

Đợt khởi tạo tài liệu không thay đổi application code, schema hoặc dữ liệu và không tự thực hiện gợi ý sửa trong audit.


## Bổ sung F03 theo [DEC-018](../DECISIONS.md#dec-018)

Hạn cá nhân ưu tiên lớp snapshot và kỳ. Thử cấp rồi thu hồi REVIEW, so quyền UI và API trước và sau hạn. Nghiệm thu khi Web và API cùng áp dụng quy tắc. Xem [kiểm chứng và giới hạn](../TEST_PLAN.md#bl038-042).
