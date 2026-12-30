import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  RotateCcw,
  RotateCw,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import { getCriterionEvidencePolicy } from '../../lib/criterionEvidencePolicy';
import { EVIDENCE_TYPE_OPTIONS, detectEvidenceTypeFromInspection } from '../../lib/evidenceTypes';
import { normalizeAngle, rotateImageDataUrl } from '../../lib/imageRotate';
import {
  computeStudentEstimatedScores,
  isParticipationDateOutOfTerm,
  type TermDateWindow,
} from '../../lib/studentEstimatedScore';
import { Criterion, Evidence, EvidenceInspectionResult, RubricCategory } from '../../types';
import { toast } from '../ui/Toast';
import { ImageRotateModal } from './ImageRotateModal';

interface BatchEvidenceUploadModalProps {
  open: boolean;
  onClose: () => void;
  termId: string;
  user: { fullName: string; studentCode?: string };
  criteria: Criterion[];
  categories?: RubricCategory[];
  existingEvidences?: Evidence[];
  term?: TermDateWindow | null;
  onApplyEstimatedScores?: (scoresByCriterionId: Record<string, number>) => void;
  onSaved: () => Promise<void> | void;
}

interface BatchItem {
  localId: string;
  file: File;
  originalFileData: string;
  fileData: string;
  previewUrl: string;
  rotationDeg: number;
  evidenceType: string;
  declaredActivityName: string;
  participationDate: string;
  declaredRole: string;
  criterionId: string;
  activityId?: string;
  dateSource: 'OCR' | 'EXIF' | 'MANUAL' | 'NONE';
  aiStatus: 'IDLE' | 'ANALYZING' | 'DONE' | 'FAILED';
  isAutoAcademicRejected?: boolean;
  isJunkRejected?: boolean;
  aiConfidence: number | null;
  aiNote: string;
  aiNameMatchRatio: number | null;
  inspection: EvidenceInspectionResult | null;
}

const MAX_FILES = 15;
const MAX_SIZE_BYTES = 8 * 1024 * 1024;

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
  categories,
  existingEvidences = [],
  term = null,
  onApplyEstimatedScores,
  onSaved,
}) => {
  const [items, setItems] = useState<BatchItem[]>([]);
  const [analyzingAll, setAnalyzingAll] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [autoFillEstimatedScores, setAutoFillEstimatedScores] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState({ current: 0, total: 0 });
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string; title: string } | null>(null);
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [rotateItemId, setRotateItemId] = useState<string | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);

  const selectableCriteria = useMemo(() => {
    const filtered = criteria.filter((c) => getCriterionEvidencePolicy(c).required);
    return filtered.length > 0 ? filtered : criteria;
  }, [criteria]);

  const defaultCriterionId = useMemo(
    () => selectableCriteria.find((c) => c.code === '12')?.id || selectableCriteria[0]?.id || '',
    [selectableCriteria],
  );
  const detailItem = useMemo(
    () => (detailItemId ? items.find((it) => it.localId === detailItemId) || null : null),
    [detailItemId, items],
  );
  const rotateItem = useMemo(
    () => (rotateItemId ? items.find((it) => it.localId === rotateItemId) || null : null),
    [rotateItemId, items],
  );

  const effectiveCategories = useMemo<RubricCategory[]>(() => {
    if (categories?.length) return categories;
    return [{ key: 'ALL', name: 'Tất cả tiêu chí', maxScore: 100, position: 1, criteria }];
  }, [categories, criteria]);

  const baseEstimate = useMemo(
    () =>
      computeStudentEstimatedScores({
        categories: effectiveCategories,
        evidences: existingEvidences,
        term,
      }),
    [effectiveCategories, existingEvidences, term],
  );

  const batchEstimate = useMemo(
    () =>
      computeStudentEstimatedScores({
        categories: effectiveCategories,
        evidences: existingEvidences,
        term,
        stagedItems: items.map((it) => ({
          localId: it.localId,
          criterionId: it.criterionId,
          activityId: it.activityId,
          declaredRole: it.declaredRole,
          participationDate: it.participationDate,
          hasFile: Boolean(it.fileData),
          rejected: Boolean(it.isAutoAcademicRejected || it.isJunkRejected),
          aiTier: it.inspection?.tier ?? null,
          aiTermMismatch: Boolean((it.inspection?.breakdown as any)?.termDateMismatch),
        })),
      }),
    [effectiveCategories, existingEvidences, term, items],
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
          originalFileData: fileData,
          fileData,
          previewUrl: isImage ? fileData : '',
          rotationDeg: 0,
          evidenceType: 'GIAY_CHUNG_NHAN',
          declaredActivityName: '',
          participationDate: '',
          declaredRole: 'PARTICIPANT',
          criterionId: defaultCriterionId,
          dateSource: 'NONE',
          aiStatus: 'IDLE',
          aiConfidence: null,
          aiNote: '',
          aiNameMatchRatio: null,
          inspection: null,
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

  const applyRotationToItem = (item: BatchItem, nextAngle: number, rotatedDataUrl: string) => {
    const hadAi = item.aiStatus === 'DONE' || item.aiStatus === 'FAILED';
    updateItem(item.localId, {
      rotationDeg: nextAngle,
      fileData: rotatedDataUrl,
      previewUrl: rotatedDataUrl,
      ...(hadAi
        ? {
            aiStatus: 'IDLE',
            aiConfidence: null,
            aiNameMatchRatio: null,
            aiNote: '',
            inspection: null,
          }
        : {}),
    });
    if (hadAi) {
      toast.info('Đã xoay ảnh. Bấm "Phân tích tự động bằng AI" hoặc "Đọc lại AI" để OCR đọc theo chiều mới.');
    }
  };

  const handleQuickRotate = async (item: BatchItem, deltaDeg: number) => {
    if (!item.previewUrl || analyzingAll || savingAll || rotatingId) return;
    const nextAngle = normalizeAngle(item.rotationDeg + deltaDeg);
    setRotatingId(item.localId);
    try {
      const rotated = await rotateImageDataUrl(item.originalFileData, nextAngle, item.file.type || 'image/jpeg');
      applyRotationToItem(item, nextAngle, rotated);
    } catch {
      toast.error('Không thể xoay ảnh này.');
    } finally {
      setRotatingId(null);
    }
  };

  const runAiSingleAnalysis = async (localId: string) => {
    const target = items.find((it) => it.localId === localId);
    if (!target || analyzingAll || savingAll) return;
    await runAiBatchAnalysis([target]);
  };

  const runAiBatchAnalysis = async (explicitTargets?: BatchItem[]) => {
    const targets = explicitTargets ?? items.filter((it) => it.aiStatus === 'IDLE' || it.aiStatus === 'FAILED');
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
          ? selectableCriteria.find((c) => String(c.code) === String(predictedCode))
          : undefined;
        const ocrDate = normalizeDateForInput(ocr?.issuedDateExtracted);
        const exifDate = normalizeDateForInput(res.exifData?.captureDate);
        const extractedDate = ocrDate || exifDate;
        const nextDateSource: BatchItem['dateSource'] = ocrDate
          ? 'OCR'
          : exifDate
          ? 'EXIF'
          : target.participationDate
          ? target.dateSource
          : 'NONE';

        const detectedType = detectEvidenceTypeFromInspection(res);
        const sv = (res.sceneVision as any) || null;
        const svClass = String(sv?.sceneClass || '');
        const svConf = typeof sv?.sceneConfidence === 'number' ? sv.sceneConfidence : 0;
        const isJunkPhoto = svClass === 'KHONG_PHAI_MINH_CHUNG' && svConf >= 0.72;
        const isAutoAcademic =
          pred?.predictedLabel === 'HOC_VU_TU_DONG' || Boolean((pred as any)?.isAutoAcademic);
        const sceneLabels: Record<string, string> = {
          GIAY_HIEN_MAU: 'Giấy hiến máu',
          GIAY_KHEN_GCN: 'Giấy khen / GCN',
          SU_KIEN_HOI_TRUONG: 'Sự kiện hội trường',
          SU_KIEN_TINH_NGUYEN: 'Sự kiện tình nguyện',
          SU_KIEN_VAN_NGHE_THE_THAO: 'Văn nghệ / Thể thao',
          SU_KIEN_CLB_NGAY_HOI: 'CLB / Ngày hội',
          KHONG_PHAI_MINH_CHUNG: 'Không phải minh chứng',
        };
        const scenePrefix = svClass
          ? `Model 2: ${sceneLabels[svClass] || svClass} (${Math.round(svConf * 100)}%)`
          : '';
        const computedAiNote = isAutoAcademic
          ? 'Minh chứng liên quan đến học vụ tự động, không thể tự phân loại.'
          : isJunkPhoto
          ? `⚠️ ${scenePrefix} — Ảnh không phải minh chứng hợp lệ, vui lòng xóa hoặc thay tệp khác.`
          : pred?.predictedLabelName
          ? `${scenePrefix ? `${scenePrefix} · ` : ''}AI đề xuất: ${pred.predictedLabelName}`
          : res.recommendation || 'Đã đọc xong tệp.';

        if (isAutoAcademic) {
          toast.error(`Tệp "${target.file.name}": Minh chứng liên quan đến học vụ tự động, không thể tự phân loại.`);
        }

        updateItem(target.localId, {
          aiStatus: isAutoAcademic || isJunkPhoto ? 'FAILED' : 'DONE',
          isAutoAcademicRejected: isAutoAcademic,
          isJunkRejected: isJunkPhoto,
          evidenceType: detectedType || target.evidenceType,
          declaredActivityName: ocr?.activityNameExtracted?.trim() || target.declaredActivityName,
          participationDate: extractedDate || target.participationDate,
          dateSource: nextDateSource,
          criterionId: isAutoAcademic || isJunkPhoto ? '' : matchedCriterion?.id || target.criterionId,
          aiConfidence: isAutoAcademic ? null : pred?.confidence != null ? Math.round(pred.confidence * 100) : null,
          aiNameMatchRatio: ocr?.available ? Math.round(ocr.nameMatchRatio ?? 0) : null,
          aiNote: computedAiNote,
          inspection: res,
        });
        if (!isAutoAcademic && !isJunkPhoto) {
          successCount++;
        }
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
    const rejectedAutoAcademic = items.find((it) => it.isAutoAcademicRejected);
    if (rejectedAutoAcademic) {
      toast.error(
        `Tệp "${rejectedAutoAcademic.file.name}" là minh chứng liên quan đến học vụ tự động, không thể tự phân loại. Vui lòng xóa tệp này trước khi lưu.`,
      );
      return;
    }
    const rejectedJunk = items.find((it) => it.isJunkRejected);
    if (rejectedJunk) {
      toast.error(`Tệp "${rejectedJunk.file.name}" không phải minh chứng hợp lệ. Vui lòng xóa tệp này trước khi lưu.`);
      return;
    }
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
          ...(item.activityId ? { activityId: item.activityId } : {}),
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
          item.inspection || undefined,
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
      if (autoFillEstimatedScores && onApplyEstimatedScores) {
        const failedIds = new Set(failedItems.map((f) => f.localId));
        const savedCriterionIds = new Set(
          items.filter((it) => !failedIds.has(it.localId) && it.criterionId).map((it) => it.criterionId),
        );
        const scoresToApply: Record<string, number> = {};
        for (const criterionId of savedCriterionIds) {
          const est = batchEstimate.byCriterionId[criterionId];
          if (est && est.estimatedScore != null && est.estimatedScore > 0) {
            scoresToApply[criterionId] = est.estimatedScore;
          }
        }
        if (Object.keys(scoresToApply).length > 0) {
          onApplyEstimatedScores(scoresToApply);
        }
      }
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
              Hỗ trợ giấy chứng nhận / xác nhận, giấy khen, giấy hiến máu, danh sách tham gia và ảnh chụp tại sự kiện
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
                    className={`overflow-hidden rounded-xl border transition ${
                      item.isAutoAcademicRejected
                        ? 'border-rose-300 bg-rose-50/40'
                        : isEventPhoto
                        ? 'border-amber-200 bg-amber-50/30'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    {/* Card Top Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/75 px-3.5 py-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-slate-200/80 px-1.5 text-[11px] font-bold text-slate-700">
                          #{idx + 1}
                        </span>
                        <span className="max-w-[220px] truncate text-xs font-medium text-slate-700" title={item.file.name}>
                          {item.file.name}
                        </span>
                        {item.aiStatus === 'ANALYZING' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-[#1D6FC2]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Đang đọc ảnh → OCR → XLM-RoBERTa...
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
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                              item.isAutoAcademicRejected ? 'text-rose-700' : 'text-amber-700'
                            }`}
                          >
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {item.aiNote}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.previewUrl && item.aiStatus === 'IDLE' && item.rotationDeg !== 0 && (
                          <button
                            type="button"
                            disabled={analyzingAll || savingAll}
                            onClick={() => void runAiSingleAnalysis(item.localId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 transition"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Đọc lại AI
                          </button>
                        )}
                        {item.aiStatus === 'DONE' && item.inspection && (
                          <button
                            type="button"
                            onClick={() => setDetailItemId(item.localId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1D6FC2] hover:bg-blue-100 transition"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Chi tiết AI & OCR
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={analyzingAll || savingAll}
                          onClick={() => removeItem(item.localId)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          title="Bỏ tệp này"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* Card Body */}
                    <div className="flex flex-col sm:flex-row items-start gap-3.5 p-3.5">
                      {/* Thumbnail + Xoay / Chỉnh nghiêng nhanh */}
                      <div className="shrink-0 flex flex-col items-center gap-1.5 w-[96px]">
                        {item.previewUrl ? (
                          <>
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
                              className="group relative h-[88px] w-[88px] overflow-hidden rounded-lg border border-slate-200 bg-slate-100 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#1D6FC2]"
                            >
                              <img
                                src={item.previewUrl}
                                alt={item.file.name}
                                className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                              />
                              {item.rotationDeg !== 0 && (
                                <span className="absolute top-1 left-1 rounded bg-slate-900/75 px-1 py-0.5 text-[9px] font-bold text-white leading-none">
                                  {item.rotationDeg > 0 ? `+${item.rotationDeg}°` : `${item.rotationDeg}°`}
                                </span>
                              )}
                              <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition-opacity group-hover:opacity-100">
                                <ZoomIn className="h-5 w-5 text-white drop-shadow" />
                              </span>
                            </button>
                            <div className="flex items-center justify-center gap-1 w-full">
                              <button
                                type="button"
                                disabled={analyzingAll || savingAll || rotatingId === item.localId}
                                onClick={() => void handleQuickRotate(item, -90)}
                                title="Xoay trái 90°"
                                className="flex-1 inline-flex items-center justify-center rounded-md border border-slate-200 bg-slate-50 py-1 text-slate-600 hover:bg-blue-50 hover:text-[#1D6FC2] hover:border-blue-200 disabled:opacity-40 transition"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={analyzingAll || savingAll || rotatingId === item.localId}
                                onClick={() => void handleQuickRotate(item, 90)}
                                title="Xoay phải 90°"
                                className="flex-1 inline-flex items-center justify-center rounded-md border border-slate-200 bg-slate-50 py-1 text-slate-600 hover:bg-blue-50 hover:text-[#1D6FC2] hover:border-blue-200 disabled:opacity-40 transition"
                              >
                                <RotateCw className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={analyzingAll || savingAll || rotatingId === item.localId}
                              onClick={() => setRotateItemId(item.localId)}
                              title="Chỉnh góc nghiêng chi tiết (-45° đến +45°) có lưới căn thẳng"
                              className="w-full inline-flex items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-1.5 py-1 text-[10px] font-semibold text-[#1D6FC2] hover:bg-blue-100 disabled:opacity-40 transition"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              Chỉnh góc
                            </button>
                          </>
                        ) : (
                          <div className="h-[88px] w-[88px] rounded-lg border border-slate-200 bg-slate-100 flex flex-col items-center justify-center text-slate-500 p-1">
                            <FileText className="h-6 w-6 mb-1" />
                            <span className="text-[10px] truncate max-w-full">PDF</span>
                          </div>
                        )}
                      </div>

                      {/* Editable Fields */}
                      <div className="flex-1 w-full space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Loại minh chứng
                            </label>
                            <select
                              value={item.evidenceType}
                              onChange={(e) => updateItem(item.localId, { evidenceType: e.target.value })}
                              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-[#1D6FC2] focus:outline-none"
                            >
                              {EVIDENCE_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="sm:col-span-4">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="text-[11px] font-semibold text-slate-600">
                                Tên hoạt động / sự kiện <span className="text-rose-500">*</span>
                              </label>
                              {!item.declaredActivityName.trim() && (
                                <button
                                  type="button"
                                  onClick={() => updateItem(item.localId, { declaredActivityName: cleanFileNameToTitle(item.file.name) })}
                                  className="text-[10px] font-medium text-[#1D6FC2] hover:underline truncate max-w-[120px]"
                                  title={`Dùng tên tệp: ${cleanFileNameToTitle(item.file.name)}`}
                                >
                                  + Dùng tên tệp
                                </button>
                              )}
                            </div>
                            <input
                              type="text"
                              value={item.declaredActivityName}
                              onChange={(e) => updateItem(item.localId, { declaredActivityName: e.target.value })}
                              placeholder={item.aiStatus === 'DONE' ? 'Chưa bóc được tên, hãy nhập...' : 'Chờ AI đọc từ ảnh hoặc tự nhập...'}
                              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1D6FC2] focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <label className="text-[11px] font-semibold text-slate-600">
                                Ngày tham gia / cấp
                              </label>
                              {item.aiStatus === 'DONE' && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-semibold leading-none ${
                                    item.dateSource === 'OCR'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : item.dateSource === 'EXIF'
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {item.dateSource === 'OCR'
                                    ? 'OCR'
                                    : item.dateSource === 'EXIF'
                                    ? 'EXIF'
                                    : item.dateSource === 'MANUAL'
                                    ? 'Tay'
                                    : 'Chưa có'}
                                </span>
                              )}
                            </div>
                            <input
                              type="date"
                              value={item.participationDate}
                              onChange={(e) => updateItem(item.localId, { participationDate: e.target.value, dateSource: e.target.value ? 'MANUAL' : 'NONE' })}
                              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-[#1D6FC2] focus:outline-none"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Vai trò
                            </label>
                            <select
                              value={item.declaredRole}
                              onChange={(e) => updateItem(item.localId, { declaredRole: e.target.value })}
                              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#1D6FC2] focus:outline-none"
                            >
                              <option value="PARTICIPANT">Người tham gia</option>
                              <option value="ORGANIZER">Ban tổ chức / TNV</option>
                              <option value="CHEERLEADER">Cổ vũ</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Tiêu chí Rubric áp dụng
                          </label>
                          <select
                            value={item.criterionId}
                            disabled={Boolean(item.isAutoAcademicRejected)}
                            onChange={(e) => updateItem(item.localId, { criterionId: e.target.value, activityId: '' })}
                            className={`h-9 w-full rounded-lg border px-2.5 text-xs font-medium focus:outline-none ${
                              item.isAutoAcademicRejected
                                ? 'border-rose-300 bg-rose-50 text-rose-700 cursor-not-allowed'
                                : 'border-slate-200 bg-white text-slate-900 focus:border-[#1D6FC2]'
                            }`}
                          >
                            {item.isAutoAcademicRejected && (
                              <option value="">
                                — Minh chứng liên quan đến học vụ tự động, không thể tự phân loại —
                              </option>
                            )}
                            {selectableCriteria.map((c) => (
                              <option key={c.id} value={c.id}>
                                Mục {c.code}. {c.name} (Tối đa {c.maxScore}đ)
                              </option>
                            ))}
                          </select>
                        </div>
                        {item.isAutoAcademicRejected && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800">
                            <div className="flex items-start gap-1.5">
                              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                              <span>
                                <strong>Minh chứng liên quan đến học vụ tự động, không thể tự phân loại.</strong>{' '}
                                Các tiêu chí học tập, chuyên cần và kỷ luật được nhà trường tự động đồng bộ, không cần nộp minh chứng ngoại khóa.
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(item.localId)}
                              className="shrink-0 rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 transition"
                            >
                              Bỏ tệp này
                            </button>
                          </div>
                        )}
                        {(() => {
                          const selectedCrit = selectableCriteria.find((c) => c.id === item.criterionId);
                          const isOutOfTerm = isParticipationDateOutOfTerm(item.participationDate, term);
                          const baseCritEst = item.criterionId ? baseEstimate.byCriterionId[item.criterionId] : undefined;
                          const nextCritEst = item.criterionId ? batchEstimate.byCriterionId[item.criterionId] : undefined;
                          const addedDelta =
                            nextCritEst?.estimatedScore != null
                              ? Math.round(
                                  (Math.max(0, nextCritEst.estimatedScore - (baseCritEst?.estimatedScore ?? baseCritEst?.confirmedSuggestedScore ?? 0)) +
                                    Number.EPSILON) *
                                    100,
                                ) / 100
                              : 0;
                          if (item.isAutoAcademicRejected || item.isJunkRejected || !selectedCrit) return null;
                          return (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {isOutOfTerm ? (
                                <span className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                                  0 đ — sai học kỳ
                                </span>
                              ) : nextCritEst?.estimatedScore != null ? (
                                <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-blue-800">
                                  {addedDelta > 0
                                    ? `Dự kiến: +${addedDelta} đ → ${nextCritEst.estimatedScore}/${selectedCrit.maxScore} đ (Mục ${selectedCrit.code})`
                                    : `Dự kiến Mục ${selectedCrit.code}: ${nextCritEst.estimatedScore}/${selectedCrit.maxScore} đ`}
                                </span>
                              ) : null}
                              {nextCritEst?.warning && !isOutOfTerm && (
                                <span className="text-[10px] text-amber-800">{nextCritEst.warning}</span>
                              )}
                            </div>
                          );
                        })()}
                        {(() => {
                          const selectedCrit = selectableCriteria.find((c) => c.id === item.criterionId);
                          if (!selectedCrit?.confirmedActivities?.length) return null;
                          return (
                            <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-2 text-[11px] text-amber-900 space-y-1">
                              <p className="font-semibold">
                                Mục này đã có {selectedCrit.confirmedActivities.length} hoạt động được điểm danh xác nhận (không cần nộp lại minh chứng).
                              </p>
                              <select
                                value={item.activityId || ''}
                                onChange={(e) => updateItem(item.localId, { activityId: e.target.value })}
                                className="h-8 w-full rounded-md border border-amber-300 bg-white px-2 text-xs text-slate-900"
                              >
                                <option value="">— Minh chứng cho hoạt động khác (ngoài danh sách đã điểm danh) —</option>
                                {selectedCrit.confirmedActivities.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    Liên kết hoạt động đã điểm danh: {a.name} ({a.organizer}) — tránh cộng trùng
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })()}
                      </div>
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
          <div className="space-y-1">
            <span className="block text-xs text-slate-500">
              Các minh chứng sẽ được lưu thành bản nháp vào đúng từng tiêu chí trên phiếu để bạn kiểm tra lại trước khi nộp.
            </span>
            {items.length > 0 && onApplyEstimatedScores && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoFillEstimatedScores}
                  onChange={(e) => setAutoFillEstimatedScores(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-[#1D6FC2] focus:ring-[#1D6FC2]"
                />
                <span>
                  Tự điền điểm ước tính vào cột Tự đánh giá
                  {batchEstimate.estimatedTotal > baseEstimate.estimatedTotal
                    ? ` (dự kiến ${batchEstimate.estimatedTotal}/100 đ)`
                    : ''}
                </span>
              </label>
            )}
          </div>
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

      {detailItem && detailItem.inspection && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chi tiết tiến trình AI và OCR"
          onClick={() => setDetailItemId(null)}
          className="fixed inset-0 z-[58] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-sm sm:text-base font-bold text-slate-900">
                  <ScanText className="h-4 w-4 text-[#1D6FC2]" />
                  Chi tiết phân tích AI & OCR
                </h3>
                <p className="truncate text-xs text-slate-500">{detailItem.file.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItemId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                aria-label="Đóng chi tiết AI"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
              {/* Cột trái: Ảnh minh chứng */}
              <div className="lg:col-span-5 flex flex-col gap-3">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5 p-2 flex items-center justify-center min-h-[240px]">
                  {detailItem.previewUrl ? (
                    <img
                      src={detailItem.previewUrl}
                      alt={detailItem.file.name}
                      className="max-h-[55vh] w-full rounded-lg object-contain"
                    />
                  ) : (
                    <div className="text-center text-xs text-slate-500 py-10">
                      <FileText className="mx-auto h-10 w-10 mb-2 text-slate-400" />
                      Tệp PDF: {detailItem.file.name}
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Điểm tổng hợp pipeline</span>
                    <strong className="text-slate-900">{Math.round(detailItem.inspection.aiConfidenceScore ?? 0)} / 100</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Chất lượng ảnh</span>
                    <span className={`font-semibold ${detailItem.inspection.qualityCheck?.passed ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {detailItem.inspection.qualityCheck?.passed ? 'Đạt' : 'Cần chú ý'}
                      {detailItem.inspection.qualityCheck?.blurScore != null ? ` (Nét: ${Math.round(detailItem.inspection.qualityCheck.blurScore)})` : ''}
                    </span>
                  </div>
                  {detailItem.inspection.documentMarks && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Dấu đỏ / Chữ ký</span>
                      <span className="font-medium text-slate-800">
                        Dấu: {detailItem.inspection.documentMarks.sealStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'} · Chữ ký: {detailItem.inspection.documentMarks.signatureStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Cột phải: Tiến trình & kết quả từng thành phần */}
              <div className="lg:col-span-7 space-y-4">
                {/* 1. Tiến trình 3 bước */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                    Tiến trình xử lý AI
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-emerald-800">
                      <span className="font-bold block">1. Đọc & Kiểm tra ảnh</span>
                      <span>{detailItem.inspection.qualityCheck?.passed ? 'Ảnh rõ nét' : 'Đã quét ảnh'}</span>
                    </div>
                    <div className={`rounded-lg border px-2.5 py-2 ${detailItem.inspection.ocrExtraction?.available ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                      <span className="font-bold block">2. OCR trích xuất chữ</span>
                      <span>
                        {detailItem.inspection.ocrExtraction?.recognitionConfidence != null
                          ? `Độ tin cậy ${Math.round(detailItem.inspection.ocrExtraction.recognitionConfidence)}%`
                          : detailItem.inspection.ocrExtraction?.available ? 'Đã đọc xong' : 'Chưa đọc được'}
                        {detailItem.inspection.ocrExtraction?.processingTimeMs ? ` · ${(detailItem.inspection.ocrExtraction.processingTimeMs / 1000).toFixed(1)}s` : ''}
                      </span>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-emerald-800">
                      <span className="font-bold block">3. XLM-RoBERTa phân loại</span>
                      <span>
                        {detailItem.aiConfidence != null ? `Tin cậy ${detailItem.aiConfidence}%` : 'Đã phân loại'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. Top-3 XLM-RoBERTa dự đoán */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-center justify-between mb-2.5">
                    <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <BarChart3 className="h-3.5 w-3.5 text-[#1D6FC2]" />
                      Phần trăm dự đoán tiêu chí (XLM-RoBERTa)
                    </p>
                  </div>
                  {(() => {
                    const pred = detailItem.inspection.rubricPrediction || detailItem.inspection.criterionAssessment?.mlPrediction;
                    const candidates = pred?.topCandidates || [];
                    if (!candidates.length) {
                      return <p className="text-xs text-slate-500">Chưa có danh sách xác suất từng tiêu chí.</p>;
                    }
                    return (
                      <div className="space-y-2">
                        {candidates.slice(0, 4).map((cand, idx) => {
                          const pct = Math.round((cand.probability || 0) * 100);
                          const matchedCrit = cand.criterionCode
                            ? criteria.find((c) => String(c.code) === String(cand.criterionCode))
                            : undefined;
                          const isSelected = matchedCrit && detailItem.criterionId === matchedCrit.id;
                          return (
                            <div key={`${cand.label}-${idx}`} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2">
                              <div className="flex items-center justify-between gap-2 text-xs mb-1">
                                <span className="font-semibold text-slate-800 truncate">{cand.labelName}</span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-bold text-[#1D6FC2]">{pct}%</span>
                                  {matchedCrit && !isSelected && (
                                    <button
                                      type="button"
                                      onClick={() => updateItem(detailItem.localId, { criterionId: matchedCrit.id })}
                                      className="rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1D6FC2] hover:bg-blue-50"
                                    >
                                      Chọn mục này
                                    </button>
                                  )}
                                  {isSelected && (
                                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                      Đang chọn
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${idx === 0 ? 'bg-[#1D6FC2]' : 'bg-slate-400'}`}
                                  style={{ width: `${Math.max(3, pct)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {/* 3. Trường OCR bóc tách & Văn bản thô */}
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Dữ liệu OCR đọc được từ ảnh
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-50 p-2">
                      <span className="block text-[10px] text-slate-500">Tên hoạt động bóc tách</span>
                      <strong className="text-slate-900">
                        {detailItem.inspection.ocrExtraction?.activityNameExtracted || 'Chưa nhận diện được'}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <span className="block text-[10px] text-slate-500">Ngày cấp / sự kiện bóc tách</span>
                      <strong className="text-slate-900">
                        {detailItem.inspection.ocrExtraction?.issuedDateExtracted || detailItem.inspection.exifData?.captureDate || 'Chưa đọc được'}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <span className="block text-[10px] text-slate-500">Đơn vị tổ chức</span>
                      <strong className="text-slate-900">
                        {detailItem.inspection.ocrExtraction?.organizerExtracted || '—'}
                      </strong>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <span className="block text-[10px] text-slate-500">Tên SV / MSSV đọc được</span>
                      <strong className="text-slate-900">
                        {detailItem.inspection.ocrExtraction?.studentNameExtracted || '—'}
                        {detailItem.inspection.ocrExtraction?.studentCodeExtracted ? ` (${detailItem.inspection.ocrExtraction.studentCodeExtracted})` : ''}
                      </strong>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Văn bản OCR đọc được từ ảnh (bấm vào dòng để chọn làm Tên hoạt động)
                      </span>
                      {detailItem.inspection.ocrExtraction?.rawText?.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            const txt = detailItem.inspection?.ocrExtraction?.rawText?.trim() || '';
                            if (!txt) return;
                            void navigator.clipboard?.writeText(txt);
                            toast.success('Đã sao chép văn bản OCR.');
                          }}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          Sao chép
                        </button>
                      )}
                    </div>
                    {(() => {
                      const rawLines = (detailItem.inspection.ocrExtraction?.rawText || '')
                        .split(/\r?\n/)
                        .map((ln) => ln.trim())
                        .filter(Boolean);
                      if (!rawLines.length) {
                        return (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                            Không có văn bản trích xuất.
                          </div>
                        );
                      }
                      return (
                        <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70">
                          {rawLines.map((line, lineIdx) => (
                            <li
                              key={`${lineIdx}-${line.slice(0, 16)}`}
                              className="group flex items-start justify-between gap-2 px-2.5 py-1.5 text-xs text-slate-800 hover:bg-blue-50/60"
                            >
                              <div className="flex min-w-0 items-start gap-2">
                                <span className="mt-0.5 w-4 shrink-0 text-[10px] font-medium text-slate-400 select-none">
                                  {lineIdx + 1}
                                </span>
                                <span className="break-words leading-relaxed">{line}</span>
                              </div>
                              {line.length >= 5 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    updateItem(detailItem.localId, { declaredActivityName: line });
                                    toast.success('Đã cập nhật Tên hoạt động từ dòng OCR.');
                                  }}
                                  className="shrink-0 rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#1D6FC2] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-blue-50"
                                >
                                  Dùng làm tên
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal xoay & chỉnh nghiêng ảnh chi tiết */}
      {rotateItem && rotateItem.previewUrl && (
        <ImageRotateModal
          open={Boolean(rotateItem)}
          fileName={rotateItem.file.name}
          originalDataUrl={rotateItem.originalFileData}
          mimeType={rotateItem.file.type || 'image/jpeg'}
          initialAngle={rotateItem.rotationDeg}
          onClose={() => setRotateItemId(null)}
          onApply={({ angle, rotatedDataUrl }) => applyRotationToItem(rotateItem, angle, rotatedDataUrl)}
        />
      )}
    </div>
  );
};
