import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import { Criterion } from '../../types';
import { toast } from '../ui/Toast';

interface BatchEvidenceUploadModalProps {
  open: boolean;
  onClose: () => void;
  termId: string;
  user: { fullName: string; studentCode?: string };
  criteria: Criterion[];
  onSaved: () => Promise<void> | void;
}

interface BatchItem {
  localId: string;
  file: File;
  fileData: string;
  previewUrl: string;
  evidenceType: string;
  declaredActivityName: string;
  participationDate: string;
  declaredRole: string;
  criterionId: string;
  aiStatus: 'IDLE' | 'ANALYZING' | 'DONE' | 'FAILED';
  aiConfidence: number | null;
  aiNote: string;
  aiNameMatchRatio: number | null;
}

const MAX_FILES = 15;
const MAX_SIZE_BYTES = 8 * 1024 * 1024;

const EVIDENCE_TYPE_OPTIONS = [
  { value: 'GIAY_KHEN', label: 'Giấy khen / Giấy chứng nhận' },
  { value: 'GIAY_XAC_NHAN', label: 'Giấy xác nhận có dấu' },
  { value: 'GIAY_HIEN_MAU', label: 'Giấy hiến máu' },
  { value: 'VE_CHECKIN', label: 'Vé điện tử / Check-in' },
  { value: 'ANH_SU_KIEN', label: 'Ảnh chụp tại sự kiện' },
  { value: 'OTHER', label: 'Minh chứng khác' },
];

const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Không đọc được tệp ${file.name}`));
    reader.readAsDataURL(file);
  });

function normalizeDateForInput(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = raw.trim();
  const isoMatch = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const vnMatch = cleaned.match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})/);
  if (vnMatch) {
    const d = vnMatch[1].padStart(2, '0');
    const m = vnMatch[2].padStart(2, '0');
    return `${vnMatch[3]}-${m}-${d}`;
  }
  return '';
}

function cleanFileNameToTitle(name: string): string {
  return name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export const BatchEvidenceUploadModal: React.FC<BatchEvidenceUploadModalProps> = ({
  open,
  onClose,
  termId,
  user,
  criteria,
  onSaved,
}) => {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [analyzingAll, setAnalyzingAll] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState({ current: 0, total: 0 });
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string; title: string } | null>(null);

  const defaultCriterionId = useMemo(
    () => criteria.find((c) => c.code === '12')?.id || criteria[0]?.id || '',
    [criteria],
  );

  if (!open) return null;

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList?.length) return;
    const incoming = Array.from(fileList);
    if (items.length + incoming.length > MAX_FILES) {
      toast.error(`Chỉ hỗ trợ tối đa ${MAX_FILES} tệp trong một lần tải lên.`);
      return;
    }

    const nextItems: BatchItem[] = [];
    for (const file of incoming) {
      if (file.size > MAX_SIZE_BYTES) {
        toast.error(`Tệp "${file.name}" vượt quá 8 MB, đã bỏ qua.`);
        continue;
      }
      try {
        const fileData = await readFileAsDataUrl(file);
        const isImage = file.type.startsWith('image/');
        nextItems.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          fileData,
          previewUrl: isImage ? fileData : '',
          evidenceType: 'GIAY_KHEN',
          declaredActivityName: cleanFileNameToTitle(file.name),
          participationDate: '',
          declaredRole: 'PARTICIPANT',
          criterionId: defaultCriterionId,
          aiStatus: 'IDLE',
          aiConfidence: null,
          aiNote: '',
          aiNameMatchRatio: null,
        });
      } catch {
        toast.error(`Không đọc được tệp "${file.name}".`);
      }
    }

    if (nextItems.length > 0) {
      setItems((prev) => [...prev, ...nextItems]);
    }
  };

  const updateItem = (localId: string, patch: Partial<BatchItem>) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  };

  const removeItem = (localId: string) => {
    setItems((prev) => prev.filter((it) => it.localId !== localId));
  };

  const runAiBatchAnalysis = async () => {
    const targets = items.filter((it) => it.aiStatus === 'IDLE' || it.aiStatus === 'FAILED');
    if (!targets.length) {
      toast.info('Tất cả tệp hiện tại đã được phân tích.');
      return;
    }

    setAnalyzingAll(true);
    setAnalyzeProgress({ current: 0, total: targets.length });

    let successCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      setAnalyzeProgress({ current: i + 1, total: targets.length });
      updateItem(target.localId, { aiStatus: 'ANALYZING', aiNote: '' });

      try {
        const res = await apiClient.inspectUploadedEvidence({
          activityName: target.declaredActivityName.trim() || cleanFileNameToTitle(target.file.name) || target.file.name,
          evidenceType: target.evidenceType,
          declaredStudent: {
            fullName: user.fullName,
            studentCode: user.studentCode,
          },
          fileData: target.fileData,
          fileName: target.file.name,
          fileType: target.file.type,
          enableWebSearch: false,
          ocrEngine: 'auto',
        });

        const ocr = res.ocrExtraction;
        const pred = res.rubricPrediction || res.criterionAssessment?.mlPrediction;
        const predictedCode = pred?.predictedCriterionCode;
        const matchedCriterion = predictedCode
          ? criteria.find((c) => String(c.code) === String(predictedCode))
          : undefined;
        const extractedDate =
          normalizeDateForInput(ocr?.issuedDateExtracted) ||
          normalizeDateForInput(res.exifData?.captureDate);

        updateItem(target.localId, {
          aiStatus: 'DONE',
          declaredActivityName: ocr?.activityNameExtracted?.trim() || target.declaredActivityName,
          participationDate: extractedDate || target.participationDate,
          criterionId: matchedCriterion?.id || target.criterionId,
          aiConfidence: pred?.confidence != null ? Math.round(pred.confidence * 100) : null,
          aiNameMatchRatio: ocr?.available ? Math.round(ocr.nameMatchRatio ?? 0) : null,
          aiNote: pred?.predictedLabelName
            ? `AI đề xuất: ${pred.predictedLabelName}`
            : res.recommendation || 'Đã đọc xong tệp.',
        });
        successCount++;
      } catch (err: any) {
        const msg = err?.response?.data?.message || 'AI chưa khả dụng, bạn có thể tự điền thông tin.';
        updateItem(target.localId, {
          aiStatus: 'FAILED',
          aiNote: msg,
        });
      }
    }

    setAnalyzingAll(false);
    if (successCount > 0) {
      toast.success(`Đã phân tích xong ${successCount}/${targets.length} tệp. Vui lòng rà soát trước khi lưu.`);
    }
  };

  const handleSaveAll = async () => {
    if (!items.length) return;
    const invalid = items.find((it) => !it.criterionId || !it.declaredActivityName.trim());
    if (invalid) {
      toast.error('Mỗi minh chứng cần có Tên hoạt động và Tiêu chí áp dụng.');
      return;
    }

    setSavingAll(true);
    let savedCount = 0;
    const failedItems: BatchItem[] = [];
    let firstError = '';

    for (const item of items) {
      let createdId: string | null = null;
      try {
        const created = await apiClient.createEvidence({
          termId,
          criterionId: item.criterionId,
          declaredActivityName: item.declaredActivityName.trim(),
          declaredRole: item.declaredRole,
          evidenceType: item.evidenceType,
          participationDate: item.participationDate
            ? new Date(item.participationDate).toISOString()
            : undefined,
          draft: true,
        });
        createdId = created.id;
        await apiClient.uploadEvidenceDraftFile(
          created.id,
          item.fileData,
          item.file.name,
          item.file.type || 'application/octet-stream',
        );
        savedCount++;
      } catch (err: any) {
        if (createdId) {
          await apiClient.deleteEvidence(createdId).catch(() => undefined);
        }
        failedItems.push(item);
        if (!firstError) {
          firstError = err?.response?.data?.message || err?.message || '';
        }
      }
    }

    setSavingAll(false);
    if (savedCount > 0) {
      await onSaved();
      toast.success(`Đã lưu ${savedCount} minh chứng nháp vào đúng các tiêu chí trên phiếu.`);
    }
    if (failedItems.length > 0) {
      setItems(failedItems);
      toast.error(
        `Có ${failedItems.length} tệp chưa lưu được (${failedItems.map((it) => it.file.name).join(', ')})${firstError ? `: ${firstError}` : ''}`,
      );
    } else {
      setItems([]);
      onClose();
    }
  };

  const renderConfidenceBadge = (conf: number | null) => {
    if (conf === null) return null;
    if (conf >= 85) {
      return (
        <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
          {conf}% · Tin cậy cao
        </span>
      );
    }
    if (conf >= 65) {
      return (
        <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-700">
          {conf}% · Trung bình
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
        {conf}% · Cần kiểm tra
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-upload-title"
        className="w-full max-w-6xl max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 bg-slate-50/70">
          <div>
            <h2 id="batch-upload-title" className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#1D6FC2]" />
              Tải lên & Phân loại minh chứng hàng loạt bằng AI
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Chọn nhiều ảnh/PDF cùng lúc — AI sẽ tự bóc tên hoạt động, ngày tham gia và gợi ý tiêu chí Rubric (bạn có thể sửa lại trước khi lưu).
            </p>
          </div>
          <button
            type="button"
            disabled={analyzingAll || savingAll}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-40"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Dropzone */}
          <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/40 p-5 text-center cursor-pointer hover:bg-blue-50/70 transition">
            <UploadCloud className="h-8 w-8 text-[#1D6FC2] mb-2" />
            <span className="text-sm font-semibold text-slate-800">
              Bấm để chọn nhiều ảnh / PDF minh chứng (tối đa {MAX_FILES} tệp, mỗi tệp ≤ 8 MB)
            </span>
            <span className="text-xs text-slate-500 mt-1">
              Hỗ trợ giấy khen, giấy xác nhận, giấy hiến máu, vé check-in và ảnh chụp tham gia sự kiện
            </span>
            <input
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />
          </label>

          {/* Action Toolbar */}
          {items.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="text-xs font-medium text-slate-700">
                Đã chọn <strong>{items.length}</strong> tệp
                {analyzingAll && (
                  <span className="ml-2 text-[#1D6FC2] font-semibold">
                    · Đang phân tích {analyzeProgress.current}/{analyzeProgress.total}...
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={analyzingAll || savingAll}
                onClick={() => void runAiBatchAnalysis()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1D6FC2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-50 transition"
              >
                {analyzingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>{analyzingAll ? 'Đang chạy AI...' : 'Phân tích tự động bằng AI'}</span>
              </button>
            </div>
          )}

          {/* Review Table */}
          {items.length > 0 && (
            <div className="space-y-3">
              {items.map((item, idx) => {
                const isEventPhoto = item.evidenceType === 'ANH_SU_KIEN';
                return (
                  <div
                    key={item.localId}
                    className={`rounded-xl border p-4 transition ${
                      isEventPhoto ? 'border-amber-200 bg-amber-50/30' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row gap-4 items-start">
                      {/* Thumbnail */}
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-bold text-slate-400 w-4">#{idx + 1}</span>
                        {item.previewUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewImage({
                                url: item.previewUrl,
                                name: item.file.name,
                                title: item.declaredActivityName || item.file.name,
                              })
                            }
                            title="Bấm để phóng to ảnh"
                            className="group relative h-20 w-20 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#1D6FC2]"
                          >
                            <img
                              src={item.previewUrl}
                              alt={item.file.name}
                              className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                            />
                            <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition-opacity group-hover:opacity-100">
                              <ZoomIn className="h-5 w-5 text-white drop-shadow" />
                            </span>
                          </button>
                        ) : (
                          <div className="h-20 w-20 rounded-lg border border-slate-200 bg-slate-100 flex flex-col items-center justify-center text-slate-500 p-1">
                            <FileText className="h-6 w-6 mb-1" />
                            <span className="text-[10px] truncate max-w-full">PDF</span>
                          </div>
                        )}
                      </div>

                      {/* Editable Fields */}
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 w-full">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Loại minh chứng
                          </label>
                          <select
                            value={item.evidenceType}
                            onChange={(e) => updateItem(item.localId, { evidenceType: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#1D6FC2] focus:outline-none"
                          >
                            {EVIDENCE_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Tên hoạt động / sự kiện <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={item.declaredActivityName}
                            onChange={(e) => updateItem(item.localId, { declaredActivityName: e.target.value })}
                            placeholder="Nhập tên hoạt động..."
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D6FC2] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Ngày tham gia / cấp
                          </label>
                          <input
                            type="date"
                            value={item.participationDate}
                            onChange={(e) => updateItem(item.localId, { participationDate: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#1D6FC2] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Vai trò
                          </label>
                          <select
                            value={item.declaredRole}
                            onChange={(e) => updateItem(item.localId, { declaredRole: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#1D6FC2] focus:outline-none"
                          >
                            <option value="PARTICIPANT">Người tham gia</option>
                            <option value="ORGANIZER">Ban tổ chức / TNV</option>
                            <option value="CHEERLEADER">Cổ vũ</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2 lg:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Tiêu chí Rubric áp dụng
                          </label>
                          <select
                            value={item.criterionId}
                            onChange={(e) => updateItem(item.localId, { criterionId: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-[#1D6FC2] focus:outline-none"
                          >
                            {criteria.map((c) => (
                              <option key={c.id} value={c.id}>
                                Mục {c.code}. {c.name} (Tối đa {c.maxScore}đ)
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-4">
                          {item.aiStatus === 'ANALYZING' && (
                            <span className="inline-flex items-center gap-1 text-xs text-[#1D6FC2] font-medium">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang đọc...
                            </span>
                          )}
                          {item.aiStatus === 'DONE' && (
                            <>
                              {renderConfidenceBadge(item.aiConfidence)}
                              {item.aiNameMatchRatio != null && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  Khớp tên {item.aiNameMatchRatio}%
                                </span>
                              )}
                            </>
                          )}
                          {item.aiStatus === 'FAILED' && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                              <AlertTriangle className="h-3.5 w-3.5" /> {item.aiNote}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Remove button */}
                      <button
                        type="button"
                        disabled={analyzingAll || savingAll}
                        onClick={() => removeItem(item.localId)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                        title="Bỏ tệp này"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {isEventPhoto && (
                      <p className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-amber-100/70 px-3 py-1.5 text-[11px] text-amber-900">
                        <Camera className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>Ảnh chụp tại sự kiện:</strong> Ảnh ít chữ hơn giấy khen, bạn hãy kiểm tra kỹ <strong>Tên sự kiện</strong>, <strong>Ngày tham gia</strong> và <strong>Vai trò</strong> ở trên trước khi lưu.
                        </span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3.5 bg-slate-50/70">
          <span className="text-xs text-slate-500">
            Các minh chứng sẽ được lưu thành bản nháp vào đúng từng tiêu chí trên phiếu để bạn kiểm tra lại trước khi nộp.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={analyzingAll || savingAll}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!items.length || analyzingAll || savingAll}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40 transition"
            >
              {savingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span>{savingAll ? 'Đang lưu...' : `Lưu tất cả (${items.length}) vào phiếu`}</span>
            </button>
          </div>
        </div>
      </div>

      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem phóng to minh chứng"
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[92vh] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-2.5 text-white">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{previewImage.title}</p>
                <p className="truncate text-[11px] text-slate-400">{previewImage.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="Đóng ảnh phóng to"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex items-center justify-center overflow-auto bg-slate-950 p-3">
              <img
                src={previewImage.url}
                alt={previewImage.name}
                className="max-h-[80vh] max-w-[88vw] rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
