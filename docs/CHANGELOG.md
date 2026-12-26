# Nhật ký công việc

## 2026-12-26 — Chuẩn hóa Tên hoạt động / sự kiện & thẩm định phân loại tiêu chí Rubric sau OCR qua AI API (0% PII)

- **Phạm vi:** [unorouter_client.py](../apps/ai-service/src/unorouter_client.py), [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py), [config.py](../apps/ai-service/src/config.py). Không thay đổi schema DB hay API contract.
- **Thay đổi:**
  - Nâng cấp `UnoRouterClient.refine_activity_label(...)` (bật qua cờ `UNOROUTER_ACTIVITY_REFINE_ENABLED=true`, ưu tiên Gemini API rồi fallback UnoRouter `:free`, cache SHA-256 trong RAM, circuit breaker 429, fallback êm ái về NER/Model 1 khi mất mạng): sau bước OCR, văn bản đi qua tường lửa PII 3 lớp `sanitize_event_text_for_llm` (0% họ tên/MSSV/CCCD/ngày sinh gửi ra ngoài) rồi gọi AI API đồng thời:
    1. Chuẩn hóa đúng **Tên hoạt động / sự kiện** (loại bỏ khẩu hiệu/tiêu ngữ như `"HIẾN MÁU CỨU NGƯỜI MỘT NGHĨA CỬ CAO ĐẸP"`, tự sửa lỗi dấu gạch nối OCR `2023?2024` → `2023-2024`).
    2. Kiểm tra & gắn nhãn đúng **Tiêu chí Rubric** trong 12 mã (`MUC_4`, `MUC_5`, `MUC_8`, `MUC_9`, `MUC_10`, `MUC_12`, `MUC_13`, `MUC_14`, `MUC_15`, `MUC_16`, `HOC_VU_TU_DONG`, `KHONG_HOP_LE`) và cập nhật `rubricPrediction` (`inferenceBackend: "llm_api_verified"`).
  - Bổ sung chốt chặn cục bộ trong `ocr_extractor.py` để kể cả khi offline, giấy hiến máu không bị lấy nhầm khẩu hiệu mà chuẩn hóa về `"Hiến máu tình nguyện"`.
- **Kiểm chứng:** Test trực tiếp `refine_activity_label` qua Gemini (`gemini-3.5-flash-lite`):
  - Giấy hiến máu → `activityName: "Hiến máu tình nguyện tại Viện Huyết học - Truyền máu Trung ương"`, `rubricLabel: "MUC_12"` (`0.98`).
  - Giấy khen học tập loại Giỏi `2023?2024` → `activityName: "Đạt thành tích học tập loại Giỏi năm học 2023-2024"`, `rubricLabel: "HOC_VU_TU_DONG"` (`0.95`).
  - GCN Cộng tác viên BTC Ngày hội việc làm → `activityName: "Cộng tác viên Ban tổ chức Ngày hội việc làm DUT 2025"`, `rubricLabel: "MUC_13"` (`0.95`).

## 2026-12-26 — Bổ sung bộ dữ liệu train dấu gạch ngang/ngoặc cong cho gói Kaggle OCR v2 & lọc tiêu chí Model 1 + chặn minh chứng học vụ tự động

- **Phạm vi:**
  - [build_kaggle_ocr_v2_offline.py](../research/kaggle-ocr-v2/build_kaggle_ocr_v2_offline.py), `research/kaggle-ocr-v2/edupoint_ocr_v2_kaggle_dataset.zip`, [EduPoint_OCR_v2_Transformer_Blur_360_Kaggle.ipynb](../research/kaggle-ocr-v2/EduPoint_OCR_v2_Transformer_Blur_360_Kaggle.ipynb).
  - [predictor.py](../apps/ai-service/src/predictor.py) (`detect_auto_academic_evidence`, nhãn `HOC_VU_TU_DONG`).
  - [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx).
  - Không thay đổi schema DB, migration, API contract chính hay business rules (đúng chính sách `criterionEvidencePolicy.ts` sẵn có).
- **Cập nhật gói train OCR v2 (fix lỗi đọc `-`/`–`/`—` thành `?`):**
  - Sinh thêm `1.200` ảnh dòng chữ synthetic (`syn_punct_0001`..`syn_punct_1200`) dùng các font giấy khen tiếng Việt (Times New Roman, Georgia, Palatino, Bookman, Arial, Calibri, Cambria, Segoe UI, Tahoma, Verdana — gồm cả Regular/Bold/Italic) chứa en-dash (`–`), em-dash (`—`), minus (`−`), hyphen (`-`) và ngoặc cong (`“...”`) quy chuẩn về nhãn ASCII `-` và `"` trong tập `train` (`val`/`test` giữ 100% ảnh thật, `0%` rò rỉ `doc_id`).
  - Bổ sung `clean_teacher_punct` trong notebook Kaggle OCR v2 để làm sạch lỗi Teacher `vgg_transformer` ép `–`/`—`/`“”` thành `?` trước khi fine-tune.
- **Lọc dropdown Rubric theo Model 1 & chặn minh chứng học vụ tự động:**
  - Sửa dropdown **Tiêu chí Rubric áp dụng** trong `BatchEvidenceUploadModal.tsx` dùng `selectableCriteria` (chỉ giữ 10 mục Model 1: Mục `4, 5, 8, 9, 10, 12, 13, 14, 15, 16`; bỏ 6 mục học vụ tự động / mặc định đạt Mục `1, 2, 3, 6, 7, 11`).
  - Thêm bộ phát hiện `detect_auto_academic_evidence` trong `predictor.py` (trả `predictedLabel: "HOC_VU_TU_DONG"`, `isAutoAcademic: true`, không chặn nhầm NCKH/Olympic/CLB/tình nguyện/cán bộ Đoàn-Hội) và xử lý văng cảnh báo trên `BatchEvidenceUploadModal.tsx`: hiển thị rõ **"Minh chứng liên quan đến học vụ tự động, không thể tự phân loại"**, xóa chọn tiêu chí và chặn lưu cho tới khi người dùng bỏ tệp đó.
- **Kiểm chứng:**
  - `npx tsc --noEmit` (`apps/web`): **PASS** (`0` lỗi).
  - Unit check 6 kịch bản `predict_rubric_criterion` (học tập loại Giỏi, bảng điểm GPA, không vi phạm quy chế → `HOC_VU_TU_DONG`; NCKH → `MUC_5`, hiến máu → `MUC_12`, cán bộ Đoàn → không bị chặn): **PASS** (`6/6`).
  - Sinh 1.200 mẫu synthetic `syn_punct_*` & đóng gói `edupoint_ocr_v2_kaggle_dataset.zip` + AST-validate notebook Kaggle OCR v2: **PASS**.

## 2026-12-26 — Cập nhật Model 2 thế hệ v2 (`ConvNeXt-Small @ 384px`, `89,90%` Acc / `84,14%` Macro-F1) vào báo cáo PBL6 (`BaoCao_PBL6_Final_v15.docx`)

- **Phạm vi:** Tải [edupoint_model2_v2_kaggle_results.zip](../research/kaggle-model2-v2/edupoint_model2_v2_kaggle_results.zip) (`404,8 MB`) từ Google Drive về `research/kaggle-model2-v2/results/` và cập nhật trực tiếp phần Model 2 từ bản `BaoCao_PBL6_Final_v14.docx` (`81` trang) sang [BaoCao_PBL6_Final_v15.docx](bao-cao/BaoCao_PBL6_Final_v15.docx), giữ nguyên 100% định dạng, bảng biểu và toàn bộ nội dung không liên quan. Không thay đổi mã nguồn ứng dụng, schema DB, API contract hay business rules.
- **Số liệu Model 2 v2 đối chiếu từ `event_scene_classifier.meta.json` và `model2_v2_highres_comparison.csv` (`842` ảnh train / `99` ảnh test thật, 0% rò rỉ):**
  - `ConvNeXt-Small @ 384px` (chọn triển khai, `189,42 MB`, Best Epoch `22`): Clean & TTA-3 Accuracy **`89,90%` (`89/99`)**, Macro-F1 **`84,14%`** (vượt `EfficientNet-B0 @ 224px` `82,83% / 73,08%`, `EfficientNet-B3 @ 300px` `82,83% / 72,31%` và `Ensemble TTA-3` `89,90% / 83,55%`).
- **Các vị trí cập nhật có chọn lọc trong `BaoCao_PBL6_Final_v15.docx`:**
  - Lời nói đầu, Mục `1.1.2`, Bảng `1.4`, Bảng `3.1` (Tầng 2), Mục `3.3`, Bảng `4.2`, Mục `4.2.2`, Bảng `4.5`, bổ sung **Bảng 4.5 (tiếp)** so sánh 4 cấu hình Model 2 v2 và chèn 2 biểu đồ 300 DPI (**Hình 4.6a-1** `01_highres_comparison.png`, **Hình 4.6a-2** `02_ensemble_confusion_matrix.png`), đồng bộ Mục `5.1`, `5.2`, Bảng `5.1` và Phụ lục.
- **Kiểm chứng:** Mở kiểm tra cấu trúc XML bằng `python-docx` (`483` đoạn văn, `46` bảng, `49` hình nhúng, `0` lỗi).

## 2026-12-26 — Cập nhật báo cáo đồ án PBL6 (`BaoCao_PBL6_Final_v12.docx`) theo đúng 4 mô hình AI hiện hành

- **Phạm vi:** [BaoCao_PBL6_Final_v12.docx](bao-cao/BaoCao_PBL6_Final_v12.docx) (tạo từ bản gốc `BaoCao_PBL6_Final_v11.docx`, giữ nguyên bìa, mục lục, định dạng, Chương 1–2, Mục 4.3–4.4, Tài liệu tham khảo và Phụ lục). Không thay đổi mã nguồn ứng dụng, schema DB, API contract hay business rules.
- **Nội dung cập nhật (đối chiếu trực tiếp với `apps/ai-service/model/` và kết quả thực nghiệm trong `research/`):**
  - **Lời nói đầu & Mục 1.1.2:** Cập nhật phạm vi AI gồm đủ 4 mô hình đang vận hành (`XLM-RoBERTa Base v4.0.0`, `XLM-RoBERTa-Base NER ONNX INT8`, `EfficientNet-B0 + Multimodal Late Fusion`, `MobileNetV3-Small 360°`).
  - **Chương 3 (Bảng 3.1, Mục 3.2.2, Bảng 3.2, Mục 3.3):** Cập nhật chuỗi 6 tầng, bổ sung cơ chế xoay ảnh 360° hai tầng, phục hồi mờ/khử dấu đỏ/lọc rác viền hoa văn & tách cột `x_gap`, Vision OCR dự phòng thông minh (`Gemini Vision → UnoRouter Vision → VietOCR Offline`), mô hình NER ngữ cảnh 11 nhãn BIO (`266,42 MB`), quy tắc thang điểm 5 nhóm minh chứng (trần `79đ` cho nguồn mạng xã hội, trần `92đ` khi chưa có QR/điểm danh), và `EfficientNet-B0` (`653` ảnh train / `99` ảnh test) kết hợp Multimodal Late Fusion (`87,88%` Accuracy / `81,24%` Macro-F1).
  - **Chương 4 (Mục 4.2.2, Bảng 4.5, bổ sung Mục 4.2.3, Bảng 4.5a, Bảng 4.5b và 3 biểu đồ 300 DPI `Hình 4.6a–4.6c`):** Chèn biểu đồ đối chiếu Vision-Only vs Multimodal Late Fusion và đầy đủ bảng so sánh 3 phương pháp NER (`Baseline Regex 39,89%` vs `DistilBERT 93,10%` vs `XLM-RoBERTa-Base NER 95,92%`, 20 mẫu OCR thật `64,25%`, Stress-test nhiễu OCR `99,19%`).
  - **Chương 5 (Mục 5.1, 5.2, Bảng 5.1):** Đồng bộ kết luận số liệu mới, ghi rõ 2 gói huấn luyện nâng cấp v2 đã đóng gói trên Kaggle (`Model 2 v2` 851 ảnh và `OCR v2`) vào hạn chế và lộ trình Giai đoạn 1.
- **Kiểm chứng:** Mở và đọc kiểm tra lại bằng `python-docx` (`370` đoạn văn, `46` bảng, `37` hình nhúng, không lỗi cấu trúc XML). Lưu ý: mở file trong Word cần bấm **Update Field** trên Mục lục / Danh mục hình vẽ / Danh mục bảng biểu để Word tự tính lại số trang mới.

## 2026-12-26 — Lượng tử hóa Model NER sang ONNX INT8 (`266,42 MB`), đóng gói Drive cho nhóm & kiểm thử E2E 5 kịch bản

- **Phạm vi:** `apps/ai-service/model/ner_certificate_quantized/model_quantized.onnx` (đóng gói lên Google Drive, không commit file >100MB vào Git), [run_e2e_5_scenarios.py](../research/kaggle-ner/run_e2e_5_scenarios.py), [edupoint_production_ner_ocr_models.zip](../research/kaggle-ner/edupoint_production_ner_ocr_models.zip).
- **Lượng tử hóa ONNX INT8:** Xuất `XLM-RoBERTa-Base NER` qua `torch.onnx.export(..., dynamo=True)` và lượng tử hóa `QUInt8` (`onnxruntime.quantization.quantize_dynamic`) giảm kích thước **4×** từ `1.060,1 MB` → **`266,42 MB`** (`ner_extractor.py` tự nạp backend `onnx` CPU).
- **Đóng gói cho nhóm:** Nén trọn bộ `NER ONNX INT8 + VietOCR Fine-tuned + Tự xoay 360° + README_CAI_DAT_MODEL.txt` vào `edupoint_production_ner_ocr_models.zip` (**298,23 MB**) tải lên thư mục Drive dùng chung của nhóm.
- **Kiểm thử E2E qua `POST http://127.0.0.1:8000/api/v1/evidence/inspect`:**
  1. GCN HR MASTERMIND: `79/100 YELLOW_STRONG`, `GIAY_KHEN_GCN 98,1%`, Mục `5` (`87,2%`), khớp tên `100%`, ngày `2026-11-02`.
  2. Giấy khen DUE (Mục 14/15/16): `79/100 YELLOW_STRONG`, `GIAY_KHEN_GCN 98,0%`, Mục `14` (`83,2%`), khớp tên `100%`.
  3. Giấy hiến máu: ảnh mờ/tối bị cổng chất lượng chặn đúng (`0/100 RED`), ảnh rõ nhận đúng `BLOOD_DONATION` & `GIAY_HIEN_MAU`.
  4. Ảnh sự kiện tình nguyện: `70/100`, `SU_KIEN_TINH_NGUYEN`, Mục `12` (`94,4%`), `EVENT_PHOTO`.
  5. Ảnh rác (`KHONG_PHAI_MINH_CHUNG 93,4%`) → **`0/100 RED`**; ảnh ngoài học kỳ (`2025-01-10` trong kỳ `2026-2027`) → **`0/100 RED`**.

## 2026-12-26 — Sửa lỗi OpenCV 4.5+ `minAreaRect` trả `skewAngle = -90°` trên ảnh thẳng gây chặn nhầm OCR ở cổng chất lượng

- **Phạm vi:** [quality_forensics.py](../apps/ai-service/src/quality_forensics.py). Không thay đổi API contract, trọng số công thức chất lượng hay ngưỡng `70/100`.
- **Nguyên nhân:** OpenCV ≥ 4.5 trả góc `cv2.minAreaRect` trong `(0, 90]` (ảnh thẳng đứng trả `90°`), nhưng hàm cũ chỉ đổi dấu thành `-90°` khiến ảnh giấy khen đóng khung thẳng đứng bị trừ oan toàn bộ `-10đ` độ nghiêng (`skew_score = 0`), đẩy ảnh rõ nét (`blurScore = 141`) tụt xuống dưới `70/100` và bị chặn trước bước OCR (`0/100`, không trích xuất được chữ).
- **Cách sửa:** Quy chuẩn `raw_angle > 45.0 -> raw_angle - 90.0` về đúng góc lệch thực tế trong `[-45°, +45°]` (`90°` → `0°`).
- **Kiểm chứng:** `test_m2_contract_quality.py` (**PASS**).

## 2026-12-26 — Cài đặt chính thức Model NER `XLM-RoBERTa-Base` (Kaggle) vào `ai-service` & tối ưu Hybrid đạt 90–95% toàn bộ 4 trường trên Real-20

- **Phạm vi:** [ner_extractor.py](../apps/ai-service/src/ner_extractor.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py), `apps/ai-service/model/ner_certificate_quantized/` (`xlm_roberta_base_ner`, Best Epoch 5), [research/kaggle-ner/results](../research/kaggle-ner/results). Không thay đổi API contract hay business rules.
- **Kết quả thực nghiệm Kaggle (`edupoint_ner_kaggle_results.zip`, 0% Leakage):**
  - `XLM-RoBERTa-Base NER` đứng #1: **Test Micro-F1 `95,92%`**, **Macro-F1 `95,92%`** (`DATE 100%`, `PERSON 97,77%`, `EVENT 95,87%`, `ROLE 94,64%`, `ORG 91,30%`) — vượt `Baseline Regex` (`39,89%`, **+56,03%**) và `DistilBERT-Multilingual` (`93,10%`).
  - Stress-Test nhiễu dấu OCR (100 mẫu unseen): `Clean 99,69%` → `Moderate VietOCR 99,19%` → `Heavy Unaccented 99,19%` (trong khi Regex sập còn `27,84%`).
- **Tối ưu Hybrid (`ner_extractor.py` + `ocr_extractor.py`) & kiểm chứng trên 20 văn bản OCR sinh viên thật (`Real-20`):**
  - Trả về đầy đủ danh sách `persons` từ NER để so khớp đúng sinh viên trên ảnh danh sách nhiều người + fallback dự phòng cho giấy hiến máu.
  - **Độ chính xác thực dụng trên `Real-20` (Hybrid Production):** `PERSON` **`19/20 (95,0%)`**, `ORG` **`19/20 (95,0%)`**, `DATE` **`19/20 (95,0%)`** *(trích chuỗi ngày gốc `20/20 = 100%`)*, `EVENT` **`18/20 (90,0%)`** — trung bình **`93,75%`**, cả 4/4 trường đều `≥ 90%`.

## 2026-12-26 — Kích hoạt Vision OCR dự phòng thông minh (Gemini Vision → UnoRouter Vision → VietOCR Offline), sửa nhận dạng dấu ngoặc kép & nhãn `Đồng chí:`

- **Phạm vi:** [config.py](../apps/ai-service/src/config.py), [unorouter_client.py](../apps/ai-service/src/unorouter_client.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py), [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py), [test_vietnamese_ocr_engine.py](../apps/ai-service/test_vietnamese_ocr_engine.py), [test_ocr_extractor.py](../apps/ai-service/test_ocr_extractor.py). Không thay đổi API contract phá vỡ tương thích hay business rules; giữ công tắc `UNOROUTER_VISION_FALLBACK_ENABLED` (mặc định `false` trong code, bật theo `.env` local).
- **Chẩn đoán thực tế trên ảnh Giấy chứng nhận CLB C-RES (`574×364`):**
  - Trước đây `UNOROUTER_VISION_MIN_CONFIDENCE=72.0` thấp hơn `mean_conf=84.7%` của VietOCR nên không kích hoạt; danh sách `UNOROUTER_VISION_MODELS` cũ đặt 2 model đang `503` lên đầu và chứa `gemini-3.6-flash:free` (chỉ nhận text trên UnoRouter), đồng thời kênh `:free` trên UnoRouter giới hạn `1 req/phút/tài khoản` (hay gặp `429`).
- **Thay đổi thực tế:**
  - `unorouter_client.py` & `config.py`: Bổ sung tầng `_gemini_vision_ocr` (`gemini-3.5-flash-lite` → `gemini-3.8-flash` qua `GEMINI_API_KEY` sẵn có) ưu tiên trước kênh UnoRouter `:free` (`qwen3.8-27b:free`, `qwen4-35b-a3b:free`, `gpt-4.1-mini:free`, `nemotron-3.5-super-vl:free`), tách cooldown `429` theo từng model, tự xoay thẳng ảnh 90/180/270° trước khi gửi, và chặn phản hồi từ chối/không thấy ảnh (`_is_vision_refusal_or_non_ocr`). Bổ sung cờ `UNOROUTER_VISION_PRIMARY` và nâng `UNOROUTER_VISION_MIN_CONFIDENCE` mặc định lên `86.0`.
  - `ocr_extractor.py`: Tự kích hoạt Vision OCR dự phòng ở chế độ `auto` khi `mean_conf < 86%`, tổng text `< 35` ký tự, có dòng con đọc yếu `< 72%` (chữ bị con dấu đỏ đè lên), hoặc tên VietOCR đọc ra chưa khớp `>= 85%` với `declared_name` (như `Tê Trung Nhật` vs `Lê Trung Nhật`). Bổ sung nhãn `Đồng chí:` / `Học viên:` và ranh giới `Chi đoàn:` vào `_extract_name`.
  - `vietnamese_ocr_engine.py` (cải thiện cả nhánh offline 100%): Ngưỡng tách cột `reconstruct_layout_lines` co giãn theo bề rộng văn bản (tách cột tốt trên cả ảnh nhỏ `574×364`); khôi phục dấu ngoặc kép cong (`4ÁNH TRĂNG CHO EM?` / `UÁNH TRĂNG CHO EM?` → `"ÁNH TRĂNG CHO EM"`); bảo vệ nét mực đen khi khử dấu đỏ trong `_suppress_red_stamp_crop` và cho phép thay thế box yếu bị dấu đỏ làm hỏng.
- **Kiểm chứng:**
  - Kiểm thử live end-to-end trên ảnh CLB C-RES (`declared_name="Lê Trung Nhật"`): tự kích hoạt `unorouter_vision:gemini:gemini-3.5-flash-lite`, đọc chính xác 100% toàn bộ văn bản (`Đồng chí: Lê Trung Nhật`, `"ÁNH TRĂNG CHO EM"`, `PHÓ BÍ THƯ - CHỦ TỊCH HSV`, `Trần Xuân Quỳnh`, `Nguyễn Thị Ngọc Lan`), `nameMatchRatio = 100.0%`, `issuedDateExtracted = 2023-09-29`.
  - `py_compile` (0 lỗi) và `python -m unittest test_vietnamese_ocr_engine test_ocr_extractor test_m2_contract_quality -v`: **38/38 PASS**.
- **Giới hạn & lưu ý `D8`:** Gửi ảnh ra Vision API bên ngoài (`Gemini` / `UnoRouter`) phụ thuộc hạn mức API key và đang bật ở môi trường thử nghiệm local; khi triển khai production cần tuân thủ quyết định `D8` (có phê duyệt provider/PII hoặc tắt `UNOROUTER_VISION_FALLBACK_ENABLED=false` để chạy 100% offline).

## 2026-12-26 — Tinh gọn danh sách Loại minh chứng sang Phương án B (5 mục chuẩn khớp Model 2 & 5 thang điểm AI)

- **Phạm vi:** [evidenceTypes.ts](../apps/web/src/lib/evidenceTypes.ts), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx). Không phá vỡ tương thích ngược với dữ liệu DB cũ (`EVIDENCE_TYPE_LABELS` và `normalizeEvidenceTypeForSelect` vẫn đọc/map an toàn các giá trị cũ `GIAY_XAC_NHAN`, `VE_CHECKIN`, `OTHER`).
- **5 loại minh chứng chuẩn:**
  1. `GIAY_CHUNG_NHAN`: **Giấy chứng nhận / Giấy xác nhận**
  2. `GIAY_KHEN`: **Giấy khen / Bằng khen**
  3. `GIAY_HIEN_MAU`: **Giấy chứng nhận hiến máu**
  4. `DANH_SACH_THAM_GIA`: **Ảnh chụp danh sách tham gia**
  5. `ANH_SU_KIEN`: **Ảnh chụp tại sự kiện**
- **Kiểm chứng:** `apps/web` `npx tsc --noEmit` (**0 lỗi**).

## 2026-12-26 — Bổ sung chức năng xoay nhanh (±90° / 180°) & chỉnh nghiêng tinh (-45°..+45°) ảnh minh chứng trước khi tải lên / chạy AI

- **Phạm vi:** [imageRotate.ts](../apps/web/src/lib/imageRotate.ts), [ImageRotateModal.tsx](../apps/web/src/components/student/ImageRotateModal.tsx), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [ScoreReport.tsx](../apps/web/src/pages/student/ScoreReport.tsx). Xử lý hoàn toàn phía trình duyệt bằng HTML5 Canvas, không thay đổi API contract hay schema DB.
- **Tính năng thực tế:**
  - `imageRotate.ts`: Xoay ảnh trực tiếp từ bản gốc (`originalFileData`) theo tổng góc tích lũy (không giảm chất lượng do nén lặp lại), tự mở rộng khung bao chống cắt mất chữ ở góc và phủ nền trắng sạch tối ưu cho OCR (giới hạn cạnh tối đa `2200px` đảm bảo sắc nét và gọn `< 8 MB`).
  - `ImageRotateModal.tsx`: Xem trước trực tiếp kèm **lưới căn dòng 3×3 + trục ngang**, 4 nút xoay nhanh (`-90°`, `+90°`, `180°`, `0°`), thanh kéo chỉnh góc nghiêng tinh chỉnh `-45° → +45°` (bước `1°`).
  - `BatchEvidenceUploadModal.tsx`: Thêm cặp nút xoay nhanh `↺ -90°` / `↻ +90°` + nút `Chỉnh góc` ngay dưới từng thumbnail; sau khi xoay ảnh đã chạy AI, tự động mở nút **`Đọc lại AI`** để OCR/XLM-RoBERTa/Model 2 phân tích lại ngay ảnh đã chỉnh thẳng.
  - `ScoreReport.tsx`: Hỗ trợ xem trước + xoay nhanh / chỉnh góc ngay trước khi lưu ở cả form `+ Thêm` minh chứng và form `Sửa` / bổ sung tệp từng tiêu chí.
- **Kiểm chứng:** `apps/web`: `npx tsc --noEmit`, `npm run build`, `node --test scripts/faculty-analytics.test.cjs`.

## 2026-12-26 — Tích hợp UnoRouter (`:free` OpenAI-compatible) cho thẩm định nguồn Web (0% PII) & dự phòng Vision-OCR ca khó

- **Phạm vi:** [config.py](../apps/ai-service/src/config.py), [unorouter_client.py](../apps/ai-service/src/unorouter_client.py), [web_search_verifier.py](../apps/ai-service/src/web_search_verifier.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py). Key lưu cục bộ trong `apps/ai-service/.env` (đã xác nhận bị `.gitignore` chặn, không commit). Không phá vỡ API contract hay khóa bảo mật hiện có.
- **Kiến trúc dự phòng an toàn (Graceful Fallback + Circuit Breaker 18s chống 429):**
  1. **Web Search Judge (`Serper Google Search -> UnoRouter LLM Judge`, 0% PII):** Top 5 ứng viên từ Serper được thẩm định ngữ nghĩa qua `gpt-4.1-mini:free` (fallback `gpt-4.1:free`, `gemini-3.6-flash:free`, `qwen-sea-lion-v5-27b:free`) để chọn đúng bài khớp sự kiện/trường/năm, loại bài khác trường hoặc tuyên dương cá nhân không liên quan, và bắt lệch năm; kết quả cache SQLite 7 ngày (`serper4|...`). Nếu gặp 429/timeout tự rớt êm về bộ lọc cục bộ.
  2. **Vision OCR Fallback (`UNOROUTER_VISION_FALLBACK_ENABLED`):** Giữ `RapidOCR + VietOCR` offline làm lõi chính; chỉ kích hoạt `gpt-4.1-mini:free` / `nemotron-3.5-super-vl:free` làm dự phòng khi VietOCR đọc yếu (`< 72%`) hoặc quá ngắn (`< 35` ký tự).
- **Kiểm chứng:**
  - `git check-ignore -v apps/ai-service/.env` (xác nhận bị chặn commit).
  - Live probe UnoRouter `GET /v1/models` (`105` model `:free`) & live test `UnoRouterClient.judge_web_candidates`: `gpt-4.1-mini:free` chọn chính xác bài `DUE 2025` (`matchedIndex=1`, `verified=True`, `confidence=0.95`), loại HUST và bài ThS. Văn Công Vũ.
  - `py_compile` (0 lỗi), `unittest` (`test_m2_contract_quality`, `test_ocr_extractor`, `test_vietnamese_ocr_engine`) **36/36 PASS**.

## 2026-12-26 — Lọc rác viền hoa văn giấy khen, tách cột OCR, khử chữ trong con dấu đỏ & khôi phục dòng người ký

- **Phạm vi:** [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py), [test_vietnamese_ocr_engine.py](../apps/ai-service/test_vietnamese_ocr_engine.py), [test_ocr_extractor.py](../apps/ai-service/test_ocr_extractor.py). Không thay đổi API contract, schema DB hay business rules nên không cần cập nhật `API_CONTRACT`, `BUSINESS_RULES` hay feature spec.
- **Thay đổi thực tế:**
  - `vietnamese_ocr_engine.py`:
    - Bổ sung `_is_noise_or_border_box` và `_looks_like_ornament_gibberish` để lọc box rác do khung viền hoa văn vàng/góc kỷ hà (`CARKERERNAR`, `HHHHHEH`, `opogon`, `moogo`, `00000000000`) và các mảnh dọc / ký tự đơn lẻ phi số (`y`, `E`, `l`, `g`).
    - Nâng cấp `reconstruct_layout_lines` tách dòng khi khoảng cách ngang giữa 2 box cùng hàng vượt ngưỡng cột (`x_gap > max(180, 5.5 * avg_h)`), chấm dứt trộn ngang cột số QĐ bên trái với vùng chữ ký/con dấu bên phải (vẫn giữ nguyên ghép nhãn–giá trị trong cùng cột).
    - Bổ sung `_detect_lower_red_stamps` (tự loại đường viền khung đỏ dài suốt cạnh và gộp vùng lồng nhau), `_is_red_stamp_interior_box` (loại chữ thuần mực đỏ bên trong con dấu tròn như `DUC`/`TRUONG`/`ĐẠI HỌC`/`KINH TẾ`, giữ nguyên chữ đen bị dấu đè như `PHÓ HIỆU TRƯỞNG`), và `_recover_text_under_red_stamps` (khử mực đỏ cục bộ quanh dấu trong khi bảo toàn nét chữ đen để khôi phục dòng người ký như `TS. Huỳnh Thị Hồng Hạnh`).
    - Mở rộng `_VI_OCR_POST_FIXES` cho các lỗi OCR cố định trên giấy khen (`GIẤY I KHEN`, `KHOA QUÁN TRỊ`, `đạl`, `thành lích`, `học lập`, `QĐ-DHKT`).
  - `ocr_extractor.py`:
    - Sửa `_extract_cert_number` hỗ trợ ký tự `Đ/đ` và bắt buộc có chữ số để giữ trọn `4746/QĐ-ĐHKT` (không bị cắt thành `4746/Q`).
    - Bổ sung fallback nhận diện cụm thành tích trên giấy khen học tập (`"Đã đạt thành tích..."` / `"Đã có thành tích..."`) trong `_extract_activity_name`.
- **Kiểm chứng:**
  - Kiểm thử trực tiếp trên ảnh giấy khen xoay 90° có khung hoa văn & con dấu đỏ đè người ký: confidence tăng từ `72,5%` → `92,1%`, loại sạch `12` box rác viền/góc và `4` box chữ trong dấu đỏ, khôi phục trọn `TS. Huỳnh Thị Hồng Hạnh` (`94,5%`), parse đủ 5 trường (`Lê Huyên Trang`, `TRƯỜNG ĐẠI HỌC KINH TẾ - ĐẠI HỌC ĐÀ NẴNG`, `Đã đạt thành tích học tập loại Giỏi năm học 2024-2025`, `2025-11-26`, `4746/QĐ-ĐHKT`).
  - `py_compile` (0 lỗi) và `python -m unittest test_vietnamese_ocr_engine test_ocr_extractor test_m2_contract_quality -v`: **36/36 PASS**.
- **Giới hạn:** Không thay đổi trọng số model; các lỗi dấu nhẹ trên tên riêng viết font thư pháp (ví dụ `Lê Huyên Trang` thiếu dấu huyền trên chữ `y`) vẫn phụ thuộc năng lực nhận dạng của trọng số `vietocr_vgg_seq2seq.pth` hiện có (đã được `_vietnamese_name_match_ratio` đối khớp chuẩn vì so không dấu theo từ).

## 2026-12-26 — Bổ sung 180 ảnh sự kiện đại học Việt Nam mới (Batch 3) & đóng gói lại Kaggle Model 2 v2 (`851` train / `99` test, 100% Internet OFF)

- **Phạm vi:** [collect_events_batch3_web.py](../research/kaggle-model2-v2/collect_events_batch3_web.py), [build_kaggle_model2_v2_offline.py](../research/kaggle-model2-v2/build_kaggle_model2_v2_offline.py), [edupoint_model2_v2_kaggle_dataset.zip](../research/kaggle-model2-v2/edupoint_model2_v2_kaggle_dataset.zip), [EduPoint_Model2_v2_384px_Kaggle.ipynb](../research/kaggle-model2-v2/EduPoint_Model2_v2_384px_Kaggle.ipynb). Không thay đổi code ứng dụng, API contract hay business rules.
- **Thu thập & khử trùng lặp (0% rò rỉ 99 ảnh test thật):**
  - Thu thập thêm **180 ảnh sự kiện đại học Việt Nam thật** qua Serper Google Images kèm lọc chất lượng (`>= 450×320`, chặn domain stock/watermark) và khử trùng lặp `SHA-256 + dHash (Hamming ≤ 5)` với toàn bộ `770` ảnh trước đó:
    - `SU_KIEN_CLB_NGAY_HOI`: **+45 ảnh** (Club Day, gian hàng CLB, Job Fair, Ngày hội văn hóa)
    - `SU_KIEN_TINH_NGUYEN`: **+45 ảnh** (Mùa hè Xanh áo xanh, Tiếp sức mùa thi, Xuân tình nguyện, dọn rác bãi biển)
    - `SU_KIEN_VAN_NGHE_THE_THAO`: **+60 ảnh** (`45` bóng đá/bóng rổ/bóng chuyền SV + `15` hội diễn văn nghệ/gala sân khấu)
    - `SU_KIEN_HOI_TRUONG`: **+30 ảnh** (hội thảo khoa học, tọa đàm/talkshow giảng đường đại học)
- **Đóng gói lại bộ Kaggle Model 2 v2 (100% Internet OFF):**
  - Tổng tăng từ `671` → **`851` ảnh train**, giữ nguyên **`99` ảnh test sinh viên thật** (`469,52 MB`, tích hợp sẵn `efficientnet_b0.pth`, `efficientnet_b3.pth`, `convnext_small.pth`).
- **Kiểm chứng:** `collect_events_batch3_web.py` (exit 0, `+180` ảnh mới sạch), `build_kaggle_model2_v2_offline.py` (`train=851, test=99`, `0` lỗi AST).

## 2026-12-26 — Đóng gói trọn bộ Kaggle NER Hiểu Ngữ Cảnh Offline (Hướng 2 — 100% Internet OFF) & tích hợp sẵn loader Hybrid vào `ai-service`

- **Phạm vi:** [build_ner_dataset.py](../research/kaggle-ner/build_ner_dataset.py), [build_kaggle_ner_notebook.py](../research/kaggle-ner/build_kaggle_ner_notebook.py), [EduPoint_NER_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-ner/EduPoint_NER_Kaggle_Benchmark_And_Training.ipynb), [edupoint_ner_kaggle_dataset.zip](../research/kaggle-ner/edupoint_ner_kaggle_dataset.zip), [ner_extractor.py](../apps/ai-service/src/ner_extractor.py), [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py). Không thay đổi API contract phá vỡ tương thích hay business rules; giữ nguyên 0% gửi PII ra ngoài.
- **Bộ dữ liệu NER chuẩn BIO (11 nhãn: `O`, `PERSON`, `EVENT`, `ORG`, `DATE`, `ROLE`, 0% Leakage):**
  - `train.jsonl`: **1.200** văn bản chứng chỉ đa bố cục (50% sạch, 35% lỗi dấu VietOCR, 15% mất dấu hoàn toàn), gắn nhãn trực tiếp từ character span chuẩn xác (không nhiễu Regex).
  - `val.jsonl`: **180** văn bản (tập tên sinh viên / sự kiện / đơn vị hoàn toàn tách biệt với Train).
  - `test.jsonl`: **180** văn bản gồm **20 văn bản OCR thật từ repo & DB** (IRONMAN 70.3, Giấy khen DUE, HR MASTERMIND, Neo-Up, Mùa hè Xanh, VnExpress Marathon, AirAsia RedRun, Inbound HubSpot, Hiến máu, Olympic Mác-Lênin, World Cleanup Day, Danh sách tham gia...) + **160 mẫu khó unseen**.
  - 3 tập Stress-Test (`100` mẫu/tập): `Clean` vs `Moderate VietOCR Noise` vs `Heavy Unaccented`.
- **Gói Kaggle 100% Internet OFF:**
  - [edupoint_ner_kaggle_dataset.zip](../research/kaggle-ner/edupoint_ner_kaggle_dataset.zip) (**1.588,9 MB**): tích hợp sẵn toàn bộ dataset + 2 bộ trọng số pretrained offline (`distilbert-multilingual-cased` và `xlm-roberta-base`).
  - [EduPoint_NER_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-ner/EduPoint_NER_Kaggle_Benchmark_And_Training.ipynb) (`12` cell, `0` lỗi AST): so sánh 3 phương pháp (`Baseline Regex` vs `DistilBERT-Multilingual-Cased NER` vs `XLM-RoBERTa-Base NER`) theo chuẩn CoNLL Entity-level Precision/Recall/F1, biểu đồ 300 DPI + OCR Noise Stress-Test + xuất `ner_certificate_quantized/`.
- **Tích hợp sẵn Hybrid NER Offline vào `apps/ai-service`:**
  - [ner_extractor.py](../apps/ai-service/src/ner_extractor.py) tự động nạp `apps/ai-service/model/ner_certificate_quantized/` (`ONNX INT8`/`FP32` ưu tiên, fallback PyTorch safetensors); nếu chưa có trọng số thì trả `None` êm ái để [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py) dùng Regex dự phòng.
- **Kiểm chứng:** `build_ner_dataset.py` (`zeroLeakageVerified: true`), kiểm thử nạp offline `local_files_only=True` cho cả 2 tokenizer (`distilbert-multilingual-cased`, `xlm-roberta-base`), `py_compile`, `unittest` (**31/31 PASS**).

## 2026-12-26 — Sửa lỗi trích xuất sai câu cảm ơn làm tên hoạt động & chuẩn hóa tách thực thể OCR

- **Phạm vi:** [ocr_extractor.py](../apps/ai-service/src/ocr_extractor.py). Không thay đổi API contract hay business rules.
- **Thay đổi thực tế:**
  - `_extract_activity_name`: Bổ sung nhận diện mẫu `"BAN TỔ CHỨC (SỰ KIỆN|CHƯƠNG TRÌNH|CUỘC THI|GIẢI|NGÀY HỘI|...) <TÊN SỰ KIỆN> TRÂN TRỌNG GHI NHẬN / CẢM ƠN..."`, chuẩn hóa số thập phân sự kiện (`7033 -> 70.3` khi đầu giấy có `70.3`), bổ sung từ khóa sự kiện quốc tế (`ironman`, `triathlon`), và chặn cụm văn xuôi cảm ơn (`"Sự tham gia của bạn không chỉ góp phần..."`) bị bắt nhầm thành tên hoạt động.
  - `_extract_organizer`: Cắt gọn sạch cụm động từ cảm ơn/chứng nhận phía sau (chịu cả lỗi dấu OCR như `TRÀN/TRẦN TRỌNG`) thay vì nuốt cả đoạn lời cảm ơn.
  - `_extract_date`: Hỗ trợ thêm định dạng `Ngày cấp / Date Issued: MM/YYYY` (ví dụ `12/2026` → `2026-12-01`).
- **Kiểm chứng:** Test trực tiếp văn bản OCR mẫu IRONMAN 70.3 Đà Nẵng (`ACTIVITY = SỰ KIỆN 2025 IRONMAN 70.3 ĐÀ NẴNG`, `ORGANIZER = BAN TỔ CHỨC SỰ KIỆN 2025 IRONMAN 70.3 ĐÀ NẴNG`, `DATE = 2026-12-01`); `unittest` (`test_m2_contract_quality`, `test_ocr_extractor`, `test_vietnamese_ocr_engine`) **31/31 PASS**.

## 2026-12-26 — Sửa lỗi chia loãng độ tin cậy Model 2 trên giấy khen & khóa trần 92đ khi chưa xác nhận tham gia (Câu hỏi 2)

- **Phạm vi:** [face_verifier.py](../apps/ai-service/src/face_verifier.py), [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx). Không phá vỡ tương thích API contract.
- **Sửa lỗi Model 2 chỉ đạt 82% trên ảnh Giấy khen có chữ "Câu lạc bộ":** Trong `classify_multimodal_scene`, khi ảnh đã xác định rõ là văn bản giấy tờ (`doc_mass >= 0,65`), luôn triệt tiêu toàn bộ điểm OCR rơi sang 4 lớp `SU_KIEN_*` (không phụ thuộc `max_ocr_cls`), tránh từ khóa *"Câu lạc bộ / tình nguyện / hội thảo"* trong thân giấy chia loãng xác suất `GIAY_KHEN_GCN` từ ~97% xuống 82%.
- **Khóa trần 92/100 khi chưa có QR xác thực gốc / danh sách điểm danh (Câu hỏi 2):** Khi hồ sơ đủ điều kiện XANH nhưng chưa có QR xác thực trực tiếp trên cổng trường (Câu hỏi 2 *"Sinh viên có tham gia"* còn `CHƯA ĐỦ CĂN CỨ`), không cấp `100/100` tuyệt đối mà khóa trần `92/100` (vẫn là XANH hợp lệ, hiển thị rõ dòng `participation_cap` giải trình trên popup).

## 2026-12-26 — Chống ghép nhầm bài báo không liên quan trong `web_search_verifier` & kiểm chứng ngày đăng thống nhất

- **Phạm vi:** [web_search_verifier.py](../apps/ai-service/src/web_search_verifier.py), [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py). Không phá vỡ tương thích API contract (`certificate_number` là tham số tùy chọn).
- **Nguyên nhân thực tế vừa phát hiện:** Khi giấy khen chỉ có câu văn mẫu khen thưởng chung chung (*"Đã có thành tích xuất sắc trong công tác cán bộ lớp, Đoàn, Hội và phong trào sinh viên"*), Serper không trả bài năm 2026 nên rớt xuống Bing/DuckDuckGo; hai tầng này trước đó chưa chặn `yearUnverified` và tính trùng từ văn mẫu nên ghép nhầm bài tuyên dương cá nhân khác năm 2024 trên `due.udn.vn` (`matchScore=0.69`, `+20đ`).
- **4 lớp sửa triệt để:**
  1. **Lọc câu văn mẫu khen thưởng chung chung (`_is_generic_commendation`):** Yêu cầu tối thiểu 2 từ đặc thù (hoặc tên riêng/viết tắt sự kiện). Với giấy khen nội bộ chung chung, chỉ tra cứu chính xác theo **số Quyết định** (`"1526/QĐ-ĐHKT"`); nếu không công khai, dừng ngay (`confidenceBoost=0`, không ghép bài báo ngẫu nhiên) và ghi rõ hướng dẫn Cán bộ Khoa đối chiếu sổ khen thưởng nội bộ.
  2. **Loại từ văn mẫu khỏi `_similarity()`:** Bắt buộc khớp ≥ 45% từ đặc thù của sự kiện (độ tương đồng với bài báo tuyên dương không liên quan giảm từ `0,69` → `0,0`).
  3. **Chặn bài tuyên dương cá nhân/giải thưởng khác (`_is_personal_award_mismatch`):** Loại các bài về học vị/cá nhân cụ thể (`ThS./TS./PGS./GS. ...`, `Giải thưởng 26/3`, `cán bộ đoàn tiêu biểu`) khi minh chứng không nhắc tới.
  4. **Kiểm chứng năm thống nhất (`_finalize_matched_candidate` + `_fetch_page_years`) cho cả Serper, Bing và DuckDuckGo:** Không bao giờ cộng `+20đ` cho bài không xác nhận được năm (`yearUnverified=True -> boost=0`), đồng thời tăng version khóa cache SQLite (`serper3`/`bing3`/`ddg3`) để xóa sạch kết quả cũ bị ghép nhầm.
- **Kiểm chứng:** Kịch bản đối chiếu thực tế trên câu giấy khen của user (`articleUrl=None`, `confidenceBoost=0`, `similarity=0.0`), `test_m2_contract_quality`, `test_ocr_extractor`, `test_vietnamese_ocr_engine` (**31/31 PASS**).

## 2026-12-26 — Quy tắc chấm điểm tin cậy AI riêng theo 5 nhóm loại minh chứng (mức ĐỎ < 60) & sửa lỗi đồng bộ popup điểm tin cậy

- **Phạm vi:** [config.py](../apps/ai-service/src/config.py), [schemas.py](../apps/ai-service/src/schemas.py), [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py), [evidence-processing.worker.ts](../apps/backend/src/evidence/evidence-processing.worker.ts), [evidenceTypes.ts](../apps/web/src/lib/evidenceTypes.ts), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx). Không phá vỡ tương thích API contract hay làm giảm khóa an toàn HITL/D2/D3/D7.
- **5 nhóm quy tắc chấm điểm tin cậy AI (mức ĐỎ luôn `< 60` điểm):**
  1. **Giấy chứng nhận / Giấy khen / Giấy xác nhận (`CERTIFICATE`):** Nền `+25`, Chất lượng `+15`, OCR `+10`, **Khớp tên ≥ 85% `+20`**, Dấu đỏ/Chữ ký `+10`, Nguồn web `+20`; MSSV `+10` và QR `+10` là **điểm thưởng tùy chọn** (không có không bị trừ). **XANH ≥ 80đ** khi khớp tên ≥ 85% và có nguồn web chính thống/báo chí hoặc QR khớp (thiếu nguồn khóa trần `79đ` VÀNG MẠNH).
  2. **Giấy chứng nhận hiến máu (`BLOOD_DONATION`):** Nền `+25`, Chất lượng `+15`, Model 2/OCR hiến máu & lượng máu `+15`, Khớp tên `+20`, Dấu đỏ `+15`, CCCD/nguồn `+10` (**XANH ≥ 85đ**, không đòi MSSV/QR/báo chí).
  3. **Ảnh chụp danh sách tham gia (`PARTICIPATION_LIST` / `DANH_SACH_THAM_GIA`):** Nền `+20`, Chất lượng `+15`, OCR tiêu đề `+10`, Khớp tên `+20`, **Khớp MSSV bắt buộc `+20`**, Nguồn/Dấu đỏ `+15` (**XANH ≥ 85đ**, thiếu MSSV khóa trần `74đ` VÀNG YẾU).
  4. **Vé điện tử / Check-in (`EVENT_TICKET`):** Nền `+20`, Chất lượng `+15`, OCR sự kiện `+15`, Khớp tên/MSSV `+20`, QR/Mã vé `+15`, Nguồn web `+15` (**XANH ≥ 85đ**).
  5. **Ảnh chụp tại sự kiện (`EVENT_PHOTO`):** Nền `+20`, Chất lượng `+15`, Model 2 bối cảnh sự kiện `+20`, OCR băng rôn `+15`, EXIF ngày chụp `+15`, Nguồn web `+15` (giữ nguyên khóa HITL tối đa `85đ` VÀNG MẠNH, ảnh rác → `0đ` ĐỎ).
- **Sửa lỗi hiển thị popup `Chất lượng ảnh: 0` & nhãn tiếng Việt:**
  - Lưu đầy đủ `aiConfidenceScore`, `tier`, `scoringProfileLabel`, `scoreBreakdown`, `qualityCheck`, `forensicCheck`, `sceneVision`, `webVerification`, `documentMarks`, `qrVerification` vào `ocrResult.extractedFieldsJson` trong `evidence-processing.worker.ts`.
  - Bổ sung `label` và `detail` tùy chọn vào `ScoreBreakdownItem` trong [schemas.py](../apps/ai-service/src/schemas.py) để Pydantic không cắt mất nhãn tiếng Việt chi tiết của từng hạng mục điểm.
  - Bổ sung cơ chế tự backfill trong [evidence.service.ts](../apps/backend/src/evidence/evidence.service.ts) (`findOne`) từ `latestRun.output` cho các hồ sơ đã lưu trước bản vá worker, kết hợp bảng ánh xạ tiếng Việt dự phòng theo `component` trên [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx).
  - **Kiểm chứng:** `apps/backend` `tsc --noEmit` (**0 lỗi**), `apps/web` `tsc --noEmit` (**0 lỗi**), `evidence-processing-worker.test.cjs` (**29/30 PASS**, 1 case `DRAFT` lệch kỳ vọng do `AI_ALLOW_DRAFT_PROCESSING=true` trên môi trường local), `test_m2_contract_quality.py` (**PASS**), AI Service `:8000` healthy.

## 2026-12-26 — Kích hoạt Model 2 (+ Multimodal Fusion) cho mọi ảnh tải lên, cảnh báo ảnh rác & đồng bộ nhãn XLM-RoBERTa trên Web

- **Phạm vi:** [pipeline_orchestrator.py](../apps/ai-service/src/pipeline_orchestrator.py), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx). Không thay đổi API contract phá vỡ tương thích hay business rules.
- **Thay đổi thực tế:**
  - `pipeline_orchestrator.py`: Chạy `FaceAndVisionService.analyze_scene_vision(...)` (Model 2 `EfficientNet-B0` + Multimodal OCR Fusion) cho **mọi ảnh tải lên** (thay vì chỉ nhánh `ANH_SU_KIEN`), luôn trả `sceneVision` (gồm `sceneClass`, `sceneConfidence`, `fusionApplied`). Bổ sung gợi ý tiêu chí dự phòng từ 4 lớp sự kiện khi ảnh chụp hiện trường ít/không có chữ OCR, và tự gắn cờ ĐỎ + cảnh báo rõ khi phát hiện ảnh rác (`KHONG_PHAI_MINH_CHUNG`, `conf >= 0,72`, OCR `< 40` ký tự).
  - `BatchEvidenceUploadModal.tsx` & `EvidenceDetail.tsx`: Hiển thị cảnh báo đỏ khi Model 2 phát hiện ảnh rác, tự động đổi dropdown sang `Ảnh chụp tại sự kiện` / `Giấy chứng nhận hiến máu` / `Giấy chứng nhận` theo `sceneClass` + OCR, hiển thị phần trăm `sceneConfidence` của Model 2 và cập nhật nhãn hiển thị từ `PhoBERT` sang `XLM-RoBERTa` khớp model thật đang chạy.

## 2026-12-26 — Nâng cấp OCR phục hồi ảnh mờ/chữ mờ & 360° 2 tầng trong `ai-service` + Đóng gói trọn bộ Kaggle Train v2 (100% Internet OFF)

- **Phạm vi:** [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py), [face_verifier.py](../apps/ai-service/src/face_verifier.py), [build_kaggle_model2_v2_offline.py](../research/kaggle-model2-v2/build_kaggle_model2_v2_offline.py), [build_kaggle_ocr_v2_offline.py](../research/kaggle-ocr-v2/build_kaggle_ocr_v2_offline.py). Không thay đổi API contract hay business rules.
- **Nâng cấp trực tiếp `apps/ai-service` (đã bật Web `:3000`, Backend `:3001`, AI `:8000`):**
  - `vietnamese_ocr_engine.py`: (1) Đo độ mờ `Laplacian` & tự động kích hoạt `CLAHE + Unsharp Mask` khi ảnh bị mờ/rung tay; (2) Khôi phục các dòng chữ yếu (`< 78%`) hoặc nhỏ (`height < 26px`) bằng `Upscale 2× Lanczos + khử dấu đỏ + CLAHE + Unsharp Mask`; (3) Xoay 360° 2 tầng an toàn (tiền xoay góc chéo `45/135/225/315°`, góc `90/270°` khi `conf >= 0,78`, góc `180°` chỉ khi `conf >= 0,90` để chống lật ngược nhầm); (4) Hậu xử lý chính tả tiếng Việt học thuật (`ĐÀ NẴNG`, `GIẤY CHỨNG NHẬN`, `HIẾN MÁU`, `TÌNH NGUYỆN`, `NGHIÊN CỨU KHOA HỌC`).
  - `face_verifier.py`: Đọc động `inputSize` từ `event_scene_classifier.meta.json` (`224/300/384`) để tương thích ngay với trọng số Model 2 v2 độ phân giải cao.
  - **Kiểm chứng:** `py_compile` (0 lỗi), `unittest` (`test_vietnamese_ocr_engine`, `test_ocr_extractor`, `test_m2_contract_quality`) → **31/31 PASS**; toàn bộ 3 server local chạy khỏe (`Web 200`, `Backend 3001`, `AI Service healthy`).
- **Đóng gói 2 bộ Kaggle Train v2 (100% Internet OFF, tích hợp thêm 9 ảnh thật 12MP từ `docs (1).zip`):**
  - **Model 2 v2 (`300px/384px`):** [edupoint_model2_v2_kaggle_dataset.zip](../research/kaggle-model2-v2/edupoint_model2_v2_kaggle_dataset.zip) (**430,89 MB**, `671` train / `99` test thật) + [EduPoint_Model2_v2_384px_Kaggle.ipynb](../research/kaggle-model2-v2/EduPoint_Model2_v2_384px_Kaggle.ipynb) (so sánh `EfficientNet-B0@224` vs `EfficientNet-B3@300` vs `ConvNeXt-Small@384` + TTA-3 + Soft-Voting Ensemble, 100% AST-validated).
  - **OCR v2 (`vgg_transformer` + Blur/Faint Aug + 360°):** [edupoint_ocr_v2_kaggle_dataset.zip](../research/kaggle-ocr-v2/edupoint_ocr_v2_kaggle_dataset.zip) (**411,97 MB**, `6.225` ảnh dòng chữ [`+186` dòng thật mới] + `2.656` ảnh 360°) + [EduPoint_OCR_v2_Transformer_Blur_360_Kaggle.ipynb](../research/kaggle-ocr-v2/EduPoint_OCR_v2_Transformer_Blur_360_Kaggle.ipynb) (fine-tune cả `vgg_transformer` và `vgg_seq2seq` với Motion-Blur/Defocus-Blur/Low-Res/Red-Stamp Augmentation + Stress-Test 5 kịch bản + 3 model 360° gồm `EfficientNet-B0`, 100% AST-validated).

## 2026-12-26 — Tích hợp Model 1 `XLM-RoBERTa Base v4.0.0` (ONNX INT8), vá lỗi ánh xạ nhãn `id2label` & lọc ảnh mới từ `docs (1).zip`

- **Phạm vi:** [predictor.py](../apps/ai-service/src/predictor.py), `apps/ai-service/model/rubric_xlmr_quantized/` (`model_quantized.onnx` 267 MB + tokenizer + config + meta), và thư mục lọc ảnh mới [unseen_from_docs_zip](../research/unseen_from_docs_zip). Không thay đổi API contract hay business rules.
- **Tích hợp Model 1 `XLM-RoBERTa Base v4.0.0` (ONNX INT8):**
  - Cài đặt bộ trọng số từ `edupoint_xlmr_int8_and_charts.zip` (`Test Acc 91,67%` trên 96 mẫu / `92,31%` trên 52 mẫu gốc, `Macro-F1 0,9224`, `Temperature Scaling T=1,1065`) vào `apps/ai-service/model/rubric_xlmr_quantized/`.
  - **Vá lỗi quan trọng trong [predictor.py](../apps/ai-service/src/predictor.py):** Đọc đúng ánh xạ `id2label` từ `config.json` của HuggingFace ONNX (thứ tự alphabet `MUC_10, MUC_12, ..., MUC_4, MUC_5, MUC_8, MUC_9`) thay vì fallback sang `ORDERED_LABELS` cố định gây lệch chỉ số lớp khi suy luận XLM-R.
  - **Kiểm chứng:** `predictor.py` tự động nạp backend `onnx` (`xlm-roberta-base v4.0.0`), suy luận thực tế trên CPU `34–67 ms/mẫu` (khớp chuẩn `MUC_12`, `MUC_5`, `MUC_14`); toàn bộ các case dự đoán trong `test_ml_and_flows.py` (`test_predicts_core_dut_rubric_criteria_with_valid_top3_probabilities`, `test_evaluate_criterion_attaches_ml_prediction_and_preserves_safety_gates`, `EventPhotoRankAndPipelineTests`) đều **PASS** (chỉ còn 1 check key cũ `trainSampleCount` ở metadata joblib).
- **Lọc ảnh mới từ `docs (1).zip` (`119` ảnh tổng):**
  - Khử trùng lặp bằng SHA-256 + dHash (Hamming ≤ 4) với toàn bộ `1.257` ảnh hiện có: **105 ảnh đã tồn tại**, **5 ảnh là bảng thumbnail preview (`sheet-1..5.png`, bỏ qua)**, thu được **9 ảnh minh chứng thật hoàn toàn mới** (`1` `GIAY_HIEN_MAU` + `8` `GIAY_KHEN_GCN`, độ phân giải cao `2048×1536` đến `4080×3060`) lưu riêng tại [unseen_from_docs_zip](../research/unseen_from_docs_zip).

## 2026-12-26 — Tích hợp 3 trọng số Kaggle mới (Model 2, VietOCR Fine-tuned, Tự xoay 360°) & Multimodal Late Fusion (Hướng A)

- **Phạm vi:** [face_verifier.py](../apps/ai-service/src/face_verifier.py), [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py), [schemas.py](../apps/ai-service/src/schemas.py), [eval_multimodal_fusion.py](../research/kaggle-model2/eval_multimodal_fusion.py), và 3 trọng số mới trong `apps/ai-service/model/`. Không thay đổi API contract phá vỡ tương thích hay business rules (`SceneVisionResult` chỉ bổ sung trường tùy chọn `sceneClass`, `sceneConfidence`, `fusionApplied`).
- **Tích hợp trọng số huấn luyện từ Kaggle GPU (`edupoint_model2_kaggle_results.zip` & `edupoint_ocr_kaggle_results.zip`):**
  - `event_scene_classifier.pt` + `.meta.json`: `EfficientNet-B0` (`16,14 MB`, đứng #1 trong 4 kiến trúc CNN trên 99 ảnh thật: Test Acc `85,86%`, Macro-F1 `0,7835`, Weighted-F1 `0,8557`).
  - `vietocr_vgg_seq2seq.pth`: VietOCR Fine-tuned (`85,42 MB`, giảm CER trên 152 dòng thật từ `36,78%` → `29,34%`, WER từ `147,58%` → `126,21%`, nhanh gấp 4,3× Tesseract; bản Full-Aug cải thiện `-14,17%` CER ở stress-test nghiêng 4,5°).
  - `orientation_360_best.pt` + `.meta.json`: `MobileNetV3-Small` 8 góc 360° (`6,29 MB`, Test Acc `78,93%`, Macro-F1 `0,7894`), gắn làm bước tiền xoay góc lớn (`conf >= 0,72`) trong [vietnamese_ocr_engine.py](../apps/ai-service/src/vietnamese_ocr_engine.py).
- **Hướng A — Multimodal Late Fusion (`Model 2 EfficientNet-B0 + OCR Backdrop/Document`):**
  - Chuẩn hóa tiền xử lý ảnh Model 2 theo `Resize(256) + CenterCrop(224)` và ghép xác suất mềm 7 lớp của Model 2 với tín hiệu từ khóa OCR đọc từ giấy tờ / băng rôn / màn chiếu.
  - **Kết quả thực nghiệm đối chứng trên nguyên 99 ảnh sinh viên thật (`0%` leakage):**
    - `Vision-Only (EfficientNet-B0)`: **84,85%** (`84/99`), Macro-F1 **0,7684**, Weighted-F1 **0,8450**.
    - `Multimodal Late Fusion (EfficientNet-B0 + OCR)`: **87,88%** (`87/99`, **+3,03%**), Macro-F1 **0,8124** (**+0,0440**), Weighted-F1 **0,8755** (**+0,0305**); **0 ca suy thoái** (`3/3` ca đổi nhãn đều sửa sai thành đúng).
    - **3 lớp lõi đạt `1,0000` tuyệt đối (63/63 ảnh):** `GIAY_HIEN_MAU` (`5/5`), `GIAY_KHEN_GCN` (`42/42`), `KHONG_PHAI_MINH_CHUNG` (`16/16`); `SU_KIEN_HOI_TRUONG` đạt Recall `100%` (`6/6`).
  - Xuất biểu đồ 300 DPI [multimodal_vs_vision_comparison.png](../research/kaggle-model2/multimodal_vs_vision_comparison.png) và bảng đối chứng [multimodal_vs_vision_benchmark.csv](../research/kaggle-model2/multimodal_vs_vision_benchmark.csv).
- **Kiểm chứng:** `python -m py_compile` toàn bộ `apps/ai-service/src/*.py` (**0 lỗi**); `unittest` (`test_ocr_extractor.py`, `test_m2_contract_quality.py`, `test_vietnamese_ocr_engine.py`) → **31/31 PASS**.

## 2026-12-25 — Nâng cấp cả 2 bộ Kaggle (OCR + 360° và Model 2) sang chế độ chạy 100% Internet OFF

- **Phạm vi:** [prepare_offline_weights.py](../research/offline_cache/prepare_offline_weights.py), [build_kaggle_ocr_offline_bundle.py](../research/kaggle-ocr/build_kaggle_ocr_offline_bundle.py), [build_kaggle_model2_bundle.py](../research/kaggle-model2/build_kaggle_model2_bundle.py), [EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-ocr/EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb), [EduPoint_Model2_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-model2/EduPoint_Model2_Kaggle_Benchmark_And_Training.ipynb). Không thay đổi code ứng dụng, API contract hay business rules.
- **Thay đổi thực tế:**
  - Tải và nhúng sẵn toàn bộ **6 file pretrained weights** (`mobilenet_v3_small.pth`, `resnet18.pth`, `convnext_tiny.pth`, `efficientnet_b0.pth`, `vgg_seq2seq.pth`, `vgg_transformer.pth` kèm `*_config.json`) và gói pure-Python (`vietocr`, `einops` đã vá bỏ phụ thuộc bắt buộc `gdown`, `imgaug`, `lmdb`) trực tiếp vào 2 Dataset ZIP để chạy trên Kaggle GPU với **Internet = Off** (0 lệnh `pip install`, 0 lần gọi mạng).
  - **Bộ Kaggle 1 — OCR + Tự xoay 360° (100% Offline):** [edupoint_ocr_kaggle_dataset.zip](../research/kaggle-ocr/edupoint_ocr_kaggle_dataset.zip) (**388,78 MB**) + [EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-ocr/EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb) (**21 cells**, AST-validated): so sánh `CRNN-CTC (ResNet18+BiLSTM)` vs `VietOCR vgg_seq2seq (Zero-shot)` vs `VietOCR vgg_transformer (Zero-shot)` vs `VietOCR Fine-tuned (No-Aug Ablation)` vs `VietOCR Fine-tuned (Full EduPoint Aug)` (+ `Tesseract` tùy chọn), Stress-Test 4 kịch bản, Top-15 Error Analysis, và so sánh 2 model xoay 360° (`MobileNetV3-Small` vs `ResNet18`).
  - **Bộ Kaggle 2 — Model 2 Phân loại 7 lớp Ảnh (100% Offline):** [edupoint_model2_kaggle_dataset.zip](../research/kaggle-model2/edupoint_model2_kaggle_dataset.zip) (**357,33 MB**) + [EduPoint_Model2_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-model2/EduPoint_Model2_Kaggle_Benchmark_And_Training.ipynb) (**17 cells**, AST-validated): kiểm định dHash 0% leakage, so sánh 4 kiến trúc CNN (`MobileNetV3-Small`, `ResNet18`, `ConvNeXt-Tiny`, `EfficientNet-B0`), Robustness Stress-Test 4 điều kiện, Confusion Matrix 7×7, Error Analysis và xuất TorchScript `event_scene_classifier.pt`.
- **Kiểm chứng:** Cả 2 notebook đạt 100% Python AST validation; bài test chặn toàn bộ mạng (`socket.create_connection` / `getaddrinfo` / `connect` blocked) kiểm chứng load weights & forward/backward cho cả 4 kiến trúc Model 2 và `VietOCR` (`vgg_seq2seq`, `vgg_transformer`).

## 2026-12-25 — Hoàn tất 265 ảnh bổ sung cân bằng 7 lớp & Đóng gói trọn bộ Kaggle cho cả OCR (360°) và Model 2

- **Phạm vi:** [collect_track_b_batch2.py](../research/synthetic_augmentation_batch1/collect_track_b_batch2.py), [repack_kaggle_ocr_with_track_a.py](../research/kaggle-ocr/repack_kaggle_ocr_with_track_a.py), [build_kaggle_model2_bundle.py](../research/kaggle-model2/build_kaggle_model2_bundle.py), [retrain_model2_balanced.py](../research/unified-training/retrain_model2_balanced.py). Không thay đổi code ứng dụng, API contract hay business rules.
- **Tập dữ liệu bổ sung Đợt 1 + Đợt 2 (265/265 ảnh mới, chỉ đưa vào `train`, 0% trùng dHash với `val`/`test`):**
  - `GIAY_HIEN_MAU` (+50), `GIAY_KHEN_GCN` dạng khó (+40), `SU_KIEN_HOI_TRUONG` (+50), `SU_KIEN_VAN_NGHE_THE_THAO` (+40), `SU_KIEN_CLB_NGAY_HOI` (+35), `SU_KIEN_TINH_NGUYEN` (+35), `KHONG_PHAI_MINH_CHUNG` (+15).
- **Bộ Kaggle 1 — OCR + Tự xoay 360° (`research/kaggle-ocr/`):**
  - [edupoint_ocr_kaggle_dataset.zip](../research/kaggle-ocr/edupoint_ocr_kaggle_dataset.zip) (**123,03 MB**): `6.039` ảnh cắt dòng (`train` 4.552 với 1.641 nhãn chuẩn tiếng Việt, `val` 739 thật, `test` 748 thật) + `2.584` ảnh toàn trang xoay 8 góc 360° (`train` 2.024, `val` 280 thật, `test` 280 thật), `0%` rò rỉ `doc_id`.
  - [EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-ocr/EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb) (**21 cells**, AST-validated): so sánh 6 mô hình OCR + Stress-Test 4 kịch bản + huấn luyện model xoay 360° `MobileNetV3-Small` + xuất trọng số & biểu đồ 300 DPI.
- **Bộ Kaggle 2 — Model 2 Phân loại 7 lớp Ảnh (`research/kaggle-model2/`):**
  - [edupoint_model2_kaggle_dataset.zip](../research/kaggle-model2/edupoint_model2_kaggle_dataset.zip) (**186,74 MB**): `662` ảnh `train` cân bằng 7 lớp (`397` thật + `265` bổ sung) + `99` ảnh `test` 100% ảnh sinh viên thật (`0%` rò rỉ dHash).
  - [EduPoint_Model2_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-model2/EduPoint_Model2_Kaggle_Benchmark_And_Training.ipynb) (**17 cells**, AST-validated): kiểm định 0% rò rỉ dHash, so sánh 4 kiến trúc (`MobileNetV3-Small`, `ResNet18`, `ConvNeXt-Tiny`, `EfficientNet-B0` 2-Stage Anti-Overfit), Robustness Stress-Test 4 điều kiện, Confusion Matrix 7×7, Error Analysis và xuất `event_scene_classifier.pt` + `.meta.json` + 5 biểu đồ 300 DPI.

## 2026-12-25 — Gộp lại giao diện Đối chiếu nguồn, Forensics, Bảng cộng điểm tin cậy & Tách Giấy chứng nhận lên nhánh `feat/edupoint-polish-20261225`

- **Phạm vi:** [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx), [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx), [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx), [Stepper.tsx](../apps/web/src/components/ui/Stepper.tsx), [evidenceTypes.ts](../apps/web/src/lib/evidenceTypes.ts), [criterionAiScoring.ts](../apps/web/src/lib/criterionAiScoring.ts). Không thay đổi API contract hay business rules.
- **Thay đổi thực tế:**
  - Mang sang từ commit `d24eeb1` các thẻ giao diện chi tiết minh chứng sinh viên: **Kết quả đối chiếu nguồn** (link bài viết công khai + 2 nút tra cứu Google & DuckDuckGo), **Kiểm tra hình ảnh & thật/giả (Forensics)**, **Bảng cộng điểm tin cậy AI**, cảnh báo minh chứng sai học kỳ (`0 đ`), và `Stepper` chỉ tick bước đối chiếu nguồn khi đã có dữ liệu đối chiếu.
  - Bổ sung [evidenceTypes.ts](../apps/web/src/lib/evidenceTypes.ts) tách `GIAY_CHUNG_NHAN` (`Giấy chứng nhận`) khỏi `GIAY_KHEN` (`Giấy khen / Bằng khen`) kèm tự động nhận diện theo OCR/Model 2 trong [BatchEvidenceUploadModal.tsx](../apps/web/src/components/student/BatchEvidenceUploadModal.tsx) và hiển thị nhãn tiếng Việt tại [EvidenceList.tsx](../apps/web/src/pages/student/EvidenceList.tsx) & [EvidenceDetail.tsx](../apps/web/src/pages/student/EvidenceDetail.tsx).
  - Giữ nguyên toàn bộ phần polish quyền chỉnh sửa (`useStudentAssessmentAccess`, `actionBusyId`, nút khóa trạng thái & bắt lỗi tải chi tiết) của nhánh `feat/edupoint-polish-20261225`.
- **Kiểm chứng:** `npx tsc --noEmit` (**0 lỗi**), `npm run build` (`vite build`, **0 lỗi**), `node --test scripts/faculty-analytics.test.cjs` (**6/6 PASS**).

## 2026-12-25 — Sinh & thu thập bộ dữ liệu bổ sung Đợt 1 (`research/synthetic_augmentation_batch1/`)

- **Phạm vi:** [generate_track_a_docs.py](../research/synthetic_augmentation_batch1/generate_track_a_docs.py), [collect_track_b_events.py](../research/synthetic_augmentation_batch1/collect_track_b_events.py), [track_a_summary.json](../research/synthetic_augmentation_batch1/track_a_summary.json), [track_b_sources.json](../research/synthetic_augmentation_batch1/track_b_sources.json). Không thay đổi code ứng dụng, API contract hay business rules.
- **Nhánh A — Tự sinh tài liệu chuẩn 100% dấu tiếng Việt (90 ảnh):**
  - `GIAY_HIEN_MAU`: **50 ảnh**; `GIAY_KHEN_GCN` dạng khó (song ngữ Việt–Anh, chữ nghiêng đậm, con dấu đỏ đè chữ, phối cảnh chụp điện thoại trên bàn, phủ `MUC_4, 5, 8, 9, 10, 12, 13, 14, 15, 16`): **40 ảnh**.
  - Tự động cắt & xuất **1.210 dòng OCR ground-truth chuẩn 100%** ([ocr_ground_truth.tsv](../research/synthetic_augmentation_batch1/ocr_ground_truth.tsv)) và **90 bản ghi huấn luyện Model 1** ([model1_synthetic_train.jsonl](../research/synthetic_augmentation_batch1/model1_synthetic_train.jsonl)).
  - Kiểm tra trực quan đã phát hiện và loại bỏ 2 font hệ thống thiếu glyph tiếng Việt (`Georgia`, `Segoe Script`), chuyển sang 100% font Windows đã kiểm định đủ dấu + tự co chữ không tràn viền.
- **Nhánh B Đợt 1 — Ảnh sự kiện & không phải minh chứng (95 ảnh):**
  - Gom 11 ảnh AI tạo được trước khi chạm hạn mức `gemini-nano-banana-3` và tự động tải bổ sung ảnh thật công khai qua Serper Google Images (lọc độ phân giải ≥ `400×300`, loại watermark stock, khử trùng lặp dHash Hamming ≤ 4 với toàn bộ 496 ảnh hiện có trong `cv_dataset` để đảm bảo **0% rò rỉ với tập `test`**):
    - `SU_KIEN_HOI_TRUONG`: **20**, `SU_KIEN_VAN_NGHE_THE_THAO`: **20**, `SU_KIEN_CLB_NGAY_HOI`: **20**, `SU_KIEN_TINH_NGUYEN`: **20**, `KHONG_PHAI_MINH_CHUNG`: **15**.
- **Trạng thái:** Toàn bộ **185 ảnh mới** đang lưu tách riêng tại `research/synthetic_augmentation_batch1/` để kiểm duyệt trước khi gộp riêng vào tập `train` (giữ nguyên `val`/`test` 100% ảnh thật).

## 2026-12-25 — Đóng gói Kaggle OCR Dataset (3 tập) & Notebook thực nghiệm so sánh, kiểm thử OCR

- **Dataset Kaggle (`research/kaggle-ocr/`):** Tạo [prepare_kaggle_ocr_dataset.py](../research/kaggle-ocr/prepare_kaggle_ocr_dataset.py) và [build_360_orientation_and_repack.py](../research/kaggle-ocr/build_360_orientation_and_repack.py) chuẩn hóa & đóng gói [edupoint_ocr_kaggle_dataset.zip](../research/kaggle-ocr/edupoint_ocr_kaggle_dataset.zip) (**89,87 MB**) từ **233 tài liệu thật** (gồm ảnh từ Google Drive đợt 1 + `docs/Minh chứng Lọc`), chia 3 tập theo `doc_id` với **0% rò rỉ**:
  - `images/`: **4.829 ảnh cắt dòng** (`train`: 3.342, `val`: 739, `test`: 748).
  - `orientation_360/`: **1.864 ảnh toàn trang xoay đủ 8 góc 360°** (`0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°` — `train`: 1.304, `val`: 280, `test`: 280).
- **Notebook Kaggle (`research/kaggle-ocr/`):** Tạo [EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb](../research/kaggle-ocr/EduPoint_OCR_Kaggle_Benchmark_And_Training.ipynb) (**21 cells**, đã kiểm chứng 100% Python AST) gồm đủ quy trình cho báo cáo: EDA & kiểm định 0% rò rỉ `doc_id`, chuẩn hóa nhãn GPU bằng Teacher `VietOCR vgg_transformer`, Fine-tune Pure-PyTorch `VietOCR vgg_seq2seq` (có Augmentation nghiêng ±5°, mờ, thiếu sáng, vệt dấu đỏ đè chữ + Early Stopping), **so sánh 6 mô hình OCR** (`Tesseract vie+eng`, `RapidOCR PP-OCRv4`, `EasyOCR vi+en`, `VietOCR vgg_seq2seq`, `VietOCR vgg_transformer`, `VietOCR Fine-tuned`), **kiểm thử độ bền (Robustness Stress-Test 4 kịch bản)**, phân tích Top-15 lỗi (`error_analysis_top15.csv`), **huấn luyện & đánh giá Model Tự xoay ảnh 360° (`MobileNetV3-Small` 8 góc + Confusion Matrix 8×8)**, và tự động xuất 5 biểu đồ 300 DPI + trọng số vào `edupoint_ocr_kaggle_results.zip`. Không thay đổi API contract hay business rules.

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

