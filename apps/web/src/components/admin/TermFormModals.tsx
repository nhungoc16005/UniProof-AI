import React, { useMemo, useState } from 'react';
import { Term } from '../../types';
import {
  TERM_DURATION_PRESETS,
  SemesterNumber,
  TermDateRange,
  applyDurationPreset,
  buildTermIdentity,
  cascadeTermDates,
  diffDaysYmd,
  isoToVnYmd,
  suggestNextTerm,
  toVnEndOfDayIso,
  toVnStartIso,
  toYmdLocal,
} from '../../lib/termSchedule';
import {
  AlertCircle,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  Sparkles,
  X,
} from 'lucide-react';

type TermWithRubric = Term & {
  rubricVersions?: Array<{ id: string; version: number; status: string }>;
};

export interface CreateTermPayload {
  name: string;
  code: string;
  startDate: string;
  endDate: string;
  submissionDeadline: string;
  reviewDeadline: string;
  appealDeadline: string;
  status: 'UPCOMING';
  rubricSourceType: 'DEFAULT' | 'TERM';
  sourceTermId?: string;
  evidenceBasisWorkflowEnabled: boolean;
}

export interface UpdateTermDeadlinesPayload {
  submissionDeadline?: string;
  reviewDeadline?: string;
  appealDeadline?: string;
  evidenceBasisWorkflowEnabled: boolean;
}

function formatShortVnDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return '—';
  return `${d}/${m}/${y}`;
}

export const CreateTermModal: React.FC<{
  terms: TermWithRubric[];
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateTermPayload) => Promise<void>;
}> = ({ terms, isSubmitting, onClose, onSubmit }) => {
  const suggestion = useMemo(() => suggestNextTerm(terms), [terms]);
  const existingCodes = useMemo(
    () => new Set(terms.map((t) => String(t.code || '').trim().toUpperCase())),
    [terms],
  );

  const [semester, setSemester] = useState<SemesterNumber>(suggestion.semester);
  const [academicYearStart, setAcademicYearStart] = useState<number>(suggestion.academicYearStart);
  const [customIdentity, setCustomIdentity] = useState(false);
  const [customName, setCustomName] = useState(suggestion.name);
  const [customCode, setCustomCode] = useState(suggestion.code);

  const [presetId, setPresetId] = useState<'STANDARD' | 'FAST' | 'EXTENDED' | 'CUSTOM'>('STANDARD');
  const [dates, setDates] = useState<TermDateRange>(() =>
    applyDurationPreset(toYmdLocal(new Date()), TERM_DURATION_PRESETS[0]),
  );
  const [autoNote, setAutoNote] = useState('');

  const [rubricSourceType, setRubricSourceType] = useState<'DEFAULT' | 'TERM'>('DEFAULT');
  const [sourceTermId, setSourceTermId] = useState('');
  const [evidenceBasisWorkflowEnabled, setEvidenceBasisWorkflowEnabled] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const autoIdentity = buildTermIdentity(semester, academicYearStart);
  const finalName = customIdentity ? customName.trim() : autoIdentity.name;
  const finalCode = (customIdentity ? customCode : autoIdentity.code).trim().toUpperCase();
  const isDuplicateCode = Boolean(finalCode && existingCodes.has(finalCode));

  const submitDays = Math.max(0, diffDaysYmd(dates.startDate, dates.submissionDeadline));
  const reviewDays = Math.max(0, diffDaysYmd(dates.submissionDeadline, dates.reviewDeadline));
  const appealDays = Math.max(0, diffDaysYmd(dates.reviewDeadline, dates.appealDeadline));
  const totalDays = Math.max(0, diffDaysYmd(dates.startDate, dates.appealDeadline));

  const publishedSourceTerms = useMemo(
    () => terms.filter((t) => t.rubricVersions?.some((v) => v.status === 'PUBLISHED')),
    [terms],
  );

  const handleApplyPreset = (preset: (typeof TERM_DURATION_PRESETS)[number]) => {
    setPresetId(preset.id);
    setDates(applyDurationPreset(dates.startDate || toYmdLocal(new Date()), preset));
    setAutoNote('');
  };

  const handleDateChange = (field: keyof TermDateRange, value: string) => {
    setPresetId('CUSTOM');
    const result = cascadeTermDates(dates, field, value, field === 'startDate');
    setDates(result.dates);
    setAutoNote(result.autoAdjustedNote);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finalName || !finalCode || isDuplicateCode) return;
    await onSubmit({
      name: finalName,
      code: finalCode,
      startDate: toVnStartIso(dates.startDate),
      endDate: toVnEndOfDayIso(dates.appealDeadline),
      submissionDeadline: toVnEndOfDayIso(dates.submissionDeadline),
      reviewDeadline: toVnEndOfDayIso(dates.reviewDeadline),
      appealDeadline: toVnEndOfDayIso(dates.appealDeadline),
      status: 'UPCOMING',
      rubricSourceType,
      sourceTermId: rubricSourceType === 'TERM' ? sourceTermId : undefined,
      evidenceBasisWorkflowEnabled,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tạo kỳ đánh giá mới"
        className="bg-white rounded-xl max-w-lg w-full p-5 shadow-xl border border-slate-200 max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-slate-900 text-base">Tạo kỳ đánh giá mới</h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Hệ thống tự đề xuất kỳ tiếp theo và tự tính các mốc thời gian hợp lệ.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="pt-4 space-y-4 text-xs">
          {/* Chọn nhanh Học kỳ & Năm học */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700">Chọn học kỳ & năm học *</span>
              <button
                type="button"
                onClick={() => {
                  if (!customIdentity) {
                    setCustomName(autoIdentity.name);
                    setCustomCode(autoIdentity.code);
                  }
                  setCustomIdentity((v) => !v);
                }}
                className="text-[11px] font-semibold text-[#1D6FC2] hover:underline"
              >
                {customIdentity ? 'Dùng chọn nhanh' : 'Sửa tên / mã thủ công'}
              </button>
            </div>

            {!customIdentity ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
                    {([1, 2] as SemesterNumber[]).map((sem) => (
                      <button
                        key={sem}
                        type="button"
                        onClick={() => setSemester(sem)}
                        className={`h-8 rounded-md text-xs font-semibold transition ${
                          semester === sem
                            ? 'bg-white text-[#1D6FC2] shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Học kỳ {sem}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-1.5 h-10">
                    <button
                      type="button"
                      aria-label="Năm học trước"
                      onClick={() => setAcademicYearStart((y) => Math.max(2020, y - 1))}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-[#1D6FC2] transition"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="font-bold text-slate-900 tabular-nums text-xs">
                      Năm học {academicYearStart}–{academicYearStart + 1}
                    </span>
                    <button
                      type="button"
                      aria-label="Năm học sau"
                      onClick={() => setAcademicYearStart((y) => Math.min(2035, y + 1))}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-md text-slate-600 hover:bg-white hover:text-[#1D6FC2] transition"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                    isDuplicateCode
                      ? 'border-rose-200 bg-rose-50 text-rose-800'
                      : 'border-blue-100 bg-blue-50/50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isDuplicateCode ? (
                      <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-[#1D6FC2] shrink-0" />
                    )}
                    <span className="truncate font-semibold">{finalName}</span>
                  </div>
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">
                    {finalCode}
                  </span>
                </div>
                {isDuplicateCode && (
                  <p className="text-[11px] font-medium text-rose-600">
                    Mã kỳ <strong className="font-mono">{finalCode}</strong> đã tồn tại trong hệ thống. Hãy chọn học kỳ hoặc năm học khác.
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Tên kỳ học *</span>
                  <input
                    type="text"
                    required
                    placeholder="VD: Học kỳ 2 (2026-2027)"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className="h-9 w-full px-3 border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Mã kỳ (Code) *</span>
                  <input
                    type="text"
                    required
                    placeholder="VD: 2026_2"
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    className="h-9 w-full px-3 font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2]"
                  />
                </label>
                {isDuplicateCode && (
                  <p className="sm:col-span-2 text-[11px] font-medium text-rose-600">
                    Mã kỳ <strong className="font-mono">{finalCode}</strong> đã tồn tại.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Nguồn bộ tiêu chí */}
          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-700">Nguồn bộ tiêu chí *</label>
            <div className="relative">
              <select
                value={rubricSourceType}
                onChange={(e) => setRubricSourceType(e.target.value as 'DEFAULT' | 'TERM')}
                className="h-9 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-800 focus:outline-none focus:border-[#1D6FC2] cursor-pointer"
              >
                <option value="DEFAULT">Bộ chuẩn hiện tại (khuyến nghị)</option>
                <option value="TERM">Sao chép từ một kỳ đã ban hành</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
            {rubricSourceType === 'TERM' && (
              <div className="relative mt-2">
                <select
                  required
                  value={sourceTermId}
                  onChange={(e) => setSourceTermId(e.target.value)}
                  className="h-9 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-800 focus:outline-none focus:border-[#1D6FC2] cursor-pointer"
                >
                  <option value="">Chọn kỳ nguồn</option>
                  {publishedSourceTerms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.code}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              </div>
            )}
            <p className="text-[11px] text-slate-500">
              Kỳ mới khởi tạo ở trạng thái <strong>Sắp diễn ra</strong> và kế thừa bản sao bộ tiêu chí độc lập.
            </p>
          </div>

          {/* Khung lịch trình thông minh */}
          <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 text-[#1D6FC2]" />
                Mốc thời gian (tự tính đến 23:59 giờ VN)
              </span>
              <div className="flex flex-wrap gap-1">
                {TERM_DURATION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyPreset(p)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition border ${
                      presetId === p.id
                        ? 'bg-[#1D6FC2] text-white border-[#1D6FC2]'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-[#1D6FC2] hover:text-[#1D6FC2]'
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Ngày bắt đầu *</span>
                <input
                  type="date"
                  required
                  value={dates.startDate}
                  onChange={(e) => handleDateChange('startDate', e.target.value)}
                  className="h-9 w-full px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2] text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700 flex items-center justify-between">
                  <span>Hạn nộp (SV) *</span>
                  <span className="text-[10px] font-semibold text-slate-400">+{submitDays} ngày</span>
                </span>
                <input
                  type="date"
                  required
                  min={dates.startDate}
                  value={dates.submissionDeadline}
                  onChange={(e) => handleDateChange('submissionDeadline', e.target.value)}
                  className="h-9 w-full px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2] text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700 flex items-center justify-between">
                  <span>Hạn duyệt (CB) *</span>
                  <span className="text-[10px] font-semibold text-slate-400">+{reviewDays} ngày</span>
                </span>
                <input
                  type="date"
                  required
                  min={dates.submissionDeadline}
                  value={dates.reviewDeadline}
                  onChange={(e) => handleDateChange('reviewDeadline', e.target.value)}
                  className="h-9 w-full px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2] text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700 flex items-center justify-between">
                  <span>Hạn phúc khảo *</span>
                  <span className="text-[10px] font-semibold text-slate-400">+{appealDays} ngày</span>
                </span>
                <input
                  type="date"
                  required
                  min={dates.reviewDeadline}
                  value={dates.appealDeadline}
                  onChange={(e) => handleDateChange('appealDeadline', e.target.value)}
                  className="h-9 w-full px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2] text-xs"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600 border-t border-slate-200/70">
              <span>
                Ngày kết thúc dự kiến: <strong className="text-slate-900">{formatShortVnDate(dates.appealDeadline)}</strong>
              </span>
              <span className="font-semibold text-[#1D6FC2]">Tổng thời lượng: {totalDays} ngày</span>
            </div>

            {autoNote && (
              <p className="flex items-start gap-1.5 rounded-lg bg-blue-50 border border-blue-100 px-2.5 py-1.5 text-[11px] text-blue-800">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#1D6FC2]" />
                <span>{autoNote}</span>
              </p>
            )}
          </div>

          {/* Tùy chọn nâng cao (thu gọn, mặc định bật quy trình căn cứ mới) */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              <span>
                Tùy chọn nâng cao{' '}
                <span className="font-normal text-slate-400">
                  ({evidenceBasisWorkflowEnabled ? 'Quy trình căn cứ tự động: Đang bật' : 'Quy trình truyền thống'})
                </span>
              </span>
              <ChevronDown className={`h-3.5 w-3.5 text-slate-400 transition-transform ${showAdvanced ? 'rotate-180' : ''}`} />
            </button>
            {showAdvanced && (
              <div className="border-t border-slate-100 px-3 py-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evidenceBasisWorkflowEnabled}
                    onChange={(e) => setEvidenceBasisWorkflowEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#1D6FC2] focus:ring-[#1D6FC2]"
                  />
                  <div>
                    <span className="text-xs font-semibold text-slate-900 block">
                      Áp dụng quy trình đối chiếu căn cứ tự động
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      Hỗ trợ nhập Excel căn cứ học vụ / hoạt động / CLB, chốt phiếu hàng loạt và khai báo minh chứng linh hoạt.
                    </span>
                  </div>
                </label>
              </div>
            )}
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 border border-slate-200 text-slate-700 font-semibold rounded-lg hover:bg-slate-50 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting || isDuplicateCode || !finalName || !finalCode}
              className="h-9 px-4 bg-[#1D6FC2] hover:bg-[#175A9E] text-white font-semibold rounded-lg disabled:opacity-40 transition"
            >
              {isSubmitting ? 'Đang tạo...' : 'Tạo kỳ học'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const EditTermDeadlinesModal: React.FC<{
  term: Term;
  isUpdating: boolean;
  onClose: () => void;
  onSubmit: (payload: UpdateTermDeadlinesPayload) => Promise<void>;
}> = ({ term, isUpdating, onClose, onSubmit }) => {
  const [dates, setDates] = useState<TermDateRange>(() => ({
    startDate: isoToVnYmd(term.startDate),
    submissionDeadline: isoToVnYmd(term.submissionDeadline),
    reviewDeadline: isoToVnYmd(term.reviewDeadline),
    appealDeadline: isoToVnYmd(term.appealDeadline),
  }));
  const [autoNote, setAutoNote] = useState('');
  const [evidenceBasisWorkflowEnabled, setEvidenceBasisWorkflowEnabled] = useState(
    term.evidenceBasisWorkflowEnabled ?? false,
  );

  const handleDateChange = (field: 'submissionDeadline' | 'reviewDeadline' | 'appealDeadline', value: string) => {
    const result = cascadeTermDates(dates, field, value, false);
    setDates(result.dates);
    setAutoNote(result.autoAdjustedNote);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      submissionDeadline: dates.submissionDeadline ? toVnEndOfDayIso(dates.submissionDeadline) : undefined,
      reviewDeadline: dates.reviewDeadline ? toVnEndOfDayIso(dates.reviewDeadline) : undefined,
      appealDeadline: dates.appealDeadline ? toVnEndOfDayIso(dates.appealDeadline) : undefined,
      evidenceBasisWorkflowEnabled,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Điều chỉnh hạn chót"
        className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="font-bold text-slate-900 text-sm">Điều chỉnh hạn chót</h3>
            <span className="text-[11px] text-slate-500">{term.name}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="pt-3.5 space-y-3 text-xs">
          {(
            [
              { field: 'submissionDeadline', label: 'Hạn nộp của SV', min: dates.startDate },
              { field: 'reviewDeadline', label: 'Hạn duyệt Cán bộ', min: dates.submissionDeadline },
              { field: 'appealDeadline', label: 'Hạn phúc khảo', min: dates.reviewDeadline },
            ] as const
          ).map(({ field, label, min }) => (
            <label key={field} className="block space-y-1">
              <span className="font-semibold text-slate-700 block">{label}</span>
              <input
                type="date"
                min={min || undefined}
                value={dates[field]}
                onChange={(e) => handleDateChange(field, e.target.value)}
                className="h-9 w-full px-2.5 border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D6FC2]"
              />
              {field === 'reviewDeadline' && (
                <span className="block text-[11px] text-slate-500">
                  Cần giữ Hạn duyệt (CB) ≤ Hạn phúc khảo; nếu kỳ sắp quá hạn phúc khảo, hãy nâng cả Hạn phúc khảo trước khi công bố.
                </span>
              )}
            </label>
          ))}

          {autoNote && (
            <p className="flex items-start gap-1.5 rounded-lg bg-blue-50 border border-blue-100 px-2.5 py-1.5 text-[11px] text-blue-800">
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#1D6FC2]" />
              <span>{autoNote}</span>
            </p>
          )}

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={evidenceBasisWorkflowEnabled}
                onChange={(e) => setEvidenceBasisWorkflowEnabled(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-[#1D6FC2] focus:ring-[#1D6FC2]"
              />
              <div>
                <span className="text-xs font-semibold text-slate-900 block">
                  Quy trình đối chiếu căn cứ tự động
                </span>
                <span className="text-[11px] text-slate-500 block mt-0.5">
                  Hỗ trợ import Excel căn cứ, chốt hàng loạt và khai báo linh hoạt cho kỳ này.
                </span>
              </div>
            </label>
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 border border-slate-200 text-slate-700 font-semibold rounded-lg hover:bg-slate-50 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isUpdating}
              className="h-9 px-4 bg-[#1D6FC2] hover:bg-[#175A9E] text-white font-semibold rounded-lg disabled:opacity-40 transition"
            >
              {isUpdating ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
