# EduPoint · Kế hoạch sửa nghiệp vụ ngày 15/12/2026

Rà soát ngày 14/12 từ mã nguồn và tài liệu cho kỳ bật `workflowEnabled`. Các mục dưới đây là đề xuất, chưa sửa ứng dụng. **Ưu tiên bảo vệ quyền nộp khi công bố riêng Khoa**, sau đó sửa phúc khảo, hạn trả phiếu và bố cục hoạt động.

## 1. Luồng hiện có và căn cứ

Web gọi [apiClient](../apps/web/src/lib/apiClient.ts) → NestJS kiểm vai trò → service kiểm phạm vi và trạng thái → Prisma lưu phiếu, bàn giao và bản công bố. [WorkflowController](../apps/backend/src/evaluation-workflow/workflow.controller.ts#L25) phân quyền gửi cho Khoa, trả kết quả và công bố cho Admin/CTSV. Đối chiếu [quy tắc dự án](BUSINESS_RULES.md) và [các quyết định](DECISIONS.md). Chưa có căn cứ kết luận toàn bộ luồng đã khớp quy chế Trường.

| Bước | Hành vi quan sát được | Căn cứ |
|---|---|---|
| Mở kỳ và tự đánh giá | Dùng rubric hiện hành theo DEC-006. Quyền theo danh sách lớp/Khoa của kỳ. Hạn ưu tiên cá nhân → lớp trong kỳ → hạn chung. Phiếu thường cần ACTIVE, nộp xong khóa sửa. | R-05–07, [hạn](../apps/backend/src/deadline-extensions/deadline-extensions.service.ts#L27), [quyền sửa](../apps/backend/src/evaluation-workflow/workflow.service.ts#L107) |
| Xét hồ sơ | Với rubric có phiên bản, Khoa có thể duyệt minh chứng ngay khi phiếu SUBMITTED. Duyệt cần lý do, từ chối cần căn cứ, yêu cầu bổ sung cần nội dung thiếu. Xác minh và chốt điểm là thao tác riêng. | R-14–15, [duyệt](../apps/backend/src/reviews/reviews.service.ts#L181), [chốt](../apps/backend/src/assessments/assessments.service.ts#L663) |
| Trả và bổ sung | Khoa trả cả phiếu cho SV kèm lý do. Phiếu RETURNED có cửa sổ sửa đến hạn REVIEW hiệu lực. Bổ sung một minh chứng dùng hạn yêu cầu, nếu trống dùng hạn chấm chung. | R-11, [trả phiếu](../apps/backend/src/assessments/assessments.service.ts#L498), [bổ sung](../apps/backend/src/evidence/evidence.service.ts#L713) |
| Bàn giao | Khoa gửi khi đã nộp, đủ kết quả chốt và không còn minh chứng hoặc đơn chờ. SENT khóa sửa. Ghi nhận không nộp phải qua hạn hiệu lực và không có phiếu SUBMITTED/RETURNED. | R-17–18, [gửi](../apps/backend/src/evaluation-workflow/workflow.service.ts#L315), [không nộp](../apps/backend/src/evaluation-workflow/workflow.service.ts#L357) |
| Công bố | Admin có thể trả kết quả cho Khoa. Công bố xét SENT/EXCLUDED và đơn chờ theo phạm vi. Bản công bố giữ theo revision. | R-19, [trả Khoa](../apps/backend/src/evaluation-workflow/workflow.service.ts#L342), [công bố](../apps/backend/src/evaluation-workflow/workflow.service.ts#L483) |
| Phúc khảo | SV gửi cho kết quả thuộc mình đã công bố, còn hạn, không trùng đơn chờ cùng đối tượng. Khoa đúng phạm vi giải quyết kèm lý do. Chấp thuận mở lại tiêu chí, xóa điểm chốt tại bản làm việc, Khoa phải chấm và gửi lại để Admin công bố bản mới. Từ chối giữ kết quả đã công bố. | R-21, [tạo đơn](../apps/backend/src/appeals/appeals.service.ts#L91), [xử lý](../apps/backend/src/appeals/appeals.service.ts#L114) |
| Hiệu chỉnh và đóng | Admin có đường yêu cầu hiệu chỉnh sau công bố. Khi đóng phải hết thời gian phúc khảo kể cả gia hạn liên quan, hết đơn chờ và đã công bố phiên bản mới nhất của các phiếu gửi. | R-20/22, [hiệu chỉnh](../apps/backend/src/evaluation-workflow/workflow.service.ts#L374), [điều kiện](../apps/backend/src/evaluation-workflow/workflow.service.ts#L284), [đóng](../apps/backend/src/evaluation-workflow/workflow.service.ts#L529) |

## 2. Có nên đợi hết hạn mới duyệt?

**Đề xuất cho phép Khoa duyệt sớm từng phiếu đã nộp.** Ví dụ hạn nộp ngày 10, SV nộp ngày 7 thì Khoa có thể phát hiện thiếu giấy ngày 8, SV còn thời gian bổ sung. Giao diện nên tách “Chờ nộp”, “Đã nộp, chờ duyệt”, “Chờ bổ sung”, “Đủ điều kiện gửi” và “Đã gửi”.

[Quyền sửa của Khoa](../apps/backend/src/evaluation-workflow/workflow.service.ts#L91) và [điều kiện gửi](../apps/backend/src/evaluation-workflow/workflow.service.ts#L319) chưa buộc đợi hết hạn nộp hoặc tự khóa khi quá hạn chấm. REVIEWING còn được đặt khi công bố tạm. Không dùng riêng trạng thái này làm điều kiện bắt đầu duyệt vì phải có kết quả Khoa trước khi công bố.

**CTSV và Khoa cần chốt** thời điểm cho phép xem, duyệt, chốt, gửi và công bố. Nếu bắt buộc đợi hết hạn, cần xác định dùng hạn từng SV hay toàn đợt, rồi kiểm cả API duyệt, chốt đơn, chốt lô và gửi. Nếu khóa sau hạn chấm, cần đường xử lý phiếu trả lại, phúc khảo được chấp thuận và hiệu chỉnh. Đây là câu hỏi chính sách.

## 3. Danh sách sửa theo ưu tiên

Mã BL dưới đây dùng để theo dõi trong bản rà soát này. Confirmed nghĩa là thấy trực tiếp trong code. Các ca hồi quy đều chưa chạy.

### BL-038 · High · Confirmed · F03/F10 · Công bố một Khoa khóa nộp toàn kỳ

- [ ] [Nút công bố riêng](../apps/web/src/components/EvaluationBoard.tsx#L294) → [API có facultyId](../apps/backend/src/evaluation-workflow/workflow.controller.ts#L41) → [lọc theo Khoa](../apps/backend/src/evaluation-workflow/workflow.service.ts#L491) nhưng [đổi cả kỳ sang REVIEWING](../apps/backend/src/evaluation-workflow/workflow.service.ts#L523). [Phiếu thường cần ACTIVE](../apps/backend/src/evaluation-workflow/workflow.service.ts#L115).
- **Tác động.** Khoa A gửi đủ, Admin công bố A. SV Khoa B đang soạn, còn hạn hoặc được gia hạn riêng, mất quyền sửa và nộp. Theo F03-AC-04 và R-07, phải bảo toàn cửa sổ hiệu lực của B.
- **Đề xuất.** Tách trạng thái công bố từng Khoa khỏi trạng thái nhận bài toàn kỳ. Phương án ngắn hạn là chặn thao tác làm đóng cửa sổ còn hiệu lực của Khoa khác và giải thích lý do. Kiểm trong transaction, dùng chung với điều kiện hiển thị trên Web.
- **Hồi quy.** Hai Khoa, B còn hạn chung, gia hạn lớp, gia hạn cá nhân rồi hết hạn. Kiểm lưu và nộp thật ở B, quyền xem đúng bản của A, công bố lặp và chốt toàn kỳ. Thử cả trường hợp A chỉ có EXCLUDED.

### BL-039 · Medium · Confirmed · F06/F11 · Hai màn hình gửi phúc khảo khác nhau

- [ ] [Chi tiết minh chứng](../apps/web/src/pages/student/EvidenceDetail.tsx#L174) chỉ xét APPROVED để hiện nút, trong khi [API](../apps/backend/src/appeals/appeals.service.ts#L101) cần bản công bố và hạn hợp lệ. SV có thể thấy nút trước khi công bố rồi bị từ chối.
- [ ] [Form chỉ hỏi lý do](../apps/web/src/pages/student/EvidenceDetail.tsx#L539) nhưng [tự gửi điểm AI](../apps/web/src/pages/student/EvidenceDetail.tsx#L96) vào [trường điểm SV mong muốn](../apps/backend/prisma/schema.prisma#L740). Khi có gợi ý, [service lưu giá trị này](../apps/backend/src/appeals/appeals.service.ts#L107). Dữ liệu có thể sai ý SV dù không trực tiếp thay điểm chính thức.
- **Đề xuất.** Dùng chung quyền và form với [trang phúc khảo](../apps/web/src/pages/student/Appeals.tsx#L48), giữ đúng kỳ, tiêu chí và liên kết minh chứng. Bỏ requestedScore nếu SV chưa chủ động nhập. Trước công bố hiển thị hướng dẫn bổ sung nếu có yêu cầu.
- **Hồi quy.** Thử hai màn hình trước/sau công bố, đang gia hạn, hết hạn, CLOSED, đơn trùng, minh chứng bị từ chối có tiêu chí đã công bố. So payload và bản ghi khi AI có điểm. Kiểm Khoa khác và Admin không giải quyết thay Khoa phụ trách.

### BL-040 · Medium · Confirmed · F03/F05 · Hộp nộp lại hiển thị sai loại hạn

- [ ] [Kiểm trước nộp](../apps/backend/src/assessments/assessments.service.ts#L377) lấy SUBMISSION và [trả làm effectiveDeadline](../apps/backend/src/assessments/assessments.service.ts#L447) cho [hộp xác nhận](../apps/web/src/pages/student/ScoreReport.tsx#L1208). Quyền RETURNED lại xét [REVIEW](../apps/backend/src/evaluation-workflow/workflow.service.ts#L114).
- **Tác động và sửa.** Hết hạn nộp ngày 10, được trả phiếu ngày 11 để sửa đến 15 nhưng hộp vẫn báo ngày 10. Theo R-07, dùng cùng phép xác định cửa sổ cho quyền sửa, kiểm trước nộp và nộp lại. Hiện rõ nguồn gia hạn.
- **Hồi quy.** Phiếu thường và RETURNED trước, đúng, sau hạn. Kiểm ngày hiển thị và kết quả API khi gia hạn cá nhân khác hạn lớp.

### BL-041 · Medium · Potential · F03/F06/F07 · Yêu cầu bổ sung có thể không còn thời gian thực hiện

- [ ] [Khoa tạo yêu cầu](../apps/backend/src/reviews/reviews.service.ts#L218) có thể để trống hạn. [SV bổ sung](../apps/backend/src/evidence/evidence.service.ts#L713) khi đó dùng hạn chấm chung. Một SV có gia hạn REVIEW còn hiệu lực có thể sửa phiếu đã trả nhưng bị từ chối bổ sung tệp.
- **Cần CTSV chốt** gia hạn REVIEW có áp dụng cho từng yêu cầu không và hạn riêng có được vượt hạn chấm không. Sau khi chốt, hiển thị cùng hạn cho hai bên và ngăn tạo yêu cầu đã hết thời gian. Thử hạn trống, hạn riêng, gia hạn rồi thu hồi, SENT và CLOSED.

## 4. F08/F15 · Đề xuất màn hình “Hoạt động & danh sách tham gia”

**Nên gộp cách thao tác.** Hiện đã có [hai tab](../apps/web/src/pages/officer/InternalActivities.tsx#L486), [chọn tiêu chí](../apps/web/src/pages/officer/InternalActivities.tsx#L899), [dán MSSV](../apps/web/src/pages/officer/InternalActivities.tsx#L668) và [xác nhận](../apps/web/src/pages/officer/InternalActivities.tsx#L340). [Nhập dữ liệu theo hoạt động](../apps/web/src/pages/officer/ImportGroundingData.tsx#L340) cũng đã gọi [dịch vụ thêm người tham gia](../apps/backend/src/grounding-import/grounding-import.service.ts#L608). Giữ [nguồn xác minh ngoài trường](../apps/web/src/pages/officer/ReviewDetail.tsx#L950) riêng cho cán bộ kiểm tra từng minh chứng.

1. **Tạo hoạt động.** Chọn kỳ, tên, ngày, đơn vị, nguồn trong/ngoài trường và mục rubric. Đưa nguồn thành bộ lọc trên một danh sách. Chỉ cho chọn mục có công thức hỗ trợ, hiện là 8, 9, 10, 12. [Mục 12 cần cấu hình vai trò](../apps/backend/src/activities/activities.service.ts#L188).
2. **Nhập người tham gia.** Cho nhập một MSSV, dán nhiều mã hoặc mở luồng nhập tệp hiện có với đúng kỳ và hoạt động. Giữ số 0 đầu. Cho sửa vai trò từng dòng trước xác nhận. Ví dụ hội thao mục 9 cần phân biệt người thi đấu và cổ vũ.
3. **Xem trước.** Hiển thị hợp lệ, trùng, không tìm thấy, ngoài phạm vi và phiếu khóa. Không lộ danh tính ngoài Khoa. Dán nhanh hiện [ghi danh sách ngay](../apps/web/src/pages/officer/InternalActivities.tsx#L283) ở trạng thái [DRAFT](../apps/backend/prisma/schema.prisma#L177). Phân biệt rõ xem trước chưa ghi, lưu nháp và xác nhận.
4. **Xác nhận.** Chỉ CONFIRMED được dùng tính gợi ý. [Kiểm lại phạm vi và khóa phiếu](../apps/backend/src/activities/activities.service.ts#L192) khi ghi. Theo DEC-008, cùng SV/kỳ/mục/activityId chỉ tính một lần, ưu tiên điểm danh đã xác nhận. Nếu minh chứng thiếu activityId, cảnh báo để cán bộ đối chiếu, tránh tự gộp theo tên.
5. **Thu hồi.** Ghi lý do, tính lại gợi ý, kiểm trạng thái cần xác minh lại và bảo toàn lịch sử. Không thay đổi rubric hay tự chốt điểm.

**Nghiệm thu đề xuất.** Tạo một hội thao, nhập danh sách có mã trùng và vai trò khác nhau, xem trước rồi hủy không ghi dữ liệu. Nhập lại, lưu nháp chưa cộng, xác nhận hai lần không cộng trùng, thêm minh chứng cùng hoạt động, thu hồi và đối chiếu điểm. Thử đổi kỳ sau preview, SV chuyển lớp, phiếu vừa SENT và hai cán bộ xác nhận đồng thời.

## 5. Thứ tự nghiệm thu ngày mai

- [ ] Tái hiện BL-038 trước. Giữ hai Khoa trong cùng kỳ thử nghiệm cách ly.
- [ ] Sửa BL-039 và BL-040. Chốt chính sách thời gian và BL-041 với CTSV. Giữ [Q-07](DECISIONS.md#q-07) về số lần/phạm vi phúc khảo và [Q-09](DECISIONS.md#q-09) về quyền điểm danh Admin ở trạng thái mở.
- [ ] Chạy trọn một vòng nộp → trả → nộp lại → bổ sung → chốt → gửi → Admin trả Khoa → gửi lại → công bố → phúc khảo. Thử cả bác đơn và chấp thuận, công bố lại sau khi hết hạn chung, đối chiếu thông báo, lịch sử, báo cáo và bản xuất theo revision. Kiểm không đóng được khi còn đơn, gia hạn hoặc kết quả chưa công bố lại.
- [ ] Gộp giao diện hoạt động sau khi ổn luồng trên. Tái sử dụng API hiện có, bổ sung kiểm tra ở API nếu thiếu.

**Giới hạn.** Đọc tĩnh theo luồng chính, chưa chạy Web, DB, Storage, AI hay kiểm thử đồng thời. Chưa nghiệm thu toàn bộ phân trang, xuất báo cáo, tài khoản, worker, khôi phục loại trừ và mở lại kỳ. Dùng [TEST_PLAN](TEST_PLAN.md) khi triển khai. Không đánh dấu lỗi đã sửa.
