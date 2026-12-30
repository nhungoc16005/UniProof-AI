import React, { useCallback, useEffect, useState } from 'react';
import { useRealtimeEvents } from '../../lib/realtime';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { getClassificationBadge } from '../../lib/classification';
import { getCriterionEvidencePolicy } from '../../lib/criterionEvidencePolicy';
import { Criterion, CriterionAssessment, RubricPayload, User, PreviewFinalizeResult } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../components/ui/Toast';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  FileText,
  History,
  Send,
  CornerUpLeft,
  X,
  ExternalLink,
  ChevronRight,
  ShieldCheck,
  User as UserIcon,
  Check,
  Info,
  Building,
  GraduationCap,
  Eye,
  Sparkles,
  ChevronDown,
} from 'lucide-react';

const booleanFields = new Set([
  'leadershipRole',
  'improvedFromPreviousTerm', 'academicWarning', 'eligibleMembership', 'tuitionCompliance',
  'studentWeekParticipation', 'requiredSurveyParticipation', 'disciplinaryViolation', 'healthInsurance',
  'residenceDeclaration', 'organizerConfirmation', 'advisorConfirmation',
  'excellentDutyConfirmation', 'awardEvidence', 'institutionAwardEvidence',
]);

const DEFAULT_PASS_NOTE = 'Mặc định đạt tối đa theo quy chế (không ghi nhận vi phạm)';

const fieldLabels: Record<string, string> = {
  leadershipRole: 'Có chức vụ cán bộ lớp / đoàn thể',
  eligibleMembership: 'Đủ điều kiện tham gia CLB / nhóm NCKH',
  tuitionCompliance: 'Đóng học phí đúng hạn (không bị khóa tài khoản)',
  studentWeekParticipation: 'Tham gia đầy đủ tuần sinh hoạt công dân',
  healthInsurance: 'Tham gia bảo hiểm y tế đầy đủ',
  residenceDeclaration: 'Đăng ký tạm trú / tạm vắng đúng quy định',
  organizerConfirmation: 'Có xác nhận của đơn vị tổ chức / CTV',
  advisorConfirmation: 'Có xác nhận của giảng viên cố vấn / đơn vị phụ trách',
  excellentDutyConfirmation: 'Hoàn thành xuất sắc nhiệm vụ được xác nhận',
  awardEvidence: 'Có quyết định / giấy khen hợp lệ',
  institutionAwardEvidence: 'Có quyết định / giấy khen cấp Trường trở lên',
  attendanceViolations: 'Số lần vi phạm chuyên cần',
  classWarnings: 'Số lần bị nhắc nhở/không được vào lớp',
  examBans: 'Số học phần không được thi do vắng',
  unexcusedAbsences: 'Số lần vắng nhóm không lý do',
  excusedAbsences: 'Số lần vắng nhóm có lý do',
  missedGroupDeadlines: 'Số nội dung nhóm không hoàn thành đúng hạn',
  academicTier: 'Xếp loại học tập đã xác minh',
  improvedFromPreviousTerm: 'Điểm học tập cao hơn kỳ trước',
  academicWarning: 'Thuộc diện cảnh báo học tập',
  awardTier: 'Mức thành tích',
  officialAssessment: 'Kết luận xác minh chính thức',
  disciplinaryViolation: 'Có vi phạm điều cấm theo quy chế',
  nonCauseAccountLocks: 'Số lần khóa tài khoản do nguyên nhân khác',
  classTaskFailures: 'Số lần không hoàn thành việc lớp giao',
  unexcusedClassMeetingAbsences: 'Số lần vắng họp lớp không lý do',
  excusedClassMeetingAbsences: 'Số lần vắng họp lớp có lý do',
  requiredSurveyParticipation: 'Đã tham gia khảo sát bắt buộc',
  verifiedActivityCount: 'Số hoạt động có minh chứng đã duyệt (Tự động tính)',
  cheerleaderActivityCount: 'Số minh chứng cổ vũ đã duyệt (Tự động tính)',
  communityViolations: 'Số vi phạm tại nơi cư trú/cộng đồng',
  convertedCommunityPoints: 'Điểm hoạt động cộng đồng quy đổi',
  collectiveApprovalPercent: 'Tỷ lệ tập thể bình chọn (%)',
};

const isNumberField = (key: string) => /Count|Violations|Bans|Absences|Failures|Percent|Points|Locks|Warnings|Deadlines/i.test(key);

const getGradeClassification = getClassificationBadge;

export interface CardProps {
  studentId: string;
  termId: string;
  criterion: Criterion;
  assessment: CriterionAssessment | null;
  readOnly: boolean;
  canFinalize?: boolean;
  canReopen?: boolean;
  isAdmin?: boolean;
  onSaved: () => Promise<void>;
}

export const CriterionCard: React.FC<CardProps> = ({ studentId, termId, criterion, assessment, readOnly, canReopen=false, canFinalize = false, isAdmin = false, onSaved }) => {
  const fields: string[] = criterion.scoringConfig?.requiredData || [];
  const evidencePolicy = getCriterionEvidencePolicy(criterion);
  const assessmentReturnTo = isAdmin
    ? `/admin/results/${studentId}?termId=${encodeURIComponent(termId)}`
    : `/officer/students/${studentId}/assessment?termId=${encodeURIComponent(termId)}`;
  const [verifiedDraft, setVerifiedDraft] = useState<Record<string, string>>({});
  const [verificationNote, setVerificationNote] = useState(assessment?.verificationNote || '');
  const [finalScore, setFinalScore] = useState(String(assessment?.officialScore ?? assessment?.suggestedScore ?? ''));
  const [finalReason, setFinalReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const [key, value] of Object.entries(assessment?.verifiedData || {})) {
      initial[key] = typeof value === 'boolean' ? String(value) : String(value ?? '');
    }
    setVerifiedDraft(initial);
    setVerificationNote(assessment?.verificationNote || '');
    setFinalScore(String(assessment?.officialScore ?? assessment?.suggestedScore ?? ''));
    setFinalReason('');
  }, [assessment?.id, assessment?.updatedAt]);

  const action = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
      await onSaved();
      setMessage(success);
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Không lưu được dữ liệu.');
    } finally {
      setBusy(false);
    }
  };

  const toVerifiedData = () => {
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(verifiedDraft)) {
      if (value === '') continue;
      if (booleanFields.has(key)) data[key] = value === 'true';
      else if (key === 'academicTier' || key === 'awardTier' || key === 'officialAssessment') data[key] = value;
      else if (isNumberField(key) || key === 'officialScore') data[key] = Number(value);
      else data[key] = value;
    }
    return data;
  };

  return (
    <article className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      {/* Criterion Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="inline-flex items-center rounded-md bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#1D6FC2] border border-blue-100">
              Mục {criterion.code}
            </span>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                evidencePolicy.required
                  ? 'border-blue-200 bg-blue-100 text-blue-800'
                  : evidencePolicy.kind === 'AUTO_SYNC'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-slate-100 text-slate-700'
              }`}
            >
              {evidencePolicy.badgeLabel}
            </span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-xs font-semibold text-slate-500">Tối đa {criterion.maxScore} điểm</span>
          </div>
          <h3 className="font-heading font-bold text-base text-slate-900 leading-snug">{criterion.name}</h3>
          {criterion.confirmedActivities?.map(a=><p key={a.id} className="text-xs text-emerald-700">Đã xác nhận · {a.name} · {a.organizer}</p>)}
          {!!criterion.confirmedActivities?.length && assessment?.evidences?.some(e=>!e.activityId) && <p className="text-xs text-amber-800">Có minh chứng chưa liên kết hoạt động. Đối chiếu danh sách để tránh tính trùng.</p>}
          {criterion.description && (
            <p className="mt-1 text-xs text-slate-600 leading-relaxed max-w-2xl">{criterion.description}</p>
          )}
        </div>
        <div className="shrink-0 sm:text-right">
          {canReopen&&assessment?.status==='FINALIZED'&&assessment.updatedAt&&<button className="rounded-lg border border-amber-500 px-3 py-2 font-semibold text-amber-900 hover:bg-amber-50 transition-colors" disabled={busy} onClick={()=>{
            setReopenReason('');
            setShowReopenModal(true);
          }}>Mở lại mục</button>}
          {assessment?.status === 'FINALIZED' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 border border-emerald-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              Đã xác nhận: {assessment.officialScore} đ
            </span>
          ) : assessment?.status === 'READY_FOR_REVIEW' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 border border-amber-200">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
              Chờ duyệt: {assessment.suggestedScore ?? '—'} đ
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600 border border-slate-200">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
              Chờ xác minh căn cứ
            </span>
          )}
        </div>
      </div>

      {/* Comparison Grid: Student Self-Score vs Evidences & AI */}
      <div className="grid gap-3.5 sm:grid-cols-2">
        {/* Left: Student Declaration */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Sinh viên tự đánh giá
            </span>
            <span className="text-xs text-slate-400">Tối đa {criterion.maxScore} đ</span>
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-heading text-2xl font-extrabold text-slate-900 tabular-nums">
              {assessment?.selfScore !== null && assessment?.selfScore !== undefined ? assessment.selfScore : '—'}
            </span>
            <span className="text-xs font-medium text-slate-500">điểm</span>
          </div>
          {assessment?.selfNote ? (
            <div className="mt-2.5 rounded-lg border border-slate-200/80 bg-white p-2.5 text-xs text-slate-700 italic">
              "{assessment.selfNote}"
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-400 italic">Không có ghi chú thêm từ sinh viên.</p>
          )}
        </div>

        {/* Right: Evidences & AI Suggestions */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Hồ sơ minh chứng ({assessment?.evidences?.length || 0})
            </span>
            <ShieldCheck className="h-4 w-4 text-slate-400" />
          </div>

          {assessment?.evidences?.length ? (
            <ul className="mt-2 space-y-2">
              {assessment.evidences.map((evidence) => (
                <li key={evidence.id} className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      className="font-medium text-xs text-[#1D6FC2] hover:text-[#175A9E] hover:underline flex items-center gap-1 truncate"
                      to={
                        isAdmin
                          ? `/admin/evidence/${evidence.id}?${new URLSearchParams({ termId, studentId }).toString()}`
                          : `/officer/review/${evidence.id}?${new URLSearchParams({ termId, returnTo: assessmentReturnTo }).toString()}`
                      }
                    >
                      <span className="truncate">{evidence.declaredActivityName || 'Hồ sơ minh chứng'}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </Link>
                    <span className="shrink-0 inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700">
                      {({ APPROVED: 'Hợp lệ', REJECTED: 'Từ chối', NEEDS_SUPPLEMENT: 'Cần bổ sung' } as Record<string, string>)[evidence.status] || 'Chờ xác minh'}
                    </span>
                  </div>
                  {evidence.aiSuggestions?.[0] && (
                    <div className="mt-2 flex items-start gap-1.5 rounded-md bg-purple-50/80 border border-purple-100 p-2 text-[11px] text-purple-800">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5 text-purple-600" />
                      <p className="leading-snug">
                        <strong>AI gợi ý {evidence.aiSuggestions[0].suggestedScore ?? '—'} đ:</strong>{' '}
                        {evidence.aiSuggestions[0].reasoning}
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className={`mt-3 text-xs italic ${evidencePolicy.required ? 'text-amber-700' : 'text-slate-500'}`}>
              {evidencePolicy.officerHint}
            </p>
          )}
        </div>
      </div>

      {/* Verified Data Summary if exists */}
      {!!criterion.clubGroundings?.length && (
        <section className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-slate-700">
          <h3 className="font-semibold text-blue-900">Căn cứ CLB/BTC để đối chiếu</h3>
          <ul className="space-y-2">
            {criterion.clubGroundings.map(source => (
              <li key={source.id}>
                <strong>{source.organizationName}</strong> · {source.roleTitle}
                <p>{source.source || 'Lô nhập của Khoa'}{source.note ? ` · ${source.note}` : ''}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!assessment?.verifiedData && Object.keys(assessment.verifiedData).length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-1.5 mb-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700">Dữ liệu căn cứ đã lưu</span>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2 text-xs">
            {Object.entries(assessment.verifiedData).map(([key, value]) => (
              <div key={key} className="flex justify-between sm:justify-start sm:gap-2 border-b border-slate-50 pb-1">
                <dt className="text-slate-500">{fieldLabels[key] || key}:</dt>
                <dd className="font-semibold text-slate-900">{String(value)}</dd>
              </div>
            ))}
          </dl>
          {assessment.verificationNote && (
            <div className="mt-2.5 pt-2 border-t border-slate-100 text-xs text-slate-600">
              <strong className="text-slate-700">Ghi chú nguồn căn cứ:</strong> {assessment.verificationNote}
            </div>
          )}
        </div>
      )}

      {/* Verification Drawer / Accordion */}
      <details className="group rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden" open={!readOnly && (!assessment?.officialScore && assessment?.officialScore !== 0)}>
        <summary className="flex cursor-pointer items-center justify-between p-3.5 text-xs font-bold uppercase tracking-wider text-slate-700 hover:text-[#1D6FC2] transition-colors select-none">
          <span className="flex items-center gap-2">
            <span>Thẩm định căn cứ & Cập nhật dữ liệu tiêu chí</span>
            {fields.length > 0 && (
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-600 lowercase">
                {fields.length} trường dữ liệu
              </span>
            )}
          </span>
          <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-slate-200 bg-white p-4 space-y-4">
          {['15', '16'].includes(String(criterion.code || '')) &&
            fields.some((k) => verifiedDraft[k] === 'true') &&
            fields.some((k) => !verifiedDraft[k]) && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <span className="font-semibold">Cần xác minh bổ sung:</span>{' '}
                {assessment?.suggestionReason ||
                  'Đã duyệt minh chứng khen thưởng nhưng SV chưa có xác nhận vai trò cán bộ lớp/Đoàn thể ở TC14 — chỉ cần chọn nốt ô còn lại.'}
              </div>
            )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((key) => (
              <label key={key} className="block text-xs font-semibold text-slate-700">
                <span className="mb-1 block">{fieldLabels[key] || key}</span>
                {booleanFields.has(key) ? (
                  <div className="relative">
                    <select
                      value={verifiedDraft[key] ?? ''}
                      disabled={readOnly}
                      onChange={(event) => setVerifiedDraft((current) => ({ ...current, [key]: event.target.value }))}
                      className="h-9 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-900 disabled:bg-slate-50 focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition-colors cursor-pointer"
                    >
                      <option value="">Chưa xác minh</option>
                      <option value="true">Có</option>
                      <option value="false">Không</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  </div>
                ) : key === 'academicTier' ? (
                  <div className="relative">
                    <select
                      value={verifiedDraft[key] ?? ''}
                      disabled={readOnly}
                      onChange={(event) => setVerifiedDraft((current) => ({ ...current, [key]: event.target.value }))}
                      className="h-9 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-900 disabled:bg-slate-50 focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition-colors cursor-pointer"
                    >
                      <option value="">Chưa xác minh</option>
                      <option value="BELOW_AVERAGE">Yếu trở xuống</option>
                      <option value="AVERAGE">Trung bình</option>
                      <option value="ABOVE_AVERAGE">Khá</option>
                      <option value="GOOD">Giỏi</option>
                      <option value="EXCELLENT">Xuất sắc</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  </div>
                ) : key === 'awardTier' ? (
                  <div className="relative">
                    <select
                      value={verifiedDraft[key] ?? ''}
                      disabled={readOnly}
                      onChange={(event) => setVerifiedDraft((current) => ({ ...current, [key]: event.target.value }))}
                      className="h-9 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-900 disabled:bg-slate-50 focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition-colors cursor-pointer"
                    >
                      <option value="">Chưa xác minh</option>
                      <option value="NONE">Không tham gia / Không đạt giải (0đ)</option>
                      <option value="PARTICIPATED">Có tham gia, chưa đạt giải</option>
                      <option value="CONSOLATION_OR_HIGHER">Từ giải khuyến khích trở lên</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  </div>
                ) : (
                  <input
                    type={isNumberField(key) ? 'number' : 'text'}
                    min={isNumberField(key) ? 0 : undefined}
                    readOnly={readOnly || key === 'verifiedActivityCount' || key === 'cheerleaderActivityCount'}
                    placeholder={
                      key === 'verifiedActivityCount' || key === 'cheerleaderActivityCount'
                        ? 'Tự động tính từ hồ sơ đã duyệt'
                        : 'Nhập giá trị...'
                    }
                    value={verifiedDraft[key] ?? ''}
                    onChange={(event) => setVerifiedDraft((current) => ({ ...current, [key]: event.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 read-only:bg-slate-50 focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition-colors"
                  />
                )}
              </label>
            ))}
            {criterion.scoringConfig?.kind === 'manual_verified' && (
              <label className="block text-xs font-semibold text-slate-700">
                <span className="mb-1 block">Điểm theo căn cứ xác minh (0–{criterion.maxScore})</span>
                <input
                  type="number"
                  min="0"
                  max={criterion.maxScore}
                  step="0.5"
                  disabled={readOnly}
                  value={verifiedDraft.officialScore ?? ''}
                  onChange={(event) => {
                    const nextVal = event.target.value;
                    setVerifiedDraft((current) => ({ ...current, officialScore: nextVal }));
                    if (
                      evidencePolicy.kind === 'DEFAULT_PASS' &&
                      nextVal !== '' &&
                      Number(nextVal) !== criterion.maxScore &&
                      verificationNote.trim() === DEFAULT_PASS_NOTE
                    ) {
                      setVerificationNote('');
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 disabled:bg-slate-50 focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition-colors"
                />
              </label>
            )}
          </div>

          <label className="block text-xs font-semibold text-slate-700">
            <span className="mb-1 block">Nguồn / Căn cứ xác minh (Biên bản, danh sách, quyết định...)</span>
            <textarea
              value={verificationNote}
              disabled={readOnly}
              onChange={(event) => setVerificationNote(event.target.value)}
              rows={2}
              className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-900 placeholder-slate-400 disabled:bg-slate-50 focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none transition-colors"
              placeholder="Ghi rõ nguồn dữ liệu trường, văn bản hoặc xác nhận đã kiểm tra thực tế..."
            />
          </label>

          <div className="flex justify-end">
            <button
              disabled={readOnly || busy}
              onClick={() => {
                if (!verificationNote.trim()) {
                  setError('Vui lòng nhập nguồn / căn cứ xác minh trước khi lưu.');
                  return;
                }
                const adjustedOnDefaultPass =
                  evidencePolicy.kind === 'DEFAULT_PASS' &&
                  ((verifiedDraft.officialScore !== undefined && verifiedDraft.officialScore !== '' && Number(verifiedDraft.officialScore) !== criterion.maxScore) ||
                    Number(verifiedDraft.unexcusedAbsences || 0) > 0 ||
                    Number(verifiedDraft.excusedAbsences || 0) > 0 ||
                    Number(verifiedDraft.missedGroupDeadlines || 0) > 0 ||
                    Number(verifiedDraft.communityViolations || 0) > 0 ||
                    verifiedDraft.healthInsurance === 'false' ||
                    verifiedDraft.residenceDeclaration === 'false');
                if (adjustedOnDefaultPass && verificationNote.trim() === DEFAULT_PASS_NOTE) {
                  setVerificationNote('');
                  setError('Khi điều chỉnh giảm điểm so với mặc định, vui lòng ghi rõ lý do điều chỉnh.');
                  return;
                }
                void action(
                  () =>
                    apiClient.verifyCriterion(studentId, termId, criterion.id, {
                      data: toVerifiedData(),
                      note: verificationNote.trim(),
                    }),
                  'Đã lưu dữ liệu xác minh để tính điểm gợi ý.'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 transition-colors shadow-xs"
            >
              Lưu xác minh & Tính điểm gợi ý
            </button>
          </div>
        </div>
      </details>

      {/* Suggestion Banner */}
      {(assessment?.suggestionReason || assessment?.status === 'READY_FOR_REVIEW') && (
        <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-4 text-xs text-purple-950">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="h-4 w-4 text-purple-600" />
              <span className="font-bold uppercase tracking-wider text-purple-800">Điểm gợi ý:</span>
              <span className="font-heading font-extrabold text-base text-purple-900 tabular-nums">
                {assessment?.suggestedScore ?? 'Chưa thể tính'} / {criterion.maxScore} điểm
              </span>
              {evidencePolicy.kind === 'DEFAULT_PASS' &&
                assessment?.suggestedScore != null &&
                assessment.suggestedScore !== criterion.maxScore && (
                  <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    Mặc định {criterion.maxScore} → Cán bộ điều chỉnh {assessment.suggestedScore}
                  </span>
                )}
            </div>
            {assessment?.status === 'READY_FOR_REVIEW' && (
              <span className="rounded-full bg-purple-200/80 px-2 py-0.5 text-[10px] font-bold text-purple-900">
                Sẵn sàng chốt điểm
              </span>
            )}
          </div>
          {assessment?.suggestionReason && (
            <p className="mt-1.5 text-xs text-purple-900/90 leading-relaxed">{assessment.suggestionReason}</p>
          )}
        </div>
      )}

      {/* Officer Finalize Box */}
      {assessment?.status === 'READY_FOR_REVIEW' && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-emerald-900">
            Xác nhận điểm chính thức
          </div>
          <div className="grid gap-3 sm:grid-cols-[140px_1fr_auto] sm:items-end">
            <label className="text-xs font-semibold text-slate-700">
              Điểm chính thức
              <input
                type="number"
                min="0"
                max={criterion.maxScore}
                step="0.5"
                value={finalScore}
                disabled={readOnly}
                onChange={(event) => setFinalScore(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-heading font-bold text-slate-900 tabular-nums disabled:bg-slate-50 focus:border-emerald-600 focus:outline-none"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Lý do điều chỉnh (nếu khác điểm gợi ý)
              <input
                value={finalReason}
                disabled={readOnly}
                onChange={(event) => setFinalReason(event.target.value)}
                placeholder="Ghi rõ lý do nếu điều chỉnh khác điểm gợi ý..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-50 focus:border-emerald-600 focus:outline-none"
              />
            </label>
            <button
              disabled={
                readOnly || !canFinalize ||
                busy ||
                finalScore === '' ||
                (Number(finalScore) !== assessment?.suggestedScore && !finalReason.trim())
              }
              onClick={() =>
                action(
                  () =>
                    apiClient.finalizeCriterion(studentId, termId, criterion.id, {
                      score: Number(finalScore),
                      reason: finalReason,
                    }),
                  'Đã xác nhận điểm chính thức.'
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors shrink-0 shadow-xs"
            >
              <Check className="h-4 w-4" />
              Xác nhận điểm
            </button>
          </div>
        </div>
      )}

      {/* Finalized Status Info */}
      {assessment?.status === 'FINALIZED' && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Điểm chính thức đã chốt:{' '}
              <strong className="font-heading font-extrabold text-sm text-emerald-950 tabular-nums">
                {assessment.officialScore} / {criterion.maxScore} đ
              </strong>
              {assessment.officialReason && <span className="text-emerald-800"> · {assessment.officialReason}</span>}
            </span>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {showReopenModal && assessment?.updatedAt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby={`reopen-title-${criterion.id}`} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 id={`reopen-title-${criterion.id}`} className="font-heading font-bold text-base text-slate-900">
                  Mở lại mục {criterion.code}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Mở lại mục {criterion.code} sẽ xóa điểm chính thức của riêng mục này. Vui lòng nhập lý do để tiếp tục.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowReopenModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lý do mở lại <span className="text-rose-600">*</span>
              </label>
              <textarea
                autoFocus
                rows={3}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Nhập lý do mở lại mục..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowReopenModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={busy || !reopenReason.trim()}
                onClick={() => {
                  const trimmed = reopenReason.trim();
                  if (!trimmed || !assessment.updatedAt) return;
                  setShowReopenModal(false);
                  void action(
                    () => apiClient.reopenCriterion(studentId, termId, criterion.id, trimmed, assessment.updatedAt!),
                    'Đã mở lại mục. Cần xác minh và chốt lại.'
                  );
                }}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 font-bold text-white transition disabled:opacity-40"
              >
                Xác nhận mở lại
              </button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
};

export const StudentAssessment: React.FC = () => {
  const { studentId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { activeTerm, user } = useAuth();
  const termId = params.get('termId') || activeTerm.id;
  const tab = params.get('tab') || 'sheet';
  const [student, setStudent] = useState<User | null>(null);
  const [payload, setPayload] = useState<RubricPayload | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSendModal, setShowSendModal] = useState(false);
  const [ctsvFeedback, setCtsvFeedback] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [relatedAppeals, setRelatedAppeals] = useState<Array<{ id: string; content: string; status: string; page: number }>>([]);
  const [appealLoad, setAppealLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [appealRetry, setAppealRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (tab !== 'appeals' || user.role !== 'STAFF') return;
    setAppealLoad('loading');
    setRelatedAppeals([]);
    (async () => {
      const found: Array<{ id: string; content: string; status: string; page: number }> = [];
      let page = 1, scanned = 0, total = 0;
      do {
        const response = await apiClient.getAppealsPage({ termId, page, pageSize: 100 });
        if (cancelled) return;
        response.items.forEach((appeal, index) => {
          if (appeal.studentId === studentId) {
            found.push({ ...appeal, page: Math.floor((scanned + index) / 20) + 1 });
          }
        });
        scanned += response.items.length;
        total = response.total;
        page++;
        if (!response.items.length) break;
      } while (scanned < total);
      if (!cancelled) {
        setRelatedAppeals(found);
        setAppealLoad('ready');
      }
    })().catch(() => {
      if (!cancelled) setAppealLoad('error');
    });
    return () => { cancelled = true; };
  }, [tab, user.role, studentId, termId, appealRetry]);

  const isAdmin = user.role === 'ADMIN';
  const isReadOnly = isAdmin || !payload?.permissions?.canReview;
  const canFinalizeSheet = Boolean(!isReadOnly && !payload?.permissions?.reviewWindow?.appealCriteria && payload?.permissions?.canFinalize !== false && payload?.term?.id === termId &&
    payload.term.evidenceBasisWorkflowEnabled && ['ACTIVE', 'REVIEWING'].includes(payload.term.status));

  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  const [previewFinalize, setPreviewFinalize] = useState<PreviewFinalizeResult | null>(null);
  const [loadingPreviewFinalize, setLoadingPreviewFinalize] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState('');
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showQuickApproveModal, setShowQuickApproveModal] = useState(false);
  const [quickApprovePreview, setQuickApprovePreview] = useState<any>(null);
  const [loadingQuickApprove, setLoadingQuickApprove] = useState(false);
  const [executingQuickApprove, setExecutingQuickApprove] = useState(false);
  const [quickApproveError, setQuickApproveError] = useState('');
  const [includeMissingEvidenceZero, setIncludeMissingEvidenceZero] = useState(true);

  const loadQuickApprovePreview = async (includeZero: boolean) => {
    setQuickApprovePreview(null);
    setQuickApproveError('');
    setLoadingQuickApprove(true);
    try {
      const data = await apiClient.previewQuickApproveStudent(studentId, termId, includeZero);
      if (current.current === context) setQuickApprovePreview(data);
    } catch (err: any) {
      setQuickApproveError(err.response?.data?.message || err.message || 'Không kiểm tra được dữ liệu duyệt nhanh.');
    } finally {
      setLoadingQuickApprove(false);
    }
  };

  const handleOpenQuickApproveModal = async () => {
    if (!canFinalizeSheet) return;
    setShowQuickApproveModal(true);
    setIncludeMissingEvidenceZero(true);
    await loadQuickApprovePreview(true);
  };

  const handleConfirmQuickApprove = async () => {
    setExecutingQuickApprove(true);
    setQuickApproveError('');
    try {
      const res = await apiClient.executeQuickApproveStudent(studentId, termId, includeMissingEvidenceZero);
      setShowQuickApproveModal(false);
      await load();
      toast.success(
        `Đã duyệt nhanh ${res.approvedEvidenceCount} minh chứng GREEN sạch và chốt ${res.finalizedCriteriaCount} tiêu chí. ` +
          (res.stoppedCriteriaCount > 0
            ? `Còn ${res.stoppedCriteriaCount} tiêu chí dừng lại để kiểm tra tay.`
            : 'Đã sạch toàn bộ phiếu!'),
      );
    } catch (err: any) {
      setQuickApproveError(err.response?.data?.message || err.message || 'Không thực thi được duyệt nhanh.');
    } finally {
      setExecutingQuickApprove(false);
    }
  };

  const context = termId + ':' + studentId;
  const current = React.useRef(context);
  current.current = context;
  const handleOpenFinalizeModal = async () => {
    if (!canFinalizeSheet) return;
    setPreviewFinalize(null);
    setShowFinalizeModal(true);
    setLoadingPreviewFinalize(true);
    setFinalizeError('');
    try {
      const data = await apiClient.previewFinalizeStudent(studentId, termId);
      if (current.current === context) setPreviewFinalize(data);
    } catch (err: any) {
      setFinalizeError(err.response?.data?.message || err.message || 'Lỗi khi kiểm tra điều kiện chốt phiếu.');
    } finally {
      setLoadingPreviewFinalize(false);
    }
  };

  const handleConfirmFinalize = async () => {
    if (!canFinalizeSheet) return;
    setIsFinalizing(true);
    setFinalizeError('');
    try {
      const res = await apiClient.finalizeStudent(studentId, { termId });
      setShowFinalizeModal(false);
      await load();
      toast.success(`Đã chốt thành công ${res.finalizedCount} tiêu chí. Tổng điểm chính thức: ${res.officialTotalScore} điểm.`);
    } catch (err: any) {
      setFinalizeError(err.response?.data?.message || err.message || 'Không thể chốt phiếu.');
    } finally {
      setIsFinalizing(false);
    }
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [u, result, events] = await Promise.all([
        apiClient.getUserById(studentId, termId),
        apiClient.getStudentAssessments(studentId, termId),
        apiClient.getAssessmentHistory(termId, studentId),
      ]);
      if (current.current !== context) return;
      setStudent(u);
      setPayload(result);
      setHistory(events);
    } catch (err: any) {
      setError(err.response?.data?.error?.message || err.response?.data?.message || 'Không tải được phiếu.');
    } finally {
      if (current.current === context) setLoading(false);
    }
  };

  useEffect(() => {
    setOpened(params.get('criterionId')); setStudent(null); setHistory([]); setPayload(null);
    setShowFinalizeModal(false); setPreviewFinalize(null); setReturnReason('');
    setShowSendModal(false); setCtsvFeedback('');
    if (studentId && termId) void load();
  }, [studentId, termId]);

  const handleRealtimeStudentAssessment = useCallback(() => {
    if (studentId && termId) void load();
  }, [studentId, termId]);

  useRealtimeEvents(
    ['ASSESSMENT_SUBMITTED', 'AI_JOB_UPDATED', 'REVIEW_COMPLETED', 'HANDOFF_UPDATED', 'PUBLICATION_UPDATED', 'APPEAL_UPDATED'],
    handleRealtimeStudentAssessment,
  );

  useEffect(() => {
    if (!opened) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpened(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [opened]);

  const act = async (fn: () => Promise<any>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      if (current.current !== context) return;
      setReturnReason('');
      await load();
    } catch (err: any) {
      setError(err.response?.data?.error?.message || err.response?.data?.message || 'Không lưu được.');
    } finally {
      setBusy(false);
    }
  };

  const criteria = payload?.categories.flatMap((c) => c.criteria) || [];
  const selected = criteria.find((c) => c.id === opened);
  const total =
    payload?.categories.reduce(
      (sum, cat) =>
        sum +
        Math.min(
          cat.maxScore,
          cat.criteria.reduce((n, c) => n + (c.assessment?.officialScore ?? 0), 0)
        ),
      0
    ) ?? 0;

  const selfTotal =
    payload?.categories.reduce(
      (sum, cat) =>
        sum +
        Math.min(
          cat.maxScore,
          cat.criteria.reduce((n, c) => n + (c.assessment?.selfScore ?? 0), 0)
        ),
      0
    ) ?? 0;

  const suggestedTotal =
    payload?.categories.reduce(
      (sum, cat) =>
        sum +
        Math.min(
          cat.maxScore,
          cat.criteria.reduce((n, c) => n + (c.assessment?.suggestedScore ?? 0), 0)
        ),
      0
    ) ?? 0;
  const count = criteria.filter((c) => c.assessment?.status === 'FINALIZED').length;
  const evidence = criteria.flatMap((c) => (c.assessment?.evidences || []).map((e) => ({ ...e, criterion: c })));

  const requestedReturn = params.get('returnTo') || '';
  const safeStaffReturn = ['/officer?', '/officer/evaluations?', '/officer/students?', '/officer/queue?', '/officer/appeals?'].some((path) =>
    requestedReturn.startsWith(path)
  );
  const returnUrl = isAdmin
    ? requestedReturn.startsWith('/admin/results?') || requestedReturn.startsWith('/admin/appeals?')
      ? requestedReturn
      : `/admin/results?termId=${termId}`
    : safeStaffReturn
    ? requestedReturn
    : `/officer/students?termId=${termId}`;

  const progressPercent = criteria.length ? Math.round((count / criteria.length) * 100) : 0;
  const gradeInfo = getGradeClassification(total);

  return (
    <div className="space-y-6">
      {/* Top Navigation Back */}
      <div className="flex items-center justify-between">
        <Link
          to={returnUrl}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#1D6FC2] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Quay lại danh sách</span>
        </Link>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
              isReadOnly
                ? 'bg-slate-100 text-slate-600 border-slate-200'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${isReadOnly ? 'bg-slate-400' : 'bg-emerald-500'}`}
            />
            {isReadOnly ? 'Chế độ chỉ xem' : 'Có quyền thẩm định'}
          </span>
        </div>
      </div>

      {/* Executive Student Score Banner */}
      <div className="rounded-xl border border-slate-200 border-t-[3px] border-t-[#1D6FC2] bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Student Identity Details */}
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#1D6FC2] border border-blue-100 font-heading text-base font-bold">
              {student?.fullName ? student.fullName.split(' ').slice(-1)[0][0] : <UserIcon className="h-5 w-5" />}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-lg font-bold text-slate-900 tracking-tight">
                  {student?.fullName || 'Đang tải thông tin sinh viên...'}
                </h1>
                {student?.studentCode && (
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 border border-slate-200">
                    {student.studentCode}
                  </span>
                )}
                {payload?.handoff?.status === 'SENT' && (
                  <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1D6FC2] border border-blue-200">
                    Đã gửi CTSV
                  </span>
                )}
                {payload?.submission?.status === 'RETURNED' && (
                  <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
                    Đã trả sinh viên
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-y-1 gap-x-2.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <GraduationCap className="h-3.5 w-3.5 text-slate-400" />
                  <strong className="font-semibold text-slate-800">{student?.class?.name || student?.class?.code || '—'}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1">
                  <Building className="h-3.5 w-3.5 text-slate-400" />
                  {student?.faculty?.name || student?.class?.faculty?.name || '—'}
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-500">{payload?.term?.name || activeTerm.name}</span>
              </div>
            </div>
          </div>

          {/* Right: Unified 3-Score Summary & Progress */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 border-t border-slate-100 pt-3 lg:border-t-0 lg:border-l lg:pl-5 lg:pt-0">
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50/60 divide-x divide-slate-200">
              <div className="px-3.5 py-2 text-center min-w-[82px]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                  SV tự chấm
                </div>
                <div className="mt-0.5 font-heading text-base font-bold text-slate-800 tabular-nums">
                  {selfTotal} <span className="text-[11px] font-normal text-slate-400">đ</span>
                </div>
              </div>
              <div className="px-3.5 py-2 text-center min-w-[88px]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                  Gợi ý
                </div>
                <div className="mt-0.5 font-heading text-base font-bold text-slate-800 tabular-nums">
                  {suggestedTotal} <span className="text-[11px] font-normal text-slate-400">đ</span>
                </div>
              </div>
              <div className="px-4 py-2 text-center bg-white rounded-r-xl min-w-[125px]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#1D6FC2] whitespace-nowrap">
                  Khoa chốt
                </div>
                <div className="mt-0.5 flex items-baseline justify-center gap-1.5">
                  <span className="font-heading text-lg font-extrabold text-[#1D6FC2] tabular-nums">
                    {total}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">/ 100</span>
                  <span className={`inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-bold border ${gradeInfo.color}`}>
                    {gradeInfo.label}
                  </span>
                </div>
              </div>
            </div>

            <div className="w-full sm:w-36">
              <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                <span>Tiến độ chốt</span>
                <span className="font-bold tabular-nums text-slate-800">{count}/{criteria.length}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    progressPercent === 100 ? 'bg-emerald-500' : 'bg-[#1D6FC2]'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Global Alerts / Notices */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold">Đã xảy ra lỗi:</strong> {error}
          </div>
        </div>
      )}

      {!isAdmin && payload?.permissions?.reviewWindow && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-amber-900">
          Hạn chấm · {new Date(payload.permissions.reviewWindow.deadline).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}
          {' '}{payload.permissions.reviewWindow.finalizeReason || payload.permissions.reviewWindow.reopened}
          {' · Hạn nộp '}{new Date(payload.permissions.reviewWindow.submissionDeadline).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}
        </div>
      )}
      {(payload?.permissions?.sendBlockers?.length ?? 0) > 0 && !isReadOnly ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold">Chưa thể gửi CTSV:</strong> {payload?.permissions?.sendBlockers?.join('; ')}
          </div>
        </div>
      ) : null}

      {payload?.handoff?.returnReason && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <CornerUpLeft className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold">Lý do CTSV trả kết quả:</strong> {payload.handoff.returnReason}
          </div>
        </div>
      )}

      {payload?.submission?.returnReason && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
          <CornerUpLeft className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong className="font-semibold">Yêu cầu sinh viên sửa:</strong> {payload.submission.returnReason}
          </div>
        </div>
      )}

      {/* Action Bar for Officer */}
      {!isReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <div className="text-xs text-slate-500">
            Hoàn tất thẩm định các tiêu chí rồi <strong className="text-slate-700">Chốt phiếu</strong> và <strong className="text-slate-700">Gửi CTSV</strong>. Nếu phiếu thiếu thông tin, bấm <strong className="text-amber-800">Trả sinh viên</strong>.
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canFinalizeSheet && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOpenQuickApproveModal()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-600" />
                <span>Duyệt nhanh phần sạch</span>
              </button>
            )}
            {canFinalizeSheet && (
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenFinalizeModal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>Chốt phiếu sinh viên</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy || !!payload?.permissions?.reviewWindow?.reopened || payload?.submission?.status !== 'SUBMITTED'}
              title={payload?.submission?.status !== 'SUBMITTED' ? 'Chỉ trả phiếu khi sinh viên đang ở trạng thái đã nộp (SUBMITTED)' : undefined}
              onClick={() => {
                setReturnReason('');
                setShowReturnModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <CornerUpLeft className="h-3.5 w-3.5" />
              <span>Trả sinh viên</span>
            </button>
            <button
              type="button"
              disabled={busy || !payload?.permissions?.canSend}
              onClick={() => {
                setCtsvFeedback('');
                setShowSendModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-40 disabled:pointer-events-none transition-colors shadow-xs cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Gửi CTSV</span>
            </button>
          </div>
        </div>
      )}

      {/* Modern Segmented Navigation Tabs */}
      <div className="flex border-b border-slate-200">
        {[
          ['sheet', 'Nội dung đánh giá', FileText, null],
          ['evidence', 'Hồ sơ minh chứng', ShieldCheck, evidence.length],
          ...(!isAdmin ? [['appeals', 'Phúc khảo liên quan', AlertCircle, relatedAppeals.length]] : []),
          ['history', 'Lịch sử đánh giá', History, history.length],
        ].map(([key, label, Icon, badgeCount]: any) => {
          const isActive = tab === key;
          return (
            <button
              key={key}
              onClick={() =>
                setParams((p) => {
                  const n = new URLSearchParams(p);
                  n.set('tab', key);
                  n.set('termId', termId);
                  return n;
                })
              }
              className={`inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold transition-all border-b-2 -mb-[1px] ${
                isActive
                  ? 'border-[#1D6FC2] text-[#1D6FC2]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {badgeCount !== null && (
                <span
                  className={`rounded-full px-2 py-0.2 text-[10px] font-bold ${
                    isActive ? 'bg-blue-100 text-[#1D6FC2]' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Contents */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-16 text-center text-xs text-slate-500">
          Đang tải thông tin chi tiết phiếu rèn luyện...
        </div>
      ) : !payload?.rubricVersion ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Kỳ này chưa có bộ tiêu chí đã ban hành. Không thể tạo dữ liệu thay thế.
        </div>
      ) : tab === 'sheet' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs min-w-[780px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="border-r border-slate-200 py-3 px-2.5 w-12 text-center">STT</th>
                  <th className="border-r border-slate-200 py-3 px-4">Nội dung tiêu chí</th>
                  <th className="border-r border-slate-200 py-3 px-2.5 w-16 text-center">Tối đa</th>
                  <th className="border-r border-slate-200 py-3 px-3 w-24 text-center">SV tự chấm</th>
                  <th className="border-r border-slate-200 py-3 px-3 w-36 text-center">Minh chứng & Căn cứ</th>
                  <th className="border-r border-slate-200 py-3 px-3 w-24 text-center">Điểm gợi ý</th>
                  <th className="py-3 px-3 w-32 text-center">Khoa chốt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payload.categories.map((cat, idx) => {
                  const catSelfTotal = Math.min(
                    cat.maxScore,
                    cat.criteria.reduce((n, c) => n + (c.assessment?.selfScore ?? 0), 0),
                  );
                  const catOfficialTotal = Math.min(
                    cat.maxScore,
                    cat.criteria.reduce((n, c) => n + (c.assessment?.officialScore ?? 0), 0)
                  );
                  const catSuggestedTotal = Math.min(
                    cat.maxScore,
                    cat.criteria.reduce((n, c) => n + (c.assessment?.suggestedScore ?? 0), 0)
                  );
                  const catEvCount = cat.criteria.reduce((n, c) => n + (c.assessment?.evidences?.length || 0), 0);
                  const roman = ['I', 'II', 'III', 'IV', 'V'][idx] || String(idx + 1);
                  return (
                    <React.Fragment key={cat.key}>
                      <tr className="bg-blue-50/70 font-bold text-slate-900 border-y border-blue-100">
                        <td className="border-r border-blue-100/80 py-2.5 px-2.5 text-center text-[#1D6FC2]">{roman}</td>
                        <td className="border-r border-blue-100/80 py-2.5 px-4 uppercase tracking-wide text-xs">{cat.name}</td>
                        <td className="border-r border-blue-100/80 py-2.5 px-2.5 text-center tabular-nums">{cat.maxScore}</td>
                        <td className="border-r border-blue-100/80 py-2.5 px-3 text-center text-[#1D6FC2] tabular-nums">{catSelfTotal} / {cat.maxScore}</td>
                        <td className="border-r border-blue-100/80 py-2.5 px-3 text-center text-slate-600 font-semibold">{catEvCount} minh chứng</td>
                        <td className="border-r border-blue-100/80 py-2.5 px-3 text-center text-slate-700 tabular-nums">{catSuggestedTotal} đ</td>
                        <td className="py-2.5 px-3 text-center text-[#1D6FC2] tabular-nums">{catOfficialTotal} / {cat.maxScore} đ</td>
                      </tr>
                      {cat.criteria.map((c) => {
                        const isFinalized = c.assessment?.status === 'FINALIZED';
                        const isReady = c.assessment?.status === 'READY_FOR_REVIEW';
                        const evCount = c.assessment?.evidences?.length || 0;
                        const policy = getCriterionEvidencePolicy(c);
                        return (
                          <tr
                            key={c.id}
                            id={'criterion-' + c.id}
                            onClick={() => setOpened(c.id)}
                            className="hover:bg-slate-50/80 transition-colors align-top cursor-pointer group"
                          >
                            <td className="border-r border-slate-100 py-3 px-2.5 text-center font-semibold text-slate-700 tabular-nums">
                              {c.code}
                            </td>
                            <td className="border-r border-slate-100 py-3 px-4">
                              <div className="font-semibold text-slate-900 group-hover:text-[#1D6FC2] transition-colors">
                                {c.name}
                              </div>
                              {c.description && (
                                <p className="mt-0.5 text-[11px] leading-4 text-slate-500 line-clamp-2">
                                  {c.description}
                                </p>
                              )}
                              {!!c.confirmedActivities?.length && (
                                <p className="mt-1 text-[11px] font-medium text-emerald-700">
                                  Đã xác nhận {c.confirmedActivities.length} hoạt động ({c.confirmedActivities.map((a) => a.name).join(', ')})
                                </p>
                              )}
                            </td>
                            <td className="border-r border-slate-100 py-3 px-2.5 text-center font-semibold text-slate-700 tabular-nums">
                              {c.maxScore}
                            </td>
                            <td className="border-r border-slate-100 py-3 px-3 text-center font-semibold text-slate-800 tabular-nums">
                              {c.assessment?.selfScore !== null && c.assessment?.selfScore !== undefined
                                ? `${c.assessment.selfScore} đ`
                                : '—'}
                            </td>
                            <td className="border-r border-slate-100 py-3 px-3 text-center">
                              {evCount > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1D6FC2] border border-blue-200">
                                  {evCount} minh chứng
                                </span>
                              ) : c.confirmedActivities?.length ? (
                                <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                                  Đã có căn cứ
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  {policy.required ? 'Chưa có' : policy.badgeLabel}
                                </span>
                              )}
                            </td>
                            <td className="border-r border-slate-100 py-3 px-3 text-center tabular-nums">
                              {c.assessment?.suggestedScore !== null && c.assessment?.suggestedScore !== undefined ? (
                                <strong className="text-slate-900 font-bold">{c.assessment.suggestedScore} đ</strong>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center justify-center gap-1.5">
                                {isFinalized && c.assessment?.officialScore != null ? (
                                  <span className="inline-flex items-center rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 font-bold tabular-nums">
                                    {c.assessment.officialScore} đ
                                  </span>
                                ) : isReady ? (
                                  <span className="inline-flex items-center rounded-full bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold">
                                    Chờ chốt
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                                <button
                                  type="button"
                                  aria-label="Thẩm định"
                                  title={isReadOnly ? 'Xem chi tiết tiêu chí' : 'Thẩm định tiêu chí'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpened(c.id);
                                  }}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-blue-50 hover:text-[#1D6FC2] transition-colors"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="border-r border-slate-200 py-3 px-4 text-xs text-slate-600">
                    Tổng kết phiếu rèn luyện · <strong className="text-[#1D6FC2] tabular-nums">{count}/{criteria.length}</strong> tiêu chí đã chốt
                  </td>
                  <td className="border-r border-slate-200 py-3 px-3 text-center font-bold text-slate-800 tabular-nums">
                    {selfTotal} đ
                  </td>
                  <td className="border-r border-slate-200 py-3 px-3 text-center text-xs text-slate-600">
                    {evidence.length} minh chứng
                  </td>
                  <td className="border-r border-slate-200 py-3 px-3 text-center font-bold text-slate-800 tabular-nums">
                    {suggestedTotal} đ
                  </td>
                  <td className="py-3 px-3 text-center">
                    <span className="font-heading font-extrabold text-base text-[#1D6FC2] tabular-nums">
                      {total}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500"> / 100 đ</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : tab === 'appeals' && !isAdmin ? (
        <section aria-label="Phúc khảo của sinh viên" className="space-y-3">
          {appealLoad === 'loading' ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
              Đang tải danh sách phúc khảo liên quan...
            </div>
          ) : appealLoad === 'error' ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-xs text-red-800">
              Không tải được phúc khảo.{' '}
              <button className="underline font-semibold" onClick={() => setAppealRetry((n) => n + 1)}>
                Thử lại
              </button>
            </div>
          ) : relatedAppeals.length ? (
            relatedAppeals.map((appeal) => (
              <Link
                key={appeal.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-xs hover:border-[#1D6FC2] shadow-xs transition-colors"
                to={`/officer/appeals?termId=${encodeURIComponent(termId)}&status=&page=${appeal.page}&appealId=${encodeURIComponent(
                  appeal.id
                )}`}
              >
                <div>
                  <p className="font-medium text-slate-900">{appeal.content}</p>
                  <span className="mt-1 inline-block text-[11px] text-slate-500">
                    Trạng thái:{' '}
                    {({ PENDING: 'Chờ xử lý', ACCEPTED: 'Đã chấp thuận', REJECTED: 'Đã từ chối' } as Record<
                      string,
                      string
                    >)[appeal.status] || appeal.status}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D6FC2]">
                  Xem đơn <ChevronRight className="h-4 w-4" />
                </span>
              </Link>
            ))
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
              Không có đơn phúc khảo nào trong kỳ này đối với sinh viên này.
            </div>
          )}
        </section>
      ) : tab === 'evidence' ? (
        <div className="space-y-2.5">
          {evidence.map((e) => (
            <Link
              key={e.id}
              className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs hover:border-[#1D6FC2] transition-colors"
              to={
                isAdmin
                  ? `/admin/evidence/${e.id}?termId=${termId}&studentId=${studentId}`
                  : `/officer/review/${e.id}?termId=${termId}&studentId=${studentId}`
              }
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#1D6FC2]">Mục {e.criterion.code}</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-xs text-slate-600">{e.criterion.name}</span>
                </div>
                <p className="font-heading font-bold text-sm text-slate-900">
                  {e.declaredActivityName || 'Hồ sơ minh chứng'}
                </p>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Trạng thái:</span>
                  <span className="font-medium text-slate-800">
                    {({ APPROVED: 'Hợp lệ', REJECTED: 'Từ chối', NEEDS_SUPPLEMENT: 'Cần bổ sung' } as Record<
                      string,
                      string
                    >)[e.status] || 'Chờ xác minh'}
                  </span>
                  {e.aiSuggestions?.[0] && (
                    <span className="text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1">
                      AI gợi ý: {e.aiSuggestions[0].suggestedScore ?? '—'} đ
                    </span>
                  )}
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-slate-400" />
            </Link>
          ))}
          {!evidence.length && (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
              Chưa có hồ sơ minh chứng nào được nộp cho phiếu này.
            </div>
          )}
        </div>
      ) : (
        <ol className="space-y-2.5">
          {history.map((h) => (
            <li key={h.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <strong className="text-xs font-bold text-slate-900">{h.action}</strong>
                <span className="text-slate-400 text-[11px]">{new Date(h.createdAt).toLocaleString('vi-VN')}</span>
              </div>
              <p className="text-slate-600">Thực hiện bởi: {h.user?.fullName || 'Hệ thống'}</p>
              {h.newValue?.feedback && <p>Phản hồi v{h.newValue.revision} · {h.newValue.feedback}<br/>
                Tổng điểm {h.newValue.previousScore} → {h.newValue.totalScore} · {h.newValue.changedCriteria?.join(', ') || 'Giữ nguyên điểm'}</p>}
              {h.newValue?.reason && (
                <div className="mt-1 rounded-lg bg-slate-50 p-2.5 text-slate-800 border border-slate-200 text-xs">
                  {h.newValue.reason}
                </div>
              )}
            </li>
          ))}
          {!history.length && (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
              Chưa có lịch sử thay đổi trên phiếu này.
            </div>
          )}
        </ol>
      )}

      {/* Criterion Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          onClick={() => setOpened(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={'Đánh giá mục ' + selected.code}
            className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Thẩm định chi tiết
                </span>
                <h2 className="font-heading font-bold text-lg text-slate-900">
                  Mục {selected.code}: {selected.name}
                </h2>
              </div>
              <button
                autoFocus
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
                onClick={() => setOpened(null)}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {payload?.permissions?.reviewWindow?.appealCriteria && !payload.permissions.reviewWindow.appealCriteria.includes(selected.id) &&
              <p className="p-3 text-sm text-amber-800">Mục này không thuộc phạm vi phúc khảo đã chấp thuận.</p>}
            <CriterionCard
              key={selected.id}
              studentId={studentId}
              termId={termId}
              criterion={selected}
              assessment={selected.assessment || null}
              canReopen={!isReadOnly && !!payload?.term?.workflowEnabled && payload.term.status==='ACTIVE' && !payload.publication}
              readOnly={isReadOnly || (!!payload?.permissions?.reviewWindow?.appealCriteria && !payload.permissions.reviewWindow.appealCriteria.includes(selected.id)) || payload?.permissions?.canVerify === false || (selected.assessment?.status==='FINALIZED' && !payload?.publication && !!payload?.term?.workflowEnabled)}
              canFinalize={payload?.permissions?.canFinalize}
              isAdmin={isAdmin}
              onSaved={load}
            />
          </div>
        </div>
      )}

      {/* Modal Chốt Phiếu Sinh Viên */}
      {showFinalizeModal && canFinalizeSheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full p-5 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Chốt phiếu đánh giá sinh viên
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {student?.fullName} ({student?.studentCode}) · Lớp {student?.class?.code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFinalizeModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md"
              >
                ✕
              </button>
            </div>

            {loadingPreviewFinalize ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Đang kiểm tra điều kiện chốt và tổng hợp tiêu chí...
              </div>
            ) : previewFinalize ? (
              <div className="space-y-3 flex-1 overflow-y-auto">
                {/* Blockers */}
                {previewFinalize.blockers.length > 0 && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 space-y-2">
                    <strong className="block font-semibold">Chưa thể chốt phiếu do còn các vấn đề sau:</strong>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {previewFinalize.blockers.map((b, idx) => (
                        <li key={idx}>{b}</li>
                      ))}
                    </ul>
                    {!!previewFinalize.pendingEvidences?.length && (
                      <div className="pt-1.5 border-t border-rose-200/80 space-y-1">
                        <span className="block text-[11px] font-semibold text-rose-900">Minh chứng cần xử lý:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {previewFinalize.pendingEvidences.map((ev) => (
                            <Link
                              key={ev.id}
                              to={`/officer/review/${ev.id}?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
                              onClick={() => setShowFinalizeModal(false)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-white px-2 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                            >
                              {ev.criterionCode ? `TC${ev.criterionCode}: ` : ''}
                              {ev.declaredActivityName || 'Minh chứng'} ({ev.status}) →
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {typeof previewFinalize.totalProjectedScore === 'number' && (
                  <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
                    <span className="font-semibold text-emerald-900">Tổng điểm dự kiến sau chốt:</span>
                    <strong className="font-heading text-sm font-extrabold text-emerald-800 tabular-nums">
                      {previewFinalize.totalProjectedScore} / 100 điểm
                    </strong>
                  </div>
                )}

                {/* Warnings */}
                {previewFinalize.warnings.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 space-y-1">
                    <strong className="block font-semibold">Lưu ý khi chốt:</strong>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {previewFinalize.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Bảng xem trước 16 tiêu chí */}
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-2.5 py-2">Mã</th>
                        <th className="px-2.5 py-2">Tên tiêu chí</th>
                        <th className="px-2 py-2 text-center">SV chấm</th>
                        <th className="px-2 py-2 text-center">Gợi ý</th>
                        <th className="px-2 py-2 text-center">Chốt đề xuất</th>
                        <th className="px-2.5 py-2">Trạng thái / Ghi chú</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {previewFinalize.criteria.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="px-2.5 py-2 font-mono font-bold text-slate-800">{c.code}</td>
                          <td className="px-2.5 py-2 text-slate-700 max-w-[200px] truncate" title={c.name}>
                            {c.name}
                          </td>
                          <td className="px-2 py-2 text-center font-mono">
                            {c.selfScore !== null ? c.selfScore : '—'}
                          </td>
                          <td className="px-2 py-2 text-center font-mono font-semibold text-blue-700">
                            {c.suggestedScore !== null ? c.suggestedScore : '—'}
                          </td>
                          <td className="px-2 py-2 text-center font-mono font-bold text-emerald-800">
                            {c.projectedScore ?? '—'}
                          </td>
                          <td className="px-2.5 py-2">
                            {c.status === 'ALREADY_FINALIZED' ? (
                              <span className="text-emerald-700 font-semibold text-[11px]">Đã chốt</span>
                            ) : c.status === 'READY_TO_FINALIZE' ? (
                              <span className="text-emerald-700 font-semibold text-[11px]">Sẵn sàng chốt</span>
                            ) : (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-rose-700 text-[11px]">{c.reason || c.status}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowFinalizeModal(false);
                                    setOpened(c.id);
                                    window.setTimeout(() => {
                                      document.getElementById('criterion-' + c.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    }, 100);
                                  }}
                                  className="shrink-0 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
                                >
                                  Đi tới tiêu chí
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {finalizeError && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                    {finalizeError}
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 text-xs">
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => setShowFinalizeModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isFinalizing || !previewFinalize?.canFinalize}
                onClick={handleConfirmFinalize}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 font-bold text-white transition disabled:opacity-40"
              >
                {isFinalizing ? 'Đang chốt phiếu...' : 'Xác nhận Chốt phiếu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showQuickApproveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-sky-600" />
                  Duyệt nhanh phần sạch (Approve-by-Exception)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chỉ duyệt minh chứng AI GREEN sạch (≥ 85%, không có cờ nghi vấn) và chốt tiêu chí theo điểm gợi ý hệ thống.
                </p>
              </div>
              <button type="button" onClick={() => setShowQuickApproveModal(false)} className="text-slate-400 hover:text-slate-700 p-1 rounded-md">✕</button>
            </div>

            {loadingQuickApprove ? (
              <div className="p-8 text-center text-xs text-slate-500">Đang phân tích minh chứng và tiêu chí...</div>
            ) : quickApproveError ? (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">{quickApproveError}</div>
            ) : quickApprovePreview ? (
              <div className="space-y-3 flex-1 overflow-y-auto text-xs">
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={includeMissingEvidenceZero}
                      disabled={loadingQuickApprove || executingQuickApprove}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setIncludeMissingEvidenceZero(next);
                        void loadQuickApprovePreview(next);
                      }}
                      className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                    />
                    <span>Chốt 0đ cho tiêu chí SV tự chấm &gt; 0đ nhưng không có minh chứng/căn cứ</span>
                  </label>
                  {(quickApprovePreview.missingEvidenceZeroCount ?? 0) > 0 && (
                    <span className="shrink-0 rounded bg-amber-200/80 px-1.5 py-0.5 text-[11px] font-bold text-amber-950">
                      {quickApprovePreview.missingEvidenceZeroCount} tiêu chí
                    </span>
                  )}
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1.5">
                  <div className="font-bold text-emerald-900">
                    Sẽ duyệt: {quickApprovePreview.evidencesToApprove?.length || 0} minh chứng GREEN sạch &amp; {quickApprovePreview.criteriaToFinalize?.length || 0} tiêu chí
                  </div>
                  {quickApprovePreview.evidencesToApprove?.length > 0 && (
                    <ul className="list-disc pl-4 text-emerald-900 space-y-0.5">
                      {quickApprovePreview.evidencesToApprove.map((ev: any) => (
                        <li key={ev.id}>
                          {ev.criterionCode ? `TC${ev.criterionCode}: ` : ''}{ev.declaredActivityName}
                          {ev.confidence != null ? ` (AI ${Math.round(ev.confidence * 100)}%)` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  {quickApprovePreview.criteriaToFinalize?.length > 0 && (
                    <ul className="list-disc pl-4 text-emerald-800 space-y-0.5">
                      {quickApprovePreview.criteriaToFinalize.map((c: any) => (
                        <li key={c.criterionId}>
                          <strong>TC{c.code}</strong> ({c.name}): chốt <strong>{c.suggestedScore ?? 'theo aggregator'}đ</strong>
                          {c.autoZeroNoEvidence ? (
                            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              Không có minh chứng (SV tự chấm {c.selfScore}đ) → Chốt 0đ
                            </span>
                          ) : c.scoreDiffers && (
                            <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              SV tự chấm {c.selfScore}đ → Chốt {c.suggestedScore}đ
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {(quickApprovePreview.evidencesToStop?.length > 0 || quickApprovePreview.criteriaToStop?.length > 0) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1.5">
                    <div className="font-bold text-amber-900">
                      Sẽ dừng lại để kiểm tra tay ({quickApprovePreview.criteriaToStop?.length || 0} tiêu chí):
                    </div>
                    <ul className="list-disc pl-4 text-amber-900 space-y-0.5">
                      {(quickApprovePreview.criteriaToStop || []).map((c: any) => (
                        <li key={c.criterionId}>
                          <strong>TC{c.code}</strong> ({c.name}): {c.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 text-xs">
              <button
                type="button"
                disabled={executingQuickApprove}
                onClick={() => setShowQuickApproveModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={
                  executingQuickApprove ||
                  loadingQuickApprove ||
                  !quickApprovePreview ||
                  ((quickApprovePreview.evidencesToApprove?.length || 0) === 0 && (quickApprovePreview.criteriaToFinalize?.length || 0) === 0)
                }
                onClick={() => void handleConfirmQuickApprove()}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 font-bold text-white transition disabled:opacity-40"
              >
                {executingQuickApprove ? 'Đang duyệt nhanh...' : 'Xác nhận duyệt nhanh'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="send-ctsv-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 id="send-ctsv-title" className="font-heading font-bold text-base text-slate-900">
                  Gửi kết quả đến CTSV
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Gửi phiên bản {(payload?.handoff?.revision ?? 0) + 1} đến CTSV và khóa sửa phiếu?
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowSendModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
                aria-label="Đóng"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {payload?.permissions?.requiresFeedback && (
              <div className="space-y-2">
                {payload.handoff?.returnReason && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900">
                    <span className="font-semibold">Lý do CTSV trả lại:</span> {payload.handoff.returnReason}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phản hồi bắt buộc cho CTSV <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    autoFocus
                    rows={3}
                    value={ctsvFeedback}
                    onChange={(e) => setCtsvFeedback(e.target.value)}
                    placeholder="Nhập phản hồi giải trình gửi CTSV..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#1D6FC2] focus:ring-1 focus:ring-[#1D6FC2] focus:outline-none"
                  />
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowSendModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  payload?.handoff?.revision == null ||
                  (Boolean(payload?.permissions?.requiresFeedback) && !ctsvFeedback.trim())
                }
                onClick={() => {
                  const revision = payload?.handoff?.revision;
                  if (revision == null) return;
                  const feedback = payload?.permissions?.requiresFeedback ? ctsvFeedback.trim() : undefined;
                  if (payload?.permissions?.requiresFeedback && !feedback) return;
                  setShowSendModal(false);
                  void act(() => apiClient.sendFacultyResults(termId, [studentId], [{ studentId, revision, feedback }]));
                }}
                className="px-4 py-2 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] font-bold text-white transition disabled:opacity-40"
              >
                Xác nhận gửi
              </button>
            </div>
          </div>
        </div>
      )}
      {showReturnModal && !isReadOnly && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="return-sheet-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 id="return-sheet-title" className="font-heading font-bold text-base text-slate-900">
                  Trả phiếu đánh giá cho sinh viên
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Trả toàn bộ phiếu sẽ hủy các điểm chốt đang làm.
                  {payload?.permissions?.reviewWindow?.deadline && (
                    <> Sinh viên phải nộp lại trước <strong>{new Date(payload.permissions.reviewWindow.deadline).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</strong>.</>
                  )}
                </p>
              </div>
              <button type="button" disabled={busy} onClick={() => setShowReturnModal(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer" aria-label="Đóng">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              Lưu ý: Nếu sinh viên chỉ thiếu 1 tệp ảnh/chứng nhận, bạn có thể yêu cầu bổ sung trực tiếp tại minh chứng thay vì trả cả phiếu.
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Lý do yêu cầu sinh viên sửa <span className="text-rose-600">*</span>
              </label>
              <textarea
                autoFocus
                rows={3}
                aria-label="Lý do trả phiếu"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Ghi rõ mục cần sinh viên điều chỉnh hoặc bổ sung..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 text-xs">
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowReturnModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={busy || !returnReason.trim()}
                onClick={() => {
                  const reason = returnReason.trim();
                  if (!reason) return;
                  setShowReturnModal(false);
                  void act(() => apiClient.returnSelfAssessment(studentId, termId, reason));
                }}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 font-bold text-white transition disabled:opacity-40 cursor-pointer"
              >
                Xác nhận trả phiếu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
