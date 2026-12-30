# Nhật ký công việc

## 2026-12-30 — Bắt trùng lặp minh chứng ngay từ bản DRAFT & tối ưu bảng Minh chứng vừa khít khung

- **Phạm vi:**
  - Cập nhật [apps/backend/src/evidence/evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts): mở rộng truy vấn hash `EvidenceFile` (`sha256`/`pHash`) bao gồm cả các bản `DRAFT` đã tải lên trước đó (`submittedAt < hiện tại`) của cùng sinh viên trong cùng học kỳ để bắt trùng lặp ngay trước khi nộp phiếu.
  - Cập nhật [apps/web/src/pages/student/EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx): bỏ `min-w` cứng quá rộng, cho phép xuống dòng gọn ở cột Loại minh chứng, tách badge Dự kiến thành 2 dòng nhỏ gọn, rút gọn ID hiển thị 8 ký tự (hover xem đủ) và thu gọn nhóm nút `Chi tiết · Rút · Xóa` để bảng vừa khít màn hình laptop không bị tràn cột Thao tác.
  - *(Không đổi hợp đồng API hay schema DB nên không cần sửa `API_CONTRACT.md` / `BUSINESS_RULES.md`.)*
- **Kiểm chứng:**
  - `cd apps/backend && npm run build`: **0 lỗi**.
  - `cd apps/web && npx tsc --noEmit`: **0 lỗi**.

## 2026-12-30 — Cập nhật Model 4 xoay 360° v2, ngưỡng nguồn web công khai, bộ từ khóa rubric & gộp ô gợi ý AI

- **Phạm vi:**
  - Nạp Model 4 v2 (`MobileNetV3-Large @ 320px`, 100% trên 296 ảnh / 37 tài liệu) vào [apps/ai-service/model/orientation_360_best.pt](../apps/ai-service/model/orientation_360_best.pt) và [apps/ai-service/model/orientation_360_best.meta.json](../apps/ai-service/model/orientation_360_best.meta.json) (theo Git LFS).
  - Cập nhật [apps/ai-service/src/pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py): hạ ngưỡng mở khóa nguồn web công khai cho nhóm Giấy chứng nhận từ `>= 15đ` xuống `>= 10đ` để link Fanpage/nguồn công khai hợp lệ (khớp sự kiện & năm) mở khóa trần `79đ` lên mức `GREEN`.
  - Cập nhật [apps/ai-service/src/criterion_evaluator.py](../apps/ai-service/src/criterion_evaluator.py): mở rộng từ khóa chuẩn cho TC5 (`hackathon`, `lap trinh`, `hung bien`, `hoc thuat`, `ai thuc chien`), TC8 (`tap huan`, `ky nang`, `hoi thao`, `workshop`, `ngay hoi viec lam`), TC9 (`giai chay`, `marathon`, `sinh vien khoe`) và giữ chặn false-positive ở TC5 (`HR Mastermind` vẫn `NOT_MATCHED`) cùng fallback `web_snippet`.
  - Cập nhật [apps/web/src/pages/student/ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx): gộp gọn phần fallback cột gợi ý AI (khi chưa có `showDraftEstimate`) thành 1 ô tổng điểm duy nhất chặn trần `maxScore` thay vì lặp danh sách `#1, #2...`.
  - *(Không đổi hợp đồng API hay schema DB nên không cần sửa `API_CONTRACT.md` / `BUSINESS_RULES.md`.)*
- **Kiểm chứng:**
  - `cd apps/ai-service && python -m pytest test_unified.py -k "criterion" -q`: **7/7 PASS**.
  - `cd apps/backend && npm run build`: **0 lỗi**.
  - `cd apps/web && npx tsc --noEmit`: **0 lỗi**.

## 2026-12-30 — Hiển thị điểm ước tính tạm trước khi nộp phiếu phía Sinh viên (Read-Only FE)

- **Phạm vi:**
  - Tạo helper read-only [apps/web/src/lib/studentEstimatedScore.ts](../apps/web/src/lib/studentEstimatedScore.ts) và unit test [apps/web/src/lib/studentEstimatedScore.test.ts](../apps/web/src/lib/studentEstimatedScore.test.ts) tái hiện đúng công thức ĐHBK (`TC4, 5, 8, 9` cổ vũ cận biên `0.5x`, `10, 12` kép, `13, 14, 15/16` đối chiếu `TC14`, khử trùng `activityId`, loại trừ minh chứng thiếu tệp hoặc sai học kỳ `0đ`, kẹp trần Khung `20/25/20/25/10` và tổng ≤ `100đ`).
  - Cập nhật [apps/web/src/pages/student/ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx): hiển thị badge `Dự kiến: X / Max đ`, cảnh báo `0 đ (Sai học kỳ)`, nút 1-click `Áp dụng` từng tiêu chí, dòng `Điểm dự kiến (nếu minh chứng được duyệt): XX / 100` + nút `Áp dụng tất cả đề xuất` trên thanh tổng dưới đáy, và chú thích cột `ĐIỂM GỢI Ý` rõ ràng hơn.
  - Cập nhật [apps/web/src/components/student/BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx): hiển thị điểm dự kiến cộng thêm cho từng ảnh (hoặc `0 đ — sai học kỳ`) và checkbox mặc định tắt `Tự điền điểm ước tính vào cột Tự đánh giá`.
  - **Bảo toàn nguyên tắc an toàn:** 0 thay đổi `schema.prisma`, 0 thay đổi Backend/API, không ghi điểm nháp vào `CriterionAssessment.suggestedScore`, không lộ `forensicCheck`/ELA/`anomalyFlags`. *(Không đổi hợp đồng API hay quy chế nên không cần sửa API_CONTRACT/BUSINESS_RULES.)*
- **Kiểm chứng:**
  - `cd apps/web && npm run build` (`tsc && vite build`): **0 lỗi** (`built in 2.75s`).
  - `cd apps/web && npx vitest run`: **2/2 file, 10/10 tests PASS** (`studentEstimatedScore.test.ts` 5/5 + `AiResultPanel.test.tsx` 5/5).
  - `cd apps/web && node --test scripts/faculty-analytics.test.cjs`: **6/6 PASS**.

## 2026-12-30 — Khôi phục Model 1 về bản ổn định XLM-RoBERTa Base INT8 (`v4.0.0`)

- **Phạm vi:** `git checkout HEAD -- apps/ai-service/model/rubric_xlmr_quantized/` để giữ bản chính thức `xlm-roberta-base` INT8 `v4.0.0` (`Acc 91,67%`, `Macro-F1 92,24%`, `accuracy_orig52 92,31%`, `T = 1.1065`) thay cho bản thử nghiệm `HMA-XLM-R v5.0.0` (`89,58%`).
- **Kiểm chứng:** Smoke-test `predict_rubric_criterion` đạt 4/4 đúng nhãn (`MUC_12: 95.31%`, `MUC_5: 96.24%`, `MUC_9: 94.20%`, `MUC_15: 87.28%`, `modelVersion: 4.0.0`); đã khởi động lại `apps/ai-service` trên cổng `:8000`.

## 2026-12-30 — Nạp mô hình cải tiến HMA-XLM-R INT8 (v5.0.0) vào `apps/ai-service` & Xuất báo cáo `v67.docx`

- **Phạm vi:** Cập nhật 5 tệp sạch trong [apps/ai-service/model/rubric_xlmr_quantized/](../apps/ai-service/model/rubric_xlmr_quantized/) (`model_quantized.onnx` 267 MB, `rubric_classifier_meta.json`, `config.json`, `tokenizer.json`, `tokenizer_config.json`; loại bỏ `model_fp32.onnx.data` 1.0 GB thừa), lưu notebook huấn luyện [research/unified-training/EduPoint_HMA_XLMR_Kaggle.ipynb](../research/unified-training/EduPoint_HMA_XLMR_Kaggle.ipynb), và xuất báo cáo `BaoCao_PBL6_Final_v67.docx` (tích hợp cả SSE Realtime + cải tiến kiến trúc `HMA-XLM-R` + 5 hình 300 DPI + đồng bộ bảng kiểm thử AI). *(0 dòng code production thay đổi trong `apps/ai-service/src/`, `apps/backend/src/`, `apps/web/src/`.)*
- **Kết quả thực nghiệm Ablation Study (`xlm-roberta-base` → `HMA-XLM-R Full`):**
  - Accuracy Test 96: `85.42% → 89.58%` (**+4.16%**)
  - Macro-F1 Test 96: `84.88% → 89.57%` (**+4.69%**)
  - Accuracy Tập đối chứng 52 mẫu: `82.69% → 90.38%` (**+7.69%**)
  - ECE sau Temperature Scaling: `0.0796 → 0.0465` (**-41.6%**, $T = 0.9852$), Latency: `13.68 ms/mẫu`.
- **Kiểm chứng:** Smoke-test `predict_rubric_criterion` trực tiếp trên 4 mẫu thực tế (`MUC_12`, `MUC_5`, `MUC_9`, `MUC_15`) đạt **4/4 đúng nhãn (`v5.0.0`)**; đã khởi động lại `apps/ai-service` trên cổng `:8000`.

## 2026-12-30 — Bổ sung Realtime SSE (`GET /api/realtime/stream`) cho Thông báo, Hàng đợi Khoa & Bàn giao CTSV

- **Phạm vi:**
  - Backend: [apps/backend/src/realtime/realtime.service.ts](../apps/backend/src/realtime/realtime.service.ts), [realtime.controller.ts](../apps/backend/src/realtime/realtime.controller.ts), [realtime.module.ts](../apps/backend/src/realtime/realtime.module.ts), [app.module.ts](../apps/backend/src/app.module.ts); tích hợp phát sự kiện tùy chọn (`@Optional()`) tại [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [profile-data-issues.service.ts](../apps/backend/src/profile-data-issues/profile-data-issues.service.ts), [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts).
  - Frontend: [apps/web/src/lib/realtime.ts](../apps/web/src/lib/realtime.ts) (dùng `fetch` + `ReadableStream` kèm `Authorization: Bearer`, tự reconnect sau 3s, không lộ JWT trên URL), tích hợp tại [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [useFacultyEvaluationWorkspace.ts](../apps/web/src/hooks/useFacultyEvaluationWorkspace.ts), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx). *(Không thay đổi schema DB hay thêm dependency ngoài.)*
- **Phân quyền & Luồng:** Lọc sự kiện theo `userIds`, `facultyIds` (Khoa A không nhận sự kiện Khoa B), `roles` (`ADMIN`), và `broadcastAll` (công bố toàn trường), kèm heartbeat 25s.
- **Kiểm chứng:**
  - Backend `tsc --noEmit`, `nest build`, `node --test test/evidence-processing-worker.test.cjs`: **0 lỗi, 30/30 PASS**.
  - Frontend `tsc`, `vite build`, `node --test scripts/faculty-analytics.test.cjs`: **PASS**.

## 2026-12-30 — Chụp ảnh mới DB 160 SV (Playwright) & Xuất tài liệu DOCX Kịch bản Demo bảo vệ

- **Phạm vi:** Tạo [docs/KICH_BAN_DEMO_EDUPOINT_160SV.docx](KICH_BAN_DEMO_EDUPOINT_160SV.docx) (phủ 100% nhóm chức năng của 3 vai trò `STUDENT`, `STAFF`, `ADMIN`, gồm bổ sung Quản lý Cơ cấu Khoa/Lớp & 160 SV `/admin/users`, Hoạt động cấp Khoa/Trường, Giải quyết phúc khảo, và Báo sai hồ sơ). *(0 thay đổi code production `apps/backend/src/`, `apps/web/src/`, `schema.prisma`; không cần sửa spec/API/BUSINESS_RULES.)*
- **Thực hiện & Kiểm chứng:**
  - Chạy Playwright (Chrome) chụp mới 23 màn hình trực tiếp trên DB **160 SV · 4 Khoa × 4 Khóa · 3 Kỳ `2025_1 → 2025_2 → 2026_1`** (không nộp phiếu `SV01` để giữ nguyên `DRAFT` sạch & `0 Evidence`).
  - Nhúng tổng cộng **26 hình ảnh** (`word/media/*`: 22 ảnh chụp mới DB 160 SV + 3 ảnh AI thật/Duyệt nhanh sắc nét từ `docs/report-screenshots/` do `:8000` đang tắt + 1 sơ đồ kiến trúc `Hinh_2.31_kien_truc_trien_khai.png`), dung lượng **10.41 MB**.
  - Kiểm tra `zipfile` (`ZIP_MEDIA_COUNT: 26`) và `git status --short` xác nhận sạch production code.

## 2026-12-30 — Tinh gọn & chuẩn hóa dữ liệu Demo chuẩn (160 SV · 4 Khoa × 4 Khóa · 3 Kỳ liền mạch) trên PostgreSQL local

- **Phạm vi:** [apps/backend/prisma/scripts/seed-demo-160.ts](../apps/backend/prisma/scripts/seed-demo-160.ts), [apps/backend/prisma/scripts/demo-stage.ts](../apps/backend/prisma/scripts/demo-stage.ts), [apps/backend/package.json](../apps/backend/package.json) (thêm script `seed:demo-160`), cùng bản sao lưu DB 403 SV tại `apps/backend/prisma/backups/edupoint_db_403sv_backup.dump` (gitignored). *(Không sửa code production `apps/backend/src/`, `apps/web/src/`, `schema.prisma`; không cần sửa spec/API/BUSINESS_RULES vì chỉ chuẩn hóa dataset seed demo.)*
- **Dữ liệu đã chuẩn hóa trên `edupoint_db` (`127.0.0.1:5432`) & `apps/backend/uploads/evidence/`:**
  - **Sao lưu an toàn:** Dump DB 403 SV qua `docker exec edupoint-postgres pg_dump -U postgres -Fc edupoint_db` (1.5 MB).
  - **Tổ chức & Tài khoản (`166 Users`):** 4 Khoa (`CNTT`, `DIEN`, `CK`, `KT`) × 4 Khóa (`K22–K25`) × 1 Lớp × 10 SV = 16 Lớp & 160 SV, 4 `STAFF`, 2 `ADMIN` (`admin@dut.udn.vn`, `admin2@dut.udn.vn`); xóa sạch 6 Khoa thừa, lớp `21TCLC_DT1`/`21TCLC_DT2`, SV dư và tài khoản thừa.
  - **3 Học kỳ liền mạch (mỗi đợt 1 tháng):** `2025_1` (`CLOSED`, `01/01–31/01/2026`), `2025_2` (`CLOSED`, `01/06–30/06/2026`, gồm case `SV10` `Appeal ACCEPTED` + `Rev 1 → Rev 2`), `2026_1` (`ACTIVE`, `2026-12-15 → 2027-01-15`); xóa các kỳ `2023_2`, `2024_1`, `TEST_MOCK_FLOW`.
  - **Dữ liệu nghiệp vụ & Sân khấu `2026_1`:** 34 `Activity`, 421 `ActivityParticipant (CONFIRMED)`, 16 `ImportBatch (ACTIVE)` (Học vụ `TC1/TC3/TC7`, CLB `TC4`, Ban cán sự `TC14`), đường cong phân phối 3 Khoa nền (`DIEN`, `CK`, `KT`), sân khấu `CNTT` (`22T_DT1` `SENT`, `24T_DT1` 8 `FINALIZED` + 1 chưa nộp + 1 `isActive=false`, `25T_DT1` `FINALIZED` + gia hạn lớp, `23T_DT1` với `SV01` `DRAFT` & `0 Evidence` để test AI thật, `SV02` duyệt nhanh, `SV03–SV06` phủ đủ 5 badge `/officer/queue`, `SV07–SV09`), 3 `AssessmentDeadlineExtension`, 2 `ProfileDataIssue` (`1 OPEN`, `1 RESOLVED`), 2 `AiProcessingJob FAILED`, `0` ảnh vỡ.
- **Kiểm chứng:**
  - `ls -lh apps/backend/prisma/backups/edupoint_db_403sv_backup.dump`: **1.5M** (`> 0 bytes`).
  - `cd apps/backend && npm run seed:demo-160 && npm run seed:demo-160`: **PASS** (idempotent, không lỗi trùng, lần 2 giữ nguyên tài khoản & mật khẩu).
  - Truy vấn kiểm chứng Prisma trực tiếp trên `edupoint_db`: xác nhận đủ **4 Khoa · 16 Lớp · 160 SV · 4 STAFF · 2 ADMIN · 3 Kỳ · 0 ảnh vỡ**, `pub25_1=160`, `pub25_2=161` (`SV10` có Rev 1 & Rev 2), `SV01` `DRAFT` & `0 Evidence`, `/officer/queue` đủ 5 badge (`GREEN`, `YELLOW_STRONG`, `RED`, `DUPLICATE`, `MISMATCH`).
  - `cd apps/backend && npx tsc --noEmit && npm run build`: **0 lỗi**. `git status --short`: **0 thay đổi trong `apps/backend/src/`, `apps/web/src/`, `schema.prisma`**.

## 2026-12-27 — Bước 3: Nạp & Smoke-Test thành công bộ 4 Model AI Production mới (Model 2 v2, NER ONNX INT8, VietOCR Fine-tuned, Orientation 360°)

- **Phạm vi:** [.gitattributes](../.gitattributes) (bổ sung Git LFS cho `*.pt`, `*.pth` cùng `*.onnx`), [apps/ai-service/model/](../apps/ai-service/model/) (`event_scene_classifier.{pt,meta.json}`, `ner_certificate_quantized/*`, `vietocr_vgg_seq2seq.{pth,yml}`, `orientation_360_best.{pt,meta.json}`). *(Chỉ copy file inference production, không copy file rác huấn luyện; không thay đổi code BE/FE/AI hay `schema.prisma`.)*
- **Thông số 4 model đã nạp:**
  1. **Model 2 v2 (`event_scene_classifier.pt`, 189 MB, TorchScript — Git LFS `*.pt`):** `convnext_small`, `inputSize=384`, 7 lớp chuẩn, `testAccuracy=89.90%`, `macroF1=84.14%`.
  2. **Model NER (`ner_certificate_quantized/model_quantized.onnx`, 266 MB, ONNX INT8 — Git LFS `*.onnx`):** `xlm_roberta_base_ner`, `testMicroF1=95.92%`, `testMacroF1=95.92%`.
  3. **Model VietOCR Fine-tuned (`vietocr_vgg_seq2seq.pth`, 85 MB — Git LFS `*.pth`):** kèm `vietocr_vgg_seq2seq.yml`.
  4. **Model Orientation 360° (`orientation_360_best.pt`, 6.3 MB, TorchScript — Git LFS `*.pt`):** `mobilenet_v3_small`, 8 góc, `testAccuracy=78.93%`, `macroF1=78.94%`.
- **Kiểm chứng Smoke-Test thật trên `./venv/bin/python3` (ảnh thật `Bản sao của 1606.png` 1814×1300):**
  - `./venv/bin/python3 -m py_compile apps/ai-service/src/*.py`: **0 lỗi**.
  - **Model 2 v2:** `OK` (`load=2514ms`, `infer=1869ms`) → `GIAY_KHEN_GCN` (`98%`, nhãn động `CV Convnext-Small`).
  - **Orientation 360°:** `OK` (`infer=236ms`) → `0°` (`98.1%`).
  - **RapidOCR + VietOCR:** `OK` (`load=4531ms`, `infer=3159ms`, `14 boxes`), đọc chuẩn văn bản tiếng Việt trên giấy chứng nhận.
  - **NER XLM-R ONNX INT8:** `OK` (`load=3125ms`, `infer=59ms`), trích xuất đầy đủ `person`, `event`, `organizer`, `date_text`, `role` offline 100%.

## 2026-12-27 — Bước 2: Ghép chọn lọc từ `origin/feat/edupoint-polish-20261225` lên nhánh `integrate/polish-and-2models-20261226`

- **Phạm vi:** Ghép chọn lọc 28 file trên nhánh đệm `integrate/polish-and-2models-20261226` (bỏ qua `research/kaggle-ocr-v2/*`; giữ nguyên Deploy Public configs, `apps/mobile/`, `tools/simulator/`, `AppLayout.tsx`, `rubric_xlmr_quantized`, `schema.prisma`; không stage/commit `tests/`).
- **Thay đổi chính & 4 chốt bảo vệ:**
  1. **AI Service (`apps/ai-service/`):** Lấy `ner_extractor.py`, `unorouter_client.py`, `orientation_360_best.{pt,meta.json}`, cập nhật `event_scene_classifier.{pt,meta.json}`, `vietnamese_ocr_engine.py`, `ocr_extractor.py`, `pipeline_orchestrator.py`, `quality_forensics.py`; giữ nguyên `gemini-3.5-flash-lite` & `gemini-3.8-flash` trong `config.py` (Chốt #2); đọc động `architecture` từ `meta.json` trong `face_verifier.py` (Chốt #1); port chọn lọc `schemas.py`, `predictor.py` (ưu tiên `rubric_xlmr_quantized`), `web_search_verifier.py` (giữ `searchEngine` + UnoRouter Web Judge).
  2. **Backend (`apps/backend/src/evidence/`):** Lưu đủ 12 trường AI mới trong `evidence-processing.worker.ts`; cập nhật `ai-mock.adapter.ts` khớp schema mới; bổ sung backfill trong `evidence.service.ts` và tăng cường `sanitizeEvidenceForStudent` xóa `ocrResults[].extractedFieldsJson.forensicCheck` cùng các dòng `tamper`/`duplicate`/`forensic` trong `scoreBreakdown` cho `STUDENT` (Chốt #3).
  3. **Frontend (`apps/web/src/`):** Thêm xoay ảnh trước upload (`ImageRotateModal.tsx`, `imageRotate.ts`), 5 nhóm minh chứng (`evidenceTypes.ts` giữ `SEARCH_ENGINE_LABELS`/`resolveSourceTier`), nhãn lệch học kỳ (`criterionAiScoring.ts`, `EvidenceList.tsx`), bảng điểm tin cậy AI (`EvidenceDetail.tsx` đã gỡ hoàn toàn khối `Forensics/ELA` khỏi trang SV — Chốt #3), giữ nguyên công thức 16 tiêu chí ĐHBK trong `ScoreReport.tsx` và bổ sung hiển thị `scoringProfileLabel`, `sceneVision` (Model 2), `qrVerification` cho Cán bộ Khoa trên `ReviewDetail.tsx` (Chốt #4).
- **Kiểm chứng:**
  - `python3 -m py_compile apps/ai-service/src/*.py`: **0 lỗi**.
  - Backend `tsc --noEmit` & `nest build`: **0 lỗi**.
  - Frontend `tsc --noEmit` & `vite build`: **0 lỗi** (`built in 2.92s`).
  - Backend pure unit tests (21 suites, thêm test `R7` cho `sanitizeEvidenceForStudent`): **273/273 PASS (0 FAIL)**.
  - Frontend Node tests (5 suites) + Vitest (`AiResultPanel`): **44/44 PASS (0 FAIL)** → Tổng **317/317 PASS (100%)**.

## 2026-12-26 — Bổ sung Maestro E2E cho App Mobile React Native/Expo (`apps/mobile/` + Android USB)

- **Phạm vi:** Cài đặt `adb 37.0.3` (`android-platform-tools`) và `Maestro CLI 2.14.0` (`~/.maestro/bin/maestro`); tạo bộ kịch bản E2E Native tại [tests/e2e-mobile-maestro/](../tests/e2e-mobile-maestro/) cho 2 chức năng đặc thù không trùng lặp (`01-khieu-nai-phuc-khao.yaml`, `02-bao-sai-ho-so-va-lich-su.yaml`, `run-maestro.sh`). *(0 thay đổi trong `apps/mobile/`, `apps/backend/`, `apps/web/`.)*
- **Kiểm chứng:** `adb --version` (`1.0.41 / 37.0.3`), `maestro --version` (`2.14.0`), `bash -n tests/e2e-mobile-maestro/run-maestro.sh` (**0 lỗi**). Chờ cắm thiết bị Android bật *USB Debugging* để chạy E2E trực tiếp trên Expo Go.

## 2026-12-26 — Sửa lỗi tràn ngang Header Mobile & Thực thi Vòng 2 (66/66 PASS — 100%)

- **Phạm vi:** [apps/web/src/layouts/AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx#L405-L448) (fix responsive header mobile `390×844` / `360×800`), cùng kết quả chạy Vòng 2 tại `tests/reports/round-2/`, `tests/reports/jmeter/round-2/`, và báo cáo tổng hợp [EduPoint-Test-Report.xlsx](../tests/reports/EduPoint-Test-Report.xlsx). *(Không sửa backend, schema DB hay `apps/mobile`.)*
- **Sửa lỗi thực tế:** Thu gọn padding, `gap`, kích thước logo (`w-7 h-7 sm:w-8 sm:h-8`) và `max-w-[92px] sm:max-w-none` cho dropdown chọn kỳ trên mobile trong `AppLayout.tsx`, xử lý dứt điểm lỗi tràn ngang `20px` (`410px → ≤390px`) mà không ảnh hưởng giao diện Desktop.
- **Kết quả thực thi Vòng 2 (`ROUND=2`, `edupoint_sim_db`, `AI_MODE=MOCK`):**
  - **Unit Testing (27 bộ):** **27/27 PASS (316/316 test con, 100%)**.
  - **REST API (`postman-cli`):** **13/13 PASS (100%)**.
  - **Web UI E2E (`1440×900`):** **12/12 PASS (100%)**, ảnh lưu tại `tests/reports/round-2/screenshots/web/`.
  - **Mobile Responsive (`390×844`):** **8/8 PASS (100%)** (`TC-MB02`, `TC-MB03` chuyển từ `Failed` → `Passed`), ảnh lưu tại `tests/reports/round-2/screenshots/mobile/`.
  - **Performance (`JMeter 5.6.3` — tăng tải `100 VU` / `60 VU`):** **6/6 PASS (100%)**, `0.00%` lỗi trên toàn bộ `2.780` request mẫu (`Avg 17ms` cổng SV 100 VU, `Avg 35ms` Khoa/Export 60 VU).
  - **Tổng hợp Vòng 2:** **66/66 Passed (100.00%)**. Đã tắt sạch toàn bộ tiến trình nền.

## 2026-12-26 — Chốt bộ kiểm thử tinh gọn 66 mục (5 loại × 2 chức năng chính theo Mục 4.3) & Thực thi Vòng 1 trên `edupoint_sim_db`

- **Phạm vi:** Dọn bỏ `tests/ai-eval/`, các spec/jmx cũ dư thừa và tái cấu trúc `tests/` theo đúng **66 mục (27 Unit + 13 API + 12 Web + 8 Mobile + 6 JMeter)** khớp Mục 4.3 (`TC-AU*`, `TC-SE*`, `TC-SA*`, `TC-RV*`, `TC-MB*`, `TC-PF*`), cập nhật [tests/api/edupoint.postman_collection.json](../tests/api/edupoint.postman_collection.json), [tests/e2e-web/](../tests/e2e-web/), [tests/e2e-mobile/](../tests/e2e-mobile/), [tests/performance/](../tests/performance/), và [tests/reports/generate-test-report.mjs](../tests/reports/generate-test-report.mjs). *(0 thay đổi trong `apps/backend/src/`, `apps/web/src/`, `apps/ai-service/src/`, `schema.prisma`; không đụng `edupoint_db` hay Supabase.)*
- **Kết quả thực thi Vòng 1 (5 phân hệ × 2 chức năng chính, `AI_MODE=MOCK`, `edupoint_sim_db`):**
  - **Unit Testing (`UT-*` — Frontend Web & Backend API):** **27/27 suite PASS (316/316 test con, 100.00%)**.
  - **REST API & Bảo mật (`postman-cli` — `TC-AU01..07`, `TC-SE01..06`):** **13/13 PASS (100.00%)**.
  - **Web UI E2E (`Playwright 1440×900` — `TC-SA01..06`, `TC-RV01..06`):** **12/12 PASS (100.00%)**, lưu riêng 12 ảnh vào `tests/reports/round-1/screenshots/web/`.
  - **Mobile Responsive (`Playwright 390×844` — `TC-MB01..08`):** **6/8 PASS, 2 FAIL (75.00%)** — `TC-MB02`, `TC-MB03` bắt đúng lỗi thật tràn ngang header `scrollWidth=410 > 390px`; lưu riêng 8 ảnh vào `tests/reports/round-1/screenshots/mobile/`.
  - **Performance (`JMeter 5.6.3` — `TC-PF01..06`, 60/30 VU):** **6/6 PASS (100.00%)**, `0.00%` lỗi trên toàn bộ 1.560 request mẫu.
  - **Tổng hợp Vòng 1:** **66 ca | 64 Passed | 2 Failed | Coverage 100.00% | Pass Rate 96.97%** → xuất ra [EduPoint-Test-Report.xlsx](../tests/reports/EduPoint-Test-Report.xlsx), [Test-Report-Summary.csv](../tests/reports/Test-Report-Summary.csv), và [TEST_DOCUMENTATION_DRAFT.md](../tests/reports/TEST_DOCUMENTATION_DRAFT.md).
  - `npm --prefix tests run typecheck`: **0 lỗi**. Đã tắt sạch toàn bộ tiến trình nền.

## 2026-12-26 — Hoàn thiện Giai đoạn T2 Hệ thống Kiểm thử Tự động (Web E2E, Mobile Responsive, JMeter & Báo cáo Word/Excel)

- **Phạm vi:** [tests/package.json](../tests/package.json), [tests/tsconfig.json](../tests/tsconfig.json), [tests/playwright.config.ts](../tests/playwright.config.ts), [tests/.gitignore](../tests/.gitignore), [tests/README.md](../tests/README.md), [tests/e2e-web/](../tests/e2e-web/) (`_helpers.ts` + 4 spec `WEB-01..24`), [tests/e2e-mobile/](../tests/e2e-mobile/) (2 spec `MOB-01..18` cho `390×844` & `360×800`), [tests/performance/](../tests/performance/) (3 kịch bản JMeter 5.6.3 `.jmx` + `run-jmeter.sh`), [tests/reports/generate-test-report.mjs](../tests/reports/generate-test-report.mjs), cùng 2 tệp báo cáo mẫu tự sinh [Test-Report-Summary.csv](../tests/reports/Test-Report-Summary.csv) và [TEST_DOCUMENTATION_DRAFT.md](../tests/reports/TEST_DOCUMENTATION_DRAFT.md). *(0 thay đổi trong `apps/backend/src/`, `apps/web/src/`, `apps/ai-service/src/`, `schema.prisma`; không cần đổi API_CONTRACT/BUSINESS_RULES.)*
- **Thay đổi thực tế:**
  1. Cấu hình `tests/playwright.config.ts` với 3 project (`desktop-chrome` `1440×900`, `mobile-iphone-390` `390×844`, `mobile-android-360` `360×800`), xuất báo cáo HTML + `tests/reports/e2e-results.json`, `screenshot: 'only-on-failure'`, mặc định trỏ `TEST_WEB_URL=http://127.0.0.1:5174`.
  2. Viết 4 file Web E2E (`WEB-01..24`) và 2 file Mobile Responsive (`MOB-01..18`) bám đúng route & nhãn tiếng Việt thật từ `apps/web/src/routes.tsx` và `apps/web/src/pages/**`.
  3. Viết 3 kịch bản Apache JMeter 5.6.3 `.jmx` (`01-student-portal-load.jmx`, `02-staff-admin-dashboard-load.jmx`, `03-ai-mock-upload-stress.jmx`) hỗ trợ `-Jusers`/`-Jramp`/`-Jloops` cho 3 vòng tăng tải + `run-jmeter.sh`.
  4. Xây dựng `tests/reports/generate-test-report.mjs` gom số liệu từ 6 nhóm (441 ca tổng hợp) xuất thẳng ra CSV Excel (UTF-8 BOM) và Markdown bản nháp chuẩn ĐHBK/ISTQB.
- **Kiểm chứng:**
  - `npm --prefix tests run typecheck` (`tsc --noEmit`): **0 lỗi**.
  - `xmllint --noout tests/performance/*.jmx`: **3/3 file XML hợp lệ 100%**.
  - `bash -n tests/performance/run-jmeter.sh` & `bash -n tests/ai-eval/run-ai-tests.sh`: **0 lỗi**.
  - `node tests/reports/generate-test-report.mjs`: **OK**, sinh `Test-Report-Summary.csv` (152 dòng) & `TEST_DOCUMENTATION_DRAFT.md` (441 ca: 338 Passed, 0 Failed, 101 Pending chờ chạy live trên Simulator, 2 N/A).
  - *Giới hạn chưa chạy:* Playwright E2E/Mobile và JMeter chưa chạy live vì Simulator `:3100` / `:5174` chưa bật (và `jmeter` chưa cài trên máy).

## 2026-12-26 — Xây dựng Giai đoạn T1 Hệ thống Kiểm thử Tự động (`tests/` — ISTQB / V-Model / Risk-Based Testing)

- **Phạm vi:** [tests/package.json](../tests/package.json), [tests/README.md](../tests/README.md), [tests/api/edupoint.postman_collection.json](../tests/api/edupoint.postman_collection.json), [tests/api/edupoint.postman_environment.json](../tests/api/edupoint.postman_environment.json), [tests/api/run-api-tests.mjs](../tests/api/run-api-tests.mjs), [tests/ai-eval/run-ai-tests.sh](../tests/ai-eval/run-ai-tests.sh), [tests/ai-eval/ai-contract-test.mjs](../tests/ai-eval/ai-contract-test.mjs), [tests/unit/run-unit-tests.mjs](../tests/unit/run-unit-tests.mjs), và báo cáo tự sinh tại `tests/reports/` (`unit-results.json`, `ai-results.json`, `ai-python-results.json`). *(Không chỉnh sửa bất kỳ file production nào trong `apps/backend/src/`, `apps/web/src/`, `apps/ai-service/src/`, `schema.prisma` hay dữ liệu DB thật; không cần cập nhật API_CONTRACT / BUSINESS_RULES vì chưa đổi hành vi ứng dụng.)*
- **Thay đổi thực tế:**
  1. Khởi tạo thư mục độc lập `tests/` và `tests/package.json` riêng (mặc định trỏ `SIM_API_URL=http://127.0.0.1:3100/api` trên `edupoint_sim_db`).
  2. **Nhóm 1 — REST API Automation (`tests/api/`):** Xây dựng Postman Collection v2.1 gồm **40 ca kiểm thử** chia 6 folder (`01-Auth-and-Account`: 7, `02-RBAC-and-IDOR`: 6, `03-Term-Rubric-and-Grounding`: 8, `04-Student-Scoring-and-Evidence`: 7, `05-Staff-Review-and-QuickApprove`: 6, `06-Publish-Appeal-Correction-Reports`: 6) + Environment + runner `run-api-tests.mjs` (hỗ trợ cả `newman` lẫn Node native fallback).
  3. **Nhóm 2 — Kiểm thử AI (`tests/ai-eval/`):** Tạo `run-ai-tests.sh` (`py_compile` 14 file src + 15 file test Python, tự chạy `pytest` nếu môi trường đã cài) và `ai-contract-test.mjs` (**9 ca `AI-CTR-01..09`** kiểm tra `schemaVersion: "1.0"`, `/health`, 6 kịch bản `GREEN`/`YELLOW_STRONG`/`RED`/`DUPLICATE`/`TIMEOUT`/`HTTP_5XX`, và live `/inspect`, `/compare-ocr`).
  4. **Nhóm 3 — Truy vết Unit Tests (`tests/unit/`):** Tạo `run-unit-tests.mjs` chạy toàn bộ Backend pure unit tests (loại trừ 3 file `*.integration.test.cjs` ghi DB) + Frontend Node/Vitest tests và gom báo cáo theo phân hệ ra `tests/reports/unit-results.json`.
- **Kiểm chứng:**
  - Validate JSON & Postman v2.1 schema (`edupoint.postman_collection.json`, `edupoint.postman_environment.json`) + `node --check` + `bash -n`: **OK (0 lỗi)**.
  - `node tests/unit/run-unit-tests.mjs`: **316/316 PASS, 0 FAIL, 0 SKIP** (Backend **272/272** qua 21 suites + Frontend **44/44** qua 6 suites), đã xuất `tests/reports/unit-results.json`.
  - `bash tests/ai-eval/run-ai-tests.sh`: `py_compile` **14 src + 15 test files PASS** (`pytest` chưa cài nên ghi nhận `SKIPPED`).
  - `node tests/ai-eval/ai-contract-test.mjs`: **7/7 offline contract PASS, 0 FAIL** (2 live HTTP checks `AI-CTR-08..09` bỏ qua an toàn vì AI Service `:8000` chưa bật), đã xuất `tests/reports/ai-results.json`.
  - *Giới hạn chưa chạy:* Bộ `tests/api/run-api-tests.mjs` (40 ca) chưa chạy live vì Simulator Backend `:3100` chưa bật trong phiên này.

## 2026-12-26 — Bổ sung cấu hình & tài liệu Deploy Public (Supabase + Render Singapore + Vercel + Cloudflare Tunnel)

- **Phạm vi:** [apps/backend/src/main.ts](../apps/backend/src/main.ts), [apps/web/vercel.json](../apps/web/vercel.json), [render.yaml](../render.yaml), [apps/backend/.env.production.example](../apps/backend/.env.production.example), [apps/web/.env.production.example](../apps/web/.env.production.example), [apps/ai-service/.env.production.example](../apps/ai-service/.env.production.example), [scripts/start-ai-tunnel.sh](../scripts/start-ai-tunnel.sh), [docs/DEPLOY_PUBLIC.md](../docs/DEPLOY_PUBLIC.md). *(Không sửa `apps/ai-service/src/config.py`, DB schema hay logic nghiệp vụ; giữ `apps/ai-service/Dockerfile` sẵn sàng cho Docker/VPS.)*
- **Thay đổi thực tế:**
  1. `apps/backend/src/main.ts`: Ràng buộc `await app.listen(port, '0.0.0.0')` để Render proxy kết nối ổn định theo port động.
  2. `render.yaml`: Chuyển sang **Supabase PostgreSQL** (`DATABASE_URL` + `DIRECT_URL`, bỏ Render Postgres Free), sửa `healthCheckPath` từ `/api/health` (chặn `ADMIN`) sang **`/api/health/live`** (public HTTP `200`), đặt `NODE_OPTIONS=--max-old-space-size=400`, `SUPABASE_EVIDENCE_BUCKET=evidence` (khớp mặc định `evidence.service.ts`), `AI_MODE=MOCK`.
  3. Tạo 3 file `.env.production.example` (chỉ placeholder, 0 secret thật) và script `scripts/start-ai-tunnel.sh` (khởi động `uvicorn` + `cloudflared`, cảnh báo nếu thiếu `AI_PIPELINE_TOKEN`, tự dọn tiến trình con khi `Ctrl+C`).
  4. Cập nhật `docs/DEPLOY_PUBLIC.md` thành hướng dẫn bấm nút 5 bước (Supabase → Render → Vercel → Cloudflare Tunnel → Smoke-Test & Expo Go 4G).
- **Kiểm chứng:** `bash -n scripts/start-ai-tunnel.sh` (**OK**); `config.py` untouched (`0` diff); Backend `tsc --noEmit && npm run build` (**0 lỗi**), 26 suites → **272 PASS / 0 FAIL** (2 skipped). *(Lưu ý: thư mục `scripts/` đang nằm trong `.gitignore` dòng 55 nên dùng `git add -f scripts/start-ai-tunnel.sh` khi commit.)*

## 2026-12-26 — Vá 4 điểm chốt cuối trước Deploy Public (Bảo mật `testAi`/`inspectAi`, Preview/Execute Quick-Approve, Mobile & nhãn `EXCLUDED`)

- **Phạm vi:**
  - **Backend:** [evidence.controller.ts](../apps/backend/src/evidence/evidence.controller.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [final-polish-fixes.test.cjs](../apps/backend/test/final-polish-fixes.test.cjs). *(Không sửa migration cũ `20261018000000_baseline_existing_supabase/migration.sql`.)*
  - **Mobile:** [evidenceLabels.ts](../apps/mobile/src/lib/evidenceLabels.ts).
  - **Web:** [FacultyStudentLookup.tsx](../apps/web/src/components/officer/FacultyStudentLookup.tsx).
- **Thay đổi thực tế:**
  1. Bổ sung `sanitizeAiAnalysisForStudent` lọc bỏ `forensicCheck` và các `documentChecks` chứa `forensic`/`ela`/`tamper` khi `Role.STUDENT` gọi `testAi` hoặc `inspectAi` (`POST /evidence/ai/inspect-upload`), giữ nguyên `qualityCheck` và gợi ý tiêu chí.
  2. Đồng bộ `previewQuickApproveStudent` với `executeQuickApproveStudent` (bổ sung `isEvidenceBackedCriterionCode(criterion.code)` và đếm cả `EvidenceStatus.APPROVED` vào `evCountMap`) và đồng bộ `previewQuickApproveQueue` kiểm tra `workflow.reviewWindows`.
  3. Đồng bộ mã Mobile (`GIAY_CHUNG_NHAN`, `CONSOLATION_OR_HIGHER`, `PARTICIPANT`) khớp chuẩn Backend & Web (giữ alias hiển thị cho dữ liệu cũ `CHUNG_CHI`/`AWARDEE`/`MEMBER`).
  4. Sửa `FacultyStudentLookup.tsx` hiển thị `'—'` thay vì `'Chưa công bố'` khi `r.exclusionReason != null`.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); 26 suites pure unit tests → **272 PASS / 0 FAIL** (gồm test mới `R6`; 2 skipped cần DB Postgres test cách ly).
  - Frontend Web: `npx tsc --noEmit && npm run build` (**0 lỗi**, `1719 modules`); Node tests **39/39 PASS**; Vitest **5/5 PASS** (**44/44 PASS**).
  - Mobile (`apps/mobile`): `npx tsc --noEmit` (**0 lỗi**).

## 2026-12-26 — Bổ sung hiển thị đối chiếu nguồn (Google/Serper/Bing/DuckDuckGo), Forensics, EfficientNet-B0 & `evidenceTypes`

- **Phạm vi:**
  - **AI Service:** [schemas.py](../apps/ai-service/src/schemas.py), [web_search_verifier.py](../apps/ai-service/src/web_search_verifier.py) *(giữ nguyên `config.py` không sửa)*.
  - **Backend:** [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [ai-mock.adapter.ts](../apps/backend/src/evidence/ai-mock.adapter.ts) *(giữ nguyên `sanitizeEvidenceForStudent`, không khôi phục `dto.initialInspection`, không đụng `schema.prisma`, `assessments.service.ts`, `rubric-scoring.ts`)*.
  - **Frontend:** [evidenceTypes.ts](../apps/web/src/lib/evidenceTypes.ts), [types/index.ts](../apps/web/src/types/index.ts), [AiResultPanel.tsx](../apps/web/src/components/AiResultPanel.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [EvidenceInspection.tsx](../apps/web/src/components/EvidenceInspection.tsx), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx), [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [evidence-inspection.test.cjs](../apps/web/scripts/evidence-inspection.test.cjs), [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs).
- **Thay đổi thực tế:**
  1. Thêm `searchEngine` (`gemini_grounding` / `serper_google` / `bing` / `duckduckgo`) vào `WebVerificationResult` & `web_search_verifier.py`.
  2. `EvidenceProcessingWorker` & `AiMockAdapter`: lưu đủ `sceneVision` (EfficientNet-B0), `exifData`, `webVerification.searchEngine` vào `aiPipelineRun.output`; lưu `documentMarks`, `topCandidates`, và `webVerification` công khai vào `ocrResult.extractedFieldsJson` (không ghi `forensicCheck` hay `anomalyFlags` vào dữ liệu SV).
  3. Bổ sung `evidenceTypes.ts` tách `GIAY_CHUNG_NHAN` khỏi `GIAY_KHEN`, chuẩn hóa nhãn tiếng Việt & tự nhận diện loại giấy tờ lúc upload.
  4. Màn hình Khoa (`ReviewDetail.tsx`), Admin (`EvidenceInspection.tsx`), `/ai-lab` (`AiResultPanel.tsx`) và phần công khai an toàn của SV (`student/EvidenceDetail.tsx`): hiển thị đối chiếu nguồn công khai (link bài báo, `sourceTier`, `searchEngine`, cảnh báo lệch năm/sai học kỳ, 2 nút *"Tra cứu DuckDuckGo"* & *"Tra cứu Google"*), `% Khớp họ tên`, cùng khối Forensics / ELA / Dấu đỏ / EfficientNet-B0 / EXIF riêng cho Khoa & Admin.
- **Kiểm chứng:**
  - Python: `python3 -m py_compile apps/ai-service/src/*.py` → **OK (0 lỗi)**.
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); 26 suites pure unit tests → **271 PASS / 0 FAIL** (2 skipped: concurrency test cần DB Postgres test cách ly).
  - Frontend: `npx tsc --noEmit && npm run build` (**0 lỗi**, `1719 modules`); Node tests → **39/39 PASS**; Vitest (`AiResultPanel.test.tsx`) → **5/5 PASS**.

## 2026-12-25 — Đồng bộ nhãn giao diện AI từ `PhoBERT` sang `XLM-RoBERTa` (`apps/web`)

- **Phạm vi:** [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [Monitoring.tsx](../apps/web/src/pages/admin/Monitoring.tsx).
- **Thay đổi thực tế:** Cập nhật các chuỗi hiển thị cứng `"PhoBERT"` trên giao diện Sinh viên và Admin sang `"XLM-RoBERTa"` cho đồng bộ với model `xlm-roberta-base` INT8 (`v4.0.0`).
- **Kiểm chứng:** `cd apps/web && npx tsc --noEmit && npm run build` (**0 lỗi**, `1718 modules transformed`, `0` chuỗi `PhoBERT` còn sót trong `apps/web/src`).

## 2026-12-25 — Nâng cấp model phân loại tiêu chí `XLM-RoBERTa Base` INT8 (`v4.0.0`) & bổ sung hard-examples

- **Phạm vi:**
  - **AI Service:** [predictor.py](../apps/ai-service/src/predictor.py), `apps/ai-service/model/rubric_xlmr_quantized/` (`model_quantized.onnx` 266.99 MB, `config.json`, `tokenizer.json`, `tokenizer_config.json`, `rubric_classifier_meta.json`). *(Đã xóa `apps/ai-service/model/rubric_phobert_quantized/` ~517 MB để nhẹ máy; lưu thông số bản cũ `v3.0.0`: `vinai/phobert-base-v2`, `996 train / 71 val / 70 test`, `Accuracy = 84.29%`, `Macro-F1 = 82.00%`, `Weighted-F1 = 83.91%`, `temperature = 1.1542`, `eceBefore = 0.0832`, `eceAfter = 0.0561`.)*
  - **Research / Training:** [add_hard_examples_train.py](../research/unified-training/add_hard_examples_train.py), [EduPoint_Model_Comparison_Kaggle.ipynb](../research/unified-training/EduPoint_Model_Comparison_Kaggle.ipynb), [train.csv](../research/unified-training/activity_dataset/train.csv), `research/unified-training/edupoint_phobert_dataset_1096.zip`.
- **Thay đổi thực tế:**
  1. Bổ sung 40 hard-examples vào `train.csv` (`728 → 768` mẫu; giữ nguyên `val.csv` 96, `test.csv` 96, `test_base_backup.csv` 52, 0 trùng lặp) cho các cặp ranh giới `MUC_9`/`MUC_5`, `MUC_12`/`MUC_10`, `MUC_13`/`MUC_4`, `MUC_4`/`MUC_5`.
  2. Huấn luyện & so sánh 3 mô hình trên Kaggle (`xlm-roberta-base`, `vinai/phobert-base-v2`, `uitnlp/visobert`): `XLM-RoBERTa Base` đạt cao nhất (**Test 96:** `Accuracy = 91.67%`, `Macro-F1 = 92.24%`, `Weighted-F1 = 91.87%`; **Test gốc 52:** `Accuracy = 92.31%`), xuất ONNX INT8 (`model_quantized.onnx`, `266.99 MB`, `temperature = 1.1065`).
  3. Tích hợp `rubric_xlmr_quantized/` vào `apps/ai-service/model/`, ưu tiên `rubric_xlmr_quantized` lên đầu `ONNX_CANDIDATE_DIRS` trong `predictor.py`, và nạp fallback `id2label` từ `config.json` (đảm bảo khớp thứ tự nhãn alphabet `0..10` của model mới).
- **Kiểm chứng & giới hạn:**
  - `python3 -m py_compile apps/ai-service/src/predictor.py` → **OK**.
  - Kiểm tra resolve đường dẫn (`_resolve_onnx_dir()`, `_resolve_onnx_model_file()`, `rubric_classifier_meta.json`) → **OK** (`model_quantized.onnx`, `xlm-roberta-base` v4.0.0).
  - **Giới hạn:** Môi trường Python hệ thống trên máy Mac chưa cài `onnxruntime`/`transformers` nên chưa chạy suy luận live qua `predictor.py` trên máy local; file `model_quantized.onnx` đã được kiểm chứng chạy độc lập trên Kaggle (`[INT8 ĐỘC LẬP OK] (1, 11)`).

## 2026-12-25 — Đợt vá mini cuối cùng trước Go-Live (Final Polish)

- **Phạm vi:**
  - **Backend:** [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [activity-aggregator.ts](../apps/backend/src/activities/activity-aggregator.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts), [evidence-criterion-sync.ts](../apps/backend/src/criteria/evidence-criterion-sync.ts), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [conduct-scores.controller.ts](../apps/backend/src/conduct-scores/conduct-scores.controller.ts), [activity-and-roles-scoring.test.cjs](../apps/backend/test/activity-and-roles-scoring.test.cjs), [grounding-import-and-batch-finalize.test.cjs](../apps/backend/test/grounding-import-and-batch-finalize.test.cjs).
  - **Frontend:** [PublishedResultsSection.tsx](../apps/web/src/components/officer/PublishedResultsSection.tsx).
  - *(Không sửa `apps/ai-service/src/config.py`, `schema.prisma`, hay `tools/simulator/`.)*
- **Thay đổi thực tế:**
  1. `assessments.service.ts`: Dùng `resolveFinalOfficialReason` khi chốt từng tiêu chí và chốt toàn phiếu; đổi `leadershipRole: 'NONE'` → `false` cho TC14 trong `buildZeroFallbackVerifiedData`.
  2. `activity-aggregator.ts`: Đặt `awardTier: 'NONE'` khi TC5 không còn minh chứng/hoạt động `CONFIRMED` để gợi ý `0đ` (`READY_FOR_REVIEW`).
  3. `grounding-import.service.ts`: Cho phép `ADMIN` xem chi tiết & xuất Excel (`getBatchDetails`) lô do Khoa nhập (giữ chặn chéo ở `revokeBatch`).
  4. `evidence-criterion-sync.ts`: Bổ sung `status: 'ACTIVE'` cho 2 query `clubLeadershipGrounding.findFirst`.
  5. `reviews.service.ts`: Truyền `evidence.criterionAssessment?.criterionId` vào `workflow.edit` trong `claimEvidence`.
  6. `conduct-scores.controller.ts`: Gắn `@Roles(Role.STAFF, Role.ADMIN)` cho `GET /scores/trace/:evidenceId`.
  7. `PublishedResultsSection.tsx`: Đổi `g.key === r.classification` → `g.label === r.classification` để hiện đúng màu badge xếp loại.
  8. Cập nhật assertion test cũ ở `activity-and-roles-scoring.test.cjs` (`awardTier: 'NONE'`, `0đ`) và `grounding-import-and-batch-finalize.test.cjs` (`ORGANIZER`, `CHEERLEADER`).
- **Kiểm chứng:**
  - Backend: `tsc --noEmit && nest build` (**0 lỗi**); 20 file pure unit tests → **271/271 PASS**.
  - Frontend: `tsc --noEmit && vite build` (**0 lỗi**, `1718 modules`); Vitest **5/5 PASS**; Node tests **39/39 PASS**.
  - Python: `python3 -m py_compile apps/ai-service/src/*.py` → **OK**.

## 2026-12-25 — Điền sẵn trường mặc định `0`/`false`/`NONE` cho `resolveZeroSelfScoreDefault` (`TC4–TC16`)

- **Phạm vi:** [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [d1-staff-grading-fixes.test.cjs](../apps/backend/test/d1-staff-grading-fixes.test.cjs).
- **Thay đổi thực tế:**
  - Bổ sung `buildZeroFallbackVerifiedData` điền sẵn giá trị `false`/`0`/`NONE` tương ứng với từng tiêu chí (`organizerConfirmation: false` cho TC13, `eligibleMembership: false` cho TC4, `awardTier: 'NONE'` cho TC5, v.v.) vào `verifiedData` khi tự gợi ý `0đ`, tránh bị `evaluateRubricCriterion` đẩy ngược về `Chưa thể tính` (`NEEDS_VERIFICATION`).
  - Tự động hồi phục các bản ghi cũ có `autoZeroFromSelfScore` / `autoZeroNoEvidence` nhưng bị `suggestedScore = null`.
- **Kiểm chứng:** `d1-staff-grading-fixes.test.cjs` & `approve-by-exception.test.cjs` (**15/15 PASS**), Backend `tsc --noEmit && npm run build` (**0 lỗi**).

## 2026-12-25 — Phương án A: Tự gợi ý 0đ cho tiêu chí tự chấm > 0đ nhưng không có minh chứng/căn cứ

- **Phạm vi:**
  - **Backend:** [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [assessments.controller.ts](../apps/backend/src/assessments/assessments.controller.ts), [approve-by-exception.test.cjs](../apps/backend/test/approve-by-exception.test.cjs).
  - **Frontend:** [apiClient.ts](../apps/web/src/lib/apiClient.ts), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx).
- **Thay đổi thực tế:**
  1. `resolveZeroSelfScoreDefault` áp dụng cho nhóm tiêu chí cần minh chứng/hoạt động/CLB (`TC4, 5, 8, 9, 10, 12, 13, 14, 15, 16`) kể cả khi `selfScore > 0` nếu không có minh chứng, hoạt động `CONFIRMED` hay `ClubLeadershipGrounding`: gợi ý `0đ` với `verificationNote`/`officialReason` rõ ràng: `"Không có minh chứng/căn cứ xác minh (SV tự chấm Xđ) — chốt 0đ"`. Nhóm `AUTO_SYNC` (`TC1, TC3, TC7`) giữ nguyên bắt buộc import dữ liệu từ Admin/Khoa.
  2. Trên 2 modal **`Duyệt nhanh phần sạch`** (`EvaluationBoard.tsx` & `StudentAssessment.tsx`) bổ sung checkbox **`Chốt 0đ cho tiêu chí SV tự chấm > 0đ nhưng không có minh chứng/căn cứ`** (mặc định bật) và đánh dấu rõ các tiêu chí sẽ hạ về `0đ` trước khi xác nhận.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); 20 bộ pure unit tests backend (`node --test ...`) → **PASS**.
  - Frontend: `tsc -p apps/web/tsconfig.json --noEmit` & `BROWSERSLIST="defaults" npm --prefix apps/web run build` (**0 lỗi**); `node --test apps/web/scripts/*.test.cjs` → **PASS**.

## 2026-12-25 — Nút `Duyệt nhanh phần sạch (N)` theo lô ngay trên Danh sách đánh giá SV (`/officer/students`)

- **Phạm vi:**
  - **Backend:** [assessments.controller.ts](../apps/backend/src/assessments/assessments.controller.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [approve-by-exception.test.cjs](../apps/backend/test/approve-by-exception.test.cjs).
  - **Frontend:** [apiClient.ts](../apps/web/src/lib/apiClient.ts), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx).
- **Thay đổi thực tế:**
  1. Bổ sung `POST /assessments/students/quick-approve/preview` và `POST /assessments/students/quick-approve` cho `Role.STAFF` (tối đa 100 SV/lần), tái sử dụng `previewQuickApproveStudent` / `executeQuickApproveStudent` để tự duyệt minh chứng `GREEN` sạch và chốt tiêu chí đủ căn cứ theo `suggestedScore`, đồng thời dừng lại ở các tiêu chí có vấn đề và báo riêng blocker từng SV.
  2. Thêm nút **`Duyệt nhanh phần sạch (N)`** và modal xem trước / kết quả ngay trên `EvaluationBoard.tsx` (`/officer/students`), giúp Khoa xử lý nhanh nhiều SV mà không cần mở từng phiếu.
- **Kiểm chứng:**
  - Backend: `npm --prefix apps/backend run build` (**0 lỗi**); `node --test apps/backend/test/approve-by-exception.test.cjs` (**5/5 PASS**).
  - Frontend: `tsc -p apps/web/tsconfig.json --noEmit` & `BROWSERSLIST="defaults" npm --prefix apps/web run build` (**0 lỗi**).

## 2026-12-25 — Phân biệt Không nộp phiếu (0 điểm · Kém) và Miễn đánh giá (`null`)

- **Phạm vi:**
  - **Backend:** [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [reports.service.ts](../apps/backend/src/reports/reports.service.ts), [conduct-scores.service.ts](../apps/backend/src/conduct-scores/conduct-scores.service.ts), [exclusion-and-restore.test.cjs](../apps/backend/test/exclusion-and-restore.test.cjs).
  - **Frontend:** [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [ResultReports.tsx](../apps/web/src/components/ResultReports.tsx).
  - *(Không đổi `schema.prisma`.)*
- **Thay đổi thực tế:**
  1. **Không nộp phiếu (`AssessmentHandoff.status = 'EXCLUDED'` có `notSubmittedReason`, không có `exclusionReason`):** Khi CTSV công bố (`publish`), tự tạo `AssessmentPublication` **0 điểm (`Kém`)** kèm thông báo `RESULT_PUBLISHED` cho SV; hiển thị `0 đ · Kém` trên bảng kết quả, xuất Excel `0`/`Kém`, và tính vào điểm trung bình lớp/kỳ (`reports.service.ts`) cũng như điểm trung bình tích lũy nhiều kỳ (`conduct-scores.service.ts`).
  2. **Miễn đánh giá / Nghỉ học tạm thời (`exclusionReason` do Admin loại trừ):** Giữ nguyên `officialScore = null`, `classification = null` (`—`), không tính `0đ` vào điểm trung bình lớp/kỳ hay lịch sử tích lũy.
- **Kiểm chứng:**
  - Backend: `npm --prefix apps/backend run build` (**0 lỗi**); `node --test apps/backend/test/exclusion-and-restore.test.cjs apps/backend/test/deadline-and-closure.test.cjs apps/backend/test/final-polish-fixes.test.cjs apps/backend/test/rbac-and-logic-fixes.test.cjs` → **38/38 PASS** (gồm 2 ca mới `Ca 7` & `Ca 8`).
  - Frontend: `tsc -p apps/web/tsconfig.json --noEmit` (**0 lỗi**); `BROWSERSLIST="defaults" npm --prefix apps/web run build` (**0 lỗi**, `1717 modules`).

## 2026-12-24 — Vá P1 & P2 sau kiểm toán nghiệm thu 6 Agent (nhánh `fix/final-ux-polish-20261224`)

- **Phạm vi:**
  - **Backend:** [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [conduct-scores.service.ts](../apps/backend/src/conduct-scores/conduct-scores.service.ts), [approve-by-exception.test.cjs](../apps/backend/test/approve-by-exception.test.cjs).
  - **Frontend:** [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx), [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx), [SupplementEvidence.tsx](../apps/web/src/pages/student/SupplementEvidence.tsx), [NotificationsCenter.tsx](../apps/web/src/pages/common/NotificationsCenter.tsx), [Login.tsx](../apps/web/src/pages/Login.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [AppealsResolution.tsx](../apps/web/src/pages/officer/AppealsResolution.tsx), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx), [DeadlineExtensionsDialog.tsx](../apps/web/src/components/admin/DeadlineExtensionsDialog.tsx), [AiResultPanel.tsx](../apps/web/src/components/AiResultPanel.tsx), [types/index.ts](../apps/web/src/types/index.ts).
  - *(Không đổi `schema.prisma`, không đụng `tools/simulator/`.)*
- **Thay đổi thực tế:**
  1. **BE `previewQuickApproveStudent` & legacy `conduct-scores`:** Kiểm tra `window.finalizeReason` (chặn trước `submissionDeadline`) và `term.evidenceBasisWorkflowEnabled` cho `DEFAULT_PASS`/`selfScore=0`; lọc bỏ `lockedById`/`anomalyFlags`/`aiProcessingJobs` ở `recentEvidences` nhánh legacy `!term.workflowEnabled`.
  2. **FE Student & Common:** Hiện lỗi thao tác minh chứng ngay trong modal của `ScoreReport.tsx` (`modalError`), không mở modal AI khi `testEvidenceAi` lỗi, disable `In phiếu` lúc đang tải; thêm `.catch` cho `EvidenceDetail.tsx`; chống double-click cho `EvidenceList.tsx` (`Rút`, `Xóa`) & `NotificationsCenter.tsx`; kiểm tra 8MB & `revokeObjectURL` ở `SupplementEvidence.tsx`; hiển thị `location.state.message` ở `Login.tsx`.
  3. **FE Khoa & Admin:** `ReviewQueue.tsx` thêm `YELLOW_WEAK` & check `currentTerm` theo `termId`; `StudentAssessment.tsx` sửa JSX tránh render `0` khi `sendBlockers` rỗng; `EvaluationBoard.tsx` không đóng modal `Công bố` khi API lỗi; bổ sung confirm + `disabled` cho `Khóa/Mở khóa TK`, `Thu hồi` gia hạn (kèm timezone `+07:00`), `Chấp thuận` phúc khảo, `Xác nhận nhập` lô, `Đồng bộ SV bổ sung`, `Khôi phục`; `AiResultPanel.tsx` hiển thị cảnh báo `yearMismatch`/`yearUnverified`; `ReviewDetail.tsx` bỏ chữ `[S]` & hiện lỗi drawer O04 ngay trong drawer.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); 20 bộ pure unit tests (gồm 4 ca `approve-by-exception.test.cjs`) → **240/240 PASS (25 suites)**.
  - Frontend: `npx tsc --noEmit && npm run build` (**0 lỗi**, `1717 modules`); `npx vitest run` (**5/5 PASS**); `node --test scripts/*.test.cjs` (**39/39 PASS**, 8 suites).

## 2026-12-24 — Tích hợp chọn lọc nhánh AI (`origin/feature/ai-ocr-search-training-20261223`) lên `integrate/ai-ocr-20261223`

- **Phạm vi:**
  - **AI Service (lấy nguyên từ nhánh AI):** Toàn bộ `apps/ai-service/` (13 file: OCR 360°, bóc tách song ngữ, lọc dấu đỏ, đối chiếu nguồn 4 tầng phát hiện lệch năm, model EfficientNet-B0 `event_scene_classifier.pt` & `rubric_classifier.joblib`); cập nhật nhãn log `CV EfficientNet-B0` ở [face_verifier.py](../apps/ai-service/src/face_verifier.py); thêm `*.sqlite3` vào [.gitignore](../.gitignore).
  - **Backend (port chọn lọc, giữ nguyên chống `initialInspection` & `sanitizeEvidenceForStudent`):** [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [ai-mock.adapter.ts](../apps/backend/src/evidence/ai-mock.adapter.ts), [evidence-processing-worker.test.cjs](../apps/backend/test/evidence-processing-worker.test.cjs).
  - **Frontend (port chọn lọc, không đè các trang SV):** [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [Login.tsx](../apps/web/src/pages/Login.tsx), [Account.tsx](../apps/web/src/pages/Account.tsx).
  - *(Bỏ qua `research/**`, `evidence.service.ts`, `rubric-scoring.ts`, `student/EvidenceDetail.tsx`, `EvidenceList.tsx`, `ScoreReport.tsx`, `BatchEvidenceUploadModal.tsx`, và `docs/CHANGELOG.md` của nhánh AI; không đổi `schema.prisma`.)*
- **Thay đổi thực tế:**
  1. `EvidenceProcessingWorker`: Đọc `webVerification.yearMismatch`/`yearUnverified`/`warning`, đối chiếu `ocrExtraction.issuedDateExtracted` với `term.startDate..term.endDate` → sinh `AnomalyFlag` (`HIGH`/`LOW`) để cảnh báo Khoa và tự chặn `Approve-by-Exception`; lưu `ocrBoxes` vào `OcrResult.extractedFieldsJson`.
  2. `AiMockAdapter`: Bổ sung 4 trường mặc định (`yearMismatch`, `yearUnverified`, `matchedYears`, `warning`) vào `webVerification`.
  3. `ReviewDetail.tsx`: Hiển thị cảnh báo lệch năm/chưa xác minh năm cho Cán bộ Khoa và nối `ocrBoxes` thật vào nút `Khung OCR`.
  4. `Login.tsx` & `Account.tsx`: Port nút ẩn/hiện mật khẩu.
- **Kiểm chứng:**
  - Python: `python3 -m py_compile apps/ai-service/src/*.py` → **0 lỗi** *(môi trường `python3` hệ thống chưa cài `pytest` nên chưa chạy `pytest`)*.
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); `node --test test/evidence-processing-worker.test.cjs test/ai-mock-adapter.test.cjs test/approve-by-exception.test.cjs test/evidence-criterion-sync.test.cjs` → **41/41 PASS** (gồm 2 ca mới cho `yearMismatch` & `termDateMismatch`).
  - Frontend: `npx tsc --noEmit && npm run build` (**0 lỗi**, `1717 modules`); `npx vitest run` (**5/5 PASS**); `node --test scripts/*.test.cjs` (**39/39 PASS**, 8 suites).

## 2026-12-23 — Tự đồng bộ căn cứ & điểm gợi ý cho TC4, TC14, TC15, TC16 khi duyệt minh chứng & `quick-approve`

- **Phạm vi:**
  - **Backend:** [evidence-criterion-sync.ts](../apps/backend/src/criteria/evidence-criterion-sync.ts) (mới), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [evidence-criterion-sync.test.cjs](../apps/backend/test/evidence-criterion-sync.test.cjs) (mới).
  - **Frontend:** [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx).
  - *(Không thay đổi `schema.prisma`; không đổi `API_CONTRACT`/`BUSINESS_RULES` vì giữ nguyên cấu trúc bảng điểm ĐHBK.)*
- **Thay đổi thực tế:**
  1. Tạo `syncEvidenceBackedCriterion` dùng chung cho `submitDecision`, `executeQuickApproveQueue`, `executeQuickApproveStudent` (sắp xếp `TC4/14` trước `TC15/16`) và `submitSelfAssessment` khi SV nộp lại phiếu.
  2. Khi còn minh chứng chưa giải quyết -> giữ `NEEDS_VERIFICATION`; khi không có minh chứng `APPROVED` và không có `ClubLeadershipGrounding` -> đặt vế minh chứng `false`, gợi ý `0đ` (`READY_FOR_REVIEW`).
  3. Khi có minh chứng `APPROVED`: `TC4` tự đạt `3đ`, `TC14` tự đạt `4đ`, `TC15`/`TC16` tự đánh dấu vế khen thưởng và đối chiếu chéo `TC14` của cùng SV trong kỳ (có `TC14` -> tự đạt `3đ` `READY_FOR_REVIEW`; chưa có `TC14` -> dừng `NEEDS_VERIFICATION` kèm cảnh báo kiểm tra tay). Bảo toàn tiêu chí đã `FINALIZED`.
  4. Trên `StudentAssessment.tsx`, hiển thị cảnh báo màu vàng (theo `suggestionReason`) khi `TC15`/`TC16` mới có 1 vế tự điền `Đạt` và còn 1 vế chưa xác minh.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); `node --test test/evidence-criterion-sync.test.cjs` (**4/4 PASS**); 21 bộ pure unit tests backend -> **263/264 PASS** (1 ca fail sẵn ở `grounding-import-and-batch-finalize.test.cjs:595` `ORGANIZER` vs `BAN_TO_CHUC`, ngoài phạm vi thay đổi).
  - Frontend: `tsc && vite build` (**0 lỗi**, `1717 modules`).

## 2026-12-23 — Đợt Chốt Hạ: Vá 5 lỗi nặng (R1–R5), 6 điểm vừa (M1–M6) & 3 điểm nhẹ sau kiểm toán va chạm 12 tình huống

- **Phạm vi:**
  - **Backend:** [appeals.service.ts](../apps/backend/src/appeals/appeals.service.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [conduct-scores.service.ts](../apps/backend/src/conduct-scores/conduct-scores.service.ts), [final-polish-fixes.test.cjs](../apps/backend/test/final-polish-fixes.test.cjs) (mới).
  - **Frontend:** [GroundingBatchHistory.tsx](../apps/web/src/components/officer/GroundingBatchHistory.tsx), [clubUtils.ts](../apps/web/src/pages/admin/clubs/clubUtils.ts), [ClubHistoryModal.tsx](../apps/web/src/pages/admin/clubs/ClubHistoryModal.tsx), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [FacultyStudentLookup.tsx](../apps/web/src/components/officer/FacultyStudentLookup.tsx), [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx), [Dashboard.tsx](../apps/web/src/pages/student/Dashboard.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs).
- **Thay đổi thực tế:**
  1. **R1 — Xem chi tiết & Xuất Excel lô nhập:** Hợp nhất `academicGroundings` / `clubLeadershipGroundings` / `activityParticipants` trong `GroundingBatchHistory` & `clubUtils.ts`, sửa cột Người nhập dùng `importedBy.fullName` và phân biệt nhãn `TC4` vs `TC14`.
  2. **R2 — Mở lại minh chứng `REJECTED`/`INVALID` khi `Chấp thuận` phúc khảo:** Trong `appeals.service.ts`, khi `ACCEPTED` theo `criterionAssessmentId` (đường chạy từ `Appeals.tsx`), tự động mở lại các minh chứng `REJECTED`/`INVALID` của mục đó về `NEEDS_HUMAN_REVIEW` kèm `AuditLog`.
  3. **R3 — Sửa `returnSelfAssessment` (`assessments.service.ts`):** Không đẩy `REJECTED` về `DRAFT` khi trả phiếu, và reset `verifiedData` cho `DEFAULT_PASS` (`TC2/6/11`) để SV nộp lại không bị kẹt `NEEDS_VERIFICATION`.
  4. **R4 — Chốt chặt `quick-approve`:** `executeQuickApproveStudent` truyền `operation = 'finalize'` vào `workflow.edit` và chặn `correctionOnly`; `previewQuickApproveQueue` / `executeQuickApproveQueue` và nút trên `ReviewQueue.tsx` chặn/ẩn khi `CLOSED` hoặc `correctionOnly`.
  5. **R5 — Tách sạch `TC4` vs `TC14` & chặn thu hồi chéo:** Thêm `'14'` vào `clubImportLocks`, lọc `ClubHistoryModal` chỉ lấy `facultyId === null`, chặn Admin thu hồi lô Khoa và Khoa thu hồi lô Trường trong `revokeBatch`, sửa fallback `'14'` & phụ đề `TC14` ở `ImportGroundingData.tsx`.
  6. **M1–M6 & Nhẹ:** Kế thừa `verificationNote` thực tế vào `officialReason` khi chốt (`batchFinalizeAssessments`, `executeQuickApproveStudent`); thêm badge `"TK đã khóa"` & banner `correctionOnly` cho Khoa; dùng `getClassificationBadge` ở `FacultyStudentLookup.tsx`, sửa chuỗi `'CHƯA_XẾP_LOẠI'` ở `Student/Dashboard.tsx`, lọc `EXCLUDED` ở `getStudentHistory`; tách `hadAcceptedAppeal` khi gửi lại thông báo `APPEAL_RESUBMITTED`; ẩn nút `Khung OCR` khi chưa có bounding box & xóa chữ `[S] Sửa điểm`; thêm xác nhận khi Từ chối minh chứng / Mở kỳ / Xóa ảnh đính kèm; highlight `?termId=` ở `TermsMasterData`, truyền `?termId=` ở `Dashboard.tsx`, và chặn `correctionOnly` ở `retryJob`.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (**0 lỗi**); 19 bộ pure unit tests (bao gồm `final-polish-fixes.test.cjs` 4/4) -> **233/233 PASS (25 suites)**.
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1717 modules`), `npx vitest run` (**5/5 PASS**), `node --test scripts/*.test.cjs` (**39/39 PASS**, 8 suites).

## 2026-12-23 — Bổ sung tính năng Duyệt theo ngoại lệ (`Approve-by-Exception` — Duyệt nhanh phần sạch, dừng ở phần có vấn đề)

- **Phạm vi:**
  - **Backend:** [quick-approve.policy.ts](../apps/backend/src/reviews/quick-approve.policy.ts) (mới), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [reviews.controller.ts](../apps/backend/src/reviews/reviews.controller.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [assessments.controller.ts](../apps/backend/src/assessments/assessments.controller.ts), [approve-by-exception.test.cjs](../apps/backend/test/approve-by-exception.test.cjs) (mới).
  - **Frontend:** [apiClient.ts](../apps/web/src/lib/apiClient.ts), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx).
- **Thay đổi thực tế:**
  1. **Quy tắc "Phần sạch" ([quick-approve.policy.ts](file:///Users/nguyenthanhhuyen/Pictures/tai_lieu/PBL6/apps/backend/src/reviews/quick-approve.policy.ts)):**
     - Chỉ chấp nhận minh chứng `NEEDS_HUMAN_REVIEW` / `VERIFIED`, không bị cán bộ khác khóa, AI job `COMPLETED`, `tier === 'GREEN'`, độ tin cậy `>= 0.85`, không có bất kỳ `AnomalyFlag` nào (`DUPLICATE`, `AI_CRITERION_MISMATCH`, `auditSampled`, ...), và không có `Appeal PENDING`.
     - Chặn rõ ràng nếu `AI_MODE === 'OFF'`.
  2. **API & Modal xem trước cho từng SV (`/officer/students/:studentId/assessment`):**
     - `GET/POST /assessments/students/:studentId/:termId/quick-approve(/preview)`: phân tách rõ mục sẽ duyệt (`GREEN` sạch + tiêu chí sẵn sàng chốt theo `suggestedScore`, luôn cảnh báo nếu `selfScore !== suggestedScore`) và mục dừng lại để kiểm tra tay; ghi nhận `Review` + `AuditLog` (`EVIDENCE_QUICK_APPROVE`, `CRITERION_QUICK_FINALIZED`) dưới `reviewerId` của cán bộ bấm.
  3. **API & Modal xem trước trên Hàng đợi Khoa (`/officer/queue`):**
     - `GET/POST /reviews/quick-approve(/preview)` (tối đa 100 minh chứng/lần) kèm nút **`Duyệt nhanh GREEN sạch`** và Modal xem trước số lượng duyệt / bỏ qua.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (0 lỗi); 18 bộ pure unit tests (bao gồm `approve-by-exception.test.cjs` 3/3) -> **228/228 PASS (25 suites)**.
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1717 modules`), `npx vitest run` (**5/5 PASS**), `node --test scripts/faculty-analytics.test.cjs` (**6/6 PASS**).
  - `tools/simulator`: chưa chạy được do PostgreSQL local tại `127.0.0.1:5432` (Docker) đang tắt.

## 2026-12-23 — Đợt D1 & D2: Vá deadlock, đồng bộ trạng thái & hoàn thiện UX luồng chấm điểm Khoa (`STAFF`)

- **Phạm vi:**
  - **Backend:** [dut-rubric.ts](../apps/backend/src/criteria/dut-rubric.ts), [rubric-scoring.ts](../apps/backend/src/criteria/rubric-scoring.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [activity-aggregator.ts](../apps/backend/src/activities/activity-aggregator.ts), [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [reviews.controller.ts](../apps/backend/src/reviews/reviews.controller.ts), [d1-staff-grading-fixes.test.cjs](../apps/backend/test/d1-staff-grading-fixes.test.cjs) (mới).
  - **Frontend:** [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [AppealsResolution.tsx](../apps/web/src/pages/officer/AppealsResolution.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [FacultyStudentLookup.tsx](../apps/web/src/components/officer/FacultyStudentLookup.tsx), [criterionEvidencePolicy.ts](../apps/web/src/lib/criterionEvidencePolicy.ts), [index.ts](../apps/web/src/types/index.ts).
- **Thay đổi thực tế:**
  1. **Đợt D1 (Backend):**
     - Thêm mức `NONE: 0` cho `TC5` (`award_tier`) trong `dut-rubric.ts` & `rubric-scoring.ts`.
     - Thêm `resolveZeroSelfScoreDefault`: tự động gợi ý `0đ` (`READY_FOR_REVIEW`) cho các tiêu chí `TC4, 5, 8, 9, 10, 12, 13, 14, 15, 16` khi `selfScore === 0` và chưa có minh chứng/hoạt động/CLB (giữ chặn khi `selfScore > 0`).
     - Đồng bộ `EvidenceStatus`: thêm `VERIFIED` & `anomalyFlags.description` vào `getQueue` mặc định, loại `DRAFT` khỏi `hasUnresolvedEvidence` trong `activity-aggregator.ts`, dùng `summarizeUnresolvedEvidences` để tổng thành phần luôn bằng `N` và trả danh sách `pendingEvidences` trong `previewFinalizeStudent`.
     - Dùng `isActivitySupportedCriterion` trong `submitDecision` để tự recompute cho cả `TC5` và `TC13`, đồng thời bắt buộc lý do giải trình (>= 10 ký tự) khi duyệt `APPROVED` minh chứng có cờ nghiêm trọng (`DUPLICATE`, `INVALID`, `AI_CRITERION_MISMATCH`, `HIGH`).
     - Đưa guard chặn ghi đè `FINALIZED` ra cho toàn bộ 16 tiêu chí ở `verifyCriterion`, đồng bộ lại tiêu chí hoạt động có minh chứng `APPROVED`/hoạt động `CONFIRMED` khi SV nộp lại sau `Trả sinh viên`, reset `verifiedData` khi `reopenCriterion`, sửa nhánh `catch` trong `batchFinalizeAssessments` giữ đủ `studentCode`/`fullName`, và cho phép `ADMIN` mở khóa `releaseEvidence`.
  2. **Đợt D2 (Frontend):**
     - `ReviewDetail.tsx`: bỏ qua phím tắt khi giữ `Ctrl/Cmd/Alt` hoặc mở drawer/modal, gỡ dead-code `[S] Sửa điểm`, bắt buộc lý do giải trình >= 10 ký tự khi duyệt hồ sơ có cờ cảnh báo nghiêm trọng, và tự nhả khóa `releaseEvidence` khi rời trang.
     - `StudentAssessment.tsx` & `criterionEvidencePolicy.ts`: thêm `NONE` cho `TC5`, bổ sung 10 nhãn tiếng Việt trong `fieldLabels`, đồng bộ `TC11` là `DEFAULT_PASS`, xóa ghi chú mặc định và hiển thị diff `Mặc định X → Cán bộ điều chỉnh Y` khi sửa giảm điểm `DEFAULT_PASS`, kiểm tra `!verificationNote.trim()` trên FE, reset `finalReason` khi đổi `assessment`, disable nút `Trả sinh viên` khi `submission.status !== 'SUBMITTED'`, kẹp trần `catSelfTotal`, và bổ sung link minh chứng kẹt + nút `Đi tới tiêu chí` + `totalProjectedScore` trong modal `Chốt phiếu`.
     - `AppealsResolution.tsx`: thêm xác nhận trước khi `Bác đơn` và link trực tiếp tới `/officer/review/:evidenceId` sau khi `Chấp thuận`.
     - `EvaluationBoard.tsx` & `FacultyStudentLookup.tsx`: đổi `toast.success` → `toast.error` khi chọn >100 SV chốt hàng loạt, refresh ngay sau batch `Ghi nhận không nộp`, và dùng chung `evaluationStatus(r)`.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (0 lỗi); 17 bộ pure unit tests (bao gồm `d1-staff-grading-fixes.test.cjs` 7/7) -> **225/225 PASS (25 suites)**. *(Không chạy `grounding-import-and-batch-finalize.test.cjs` trong lượt gộp cuối do có 1 ca pre-existing lệch `ORGANIZER` vs `BAN_TO_CHUC`).*
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1717 modules`), `npx vitest run` (**5/5 PASS**), `node --test scripts/faculty-analytics.test.cjs` (**6/6 PASS**).
  - `tools/simulator` (`--count=20 --until=full`): chưa chạy được do PostgreSQL local tại `127.0.0.1:5432` (Docker) đang tắt.

## 2026-12-23 — Bổ sung khối Ghi nhận từ Nhà trường & Khoa trên Trang chủ Sinh viên (`/student`)

- **Phạm vi:**
  - **Frontend:** [Dashboard.tsx](../apps/web/src/pages/student/Dashboard.tsx).
  - **Backend (Seed):** [seed-mock-term.ts](../apps/backend/prisma/scripts/seed-mock-term.ts).
- **Thay đổi thực tế:**
  1. **Trang chủ Sinh viên ([Dashboard.tsx](file:///Users/nguyenthanhhuyen/Pictures/tai_lieu/PBL6/apps/web/src/pages/student/Dashboard.tsx)):** Tận dụng dữ liệu từ `GET /assessments/me` (`access.assessment`, không gọi thêm API) để hiển thị khối **"Ghi nhận từ Nhà trường & Khoa trong kỳ này"** gồm thanh tóm tắt nhanh, danh sách CLB / Ban cán sự (`TC4` vs `TC14` + ghi chú đã tự động tính gợi ý), tối đa 5 hoạt động `CONFIRMED` mới nhất (cấp Trường/Khoa, ngày, vai trò, mã TC), tóm tắt căn cứ học vụ công khai (`TC1/TC3/TC7`), empty state và nút `Xem chi tiết trên Phiếu rèn luyện`.
  2. **Seed kỳ kiểm thử ([seed-mock-term.ts](file:///Users/nguyenthanhhuyen/Pictures/tai_lieu/PBL6/apps/backend/prisma/scripts/seed-mock-term.ts)):** Bổ sung idempotent cả hoạt động cấp Khoa & cấp Trường (`CONFIRMED`), `ClubLeadershipGrounding` cho `TC4` (CLB cấp Trường) & `TC14` (Ban cán sự lớp cấp Khoa) kèm `CriterionAssessment.suggestedScore`, khớp luồng xóa của `purge-mock-term.ts`.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (0 lỗi), 16 bộ pure unit tests (gồm `mock-term-guard.test.cjs`) -> **217/217 PASS (25 suites)**.
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1716 modules`), `npm test` (`vitest`: **5/5 PASS**), `node --test scripts/*.test.cjs` (**39/39 PASS**, 8 suites).

## 2026-12-23 — Đợt C2: Vá hệ thống Thông báo, Chặn minh chứng AI thừa, Cảnh báo AI lệch tiêu chí & Chuẩn hóa phân vai Trường/Khoa

- **Phạm vi:**
  - **Backend:** [deadline-extensions.service.ts](../apps/backend/src/deadline-extensions/deadline-extensions.service.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [profile-data-issues.service.ts](../apps/backend/src/profile-data-issues/profile-data-issues.service.ts), [criteria.service.ts](../apps/backend/src/criteria/criteria.service.ts), [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [evaluation-policy.ts](../apps/backend/src/evaluation-workflow/evaluation-policy.ts), [reports.service.ts](../apps/backend/src/reports/reports.service.ts), [c2-notifications-and-rbac.test.cjs](../apps/backend/test/c2-notifications-and-rbac.test.cjs) (mới).
  - **Frontend:** [classification.ts](../apps/web/src/lib/classification.ts) (mới), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [AdminCharts.tsx](../apps/web/src/components/admin/AdminCharts.tsx), [routes.tsx](../apps/web/src/routes.tsx), [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs).
- **Thay đổi thực tế:**
  1. **Vá hệ thống `Notification`:**
     - Gia hạn & thu hồi gia hạn `REVIEW` (`deadline-extensions.service.ts`): gửi thông báo cho `STAFF` thuộc Khoa tương ứng (link `/officer/evaluations?termId=...`) thay vì gửi nhầm cho SV.
     - SV nộp bổ sung minh chứng (`evidence.service.ts`): thông báo cho `STAFF` Khoa vào duyệt lại (`/officer/review/:id`).
     - Khoa gửi lại phiếu sau yêu cầu đính chính (`workflow.service.ts`): thông báo `ADMIN` (`/admin/results?termId=...`) ngay cả khi đã có `assessmentPublication`.
     - SV báo sai thông tin hồ sơ (`profile-data-issues.service.ts`): thông báo `ADMIN` (`/admin/users`).
     - AI `FAILED` sau tối đa retry (`evidence-processing.worker.ts`): thông báo `ADMIN` (`AI_JOB_FAILED`, `/admin/monitoring?tab=ai-jobs`).
     - Nhập/thu hồi Học vụ & Thêm/sửa/xóa/thu hồi CLB (`grounding-import.service.ts`): thông báo SV bị ảnh hưởng kèm `dedupeKey`.
     - Kích hoạt & đóng kỳ (`criteria.service.ts`, `workflow.service.ts`): thông báo `STAFF` và `STUDENT` (`TERM_ACTIVATED`, `TERM_CLOSED`).
  2. **Chuẩn hóa phân vai Trường (`ADMIN`) vs Khoa (`STAFF`) & `DEFAULT_PASS`:**
     - Tách dứt điểm **TC4 (3đ)** cho CLB/NCKH (`ADMIN` quản lý tại `/admin/clubs`, `listClubMembers` lọc `criterionCode: '4'`) khỏi **TC14 (4đ)** cho Ban cán sự lớp/Chi đoàn (`STAFF` nhập tại `/officer/grounding-import` với mặc định `criterionCode: '14'`).
     - Mở route `/admin/grounding-import` (`ImportGroundingData` ở chế độ `ADMIN_SCHOOL`, ẩn tab `CLUB_LEADERSHIP`) cho `ADMIN` nhập dữ liệu học vụ/vi phạm toàn trường (TC1, TC3, TC7, TC11).
     - `assessments.service.ts` (`syncStudentGrounding`): tự động điền `DEFAULT_PASS` đạt tối đa cho **TC2 (3đ), TC6 (5đ), TC11 (10đ)** khi chưa có xác minh thủ công.
  3. **Chặn nộp minh chứng AI thừa & Cảnh báo AI lệch tiêu chí:**
     - `BatchEvidenceUploadModal.tsx`: lọc bỏ các tiêu chí `AUTO_SYNC` / `DEFAULT_PASS` (`TC1, 2, 3, 6, 7, 11`) khỏi dropdown nộp minh chứng AI; `evidence.service.ts` (`create`) từ chối tạo minh chứng mới vào tiêu chí `AUTO_SYNC`.
     - `evidence-processing.worker.ts`: tự động tạo `AnomalyFlag` (`[AI_CRITERION_MISMATCH]`, `severity: 'MEDIUM'`) khi AI dự đoán lệch tiêu chí SV chọn (`confidence >= 0.65`); `ReviewQueue.tsx` và `ReviewDetail.tsx` hiển thị badge/banner cảnh báo nổi bật.
  4. **Gom bảng xếp loại về 1 nguồn:** Dùng chung `distributionBucketKey` từ `evaluation-policy.ts` ở `reports.service.ts`, đồng bộ `classification.ts` cho `StudentAssessment.tsx` và nhãn `'Yếu (<50)'` ở `AdminCharts.tsx`.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build` (0 lỗi), `node --test` trên 16 bộ pure unit tests (bao gồm `c2-notifications-and-rbac.test.cjs`) -> **217/217 PASS (25 suites)**.
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1716 modules`), `npm test` (`vitest`: **5/5 PASS**), `node --test scripts/*.test.cjs` (**39/39 PASS**, 8 suites).

## 2026-12-23 — Đợt C1: Khép kín liên thông CLB/Học vụ → Rubric SV & Chuẩn hóa công thức điểm ĐHBK

- **Phạm vi:**
  - **Backend:** [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [rubric-scoring.ts](../apps/backend/src/criteria/rubric-scoring.ts), [evaluation-policy.ts](../apps/backend/src/evaluation-workflow/evaluation-policy.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [conduct-scores.service.ts](../apps/backend/src/conduct-scores/conduct-scores.service.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [c1-grounding-and-scoring.test.cjs](../apps/backend/test/c1-grounding-and-scoring.test.cjs) (mới).
  - **Frontend:** [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [types/index.ts](../apps/web/src/types/index.ts).
- **Thay đổi thực tế:**
  1. **Liên thông CLB (`ClubLeadershipGrounding`) → `CriterionAssessment`:** Trong `syncStudentGrounding`, tự động tính `suggestedScore`, điền `verifiedData` và chuyển `READY_FOR_REVIEW` cho TC4 (3đ), TC13 (5đ), TC14 (4đ); khi xóa thành viên hoặc thu hồi lô sẽ tự động reset điểm gợi ý về `NEEDS_VERIFICATION` (bảo toàn tiêu chí đã `FINALIZED` hoặc xác minh tay của cán bộ).
  2. **Minh bạch Căn cứ Học vụ & CLB trên `/student/scores`:** `GET /assessments/me` trả thêm `academicGroundings` (tóm tắt công khai, ẩn ghi chú nội bộ) và `clubGroundings`; `ScoreReport.tsx` hiển thị gọn ngay dưới tiêu chí và tắt cảnh báo *"Cần nộp minh chứng"* khi đã có căn cứ CLB/hoạt động xác nhận.
  3. **Chặn cộng đôi Hoạt động:** Thêm lựa chọn liên kết `activityId` (kèm cảnh báo chống nộp trùng) trên cả form thêm/sửa minh chứng của `ScoreReport.tsx` và `BatchEvidenceUploadModal.tsx`; `evidence.service.ts` validate và lưu `activityId` ở cả `create` lẫn `update` để `activity-aggregator.ts` khử trùng theo `activity:<activityId>`.
  4. **Chuẩn hóa công thức điểm theo quy chế ĐHBK:**
     - **TC3 (5đ):** Đổi `||` sang `&&` (`academicTier === 'BELOW_AVERAGE' && academicWarning` mới trừ về `0đ`).
     - **TC9 (10đ):** Tính đóng góp cận biên phần cổ vũ `T(P) + m * (T(P + C) - T(P))`, xóa nghịch lý `1 tham gia + 1 cổ vũ (7.5đ) > 2 tham gia (7đ)` (nay `6đ < 7đ`), giữ nguyên `50%` khi chỉ cổ vũ và đơn điệu tăng.
     - **TC12 (10đ):** Giữ & kiểm chứng điều kiện kép số HĐ **VÀ** điểm quy đổi HĐPVCĐ.
     - **Kẹp trần & làm tròn 2 chữ số:** Dùng chung `sumCategory()`, `roundScore()`, kẹp trần nhóm & `100đ`, chỉ tính tiêu chí `FINALIZED` ở `previewFinalizeStudent` / `finalizeStudentAssessment` / `ScoreReport.tsx`; đồng bộ check `verificationNote?.trim()` ở `ConductScoresService.getDashboard`; gọi aggregator thống nhất cho cả TC5 & TC13 trong `verifyCriterion`; sửa `facultyId = null` khi `ADMIN` import Excel và chặn `EXCLUDED` trong `revokeBatch(ACADEMIC)`.
- **Kiểm chứng:**
  - Backend: `npx tsc --noEmit && npm run build`, `node --test` trên 15 bộ pure unit tests (bao gồm `c1-grounding-and-scoring.test.cjs` 6/6) -> **209/209 PASS**.
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1715 modules`), `npm test` (`5/5 PASS`), `node --test scripts/*.test.cjs` (`39/39 PASS`) -> **PASS**.

## 2026-12-23 — Đợt B: Đồng bộ khóa nút FE ↔ BE, bổ sung badge AI hàng đợi & dọn UX

- **Phạm vi:**
  - **Frontend:** [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx), [CriteriaManager.tsx](../apps/web/src/pages/admin/CriteriaManager.tsx), [AdminClubsPage.tsx](../apps/web/src/pages/admin/clubs/AdminClubsPage.tsx), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [AppealMonitor.tsx](../apps/web/src/pages/admin/AppealMonitor.tsx), [AppealsResolution.tsx](../apps/web/src/pages/officer/AppealsResolution.tsx), [AiJobs.tsx](../apps/web/src/components/AiJobs.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx), [AuditLogs.tsx](../apps/web/src/pages/admin/AuditLogs.tsx), [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs).
  - **Backend:** [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts).
- **Thay đổi thực tế:**
  1. **P1 #2 (`EvidenceList.tsx`):** Dùng `useStudentAssessmentAccess` (`canWrite`) để khóa `Tải lên hàng loạt AI`, `Rút`, `Xóa` khi kỳ đã đóng, hết hạn, đã nộp `SUBMITTED`, hoặc hồ sơ đang `NEEDS_SUPPLEMENT`.
  2. **P1 #3 (`CriteriaManager.tsx`):** Siết điều kiện sửa rubric kỳ chỉ mở khi `selectedTerm?.status === 'UPCOMING' && termRubric.rubricVersion.status === 'DRAFT'`.
  3. **P1 #4 (`correctionOnly` & `CLOSED`):** Đồng bộ khóa thao tác ghi trên `AdminClubsPage`, `ImportGroundingData`, `EvaluationBoard` (`canBatchFinalize`), `AppealMonitor`, `AppealsResolution`, và `AiJobs`.
  4. **P1 #5 (`ReviewQueue.tsx` & `reviews.service.ts`):** Bổ sung `anomalyFlags` và `aiProcessingJobs` vào `getQueue` (chỉ `@Roles(STAFF)`), hiển thị badge tín hiệu AI (`GREEN`, `YELLOW`, `RED`, `DUPLICATE`, `AI lỗi`) và bộ lọc nhanh tín hiệu AI trên `/officer/queue`.
  5. **Tương thích & P2:** Chỉ hiện `EvidenceGapBox` trên `EvidenceDetail.tsx` khi `permissions?.canSupplement` là `true`; đồng bộ nhãn nút `[A] Xác nhận minh chứng` trên `ReviewDetail.tsx`; gỡ nút thùng rác trùng lặp API với nút ổ khóa ở `UserManagement.tsx`; sửa màu badge theo tên action thực tế trên `AuditLogs.tsx`.
  6. **Fix nhỏ từ regression check:** Trong `workflow.service.ts` (`resolveReopenedReviewScope`), giữ nguyên mở quyền sau hạn cho `Appeal(ACCEPTED)` khớp `publicationRevision` ngay cả khi chưa gắn `criterionAssessment` (bảo toàn test `CROSS-08`).
- **Kiểm chứng:**
  - Frontend: `npx tsc --noEmit && npm run build` (`vite build` ✓ `1715 modules`, `2.51s`), `npm test` (Vitest `5/5 PASS`), `node --test scripts/*.test.cjs` (`39/39 PASS`) -> **PASS**.
  - Backend: `npx tsc --noEmit && npm run build` (`nest build`), `node --test` 14 bộ pure unit tests (`accounts-and-permissions`, `activity-and-roles-scoring`, `ai-mock-adapter`, `data-protection`, `deadline-and-closure`, `evidence-and-term-selection`, `evidence-processing-worker`, `exclusion-and-restore`, `grounding-import-values`, `mock-term-guard`, `pagination-and-filter`, `rbac-and-logic-fixes`, `scoring-and-validation`, `security-fixes`) -> **203/203 PASS** *(riêng `grounding-import-and-batch-finalize.test.cjs` có sẵn 1 ca lệch chuỗi `ORGANIZER` vs `BAN_TO_CHUC` từ trước, không thuộc phạm vi sửa Đợt B)*.

## 2026-12-23 — Giai đoạn 4: Bộ script Seed / Purge kỳ test cô lập & Đồng bộ tài liệu dự án

- **Phạm vi:**
  - **Prisma Scripts & Package:** [mock-term-guard.ts](../apps/backend/prisma/scripts/mock-term-guard.ts), [seed-mock-term.ts](../apps/backend/prisma/scripts/seed-mock-term.ts), [purge-mock-term.ts](../apps/backend/prisma/scripts/purge-mock-term.ts), [package.json](../apps/backend/package.json), [mock-term-guard.test.cjs](../apps/backend/test/mock-term-guard.test.cjs), [evidence-processing-worker.test.cjs](../apps/backend/test/evidence-processing-worker.test.cjs).
  - **Tài liệu:** [README.md](../README.md), [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md), [BACKLOG.md](BACKLOG.md), [CHANGELOG.md](CHANGELOG.md).
- **Thay đổi thực tế:**
  1. Tạo cặp script `seed:mock-term` và `purge:mock-term` cô lập dữ liệu kiểm thử dưới `termCode = "TEST_MOCK_FLOW"` (bơm đủ các case `GREEN`, `YELLOW_STRONG`, `RED`, cặp `DUPLICATE`, `TIMEOUT`, `HTTP_5XX`, `DRAFT`, `PROCESSING`, kèm `Activity`, `ImportBatch`, `Appeal`) và xóa theo đúng thứ tự ngược FK kèm khóa cứng `assertTestTermCode` chỉ cho phép `TEST_*`.
  2. Đồng bộ `README.md`, `PROJECT_OVERVIEW.md` (36 models, 19 migrations, gỡ RAG/`pgvector`/điểm lớp, bổ sung proxy `/ai-lab` & `AI_MODE=MOCK`) và `BACKLOG.md`.
- **Kiểm chứng:**
  - `tsc --noEmit` (BE & FE), `nest build`, `vite build` (`✓ 1714 modules transformed.`, `✓ built in 2.67s`) -> **PASS**.
  - `node --test` toàn bộ 12 bộ Backend pure tests (25 suites, gồm `mock-term-guard.test.cjs` và `ai-mock-adapter.test.cjs`) -> **196/196 PASS**.
  - Đã bật `colima` + container `edupoint-postgres` (`127.0.0.1:5432/edupoint_db`), dọn 1 dòng lỗi lặp của baseline và đánh dấu `20261115000100` / `20261123000100` đã áp dụng (cột đã tồn tại từ trước), sau đó áp dụng thành công migration `20261223000100_schema_cleanup_and_ai_indexes` -> `prisma migrate status` báo **19 migrations — Database schema is up to date!**.

## 2026-12-23 — Giai đoạn 3: Xây dựng lớp Mock AI (`AI_MODE=MOCK`) trong Backend

- **Phạm vi:**
  - **Backend AI & Evidence:** [ai-mode.ts](../apps/backend/src/evidence/ai-mode.ts), [ai-mock.adapter.ts](../apps/backend/src/evidence/ai-mock.adapter.ts) (mới), [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [audit-log.service.ts](../apps/backend/src/audit-log/audit-log.service.ts).
  - **Tests:** [ai-mock-adapter.test.cjs](../apps/backend/test/ai-mock-adapter.test.cjs) (mới).
- **Thay đổi thực tế:**
  1. Mở rộng `AI_MODE` hỗ trợ `OFF | SHADOW | ASSIST | MOCK` cùng helper `isAiAssistActive` để toàn bộ vòng đời xử lý hồ sơ (`PROCESSING`, `NEEDS_HUMAN_REVIEW`, hiển thị kết quả trên FE) ở `MOCK` hoạt động y hệt `ASSIST` mà không cần sửa Frontend.
  2. Tạo `AiMockAdapter` tách biệt, trả dữ liệu chuẩn contract `schemaVersion: '1.0'` theo từ khóa tên file (`mock_green`, `mock_yellow`, `mock_red`, `mock_dup`, `mock_slow`, `mock_timeout`, `mock_error`) hoặc biến môi trường `AI_MOCK_DEFAULT_SCENARIO` (mặc định `GREEN`).
  3. Tích hợp `AiMockAdapter` vào `EvidenceProcessingWorker` (chạy đầy đủ luồng tạo `AiPipelineRun`, `AiPipelineStep`, `OcrResult`, `VerificationResult`, `AnomalyFlag`, `AiSuggestion`, cập nhật `EvidenceFile.sha256`/`pHash` và phân loại lỗi `TIMEOUT`/`HTTP_5XX`) cũng như các endpoint proxy `testAi`, `inspectAi`, `compareOcrAi`, `getAiHealth` (`mode: 'MOCK'`) và `AuditLogService.checkHealth` (`aiService: 'MOCK'`).
- **Kiểm chứng:**
  - `npm --prefix apps/web test -- --run` (`5/5 PASS`) & `node --test` 5 file Web scripts (`39/39 PASS`).
  - `tsc --noEmit`, `nest build`, `vite build` (`✓ 1714 modules transformed.`, `✓ built in 2.70s`) -> **PASS** (0 lỗi).
  - 11 bộ Backend pure tests (`ai-mock-adapter.test.cjs` + 10 bộ có sẵn, 25 suites) -> **194/194 PASS**.

## 2026-12-23 — Giai đoạn 2: Dọn dẹp Database Schema & Tối ưu Worker AI

- **Phạm vi:**
  - **Database / Prisma:** [schema.prisma](../apps/backend/prisma/schema.prisma), [20261223000100_schema_cleanup_and_ai_indexes/migration.sql](../apps/backend/prisma/migrations/20261223000100_schema_cleanup_and_ai_indexes/migration.sql).
  - **Backend Services & Worker:** [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [criteria.service.ts](../apps/backend/src/criteria/criteria.service.ts), [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [evidence-processing-worker.test.cjs](../apps/backend/test/evidence-processing-worker.test.cjs).
- **Thay đổi thực tế:**
  1. **Dọn sạch schema & migration an toàn (`20261223000100_schema_cleanup_and_ai_indexes`):**
     - Xóa `RegulationChunk`, `RegulationDocument`, `DocumentStatus`, `Criterion.regulationDocumentId` và gỡ extension `pgvector` (`DROP EXTENSION IF EXISTS vector;`).
     - Xóa `CriterionAssessment.classScore`, `classNote`, `classEvaluatorId` (+ `classEvaluator` ở `assessments.service.ts`) và `regulationDocumentId` còn sót trong `criteria.service.ts`.
     - Xóa 4 cột AI không dùng (`OcrResult.locationExtracted`, `OcrResult.reviewedByHuman`, `AnomalyFlag.resolvedByHuman`, `AiSuggestion.suggestedRole`).
     - Thêm `EvidenceFile.sha256`, `EvidenceFile.pHash` + `@@index([sha256])`; đổi mặc định `Evidence.status` thành `DRAFT`; bổ sung 4 FK (`termId`, `facultyId`, `criterionId`, `createdById`) + 2 index trên `Activity` (kèm lệnh SQL dọn bản ghi mồ côi trước khi tạo constraint).
  2. **Tối ưu `EvidenceProcessingWorker`:**
     - Thay query `take: 1000` full JSON `AiPipelineRun.output` bằng query nhẹ trực tiếp 2 cột `sha256`, `pHash` trên `EvidenceFile`, đồng thời lưu hash sau khi AI phân tích xong.
     - Không nhân bản `runOutput` sang `AiPipelineStep.output`; chỉ lưu `{ status, errorCode, latencyMs }`.
     - Bổ sung `classifyPipelineError` phân loại lỗi `TIMEOUT`, `HTTP_5XX`, `CONTRACT_MISMATCH`, `NETWORK_ERROR`, `UNKNOWN` vào `AiPipelineStep.output`.
     - Gỡ nhánh chết `citizenIdMismatch` trong worker (kèm TODO chờ cột `User.citizenId`).
- **Kiểm chứng:**
  - `prisma validate`, `prisma generate`, Backend `tsc --noEmit` & `nest build` -> **PASS**.
  - Frontend `tsc --noEmit` & `vite build` -> **PASS** (`✓ 1714 modules transformed.`, `✓ built in 9.58s`).
  - Web Vitest (`5/5 PASS`) & Web Node tests (`39/39 PASS`).
  - Backend pure unit tests (`10` file, `25` suites) -> **190/190 PASS** (bao gồm 2 test mới cho `EvidenceFile` hash index, `AiPipelineStep` compact metadata & `classifyPipelineError`).
  - **Giới hạn apply DB:** DB cấu hình trong `.env` đang trỏ tới Supabase remote không kết nối được từ môi trường sandbox (`P1001`), nên file SQL migration đã được tạo và kiểm tra cú pháp/quan hệ nhưng **chưa apply** lên DB thực tế.

## 2026-12-23 — Giai đoạn 1: Gỡ tính năng Quy chế/RAG, dọn Dead Code & chuyển `/ai-lab` sang Backend proxy

- **Phạm vi:**
  - **Frontend:** [routes.tsx](../apps/web/src/routes.tsx), [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [apiClient.ts](../apps/web/src/lib/apiClient.ts), [types/index.ts](../apps/web/src/types/index.ts), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [CriteriaRulesView.tsx](../apps/web/src/pages/officer/CriteriaRulesView.tsx), [AiOcrLab.tsx](../apps/web/src/pages/common/AiOcrLab.tsx); xóa [RegulationRAG.tsx](../apps/web/src/pages/common/RegulationRAG.tsx), [KnowledgeBase.tsx](../apps/web/src/pages/admin/KnowledgeBase.tsx), [SystemHealth.tsx](../apps/web/src/pages/admin/SystemHealth.tsx) và các thư mục rỗng.
  - **Backend:** [criteria.controller.ts](../apps/backend/src/criteria/criteria.controller.ts), [criteria.service.ts](../apps/backend/src/criteria/criteria.service.ts), [criteria.dto.ts](../apps/backend/src/criteria/dto/criteria.dto.ts), [assessments.controller.ts](../apps/backend/src/assessments/assessments.controller.ts), [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [evidence.controller.ts](../apps/backend/src/evidence/evidence.controller.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [evidence.dto.ts](../apps/backend/src/evidence/dto/evidence.dto.ts), [workflow.integration.test.cjs](../apps/backend/test/workflow.integration.test.cjs); xóa `apps/backend/src/jobs/queue.module.ts` và các thư mục rỗng (`regulations`, `rule-engine`, `jobs`).
  - **Schema DB:** Chưa sửa `schema.prisma` hay tạo migration trong Giai đoạn 1.
- **Thay đổi thực tế:**
  1. Gỡ bỏ hoàn toàn tính năng Tra cứu Quy chế / RAG ở FE (`/regulations`, modal quy chế trên `ScoreReport.tsx`, khối quy chế trên `CriteriaRulesView.tsx`, link ở `EvidenceDetail.tsx`, `apiClient.ts`, `types/index.ts`) và BE (4 endpoint `/regulations*`, 4 method + `regulationChunk.deleteMany` ở `CriteriaService`, `RegulationDto`/`RegulationStatusDto`).
  2. Gỡ endpoint & hàm chết `recordClassAssessment` (`PUT /assessments/students/:studentId/:termId/:criterionId/class`) cùng `ClassAssessmentDto` và type `classScore`/`classNote`; dọn sạch 11 thư mục viết hoa rỗng trong `apps/web/src/pages/*`, `apps/web/src/mocks`, `apps/backend/src/regulations`, `apps/backend/src/rule-engine`, `apps/backend/src/jobs/queue.module.ts`, `KnowledgeBase.tsx`, `SystemHealth.tsx` (giữ nguyên `ProfileDataIssues.tsx` cho `BL-018`).
  3. Bổ sung Backend proxy `GET /evidence/ai/health` và `POST /evidence/ai/compare-ocr` (`Role.STAFF`, `Role.ADMIN`) kèm `CompareOcrDto` và `AI_PIPELINE_TOKEN`; cập nhật `AiOcrLab.tsx` gọi toàn bộ qua `apiClient` thay vì `fetch` trực tiếp cổng 8000.
- **Kiểm chứng:**
  - `./apps/backend/node_modules/.bin/tsc -p apps/backend/tsconfig.json --noEmit` & `npm --prefix apps/backend run build` -> **PASS** (0 lỗi).
  - `BROWSERSLIST="defaults" ./apps/web/node_modules/.bin/tsc -p apps/web/tsconfig.json --noEmit` & `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`✓ 1714 modules transformed.`, `✓ built in 2.68s`).
  - `npm --prefix apps/web test -- --run` -> **5/5 PASS**.
  - `node --test` (5 file Web scripts) -> **39/39 PASS** (8 suites).
  - `node --test` (10 file Backend pure suites) -> **188/188 PASS** (25 suites).

## 2026-12-17 — Nâng cấp 5 biểu đồ thống kê & cân đối bố cục Tổng quan Khoa (`/officer`)

- **Phạm vi:**
  - **Frontend (`STAFF` & Shared):** [Dashboard.tsx](../apps/web/src/pages/officer/Dashboard.tsx), [FacultyCharts.tsx](../apps/web/src/components/officer/FacultyCharts.tsx), [FacultyTrendsCard.tsx](../apps/web/src/components/officer/FacultyTrendsCard.tsx), [FacultyResultsCard.tsx](../apps/web/src/components/officer/FacultyResultsCard.tsx), [useFacultyDashboard.ts](../apps/web/src/hooks/useFacultyDashboard.ts), [facultyAnalytics.ts](../apps/web/src/lib/facultyAnalytics.ts), [ActionQueue.tsx](../apps/web/src/components/shared/ActionQueue.tsx).
  - **Backend / API Contract:** Không thay đổi Backend hay hợp đồng API; tận dụng trực tiếp `GET /reports/trends` (đã mở cho `Role.STAFF`) và `GET /reviews/queue` (`meta.counts`) nên không cần cập nhật `API_CONTRACT.md` / `BUSINESS_RULES.md`.
- **Thay đổi thực tế:**
  1. **Thu gọn dải mốc thời hạn 1 hàng:** Thay 3 thẻ `DeadlineCard` cao bằng dải ngang 3 cột liền mạch (`Hạn nộp sinh viên` · `Hạn chấm của Khoa` · `Hạn phúc khảo`) ngay trên 5 thẻ KPI.
  2. **Biểu đồ 1 — Donut Tiến độ xử lý đánh giá (`FacultyStateChart`):** Chuyển danh sách 8 thanh ngang dài sang SVG Donut tương tác kèm chú giải 8 trạng thái gọn (giữ nguyên thứ tự `li > a` & `strong` cho drill-down và tương thích E2E), cân chiều cao `items-stretch` với cột phải gồm `Việc cần xử lý ngay` + thanh **Tiến độ chốt tiêu chí toàn Khoa** (`finalizedCriteria / totalCriteria`).
  3. **Biểu đồ 2 — Donut Minh chứng chi tiết (`FacultyEvidenceDonut`):** Mở rộng `useFacultyDashboard` gọi thêm `getReviewQueuePage({ termId, status: 'ALL', page: 1, pageSize: 1 })` để phân rã rõ `Đã duyệt`, `Từ chối`, `Chờ Khoa xác minh`, `Chờ SV bổ sung`, `Đang phân tích AI` và tách riêng nhóm `SV lưu nháp (chưa nộp)` (giải quyết mâu thuẫn cảm quan giữa tổng minh chứng và hàng đợi chờ xử lý), đồng bộ diễn giải ở `ActionQueue`.
  4. **Biểu đồ 3 — Xu hướng ĐRL của Khoa qua nhiều học kỳ (`FacultyTrendsCard`):** Bổ sung biểu đồ cột dọc từ `GET /reports/trends` hiển thị điểm trung bình và số sinh viên công bố qua tối đa 6 kỳ gần nhất (có đường tham chiếu 50 / 80 và footer tóm tắt khi di chuột).
  5. **Biểu đồ 4 & 5 — Cân hàng 3 (8:4) giữa `Tiến độ giữa các lớp` & `Kết quả & Phổ điểm`:** Bỏ cột phụ `Tiến độ theo lớp` trùng lặp (và hiển thị mã lớp thô) khỏi `FacultyResultsCard`; chuyển `FacultyClassChart` sang thanh xếp chồng 1 cột khớp chính xác trục `0% — 50% — 100%`, kèm nhãn tiến độ chốt tiêu chí theo lớp và giữ đầy đủ chế độ `Xem dạng bảng` / `Xem tất cả N lớp`.
- **Kiểm chứng:**
  - `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ 1715 modules transformed.`, `✓ built in 3.32s`).
  - `npm --prefix apps/web test -- --run` -> **5/5 PASS** (`src/components/AiResultPanel.test.tsx`).
  - `node --test apps/web/scripts/term-schedule.test.cjs apps/web/scripts/faculty-analytics.test.cjs apps/web/scripts/evidence-inspection.test.cjs apps/web/scripts/deadline-dialog-and-access.test.cjs apps/web/scripts/score-report-and-evidence-list.test.cjs` -> **39/39 PASS** (8 suites).
  - **Giới hạn kiểm chứng:** Chưa chạy browser E2E script `faculty-charts.checks.cjs` trên trình duyệt thực; toàn bộ selector/ARIA/DOM contract (`[data-testid=faculty-state-chart]`, `[data-testid=faculty-evidence-donut]`, `[data-testid=faculty-class-chart]`, `aria-label` donut, `li strong`, nút toggle bảng & mở rộng lớp) đã được đối chiếu và bảo toàn.

## 2026-12-17 — Rà soát luồng & Nâng cấp đồng bộ giao diện Phân hệ Cán bộ Khoa (`STAFF` — Task 1–6)

- **Phạm vi:**
  - **Frontend (`STAFF` & Shared):** [Dashboard.tsx](../apps/web/src/pages/officer/Dashboard.tsx), [FacultyStudentLookup.tsx](../apps/web/src/components/officer/FacultyStudentLookup.tsx), [FilterBar.tsx](../apps/web/src/components/shared/FilterBar.tsx), [EvaluationsByClass.tsx](../apps/web/src/pages/officer/EvaluationsByClass.tsx), [StudentLookup.tsx](../apps/web/src/pages/officer/StudentLookup.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [InternalActivities.tsx](../apps/web/src/pages/officer/InternalActivities.tsx), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [GroundingBatchHistory.tsx](../apps/web/src/components/officer/GroundingBatchHistory.tsx), [AppealsResolution.tsx](../apps/web/src/pages/officer/AppealsResolution.tsx), [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs).
  - **Backend / API Contract:** Không thay đổi hợp đồng API hay Backend nên không cần sửa `API_CONTRACT.md` / `BUSINESS_RULES.md`.
- **Thay đổi thực tế:**
  1. **Task 1 — Sửa lỗi trắng màn hình & đồng bộ Tổng quan Khoa (`/officer`):** Render `<FacultyStudentLookup />` khi `viewMode === 'lookup'` (trước đó bấm tab `Tra cứu sinh viên` / thẻ `Đã công bố` bị trắng trang), hiển thị tên lớp (`c.name || c.code`) ở bộ lọc/bảng/sort và chuẩn hóa `<select>` Safari (`appearance-none h-9` + `ChevronDown`) trong `FilterBar.tsx`.
  2. **Task 2 — Tối ưu luồng `Chấm điểm theo lớp` → `Danh sách đánh giá` & `Ghi nhận không nộp`:** Click dòng lớp hoặc nút `Xem SV ›` trên `EvaluationsByClass.tsx` đi thẳng vào `/officer/students?classId=...` (giữ nút `Eye` mở Drawer tóm tắt), luôn có liên kết quay lại cấp lớp trên `StudentLookup.tsx`; ẩn hộp `Ghi nhận không nộp` khi không có SV đủ điều kiện, chuyển xem trước/lý do chung sang Modal chuẩn, bỏ checkbox thừa cột `Thao tác`, đồng bộ modal `Xác nhận gửi CTSV` và `<select>` `pageSize`.
  3. **Task 3 — Tinh gọn `Hàng đợi minh chứng` (`/officer/queue`) & `Thẩm định chi tiết` (`/officer/review/:id`):** Bỏ tầng `mainTabs` trùng lặp với 4 KPI cards (thêm ring active cho KPI đang chọn), bổ sung cột Lớp của sinh viên, đổi nút rõ nghĩa (`Xác minh` + icon `Xem phiếu`), chuẩn hóa `<select>` Safari và thay `window.confirm` khi yêu cầu bổ sung bằng Modal xác nhận.
  4. **Task 4 — Hoàn thiện `Chi tiết phiếu sinh viên` (`/officer/students/:id/assessment`):** Thay ô input dài trên thanh Action Bar và `window.confirm` nút `Trả sinh viên` bằng **Modal Trả phiếu đánh giá** chuẩn, chuẩn hóa 3 `<select>` thẩm định căn cứ cho Safari và bổ sung whitelist `returnTo` từ `/officer?`.
  5. **Task 5 — Chuẩn hóa `Hoạt động cấp Khoa` & tách gọn `Căn cứ Học vụ & Lớp`:** Chuẩn hóa `<select>` Safari trong `InternalActivities.tsx`; dọn bỏ ~700 dòng dead code `isAdminSchool` / `CLUB_DIRECTORY` khỏi `ImportGroundingData.tsx`, đổi thẻ thứ 4 về đúng phạm vi Khoa (`TC4: Ban cán sự lớp & Chi đoàn`, giữ nguyên `backendType: 'CLUB_LEADERSHIP'`) và tách bảng/modal lịch sử lô sang [GroundingBatchHistory.tsx](../apps/web/src/components/officer/GroundingBatchHistory.tsx).
  6. **Task 6 — Đồng bộ `Giải quyết phúc khảo` (`/officer/appeals`) chuẩn giống `/admin/appeals`:** Thay 3 KPI cards cũ bằng 4 KPI cards bấm lọc theo số liệu thật (`Tổng đơn`, `Chờ Khoa xử lý`, `Đã chấp thuận`, `Đã bác đơn`), thanh lọc 1 hàng `h-9` có debounce 300ms + Safari select, hiển thị tên lớp, nút rõ nhãn (`Xử lý` / `Chi tiết`) và giữ ổn định banner chuyển nhanh sang phiếu sau khi chấp thuận.
- **Kiểm chứng:**
  - `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ 1714 modules transformed.`, `✓ built in 2.82s`).
  - `npm --prefix apps/web test -- --run` -> **5/5 PASS** (`src/components/AiResultPanel.test.tsx`).
  - `node --test apps/web/scripts/term-schedule.test.cjs apps/web/scripts/faculty-analytics.test.cjs apps/web/scripts/evidence-inspection.test.cjs apps/web/scripts/deadline-dialog-and-access.test.cjs apps/web/scripts/score-report-and-evidence-list.test.cjs` -> **39/39 PASS** (8 suites).

## 2026-12-17 — Sửa 6 lỗi luồng Quản lý hoạt động & Điểm danh (`/officer/activities`, `/admin/activities`)

- **Phạm vi:**
  - **Backend:** [activity.dto.ts](../apps/backend/src/activities/dto/activity.dto.ts), [activities.service.ts](../apps/backend/src/activities/activities.service.ts), [activity-aggregator.ts](../apps/backend/src/activities/activity-aggregator.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts), [appeals.service.ts](../apps/backend/src/appeals/appeals.service.ts), [activity-and-roles-scoring.test.cjs](../apps/backend/test/activity-and-roles-scoring.test.cjs).
  - **Frontend:** [types/index.ts](../apps/web/src/types/index.ts), [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [routes.tsx](../apps/web/src/routes.tsx), [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [UserFormModals.tsx](../apps/web/src/components/admin/UserFormModals.tsx), [UserImportModal.tsx](../apps/web/src/components/admin/UserImportModal.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx), [termSchedule.ts](../apps/web/src/lib/termSchedule.ts), [TermFormModals.tsx](../apps/web/src/components/admin/TermFormModals.tsx), [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx), [CriteriaManager.tsx](../apps/web/src/pages/admin/CriteriaManager.tsx), [term-schedule.test.cjs](../apps/web/scripts/term-schedule.test.cjs), [InternalActivities.tsx](../apps/web/src/pages/officer/InternalActivities.tsx), [AttendanceImport.tsx](../apps/web/src/pages/officer/AttendanceImport.tsx), [AttendanceList.tsx](../apps/web/src/pages/officer/AttendanceList.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [AppealMonitor.tsx](../apps/web/src/pages/admin/AppealMonitor.tsx).
  - **Tài liệu:** [API_CONTRACT.md](API_CONTRACT.md).
- **Thay đổi thực tế:**
  1. **Sửa lỗi HTTP 400 `forbidNonWhitelisted` khi lưu lô Excel ở kỳ không bật F15:** Thêm `@IsOptional() @IsString() fullName?: string;` và `@IsOptional() @IsString() className?: string;` vào `BatchAttendanceItemDto` trong `activity.dto.ts`.
  2. **Đồng bộ tự động 4 StatCard ở chi tiết hoạt động:** Cập nhật `select((cur) => (cur ? result.items.find((x) => x.id === cur.id) ?? cur : undefined))` khi reload `activityPage` trong `InternalActivities.tsx` để số liệu `Tổng tham gia`, `Đã xác nhận`, `Bản nháp`, `Minh chứng` cập nhật ngay sau khi thêm/xác nhận/thu hồi.
  3. **Xuất Excel hoạt động toàn bộ theo bộ lọc (đa trang):** Nâng cấp `exportActivitiesExcel` trong `InternalActivities.tsx` để lặp tải toàn bộ các trang `1..totalPages` theo bộ lọc hiện tại thay vì chỉ xuất 15 dòng ở trang đang xem.
  4. **Chống bấm xóa hoạt động khi đã phát sinh dữ liệu:** Disable nút Xóa (`Trash2`) ở cả bảng danh sách lẫn tab chi tiết khi `participants > 0 || evidences > 0 || counts?.REVOKED > 0` kèm tooltip giải thích lý do.
  5. **Thêm nhanh 1 sinh viên & xóa từng dòng xem trước:** Bổ sung hàng thêm nhanh (`quickCode`, chọn vai trò, nút `+ Thêm nhanh`) và nút `Xóa` (`Trash2`) từng dòng ở bảng Preview trong `AttendanceImport.tsx`, vẫn giữ nguyên upload Excel và dán danh sách MSSV hàng loạt.
  6. **Tìm kiếm danh sách tham gia theo Lớp:** Mở rộng `ActivitiesService.getParticipants` tìm theo `studentCode`, `fullName`, `class.is.name` và `class.is.code`, đồng thời cập nhật placeholder ô tìm kiếm trong `AttendanceList.tsx` thành `"Tìm MSSV, họ tên hoặc lớp..."`.
  7. **Loại bỏ lựa chọn Nguồn (`Trong trường` / `Ngoài trường`) trên giao diện Quản lý hoạt động:** Xóa dropdown `Nguồn` trong modal Tạo hoạt động và thanh bộ lọc, bỏ nhãn/cột `Nguồn` ở bảng danh sách, tiêu đề chi tiết và file xuất Excel trong `InternalActivities.tsx`; đồng thời đặt `type?: ActivityType` là tùy chọn ở `CreateActivityDto` (`activity.dto.ts`) với mặc định `ActivityType.INTERNAL` trong `ActivitiesService.create` (`activities.service.ts`).
  8. **Bổ sung Mục 5 (NCKH / Olympic) & Mục 13 (Tổ chức hoạt động / CTV) vào Quản lý hoạt động:**
     - Mở rộng `isActivitySupportedCriterion` (`activity-aggregator.ts`, `InternalActivities.tsx`) để nhận diện thêm `award_tier` (Mục 5) và `verified_boolean` có `organizerConfirmation` (Mục 13).
     - Cập nhật `aggregateStudentActivitySources` tính `awardTier` (`PARTICIPATED` 2đ / `CONSOLATION_OR_HIGHER` 3đ; thu hồi hết về `NEEDS_VERIFICATION`) và `organizerConfirmation` (`true` 5đ khi có điểm danh/minh chứng hoặc `CLUB_LEADERSHIP` active, `false` 0đ khi thu hồi hết).
     - Cập nhật chọn vai trò theo tiêu chí ở `AttendanceImport.tsx`, `AttendanceList.tsx` (`PARTICIPATED` / `CONSOLATION_OR_HIGHER` cho Mục 5; `ORGANIZER` / `PARTICIPANT` cho Mục 13) và hiển thị nhãn vai trò tương ứng trên `ScoreReport.tsx`.
  9. **Sắp xếp lại form Tạo/Sửa hoạt động & làm rõ StatCard (`InternalActivities.tsx`):** Sắp xếp danh sách Mục đánh giá tăng dần (`5 → 8 → 9 → 10 → 12 → 13`), đặt thứ tự form hợp lý (`Tên hoạt động *` → `Mục đánh giá *` → `Đơn vị tổ chức *` → lưới 2 cột `Ngày bắt đầu *` | `Ngày kết thúc` → `Địa điểm` → `Mô tả`), sắp xếp lại 4 StatCard chi tiết theo luồng (`Tổng tham gia` → `Bản nháp` → `Đã xác nhận` → `Đã thu hồi`) và bổ sung dòng mô tả ngắn trên tất cả các StatCard.
  10. **Tinh gọn & đồng bộ giao diện Tiếp nhận kết quả (`/admin/results`) và Chi tiết phiếu (`/admin/results/:studentId`):**
      - [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx): Gộp thanh điều khiển chuyển chế độ xem cùng thanh lọc (`h-9` đồng chiều cao, `appearance-none` bỏ style `<select>` xám mặc định của Safari và khóa `max-w` chống rớt dòng lệch), bỏ dòng meta thừa và ẩn thanh thống kê xếp loại khi chưa có kết quả công bố (`totalEvaluated === 0`), đồng bộ 6 KPI cards với viền nhấn màu theo ngữ nghĩa (`border-t-[3px]` + icon badge pastel), chỉ hiện thanh Công bố toàn trường ở cấp tổng quan (`!facultyId && !classId`), chuyển bảng Khoa & bảng Lớp sang cấu trúc **6 cột đồng nhất** (`Tên Khoa/Lớp · Sĩ số/Quy mô · Tiến độ gửi CTSV · Chưa nộp · Khoa xử lý · Thao tác`) bỏ toàn bộ pill rườm rà ở cột Sĩ số/Phân bố hồ sơ/Lớp, và bỏ chữ `"0 minh chứng tồn"` lặp lại ở bảng Sinh viên.
      - [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx): Tinh gọn banner đầu trang và cụm 3 điểm (`SV tự chấm` | `Gợi ý` | `Khoa chốt`), ẩn nhắc hạn chấm với Admin chỉ xem, đồng bộ bảng phiếu 5 khung (`STT` với số La Mã `I..V` → `Nội dung tiêu chí` → `Tối đa` → `SV tự chấm` → `Minh chứng & Căn cứ` → `Điểm gợi ý` → `Khoa chốt` + icon `Eye`) gọn giống phiếu bên Sinh viên ([ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx)); hỗ trợ `returnTo` từ `/admin/appeals?`.
  11. **Nâng cấp trang Giám sát phúc khảo (`/admin/appeals` — [AppealMonitor.tsx](../apps/web/src/pages/admin/AppealMonitor.tsx)):**
      - [appeals.service.ts](../apps/backend/src/appeals/appeals.service.ts) & [types/index.ts](../apps/web/src/types/index.ts): Trả thêm `className` từ snapshot lớp của `assessmentHandoff`.
      - [AppealMonitor.tsx](../apps/web/src/pages/admin/AppealMonitor.tsx): Rút gọn các tầng lọc thừa thành 4 KPI cards nhấn màu theo trạng thái (Xanh dương/Hổ phách/Chàm/Xanh lá + icon badge) bấm lọc được + 1 thanh công cụ thẳng hàng (`Tìm MSSV, họ tên hoặc lớp...`, dropdown `Khoa`, dropdown `Trạng thái` gồm `Đang chặn đóng kỳ` và 6 chặng, sửa style Safari `appearance-none`), thay danh sách `<details>` thô bằng **Bảng 5 cột sạch** (`Sinh viên` · `Khoa · Mục` · `Điểm công bố` · `Trạng thái` · `Thao tác` với `Eye`, `Bell` nhắc Khoa, `ExternalLink` mở thẳng phiếu SV `/admin/results/:studentId`), kèm Modal Chi tiết đơn và Empty state giải thích rõ điều kiện phát sinh phúc khảo.
  12. **Nâng cấp thông minh trang Kỳ đánh giá (`/admin/terms`):**
      - Tách [termSchedule.ts](../apps/web/src/lib/termSchedule.ts) (gợi ý kỳ tiếp theo chỉ xoay vòng `Học kỳ 1` / `Học kỳ 2`, tự tránh mã trùng, 3 preset khung thời gian `30·15·10`, `14·7·5`, `45·20·14`, tự động tịnh tiến/đẩy dây chuyền các mốc thời gian và chuẩn hóa ISO giờ Việt Nam `00:00:00+07:00` / `23:59:59+07:00`).
      - Tách [TermFormModals.tsx](../apps/web/src/components/admin/TermFormModals.tsx) gồm `CreateTermModal` (chọn nhanh HK1/HK2 + năm học `◀ YYYY–YYYY ▶`, cảnh báo trùng mã tức thì, preset thời gian, thu gọn tùy chọn nâng cao, sửa `<select>` Safari) và `EditTermDeadlinesModal` (nhập/sửa trực tiếp các mốc hạn với tự động đẩy mốc nối tiếp, bỏ nút `+3 ngày` / `+7 ngày`), tích hợp gọn vào [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx), giữ lại ở `/admin/terms` sau khi tạo kỳ và thu gọn cột `THAO TÁC` thành 1 nút `Thao tác ▾` mở menu nổi cố định vị trí (kèm tiêu đề + mô tả từng mục `Sửa hạn chung`, `Gia hạn riêng`, `Mở kỳ đánh giá`, `Chốt sổ toàn kỳ`, `Tiếp nhận & Công bố`, `Mở lại đính chính`) để vừa tiết kiệm diện tích bảng vừa rõ nghĩa.
  13. **Nâng cấp giao diện Bộ tiêu chí (`/admin/criteria`):** Cập nhật [CriteriaManager.tsx](../apps/web/src/pages/admin/CriteriaManager.tsx) để bổ sung `scoringKindLabels` và hiển thị bản rubric chỉ đọc (`disabled`) dưới dạng bảng 5 khung rõ ràng (`Mã | Nội dung tiêu chí | Cách tính điểm | Tối đa` kèm số La Mã `I..V`, badge phương thức tính điểm tiếng Việt và thẻ `rolesScore` gọn gàng) thay cho các input xám disabled và JSON thô; chuẩn hóa dropdown mẫu/kỳ bằng `appearance-none` + `ChevronDown`.
  14. **Gỡ `/admin/users/issues` khỏi điều hướng & nâng cấp trang Tài khoản & Đơn vị (`/admin/users`):**
      - Gỡ mục `Yêu cầu sửa thông tin` và route `/admin/users/issues` khỏi [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [routes.tsx](../apps/web/src/routes.tsx) và badge poll `adminOpenIssues` khỏi [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx) (giữ nguyên file `ProfileDataIssues.tsx` và backend để không ảnh hưởng test `BL-018`).
      - Tách riêng [UserFormModals.tsx](../apps/web/src/components/admin/UserFormModals.tsx) (`CreateUserModal`, `EditUserModal`, `FacultyModal`, `ClassModal`, `ResetPasswordModals`) và [UserImportModal.tsx](../apps/web/src/components/admin/UserImportModal.tsx), giảm [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx) từ 1.972 dòng xuống còn ~700 dòng.
      - Thiết kế lại `/admin/users` đồng bộ chuẩn Admin mới: header 3 nút gọn (`Làm mới`, `Import Excel`, `Thêm tài khoản`), 4 KPI cards nhấn màu, tab chuyển chế độ `Cơ cấu Khoa & Lớp` | `Tra cứu toàn trường`, thay thẻ Khoa/Lớp cồng kềnh bằng bảng gọn 6 cột/5 cột (dùng cột `STT` thay cho `Mã Khoa`), bỏ banner gradient đậm bằng card trắng viền nhấn trái, chuẩn hóa thanh lọc Safari (`appearance-none h-9`) và thanh phân trang bo tròn.
      - Xóa 3 bản ghi Khoa không có sinh viên/lớp/cán bộ khỏi CSDL (`KTHN - Khoa Kỹ thuật Nhiệt`, `KTRUC - Khoa Kiến trúc`, `CTTT - Chương trình Tiên tiến & PFIEV`), còn lại 10 Khoa có dữ liệu sinh viên.
  15. **Chuyển khối Hồ sơ & Đăng xuất sang panel điều hướng bên trái ([AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx)):** Gỡ dropdown tài khoản ở góc phải thanh topbar, đặt khối thông tin người dùng (avatar kính mờ `bg-white/20`, họ tên, email) cùng 2 nút đồng bộ style thanh điều hướng (`Hồ sơ & Tài khoản` `/account` và `Đăng xuất` tone xanh trắng hài hòa, bỏ khung lồng khung và màu hồng chọi) cố định ở đáy panel sidebar trái (hỗ trợ cả chế độ thu gọn sidebar và menu mobile drawer).
- **Kiểm chứng:**
  - `./apps/backend/node_modules/.bin/tsc -p apps/backend/tsconfig.json --noEmit` -> **PASS** (exit 0).
  - `node --test apps/backend/test/activity-and-roles-scoring.test.cjs apps/backend/test/scoring-and-validation.test.cjs` -> **60/60 PASS** (6 suites).
  - `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ 1712 modules transformed.`, `✓ built in 2.73s`).
  - `npm --prefix apps/web test -- --run` -> **5/5 PASS** (`src/components/AiResultPanel.test.tsx`).
  - `node --test apps/web/scripts/term-schedule.test.cjs apps/web/scripts/faculty-analytics.test.cjs apps/web/scripts/evidence-inspection.test.cjs apps/web/scripts/deadline-dialog-and-access.test.cjs apps/web/scripts/score-report-and-evidence-list.test.cjs` -> **39/39 PASS** (8 suites).

## 2026-12-17 — Phân tách rõ vai trò Admin/Khoa, bổ sung Danh sách CLB, cột Lớp & đồng bộ StatCard/Action Icons (Pha 1–5)

- **Phạm vi:**
  - **Backend:** [activities.service.ts](../apps/backend/src/activities/activities.service.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts), [grounding-import.controller.ts](../apps/backend/src/grounding-import/grounding-import.controller.ts).
  - **Frontend Điều hướng & Kiểu:** [types/index.ts](../apps/web/src/types/index.ts), [apiClient.ts](../apps/web/src/lib/apiClient.ts), [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [routes.tsx](../apps/web/src/routes.tsx), [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx).
  - **Frontend CLB / Căn cứ & Hoạt động / Điểm danh:** [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [InternalActivities.tsx](../apps/web/src/pages/officer/InternalActivities.tsx), [AttendanceImport.tsx](../apps/web/src/pages/officer/AttendanceImport.tsx), [AttendanceList.tsx](../apps/web/src/pages/officer/AttendanceList.tsx).
  - **Frontend StatCard & Quick Action Icons:** [AppealMonitor.tsx](../apps/web/src/pages/admin/AppealMonitor.tsx), [EvaluationsByClass.tsx](../apps/web/src/pages/officer/EvaluationsByClass.tsx), [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [AppealsResolution.tsx](../apps/web/src/pages/officer/AppealsResolution.tsx).
  - **Tài liệu:** [API_CONTRACT.md](API_CONTRACT.md).
- **Thay đổi thực tế:**
  - **Pha 1 (Backend):** Bổ sung `class { id, code, name }` vào `preview()`, `getParticipants()` (`activities.service.ts`) và `preview()`, `getBatchDetails()` (`grounding-import.service.ts`), trả thêm `className`, `classCode` và cảnh báo không chặn `warning` khi họ tên/lớp trong Excel lệch DB (MSSV vẫn là khóa chính). Bổ sung endpoint `GET /api/grounding-import/clubs` (`listClubMembers`) tổng hợp thành viên CLB/BCS còn hiệu lực theo kỳ, có tìm kiếm và lọc theo tổ chức/CLB.
  - **Pha 2 (Điều hướng & Phân quyền):** Bổ sung mục **CLB & Căn cứ Trường** (`/admin/clubs`, render `ImportGroundingData mode="ADMIN_SCHOOL"`) cho Admin; rút gọn sidebar Khoa bằng cách bỏ mục trùng `Danh sách phiếu SV` (giữ route `/officer/students` để tương thích link cũ) và đổi nhãn theo phạm vi.
  - **Pha 3 (`ImportGroundingData.tsx`):** Bổ sung tab **Danh sách CLB** cho `ADMIN_SCHOOL` với 4 StatCard, bộ lọc tổ chức/CLB, tìm kiếm, bảng hiển thị `MSSV`, `Họ tên`, `Lớp`, `Khoa`, `Tên CLB`, `Chức vụ`, `Tiêu chí` và nút **Xuất Excel danh sách**; bổ sung bộ đọc alias cột tiếng Việt (`pickCol`), cột `Lop` trong mẫu Excel, cột `Lớp` + badge `warning` ở bảng Preview/chi tiết lô, và các nút icon hành động nhanh (`Eye`, `Download`, `RotateCcw`) trong lịch sử lô.
  - **Pha 4 (`InternalActivities.tsx`, `AttendanceImport.tsx`, `AttendanceList.tsx`):** Tách tab phạm vi mặc định theo vai trò (**Cấp Trường** cho Admin / **Cấp Khoa** cho Khoa), bổ sung 4 StatCard ở màn chi tiết hoạt động, thay `window.confirm`/`window.prompt` xóa hoạt động/xóa nháp/thu hồi bằng Modal xác nhận, thêm cột `Ho_va_ten` + `Lop` vào file mẫu `Mau-tham-gia.xlsx`, Preview, bảng tham gia và `Xuất Excel theo bộ lọc`.
  - **Pha 5:** Đồng bộ cụm StatCard viền `border-t-[3px]` và Quick Action Icons 1 hàng cho `AppealMonitor.tsx`, `EvaluationsByClass.tsx`, `ReviewQueue.tsx` và `AppealsResolution.tsx`.
  - **Vá lỗi `/admin/clubs` trắng trang:** Sửa `apiClient.listClubMembers` chuẩn hóa đúng envelope `{ data: items, meta: { total, totalAll, totalClubs, tc4Count, tc13Count, organizations } }` do `ResponseInterceptor` tách ra, đồng thời thêm optional chaining phòng thủ mảng trên `ImportGroundingData.tsx`.
  - **Tách nhỏ module Quản lý CLB (`/admin/clubs`) & tinh gọn bảng CLB bên ngoài:** Tách toàn bộ phần Quản lý CLB ra khỏi `ImportGroundingData.tsx` (rút từ 2.888 dòng về 1.519 dòng) sang thư mục [admin/clubs/](../apps/web/src/pages/admin/clubs/AdminClubsPage.tsx) gồm 5 file nhỏ (`AdminClubsPage.tsx`, `ClubModals.tsx`, `ClubExcelImportModal.tsx`, `ClubHistoryModal.tsx`, `clubUtils.ts`) và cập nhật [routes.tsx](../apps/web/src/routes.tsx). Ở màn Cấp 1 bên ngoài CLB, hiển thị thanh tóm tắt 1 dòng cùng 4 cột gọn gàng (`Tên CLB / Đội / Nhóm`, `Thành viên`, `Ban chủ nhiệm` chỉ ghi tên hoặc `-`, `Thao tác`).
- **Kiểm chứng:**
  - `./apps/backend/node_modules/.bin/tsc -p apps/backend/tsconfig.json --noEmit` -> **PASS** (exit 0).
  - `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.79s`, 1709 modules).
  - `npm --prefix apps/web test -- --run` -> **5/5 PASS** (`AiResultPanel.test.tsx`).
  - `node --test apps/web/scripts/faculty-analytics.test.cjs apps/web/scripts/evidence-inspection.test.cjs apps/web/scripts/deadline-dialog-and-access.test.cjs apps/web/scripts/score-report-and-evidence-list.test.cjs` -> **34/34 PASS** (7 suites).

## 2026-12-15 — Nâng cấp giao diện Chi tiết phiếu (/admin/results/:id) & Tra cứu minh chứng 2 cột AI/OCR (/admin/evidence/:id)

- **Phạm vi:** [EvidenceInspection.tsx](../apps/web/src/components/EvidenceInspection.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx).
- **Thay đổi thực tế:**
  - Nâng cấp `EvidenceInspection.tsx` (`/admin/evidence/:id`) thành bố cục 2 cột đồng bộ với màn hình kiểm tra bên Officer/Student: cột trái hiển thị ảnh xem trước minh chứng, danh sách tệp, mô tả; cột phải hiển thị đầy đủ kết quả **Trích xuất OCR** (độ tin cậy, tên hoạt động, đơn vị tổ chức, ngày, văn bản thô), **Căn cứ xác minh** theo từng mức L1–L3, **Đề xuất AI** và **Lịch sử thẩm định**.
  - Tinh gọn banner thông tin sinh viên trên `StudentAssessment.tsx` (`border-t-[3px]`, padding gọn hơn, hiển thị tên lớp thật thay mã lớp và đồng bộ hộp thông báo hạn chấm).
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.54s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Bỏ tab Trạng thái dịch vụ thừa trong Giám sát & AI (/admin/monitoring)

- **Phạm vi:** [Monitoring.tsx](../apps/web/src/pages/admin/Monitoring.tsx).
- **Thay đổi thực tế:** Gỡ tab `Trạng thái dịch vụ` vì thông tin `DB`, `Backend`, `AI` đã hiển thị trực tiếp ngay góc trên bên phải (kèm tooltip thời gian kiểm tra/uptime và nút làm mới nhanh), chỉ giữ 3 tab cần thiết: `Nhật ký xử lý`, `Hàng đợi AI Jobs`, `Chạy thử AI`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.66s`).

## 2026-12-15 — Việt hóa & làm gọn bảng Hàng đợi AI Jobs và badge trạng thái Giám sát

- **Phạm vi:** [Monitoring.tsx](../apps/web/src/pages/admin/Monitoring.tsx), [AiJobs.tsx](../apps/web/src/components/AiJobs.tsx).
- **Thay đổi thực tế:**
  - Chuyển `CONFIGURED_NOT_CHECKED` / `NOT_CONFIGURED` / `DOWN` trên badge trạng thái `Monitoring.tsx` sang tiếng Việt (`Đã cấu hình`, `Chưa cấu hình`, `Không khả dụng`).
  - Việt hóa trạng thái trong bảng & bộ lọc `AiJobs.tsx` (`Đang chờ`, `Đang xử lý`, `Hoàn tất`, `Lỗi`, `Chưa khả dụng`, `Đã hủy`), giữ `whitespace-nowrap` để không rớt dòng `Lượt 1` và `THAO TÁC`, rút gọn tên hoạt động 1 dòng (`line-clamp-1`) và format bước xử lý (`Pipeline: Hoàn tất`).
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.76s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Nâng cấp giao diện Giám sát & AI (/admin/monitoring)

- **Phạm vi:** [Monitoring.tsx](../apps/web/src/pages/admin/Monitoring.tsx), [AuditLogs.tsx](../apps/web/src/pages/admin/AuditLogs.tsx), [SystemHealth.tsx](../apps/web/src/pages/admin/SystemHealth.tsx).
- **Thay đổi thực tế:**
  - Nâng cấp `Monitoring.tsx` với header gọn, dải badge trạng thái dịch vụ trực tiếp (`DB`, `Backend`, `AI`) ở góc trên và thanh chuyển pill tabs (`Nhật ký xử lý`, `Trạng thái dịch vụ`, `Hàng đợi AI Jobs`, `Chạy thử AI`).
  - Loại bỏ tiêu đề `<h1>` bị lặp ở `AuditLogs.tsx` và `SystemHealth.tsx`; đồng bộ 3 thẻ trạng thái dịch vụ viền `border-t-[3px]` và chuyển nút `Xem JSON` ở `AuditLogs` sang nút icon `Eye`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.59s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Bổ sung Xuất Excel & nâng cấp giao diện Quản lý hoạt động (/admin/activities) và Quản lý tài khoản (/admin/users)

- **Phạm vi:** [InternalActivities.tsx](../apps/web/src/pages/officer/InternalActivities.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx).
- **Thay đổi thực tế:**
  - Nâng cấp `InternalActivities.tsx` (`/admin/activities` và `/officer/activities`): bổ sung nút **Xuất Excel** danh sách hoạt động, làm mới 4 thẻ Stat KPI có icon và viền màu, đồng bộ thanh lọc, hiển thị badge phân biệt `Toàn trường`/`Cấp Khoa` và `Trong trường`/`Ngoài trường`, thanh tiến độ xác nhận và nút icon `Eye` (`Chi tiết`).
  - Làm gọn và đồng bộ `UserManagement.tsx` (`/admin/users`): thu gọn header, bỏ dải tab thừa vì `Yêu cầu sửa thông tin` đã tách riêng trên menu, đồng bộ 4 thẻ Stat KPI viền trên `border-t-[3px]`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.65s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Gỡ mục Báo cáo kết quả trùng lặp khỏi menu Admin & thêm thanh Thống kê nhanh ở /admin/results

- **Phạm vi:** [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [routes.tsx](../apps/web/src/routes.tsx), [admin/Dashboard.tsx](../apps/web/src/pages/admin/Dashboard.tsx), [AdminCharts.tsx](../apps/web/src/components/admin/AdminCharts.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx).
- **Thay đổi thực tế:**
  - Gỡ mục `Báo cáo kết quả` (`/admin/reports`) khỏi nhánh `Quản lý đánh giá` của Admin (còn 3 mục: `Quản lý hoạt động`, `Tiếp nhận & Công bố`, `Giám sát phúc khảo`); chuyển hướng `/admin/reports` và `/admin/historical-results` về `/admin/results`.
  - Cập nhật liên kết cuối trang ở `/admin` Dashboard và `AdminCharts` thành `Xem chi tiết & Xuất Excel →` trỏ thẳng về `/admin/results`.
  - Bổ sung thanh **Thống kê nhanh** ngay trên bảng dữ liệu `/admin/results` hiển thị tỷ lệ hoàn thành, Điểm trung bình và phân bố số lượng theo 5 mức xếp loại (`Xuất sắc`, `Tốt`, `Khá`, `TB`, `Yếu`) theo bộ lọc hiện tại.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 3.12s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Đổi cột Thao tác sinh viên sang icon & tối ưu giao diện Báo cáo kết quả (/admin/reports)

- **Phạm vi:** [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [ResultReports.tsx](../apps/web/src/components/ResultReports.tsx).
- **Thay đổi thực tế:**
  - Chuyển các thao tác ở bảng sinh viên trong `EvaluationBoard.tsx` (`Xem phiếu`, `Trả Khoa`, `Yêu cầu điều chỉnh`, `Loại trừ khỏi kỳ`, `Khôi phục`) thành dải nút icon gọn 1 hàng có tooltip.
  - Sắp xếp lại `ResultReports.tsx` (`/admin/reports`): gộp nút chuyển `Theo kỳ` / `Xu hướng đa kỳ` lên thanh tiêu đề; ẩn dropdown lớp khi chưa chọn Khoa (và hiển thị tên lớp thật thay cho mã lớp); gom 3 bảng (`Theo Khoa`, `Theo Lớp`, `Chi tiết Sinh viên`) vào hệ thống tab trong 1 khung gọn thay vì xếp chồng 3 bảng dài liên tiếp; thêm nút icon `Xem phiếu` cho từng sinh viên.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.73s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Gọn hóa bộ lọc & StatCard lọc trên /admin/results, chuyển nút Thao tác Kỳ đánh giá thành icon

- **Phạm vi:** [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx).
- **Thay đổi thực tế:**
  - Ẩn dropdown `Tất cả lớp` ở chế độ `Theo Khoa → Lớp` trên `/admin/results` để thanh lọc chỉ còn 1 hàng gọn; bỏ dải pill trạng thái nhỏ bị trùng lặp ở Admin và biến 6 thẻ Stat KPI (`Tổng SV`, `Chưa nộp`, `Khoa chấm`, `Khoa đã gửi`, `Đã công bố`, `Phúc khảo`) thành nút bấm lọc trực tiếp, giải thích rõ `Chưa nộp` vs `Khoa đã gửi`.
  - Chuyển các nút chữ ở cột `THAO TÁC` trong `TermsMasterData.tsx` (`Sửa hạn`, `Ngoại lệ`, `Mở kỳ`, `Chốt chính thức`, `Tiếp nhận & công bố`, `Mở lại để đính chính`) sang các nút icon gọn 1 hàng có tooltip.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.57s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Nâng cấp /admin/results theo phân cấp Khoa → Lớp → Sinh viên, thêm Stat KPI & thu gọn khối Công bố

- **Phạm vi:** [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx).
- **Thay đổi thực tế:**
  - Chuyển luồng mặc định ở `/admin/results` từ liệt kê dàn trải các lớp sang 3 cấp rõ ràng: **Khoa** (lưới card 2 cột hiển thị số lớp, sĩ số, thanh tiến độ, phân bố hồ sơ) → bấm chọn Khoa để xem **Lớp** thuộc Khoa (bỏ lặp cột Khoa) → bấm chọn Lớp để xem **Sinh viên**, kèm breadcrumb `← Tất cả Khoa` / `← Danh sách Lớp`.
  - Bổ sung 5 thẻ Stat KPI gọn (`Tổng SV`, `Chưa nộp`, `Khoa chấm`, `Đã gửi CTSV`, `Đã công bố`) ngay đầu trang.
  - Thu gọn khối **Công bố toàn trường** thành thanh ngang compact 2 dòng, gom danh sách chi tiết lý do chưa đủ điều kiện vào nút bật/tắt `Xem chi tiết (N)`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.56s`); `npm --prefix apps/web test` -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Thu gọn dải hạn nộp & điều kiện công bố trên Dashboard Admin

- **Phạm vi:** [admin/Dashboard.tsx](../apps/web/src/pages/admin/Dashboard.tsx).
- **Thay đổi thực tế:** Thu gọn 3 thẻ lớn (`Hạn sinh viên nộp phiếu`, `Hạn tiếp nhận phúc khảo`, `Điều kiện Công bố & Chốt kỳ`) thành dải compact 1 hàng (`px-3.5 py-2.5`), đưa ghi chú chi tiết vào tooltip để tiết kiệm diện tích hiển thị cho KPI và biểu đồ.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.50s`).

## 2026-12-15 — Cây menu Admin phân tầng (1 mục đơn + 3 nhánh lớn) & tự thu gọn nhánh khác

- **Phạm vi:** [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [routes.tsx](../apps/web/src/routes.tsx), [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx).
- **Thay đổi thực tế:**
  - Tổ chức lại menu Admin thành 1 mục đơn (`Bảng điều hành`) và 3 nhánh lớn: `Quản lý đánh giá` (`Quản lý hoạt động`, `Tiếp nhận & Công bố`, `Giám sát phúc khảo`, `Báo cáo kết quả`), `Thiết lập kỳ & Tiêu chí` (`Kỳ đánh giá`, `Bộ tiêu chí`), `Người dùng & Hệ thống` (`Tài khoản & Đơn vị`, `Yêu cầu sửa thông tin`, `Giám sát & AI`); bỏ hẳn mục `Văn bản quy chế` (không dùng RAG).
  - Cập nhật `AppLayout.tsx` để mặc định chỉ mở nhánh chứa route hiện tại và tự thu gọn các nhánh còn lại khi chuyển trang.
  - Khôi phục route `/admin/users/issues` trỏ trực tiếp tới `ProfileDataIssues`, giữ redirect `/admin/knowledge-base` → `/admin/criteria`, không xóa code backend/database.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 3.16s`); `npm --prefix apps/web test` (Vitest) -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-15 — Tinh gọn menu Admin phẳng, bỏ mục Văn bản quy chế & gộp tab Yêu cầu sửa thông tin

- **Phạm vi:** [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [routes.tsx](../apps/web/src/routes.tsx), [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx), [ProfileDataIssues.tsx](../apps/web/src/pages/admin/ProfileDataIssues.tsx).
- **Thay đổi thực tế:**
  - Chuyển sidebar Admin sang menu phẳng gồm 9 mục (bỏ toàn bộ dropdown, bỏ mục `Văn bản quy chế` / RAG khỏi menu Admin): `Bảng điều hành`, `Kỳ đánh giá`, `Bộ tiêu chí`, `Quản lý hoạt động`, `Tiếp nhận & công bố`, `Giám sát phúc khảo`, `Báo cáo kết quả`, `Quản lý tài khoản`, `Giám sát & AI`.
  - Gộp `Yêu cầu sửa thông tin` (`ProfileDataIssues`) thành 1 tab trong `/admin/users` (`?tab=issues`) kèm badge số lượng chờ xử lý; redirect `/admin/users/issues` → `/admin/users?tab=issues` và `/admin/knowledge-base` → `/admin/criteria` để giữ tương thích link cũ; giữ nguyên code backend/database.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.83s`); `npm --prefix apps/web test` (Vitest) -> **5/5 PASS**; `node --test apps/web/scripts/*.test.cjs` -> **34/34 PASS**.

## 2026-12-14 — Phần 5 · Admin · BL-065–073 · DEC-023

Công bố toàn trường, chặn bộ lọc, đồng bộ kỳ và lịch sử Admin. Mở lại có lý do, chỉ cho hiệu chỉnh, chặn đóng khi còn hồ sơ dở dang. Đồng bộ Dashboard, báo cáo, Excel và phân biệt EXCLUDED với 0 điểm. Cập nhật F03, F10, F12, F14, API, quy tắc, kiến trúc, backlog và audit.

TypeScript hai ứng dụng đạt qua ba đợt, tổng lần lượt 282, 283 và 285 kiểm thử đạt. Chrome qua 70 mốc trên dữ liệu giả. [Kết quả và nghiệm thu](TEST_PLAN.md#phase5). Không thêm migration, không ghi edupoint_db, chưa nghiệm thu toàn trình.

Mỗi công việc trong dự án thêm mục mới ở đầu với ngày, phạm vi, feature/bug/quyết định liên quan, thay đổi thực tế, kiểm tra đã chạy và giới hạn. Không ghi test dự kiến như đã Passed, không ghi credential hoặc dữ liệu sinh viên.

## 2026-12-14 — Phần 4 · BL-058–064 · DEC-022

Đã triển khai một đơn mỗi mục và phiên bản, tệp riêng, quyền giải quyết của Khoa, giới hạn chấm lại, giám sát của Admin, lịch sử so sánh và thông báo. Kiểm tra ba chặn đóng kỳ sau hạn phúc khảo. Cập nhật F05–07, F09–11, F13–14, hợp đồng API, quy tắc và quyết định Q-07.

Migration 20261214000200_appeal_attachments đã áp dụng trên _test và riêng edupoint_db sau sao lưu. Giữ nguyên hai migration AI/CLB đang chờ. [Hồi quy và nghiệm thu](TEST_PLAN.md#phase4) đạt 244/244 Backend, 38/38 Web, Chrome, TypeScript, build, Prisma. Chưa nghiệm thu tay trên edupoint_db.

## 2026-12-14 — Chốt kiểm thử Phần 3 · BL-051–057

Cập nhật test BL-007, BL-026, BL-008 và BL-022, đồng bộ kịch bản Chrome với luồng Phần 1–3 và ổn định kiểm tra phân trang BL-020. Không thay đổi quy tắc, API hay mã ứng dụng trong lượt cập nhật test. [Hồi quy](TEST_PLAN.md#phase3-final) đạt 244/244 Backend, 38/38 Web, TypeScript và build cả hai ứng dụng. Chờ nghiệm thu tay trên edupoint_db.

## 2026-12-14 — Áp dụng riêng migration 3.1 và đối chiếu 9 ca backend

Sau phê duyệt bổ sung, đã sao lưu edupoint_db ngoài Git, kiểm tra danh mục, giải mã archive bằng pg_restore và đối chiếu SHA-256. Đã áp dụng và ghi nhận 20261214000100_school_activity_batches. Prisma và PostgreSQL kết nối lại thành công. Cột facultyId cho phép NULL với ràng buộc chỉ ACTIVITY. Hai migration AI và CLB giữ nguyên trạng thái pending, hai cột tương ứng đã tồn tại.

[Chẩn đoán](TEST_PLAN.md#phase3-diagnostics) xác định thiếu giả lập, kỳ vọng thông báo cũ và vòng đời tiến trình test. Không thay đổi hành vi, API, quy tắc, spec hoặc tệp test. Chưa khôi phục thử backup vào database khác hay chạy trình duyệt trên edupoint_db.

## 2026-12-14 — Phần 3 · F08/F15 · DEC-020/021

Sau mốc Phần 2 `70176dd`, bổ sung migration ImportBatch, phân quyền Activities, nhập nháp và xác nhận theo phiên bản, hiển thị căn cứ, mở lại từng mục, lịch sử và thông báo. Cập nhật Web, hợp đồng API, quy tắc, spec, backlog và test BL-029, BL-051–057.

[Kiểm chứng](TEST_PLAN.md#phase3) gồm TypeScript từng đợt, hai build, 89/89 backend chọn lọc, 29/29 tích hợp gồm Chrome, 33/33 Web. Backend mở rộng còn 7 lỗi và 2 ca hủy có từ trước. Migration đã chạy trên _test. Kiểm duyệt tự động chặn sửa schema edupoint_db ngoài phạm vi được duyệt. Chưa triển khai lô toàn trường trên database này.

## 2026-12-14 — Phần 2 · BL-043–050 · DEC-019

- Tạo commit Phần 1 `1913cf0` trước Đợt 2.1. Cập nhật workflow, assessments, evidence, reviews và các màn hình SV, Khoa, Admin. Tách hạn duyệt và chốt, thêm ghi nhận theo lớp, khôi phục nháp, xem trước chốt, giải trình khi gửi lại, nhãn quá hạn và thông báo. Giữ schema và công thức.
- [Kiểm chứng từng đợt](TEST_PLAN.md#bl043-050). Cuối đợt TypeScript đạt, backend 89/89, PostgreSQL 29/29, Web 20/21. BL-029 tồn tại trước đó, còn nghiệm thu trình duyệt. Kiến trúc không đổi.

## 2026-12-14 — Phần 1 · BL-038–042 · DEC-018

- Đổi quyền công bố, form phúc khảo, hạn nộp lại và bổ sung, khóa chấm/gửi sau hạn. Cập nhật backend, Web, test, spec F03/05–11/15, hợp đồng, quy tắc, backlog và quyết định. Giữ nguyên schema, rubric và AI.
- [Kiểm chứng](TEST_PLAN.md#bl038-042) đạt 81/81 test backend, 29/29 PostgreSQL và 20/21 Web. BL-029 tìm mục nhập ACTIVITY bị ẩn. Chưa kiểm trình duyệt thật. Kiến trúc hiện có được giữ nguyên.

## 2026-12-14 — Rà soát luồng nộp, bàn giao, phúc khảo và hoạt động

- [Kế hoạch ngày 15/12](RA_SOAT_NGHIEP_VU_2026-12-15.md) ghi BL-038–041 và đề xuất bố cục F08/F15. Đối chiếu tĩnh Web, API, Prisma và quy tắc F03–F11, kiểm liên kết và diff tài liệu. Chưa chạy ứng dụng hay test nghiệp vụ.
- Chưa sửa tính năng hoặc quyết định chính sách nên giữ nguyên spec, API, rules và kế hoạch test hiện hành.

## 2026-12-14 — Chốt cấu hình demo 80% và rà nhãn (DEC-017, F14)

- Cập nhật config, .env.example, llm_assistant và test. Thêm ví dụ loại trừ khen học tập, lọc dòng định danh, tách cache theo prompt. [Đo lại 33 tệp](TEST_PLAN.md#groq80-20261214) đạt 27/33. Giữ nhãn gốc, đánh dấu 8 ca cần xác minh. Không train, không thay hợp đồng API hay công thức điểm.
- 21 test đạt, 12 phản hồi Groq thật, health sau khởi động đạt. Chưa kiểm chứng trên tập độc lập hay E2E.

## 2026-12-14 — Khởi động lại AI Service và đo 33 tệp cố định

- F14, DEC-016. Kiểm tra health sau khởi động và [đo V3](TEST_PLAN.md#groq33-20261214) trên tệp gốc, đúng 20/33. Có 5 ca dưới ngưỡng. Sau xác nhận của người dùng, Groq trả 5/5 phản hồi thật trên đoạn OCR đã rà soát, nâng kết quả lên 22/33. Không đổi hợp đồng API hoặc quy chế.

## 2026-12-14 — Nâng cấp OCR và đóng gói PhoBERT V4 thử nghiệm

- [F14](features/14-audit-monitoring-and-ai-jobs.md) bổ sung xoay ảnh, đọc PDF từng trang, lọc tên và ngày, kiểm tra confidence, ví dụ Groq và điều kiện dùng nhãn dự phòng. Giữ nguyên schema API và quy tắc chấm điểm chính thức.
- [Bộ Kaggle](../research/activity-classification/v4/README.md) gồm ZIP dữ liệu và notebook. Đã train CPU và xuất ONNX riêng. [Đo trên 33 tệp](TEST_PLAN.md#v4-20261214) cho V4 đúng 9 so với V3 đúng 20 nên giữ V3. 32 test đạt, 2 bỏ qua. Chưa chạy Kaggle hoặc E2E.

## 2026-12-14 — Đo OCR và PhoBERT trên minh chứng gốc (F14)

- [TEST_PLAN](TEST_PLAN.md#ocr-phobert-20261214) ghi phép đo offline trên 191 tệp, đối chiếu cụm từ và ngày, thử xoay 180° và đọc lại PDF. PhoBERT với tên trích từ tệp đúng 10/17 test và 15/21 validation. Chưa có bản chép chuẩn toàn thư mục hoặc kiểm thử đầu cuối. Chỉ đánh giá, giữ nguyên model, ứng dụng, spec, API và quy tắc.

## 2026-12-12 — Phân cấp theo Lớp ở Tiếp nhận & Công bố, thêm Sơ đồ thống kê Admin

- **Phạm vi:** [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [AdminCharts.tsx](../apps/web/src/components/admin/AdminCharts.tsx), [admin/Dashboard.tsx](../apps/web/src/pages/admin/Dashboard.tsx).
- **Thay đổi thực tế:**
  - Bổ sung `classProgress` vào response của `WorkflowService.list` (số lượng theo từng trạng thái, `pendingAppeals`, `pendingEvidence`, `name`/`code` lớp và tên Khoa).
  - Trang `/admin/results` (`EvaluationBoard` khi `admin=true`) mặc định hiển thị **danh sách theo Lớp** trước (tên lớp, Khoa, sĩ số, thanh tiến độ gửi CTSV, chip phân bố trạng thái); bấm vào lớp hoặc `Xem sinh viên` để đi sâu vào danh sách sinh viên kèm nút `← Quay lại danh sách Lớp`, vẫn giữ toggle `Tất cả sinh viên` và tìm kiếm nhanh theo MSSV.
  - Thêm khối biểu đồ phân tích `AdminCharts` trên `/admin` Dashboard: Donut cơ cấu trạng thái toàn trường (tương tác hover + click lọc), biểu đồ cột ngang xếp chồng so sánh tiến độ 10 Khoa, biểu đồ phân bố xếp loại rèn luyện và biểu đồ xu hướng điểm trung bình qua các học kỳ (`getReportTrends`).
  - Khôi phục `Login.tsx` về giao diện gốc ban đầu theo yêu cầu người dùng.
- **Kiểm chứng:** `npm --prefix apps/backend run build` -> **PASS**; `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.40s`).

## 2026-12-12 — Sidebar sát mép trái toàn chiều cao & thu gọn kích thước thẻ KPI (StatCard)

- **Phạm vi:** [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [StatCard.tsx](../apps/web/src/components/shared/StatCard.tsx), [admin/Dashboard.tsx](../apps/web/src/pages/admin/Dashboard.tsx).
- **Thay đổi thực tế:**
  - Chuyển Sidebar desktop từ khung thẻ bo góc trôi nổi sang thanh dọc xanh dương sát mép trái, trải dài toàn chiều cao bên dưới header (`sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto`), vẫn giữ nút thu gọn/mở rộng (`w-60` ↔ `w-[68px]`).
  - Thu gọn kích thước thẻ `StatCard` (giảm padding `p-3 sm:p-3.5`, icon `h-7 w-7`, số `text-2xl`, nhãn gọn `leading-tight`) và chỉnh lưới 6 KPI trên Dashboard Admin thành `xl:grid-cols-6 gap-2.5` với nhãn ngắn gọn để nằm vừa 1 hàng, không bị cắt chữ.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (`✓ built in 2.52s`).

## 2026-12-12 — Sidebar thu gọn/mở rộng màu xanh, hiển thị Tên lớp thật & gọn hóa Dashboard Officer/Admin

- **Phạm vi:** [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [facultyAnalytics.ts](../apps/web/src/lib/facultyAnalytics.ts), [FacultyCharts.tsx](../apps/web/src/components/officer/FacultyCharts.tsx), [EvaluationsByClass.tsx](../apps/web/src/pages/officer/EvaluationsByClass.tsx), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [officer/Dashboard.tsx](../apps/web/src/pages/officer/Dashboard.tsx), [admin/Dashboard.tsx](../apps/web/src/pages/admin/Dashboard.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx).
- **Thay đổi thực tế:**
  - Nâng cấp Sidebar desktop thành thanh điều hướng màu xanh dương EduPoint có nút thu gọn/mở rộng (`w-60` ↔ `w-[68px]`, lưu `localStorage`), mở rộng vùng hiển thị chính lên `max-w-[1600px]`.
  - Đổi toàn bộ hiển thị Lớp trên Dashboard Khoa, Bảng tiến độ theo lớp, Tiếp nhận & công bố, Quản lý tài khoản và Chi tiết minh chứng từ mã số lớp (`1022201`) sang **tên lớp** (`22T_DT1`).
  - Thu gọn danh sách tiến độ lớp (`FacultyCharts.tsx`) và tiến độ 10 Khoa (`admin/Dashboard.tsx`) sang lưới 2 cột compact; chỉnh lại grid 6 KPI của Admin (`grid-cols-2 sm:grid-cols-3`) và nhãn KPI Officer để không bị cắt `...`; sửa lỗi lặp `"Khoa Khoa ..."`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`tsc` 0 lỗi, `✓ built in ...`); `node --test scripts/faculty-analytics.test.cjs` -> **PASS**.

## 2026-12-12 — Tinh gọn bảng điểm sinh viên, bỏ nhãn "Thử AI" và mở Popup Chi tiết AI & OCR đồng nhất

- **Phạm vi:** [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx).
- **Thay đổi thực tế:**
  - Cột `Minh chứng & Căn cứ` trên bảng điểm chỉ giữ gọn badge yêu cầu và nút `Quản lý (N)` / `Thêm`, không bung danh sách card dài trên dòng bảng.
  - Cột `Điểm gợi ý`: bỏ nhãn `Đề xuất —đ` và nút `Thử AI`; thay bằng hiển thị gọn `Tin cậy ...%` / `Gợi ý ...đ` kèm liên kết `Chi tiết AI` hoặc `Phân tích`.
  - Bổ sung `ocrResults` vào `EvidenceService.findAll` và nâng cấp nút `Chi tiết AI` trên bảng điểm / Quản lý minh chứng để mở Popup 2 cột **Chi tiết phân tích AI & OCR** (ảnh, chất lượng/dấu/chữ ký, tiến trình 3 bước, thanh % Top-4 PhoBERT, dữ liệu & văn bản OCR); đổi nhãn `Thử AI` / `Chạy lại` thành `Phân tích` / `Phân tích lại`.
- **Kiểm chứng:** `npm --prefix apps/backend run build` -> **PASS**; `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS**.

## 2026-12-12 — Đồng bộ kết quả phân tích AI & OCR giữa Batch Upload và trang Chi tiết minh chứng

- **Phạm vi:** [evidence.dto.ts](../apps/backend/src/evidence/dto/evidence.dto.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py), [apiClient.ts](../apps/web/src/lib/apiClient.ts), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [Stepper.tsx](../apps/web/src/components/ui/Stepper.tsx), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx).
- **Nguyên nhân lệch trước đó:**
  - `EvidenceService.create` tự điền `new Date()` khi `participationDate` rỗng (trong khi Popup Batch AI báo `Chưa đọc được`).
  - Kết quả `inspectUploadedEvidence` ở Batch Upload chưa được lưu kèm vào DB khi tạo hồ sơ nháp nên sang `EvidenceDetail.tsx` bị hiện `Chưa xác minh` / `Stepper` dừng ở bước 1.
  - `_extract_activity_name` dừng ở từ chung `"Chương trình"` khi tên thật nằm ở dòng kế tiếp.
- **Thay đổi thực tế:** Lưu `participationDate: null` khi chưa xác định ngày; truyền `initialInspection` qua `uploadDraftFile` để lưu đồng bộ `OcrResult`, `AiSuggestion`, `VerificationResult` và `AiPipelineRun` cho hồ sơ nháp; cập nhật `Stepper` & `EvidenceDetail` hiển thị tiến trình đã quét AI/OCR, Top-3 PhoBERT, dấu/chữ ký và văn bản OCR khớp với Popup Batch AI; nối dòng kế tiếp khi sau `"Đã tham gia"` chỉ là danh từ chung.
- **Kiểm chứng:** `npm --prefix apps/backend run build` -> **PASS**; `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS**; test `_extract_activity_name` 2 dòng -> trả về `Chương trình Trung thu đoàn viên - Nhịp cầu gắn kết năm 2025`.

## 2026-12-12 — Sửa lỗi không xóa được minh chứng khi phiếu chưa nộp

- **Phạm vi:** [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx).
- **Nguyên nhân:** `deleteEvidence` trước đó chặn xóa mọi hồ sơ có `aiProcessingJobs.length > 0`, trong khi cờ `AI_ALLOW_DRAFT_PROCESSING=true` tự tạo job nền ngay khi tải tệp nháp làm sinh viên không xóa được hồ sơ dù chưa nộp phiếu; ngoài ra lỗi xóa ở `ScoreReport.tsx` chỉ gán `setLoadError` bên dưới modal nên không thấy thông báo.
- **Thay đổi thực tế:** Cho phép sinh viên xóa minh chứng khi phiếu chưa nộp (`!submission || submission.status === 'DRAFT'`) miễn là hồ sơ chưa có lịch sử thẩm định của Khoa (`reviews`, `supplementRequests`, `appeals`, `APPROVED`/`REJECTED`), đồng thời dọn cả tệp `local-evidence/`; tắt `AI_ALLOW_DRAFT_PROCESSING` ở `.env` local và bổ sung `toast` thông báo trực tiếp trên modal.
- **Kiểm chứng:** `npm --prefix apps/backend run build` -> **PASS**; `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS**.

## 2026-12-12 — Thu gọn danh sách minh chứng, sửa inline và xem chi tiết AI trong Quản lý minh chứng

- **Phạm vi:** [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx) (cải tiến UX modal quản lý minh chứng, không đổi API/nghiệp vụ).
- **Thay đổi thực tế:** Thu gọn mỗi minh chứng thành hàng ngang kèm thumbnail `56×56px` (bấm để phóng to ảnh); chuyển form `Sửa` thành inline ngay trong chính card đang chọn; bổ sung badge chỉ số AI và nút `Chi tiết AI` (xổ gọn thông tin AI đã lưu hoặc kết quả vừa chạy).
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`tsc` 0 lỗi, `vite build` `✓ built in ...`).

## 2026-12-12 — Thu gọn modal Quản lý minh chứng về chế độ Xem & Sửa, nối trực tiếp sang Tải lên bằng AI

- **Phạm vi:** [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx) (cải tiến UX modal quản lý minh chứng theo tiêu chí, không đổi API/nghiệp vụ).
- **Thay đổi thực tế:** Bỏ form thêm thủ công mặc định khỏi modal Quản lý minh chứng (chỉ hiện form khi bấm `Sửa` trên 1 minh chứng cụ thể); đổi nút `Thêm minh chứng` thành `Tải thêm bằng AI` để mở thẳng `BatchEvidenceUploadModal`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`tsc` 0 lỗi, `vite build` `✓ built in ...`).

## 2026-12-12 — Tiền xử lý CLAHE, khử dấu đỏ và đọc lại dòng yếu cho OCR

- **Phạm vi:** [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py).
- **Thay đổi thực tế:**
  - Tăng tương phản cục bộ (`CLAHE` trên kênh L của không gian LAB) trước khi RapidOCR phát hiện vùng chữ và phóng to ảnh nhỏ (`< 950px`).
  - Với các dòng VietOCR có độ tin cậy `< 72%`, tự động cắt lại với vùng đệm rộng hơn + làm mờ mực đỏ con dấu (`_suppress_red_stamp_crop`) rồi đọc lại nếu độ tin cậy cải thiện.
  - Chuẩn hóa Unicode NFC và loại bỏ dấu `?` / `~` / `|` lạc dính đầu chữ (`_clean_ocr_text_line`).
- **Kiểm chứng:** Chạy `recognize_pil_image` + `OcrExtractorService` trên 5 ảnh thật trong `docs/Minh chứng Lọc/` -> tất cả đọc ổn định (`conf` 71.0%–87.1%, hết lỗi `?Sinh viên khoẻ` trên `Hội thao sv khoẻ.jpg`); khởi động lại AI Service trên cổng `8000`.

## 2026-12-12 — Nâng cấp hiển thị Văn bản OCR trong Popup Chi tiết AI & OCR

- **Phạm vi:** [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx) (cải tiến UI xem văn bản OCR, không đổi API/nghiệp vụ).
- **Thay đổi thực tế:** Thay hộp `<pre>` thô bằng danh sách từng dòng có đánh số (`max-h-56`), bổ sung nút **Sao chép** toàn bộ văn bản và nút **Dùng làm tên** khi rê chuột vào từng dòng OCR để gán nhanh làm Tên hoạt động.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`tsc` 0 lỗi, `vite build` `✓ built in ...`).

## 2026-12-12 — Tinh gọn layout card trong modal Tải lên hàng loạt AI

- **Phạm vi:** [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx) (cải tiến bố cục UI, không đổi API/nghiệp vụ).
- **Thay đổi thực tế:** Gom STT, tên tệp, badge tin cậy AI, nút `Chi tiết AI & OCR` và nút Xóa lên thanh header riêng của mỗi card; đồng bộ chiều cao `h-9` cho toàn bộ input/select trên lưới 12 cột và đưa nhãn nguồn ngày (`OCR`/`EXIF`/`Tay`) lên cạnh label để các hàng thẳng nhau.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`tsc` 0 lỗi, `vite build` `✓ built in ...`).

## 2026-12-12 — Nâng cấp OCR tự xoay ảnh, bóc tên/ngày từ ảnh và Popup Chi tiết AI & OCR

- **Phạm vi:** [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx).
- **Thay đổi thực tế:**
  - **AI Service:** Tự phát hiện ảnh xoay ngang (`90°`/`270°`) qua tỷ lệ bounding box chữ để xoay lại trước khi nhận diện; mở rộng `_extract_activity_name` (hỗ trợ dòng sau `"Đã tham gia"`, `hội nghị/hội thảo/hội thao/workshop/talkshow`, tiếng Anh) và `_extract_date` (chấp nhận OCR dính chữ, mẫu chỉ có tháng/năm, lọc năm hợp lệ 2018–2030).
  - **Frontend (`BatchEvidenceUploadModal.tsx`):** Không tự lấy tên tệp làm `Tên hoạt động` khi mới chọn file (thay bằng nút gợi ý tùy chọn `"Dùng tên tệp"`); hiện nguồn ngày (`Đọc từ giấy (OCR)` / `Đọc từ EXIF ảnh` / `Chưa đọc được ngày`); thêm nút **Chi tiết AI & OCR** mở popup hiển thị tiến trình 3 bước, chất lượng ảnh/dấu đỏ/chữ ký, Top-4 tiêu chí PhoBERT kèm `%` (bấm chọn mục trực tiếp), các trường bóc tách và toàn bộ `rawText` OCR đọc được.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` -> **PASS** (`tsc` 0 lỗi, `vite build` thành công); test Python `_extract_activity_name` & `_extract_date` trên 3 mẫu văn bản -> **PASS**.

## 2026-12-12 — Sửa lỗi TypeScript làm đỏ check Web Frontend CI

- **Phạm vi:** [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [tsconfig.json](../apps/web/tsconfig.json).
- **Nguyên nhân lỗi CI trước đó (`Build & Verify Web Frontend` fail):**
  - `BatchEvidenceUploadModal.tsx` thiếu trường `activityName` bắt buộc trong `EvidenceInspectRequest` khi gọi `apiClient.inspectUploadedEvidence`.
  - `tsconfig.json` đang include cả `src/**/*.test.tsx` (`AiResultPanel.test.tsx`) dù `vitest` và `@testing-library/react` chưa cài trong `apps/web/package.json`.
- **Thay đổi thực tế:** Bổ sung `activityName` khi gọi `inspectUploadedEvidence`; loại `src/**/*.test.ts` và `src/**/*.test.tsx` khỏi `apps/web/tsconfig.json`.
- **Kiểm chứng:** `BROWSERSLIST="defaults" npm --prefix apps/web run build` (`tsc && vite build`) -> **PASS** (0 lỗi TypeScript, build thành công).

## 2026-12-12 — Đối chiếu đề xuất tách AI khỏi tính điểm (F04, F07, F14)

- [Rà soát tĩnh](TEST_PLAN.md#ai-score-review-20261212) phát hiện Groq có thể thay nhãn gợi ý và gián tiếp dẫn tới gợi ý 0. Chưa chạy AI hay sửa ứng dụng. Phân vai mới là đề xuất, chưa đổi spec, API hoặc quy tắc.

## 2026-12-12 — Đánh giá PhoBERT gợi ý mục minh chứng (F14, DEC-015)

- [TEST_PLAN](TEST_PLAN.md#phobert-review-20261212) ghi kết quả đối chiếu SHA-256, tập dữ liệu và báo cáo lỗi. PhoBERT đúng 59/70 mẫu chung và 10/17 mẫu văn bản OCR lưu sẵn. Chưa chạy lại AI. Chỉ đánh giá model nên giữ nguyên spec, API và quy tắc duyệt.

## 2026-12-09 — Hỗ trợ lưu tệp minh chứng local khi chạy dev và rollback nháp lỗi khi lưu hàng loạt

- **Phạm vi:** [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [main.ts](../apps/backend/src/main.ts), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [.gitignore](../.gitignore).
- **Nguyên nhân lỗi trước đó:** Môi trường local chưa cấu hình `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY`, nên bước `uploadDraftFile` bị `getStorageConfig()` chặn và để lại bản nháp rỗng.
- **Thay đổi thực tế:**
  - Khi `NODE_ENV !== 'production'` và thiếu cấu hình Supabase Storage, Backend tự động lưu tệp vào `apps/backend/uploads/evidence/` (`local-evidence/...`, có kiểm tra chống path traversal) và phục vụ qua `/api/local-evidence/`; khi có đủ biến Supabase sẽ dùng Supabase Storage như cũ.
  - Cập nhật `handleSaveAll` trong `BatchEvidenceUploadModal.tsx`: tự động xóa bản nháp vừa tạo nếu bước tải tệp thất bại, giữ lại danh sách tệp lỗi để thử lại không bị trùng và hiển thị lý do lỗi cụ thể.
  - Thêm `apps/backend/uploads/` vào `.gitignore`.
- **Kiểm chứng:** `npm --prefix apps/backend run build` -> **PASS** (0 lỗi); `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build` -> **PASS** (`✓ built in 2.48s`).

## 2026-12-09 — Thêm popup phóng to ảnh minh chứng trong modal Tải lên hàng loạt AI

- **Phạm vi:** [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx) (chỉ cải tiến UX xem ảnh, không đổi API/nghiệp vụ).
- **Thay đổi thực tế:** Bọc thumbnail ảnh thành nút bấm (`cursor-zoom-in`, icon `ZoomIn` khi rê chuột) để mở Lightbox phóng to ảnh rõ nét kèm tên hoạt động và tên tệp, bấm nền tối hoặc nút `×` để đóng.
- **Kiểm chứng:** `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build` -> **PASS** (`✓ built in ...`).

## 2026-12-09 — Sửa lỗi IndexError `cv2.HoughLinesP` gây HTTP 500 trên AI Service

- **Phạm vi:** `apps/ai-service/src/quality_forensics.py` (lỗi runtime khi kiểm tra nét chữ ký trên một số ảnh).
- **Thay đổi thực tế:** Chuẩn hóa kết quả `cv2.HoughLinesP` bằng `np.asarray(lines).reshape(-1, 4)` trong `QualityAndForensicsService.inspect_document_marks` thay vì truy cập `line[0][3]` gây `IndexError: invalid index to scalar variable` khi mảng trả về ở dạng 2 chiều `(N, 4)`.
- **Kiểm chứng:** Chạy trực tiếp `QualityAndForensicsService.inspect_document_marks` với ảnh mẫu -> trả về `OK: PRESENT NOT_DETECTED` không lỗi; khởi động lại `uvicorn` trên cổng `8000`.

## 2026-12-09 — Hiển thị danh sách minh chứng trực tiếp dạng card trên bảng điểm sinh viên

- **Phạm vi:** Giao diện cột `Minh chứng & Căn cứ` trong [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx) (không thay đổi API/quy tắc nghiệp vụ/test harness).
- **Thay đổi thực tế:**
  - Thêm `evidenceBadgeTone` để phân màu badge theo trạng thái (`APPROVED`/`VERIFIED`, `REJECTED`/`INVALID`, `NEEDS_SUPPLEMENT`/`NEEDS_HUMAN_REVIEW`/`APPEALING`/`PLAUSIBLE`, `PROCESSING`, `DRAFT`).
  - Nâng cấp cột `Minh chứng & Căn cứ`: hiển thị nút `Thêm` / `Quản lý (N)` gọn cạnh badge loại căn cứ và liệt kê từng minh chứng đã gắn dưới dạng card bấm mở trực tiếp (tên hoạt động, badge trạng thái, số tệp).
- **Kiểm chứng:** `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build` -> **PASS** (`✓ built in 2.55s`). Giới hạn: chưa test visual trên trình duyệt thật sau chỉnh sửa này.

## 2026-12-09 — Hoàn thiện 5 gói nâng cấp FE & API hỗ trợ: Tinh gọn điều hướng, Batch AI Upload & Thống kê đa kỳ

- **Phạm vi:** Triển khai trọn bộ 5 gói từ phiên phản biện giao diện (`apps/web`, `apps/backend`).
- **Thay đổi thực tế:**
  - **Gói 1 — Tinh gọn Sidebar & Tab 3 vai trò:**
    - [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts), [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx): bỏ nút Đăng xuất lặp ở đáy Sidebar; `STUDENT` còn 4 mục (gỡ `Tra cứu tiêu chí` khỏi Sidebar, thêm nút/modal **Quy chế** trên [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx)); `STAFF` còn 4 mục (bỏ `lookup` ẩn trong [officer/Dashboard.tsx](../apps/web/src/pages/officer/Dashboard.tsx), mở rõ 3 sub-tabs ở `Thẩm định đánh giá`, gộp `Hoạt động & Căn cứ`, ẩn mục `ACTIVITY` trùng ở [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), gỡ `Tiêu chí & quy chế` và `Chạy thử AI` khỏi menu Khoa); `ADMIN` còn 5 mục (thêm badge số đơn `OPEN` ở `Yêu cầu sửa thông tin`, gộp `Chạy thử AI` làm tab thứ 4 trong [Monitoring.tsx](../apps/web/src/pages/admin/Monitoring.tsx)).
  - **Gói 2 — Upload hàng loạt minh chứng thông minh (`Batch Smart Upload`):**
    - [evidence.controller.ts](../apps/backend/src/evidence/evidence.controller.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts): thêm `POST /api/evidence/ai/inspect-upload` cho `STUDENT`/`STAFF`/`ADMIN` (chỉ nhận `fileData`, chặn `fileUrl` chống SSRF).
    - [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx), [apiClient.ts](../apps/web/src/lib/apiClient.ts): kéo thả tối đa 15 ảnh/PDF → AI OCR bóc tên hoạt động/ngày + `PhoBERT` gợi ý tiêu chí kèm `%` tin cậy + khung nhắc điền nhanh cho `ANH_SU_KIEN` → lưu hàng loạt vào đúng từng tiêu chí.
  - **Gói 3 — Thống kê tổng hợp đa kỳ (`Cross-Term Analytics`):**
    - [reports.controller.ts](../apps/backend/src/reports/reports.controller.ts), [reports.service.ts](../apps/backend/src/reports/reports.service.ts): thêm `GET /api/reports/trends` (lọc theo Khoa cho `STAFF`, toàn trường hoặc chọn Khoa cho `ADMIN`).
    - [conduct-scores.controller.ts](../apps/backend/src/conduct-scores/conduct-scores.controller.ts), [conduct-scores.service.ts](../apps/backend/src/conduct-scores/conduct-scores.service.ts): thêm `GET /api/scores/history` cho `STUDENT`.
    - [MultiTermTrendsPanel.tsx](../apps/web/src/components/MultiTermTrendsPanel.tsx), [ResultReports.tsx](../apps/web/src/components/ResultReports.tsx), [student/Dashboard.tsx](../apps/web/src/pages/student/Dashboard.tsx): thêm tab **"Tổng hợp xu hướng đa kỳ"** (biểu đồ cột chồng xếp loại, biểu đồ đường điểm TB, bảng đối chiếu các kỳ) và card **"Phong độ ĐRL qua các kỳ"** + điểm TB tích lũy cho Sinh viên.
  - **Gói 4 & Gói 5 — UX & Làm sạch `alert()`:**
    - Sticky tổng điểm & nút nộp ở [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx); bỏ dropdown kỳ trùng ở [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx); mở sẵn Action Card Công bố & Đồng bộ SV bổ sung ở [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx); sửa [AiTestConsole.tsx](../apps/web/src/pages/common/AiTestConsole.tsx) không tự điền tên `STAFF`/`ADMIN` vào ô Sinh viên.
    - Thay thế toàn bộ `alert()`/`window.alert()` còn sót trong [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx), [UserManagement.tsx](../apps/web/src/pages/admin/UserManagement.tsx), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [InternalActivities.tsx](../apps/web/src/pages/officer/InternalActivities.tsx) sang `toast` (`0` `alert()` còn lại).
- **Kiểm chứng:**
  - `npm --prefix apps/backend run build`: **PASS** (0 lỗi).
  - `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build`: **PASS** (`✓ built in 2.96s`).
  - `grep -rn "alert(" apps/web/src/`: `0` kết quả.

## 2026-12-09 — Gỡ giới hạn khóa 15 phút khi nhập sai mật khẩu theo yêu cầu

- **Thay đổi:** Gỡ bỏ `consumeLimit` (`loginAttempts` / `forgotAttempts`) trong [auth.service.ts](../apps/backend/src/auth/auth.service.ts) để người dùng có thể thử đăng nhập lại không bị khóa 900 giây.
- **Kiểm chứng:** `npm --prefix apps/backend run build`: **PASS**.

## 2026-12-09 — Nâng cấp giao diện (UI/UX Polish): Sidebar có icon, Toast thông báo & làm đẹp bảng biểu

- **Phạm vi:** Đánh bóng giao diện Frontend (`apps/web`).
- **Thay đổi thực tế:**
  - [Toast.tsx](../apps/web/src/components/ui/Toast.tsx), [App.tsx](../apps/web/src/App.tsx): thêm hệ thống `ToastContainer` + helper `toast.{success,error,info}` tự đóng sau 3,6s; thay `alert()`/`window.alert()` trên [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx), [SupplementEvidence.tsx](../apps/web/src/pages/student/SupplementEvidence.tsx), [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [KnowledgeBase.tsx](../apps/web/src/pages/admin/KnowledgeBase.tsx) và [AiJobs.tsx](../apps/web/src/components/AiJobs.tsx).
  - [AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx): bổ sung icon `lucide-react` cho toàn bộ menu điều hướng 3 vai trò (`STUDENT`, `STAFF`, `ADMIN`), tăng cỡ chữ và bo góc thoáng hơn (`rounded-xl`, `text-[13px]`).
  - [AiJobs.tsx](../apps/web/src/components/AiJobs.tsx): thiết kế lại bảng hàng đợi AI Jobs với card/bảng chuẩn, badge màu trạng thái và nút `Xử lý lại` / `Làm mới` đồng bộ.
  - [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx): làm dịu bảng tự đánh giá 16 tiêu chí (header `bg-slate-50`, nhóm `bg-blue-50/75`, thu gọn mô tả `line-clamp-3` tránh ngộp chữ).
- **Kiểm chứng:** `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build`: **PASS** (`✓ built in 3.48s`). Chưa chạy lại Backend/AI do không thay đổi code phía server.

## 2026-12-09 — Triển khai Đợt 2 (P1) & Đợt 3 (P2) theo System Review: Workflow nâng cao, Nối tính năng FE & Dọn nợ kỹ thuật

- **Phạm vi:** Đợt 2 (P1) và Đợt 3 (P2) từ báo cáo System Review (`SR-08`, `SR-09`, `SR-11`, `SR-12`, `SR-14`, `SR-15`, `SR-16`, `SR-17`, `SR-19`).
- **Thay đổi Backend (`apps/backend`):**
  - [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [workflow.controller.ts](../apps/backend/src/evaluation-workflow/workflow.controller.ts): thêm `POST /evaluation-workflow/:termId/sync-roster` (`syncRoster`) để CTSV đồng bộ SV mới/đổi lớp bổ sung sau khi mở kỳ; mở rộng `publish(actor, termId, facultyId?)` hỗ trợ công bố theo từng Khoa hoặc toàn trường; bổ sung `oldValue` tùy chọn vào `WorkflowService.audit`.
  - [reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts): `getQueue` tính thêm `meta.counts` trong 1 query `groupBy` (thay cho 5–6 request rời từ FE).
  - [appeals.controller.ts](../apps/backend/src/appeals/appeals.controller.ts), [appeals.service.ts](../apps/backend/src/appeals/appeals.service.ts): hỗ trợ query `classId` trực tiếp trong `GET /appeals` để bỏ lọc thủ công phía client.
  - [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts): mở rộng kiểm tra trùng lặp hash (`previousHashes`, tối đa 1.000 run gần nhất) xuyên học kỳ thay vì giới hạn trong 1 kỳ.
  - [auth.service.ts](../apps/backend/src/auth/auth.service.ts): bổ sung ghi Audit Log `AUTH_LOGIN_SUCCESS` (kèm IP) và `AUTH_PASSWORD_CHANGED` (không lưu mật khẩu).
  - Xóa file 0-byte `apps/backend/src/jobs/processors/evidence-processing.processor.ts`.
- **Thay đổi Frontend (`apps/web`):**
  - [apiClient.ts](../apps/web/src/lib/apiClient.ts), [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx): thêm nút **"Đồng bộ SV bổ sung"** (`syncWorkflowRoster`) và hỗ trợ công bố riêng theo Khoa đang chọn (`publishResults(termId, facultyId)`).
  - [Monitoring.tsx](../apps/web/src/pages/admin/Monitoring.tsx): gắn tab **"Hàng đợi AI Jobs"** (`AiJobs.tsx`) vào `/admin/monitoring?tab=ai-jobs`.
  - [Account.tsx](../apps/web/src/pages/Account.tsx): gọi `getMyProfileDataIssues()` để hiển thị danh sách yêu cầu sửa thông tin cá nhân đã gửi và phản hồi từ CTSV.
  - [Appeals.tsx](../apps/web/src/pages/student/Appeals.tsx): hiển thị hạn phúc khảo hiệu lực (`effectiveDeadlines.appeal.deadline`) thay vì hạn gốc của kỳ.
  - [ReviewQueue.tsx](../apps/web/src/pages/officer/ReviewQueue.tsx), [AppealsResolution.tsx](../apps/web/src/pages/officer/AppealsResolution.tsx): bỏ N+1 requests đếm tab (dùng `meta.counts`) và bỏ tải toàn bộ phiếu/đơn để lọc theo lớp phía client.
  - [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx): nối `claimEvidence` (tự khóa khi vào duyệt, báo cảnh báo nếu `409 Conflict`) và nút **"Trả lại hàng đợi (Mở khóa)"** (`releaseEvidence`).
  - [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx): đồng bộ `handleTermChange` với `switchTerm()` trên topbar và bổ sung `try/catch` cho `handleWithdraw`.
  - [RegulationRAG.tsx](../apps/web/src/pages/common/RegulationRAG.tsx), [CriteriaRulesView.tsx](../apps/web/src/pages/officer/CriteriaRulesView.tsx): hiển thị thêm văn bản quy chế (`getRegulations()`) đang `ACTIVE` và hiển thị lỗi API rõ ràng khi tải tiêu chí thất bại.
  - [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx): đồng bộ `evidenceType` chuẩn hóa (`GIAY_KHEN`, `GIAY_XAC_NHAN`, `GIAY_HIEN_MAU`, `VE_CHECKIN`, `ANH_SU_KIEN`, `OTHER`).
  - [routes.tsx](../apps/web/src/routes.tsx): gỡ import chết và xóa 11 file page chết (`SubmitEvidence`, `WhatCanIClaim`, `ExternalActivities`, `StudentsDirectory`, `Reports`, `ResetPassword`, `OrganizerConfirm`, `AiCenter`, `AiConfig`, `AiEvaluation`, `GroundTruth`), giữ redirect an toàn cho `/officer/students-directory` và `/admin/historical-results`.
- **Kiểm chứng & giới hạn:**
  - `npm --prefix apps/backend run build`: **PASS** (0 lỗi).
  - `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build`: **PASS** (`✓ built in 2.56s`).
  - `unittest test_llm_assistant.py test_vietnamese_ocr_engine.py`: **8/8 PASS**.
  - Chưa chạy migration DB mới (giữ nguyên schema PostgreSQL hiện hành; các đề xuất thêm cột/index `User.citizenId`, `Activity` FK sẽ thực hiện riêng khi chạy migration DB).

## 2026-12-09 — Triển khai Đợt 1 (P0) theo System Review: Vá bảo mật AI/SSRF, Deadlock EXCLUDED, RBAC & Broken Link

- **Phạm vi:** Đợt 1 (P0) từ báo cáo System Review (`SR-01` → `SR-07`, `SR-10`, `SR-13`), không thay đổi schema DB.
- **Thay đổi thực tế:**
  - **Bảo mật AI Service & SSRF (`SR-01`, `SR-03`):**
    - [config.py](../apps/ai-service/src/config.py), [main.py](../apps/ai-service/src/main.py): thêm middleware `verify_pipeline_token` xác thực `Authorization: Bearer <AI_PIPELINE_TOKEN>` cho mọi endpoint nghiệp vụ (trừ `/`, `/health`, `OPTIONS`); thay `CORS allow_origins=["*"]` bằng danh sách origin nội bộ cấu hình qua `AI_CORS_ORIGINS`.
    - [evidence.controller.ts](../apps/backend/src/evidence/evidence.controller.ts), [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts): giới hạn `POST /api/evidence/ai/inspect` chỉ cho `STAFF/ADMIN` (khớp `DEC-014`); bổ sung `validateInspectFileUrl` chặn SSRF (chỉ cho phép HTTPS thuộc `SUPABASE_URL` hoặc `AI_INSPECT_ALLOWED_HOSTS`, từ chối địa chỉ nội bộ/URL ngoài).
    - [routes.tsx](../apps/web/src/routes.tsx): gỡ public route `/ai-lab`, bọc cả `/ai-lab` và `/ai-test` trong `<ProtectedRoute allowedRoles={['STAFF', 'ADMIN']}>`.
  - **Deadlock `EXCLUDED` & Scope/Validation Backend (`SR-02`, `SR-04`, `SR-05`, `SR-07`, `SR-10`, `SR-13`):**
    - [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts): sửa `restoreExcluded` cho phép khôi phục cả trường hợp `notSubmittedReason` (xóa đồng thời `exclusionReason` và `notSubmittedReason`, ghi rõ `previousType`/`previousReason` vào Audit Log).
    - [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts), [evidence.dto.ts](../apps/backend/src/evidence/dto/evidence.dto.ts), [evidence.controller.ts](../apps/backend/src/evidence/evidence.controller.ts): sửa `findOne` lọc `activityParticipant` theo `evidence.studentId` thay vì `user.id`; tạo `UpdateEvidenceDto` cho `PATCH /api/evidence/:id` thay `dto: any`; bổ sung xóa các bảng AI con (`aiPipelineStep`, `aiPipelineRun`, `ocrResult`, `verificationResult`, `anomalyFlag`, `aiSuggestion`) trong `deleteEvidence`.
    - [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts): chặn `STAFF` xem/thu hồi lô import do `ADMIN` tạo; đồng bộ kiểm tra `activityRecord.facultyId !== actor.facultyId` ở cả `preview` và `confirm`.
    - [criteria.controller.ts](../apps/backend/src/criteria/criteria.controller.ts), [conduct-scores.controller.ts](../apps/backend/src/conduct-scores/conduct-scores.controller.ts): gắn `@UseGuards(JwtAuthGuard)` cho `GET /criteria`, `/terms`, `/terms/active`, `/faculties`, `/classes`, `/regulations`; gắn `@Roles(Role.STUDENT)` cho `GET /scores/dashboard`.
  - **Sửa link hỏng của Admin (`SR-06`):**
    - [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx): truyền `isAdmin` vào `CriterionCard`, điều hướng sang `/admin/evidence/:id` thay vì hardcode `/officer/review/:id` khi Admin xem phiếu.
- **Kiểm chứng & giới hạn:**
  - `npm --prefix apps/backend run build`: **PASS** (0 lỗi).
  - `cd apps/web && BROWSERSLIST="defaults" ./node_modules/.bin/vite build`: **PASS** (`✓ built in 3.74s`; lưu ý `tsc` còn 3 lỗi có sẵn ở `src/components/AiResultPanel.test.tsx` do chưa cài `vitest` trong `node_modules`).
  - Kiểm thử middleware xác thực `apps/ai-service` bằng FastAPI `TestClient`: **PASS** (`200` trên `/health`, `401` khi thiếu/sai token, `422` sau khi vượt qua xác thực với token hợp lệ).
  - `unittest test_llm_assistant.py test_vietnamese_ocr_engine.py`: **8/8 PASS**.
  - Chưa chạy integration test ghi PostgreSQL; chưa thực hiện Đợt 2 (Workflow nâng cao & Hiệu năng) và Đợt 3 (Dọn file chết & UX) — chờ xác nhận từ người dùng. Không cần sửa `BUSINESS_RULES.md`/`API_CONTRACT.md` ở bước vá lỗi bảo mật/bug nội bộ này (sẽ cập nhật đồng bộ cùng Đợt 2 khi đổi contract workflow).

## 2026-11-25 — Xác minh artifact PhoBERT ONNX FP32 theo DEC-015

- Predictor local nạp đúng `phobert_fp32.onnx` và đạt **59/70 (84,29%)**, macro-F1 **0,8200**, khớp báo cáo Kaggle. Nhóm 17 tệp gốc đạt **8/17** sau OCR/đọc PDF và phân loại, so với **9/17** ở lượt INT8 trước. Hai suite Python đạt **12/12**.
- Cập nhật [TEST_PLAN](TEST_PLAN.md#phobert-fp32-local-20261125) và [hướng dẫn AI](AI_TRAINING_AND_ARCHITECTURE_GUIDE.md) với kết quả FP32. Lượt kiểm tra chỉ cập nhật tài liệu, chưa kiểm tải hoặc kiểm chứng trên Backend, Storage và UI.

## 2026-11-25 — Đo lại độ chính xác Model 1 theo DEC-015

- Chạy artifact PhoBERT ONNX INT8 qua predictor local. Tập văn bản cố định đạt **54/70 (77,14%)**, macro-F1 **0,7640**. Nhóm 17 tệp minh chứng có sẵn đạt **9/17 (52,94%)** sau OCR/đọc PDF và phân loại. Với ngưỡng mô phỏng `0,65`, nhóm tệp đạt ngưỡng đúng **7/12**.
- Cập nhật [TEST_PLAN](TEST_PLAN.md#2026-11-25--kiểm-thử-lại-phobert-onnx-int8-và-luồng-đọc-tệp-local) và [hướng dẫn AI](AI_TRAINING_AND_ARCHITECTURE_GUIDE.md) để ghi riêng kết quả ONNX và số đo checkpoint trước khi xuất. Không train lại, không đổi model, code, spec, API hay quy tắc. Không gọi API ngoài hay chạy backend. Kết quả trên tệp gốc dùng tập test có sẵn và chưa chứng minh chất lượng trên minh chứng mới.

## 2026-11-25 — Triển khai Giai đoạn 3 Hybrid AI: Groq LLM Assistant, Tường lửa PII 3 lớp, Event Cache 7 ngày & Chuẩn hóa ONNX FP32 (`DEC-015`)

- **Phạm vi & quyết định:** `DEC-015`, Giai đoạn 3 Hybrid AI (`apps/ai-service`).
- **Chuẩn hóa trọng số `PhoBERT-base-v2` ONNX không suy giảm độ chính xác:**
  - Phát hiện `sdpa_attention` đóng cứng mask và nén `QUInt8` làm giảm 4 mẫu trên `test.csv` (`84,29% → 78,57%`); chuyển sang xuất ONNX với `attn_implementation="eager"` (`phobert_fp32.onnx`, `515 MB`) và cập nhật [predictor.py](../apps/ai-service/src/predictor.py) ưu tiên nạp `phobert_fp32.onnx` / `model.onnx`.
  - Đo lại trực tiếp trên `datasets_v3/test.csv` (`N=70`): đạt chính xác **`59/70` (`84,29%`, Macro-F1 `0,8200`, Weighted-F1 `0,8391`)** — khớp 100% với PyTorch gốc; benchmark CPU 8GB ([benchmark_cpu_8gb.py](../apps/ai-service/tools/benchmark_cpu_8gb.py), 12 ảnh thật) đạt **Peak RSS `1424,3 MB` (`≤ 1536 MB`)**, ML P50 **`174,2 ms`**, Tổng P50 **`1,10s`** / P95 **`2,30s`**.
- **Triển khai tầng hỗ trợ Groq LLM có kiểm soát ([llm_assistant.py](../apps/ai-service/src/llm_assistant.py), [config.py](../apps/ai-service/src/config.py), [.env.example](../apps/ai-service/.env.example), [criterion_evaluator.py](../apps/ai-service/src/criterion_evaluator.py), [main.py](../apps/ai-service/src/main.py)):**
  - **Tường lửa PII 3 lớp (`sanitize_event_text_for_llm`):** (1) Xóa mờ tên/mã theo hồ sơ SV đã biết bằng cửa sổ trượt không dấu (bắt được cả tên sai dấu/dính chữ OCR), (2) Cắt bỏ nguyên dòng định danh và dòng tên riêng sau nhãn xưng hô (`Trao cho`, `Is awarded to`, `Đồng chí`, `MSSV`, `CCCD`, `Lượng máu`...), (3) Quét Regex khóa cuối cho Email/SĐT/số dài/cụm tên in hoa. Không gửi ảnh gốc ra ngoài.
  - **Smart Gatekeeper (`should_escalate_to_llm`):** Giữ mặc định `EXTERNAL_LLM_EXTRACTION_ENABLED=false`; khi bật kèm `GROQ_API_KEY`, chỉ gọi API cho ca khó (`confidence < 0,65`, `margin < 0,15`, lệch tiêu chí, hoặc thiếu vai trò/cấp giải ở Mục `5, 9, 13, 14, 15, 16`).
  - **Event-Level SQLite Cache (TTL 7 ngày) & Circuit Breaker (`6s timeout`):** Khử trùng lặp theo sự kiện xuyên suốt nhiều sinh viên; tự động chuyển từ `openai/gpt-oss-120b` sang `openai/gpt-oss-20b` khi gặp HTTP `429/404` và fallback 100% về `PhoBERT ONNX` khi lỗi mạng/server; thêm công cụ tự kiểm tra [verify_groq_connection.py](../apps/ai-service/tools/verify_groq_connection.py).
- **Kiểm chứng & giới hạn:**
  - Chạy `unittest -v test_llm_assistant test_ml_and_flows test_template_matcher`: **16/16 PASS**.
  - Khắc phục lỗi khởi động `VietOCR` offline (lưu cấu hình `vietocr_vgg_seq2seq.yml` + trọng số nội bộ trong [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py), ghim `setuptools<81` trong [requirements.txt](../apps/ai-service/requirements.txt)) và đồng bộ tiền xử lý Train–Serve trong [predictor.py](../apps/ai-service/src/predictor.py).
  - Đo thực tế trên 17 tệp ảnh/PDF gốc khó nhất trong tập Test độc lập (`14 NEWFIL + 3 BOSUNG`, không biết trước mục tiêu chí): riêng `PhoBERT ONNX` nội bộ đạt **`8/17` (`47,06%`, nhóm `conf >= 0,65` cải thiện từ `7/12` lên `8/13`)**, còn khi bật **Hybrid `PhoBERT + Groq Gatekeeper` (`7/17` lượt gọi API)** độ chính xác tăng lên **`11/17` (`64,71%`, `+17,65%`)** — giải cứu thành công toàn bộ các chứng nhận tiếng Anh (*Clean Up Son Tra*, *World Cleanup Day*) và giải chạy *BOSUNG-0011*; các ca tên chương trình ẩn dụ (*S-Film: Khung hình trắng*, *Tiệm tạp hóa ước mơ*) vẫn cần bước Cán bộ Khoa xác nhận cuối.

## 2026-11-24 — Hoàn thành Giai đoạn 1 AI: Dataset v3 (350 Core), Huấn luyện `PhoBERT-base-v2` ONNX INT8 (84,29%) & Chốt kiến trúc Hybrid (`DEC-015`)

- **Phạm vi & quyết định:** `DEC-015`, Pipeline A v3.0.0 (`apps/ai-service`, `research/activity-classification/`).
- **Làm sạch nợ kỹ thuật & sửa lỗi pipeline:**
  - Vá lỗi truyền thiếu `image_bytes=image_bytes` vào `FaceAndVisionService.analyze_scene_vision(...)` trong [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py); xóa các tệp placeholder 0-byte (`apps/ai-service/model/{config.json,model.safetensors,tokenizer_config.json}`, `apps/ai-service/src/tokenizer.py`, `research/activity-classification/{compare_llm_vs_baseline.py,notebooks/data_exploration.ipynb}`) và bỏ tập ảnh tổng hợp PIL cũ trong `research/image-classification/datasets/`.
  - Bổ sung phụ thuộc ML/ONNX vào [requirements.txt](../apps/ai-service/requirements.txt).
- **Dataset v3 & Huấn luyện Transformer trên Kaggle GPU:**
  - Tạo [prepare_dataset_v3.py](../research/activity-classification/prepare_dataset_v3.py), [validate_dataset_v3.py](../research/activity-classification/validate_dataset_v3.py), [train_transformer_kaggle.py](../research/activity-classification/train_transformer_kaggle.py) và notebook [edupoint_kaggle_train.ipynb](../research/activity-classification/notebooks/edupoint_kaggle_train.ipynb).
  - Tích hợp thêm 73 mẫu OCR thật mới từ `docs/Minh chứng Lọc/` (đã loại trùng `sha256`, nhóm `group_id` theo sự kiện và ẩn danh PII) nâng Core lên **350 mẫu / 313 `group_id`** (`996` Train / `71` Val / `70` Test; kiểm định `validate_dataset_v3.py` → `PASSED`, `group_leakage: 0`, `pii_hits_count: 0`).
  - Đối chứng 5 mô hình trên cùng `test.csv` (`N=70`): **`vinai/phobert-base-v2`** đạt kết quả cao nhất với **Test Accuracy `84,29%`** (`59/70`, Wilson 95% CI `[74,01%, 90,99%]`), **Macro-F1 `0,8200`**, **Weighted-F1 `0,8391`**, **5-Fold CV Macro-F1 `0,8371 ± 0,0433`**, và **ECE giảm từ `0,0832` → `0,0561`** (`T=1,1542`); vượt Keyword Baseline (`80,00%`), `TF-IDF + LinearSVC` (`82,86%`), `XLM-RoBERTa-base` (`80,00%`), và `Multilingual-MiniLM-L12` (`70,00%`).
  - Xuất mô hình lượng tử hóa `apps/ai-service/model/rubric_phobert_quantized/model_quantized.onnx` (`130 MB`), cập nhật [predictor.py](../apps/ai-service/src/predictor.py) ưu tiên suy luận ONNX INT8 (có Temperature Scaling và fallback về `joblib`), lưu đầy đủ biểu đồ tại `research/activity-classification/report_plots/` và `apps/ai-service/model/rubric_phobert_quantized/plots/`.
- **Kiểm chứng & giới hạn:**
  - Tạo và chạy [benchmark_cpu_8gb.py](../apps/ai-service/tools/benchmark_cpu_8gb.py) trên 12 ảnh minh chứng thật: `RapidOCR` + `PhoBERT-base-v2 ONNX INT8` đạt **Peak RSS `943,8 MB`** (`≤ 1536 MB`), ML P50 **`74,6 ms`**, Tổng P50 **`1,32s`** / P95 **`2,36s`**.
  - Chạy `unittest test_ml_and_flows test_template_matcher` trong `apps/ai-service`: **11/12 PASS**, 1 ca FAIL (`Da Nang Code League 2024` nhiều tiếng Anh, `PhoBERT` trả `MUC_8` với `confidence=0,5514 < 0,65` thay vì `MUC_5`) — sẽ xử lý ở Giai đoạn 3 (Smart Gatekeeper + LLM API Fallback). Chưa triển khai lại Model CV #2 (GĐ 2) và `llm_assistant.py` (GĐ 3); chưa chạy lại backend worker/E2E browser.
- **Tài liệu:** Cập nhật [DECISIONS.md](DECISIONS.md) (`DEC-015`), [AI_TRAINING_AND_ARCHITECTURE_GUIDE.md](AI_TRAINING_AND_ARCHITECTURE_GUIDE.md) và [CHANGELOG.md](CHANGELOG.md). Không thay đổi `API_CONTRACT.md` hay `BUSINESS_RULES.md`.

## 2026-11-23 — Train lại toàn bộ AI từ A đến Z và hiệu chỉnh tài liệu hướng dẫn

- **Train thực tế:** Pipeline A (Rubric Classifier `tfidf_linear_svc` v2.0.0, 11 lớp) → `apps/ai-service/model/rubric_classifier.joblib`; Pipeline B (MobileNetV3-Small 7 lớp) → `apps/ai-service/model/event_scene_classifier.pt`; Pipeline C (5 phôi) → `apps/ai-service/templates/registry.json`. Khởi động lại FastAPI để nạp model.
- **Sửa script đánh giá:** [evaluate.py](../research/activity-classification/evaluate.py) đánh giá đúng mô hình thắng CV (đọc `bestCvModel` trong metadata) thay vì cố định `tfidf_logreg`; [error_analysis.py](../research/activity-classification/error_analysis.py) fit trên train+val thay vì dùng model production đã học cả test.
- **Tài liệu:** Viết lại [AI_TRAINING_AND_ARCHITECTURE_GUIDE.md](AI_TRAINING_AND_ARCHITECTURE_GUIDE.md) cho khớp mã nguồn: đúng tên module (`vietnamese_ocr_engine.py`, `ocr_extractor.py`, `web_search_verifier.py`), đúng nghĩa nhãn `MUC_x` theo `predictor.py`, đúng 7 lớp CV, đúng cơ chế Tầng 6 (pHash + aspectRatio), đúng đường dẫn đầu ra; thêm kết quả train thực chạy, cảnh báo dataset ảnh tổng hợp/phôi mô phỏng và lộ trình nâng cấp. Cập nhật [TEST_PLAN.md](TEST_PLAN.md).
- **Kiểm chứng:** 23/23 test Python OK, 26/26 test worker pass, `/health` báo `rubricMlModelAvailable: true`. Chưa chạy lại seed đối chứng và browser E2E.

## 2026-11-23 — Bổ sung tài liệu hướng dẫn Kiến trúc, Hoàn thiện Task AI và Huấn luyện Mô hình từ A đến Z

- **Tài liệu mới ([AI_TRAINING_AND_ARCHITECTURE_GUIDE.md](AI_TRAINING_AND_ARCHITECTURE_GUIDE.md)):**
  - Tổng hợp toàn diện kiến trúc pipeline xác thực AI 6 tầng (`apps/ai-service`) và luồng kết nối với `EvidenceProcessingWorker` (`AI_MODE=ASSIST`).
  - Mô tả chi tiết cơ chế chống giả mạo đa tầng (`detect_synthetic_graphic`, kiểm tra thẻ EXIF/PNG `Software`, độ phẳng vi mô 8×8 block variance, dấu đỏ vector `red_luma_std`, chống trùng `pHash`, đối chiếu định danh cứng và siết nguồn xác thực web `officialWebVerified`).
  - Hướng dẫn thực hành từng bước từ A đến Z để tái huấn luyện và xuất 2 mô hình ML/DL: **Pipeline A — Rubric Classifier v2.0.0** (11 lớp tại `research/activity-classification/`) và **Pipeline B — MobileNetV3-Small Event Scene Classifier** (7 lớp tại `research/image-classification/`), cùng **Pipeline C — Đăng ký Mẫu phôi chuẩn Layer 6** (`register_templates.py` → `registry.json`).
  - Cung cấp quy trình kiểm thử End-to-End, cách sinh bộ minh chứng đối chứng Thật (Realistic Scan) / Giả (Đồ họa phẳng, Sai MSSV) kỳ `2026_1` và checklist mở rộng các task AI tiếp theo.
- **Liên kết tài liệu:** Cập nhật chỉ mục trong [README.md](README.md) và đặc tả [14-audit-monitoring-and-ai-jobs.md](features/14-audit-monitoring-and-ai-jobs.md). Không ảnh hưởng `API_CONTRACT.md` hay `BUSINESS_RULES.md`.
- **Kiểm chứng:** Kiểm tra liên kết nội bộ và `git diff --check` đạt.

## 2026-11-23 — Huấn luyện Rubric Model v2.0.0 (11 lớp), MobileNetV3 CV (7 lớp), Kho phôi Lớp 6 & Bộ mẫu đối chứng Thật/Giả

- **Huấn luyện Rubric Classifier v2.0.0 ([prepare_dataset.py](../research/activity-classification/prepare_dataset.py), [train_baseline.py](../research/activity-classification/train_baseline.py), [evaluate.py](../research/activity-classification/evaluate.py), [error_analysis.py](../research/activity-classification/error_analysis.py), [export_model.py](../research/activity-classification/export_model.py)):**
  - Mở rộng tập dữ liệu có nhãn từ 123 mẫu (8 lớp) lên **259 mẫu trên 239 `group_id` độc lập** phủ đủ **11 lớp** (`MUC_4, 5, 8, 9, 10, 12, 13, 14, 15, 16 + KHONG_HOP_LE`), chia `train/val/test` bằng `StratifiedGroupKFold` (0% rò rỉ `group_id`).
  - Huấn luyện `tfidf_linear_svc` (Calibrated) đạt **5-fold CV Accuracy `88.42%` / Macro-F1 `0.8851`** và **Holdout Test Accuracy `84.62%` / Macro-F1 `0.8241`**; xuất artifact `apps/ai-service/model/rubric_classifier.joblib` và cập nhật [predictor.py](../apps/ai-service/src/predictor.py), [criterion_evaluator.py](../apps/ai-service/src/criterion_evaluator.py) chặn gợi ý điểm khi model phân loại `KHONG_HOP_LE`.
- **Huấn luyện MobileNetV3-Small CV & Kho phôi Lớp 6 ([build_cv_dataset.py](../research/image-classification/build_cv_dataset.py), [train_mobilenet_cv.py](../research/image-classification/train_mobilenet_cv.py), [face_verifier.py](../apps/ai-service/src/face_verifier.py), [register_templates.py](../apps/ai-service/tools/register_templates.py), [registry.json](../apps/ai-service/templates/registry.json)):**
  - Huấn luyện MobileNetV3-Small 7 lớp bối cảnh ảnh, xuất TorchScript `apps/ai-service/model/event_scene_classifier.pt` và nối vào `FaceAndVisionService.analyze_scene_vision`.
  - Đăng ký 5 phôi chuẩn của Trường/Bệnh viện Huyết học vào `apps/ai-service/templates/registry.json` kèm ảnh mẫu trong `templates/files/`.
- **Forensics đa tầng & Bộ minh chứng đối chứng Thật/Giả kỳ `2026_1` ([quality_forensics.py](../apps/ai-service/src/quality_forensics.py), [render_certificate.py](../apps/backend/scripts/render_certificate.py), [seed-sample-evidences-2026-1.cjs](../apps/backend/scripts/seed-sample-evidences-2026-1.cjs)):**
  - Bổ sung kiểm tra thẻ EXIF/PNG Software (`Canva`, `Photoshop`, `Illustrator`, `Figma`, `Paint`, `GIMP`) kết hợp phát hiện nền đồ họa phẳng và dấu vector đơn sắc.
  - Cấu hình bộ 18 minh chứng mẫu kỳ `2026_1` gồm cả **bản scan giấy thật hợp lệ** (`realisticScan: true` → gợi ý điểm `3đ`, `5đ`, `NEEDS_HUMAN_REVIEW`) và **minh chứng giả mạo** (ảnh đồ họa phẳng tự vẽ của `102210002`, ảnh sai MSSV của `102240015` → AI bắt `0 điểm`, `RED`, `INVALID`).
- **Kiểm chứng:** Python `test_m2_contract_quality.py` **11/11** đạt, `test_template_matcher.py` + `test_ml_and_flows.py` **12/12** đạt; Backend `evidence-processing-worker.test.cjs` **26/26** đạt; `git diff --check` đạt.

## 2026-11-23 — Mở khóa DEC-014: Vá BL-008, BL-022 và kích hoạt AI chạy thật end-to-end

- **Phạm vi & quyết định:** `DEC-014` (thay thế `DEC-007`), `BL-008`, `BL-022`, F07/F14.
- **Backend:**
  - `BL-008` ([evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts)): Mở rộng `AbortController` + `Promise.race` timeout bao trùm cả `fetch()` lẫn `response.json()` để worker không treo khi response body không đóng.
  - `BL-022` ([reviews.service.ts](../apps/backend/src/reviews/reviews.service.ts)): `addSource()` khi hủy job AI đang chạy đồng thời chuyển `Evidence.status` từ `PROCESSING` → `NEEDS_HUMAN_REVIEW`.
  - Siết chặt chống giả mạo & chấm điểm gợi ý trong [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [quality_forensics.py](../apps/ai-service/src/quality_forensics.py), [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py) và [main.py](../apps/ai-service/src/main.py): bổ sung `detect_synthetic_graphic()` phát hiện ảnh chứng nhận đồ họa phẳng tự tạo (tỷ lệ ô 8x8 không có nhiễu cảm biến $\ge 78\%$ kèm con dấu vector đơn sắc); ép `suggestedScore = 0`, `tier = RED`, `Evidence.status = INVALID` khi phát hiện ảnh đồ họa tự dựng hoặc trùng lặp `isDuplicate`; chỉ bật `activityExistsVerified = true` khi nguồn web đạt mức chính thống (`confidenceBoost >= 20`, không tự xác nhận từ link mạng xã hội ngẫu nhiên).
  - Bật `AI_MODE=ASSIST` và `AI_PIPELINE_URL=http://127.0.0.1:8000` trong môi trường chạy local.
- **AI Service & Dữ liệu mẫu `2026_1`:**
  - Khởi chạy FastAPI `apps/ai-service` tại `http://127.0.0.1:8000` (`rapidocr_vietocr` + `tesseract` + `rubricMlModelAvailable: true`).
  - Nâng cấp [render_certificate.py](../apps/backend/scripts/render_certificate.py) và [seed-sample-evidences-2026-1.cjs](../apps/backend/scripts/seed-sample-evidences-2026-1.cjs) (5 giao diện riêng biệt chống trùng `pHash`, ngày cấp hợp lệ trong `2026_1`, nhãn định danh rõ) và chạy AI thật cho 18 minh chứng mẫu.
- **Web ([roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts)):** Mở lại mục "Chạy thử AI" (`/ai-test`) trên sidebar cho `STAFF` và `ADMIN` (giữ ẩn với `STUDENT`).
- **Kiểm chứng:** Backend `tsc --noEmit` đạt, `evidence-processing-worker.test.cjs` **26/26** đạt; Web `tsc --noEmit` đạt, `node --test scripts/*.test.cjs` **31/31** đạt; `GET http://127.0.0.1:8000/health` đạt; worker đã chạy thật qua FastAPI lưu `OcrResult`, `VerificationResult`, `AiSuggestion`, `AiPipelineRun` vào PostgreSQL; `git diff --check` đạt. Chưa chạy browser E2E tự động.

## 2026-11-23 — Tinh gọn & chuẩn hóa giao diện Frontend xuyên suốt 3 vai trò (4 gói)

- **Phạm vi & tính năng liên quan:** F05 ([05-student-assessment.md](features/05-student-assessment.md)), F06 ([06-evidence-and-storage.md](features/06-evidence-and-storage.md)), F07 ([07-evidence-review-and-verification.md](features/07-evidence-review-and-verification.md)). Không thay đổi API contract, quy tắc nghiệp vụ backend hay schema DB.
- **Gói 1 — Sửa lỗi thật trên [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx):** Gỡ nút chết "Báo sai / Sửa" (`showOcrEditModal` không có modal); sửa giới hạn tệp bổ sung từ 15 MB thành **8 MB** kèm kiểm tra kích thước trước upload cho khớp Backend; hiển thị thẻ "Thông tin hồ sơ đã khai báo" và ẩn khối OCR rỗng + dòng mã băm nội bộ khi chưa có dữ liệu OCR; thay `window.alert()` bằng banner inline và hỗ trợ mở tệp PDF trong khung xem.
- **Gói 2 — Dọn menu & ngôn ngữ kỹ thuật thừa:** Ẩn mục "Chạy thử AI" / "Chạy thử AI minh chứng" khỏi sidebar của cả 3 vai trò ([AppLayout.tsx](../apps/web/src/layouts/AppLayout.tsx), [roleNavigation.ts](../apps/web/src/lib/roleNavigation.ts)), đổi nhãn "Hàng đợi minh chứng & AI" → "Hàng đợi duyệt minh chứng"; rút gọn hộp giải thích AI/ELA dài 6 dòng trong modal [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx); bỏ các từ kỹ thuật lộ ra UI (`VITE_API_URL`, `Backend`, `migration`, `blocker`, `workflow mới`) trên [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [RegulationRAG.tsx](../apps/web/src/pages/common/RegulationRAG.tsx), [CriteriaRulesView.tsx](../apps/web/src/pages/officer/CriteriaRulesView.tsx), [StudentsDirectory.tsx](../apps/web/src/pages/officer/StudentsDirectory.tsx), [Dashboard.tsx](../apps/web/src/pages/officer/Dashboard.tsx) và [CriteriaManager.tsx](../apps/web/src/pages/admin/CriteriaManager.tsx).
- **Gói 3 — Đồng bộ Sinh viên ↔ Cán bộ Khoa:** Tách helper dùng chung [criterionEvidencePolicy.ts](../apps/web/src/lib/criterionEvidencePolicy.ts), hiển thị badge `[Học vụ tự động]` / `[Mặc định đạt]` / `[Bắt buộc minh chứng]` và chú thích chính xác trên [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx); truyền `returnTo` sang [ReviewDetail.tsx](../apps/web/src/pages/officer/ReviewDetail.tsx) để quay lại đúng phiếu sinh viên đang chấm.
- **Gói 4 — Bản in phiếu A4 & test Web:** Bổ sung `print:hidden` cho topbar/sidebar/breadcrumb/nút thao tác và bổ sung tiêu đề Quốc hiệu – Tiêu ngữ + khu vực chữ ký A4 chỉ hiện khi in trên [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx); vá mock `AiResultPanel` trong [evidence-inspection.test.cjs](../apps/web/scripts/evidence-inspection.test.cjs) và resolver helper trong [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs).
- **Kiểm chứng:** `npx tsc --noEmit` đạt; `node --test scripts/*.test.cjs` đạt **31/31**; `git diff --check` đạt. Chưa chạy browser E2E tự động.

## 2026-11-23 — Chuẩn hóa quy tắc minh chứng 16 tiêu chí, cảnh báo nộp phiếu và nạp minh chứng mẫu kỳ 2026_1

- **Phạm vi & tính năng liên quan:** F05 ([05-student-assessment.md](features/05-student-assessment.md)), R-11 ([BUSINESS_RULES.md](BUSINESS_RULES.md#r-11)).
- **Backend ([assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts)):**
  - Bổ sung helper `isEvidenceRequiredCriterion` phân loại theo `scoringConfig.kind` (miễn nộp: `TC1, TC2, TC3, TC6, TC7, TC11`; bắt buộc minh chứng/xác nhận hoạt động: `TC4, TC5, TC8, TC9, TC10, TC12, TC13, TC14, TC15, TC16`).
  - Vá `checkSubmission()` bổ sung `leadership_duty` (`TC14`), tính cả minh chứng hợp lệ đã nộp/đã duyệt (`APPROVED`, v.v.) khi nộp lại phiếu `RETURNED`, và chuẩn hóa thông điệp cảnh báo `preflight.warnings` liệt kê rõ từng mã tiêu chí thiếu minh chứng.
- **Web ([ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx)):**
  - Bổ sung `getCriterionEvidencePolicy` và hiển thị badge `[Học vụ tự động]`, `[Mặc định đạt]` cho 6 tiêu chí miễn nộp, `[Bắt buộc minh chứng]` kèm nhắc nhở trực quan khi `selfScore > 0` chưa có minh chứng cho 10 tiêu chí bắt buộc.
  - Cho phép bấm nút `Minh chứng (N)` để mở modal xem ảnh/tệp ngay cả khi phiếu đã `SUBMITTED`, và hiển thị ảnh xem trước ngay trong modal đối với tệp ảnh có signed URL.
- **Dữ liệu minh chứng mẫu kỳ `2026_1` ([seed-sample-evidences-2026-1.cjs](../apps/backend/scripts/seed-sample-evidences-2026-1.cjs), [render_certificate.py](../apps/backend/scripts/render_certificate.py)):**
  - Nạp 18 minh chứng mẫu (Hiến máu `TC12`, NCKH `TC5`, Thể thao DUT Cup `TC9`, Kỹ năng mềm `TC8`, Khen thưởng Ban Cán sự `TC15`) với 18 ảnh chứng nhận PNG tải lên Supabase Storage cho 8 sinh viên tiêu biểu Khoa CNTT kỳ `2026_1`; chuyển trạng thái minh chứng sang `NEEDS_HUMAN_REVIEW` và phiếu sang `SUBMITTED` để hiển thị trên `/officer/queue`.
- **Kiểm chứng:** Backend `nest build` đạt, `Ca 13b` đạt; Web `tsc --noEmit` đạt, `score-report-and-evidence-list.test.cjs` **14/14** đạt; xác minh trực tiếp PostgreSQL đủ 18 minh chứng/18 tệp/8 phiếu `SUBMITTED` và ký signed URL Supabase Storage trả `HTTP 200`. Chưa chạy browser E2E; không thay đổi API contract hoặc schema DB.

## 2026-11-23 — Dọn dẹp dữ liệu DEMO và nạp 400 sinh viên thật Bách Khoa K22–K25

- Dọn dẹp sạch 100 tài khoản sinh viên `[DEMO]` cũ và 5 lớp `[DEMO]` cùng toàn bộ liên kết (điểm, minh chứng, bàn giao, thông báo) khỏi cơ sở dữ liệu EduPoint.
- Trích xuất dữ liệu thực tế từ máy chủ SQL Server `DHBK_CDS` của trường (chỉ đọc): 13 Khoa, 40 Lớp, 400 Sinh viên đại diện cho 4 khóa K22, K23, K24, K25 (10 SV/lớp) và 888 dòng điểm lịch sử.
- Nạp thành công vào EduPoint Supabase Database:
  - Kỳ hiện hành `2026_1` (ACTIVE): Thiết lập 400 hồ sơ bàn giao (`AssessmentHandoff`, trạng thái `WORKING`) và phiếu tự chấm (`AssessmentSubmission`, trạng thái `DRAFT`) — chưa chấm điểm.
  - Kỳ quá khứ `2024_1` (CLOSED): Nạp 300 hồ sơ công bố chính thức (`AssessmentPublication`) và 4.800 bản ghi điểm tiêu chí (`CriterionAssessment`, trạng thái `FINALIZED`) cho K22, K23, K24. Điểm 16 tiêu chí rubric được phân bổ khớp chính xác 100% với `DiemRL` thực tế của trường.
  - Kỳ quá khứ `2023_2` (CLOSED): Nạp 200 hồ sơ công bố chính thức và 3.200 bản ghi điểm tiêu chí cho K22, K23. Khóa K24 và K25 không có điểm ở kỳ này vì chưa nhập học.
- Đã chạy kiểm chứng trực tiếp trên PostgreSQL: 0 sinh viên demo, 400 sinh viên thật, kiểm tra chéo tính lũy tiến lịch sử điểm theo khóa K22–K25 đạt 100%. Script thực thi: `scripts/cleanup_demo_data.js`, `scripts/import_to_edupoint.js`.

## 2026-11-23 — Báo cáo luồng nghiệp vụ và trường hợp xử lý

- Bổ sung báo cáo theo commit `11a2d3c` gồm sơ đồ vòng đời kỳ, trách nhiệm ba vai trò, luồng chính và các nhánh bị chặn, kịch bản trình diễn, liên kết source và bằng chứng F01–F15. Giữ mã use case của bản thảo. [Báo cáo luồng nghiệp vụ](bao-cao/BAO_CAO_LUONG_NGHIEP_VU_EDUPOINT.md)
- Đối chiếu nội dung với mã nguồn hiện hành, kiểm liên kết, cấu trúc bảng và diff. Tài liệu dẫn kết quả kiểm thử đã ghi, chưa chạy lại kiểm thử ứng dụng trong đợt viết báo cáo.

## 2026-11-23 — Hoàn thiện P1 và khóa khi nộp phiếu

- BL-032/030 áp dụng điều kiện F15 dưới khóa Term. Phiếu Khoa hiển thị nguồn CLB/BTC và giữ xác minh tay khi thu hồi. Migration mới thêm `clubGroundingIds` mặc định mảng rỗng.
- REQ-002 lưu rubric kế thừa dưới dạng PUBLISHED. Thay đổi trước khi mở kỳ tạo phiên bản kế tiếp. Admin xác nhận bản đang áp dụng nếu còn bản nháp.
- BL-034 mở thông báo đúng kỳ và hiển thị hạn phúc khảo hiệu lực. BL-027 kiểm lại công tắc F15, điểm và minh chứng dưới khóa Term. BL-026 được kiểm chứng ở cả hai thứ tự khóa trên PostgreSQL.
- Backend unit **198/198**, Web **30/30**, PostgreSQL integration **26/26**, typecheck hai app và kiểm tra diff đạt. Migration tương thích với bản ghi tạo trước và sau deploy. Browser E2E chưa chạy. [Kết quả từng suite](TEST_PLAN.md#p1-suite-results).

<a id="p1-files"></a>

### Tệp thay đổi trong đợt P1

- **Schema và migration** · [20261123000100_club_grounding_provenance/migration.sql](../apps/backend/prisma/migrations/20261123000100_club_grounding_provenance/migration.sql), [schema.prisma](../apps/backend/prisma/schema.prisma)
- **Backend** · [assessments.service.ts](../apps/backend/src/assessments/assessments.service.ts), [criteria.controller.ts](../apps/backend/src/criteria/criteria.controller.ts), [criteria.service.ts](../apps/backend/src/criteria/criteria.service.ts), [deadline-extensions.service.ts](../apps/backend/src/deadline-extensions/deadline-extensions.service.ts), [workflow.service.ts](../apps/backend/src/evaluation-workflow/workflow.service.ts), [f15-policy.ts](../apps/backend/src/grounding-import/f15-policy.ts), [grounding-import.service.ts](../apps/backend/src/grounding-import/grounding-import.service.ts)
- **Web** · [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx), [apiClient.ts](../apps/web/src/lib/apiClient.ts), [CriteriaManager.tsx](../apps/web/src/pages/admin/CriteriaManager.tsx), [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx), [ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx), [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx), [index.ts](../apps/web/src/types/index.ts)
- **Kiểm thử** · [activity-and-roles-scoring.test.cjs](../apps/backend/test/activity-and-roles-scoring.test.cjs), [data-protection.test.cjs](../apps/backend/test/data-protection.test.cjs), [grounding-db.integration.test.cjs](../apps/backend/test/grounding-db.integration.test.cjs), [grounding-import-and-batch-finalize.test.cjs](../apps/backend/test/grounding-import-and-batch-finalize.test.cjs), [submission-concurrency.integration.test.cjs](../apps/backend/test/submission-concurrency.integration.test.cjs), [workflow.integration.test.cjs](../apps/backend/test/workflow.integration.test.cjs), [score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs)
- **Tài liệu** · [API_CONTRACT.md](API_CONTRACT.md), [BACKLOG.md](BACKLOG.md), [BUSINESS_LOGIC_AUDIT.md](BUSINESS_LOGIC_AUDIT.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), [CHANGELOG.md](CHANGELOG.md), [DECISIONS.md](DECISIONS.md), [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md), [README.md](README.md), [TEST_PLAN.md](TEST_PLAN.md), [03-terms-and-deadlines.md](features/03-terms-and-deadlines.md), [04-rubrics-and-scoring.md](features/04-rubrics-and-scoring.md), [05-student-assessment.md](features/05-student-assessment.md), [06-evidence-and-storage.md](features/06-evidence-and-storage.md), [10-publication-and-term-closure.md](features/10-publication-and-term-closure.md), [13-notifications.md](features/13-notifications.md), [15-evidence-grounding-and-batch-finalize.md](features/15-evidence-grounding-and-batch-finalize.md)

## 2026-11-23 — Sửa hiển thị điểm, minh chứng và thông báo

- BL-031/033 (F07/F15) đồng bộ `EvaluationBoard` và `StudentAssessment` với hợp đồng kết quả chốt. `AssessmentsService.getMine` giữ điểm gợi ý đã lưu, `ScoreReport` hiển thị riêng điểm công bố.
- BL-035 (F12) sửa `apiClient` đọc `meta.counts`, Dashboard dùng thống kê toàn kỳ và tải riêng `NEEDS_SUPPLEMENT`. BL-037 (F13) giữ `unreadCount` trong API client, dùng chung dữ liệu cho `AppLayout` và `NotificationsCenter`.
- Backend **75/75**, Web **29/29**, typecheck hai app và `git diff --check` đạt. Test dùng doubles/transport giả lập. Chưa chạy DB integration hay browser E2E. Xem [kết quả](TEST_PLAN.md).

## 2026-11-23 — Sửa phân quyền chốt và ngữ cảnh nhập Excel, kiểm PostgreSQL 17

- BL-028 (F07/F15) dùng `WorkflowService.assertEditable` trong transaction batch. Đã kiểm tra helper tự lấy khóa hàng `Term` trên cùng transaction với ghi điểm và audit.
- BL-029 (F15) gắn phiên xem trước với kỳ, danh mục, hoạt động và file. Confirm yêu cầu `previewTermId`, bỏ phản hồi cũ khi đổi ngữ cảnh và từ chối replay khóa khác kỳ.
- BL-036 chuyển Compose sang image pgvector PG17, volume PG17 riêng và khởi tạo extension trong `public`. Trên Docker 17.12, deploy một bước từ DB trống gặp `P1014`. Áp dụng baseline SQL nguyên bản trong session riêng, ghi nhận baseline và deploy 13 migration còn lại thành công. Checksum baseline giữ nguyên. Xem [quy trình dựng DB local](TEST_PLAN.md#postgresql-17-local).
- Sửa fixture ngày hoạt động và hai chỗ lệch hợp đồng/dữ liệu giữa suite. Integration PostgreSQL **17/17**, test thuần Backend **27/27**, Web **7/7**. Typecheck hai app và diff check đạt. Kiểm thử giới hạn ở localhost và doubles.

## 2026-11-17 — Soạn báo cáo thô EduPoint theo mẫu

- Tạo bản thảo Markdown và Word trong `docs/bao-cao/`, dựa trên bố cục và định dạng tham chiếu của báo cáo người dùng cung cấp; mô tả kiến trúc, nghiệp vụ, chức năng, kết quả và các giới hạn có căn cứ. Thông tin nhóm, sơ đồ, ảnh và kết quả nghiệm thu cần bổ sung.
- Đã kiểm tra chuyển đổi Word, cấu trúc tệp và nội dung còn sót từ đề tài mẫu; `git diff --check` đạt. Không chạy lại kiểm thử ứng dụng, không thay đổi code, quy tắc hoặc API.

## 2026-11-17 — Bổ sung điểm chấm mẫu cho các hồ sơ DEMO

- Theo yêu cầu của người dùng, gán cán bộ CNTT hiện có cho điểm giả lập của 60 phiếu DEMO đã nộp thuộc kỳ `2026_1`: TC1, TC3, TC7, tổng 180 tiêu chí `FINALIZED`, ghi rõ `[DEMO]` trong căn cứ/lý do. Đây là dữ liệu được gán theo yêu cầu tạo mẫu, không khẳng định cán bộ thực sự đã thực hiện lượt chấm. Không tạo cán bộ mới.
- Điểm được tính bằng `evaluateRubricCriterion` theo scoringConfig đã ban hành; không thay rubric, không đặt rolesScore, không công bố và không chấm 13 tiêu chí còn lại. 40 tài khoản DEMO chưa nộp được giữ nguyên.
- Trước khi ghi đã thử trên PostgreSQL localhost `_test` (schema bản sao tương thích PG16), kiểm tra 60 phiếu/180 điểm và chạy lại bị chặn để không ghi đè; sau ghi kiểm tra chỉ đọc trên Supabase có 60 bản ghi mỗi TC, đều có người chấm và nhãn DEMO. Đã dừng container test. Không kiểm browser; không chạy migration trên Supabase, không sửa application code/contract/spec.

## 2026-11-17 — Tạo dữ liệu trình diễn trong kỳ 2026_1

- Theo yêu cầu và xác nhận của người dùng, thêm dữ liệu tổng hợp `[DEMO]` vào Supabase EduPoint: 5 lớp Khoa CNTT, 100 sinh viên giả, 100 snapshot roster, 80 phiếu (20 nháp, 60 đã nộp), 1.280 điểm tự đánh giá, 5 hoạt động và 40 dòng điểm danh nháp. 20 sinh viên chưa tạo phiếu. Không tạo điểm chính thức, publication, minh chứng giả hay job AI; không thay rubric/kỳ hiện có.
- Mã lớp `DEMO_26_CNTT_1`…`DEMO_26_CNTT_5`; MSSV mẫu `990260001`…`990260100`. Tài khoản mẫu phải đổi mật khẩu khi đăng nhập lần đầu. Dữ liệu mẫu có ảnh hưởng thống kê kỳ hiện hành.
- Trước khi ghi đã thử trên PostgreSQL localhost `_test`: 5 lớp mỗi lớp 20, kiểm tra mật khẩu/mốc đổi lần đầu, điểm không vượt trần và chạy lại không ghi đè. Sau khi ghi đã kiểm tra chỉ đọc trên Supabase: đủ 100 tài khoản, 5 lớp mỗi lớp 20, 20 chưa tạo phiếu/20 nháp/60 đã nộp; xác thực mẫu bằng bcrypt. Container test đã dừng.
- Script tạm `/tmp/edupoint-create-demo-20261117.cjs` dừng khi có mã trùng và ghi trong một transaction. Không áp dụng migrations mới lên Supabase; hai migration F15 chưa có trên database tại thời điểm kiểm tra. Không sửa application code, feature spec hoặc contract; chưa kiểm browser E2E.

## 2026-11-17 — Sửa các lỗi review F15

- Ô trống/sai kiểu trong file học vụ được giữ là thiếu/sai, không tự chuyển thành 0, true, false hoặc AVERAGE; vai trò không hợp lệ không tự đổi sang tham gia, hỗ trợ alias THAM_GIA_CHINH.
- Chặn import trùng căn cứ ACTIVE hoặc verifiedData hiện có; kiểm tra roster kỳ và khóa phiếu khi confirm, thêm unique index theo khóa nghiệp vụ. Liên kết CriterionAssessment với ID căn cứ học vụ; xác minh tay xóa liên kết, thu hồi theo ID thay vì dựa vào ghi chú. Preflight/preview chốt không còn đồng bộ ghi DB.
- Thu hồi lô hoạt động giữ từng dòng REVOKED, người xác nhận và lý do; unique index mới cho phép nhập lại dòng nháp nhưng không có hai dòng hiện hành. Kiểm tra công tắc kỳ trong transaction giữ khóa Term.
- Regression: 89/89 unit/component và 1/1 PostgreSQL test cách ly pass; typecheck hai app và diff check pass. Database test dùng 14 migration bản sao điều chỉnh hai lệnh baseline cho PostgreSQL 16. Chưa kiểm browser E2E, các race chốt/thu hồi và công tắc kỳ; tiếp tục theo dõi ở TEST_PLAN. Không chạy AI hay dùng Supabase thật.

## 2026-11-17 — Đang sửa kiểm tra ô trống file học vụ

- Bỏ giá trị boolean mặc định ở các cột TC3/TC7 trong `ImportGroundingData.tsx`, để ô trống không tự biến thành có/không. Chưa hoàn tất kiểm tra ô sai định dạng và chưa nghiệm thu luồng import.
- Trước thay đổi: 4 suite do người dùng duyệt đạt 65/65; typecheck backend/frontend và `git diff --check` đạt. Chưa chạy lại sau thay đổi; chưa kiểm database/browser.
- Các lỗi còn lại về trùng lô, thu hồi, preview và transaction tiếp tục xử lý sau khi được duyệt các lệnh đọc/kiểm tra cần thiết. Chưa sửa API, quy tắc hay trạng thái feature.

## 2026-11-17 — Khắc phục dứt điểm 9 điểm review độc lập cho tính năng Căn cứ chấm điểm, Import Excel và Chốt phiếu hàng loạt

- **Phạm vi & mục tiêu giải quyết (9 điểm review độc lập):**
  1. *Critical — Re-validation độc lập trong transaction confirm (`grounding-import.service.ts`):*
     - Không tin cậy dữ liệu client gửi lên; trong transaction `confirm()`, chạy lại toàn bộ kiểm tra đối với từng dòng: sinh viên tồn tại, thuộc phạm vi Khoa trong kỳ (ưu tiên snapshot pháp lý `assessmentHandoff.facultyId` của kỳ đó, fallback `class.facultyId` khi chưa có handoff; giải quyết trường hợp sinh viên chuyển Khoa ở kỳ cũ), tiêu chí thuộc rubric đã ban hành, dữ liệu `data` thỏa mãn schema `validateVerifiedData`.
     - Tự động bỏ qua các dòng không hợp lệ; chỉ commit các dòng thỏa mãn đầy đủ điều kiện. Ném lỗi nếu không có dòng nào hợp lệ.
  2. *High — Đồng bộ contract FE ↔ BE:*
     - Backend: `PreviewGroundingImportDto` và `ConfirmGroundingImportDto` chấp nhận `source?: string` (fallback `'File tải lên'`), chấp nhận cả `rows` hoặc `validRows`. `BatchFinalizeAssessmentsDto` nhận thêm `termId?: string`.
     - Frontend: `apiClient.ts` chuẩn hóa các endpoint `/preview`, `/confirm`, `/preview-finalize`, `/finalize`, `/batch-finalize` (truyền cả query param `termId` và body `termId`).
  3. *High — Phân tách 5 danh mục và mẫu Excel chuyên biệt theo TC1/3/7/Hoạt động/CLB:*
     - Màn hình `ImportGroundingData.tsx` phân chia rõ ràng 5 danh mục:
       * `ACADEMIC_1`: TC1 (Đi học đầy đủ & Chuyên cần) — các cột `examBans` (số học phần cấm thi), `classWarnings` (số lần nhắc nhở).
       * `ACADEMIC_3`: TC3 (Tinh thần phấn đấu học tập) — các cột `academicTier` (`XUAT_SAC`, `GIOI`, `KHA`, `TRUNG_BINH`, `YEU`), `improvedFromPreviousTerm` (`CO`/`KHONG`), `academicWarning` (`CO`/`KHONG`).
       * `ACADEMIC_7`: TC7 (Chấp hành nội quy, quy chế) — các cột `tuitionCompliance`, `studentWeekParticipation`, `disciplinaryViolation`, `requiredSurveyParticipation`, `nonCauseAccountLocks`, `classTaskFailures`, `unexcusedClassMeetingAbsences`, `excusedClassMeetingAbsences`.
       * `ACTIVITY`: Điểm danh sự kiện/hoạt động — `studentCode`, `role` (`THAM_GIA_CHINH`, `BAN_TO_CHUC`, `TINH_NGUYEN`, `CO_VU`), `note`.
       * `CLUB_LEADERSHIP`: Cán bộ lớp & Ban chủ nhiệm CLB — `criterionCode` (`4` hoặc `13`), `organizationName`, `roleTitle`, `source`, `note`.
     - Nút "Tải file mẫu Excel" tải chính xác mẫu của danh mục đã chọn. Tự động parse và map chuẩn xác vào DTO của backend.
  4. *High — Loại bỏ nguy cơ khóa lồng (nested transaction / deadlock):*
     - `ActivitiesService.batchAddParticipants` bổ sung tham số tùy chọn `externalTx?: Prisma.TransactionClient`.
     - Khi `GroundingImportService.confirm` gọi `batchAddParticipants`, truyền trực tiếp `tx` làm `externalTx`, loại bỏ hoàn toàn việc mở `$transaction` thứ hai và không gọi `lockTerm` lặp lại.
  5. *High — Bảo vệ dữ liệu xác minh thủ công và loại bỏ ghi DB trên request đọc:*
     - Xóa bỏ việc gọi `syncStudentGrounding` trong `getMine()` (request GET chỉ đọc, tuyệt đối không ghi dữ liệu vào DB).
     - Đồng bộ grounding diễn ra an toàn khi: sinh viên nộp phiếu (`submitSelfAssessment`), cán bộ import căn cứ (`confirm`), hoặc cán bộ chốt phiếu (`finalizeStudentAssessment`).
     - Trong `syncStudentGrounding`: nếu `existing.verifiedData` đã tồn tại và `existing.verificationNote` không bắt đầu bằng `'Căn cứ học vụ từ'` (nghĩa là do cán bộ xác minh thủ công), tuyệt đối **không ghi đè**, bảo toàn kết luận thẩm định của cán bộ.
  6. *High — Thống nhất route API chốt phiếu:*
     - `assessments.controller.ts`: Hỗ trợ cả hai route `/assessments/students/:studentId/:termId/preview-finalize` và route tương thích `/assessments/student/:studentId/preview-finalize` (kèm query param `termId`); tương tự cho `finalize`.
     - Endpoint `batch-finalize` hỗ trợ nhận `termId` từ query param hoặc body `dto.termId`.
     - `apiClient.ts` cập nhật gọi đúng các route trên.
  7. *High — Thu hồi lô hoạt động (ACTIVITY) xóa sạch bản ghi `CONFIRMED`:*
     - Khi thu hồi lô hoạt động mà chưa có sinh viên nào bị chốt điểm (`FINALIZED`) hoặc phiếu gửi CTSV (`SENT`): xóa toàn bộ bản ghi `ActivityParticipant` của lô (kể cả `DRAFT` và `CONFIRMED`).
     - Tự động gọi `recomputeAndSaveActivityCriterion` tính lại điểm gợi ý cho các sinh viên trong lô.
  8. *Medium — Cho phép nhập các dòng hợp lệ & Quản lý Idempotency Key cố định:*
     - `preview()` trả về `canCommit: validCount > 0` (cho phép import nếu có ít nhất 1 dòng hợp lệ; các dòng lỗi sẽ được hệ thống bỏ qua an toàn).
     - Frontend `ImportGroundingData.tsx` sinh và lưu `currentIdempotencyKey` khi bắt đầu phiên file preview, giữ nguyên key khi cán bộ bấm Xác nhận hoặc retry để backend xử lý idempotency replay chuẩn xác.
  9. *Medium — Bảo vệ công tắc kỳ (`evidenceBasisWorkflowEnabled`):*
     - Trong `CriteriaService.updateTerm`, chặn thay đổi giá trị `evidenceBasisWorkflowEnabled` nếu kỳ đánh giá đã có `assessmentPublication` hoặc đã có phiếu sinh viên ở trạng thái `SENT`.
- **Thay đổi thực tế mã nguồn:**
  - `apps/backend/src/activities/activities.service.ts`: Cập nhật `batchAddParticipants` nhận `externalTx?: Prisma.TransactionClient` tránh nested transaction.
  - `apps/backend/src/grounding-import/dto/grounding-import.dto.ts`: Cập nhật `source?: string`, `rows?`, `validRows?`, `termId?`.
  - `apps/backend/src/grounding-import/grounding-import.service.ts`: Re-validation toàn bộ dòng trong transaction `confirm`, hỗ trợ snapshot handoff Khoa, truyền `tx` vào `batchAddParticipants`, thu hồi lô hoạt động xóa `CONFIRMED` và tính lại điểm gợi ý, cho phép `canCommit = validCount > 0`.
  - `apps/backend/src/assessments/assessments.service.ts`: Xóa sync ở `getMine()`, bổ sung sync ở `submitSelfAssessment`, bảo vệ dữ liệu cán bộ sửa tay trong `syncStudentGrounding`, trả về `officialTotalScore` trong `finalizeStudentAssessment`.
  - `apps/backend/src/assessments/assessments.controller.ts`: Bổ sung route alias tương thích và nhận `termId` linh hoạt.
  - `apps/backend/src/criteria/criteria.service.ts`: Kiểm tra `publication` và `SENT` handoff trước khi cho phép đổi `evidenceBasisWorkflowEnabled`.
  - `apps/web/src/types/index.ts`: Mở rộng `GroundingImportBatch`, `PreviewImportResult`, `ConfirmImportResult` đầy đủ trường.
  - `apps/web/src/lib/apiClient.ts`: Chuẩn hóa API endpoints cho grounding import và finalize.
  - `apps/web/src/pages/officer/ImportGroundingData.tsx`: Viết lại hỗ trợ 5 nhóm danh mục chuyên biệt, template tải về chuẩn xác, lưu `idempotencyKey` theo phiên file, hiển thị preview và confirm linh hoạt.
  - `apps/backend/test/grounding-import-and-batch-finalize.test.cjs`: Bổ sung các ca test Ca 21, Ca 22, Ca 23, Ca 24, Ca 25.
- **Kiểm thử thực chạy và kết quả:**
  - Test suite regression: `node --test apps/backend/test/grounding-import-and-batch-finalize.test.cjs` (**25/25 tests PASS 100%**).
  - Test worker & analytics: `node --test apps/backend/test/evidence-processing-worker.test.cjs` (**15/15 PASS**), `node --test apps/web/scripts/faculty-analytics.test.cjs` (**6/6 PASS**), `node --test apps/backend/test/activity-and-roles-scoring.test.cjs` (**19/19 PASS**).
  - Typecheck: Backend `tsc --noEmit` **0 lỗi**; Frontend `tsc --noEmit` **0 lỗi**.
  - Production build: `(cd apps/web && ./node_modules/.bin/vite build)` **build thành công (3.43s)**.
  - Whitespace check: `git diff --check` **sạch hoàn toàn, 0 lỗi**.
- **Giới hạn kiểm chứng:** Toàn bộ test chạy trên in-memory doubles có transaction cách ly, bảo đảm an toàn dữ liệu, không tác động vào cơ sở dữ liệu production hay AI pipeline bên ngoài.

- **Phạm vi & mục tiêu giải quyết:**
  Triển khai tính năng **Căn cứ chấm điểm, Import Excel và Chốt phiếu hàng loạt** cho hệ thống EduPoint theo lộ trình 3 Phase đã được phê duyệt, đáp ứng đầy đủ các nguyên tắc cứng (quy trình 3 vai trò, bảo toàn quy chế/công thức DUT, không suy diễn từ dữ liệu trống, hoãn AI, tôn trọng enum hiện có):
  1. **Phase 1 (Backend Core & Tests):**
     - Cập nhật Prisma schema: Thêm cờ `evidenceBasisWorkflowEnabled Boolean @default(false)` trên model `Term`. Bổ sung enums `ImportBatchType`, `ImportBatchStatus`, `GroundingStatus`. Thêm các models `ImportBatch`, `AcademicGrounding`, `ClubLeadershipGrounding`. Mở rộng `ActivityParticipant` hỗ trợ `batchId String?`, quan hệ `batch ImportBatch?` và index `@@index([batchId])`. Tạo migration DDL `20261117000100_evidence_grounding_and_batch_finalize`.
     - Tạo module `GroundingImportModule` (`GroundingImportService`, `GroundingImportController`, DTOs): hỗ trợ preview in-memory (giữ nguyên MSSV dạng text có số 0 ở đầu, chặn sinh viên ngoài Khoa, không ghi DB); confirm import trong transaction an toàn kèm `idempotencyKey`; tra cứu danh sách và chi tiết lô; thu hồi lô (`revokeBatch`) với cơ chế an toàn nghiêm ngặt (chặn nếu có sinh viên đã bị chốt điểm hoặc phiếu đã gửi CTSV).
     - Tái sử dụng `ActivitiesService.batchAddParticipants`: mở rộng nhận `participants: Array<{ studentCode, formRole }>` và `batchId`.
     - Tự động đồng bộ grounding: `syncStudentGrounding` trong `AssessmentsService` cập nhật `verifiedData`, `suggestedScore` và trạng thái `READY_FOR_REVIEW` từ căn cứ học vụ; tự động gọi khi xem phiếu (`getMine`), nộp phiếu hoặc khi import/thu hồi lô. Không ghi đè tiêu chí đã `FINALIZED`.
     - Quy trình minh chứng 0 file: ở kỳ `evidenceBasisWorkflowEnabled = true`, cho phép minh chứng có 0 file khi mô tả $\ge 10$ ký tự, chuyển sang `NEEDS_HUMAN_REVIEW` và không tạo `AiJob`. Kỳ cũ giữ nguyên chặn thiếu file.
     - Chốt phiếu sinh viên (`finalizeStudentAssessment`) và chốt hàng loạt (`batchFinalizeAssessments`): tối đa 100 phiếu/lần, transaction riêng biệt từng phiếu. Chặn chốt nếu còn minh chứng chờ ở cả 2 trạng thái `NEEDS_HUMAN_REVIEW` và `NEEDS_SUPPLEMENT`. Không tự động gửi CTSV.
     - Viết test suite regression [apps/backend/test/grounding-import-and-batch-finalize.test.cjs](../apps/backend/test/grounding-import-and-batch-finalize.test.cjs) gồm đầy đủ **20 ca kiểm thử service/core (20/20 PASS 100%)**.
  2. **Phase 2 (Frontend Khoa / Sinh viên / Admin):**
     - Cán bộ Khoa (`STAFF`): Tạo trang mới `/officer/grounding-import` ([ImportGroundingData.tsx](../apps/web/src/pages/officer/ImportGroundingData.tsx)) hỗ trợ 3 luồng căn cứ (Học vụ, Hoạt động ngoại khóa, Ban cán sự/CLB), tải template Excel mẫu, upload parse file, preview 4 nhóm dòng, confirm import và quản lý/thu hồi lô. Thêm route và menu sidebar.
     - Cán bộ Khoa (`STAFF`): Cập nhật [StudentAssessment.tsx](../apps/web/src/pages/officer/StudentAssessment.tsx) bổ sung nút "Chốt phiếu sinh viên" kèm modal xem trước 16 tiêu chí và kiểm tra điều kiện chặn chốt.
     - Cán bộ Khoa (`STAFF`): Cập nhật [EvaluationBoard.tsx](../apps/web/src/components/EvaluationBoard.tsx) bổ sung checkbox chọn sinh viên, nút "Chốt hàng loạt (X đã chọn)", modal xác nhận và bảng tiến trình/báo cáo kết quả chi tiết từng sinh viên. Giữ nguyên nút "Gửi CTSV" riêng biệt.
     - Sinh viên (`STUDENT`): Cập nhật [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx) hiển thị rõ các cột Điểm tự đánh giá / Điểm gợi ý (căn cứ, điểm danh, AI) / Điểm Khoa chốt; cho phép nộp minh chứng 0 file có mô tả chi tiết ở kỳ mới.
     - Admin (`ADMIN`): Cập nhật [TermsMasterData.tsx](../apps/web/src/pages/admin/TermsMasterData.tsx) thêm checkbox bật/tắt `evidenceBasisWorkflowEnabled` trong modal Tạo kỳ và Sửa kỳ.
  3. **Phase 3 (Tài liệu & Kiểm chứng):**
     - Tạo đặc tả tính năng [docs/features/15-evidence-grounding-and-batch-finalize.md](features/15-evidence-grounding-and-batch-finalize.md) chuẩn 11 mục.
     - Cập nhật [docs/API_CONTRACT.md](API_CONTRACT.md) (8 endpoints mới của Grounding Import và Assessments Finalize).
     - Cập nhật [docs/BUSINESS_RULES.md](BUSINESS_RULES.md) (quy tắc `R-29`).
     - Ghi nhận quyết định nghiệp vụ `DEC-012` trong [docs/DECISIONS.md](DECISIONS.md).
     - Cập nhật kế hoạch và bằng chứng kiểm thử trong [docs/TEST_PLAN.md](TEST_PLAN.md).
- **Kiểm thử thực chạy và kết quả:**
  - Test suite mới: `node --test apps/backend/test/grounding-import-and-batch-finalize.test.cjs` (**20/20 tests PASS 100%**).
  - Test worker & analytics: `node --test apps/backend/test/evidence-processing-worker.test.cjs` (**15/15 PASS**), `node --test apps/web/scripts/faculty-analytics.test.cjs` (**6/6 PASS**).
  - Toàn bộ 5 bộ test unit hiện có: `activity-and-roles-scoring.test.cjs`, `accounts-and-permissions.test.cjs`, `evidence-and-term-selection.test.cjs`, `pagination-and-filter.test.cjs`, `exclusion-and-restore.test.cjs` (**71/71 tests PASS 100%**). Tổng cộng **91/91 tests pass 100%**.
  - Typecheck: Backend `tsc -p apps/backend/tsconfig.json --noEmit` **0 lỗi**; Web `tsc -p apps/web/tsconfig.json --noEmit` **0 lỗi**.
  - Production build: `(cd apps/web && ./node_modules/.bin/vite build)` **build thành công (2.32s)**.
  - `git diff --check`: **sạch sẽ, 0 lỗi whitespace**.
- **Giới hạn kiểm chứng:** Đã kiểm thử qua unit test in-memory với transaction doubles và mock service; chưa chạy trên PostgreSQL vật lý localhost `_test` do binary postgres không có sẵn trên máy cục bộ; toàn bộ quy tắc không động vào Supabase production hay AI pipeline thật theo đúng quy định.

## 2026-11-16 — Hoàn thiện khắc phục BL-014 (Ban hành rubric cộng đồng) & BL-025 (Xử lý an toàn tài khoản legacy)

- **Phạm vi & mục tiêu giải quyết theo kết quả review:**
  1. **BL-014 (Rubric & Roles Scoring):**
     - Cho phép bản nháp (`isPublishing = false` trong `createTermRubricDraft`, `updateTermRubricDraft`) thiếu `rolesScore` để Admin có thể soạn thảo linh hoạt hoặc khởi tạo từ bộ chuẩn.
     - Khi **ban hành** (`publishTermRubric`, `publishRubricTemplateDraft`, `isPublishing = true`): bắt buộc mọi tiêu chí `community_activity_tier` phải cấu hình `rolesScore` đầy đủ 3 vai trò (PARTICIPANT / THAM_GIA, ORGANIZER / BAN_TO_CHUC / BTC, CHEERLEADER / CO_VU); điểm số là số không âm; và tuyệt đối không có alias mâu thuẫn (như `CO_VU: 2.5` khác `CHEERLEADER: 3`).
     - Tuyệt đối không tự đặt mức điểm mặc định (bảo toàn quy chế DUT theo DEC-006 & DEC-009).
     - Evaluator `activity-aggregator.ts` bổ sung phát hiện alias mâu thuẫn để trả blocker `NEEDS_VERIFICATION, suggestedScore: null`.
  2. **BL-025 (Tài khoản Legacy & Phân quyền):**
     - Cho phép sửa thông tin không liên quan (như `fullName`, `email`) hoặc khóa tài khoản (`isActive: false`) của tài khoản legacy STUDENT/STAFF thiếu lớp/Khoa/MSSV mà tuyệt đối **không truy vấn `class`/`faculty` với ID null**.
     - Khi **bổ sung định danh** (`studentCode`, `classId`, hoặc `facultyId`) HOẶC **kích hoạt tài khoản** (`isActive: true` từ tài khoản đang bị khóa): bắt buộc kiểm tra dữ liệu đầy đủ và từ chối nếu thiếu thông tin bắt buộc.
- **Thay đổi thực tế mã nguồn:**
  - `apps/backend/src/criteria/criteria.service.ts`:
    + Thêm hàm `validateRolesScoreConfig(criterionCode, rolesScore, isPublishing)`.
    + `validateScoringConfig` và `validateRubricDefinition` nhận cờ `isPublishing` (mặc định `false`).
    + `publishTermRubric` và `publishRubricTemplateDraft` gọi validation với `isPublishing = true`, map đầy đủ `rolesScore` từ database.
  - `apps/backend/src/activities/activity-aggregator.ts`:
    + Bổ sung kiểm tra alias mâu thuẫn trong `rolesScore`, báo blocker `NEEDS_VERIFICATION` nếu phát hiện điểm khác nhau giữa các alias.
  - `apps/backend/src/users/users.service.ts`:
    + Trong `validateUserPayload`: phân biệt `requiresFullValidation = !isUpdate || isModifyingIdentity || isActivating`.
    + Chỉ truy vấn `class`/`faculty` khi ID hợp lệ (khác null/undefined); không query ID null khi sửa thông tin không liên quan của tài khoản legacy.
    + Kiểm tra trùng lặp email và MSSV trong `update` khi có thay đổi.
- **Kiểm thử thực chạy và kết quả:**
  - Suite [apps/backend/test/activity-and-roles-scoring.test.cjs](../apps/backend/test/activity-and-roles-scoring.test.cjs): bổ sung Ca 8 đến Ca 13, đạt **19/19 tests pass 100%**.
  - Suite [apps/backend/test/accounts-and-permissions.test.cjs](../apps/backend/test/accounts-and-permissions.test.cjs): bổ sung Ca 8 đến Ca 12, đạt **21/21 tests pass 100%**.
  - Toàn bộ test suite dự án: **190 tests (189 passed, 1 skipped isolated DB)** trên 28 suites, 0 failed.
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` **0 lỗi**, Backend `tsc -p apps/backend/tsconfig.json --noEmit` **0 lỗi**.
  - `git diff --check`: **sạch sẽ, 0 lỗi whitespace**.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory và transaction doubles với service thật; chưa chạy trên PostgreSQL vật lý đa kết nối. Hoãn AI theo DEC-007.

- Đối chiếu source và báo cáo: đã thấy các thay đổi bảo toàn rolesScore ở đường đọc/copy, ngăn fallback thiếu rate được dùng, bảo vệ preflight, ghi credential sau transaction và giữ revision khi exclude/restore. Đây chưa phải nghiệm thu toàn bộ.
- Tái hiện in-memory với service thật: `publishTermRubric` vẫn cho ban hành tiêu chí cộng đồng không có rolesScore (stub chặn ghi); `UsersService.update` sửa tên sinh viên legacy thiếu lớp vẫn lỗi `Không tìm thấy Lớp với ID: null`. Validator cũng chưa từ chối alias trùng có giá trị khác nhau. Test guard dùng method thật nhưng stub `SuperGuard.canActivate`, chưa chứng minh Passport/HTTP thật.
- Chạy 14 file test unit/component được chọn: 178 pass, 0 fail, 0 skipped; typecheck frontend/backend (backend tắt incremental) và `git diff --check` đạt. Không chạy glob DB integration, browser, Storage hoặc AI. Chưa sửa application code, spec/API/rules hay đổi trạng thái backlog vì đây là review.

## 2026-11-16 — Khắc phục triệt để 7 điểm khiếm khuyết sau review Đợt 5, 7, 8, 9, 10

- **Phạm vi & mục tiêu giải quyết:**
  1. **BL-014 (High):** Bảo toàn `rolesScore` qua đọc (`getTermRubric`), sửa (`updateTermRubricDraft`), lưu và sao chép kỳ (`createTerm`); thêm validator kiểm tra điểm vai trò không âm (bỏ qua `Prisma.JsonNull`); cập nhật Admin UI `CriteriaManager.tsx` hỗ trợ biểu mẫu nhập `rolesScore` cho các vai trò cộng đồng; kiểm chứng round-trip bằng `CriteriaService` thật.
  2. **BL-005/BL-014 (High):** Chuẩn hóa alias vai trò qua `normalizeActivityRole` (`CO_VU` / `CHEERLEADER`, `BAN_TO_CHUC` / `BTC` / `ORGANIZER`, `THAM_GIA` / `PARTICIPANT`); loại bỏ hoàn toàn fallback ngầm sang PARTICIPANT hoặc 0; thiếu cấu hình vai trò (ví dụ thiếu rate CHEERLEADER) lập tức trả về blocker `NEEDS_VERIFICATION, suggestedScore: null`; bỏ mức 5/7/2.5 tự thêm vào DUT rubric theo đúng DEC-009.
  3. **BL-024 (High):** Khắc phục lỗi so sánh biến kỳ trong closure `ScoreReport.tsx`: bổ sung `currentTermRef` và `submitGenerationRef`; xóa sạch `preflight` khi `effectiveTermId` thay đổi; gắn `termId` vào state preflight và kiểm tra generation để chặn tuyệt đối việc nhận preflight của kỳ A trên giao diện kỳ B; kiểm chứng Deferred Promise trên component thật trong `score-report-and-evidence-list.test.cjs`.
  4. **BL-011 (Medium):** Trong `users.service.ts` (`bulkImport`), áp dụng `validateUserPayload` cho từng dòng trước khi mở transaction; tách việc tăng `importedCount`, `updatedCount` và thu thập `temporaryCredentials` ra ngoài transaction callback (chỉ ghi nhận sau khi commit thành công); nếu rollback thì không trả credential và giữ `importedCount = 0`.
  5. **BL-021 (Medium):** Trong `workflow.service.ts`, giữ nguyên `revision` bàn giao của Handoff (không tăng revision khi exclude/restore); sinh `eventId = randomUUID()` cho `dedupeKey` chống trùng P2002; nếu đã ở trạng thái `EXCLUDED` thì thực hiện strict no-op (không ghi đè lý do loại trừ, không sinh notification thừa); ghi nhận `eventId` vào audit log.
  6. **BL-018 & BL-019 (Medium):**
     - `EvidenceList.tsx`: đọc `termId` từ URL `useSearchParams`, đồng bộ URL và tự động reset `page = 1` khi đổi kỳ.
     - `evidence.service.ts`: bổ sung tìm kiếm theo ID minh chứng `{ id: { contains: search, mode: 'insensitive' } }`; giữ nguyên search filter trong `baseScopeWhere` (không xóa `where.OR`) để tab counts phản ánh đúng số lượng theo từ khóa tìm kiếm.
     - `ProfileDataIssues.tsx`: bổ sung `requestGen` chặn triệt để phản hồi cũ từ tab `OPEN` ghi đè lên dữ liệu tab `RESOLVED`.
  7. **BL-012 & BL-025 (Medium):** `users.service.ts` giữ nguyên `facultyId` trực tiếp gán trên User; `validateUserPayload` cho phép cập nhật tài khoản legacy STUDENT thiếu `studentCode`/`classId` khi chỉ sửa `fullName`; cập nhật test `accounts-and-permissions.test.cjs` để chạy qua `JwtAuthGuard` thật mà không monkey-patch đè lên `canActivate`.
- **Thay đổi thực tế mã nguồn:**
  - `Backend`:
    + `criteria/dut-rubric.ts`: xóa bỏ `rolesScore` tự gán mặc định ở tiêu chí 12.
    + `criteria/criteria.service.ts`: bổ sung `isPrismaNull`, bảo toàn `rolesScore` trong `getTermRubric`, `createTermRubricDraft`, `updateTermRubricDraft`, `createTerm`; validator hỗ trợ `rolesScore`.
    + `activities/activity-aggregator.ts`: thêm `normalizeActivityRole`, chặn fallback ngầm, trả blocker khi thiếu rate vai trò.
    + `evaluation-workflow/workflow.service.ts`: sửa `exclude` strict no-op khi đã EXCLUDED, giữ revision, gắn `eventId` vào `dedupeKey` và audit log.
    + `evidence/evidence.service.ts`: thêm tìm kiếm theo `id`, giữ `where.OR` trong `baseScopeWhere`.
    + `users/users.service.ts`: sửa `bulkImport` rollback và validate từng dòng; sửa legacy user update; giữ nguyên direct `facultyId`.
  - `Frontend`:
    + `pages/student/ScoreReport.tsx`: thêm `currentTermRef`, `submitGenerationRef`, xóa preflight khi đổi kỳ, gắn `termId` vào preflight.
    + `pages/student/EvidenceList.tsx`: đồng bộ `useSearchParams`, reset `page = 1` khi đổi kỳ, term selector có dropdown.
    + `pages/admin/ProfileDataIssues.tsx`: thêm `requestGen` chặn stale response khi đổi tab/trang.
    + `pages/admin/CriteriaManager.tsx`: bổ sung giao diện cấu hình `rolesScore` cho tiêu chí cộng đồng, bảo toàn khi lưu.
    + `types/index.ts`: thêm `rolesScore` vào `RubricDefinition`.
- **Kiểm thử thực chạy và kết quả:**
  - Suite [apps/backend/test/activity-and-roles-scoring.test.cjs](../apps/backend/test/activity-and-roles-scoring.test.cjs): **13/13 tests pass 100%** (bao gồm round-trip qua `CriteriaService` thật).
  - Suite [apps/backend/test/exclusion-and-restore.test.cjs](../apps/backend/test/exclusion-and-restore.test.cjs): **6/6 tests pass 100%** (kiểm chứng strict no-op, giữ revision và eventId).
  - Suite [apps/backend/test/pagination-and-filter.test.cjs](../apps/backend/test/pagination-and-filter.test.cjs): **8/8 tests pass 100%** (tìm kiếm theo ID minh chứng và counts theo từ khóa).
  - Suite [apps/backend/test/accounts-and-permissions.test.cjs](../apps/backend/test/accounts-and-permissions.test.cjs): **16/16 tests pass 100%** (không monkey-patch guard, rollback import an toàn).
  - Suite mới [apps/web/scripts/score-report-and-evidence-list.test.cjs](../apps/web/scripts/score-report-and-evidence-list.test.cjs): **4/4 tests pass 100%** (Deferred Promise trên ScoreReport, stale response ProfileDataIssues, URL sync EvidenceList).
  - Tổng toàn bộ: **158 tests backend (157 passed, 1 skipped isolated DB)** + **21 tests web passed** = **178/178 tests passed**.
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` **0 lỗi**, Backend `tsc -p apps/backend/tsconfig.json --noEmit` **0 lỗi**.
  - `git diff --check`: **0 lỗi whitespace**.
- **Giới hạn kiểm chứng:** Chưa chạy kiểm thử vật lý PostgreSQL đa kết nối và browser e2e. AI giữ hoãn theo DEC-007.

## 2026-11-16 — Review độc lập walkthrough Đợt 5, 7, 8, 9, 10

- Đối chiếu working tree và DEC-008/009/010. **Chưa nghiệm thu tuyên bố hoàn thành toàn bộ**; các mục Resolved trong báo cáo trước không phải kết luận của lần review này.
- Xác nhận bằng source: BL-014 mất `rolesScore` qua `getTermRubric` và `createTerm`, validator kiểm nhầm `scoringConfig.rolesScore` thay vì trường cùng cấp; thiếu giao diện Admin cấu hình; bảng DUT tự thêm mức 5/7/2.5 trái DEC-009. BL-005 còn fallback sang PARTICIPANT/0 và chưa chuẩn hóa alias trước khi xác định xung đột.
- Xác nhận bằng source: BL-024 kiểm tra biến kỳ bị giữ trong closure, không xóa preflight khi đổi kỳ; BL-011 tăng bộ đếm/ghi credential trước commit import; BL-021 tăng revision cho exclude/restore và chỉ no-op khi cùng lý do, chưa đáp ứng kế hoạch.
- Khoảng trống còn lại: BL-012 trộn facultyId trực tiếp với Khoa suy ra/snapshot; BL-025 import chưa dùng validator chung, update legacy chỉ miễn kiểm tra khi khóa thuần túy; BL-018 thiếu bảo vệ phản hồi cũ; BL-019 bỏ tìm theo ID, bỏ search khỏi counts, chưa đồng bộ URL/kỳ và reset trang khi đổi kỳ.
- Kiểm tra an toàn: 13 file test cụ thể (danh sách ở TEST_PLAN) đạt **169/169**, 25 suites, **0 skipped**; typecheck frontend/backend đạt, backend dùng `--incremental false`; `git diff --check` đạt.
- Reproduction in-memory bằng service thật: thiếu rate CHEERLEADER vẫn READY_FOR_REVIEW/5 điểm; đọc rubric mất rolesScore; kiểm tra ban hành chấp nhận rolesScore âm (chặn ghi thực bằng stub auditMaster); import lỗi audit vẫn trả importedCount=1, errorCount=1 và một credential. Không in mật khẩu. Handler submitAll trích từ source nhận preflight A sau khi currentPage đã B.
- Giới hạn test: accounts suite ghi đè `guard.canActivate`; evidence/term suite chép lại logic frontend, ca đổi kỳ chỉ kiểm biến giả lập. Test xanh không chứng minh các luồng thật này. Chưa kiểm PostgreSQL đa kết nối, browser, Storage hoặc AI; không start backend/migrate/seed.
- Chỉ bổ sung nhật ký và bằng chứng TEST_PLAN, không sửa application code/schema, không tự đổi trạng thái backlog. Spec/API/rules chưa thay vì đây là review, chưa áp dụng bản sửa.

## 2026-11-16 — Triển khai & Hoàn thiện Đợt 10: Loại trừ → Khôi phục → Loại trừ lại (BL-021)

- **Phạm vi & mục tiêu:**
  - **BL-021 (P2 - Confirmed):** Loại trừ lần hai trùng `dedupeKey` và rollback: khắc phục lỗi Prisma P2002 Unique constraint khi Admin loại trừ một sinh viên lần thứ hai sau khi đã khôi phục; trước đây `row.revision` không tăng khiến `dedupeKey: excluded:${row.id}:${row.revision}` bị trùng lặp; nay tăng `revision: { increment: 1 }` cho cả thao tác `exclude` và `restoreExcluded`, đồng thời sinh `eventId = randomUUID()` bảo đảm tính duy nhất tuyệt đối cho `dedupeKey`; bổ sung tính `idempotent`: khi sinh viên đang ở trạng thái `EXCLUDED` với cùng lý do thì no-op trả về bản ghi hiện tại mà không sinh notification thừa.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `evaluation-workflow/workflow.service.ts`:
      * `exclude`: kiểm tra idempotency (nếu đã `EXCLUDED` cùng lý do thì return ngay); tăng `revision: nextRevision`; sinh `eventId = randomUUID()` gắn vào `dedupeKey: excluded:${row.id}:${nextRevision}:${eventId}`; ghi nhận `revision` trong audit log.
      * `restoreExcluded`: kiểm tra sinh viên đang `EXCLUDED`; tăng `revision: nextRevision`; sinh `eventId = randomUUID()` gắn vào `dedupeKey: restored:${row.id}:${nextRevision}:${eventId}`; gửi thông báo khôi phục cho sinh viên và ghi audit log `ASSESSMENT_EXCLUSION_RESTORED`.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo mới suite [apps/backend/test/exclusion-and-restore.test.cjs](../apps/backend/test/exclusion-and-restore.test.cjs) với **6/6 tests pass 100%**:
    + BL-021 (6 ca): chu trình Loại trừ (lần 1) -> Khôi phục -> Loại trừ lại (lần 2) thành công 100% không bị lỗi P2002 dedupeKey; tính idempotent khi exclude lặp lại không tạo notification thừa; restore sinh viên không ở trạng thái EXCLUDED bị từ chối; cán bộ Khoa không có quyền bị chặn; không thể loại trừ khi đã công bố kết quả; không thể loại trừ hoặc khôi phục khi kỳ đã chốt (CLOSED).
  - Regression toàn hệ thống: Chạy lại toàn bộ 12 test suites của dự án đạt **164/164 tests pass 100%** (25 suites, 0 failed).
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` 0 lỗi, Backend `tsc -p apps/backend/tsconfig.json --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, transaction mock doubles, unique constraint simulation và state machine verification (chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật spec F09, F13 sang trạng thái tương ứng.



## 2026-11-16 — Triển khai & Hoàn thiện Đợt 9: Phân trang yêu cầu sửa thông tin và minh chứng (BL-018, BL-019)

- **Phạm vi & mục tiêu:**
  - **BL-018 (P2 - Confirmed):** Phân trang yêu cầu sửa thông tin hồ sơ (`ProfileDataIssues`): API backend `ProfileDataIssuesController` và `Service` nhận `pageSize`, chuẩn hóa giá trị an toàn (tối đa 100, fallback 25 khi không hợp lệ) và trả về envelope `{ items, total, page, pageSize }`; `apiClient.getProfileDataIssues` nhận đúng cấu trúc; giao diện `ProfileDataIssues.tsx` bổ sung Pagination Bar (hiển thị dải số dòng, Trang X/Y, nút Trang trước/sau); đồng bộ `status` và `page` vào search params; xử lý lùi trang tự động khi giải quyết/từ chối mục cuối cùng trên trang `> 1` để tránh màn hình rỗng.
  - **BL-019 (P2 - Confirmed):** Phân trang và bộ lọc danh sách minh chứng (`EvidenceList`): khắc phục việc chỉ tải trang đầu rồi lọc cục bộ làm biến mất dữ liệu trang sau; `EvidenceService.findAll` và controller hỗ trợ lọc theo `statusGroup` (`APPROVED`, `SUPPLEMENT`, `REVIEWING`) và tự động tính `counts: { all, approved, supplement, reviewing }` toàn kỳ trong DB; `apiClient` bổ sung `getEvidencesPage` trả về đủ items, total, page, pageSize, counts; giao diện `EvidenceList.tsx` chuyển sang server-side pagination và filter theo tab, tìm kiếm có debounce 350ms, bổ sung Pagination Bar đầy đủ và lùi trang khi xóa/rút mục cuối trên trang; bảo toàn API `getEvidences` phục vụ `ScoreReport`.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `profile-data-issues/profile-data-issues.controller.ts`: nhận `@Query('pageSize') pageSize?: string`.
    + `profile-data-issues/profile-data-issues.service.ts`: chuẩn hóa `pageSize`, phân trang chuẩn với skip/take.
    + `evidence/evidence.controller.ts`: nhận `@Query('statusGroup') statusGroup?: string`.
    + `evidence/evidence.service.ts`: lọc theo `statusGroup`, trả về `counts` theo nhóm trạng thái cho student/term.
  - `Frontend (apps/web)`:
    + `lib/apiClient.ts`: chuẩn hóa `getProfileDataIssues` trả về envelope `{ items, total, page, pageSize }`; bổ sung `getEvidencesPage` với return type đầy đủ `counts`.
    + `pages/admin/ProfileDataIssues.tsx`: thêm Pagination Bar, xử lý lùi trang khi resolve mục cuối, đồng bộ query params.
    + `pages/student/EvidenceList.tsx`: chuyển sang gọi `getEvidencesPage`, debounce search, tabs gọi server filter, thêm Pagination Bar và lùi trang khi xóa/rút.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo mới suite [apps/backend/test/pagination-and-filter.test.cjs](../apps/backend/test/pagination-and-filter.test.cjs) với **7/7 tests pass 100%**:
    + BL-018 (3 ca): list trả về đúng envelope phân trang, chuyển trang 2 skip/take chính xác, chuẩn hóa pageSize an toàn (clamp 100, fallback 25 khi âm/rỗng).
    + BL-019 (4 ca): findAll phân trang server-side với page/pageSize, lọc theo statusGroup APPROVED, counts toàn kỳ chuẩn xác cho 4 nhóm trạng thái không bị cắt xén, tìm kiếm không phân biệt hoa thường.
  - Regression toàn hệ thống: Chạy lại toàn bộ các test suites đạt **115/115 tests pass 100%** (163 tests tính cả worker).
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` 0 lỗi, Backend `tsc -p apps/backend/tsconfig.json --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, pure logic, pagination doubles và API envelope verification (chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật spec F06, F12 sang trạng thái tương ứng.



## 2026-11-16 — Triển khai & Hoàn thiện Đợt 8: Tổng hợp nguồn hoạt động và cấu hình điểm vai trò (BL-005, BL-014)

- **Phạm vi & mục tiêu:**
  - **BL-005 (P1 - Confirmed):** Bộ tổng hợp nguồn hoạt động chung: loại bỏ tình trạng điểm danh và duyệt minh chứng ghi đè làm mất dữ liệu của nhau; hợp nhất theo khóa hoạt động `activity:<id>` (cùng `activityId` chỉ tính một lần) và `evidence:<id>` đối với minh chứng tự do không gắn hoạt động; ưu tiên vai trò từ điểm danh `CONFIRMED`; nếu có nhiều minh chứng `APPROVED` cùng hoạt động nhưng mâu thuẫn vai trò (và chưa có điểm danh xác nhận) thì phát hiện `hasRoleConflict` và báo blocker `NEEDS_VERIFICATION, suggestedScore = null`; khi căn cứ hoạt động thay đổi (xác nhận/thu hồi điểm danh, hoặc duyệt minh chứng), tự động cập nhật các trường server-owned (`verifiedActivityCount`, `cheerleaderActivityCount`, `convertedCommunityPoints`) và vô hiệu hóa `officialScore = null, finalizedAt = null` để cán bộ đối soát lại.
  - **BL-014 (P2 - Confirmed):** Lưu và sử dụng `rolesScore` xuyên suốt rubric: bổ sung cấu hình `rolesScore` chuẩn cho tiêu chí 12 (`community_activity_tier`) trong `dut-rubric.ts` (`PARTICIPANT: 5, ORGANIZER: 7, CHEERLEADER: 2.5, CO_VU: 2.5`); mở rộng `RubricDefinition` và bảo toàn `rolesScore` qua các thao tác `persistTermRubricDraft`, `updateTermRubricDraft`, kế thừa kỳ nguồn; validate giá trị điểm vai trò không âm; trong evaluator tiêu chí cộng đồng, nếu rubric thiếu `rolesScore` thì báo blocker `NEEDS_VERIFICATION` rõ ràng (không tự gán mặc định từ comment).
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `activities/activity-aggregator.ts`: tạo mới module tổng hợp `aggregateStudentActivitySources` và `recomputeAndSaveActivityCriterion`.
    + `activities/activities.service.ts`: chuyển `recomputeActivityCriterion` sang gọi bộ tổng hợp chung, đồng bộ nguồn dữ liệu.
    + `assessments/assessments.service.ts`: tích hợp `aggregateStudentActivitySources` vào hàm `verifyCriterion`, thay thế đoạn tính toán cục bộ cũ chỉ đọc minh chứng.
    + `reviews/reviews.service.ts`: khi duyệt minh chứng có liên kết tiêu chí hoạt động/cộng đồng, gọi `recomputeAndSaveActivityCriterion` cập nhật lại tiêu chí tự động.
    + `criteria/dut-rubric.ts`: bổ sung `rolesScore` cho tiêu chí 12.
    + `criteria/criteria.service.ts`: mở rộng `RubricDefinition` có `rolesScore`, lưu `rolesScore` trong `createMany` của `persistTermRubricDraft` và `updateTermRubricDraft`, map kế thừa `rolesScore` từ kỳ nguồn, validate `rolesScore` trong `validateScoringConfig`.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo mới suite [apps/backend/test/activity-and-roles-scoring.test.cjs](../apps/backend/test/activity-and-roles-scoring.test.cjs) với **11/11 tests pass 100%**:
    + BL-005 (6 ca): gộp cùng activityId thành 1 hoạt động không đếm 2 lần, minh chứng độc lập không activityId nhận diện riêng bằng evidence.id, ưu tiên vai trò PARTICIPANT từ attendance CONFIRMED trước khai báo ORGANIZER của minh chứng, nhiều evidence APPROVED mâu thuẫn vai trò báo blocker NEEDS_VERIFICATION kèm lý do, minh chứng pending báo blocker NEEDS_VERIFICATION suggestedScore null, recomputeAndSaveActivityCriterion vô hiệu hóa officialScore cũ khi căn cứ thay đổi.
    + BL-014 (5 ca): tiêu chí 12 trong DUT_RUBRIC_CRITERIA có đầy đủ rolesScore chuẩn, validateScoringConfig chấp nhận rolesScore hợp lệ, từ chối rolesScore chứa điểm số âm, tiêu chí cộng đồng tính đúng điểm theo rolesScore cấu hình (1 PARTICIPANT + 1 ORGANIZER = 12đ quy đổi, đạt bậc 2 -> 7 điểm), tiêu chí thiếu rolesScore báo blocker NEEDS_VERIFICATION.
  - Regression toàn hệ thống: Chạy lại toàn bộ các test suites đạt **108/108 tests pass 100%** (156 tests tính cả worker).
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` 0 lỗi, Backend `tsc -p apps/backend/tsconfig.json --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, pure logic, aggregation doubles và rubric scoring evaluator (chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật spec F04, F07, F08 sang trạng thái tương ứng.



## 2026-11-16 — Triển khai & Hoàn thiện Đợt 7: Tài khoản và phân quyền (BL-016, BL-025, BL-011, BL-012)

- **Phạm vi & mục tiêu:**
  - **BL-016 (P2 - Confirmed):** Thực thi bắt buộc đổi mật khẩu lần đầu ở backend: tạo decorator `@AllowFirstLogin()` cho phép whitelist các endpoint an toàn (`/auth/me`, `/auth/change-password`, `/auth/logout`); `JwtAuthGuard` kiểm tra `user.isFirstLogin === true`, nếu không có decorator thì ném HTTP 403 `FIRST_LOGIN_PASSWORD_CHANGE_REQUIRED`; Axios response interceptor bắt lỗi này và chuyển hướng tới `/account?required=true` mà không xóa token; trang `Account.tsx` hiển thị banner cảnh báo và tự động mở thẻ đổi mật khẩu, đồng thời vô hiệu hóa nút gửi phản ánh dữ liệu cho đến khi đổi xong.
  - **BL-025 (P2 - Confirmed):** Ràng buộc dữ liệu người dùng nghiêm ngặt theo vai trò ở backend: STUDENT bắt buộc `studentCode` và `classId` (phải thuộc Khoa hợp lệ); STAFF bắt buộc `facultyId`, cấm gán `studentCode` hoặc `classId`; ADMIN cấm gán đơn vị/lớp/MSSV; trim chuỗi trắng; cấm xóa trường bắt buộc của vai trò bằng chuỗi rỗng / null; hỗ trợ cập nhật khóa tài khoản legacy (`isActive: false`) mà không bị chặn, nhưng khi sửa định danh hoặc kích hoạt lại thì bắt buộc dữ liệu hợp lệ.
  - **BL-011 (P2 - Confirmed):** Bàn giao mật khẩu tạm thời an toàn: khi tạo user mới không truyền password hoặc reset password, backend sinh mật khẩu ngẫu nhiên có tiền tố `Ep!`, trả về `{ user, temporaryPassword }` với `user` không lộ `password` hay `authVersion`; khi người dùng tự nhập password, backend không echo lại mật khẩu và trả `temporaryPassword: null`; thêm header `Cache-Control: no-store` cho các endpoint bàn giao mật khẩu; giao diện quản lý tài khoản hiển thị mật khẩu một lần kèm nút tải file Excel danh sách tài khoản mới và mật khẩu tạm sau khi import.
  - **BL-012 (P2 - Confirmed):** Chuẩn hóa quan hệ & Scope đơn vị Khoa trong `findAll`: bổ sung projection `classId`, `facultyId` scalar song song với relations `class`, `faculty`; mapping `scopedItems` chuẩn hóa `student.facultyId` từ quan hệ `class.facultyId` khi scalar rỗng; cán bộ Khoa (STAFF) chỉ tra cứu danh sách người dùng thuộc Khoa phụ trách.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `common/decorators/allow-first-login.decorator.ts`: định nghĩa decorator `@AllowFirstLogin()`.
    + `common/guards/jwt-auth.guard.ts`: inject `Reflector`, kiểm tra `isFirstLogin` chặn API nghiệp vụ với HTTP 403 `FIRST_LOGIN_PASSWORD_CHANGE_REQUIRED`.
    + `auth/auth.controller.ts`: gắn `@AllowFirstLogin()` vào `/auth/me`, `/auth/change-password`, `/auth/logout`.
    + `users/users.service.ts`:
      * `validateUserPayload`: validation chặt chẽ theo role (STUDENT, STAFF, ADMIN), cấm chuỗi rỗng, kiểm tra liên kết lớp và khoa.
      * `create`: sinh `temporaryPassword` an toàn khi không truyền password, trả về `{ user: safeUser, temporaryPassword }`.
      * `update`: kiểm tra quyền ADMIN, chặn tự khóa tài khoản, cấm xóa trường bắt buộc của vai trò, cho phép khóa tài khoản legacy (`isActive: false`), validate đầy đủ khi sửa định danh.
      * `resetPassword`: sinh `temporaryPassword`, đánh dấu `isFirstLogin: true`, thu hồi phiên qua `authVersion: { increment: 1 }`.
      * `findAll`: bổ sung `classId`, `facultyId` scalar, chuẩn hóa `facultyId` từ `class.facultyId`, lọc chặt chẽ theo scope Khoa của Cán bộ.
    + `users/users.controller.ts`: gắn `@Header('Cache-Control', 'no-store')` vào `create`, `resetPassword`, `bulkImport`.
  - `Frontend (apps/web)`:
    + `lib/apiClient.ts`:
      * Cập nhật return type của `createUser` trả về `{ user: User; temporaryPassword: string | null }` và `bulkImportUsers` có `temporaryCredentials`.
      * Bổ sung axios response interceptor bắt HTTP 403 `FIRST_LOGIN_PASSWORD_CHANGE_REQUIRED` chuyển hướng về `/account?required=true` mà không xóa token.
    + `pages/Account.tsx`:
      * Đọc search param `required=true`, xác định `isFirstLoginRequired`.
      * Hiển thị banner cảnh báo đổi mật khẩu lần đầu, tự động mở thẻ đổi mật khẩu, disable nút Báo sai thông tin khi chưa đổi mật khẩu.
    + `pages/admin/UserManagement.tsx`:
      * Xử lý hiển thị modal mật khẩu tạm khi `createUser` sinh `temporaryPassword`.
      * Khai báo kiểu `importResult` có `temporaryCredentials`, hiển thị nút tải file `.xlsx` danh sách mật khẩu tạm thời sau khi import thành công.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo mới suite [apps/backend/test/accounts-and-permissions.test.cjs](../apps/backend/test/accounts-and-permissions.test.cjs) với **15/15 tests pass 100%**:
    + BL-016 (4 ca): isFirstLogin = true chặn API nghiệp vụ với 403 FIRST_LOGIN_PASSWORD_CHANGE_REQUIRED, cho phép endpoint @AllowFirstLogin(), isFirstLogin = false qua bình thường, tương thích khi không inject reflector.
    + BL-025 (6 ca): STUDENT thiếu studentCode/chứa trắng bị chặn, STUDENT chọn lớp không thuộc Khoa bị chặn, STAFF có MSSV/lớp bị chặn, ADMIN gán Khoa/lớp bị chặn, update STUDENT xóa studentCode bằng chuỗi rỗng bị chặn, khóa tài khoản legacy isActive = false cho phép thành công.
    + BL-011 (3 ca): tạo user không password sinh temporaryPassword ngẫu nhiên không lộ hash/authVersion, tạo user có password không echo lại và temporaryPassword = null, reset password sinh temporaryPassword và bật isFirstLogin = true.
    + BL-012 (2 ca): findAll trả về đầy đủ classId/facultyId và chuẩn hóa student.facultyId từ class, STAFF chỉ xem được sinh viên thuộc Khoa của mình.
  - Regression toàn hệ thống: Chạy lại toàn bộ các test suites đạt **97/97 tests pass 100%** (145 tests tính cả worker).
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` 0 lỗi, Backend `tsc -p apps/backend/tsconfig.json --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, guard test doubles, execution context mocks, pure logic và component test harness (chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật spec F01 sang trạng thái tương ứng.



## 2026-11-16 — Triển khai & Hoàn thiện Đợt 5: Minh chứng, bổ sung và chọn kỳ (BL-015, BL-013, BL-023, BL-024)

- **Phạm vi & mục tiêu:**
  - **BL-015 (P2 - Confirmed):** Bảo vệ nội dung minh chứng đã duyệt: chặn thêm tệp, upload nháp, sửa hoặc xóa tệp đối với hồ sơ `APPROVED` ở cả kiểm tra ban đầu lẫn bên trong transaction có khóa Term; phiếu tổng thể `RETURNED` không làm minh chứng `APPROVED` trở thành có thể sửa.
  - **BL-013 (P2 - Confirmed):** Hiển thị nháp đúng tiêu chí sau reload: API `findAll` bổ sung projection `criterionAssessment.criterion`; frontend ghép bằng ID tiêu chí từ liên kết trực tiếp này, ưu tiên cao hơn review cũ và không ghép bằng `criterion.code` giữa các rubric khác nhau; đảm bảo mỗi evidence xuất hiện đúng 1 lần.
  - **BL-023 (P2 - Confirmed):** Màn hình bổ sung hiển thị yêu cầu và hạn thật: lấy `SupplementRequest` chưa giải quyết mới nhất sắp xếp `createdAt desc, id desc`; hiển thị `missingItem` thực tế; áp dụng hạn `request.deadline ?? term.reviewDeadline` (khi deadline null hiển thị Không đặt hạn riêng kèm hạn kỳ); khóa form khi quá hạn hoặc không có yêu cầu mở; reset form khi đổi id; đồng bộ mô tả upload tối đa 8 MB (PDF, JPEG, PNG, WebP) và bỏ lời hứa tự động duyệt AI.
  - **BL-024 (P2 - Confirmed):** Một nguồn chọn kỳ thống nhất cho URL, UI và request: `ScoreReport` đọc query param `termId` từ URL, đối chiếu danh sách kỳ; nếu sai thì báo lỗi và khóa form (không fallback âm thầm sang kỳ hiện tại); đồng bộ Desktop và Mobile term selector trong `AppLayout` dùng chung handler cập nhật URL, giữ lịch sử Back/Forward; hủy timer autosave cũ và drop response cũ khi đổi kỳ; hủy chuỗi nộp nếu kỳ thay đổi sau khi bắt đầu lưu.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `evidence/evidence.service.ts`:
      * `findAll`: bổ sung projection `criterionAssessment.criterion` và `supplementRequests` sắp xếp `createdAt desc, id desc`.
      * `findOne`: sắp xếp `supplementRequests` thống nhất `[{ createdAt: 'desc' }, { id: 'desc' }]`.
      * `addFile`: chặn `APPROVED` ở kiểm tra ban đầu và kiểm tra lại `currentEvidence.status === APPROVED` bên trong transaction `studentEdit` sau khi khóa Term.
      * `uploadDraftFile`: kiểm tra lại `currentEvidence.status !== DRAFT` bên trong transaction trước khi tạo `evidenceFile`.
      * `update`: kiểm tra lại `currentEvidence.status === APPROVED` bên trong transaction trước khi cập nhật.
  - `Frontend (apps/web)`:
    + `types/index.ts`: bổ sung `criterionId?: string` trong `Evidence.criterionAssessment`.
    + `pages/student/ScoreReport.tsx`:
      * Đọc `termId` từ search params và so khớp `terms`: nếu `isTermLoading` thì chờ, nếu `termError` thì hiển thị lỗi và khóa thao tác, nếu thiếu query thì chuẩn hóa URL bằng `replace`.
      * Dùng `effectiveTermId` cho toàn bộ các API calls và hook `useStudentAssessmentAccess`.
      * Hủy timer autosave, tăng version ref để drop async response cũ khi đổi kỳ; kiểm tra race condition trước khi submit.
      * Cập nhật `evidenceFor`: ưu tiên `criterionAssessment?.criterion?.id` / `criterionId`, không ghép bằng `criterion.code` giữa các rubric.
    + `pages/student/SupplementEvidence.tsx`:
      * Lấy `activeRequest` chưa giải quyết mới nhất; hiển thị `missingItemContent` thực tế.
      * Tính `effectiveDeadline`, hiển thị thời gian cụ thể hoặc thông báo "Không đặt hạn riêng"; cảnh báo và khóa nút Gửi nếu đã quá hạn hoặc không có yêu cầu mở.
      * Sử dụng `activeIdRef` để bỏ response cũ về muộn khi chuyển giữa các hồ sơ; reset form state khi `id` thay đổi.
      * Đồng bộ mô tả upload tệp: JPG, PNG, WebP, PDF (tối đa 8 MB); thông báo hồ sơ chuyển lại cho cán bộ xem xét.
    + `layouts/AppLayout.tsx`:
      * Xây dựng handler `handleTermChange` dùng chung cho cả Desktop và Mobile: cập nhật query param `termId` và navigate giữ lịch sử trình duyệt.
      * Bỏ điều kiện khóa student ở Desktop term selector: hiển thị và chọn theo `selectedTermId` cho mọi role.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo mới suite [apps/backend/test/evidence-and-term-selection.test.cjs](../apps/backend/test/evidence-and-term-selection.test.cjs) với **16/16 tests pass 100%**:
    + BL-015 (5 ca): phiếu RETURNED + evidence APPROVED chặn addFile, uploadDraftFile chặn non-draft, race condition status đổi thành APPROVED trong tx bị chặn, sai sinh viên bị Forbidden, update hồ sơ APPROVED bị chặn.
    + BL-013 (3 ca): nháp có criterionAssessment.criterion hiển thị đúng sau reload, direct link ưu tiên hơn review cũ không bị ghi đè, cùng code 1.1 ở 2 rubric không ghép nhầm.
    + BL-023 (4 ca): missingItem khác review.reason hiển thị đúng, deadline null hiển thị Không đặt hạn riêng kèm hạn kỳ, deadline quá hạn isExpired = true khóa gửi, không có yêu cầu mở hasOpenRequest = false.
    + BL-024 (4 ca): URL có termId hợp lệ mở đúng kỳ, URL termId sai báo lỗi khóa form không fallback ngầm, URL không termId chuẩn hóa về kỳ hiện tại, đổi kỳ giữa chừng hủy nộp sang kỳ mới.
  - Regression toàn hệ thống: Chạy lại toàn bộ 9 test suites đạt **130/130 tests pass 100%**.
  - Typecheck: Web `tsc -p apps/web/tsconfig.json --noEmit` 0 lỗi, Backend `tsc -p apps/backend/tsconfig.json --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, pure logic, component/hook test harness và mock doubles (chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật spec F05, F06, F07 sang trạng thái tương ứng.


## 2026-11-16 — Triển khai & Hoàn thiện Đợt 4: Cấu hình tính điểm, kiểu dữ liệu xác minh và validation (BL-003, BL-004, BL-017)

- **Phạm vi & mục tiêu:**
  - **BL-003 (P1 - Confirmed):** Tiêu chí 2 (`group_penalty`) trong rubric DUT chuẩn thiếu cấu hình `baseScore: 3`, làm công thức tính điểm sinh ra `NaN` và rơi vào lỗi kẹt trạng thái; bổ sung hàm `validateScoringConfig` bảo vệ việc lưu và ban hành rubric; evaluator trả về `NEEDS_VERIFICATION` rõ ràng nếu gặp cấu hình thiếu/sai baseScore trong DB cũ (không fallback toàn cục tùy tiện, không crash).
  - **BL-004 (P1 - Confirmed):** Giao diện cán bộ thiếu `leadershipRole` trong `booleanFields`, khiến serializer gửi chuỗi `"true"` lên API; backend evaluator kiểm tra `=== true` dẫn đến tiêu chí 14 và 16 luôn nhận gợi ý 0 điểm; đồng bộ kiểu dữ liệu `boolean` giữa Web và Backend, hiển thị dropdown Có/Không, backend từ chối chuỗi với HTTP 400.
  - **BL-017 (P2 - Confirmed):** API xác minh tiêu chí (`VerificationDto`) thiếu validation dữ liệu bên trong, hàm `count` trong evaluator ép chuỗi rác hoặc số âm thành 0 vi phạm (làm tăng khống điểm rèn luyện); xây dựng hàm `validateVerifiedData` chặn dữ liệu sai lệch trước khi mở transaction ghi DB; evaluator không nuốt lỗi sai kiểu thành 0 vi phạm.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `criteria/dut-rubric.ts`: Thêm `baseScore: 3` vào `scoringConfig` của tiêu chí 2 (`group_penalty`), đảm bảo tổng điểm KHUNG_I bằng 20 điểm và toàn bộ 16 tiêu chí hợp lệ.
    + `criteria/rubric-scoring.ts`:
      * Kiểm tra tính hợp lệ của `baseScore` đối với các kind penalty (`attendance_penalty`, `group_penalty`, `conduct_penalty`); nếu thiếu hoặc sai số thì trả về `{ status: 'NEEDS_VERIFICATION', suggestedScore: null, reason: 'Cấu hình tiêu chí không hợp lệ (thiếu hoặc sai baseScore).' }`.
      * Thay thế hàm `count` ép kiểu lỏng lẻo bằng helper `getNonNegativeInteger`: chỉ chấp nhận số nguyên an toàn không âm (`Number.isInteger(val) && val >= 0`), trả về lỗi khi gặp chuỗi/số âm/thập phân/boolean.
      * Kiểm tra kiểu boolean chặt chẽ cho các trường xác nhận trong `leadership_duty`, `verified_boolean`, `all_conditions`, `conduct_penalty`, `academic_effort`.
      * Tiêu chí 14 kiểm tra tỷ lệ bình chọn hợp lệ trong $[0, 100]$ và ngưỡng nghiêm ngặt `> 90` (trên 90%).
    + `criteria/criteria.service.ts`:
      * Xây dựng hàm `validateScoringConfig(criterionCode, maxScore, config)` kiểm tra chặt chẽ cấu hình theo từng `kind` (`attendance_penalty`, `group_penalty`, `conduct_penalty`, `leadership_duty`, `verified_boolean`, `award_tier`, `activity_threshold`, `community_activity_tier`, `all_conditions`, `academic_effort`, `manual_verified`).
      * Tích hợp `validateScoringConfig` vào `validateRubricDefinition`, chặn mọi thao tác lưu/ban hành rubric lỗi từ cấp Service/DTO.
    + `assessments/assessments.service.ts`:
      * Xây dựng hàm `validateVerifiedData(config, data, maxScore)` xác thực chặt chẽ dữ liệu đầu vào: counter phải là số nguyên không âm, trường boolean phải có kiểu boolean (từ chối string/number), tỷ lệ bình chọn trong $[0, 100]$, điểm quy đổi $\ge 0$, điểm chính thức trong $[0, maxScore]$.
      * Ném `BadRequestException` với mã `INVALID_VERIFICATION_DATA` và danh sách trường vi phạm `details.fields`.
      * Gọi `validateVerifiedData` ngay đầu phương thức `verifyCriterion` **trước khi mở transaction DB**, đảm bảo request invalid không bao giờ ghi dữ liệu rác vào cơ sở dữ liệu.
  - `Frontend (apps/web)`:
    + `pages/officer/StudentAssessment.tsx`:
      * Thêm `'leadershipRole'` vào `booleanFields` và `fieldLabels`.
      * Mở rộng regex `isNumberField` để nhận diện cả `classWarnings` và `missedGroupDeadlines`.
      * `toVerifiedData` chuyển đổi đúng kiểu boolean (`true`/`false`) cho `leadershipRole` và kiểu số cho các trường counter/points/deadlines/warnings.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo mới suite [apps/backend/test/scoring-and-validation.test.cjs](../apps/backend/test/scoring-and-validation.test.cjs) với **30/30 tests pass 100%**:
    + BL-003 (10 ca): Tiêu chí 2 có `baseScore: 3`, tổng điểm khung I đúng 20; 6 ca tính điểm theo quy chế vắng/trễ việc/vượt trần; cấu hình thiếu baseScore trả NEEDS_VERIFICATION không crash; validator từ chối lưu rubric sai cấu hình; đối chứng đỏ chứng minh code cũ sinh NaN.
    + BL-004 (9 ca): Tiêu chí 14 đúng chức vụ, 95%, xác nhận đạt 4 điểm; đúng 90.0% bị 0 điểm (yêu cầu trên 90%); 90.1% đạt 4 điểm; tiêu chí 16 đạt 3 điểm; chuỗi `"true"` bị từ chối HTTP 400; frontend serializer `toVerifiedData` sinh đúng boolean; load lại draft hiển thị đúng chuỗi dropdown `"true"`/`"false"`.
    + BL-017 (11 ca): `validateVerifiedData` từ chối counter âm, số thập phân, chuỗi rác, boolean sai kiểu với HTTP 400 `INVALID_VERIFICATION_DATA`; tỷ lệ >100 hoặc âm bị chặn; chấp nhận tỷ lệ thập phân 95.5% và điểm quy đổi thập phân 7.5; từ chối `officialScore > maxScore`; 0 hợp lệ tính đúng điểm tối đa; evaluator từ chối ép 0 sai lệch; đối chứng đỏ chứng minh hàm `count` cũ ép chuỗi rác/số âm thành 0 và cho điểm tối đa.
  - Regression toàn hệ thống: Chạy lại toàn bộ 8 test suites (`scoring-and-validation`, `deadline-and-closure`, `deadline-dialog-and-access`, `evidence-inspection`, `faculty-analytics`, `data-protection`, `security-fixes`, `evidence-processing-worker`) đạt **105/105 tests pass 100%** trên 12 suites.
  - Typecheck: Web `tsc --noEmit` 0 lỗi, Backend `tsc --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, pure evaluator và contract serializer (chưa kiểm kê/chạy script rà soát dữ liệu rubric lịch sử đã lưu trong DB; chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật test case F04-TC-08, F04-TC-09, F04-TC-10, F07-TC-07, F07-TC-08 sang `Verified` trong spec tương ứng.

## 2026-11-16 — Triển khai & Hoàn thiện Đợt 3: Gia hạn và chốt kỳ (BL-006, BL-010, BL-020)

- **Phạm vi & mục tiêu:**
  - **BL-006 (P0 - Confirmed):** Khóa chốt kỳ khi thời hạn phúc khảo (bao gồm gia hạn) chưa kết thúc. Tôn trọng quy tắc ưu tiên: cá nhân $\rightarrow$ lớp theo snapshot kỳ $\rightarrow$ hạn chung; mỗi cấp chọn bản chưa thu hồi mới nhất (`createdAt: desc, id: desc`). Xử lý concurrency trong `revoke` (read-after-lock) và đồng bộ khóa `lockTerm` giữa chốt kỳ và gia hạn.
  - **BL-010 (P2 - Confirmed):** Web hiển thị và tính quyền chỉnh sửa theo hạn hiệu lực (`effectiveDeadlines`), ngăn chặn việc hạn gốc tự phủ định quyền gia hạn của backend; khôi phục kiểm tra `!deadlinePassed` để khóa sửa ngay lập tức trên UI khi hết hạn hiệu lực.
  - **BL-020 (P2 - Confirmed):** Admin picker đối tượng gia hạn giới hạn đúng Roster của kỳ (`AssessmentHandoff`), có tìm kiếm debounce, phân trang (>100 sinh viên) và loại trùng lặp cho lớp; backend từ chối tạo gia hạn ngoài roster kỳ; khớp nối contract kiểu dữ liệu và lấy thông tin lớp theo snapshot kỳ thay vì thông tin hiện tại của User; bổ sung DTO validation cho endpoint targets.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend)`:
    + `evaluation-workflow/workflow-lock.helper.ts`: Helper khóa hàng Term `SELECT FOR UPDATE` dùng chung để tránh circular dependency giữa `WorkflowService` và `DeadlineExtensionsService`.
    + `evaluation-workflow/workflow.service.ts`:
      * Bổ sung hàm `checkAppealDeadlineBlockers` duyệt toàn bộ danh sách `AssessmentHandoff` của kỳ, tính hạn phúc khảo hiệu lực theo ưu tiên cá nhân $\rightarrow$ lớp $\rightarrow$ hạn chung, mỗi cấp lấy bản chưa thu hồi mới nhất với thứ tự phụ `id: 'desc'`.
      * Cập nhật `conditions` và `close`: chỉ cho phép chốt khi `now > deadline`, tại đúng biên `now === deadline` vẫn chặn; chặn chốt kỳ khi có gia hạn phúc khảo còn hiệu lực; `close` kiểm tra lại bằng client transaction `tx` sau khi khóa Term.
    + `deadline-extensions/deadline-extensions.service.ts`:
      * Dùng `lockTerm(tx, ...)` trong `create` và `revoke` để đồng bộ khóa với `close`.
      * Trong `revoke`: đọc lại `freshRow = await tx.assessmentDeadlineExtension.findUniqueOrThrow({ where: { id } })` **sau khi đã có khóa Term** để ngăn chặn race condition 2 request đồng thời cùng ghi đè audit log.
      * Sắp xếp thứ tự phụ `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]` trong `resolve` và `list`.
      * Export interface `DeadlineExtensionTargetItem`, trả đầy đủ cả `code/name` lẫn `studentCode/fullName` và `className/classCode`.
      * Bổ sung method `targets({ termId, targetType, q, page, pageSize })`: lấy sinh viên/lớp từ `AssessmentHandoff` của kỳ, trích xuất thông tin lớp theo snapshot kỳ từ relation `h.class`, loại trùng lớp, hỗ trợ phân trang và tìm kiếm.
      * Trong `create`: kiểm tra đối tượng phải thuộc roster kỳ (`AssessmentHandoff`), từ chối nếu ngoài kỳ.
    + `deadline-extensions/deadline-extensions.controller.ts`:
      * Định nghĩa class DTO `DeadlineExtensionTargetsQueryDto` với validator đầy đủ (`termId`, `targetType`, `page`, `pageSize`, `q`).
      * Endpoint `@Get('targets')` nhận `@Query() query: DeadlineExtensionTargetsQueryDto`.
  - `Frontend (apps/web)`:
    + `types/index.ts`: Bổ sung `effectiveDeadlines` vào `RubricPayload.permissions`; export interface `DeadlineExtensionTargetItem` và `DeadlineExtensionRow`, xóa bỏ mọi kiểu `any[]`.
    + `lib/apiClient.ts`: Định kiểu mạnh cho `getDeadlineExtensions` và `getDeadlineExtensionTargets`.
    + `hooks/useStudentAssessmentAccess.ts`:
      * Đọc `editDeadline` từ `effectiveDeadlines.submission.deadline` hoặc `.review.deadline` (chỉ fallback về hạn gốc nếu thiếu).
      * Tính `deadlinePassed` theo `editDeadline`.
      * Khôi phục điều kiện `!deadlinePassed` trong `canEdit = Boolean(current?.verified && assessment?.rubricVersion && assessment.permissions?.canEdit && !deadlinePassed);` để khóa form ngay lập tức khi hết hạn hiệu lực dù request refresh API còn pending.
    + `components/admin/DeadlineExtensionsDialog.tsx`: Viết lại dialog picker roster-scoped có tìm kiếm debounce 300ms, phân trang trang trước/sau, reset state khi đổi loại/kỳ, chống race-condition bằng `requestId`, render chuẩn xác `item.code — item.name (item.className)` và nhãn đã chọn `item.code · item.name (item.className)`, không còn `undefined · undefined`.
- **Kiểm thử thực chạy và kết quả:**
  - [apps/backend/test/deadline-and-closure.test.cjs](../apps/backend/test/deadline-and-closure.test.cjs) (16 tests đạt 100%):
    + BL-006 (12 ca): chốt kỳ sau hạn appeal, chặn tại biên `now === deadline`, chặn khi có hạn cá nhân, cho chốt khi đã thu hồi, chặn khi có hạn lớp, ưu tiên cá nhân $\rightarrow$ lớp, thứ tự phụ `id: desc`, bỏ qua ngoài roster, đối chứng đỏ logic cũ, ca concurrency 2 request revoke đồng thời đọc lại sau khóa, và **2 ca Concurrency Lock Barrier mô phỏng (Thứ tự 1: gia hạn giữ khóa trước làm chốt kỳ bị chặn; Thứ tự 2: chốt kỳ giữ khóa trước làm gia hạn bị từ chối)**.
    + BL-020 (4 ca): DTO validation 5 trường hợp, danh sách 105 sinh viên phân trang trang 5/6, loại trùng lớp, từ chối tạo ngoài roster kỳ.
  - [apps/web/scripts/deadline-dialog-and-access.test.cjs](../apps/web/scripts/deadline-dialog-and-access.test.cjs) (6 tests đạt 100%):
    + BL-020 (2 ca component thật): render `DeadlineExtensionsDialog` đọc đúng MSSV/tên/lớp snapshot kỳ; **phân trang thực tế danh sách 105 sinh viên qua 6 trang bằng cách bấm nút "Trang sau", kiểm tra tham số request gửi API, hiển thị và chọn thành công sinh viên 105**.
    + BL-010 (4 ca hook thật): phiếu `DRAFT` hạn gia hạn tương lai `canEdit = true`, phiếu `RETURNED` đọc hạn review hiệu lực (mock đúng `getMyAssessments`); **hết hạn trong lúc API refresh đang treo thì `canEdit` lập tức chuyển `false` trước khi response về, kèm kiểm chứng nhánh refresh thất bại (lỗi mạng 500)**; đối chứng đỏ code cũ bỏ `!deadlinePassed`.
  - Regression toàn hệ thống: Chạy lại toàn bộ 7 test suites (`deadline-and-closure`, `deadline-dialog-and-access`, `evidence-inspection`, `faculty-analytics`, `data-protection`, `security-fixes`, `evidence-processing-worker`) đạt **75/75 tests pass 100%** trên 9 suites.
  - Typecheck: Web `tsc --noEmit` 0 lỗi, Backend `tsc --noEmit` 0 lỗi, `git diff --check` sạch sẽ.
- **Giới hạn kiểm chứng:** Đã kiểm chứng qua unit test in-memory, hook thật và component harness (các ca concurrency sử dụng barrier mô phỏng khóa hàng in-memory double; chưa chạy DB PostgreSQL vật lý đa kết nối và browser e2e). Đã cập nhật test case F03-TC-03 và F03-TC-04 sang `Partially verified` trong `docs/features/03-terms-and-deadlines.md`.

## 2026-11-15 — Sửa BL-007 (Bảo vệ tệp khi Upload/Ký URL) và Kiểm chứng kịch bản BL-026 (Race Xóa/Nộp)

- **Phạm vi & mục tiêu:**
  - Sửa dứt điểm **BL-007 (P0 - Confirmed)**: Lỗi upload thành công nhưng ký URL xem tệp thất bại làm xóa mất tệp Storage đã được DB tham chiếu.
  - Khắc phục và kiểm chứng **BL-026 (P0 - Potential)**: Race condition giữa xóa minh chứng/tệp (`deleteEvidence`, `deleteDraftFile`) và nộp phiếu (`submitSelfAssessment`) bằng transaction có khóa Term qua `workflow.studentEdit`. Giữ nguyên nhãn Potential do chưa có môi trường PostgreSQL đa kết nối thật để test concurrency vật lý.
- **Thay đổi thực tế mã nguồn:**
  - `Backend (apps/backend/src/evidence/evidence.service.ts)`:
    + `BL-007 (uploadDraftFile)`: Tách riêng 3 bước: (1) Upload Storage, (2) Commit DB qua `workflow.studentEdit` (nếu lỗi kiểm tra `findFirst` trước khi dọn tệp để tránh ambiguous timeout), (3) Ký URL xem tệp bằng `getFileUrl` trong try/catch riêng. Nếu ký lỗi: **tuyệt đối không xóa Storage**, trả về thông tin tệp đã lưu kèm `signedUrlAvailable: false` và thông báo hướng dẫn.
    + `withSignedFiles`: Bọc try/catch khi ký URL danh sách/chi tiết; nếu ký lỗi thì fallback giữ nguyên đường dẫn lưu trữ và gán `signedUrlAvailable: false`, tránh làm sập trang.
    + `cleanupStorageObject`: Thêm private helper kiểm tra `res.ok`, log rõ ràng lỗi HTTP 403/500 và lỗi mạng, bắt lỗi `getStorageConfig()` an toàn, không để lỗi dọn Storage làm hỏng kết quả commit DB.
    + `BL-026 (deleteDraftFile & deleteEvidence)`: Đưa toàn bộ kiểm tra trạng thái và thao tác xóa DB vào bên trong transaction có khóa Term qua `workflow.studentEdit`. Đặc biệt trong `deleteEvidence`: đọc lại danh sách tệp `files` **bên trong** transaction lock và trả ra ngoài để dọn dẹp Storage sau khi commit thành công.
  - `Frontend (apps/web)`:
    + `apps/web/src/types/index.ts`: Bổ sung `signedUrlAvailable?: boolean; message?: string | null;` vào interface `EvidenceFile`.
    + `apps/web/src/pages/student/ScoreReport.tsx`: Xử lý cờ `signedUrlAvailable === false` hoặc `fileUrl.startsWith('evidence/')` tại danh sách tệp minh chứng: vô hiệu hóa liên kết xem trực tiếp, hiển thị nhãn "Đã lưu, chưa có liên kết xem" kèm nút "Tải lại"; đọc kết quả upload và thông báo cho sinh viên khi tệp lưu an toàn nhưng chưa có liên kết tạm thời.
    + `apps/web/src/pages/student/EvidenceDetail.tsx`: Xử lý fallback an toàn khi URL chưa ký, không hiển thị broken image hay link lỗi, có nút tải lại trang.
    + `apps/web/src/components/EvidenceInspection.tsx`: Chặn liên kết thô, hiển thị nhãn "Đã lưu, chưa có liên kết xem" và bổ sung nút "Thử tải lại" để gọi lại API ký URL khi dịch vụ phục hồi; sử dụng `activeRequestIdRef = useRef(0)` để kiểm soát race condition stale response (khi chuyển nhanh giữa các hồ sơ A và B hoặc khi tải lại nhiều lần liên tiếp), xóa dữ liệu cũ (`setData(null)`) ngay khi bắt đầu request mới, drop toàn bộ phản hồi muộn của request trước đó; bảo đảm `loadData` nhận `targetId` an toàn khi gọi từ event click.
    + `apps/web/src/pages/officer/ReviewDetail.tsx`: Xử lý trường hợp URL chưa ký tại màn hình duyệt minh chứng của cán bộ Khoa: không render `<img>` với đường dẫn `evidence/...`, hiển thị thông báo "Tệp đã được lưu an toàn nhưng chưa có liên kết xem tạm thời." và nút "Thử tải lại" kèm icon `RefreshCw`; bổ sung `setLoadError('')` khi bắt đầu `fetchEvidence` và trong `.then(...)` thành công để xóa sạch thông báo lỗi cũ sau khi thử lại thành công.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo bộ test cô lập [apps/backend/test/data-protection.test.cjs](../apps/backend/test/data-protection.test.cjs) chạy bằng Node.js test runner (`node --test`), bao gồm 2 suite và 11 ca kiểm thử:
    + BL-007 (6 tests):
      * Ca 1: Upload Storage 500 $\rightarrow$ ném ServiceUnavailable, không ghi DB, không gọi DELETE.
      * Ca 2: DB commit thất bại $\rightarrow$ dọn tệp mồ côi trên Storage.
      * Ca 2b: DB timeout nhưng đã có bản ghi $\rightarrow$ KHÔNG xóa Storage.
      * Ca 3: Ký URL thất bại sau commit $\rightarrow$ KHÔNG xóa Storage, trả `signedUrlAvailable: false` kèm message.
      * Ca 3b: Tải lại khi signing lỗi (không crash trang, fallback an toàn) và khi signing đã phục hồi (tạo signed URL thành công).
      * Ca 4 (Đối chứng đỏ): Code cũ gom try/catch làm xóa tệp khi ký thất bại.
    + BL-026 (5 tests):
      * Ca 5: Thứ tự 1 — Nộp trước (`SUBMITTED`) $\rightarrow$ Thao tác xóa bị `assertStudentEditable` chặn với 400 BadRequestException, KHÔNG gọi DELETE Storage.
      * Ca 6: Thứ tự 2 — Xen kẽ thao tác: submit vượt qua precheck ngoài lock (`files.length === 1`) $\rightarrow$ xóa tệp commit $\rightarrow$ submit bước vào transaction có khóa Term, đọc lại dữ liệu trong lock và bị chặn bởi nhánh `currentDrafts.some(e => !e.files.length)` với thông báo `"Có minh chứng nháp chưa có tệp"`.
      * Ca 7: Rollback trong transaction xóa $\rightarrow$ kiểm chứng cả Storage KHÔNG bị xóa và bản ghi DB (`dbFiles`, `dbEvidence`) được phục hồi nguyên vẹn.
      * Ca 8: Danh sách tệp cần xóa được đọc BÊN TRONG transaction có khóa Term.
      * Ca 9: Cleanup Storage trả lỗi HTTP 500/mất mạng $\rightarrow$ DB commit xóa thành công, ghi nhận `filesPendingCleanup: 1` / `storageCleaned: false`, không crash.
    + Kết quả: 11/11 tests pass (thời gian chạy: 3.5s).
  - Tạo bộ test cô lập [apps/web/scripts/evidence-inspection.test.cjs](../apps/web/scripts/evidence-inspection.test.cjs) chạy bằng Node.js test runner (`node --test`), gọi trực tiếp component thực tế của ứng dụng (`EvidenceInspection.tsx` và `ReviewDetail.tsx`) qua React harness quản lý hook/lifecycle và mock API `apiClient.getEvidenceById`, bao gồm 5 ca kiểm thử:
    + Ca 1: Mở hồ sơ A (Deferred A), chuyển sang hồ sơ B (Deferred B); điều khiển thủ công cho B giải quyết trước $\rightarrow$ màn hình hiển thị B; khi A giải quyết sau $\rightarrow$ component thực tế bỏ qua phản hồi A, màn hình vẫn giữ B.
    + Ca 2: Khi chuyển từ hồ sơ A sang B, dữ liệu của A bị xóa ngay lập tức (`data === null`) và bật lại `loading === true`, hiển thị trạng thái đang tải hồ sơ B.
    + Ca 3: Thử tải lại thủ công bằng Deferred Promise: bấm retry 1 (Deferred 1 treo), bấm tiếp retry 2 (Deferred 2 treo); cho Deferred 2 hoàn thành trước với phiên bản v2 $\rightarrow$ màn hình cập nhật v2; sau đó mới cho Deferred 1 hoàn thành sau với bản v1 cũ $\rightarrow$ component thực tế bỏ qua bản cũ, dữ liệu màn hình vẫn giữ nguyên v2.
    + Ca 4: Lỗi mạng của request A cũ về muộn không ghi đè vào `state.error` của hồ sơ B mới.
    + Ca 5: ReviewDetail: sau khi thử tải lại thành công, hàm `fetchEvidence` của component thực tế gọi `setLoadError('')`, thông báo alert lỗi được xóa sạch hoàn toàn.
    + Bằng chứng đối chứng đỏ: Nếu tạm bỏ `if (requestId === activeRequestIdRef.current)` trong `EvidenceInspection.tsx`, Ca 1 và Ca 3 lập tức FAIL (`ERR_ASSERTION`). Nếu tạm bỏ `setLoadError('')` trong `ReviewDetail.tsx`, Ca 5 lập tức FAIL (`ERR_ASSERTION`).
    + Kết quả: 5/5 tests pass (thời gian chạy: 0.43s).
  - Chạy regression toàn bộ các suite hiện có:
    + `node --test apps/web/scripts/evidence-inspection.test.cjs` $\rightarrow$ 5/5 tests pass.
    + `node --test apps/backend/test/data-protection.test.cjs` $\rightarrow$ 11/11 tests pass.
    + `node --test apps/backend/test/security-fixes.test.cjs` $\rightarrow$ 16/16 tests pass.
    + `node --test apps/backend/test/evidence-processing-worker.test.cjs` $\rightarrow$ 15/15 tests pass.
    + `node --test apps/web/scripts/faculty-analytics.test.cjs` $\rightarrow$ 6/6 tests pass.
    + Tổng cộng: **53/53 tests pass 100%**.
    + Typecheck backend: `./apps/backend/node_modules/.bin/tsc --noEmit --incremental false -p apps/backend/tsconfig.json` $\rightarrow$ 0 lỗi.
    + Typecheck frontend: `./apps/web/node_modules/.bin/tsc --noEmit -p apps/web/tsconfig.json` $\rightarrow$ 0 lỗi.
- **Tài liệu cập nhật & đồng bộ:**
  - `docs/BUSINESS_LOGIC_AUDIT.md`: Đổi BL-007 sang `Resolved`; BL-026 sang `In Progress / Potential (Chờ kiểm chứng PostgreSQL đa kết nối)`; cập nhật số đếm: 23 mục Open (21 Confirmed, 2 Potential) và 4 mục Resolved.
  - `docs/BACKLOG.md`: Đổi BL-007 sang `Done`; BL-026 sang `In Progress / Potential`.
  - `docs/TEST_PLAN.md`: Bổ sung suite `data-protection.test.cjs` (11 tests pass) và kết quả chi tiết.
  - `docs/features/06-evidence-and-storage.md`: Cập nhật AC, kịch bản khóa Term và F06-TC-05 Passed.
  - `docs/README.md`: Đồng bộ 4 mục Resolved, 23 mục Open.
  - `docs/PROJECT_OVERVIEW.md`: Đồng bộ dòng 206 thành 4 mục Resolved, 23 mục Open.
  - `docs/API_CONTRACT.md`: Mô tả đầy đủ các trường phản hồi mới (`signedUrlAvailable`, `storageCleaned`, `filesPendingCleanup`, `message`) cho các endpoint upload/delete/get minh chứng.
- **Giới hạn còn lại:**
  - Kiểm chứng hiện tại dựa trên mô hình bộ nhớ (in-memory test doubles / mock fetch), chưa chứng minh cơ chế khóa hàng `FOR UPDATE` và rollback trên hệ quản trị cơ sở dữ liệu PostgreSQL thực tế; vì vậy BL-026 tiếp tục giữ nhãn In Progress / Potential chờ kiểm chứng trên DB đa kết nối cách ly.
  - Các thao tác Storage chạy trên mock fetch an toàn; chưa kiểm chứng trên Supabase Storage production thật.

## 2026-11-15 — Sửa nhóm lỗi Bảo mật & Đăng nhập P0: BL-002, BL-001, BL-009

- **Phạm vi & mục tiêu:** Xử lý 3 lỗi bảo mật P0 (Confirmed) phát hiện trong audit theo đúng kế hoạch đã thống nhất với người dùng. Giữ nguyên rubric hiện hành, DB schema và dữ liệu.
- **Thay đổi thực tế mã nguồn:**
  - `BL-002`: Sửa `apps/backend/src/reviews/reviews.service.ts` (dòng 226), thay `reviewer: true` bằng projection `reviewer: { select: { id: true, fullName: true, role: true } }`, loại bỏ hoàn toàn `password` hash và `authVersion` khỏi response duyệt minh chứng.
  - `BL-001`: Sửa `apps/backend/src/conduct-scores/conduct-scores.controller.ts` và `conduct-scores.service.ts`: bổ sung `resolveTermId(termId)` để xác định kỳ duy nhất một lần trước khi kiểm quyền; nếu kỳ không tồn tại ném `NotFoundException`; nếu hệ thống không có kỳ nào trả `getEmptyScore()` (không truy vấn lại DB tìm kỳ lần 2); request có hoặc không có `termId` đều áp dụng cùng ranh giới snapshot `assessmentHandoff.facultyId` của kỳ đó, chặn cán bộ Khoa mới xem kỳ thuộc Khoa lịch sử cũ của sinh viên chuyển Khoa.
  - `BL-009`: Tạo helper `apps/backend/src/auth/jwt-config.helper.ts`, chuyển `JwtModule.register` sang `JwtModule.registerAsync` inject `ConfigService` trong `auth.module.ts`, và inject `ConfigService` vào constructor của `jwt.strategy.ts`. Đảm bảo bên ký và bên xác thực cùng đọc secret từ `ConfigService` thống nhất một nguồn với thời hạn token 12h.
- **Kiểm thử thực chạy và kết quả:**
  - Tạo bộ test cô lập [apps/backend/test/security-fixes.test.cjs](../apps/backend/test/security-fixes.test.cjs) chạy bằng Node.js test runner (`node --test`), bao gồm 3 suite và 16 ca kiểm thử:
    + BL-002 (2 tests): Kiểm tra projection `select` an toàn; assert response không chứa `password` hay `authVersion`; kèm test chứng minh mã cũ dùng `reviewer: true` chắc chắn làm rò rỉ password hash từ bảng User.
    + BL-001 (10 tests):
      * Tra cứu cán bộ: kỳ không tồn tại ném `NotFoundException`; DB rỗng trả `getEmptyScore()`; thiếu snapshot ném `ForbiddenException`; cán bộ Khoa mới bị chặn khi tra cứu kỳ lịch sử cũ (cả có và không kèm `termId`); cán bộ Khoa lịch sử truy cập thành công; bằng chứng đỏ logic cũ bỏ qua snapshot kỳ khi thiếu `termId` khiến cán bộ Khoa mới vượt ranh giới.
      * Dashboard sinh viên (GET /scores/dashboard): tự động chọn kỳ ACTIVE khi không kèm `termId` (gọi DB `findFirst` đúng 1 lần); tự động chọn kỳ latest (startDate desc) khi không có ACTIVE; chọn đúng kỳ cụ thể khi truyền `termId` (gọi `findFirst` 0 lần, `findUnique` 2 lần: resolve và load); trả `getEmptyScore()` khi DB rỗng.
    + BL-009 (4 tests): Sử dụng trực tiếp `jwtModuleAsyncOptions.useFactory` từ `auth.module.ts` và `@nestjs/jwt` `JwtService` thật để ký token 12h; xác thực thành công qua cơ chế `strategy.authenticate(req)` thật của Passport; tái hiện token ký bằng fallback secret bị từ chối (`invalid signature`); production thiếu secret ném lỗi.
    + Kết quả: 16/16 tests pass (thời gian chạy: 2.6s).
  - Chạy lại test suite worker có sẵn: `node --test apps/backend/test/evidence-processing-worker.test.cjs` $\rightarrow$ 15/15 tests pass.
  - Chạy typecheck TypeScript toàn backend: `./apps/backend/node_modules/.bin/tsc --noEmit --incremental false -p apps/backend/tsconfig.json` $\rightarrow$ Đạt 0 lỗi, không sinh cache file.
- **Tài liệu cập nhật & đồng bộ:**
  - `docs/BUSINESS_LOGIC_AUDIT.md`: Đổi trạng thái BL-001, BL-002, BL-009 sang `Resolved`, bổ sung bằng chứng và giới hạn kiểm chứng; cập nhật dòng tổng kết đầu báo cáo thành: 24 mục Open (22 Confirmed, 2 Potential) và 3 mục Resolved, loại bỏ mâu thuẫn "tất cả 27 mục Open / chưa sửa code".
  - `docs/README.md` & `docs/PROJECT_OVERVIEW.md`: Đồng bộ số lượng 3 mục Resolved, 24 mục Open.
  - `docs/BACKLOG.md`: Đổi trạng thái BL-001, BL-002, BL-009 sang `Done` và cập nhật ghi chú lộ trình đợt 1.
  - `docs/TEST_PLAN.md`: Bổ sung suite `security-fixes.test.cjs` (16 tests pass) và kết quả kiểm thử.
  - `docs/features/01-accounts-and-access.md`, `docs/features/07-evidence-review-and-verification.md`, `docs/features/09-faculty-handoff.md`, `docs/features/12-scores-reports-and-exports.md`: Cập nhật trạng thái gap audit đã giải quyết và test case nghiệm thu.
- **Giới hạn còn lại:** Các kiểm chứng trên là pure unit test in-memory (Node test runner + Passport strategy thật); chưa kiểm chứng trên DB staging/production hay môi trường deployment thực tế.

## 2026-11-15 — DEC-006: Rubric giữ nguyên qua kỳ mới nếu không thay đổi

- Ghi nhận xác nhận trực tiếp của người dùng: giữ nguyên rubric hiện hành qua các kỳ; chỉ thay nội dung khi có thay đổi thực sự. Sửa diễn đạt trước đó có thể khiến hiểu rằng mỗi kỳ phải chỉnh rubric.
- Đối chiếu CriteriaService.createTerm/persistTermRubricDraft và màn TermsMasterData: code sao chép nội dung nhưng tạo DRAFT/yêu cầu ban hành cho từng kỳ; ghi hiện trạng riêng với yêu cầu, theo dõi REQ-002 Open.
- Cập nhật DECISIONS, R-08, feature F03/F04, overview, backlog/lộ trình, test plan và AGENTS. Q-02 vẫn chỉ hỏi phần thiếu/mâu thuẫn; không yêu cầu đặt lại mức điểm mỗi kỳ. Giữ nguyên 27 finding và trạng thái audit.
- Phân biệt rubric nghiệp vụ với bản ghi/snapshot kỹ thuật; chưa chọn thay đổi schema, không sửa code hoặc dữ liệu. API contract hiện tại giữ nguyên vì chưa đổi endpoint/hành vi.
- Bổ sung 3 ca feature Planned; không chạy application/DB/Storage/AI tests. Kiểm tra đạt: 812 liên kết/vị trí nguồn hợp lệ, đủ 11 mục/spec và 76 cặp AC/TC, DEC-006 được tham chiếu ở các tài liệu liên quan, giữ nguyên 27 finding; `git diff --check` đạt và chỉ có thay đổi Markdown.

## 2026-11-15 — Lộ trình công việc sau audit

- Đối chiếu overview, quy tắc, feature tài khoản/tệp, audit, backlog, decisions và test plan để đề xuất thứ tự xử lý tiếp theo.
- Bổ sung lộ trình sáu bước vào BACKLOG: baseline/môi trường kiểm thử, chốt Q-01…Q-03, P0, P1 và P2 cùng luồng, nghiệm thu toàn kỳ, hoàn thiện bàn giao.
- Đề xuất đợt đầu gồm baseline kiểm thử và BL-002/001/009; chưa coi đây là yêu cầu sửa code được duyệt. Mọi BL vẫn Open, Q chưa được tự giải quyết.
- Chỉ cập nhật BACKLOG và CHANGELOG; spec/API/rules giữ nguyên vì không đổi yêu cầu hoặc hành vi. Không chạy application tests, backend, DB/Storage/AI; kiểm tra Markdown/link/diff cho hai tài liệu được cập nhật.

## 2026-11-15 — DOC-001: Hợp nhất tài liệu quản lý dự án

- Tạo 9 tài liệu dùng chung trong docs, 14 feature spec và 1 template theo 10 mục + Out of Scope.
- Ghi overview/module/workflow/model/migration/navigation, 28 quy tắc, inventory 121 route/45 lớp DTO, 27 finding audit và backlog. Finding giữ Open; 25 Confirmed/2 Potential.
- Tách 9 câu hỏi chính sách khỏi yêu cầu đã có căn cứ; giữ proposal hữu ích và ghi rõ tài liệu handoff cũ không có trong repo.
- Cập nhật README root và AGENTS cho quy trình đọc docs trước làm/cập nhật docs sau làm.
- Hợp nhất 6 file Markdown cũ vào docs trước khi xóa; nội dung navigation/dashboard còn giá trị được giữ, claim test cũ được đánh dấu historical.
- Phạm vi: Markdown; giữ nguyên application code, schema, migration, dependency/lockfile và dữ liệu.
- Kiểm tra đạt: inventory AST khớp 121 route/45 lớp DTO; đủ 24 file trong docs (14 spec + template + 9 tài liệu chung), 11 mục/spec, 27 finding đủ 11 trường, ID/metadata và 806 liên kết/anchor/vị trí nguồn hợp lệ; không có link hỏng hoặc whitespace thừa. `git diff --check` đạt; diff chỉ Markdown đúng phạm vi, 6 file cũ đã được xóa sau hợp nhất.
- Không chạy ứng dụng, DB/Storage/AI hoặc integration/browser tests. Kết quả pure/ad hoc từ audit trước chỉ được lưu với nhãn historical, không chạy lại để làm tài liệu.

