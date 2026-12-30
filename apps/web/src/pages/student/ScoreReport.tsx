import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRealtimeEvents } from '../../lib/realtime';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { useStudentAssessmentAccess } from '../../hooks/useStudentAssessmentAccess';
import { StudentAssessmentNotice } from '../../components/StudentAssessmentNotice';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import { getCriterionEvidencePolicy, type EvidenceRequirementPolicy } from '../../lib/criterionEvidencePolicy';
import { renderGroundingSource } from '../../lib/sourceLink';
import { Criterion, Evidence, EvidenceAiTestResult, RubricCategory, RubricPayload } from '../../types';
import { BarChart3, Check, Eye, FilePlus2, FileText, Printer, RotateCcw, RotateCw, Save, ScanText, Search, SlidersHorizontal, Trash2, X, Sparkles, ZoomIn } from 'lucide-react';
import { BatchEvidenceUploadModal } from '../../components/student/BatchEvidenceUploadModal';
import { ImageRotateModal } from '../../components/student/ImageRotateModal';
import { EVIDENCE_TYPE_OPTIONS, normalizeEvidenceTypeForSelect } from '../../lib/evidenceTypes';
import { normalizeAngle, rotateImageDataUrl } from '../../lib/imageRotate';
import { computeStudentEstimatedScores } from '../../lib/studentEstimatedScore';
import { toast } from '../../components/ui/Toast';

export { getCriterionEvidencePolicy, type EvidenceRequirementPolicy };

interface CategoryView extends RubricCategory {
  confirmedScore: number | null;
  finalizedCount: number;
}

const evidenceStatusLabels: Record<string, string> = {
  DRAFT: 'Bản nháp', PROCESSING: 'Đang xử lý AI', VERIFIED: 'Đã xác minh', PLAUSIBLE: 'Đang đối chiếu',
  NEEDS_SUPPLEMENT: 'Cần bổ sung', NEEDS_HUMAN_REVIEW: 'Chờ cán bộ duyệt', INVALID: 'Không hợp lệ',
  APPROVED: 'Đã duyệt', REJECTED: 'Bị từ chối', APPEALING: 'Đang khiếu nại', WITHDRAWN: 'Đã rút',
};

const evidenceBadgeTone = (status: string) => {
  if (status === 'APPROVED' || status === 'VERIFIED') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'REJECTED' || status === 'INVALID') return 'border-rose-200 bg-rose-50 text-rose-700';
  if (status === 'NEEDS_SUPPLEMENT' || status === 'NEEDS_HUMAN_REVIEW' || status === 'APPEALING' || status === 'PLAUSIBLE') {
    return 'border-amber-200 bg-amber-50 text-amber-800';
  }
  if (status === 'PROCESSING') return 'border-violet-200 bg-violet-50 text-violet-700';
  return 'border-slate-200 bg-slate-100 text-slate-600';
};

const criterionMatchLabels: Record<string, string> = {
  MATCHED: 'Có dấu hiệu phù hợp',
  NOT_MATCHED: 'Không phù hợp',
  NEEDS_HUMAN_REVIEW: 'Cần cán bộ xem xét',
  UNVERIFIABLE: 'Chưa đủ căn cứ',
};

const documentCheckStatusLabels: Record<string, string> = {
  PASS: 'đạt',
  REVIEW: 'cần xem',
  FAIL: 'không khớp',
  NOT_CHECKED: 'chưa kiểm tra',
};

const storedDocumentChecks = (evidence: Evidence) => {
  const run = evidence.aiProcessingJobs?.[0]?.pipelineRuns?.[0];
  const rubricVersionId = evidence.criterionAssessment?.criterion?.rubricVersionId;
  if (
    run?.status !== 'COMPLETED'
    || run.inputVersion !== evidence.version
    || run.rubricVersionId !== rubricVersionId
  ) return undefined;
  return run.output?.documentChecks;
};

const shortDocumentSummary = (checks: NonNullable<ReturnType<typeof storedDocumentChecks>>) => {
  const relevantKeys = ['quality', 'identity', 'term', 'alteration', 'signature_seal', 'source'];
  return checks
    .filter((check) => relevantKeys.includes(check.key))
    .map((check) => `${check.label}: ${documentCheckStatusLabels[check.status] || check.status}`)
    .join(' · ');
};

export const ScoreReport: React.FC = () => {
  const { user, activeTerm, terms, isLoading: isAuthLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const termIdParam = searchParams.get('termId');

  // BL-024: Phân giải nguồn chọn kỳ thống nhất giữa URL, context và request
  const { selectedTerm, termError, isTermLoading } = useMemo(() => {
    if (isAuthLoading || terms.length === 0) {
      return { selectedTerm: null, termError: null, isTermLoading: true };
    }
    if (termIdParam) {
      const match = terms.find((t) => t.id === termIdParam);
      if (!match) {
        return {
          selectedTerm: null,
          termError: `Mã kỳ học "${termIdParam}" không hợp lệ hoặc không tồn tại trong hệ thống.`,
          isTermLoading: false,
        };
      }
      return { selectedTerm: match, termError: null, isTermLoading: false };
    }
    // Không có termId trên URL: dùng kỳ hiện tại đã xác thực
    const fallback = activeTerm?.id ? activeTerm : (terms.find((t) => t.status === 'ACTIVE') || terms[0]);
    return { selectedTerm: fallback, termError: null, isTermLoading: false };
  }, [isAuthLoading, terms, termIdParam, activeTerm]);

  // Chuẩn hóa URL bằng replace khi chưa có query termId
  useEffect(() => {
    if (selectedTerm && !termIdParam) {
      const params = new URLSearchParams(location.search);
      params.set('termId', selectedTerm.id);
      navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
    }
  }, [selectedTerm, termIdParam, location.search, location.pathname, navigate]);

  const effectiveTermId = selectedTerm?.id || '';
  const access = useStudentAssessmentAccess(user?.id, effectiveTermId);
  const pageKey = `${user?.id}:${effectiveTermId}`;
  const currentPage = useRef(pageKey);
  currentPage.current = pageKey;
  const loadVersion = useRef(0);
  const autosaveTimerRef = useRef<number | null>(null);

  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [evidences, setEvidences] = useState<Evidence[]>([]);
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [evidenceCriterion, setEvidenceCriterion] = useState<Criterion | null>(null);
  const [expandedAiEvidenceId, setExpandedAiEvidenceId] = useState<string | null>(null);
  const [previewEvidenceImage, setPreviewEvidenceImage] = useState<{ url: string; name: string } | null>(null);
  const [editingEvidence, setEditingEvidence] = useState<Evidence | null>(null);
  const [showNewEvidenceForm, setShowNewEvidenceForm] = useState(false);
  const [evidenceForm, setEvidenceForm] = useState({ activityId: '', declaredActivityName: '', description: '', declaredRole: 'PARTICIPANT', evidenceType: 'GIAY_CHUNG_NHAN', participationDate: new Date().toISOString().slice(0, 10) });
  const [evidenceFormFiles, setEvidenceFormFiles] = useState<File[]>([]);
  const [stagedFilePreviews, setStagedFilePreviews] = useState<Record<number, { original: string; current: string; angle: number }>>({});
  const [rotateFormFileIdx, setRotateFormFileIdx] = useState<number | null>(null);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [modalError, setModalError] = useState('');
  const [aiTestingEvidenceId, setAiTestingEvidenceId] = useState<string | null>(null);
  const [aiTestResults, setAiTestResults] = useState<Record<string, EvidenceAiTestResult>>({});
  const [savingAll, setSavingAll] = useState(false);
  const [submittingAll, setSubmittingAll] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [autosaving, setAutosaving] = useState(false);
  const dirtyScores = useRef(false);
  const [preflight, setPreflight] = useState<(Awaited<ReturnType<typeof apiClient.getAssessmentPreflight>> & { termId?: string }) | null>(null);
  const currentTermRef = useRef(effectiveTermId);
  const submitGenerationRef = useRef(0);

  useEffect(() => {
    currentTermRef.current = effectiveTermId;
    setPreflight(null);
  }, [effectiveTermId]);

  const load = async (quiet = false) => {
    if (!user?.id || !effectiveTermId || termError || isTermLoading) return;
    const version = ++loadVersion.current;
    if (!quiet) { setLoading(true); setRubric(null); setDraftScores({}); setEvidenceCriterion(null); setEditingEvidence(null); setEvidenceFormFiles([]); setAiTestResults({}); setAiTestingEvidenceId(null); }
    setLoadError('');
    let loadingStep = 'rubric và điểm tự đánh giá';
    try {
      const rubricData = await access.refresh();
      if (!rubricData || currentPage.current !== pageKey || loadVersion.current !== version) return;
      loadingStep = 'bảng điểm';
      const scoreData = await apiClient.getConductDashboard(effectiveTermId);
      const evidenceList: Evidence[] = [];
      for (let page = 1; ; page += 1) {
        loadingStep = 'danh sách minh chứng';
        const items = await apiClient.getEvidences({ studentId: user.id, termId: effectiveTermId, page, pageSize: 200 });
        evidenceList.push(...items);
        if (items.length < 200) break;
      }
      if (currentPage.current !== pageKey || loadVersion.current !== version) return;
      setRubric(rubricData);
      setSummary(scoreData);
      setEvidences(evidenceList);
      const criteria = rubricData.categories.flatMap((category) => category.criteria);
      const scores: Record<string, string> = {};
      criteria.forEach((criterion) => {
        if (criterion.assessment?.selfScore != null) scores[criterion.id] = String(criterion.assessment.selfScore);
      });
      if (!quiet) setDraftScores(scores);
    } catch (error: any) {
      if (currentPage.current !== pageKey || loadVersion.current !== version) return;
      const status = error.response?.status;
      const backendMessage = error.response?.data?.message || error.response?.data?.error?.message;
      if (!error.response) {
        setLoadError(`Không kết nối được máy chủ khi tải ${loadingStep}. Vui lòng kiểm tra kết nối mạng và thử lại.`);
      } else {
        setLoadError(`Không tải được ${loadingStep}${status ? ` (mã lỗi ${status})` : ''}.${backendMessage ? ` ${backendMessage}` : ' Vui lòng thử lại sau ít phút.'}`);
      }
    } finally {
      if (!quiet && currentPage.current === pageKey && loadVersion.current === version) setLoading(false);
    }
  };

  useEffect(() => {
    // Khi kỳ học thay đổi: hủy timer autosave cũ, reset state và tải lại
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    dirtyScores.current = false;
    void load();
  }, [user?.id, effectiveTermId, termError]);

  const handleRealtimeScore = useCallback(() => {
    if (!dirtyScores.current) void load(true);
  }, [user?.id, effectiveTermId, termError]);

  useRealtimeEvents(
    ['ASSESSMENT_SUBMITTED', 'AI_JOB_UPDATED', 'REVIEW_COMPLETED', 'HANDOFF_UPDATED', 'PUBLICATION_UPDATED', 'APPEAL_UPDATED'],
    handleRealtimeScore,
  );

  const categories: CategoryView[] = useMemo(() => (rubric?.categories || []).map((category) => ({
    ...category,
    finalizedCount: category.criteria.filter((criterion) => criterion.assessment?.status === 'FINALIZED').length,
    confirmedScore: category.criteria.some((criterion) => criterion.assessment?.status === 'FINALIZED')
      ? summary?.categories?.find((item: any) => item.key === category.key)?.score ?? null
      : null,
  })), [rubric, summary]);

  const filteredCategories = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    if (!query) return categories;
    return categories.map((category) => ({
      ...category,
      criteria: category.criteria.filter((criterion) =>
        criterion.code.toLocaleLowerCase('vi').includes(query) ||
        criterion.name.toLocaleLowerCase('vi').includes(query) ||
        criterion.description?.toLocaleLowerCase('vi').includes(query),
      ),
    })).filter((category) => category.criteria.length > 0);
  }, [categories, search]);

  const canWrite = Boolean(!loading && !termError && rubric?.rubricVersion && access.canEdit);
  const officialScore = summary?.officialScore;

  const round2 = (val: number) => Math.round((val + Number.EPSILON) * 100) / 100;
  const isActivityCriterion = (c?: Criterion | null) => {
    if (!c) return false;
    const kind = String(c.scoringConfig?.kind || '');
    return ['activity_threshold', 'community_activity_tier', 'award_tier'].includes(kind) || ['5', '8', '9', '10', '12', '13'].includes(String(c.code || '').trim());
  };
  const scoreValue = (criterion: Criterion) => {
    const raw = draftScores[criterion.id] ?? '';
    if (!raw.trim()) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= criterion.maxScore ? value : null;
  };
  const categorySelfScore = (category: RubricCategory) =>
    round2(Math.min(category.maxScore, category.criteria.reduce((subtotal, criterion) => subtotal + (scoreValue(criterion) ?? 0), 0)));
  const selfTotal = round2(Math.min(100, categories.reduce((total, category) => total + categorySelfScore(category), 0)));
  const selfEnteredCount = categories.flatMap((category) => category.criteria).filter((criterion) => scoreValue(criterion) !== null).length;

  const estimateSummary = useMemo(
    () =>
      computeStudentEstimatedScores({
        categories,
        evidences,
        term: selectedTerm,
      }),
    [categories, evidences, selectedTerm],
  );

  const applyEstimatedScore = (criterionId: string, estimated: number) => {
    if (!canWrite) return;
    dirtyScores.current = true;
    setDraftScores((current) => ({ ...current, [criterionId]: String(estimated) }));
  };

  const applicableEstimatedCriteria = useMemo(() => {
    if (!canWrite) return [] as Array<{ id: string; score: number }>;
    const list: Array<{ id: string; score: number }> = [];
    for (const cat of categories) {
      for (const criterion of cat.criteria) {
        const est = estimateSummary.byCriterionId[criterion.id];
        if (!est || est.estimatedScore == null || est.estimatedScore <= 0) continue;
        const currentVal = scoreValue(criterion);
        if (currentVal === null || currentVal < est.estimatedScore) {
          list.push({ id: criterion.id, score: est.estimatedScore });
        }
      }
    }
    return list;
  }, [canWrite, categories, estimateSummary, draftScores]);

  const applyAllEstimatedScores = () => {
    if (!canWrite || applicableEstimatedCriteria.length === 0) return;
    dirtyScores.current = true;
    setDraftScores((current) => {
      const next = { ...current };
      for (const item of applicableEstimatedCriteria) {
        next[item.id] = String(item.score);
      }
      return next;
    });
    toast.success(`Đã điền điểm dự kiến cho ${applicableEstimatedCriteria.length} tiêu chí vào cột Tự đánh giá.`);
  };

  // BL-013: Ghép minh chứng theo liên kết trực tiếp, ưu tiên hơn review cũ và không ghép bằng criterion.code giữa các rubric
  const evidenceFor = (criterion: Criterion) => evidences.filter((evidence) => {
    const directCriterionId = evidence.criterionAssessment?.criterion?.id || evidence.criterionAssessment?.criterionId || evidence.criterionId;
    if (directCriterionId) {
      return directCriterionId === criterion.id;
    }
    // Fallback legacy nếu không có liên kết trực tiếp
    if (evidence.reviews?.length) {
      const matchedReview = evidence.reviews.find((r) => r.criterionId === criterion.id);
      if (matchedReview && (!evidence.termId || evidence.termId === effectiveTermId)) {
        return true;
      }
      return false;
    }
    if (evidence.criterion?.id) {
      return evidence.criterion.id === criterion.id;
    }
    return false;
  });

  const saveAllScores = async (quiet = false) => {
    if (!canWrite || !rubric?.categories || !effectiveTermId) return false;
    const startTermId = effectiveTermId;
    const scores = rubric.categories.flatMap((category) => category.criteria.map((criterion) => ({
      criterionId: criterion.id,
      score: (draftScores[criterion.id] ?? '').trim() === '' ? null : Number(draftScores[criterion.id]),
    })));
    for (const item of scores) {
      const criterion = rubric.categories.flatMap((category) => category.criteria).find((entry) => entry.id === item.criterionId)!;
      if (item.score !== null && (!Number.isFinite(item.score) || item.score < 0 || item.score > criterion.maxScore)) {
        setLoadError(`Điểm mục ${criterion.code} phải nằm trong khoảng 0–${criterion.maxScore}.`);
        return false;
      }
    }
    if (quiet) setAutosaving(true); else setSavingAll(true);
    setLoadError(''); if (!quiet) setNotice('');
    try {
      const updated = await apiClient.saveSelfAssessments(startTermId, scores);
      if (currentPage.current !== `${user?.id}:${startTermId}`) return false;
      setRubric(updated);
      access.accept(updated);
      dirtyScores.current = false;
      setLastSavedAt(new Date());
      if (!quiet) setNotice('Đã lưu toàn bộ điểm tự đánh giá. Đây chưa phải điểm chính thức.');
      return true;
    } catch (error: any) {
      if (currentPage.current !== `${user?.id}:${startTermId}`) return false;
      const message = error.response?.data?.message || 'Không lưu được phiếu tự đánh giá.';
      setLoadError(Array.isArray(message) ? message.join(' ') : message);
      return false;
    } finally { setSavingAll(false); setAutosaving(false); }
  };

  const submitAll = async () => {
    const generation = ++submitGenerationRef.current;
    const targetTermId = effectiveTermId;
    if (!targetTermId) return;
    if (!await saveAllScores()) return;
    if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
    try {
      const pf = await apiClient.getAssessmentPreflight(targetTermId);
      if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
      setPreflight({ ...pf, termId: targetTermId });
    } catch (error: any) {
      if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
      setLoadError(error.response?.data?.error?.message || 'Không kiểm tra được điều kiện nộp phiếu.');
    }
  };

  const submittingRef = useRef(false);
  const confirmSubmit = async () => {
    if (submittingRef.current || !preflight?.canSubmit || !effectiveTermId || preflight.termId !== currentTermRef.current) return;
    const generation = ++submitGenerationRef.current;
    const targetTermId = effectiveTermId;
    submittingRef.current = true;
    setSubmittingAll(true); setLoadError(''); setNotice('');
    try {
      const result = await apiClient.submitSelfAssessment(targetTermId);
      if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
      setPreflight(null);
      await load(true);
      setNotice(`Đã nộp phiếu và ${result.submittedEvidenceCount} minh chứng. Phiếu hiện đang chờ xử lý.`);
    } catch (error: any) {
      if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
      setPreflight(null);
      const message = error.response?.data?.error?.message || error.response?.data?.message || 'Không nộp được phiếu.';
      setLoadError(Array.isArray(message) ? message.join(' ') : message);
    } finally { submittingRef.current = false; setSubmittingAll(false); }
  };

  useEffect(() => {
    if (!canWrite || !dirtyScores.current || savingAll || submittingAll) return;
    autosaveTimerRef.current = window.setTimeout(() => { if (dirtyScores.current) void saveAllScores(true); }, 2000);
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [draftScores, canWrite, savingAll, submittingAll, effectiveTermId]);

  const clearEvidenceFormFiles = () => {
    setEvidenceFormFiles([]);
    setStagedFilePreviews({});
    setRotateFormFileIdx(null);
  };

  const handleSelectEvidenceFormFiles = async (files: File[]) => {
    setEvidenceFormFiles(files);
    const nextPreviews: Record<number, { original: string; current: string; angle: number }> = {};
    for (let i = 0; i < files.length; i++) {
      if (files[i].type.startsWith('image/')) {
        try {
          const url = await fileAsDataUrl(files[i]);
          nextPreviews[i] = { original: url, current: url, angle: 0 };
        } catch {
          // ignore preview error
        }
      }
    }
    setStagedFilePreviews(nextPreviews);
  };

  const quickRotateFormFile = async (idx: number, delta: number) => {
    const entry = stagedFilePreviews[idx];
    const file = evidenceFormFiles[idx];
    if (!entry || !file) return;
    const nextAngle = normalizeAngle(entry.angle + delta);
    try {
      const rotated = await rotateImageDataUrl(entry.original, nextAngle, file.type || 'image/jpeg');
      setStagedFilePreviews((prev) => ({ ...prev, [idx]: { ...entry, current: rotated, angle: nextAngle } }));
    } catch {
      toast.error('Không thể xoay ảnh này.');
    }
  };

  const renderStagedFormFileRotators = () => {
    const imgIndices = evidenceFormFiles
      .map((f, idx) => (f.type.startsWith('image/') && stagedFilePreviews[idx] ? idx : -1))
      .filter((idx) => idx >= 0);
    if (!imgIndices.length) return null;
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        {imgIndices.map((idx) => {
          const file = evidenceFormFiles[idx];
          const prev = stagedFilePreviews[idx];
          return (
            <div key={`${file.name}-${idx}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-1.5 shadow-2xs">
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100">
                <img src={prev.current} alt={file.name} className="h-full w-full object-cover" />
                {prev.angle !== 0 && (
                  <span className="absolute top-0.5 left-0.5 rounded bg-slate-900/75 px-1 text-[8px] font-bold text-white">
                    {prev.angle > 0 ? `+${prev.angle}°` : `${prev.angle}°`}
                  </span>
                )}
              </div>
              <div className="min-w-0 max-w-[150px] space-y-1">
                <div className="truncate text-[10px] font-medium text-slate-700" title={file.name}>{file.name}</div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void quickRotateFormFile(idx, -90)}
                    title="Xoay trái 90°"
                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-600 hover:bg-blue-50 hover:text-[#1D6FC2]"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void quickRotateFormFile(idx, 90)}
                    title="Xoay phải 90°"
                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-600 hover:bg-blue-50 hover:text-[#1D6FC2]"
                  >
                    <RotateCw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotateFormFileIdx(idx)}
                    className="inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1D6FC2] hover:bg-blue-100"
                  >
                    <SlidersHorizontal className="h-2.5 w-2.5" />
                    Chỉnh góc
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const openEvidenceManager = (criterion: Criterion) => {
    setEvidenceCriterion(criterion);
    setEditingEvidence(null);
    setShowNewEvidenceForm(false);
    setModalError('');
    setEvidenceForm({ activityId: '', declaredActivityName: '', description: '', declaredRole: 'PARTICIPANT', evidenceType: 'GIAY_CHUNG_NHAN', participationDate: new Date().toISOString().slice(0, 10) });
    clearEvidenceFormFiles();
  };

  const editEvidence = (evidence: Evidence) => {
    setShowNewEvidenceForm(false);
    setModalError('');
    setEditingEvidence(evidence);
    setEvidenceForm({
      activityId: evidence.activityId || '',
      declaredActivityName: evidence.declaredActivityName || '', description: evidence.description || '',
      declaredRole: evidence.declaredRole || 'PARTICIPANT', evidenceType: normalizeEvidenceTypeForSelect(evidence.evidenceType),
      participationDate: evidence.participationDate ? new Date(evidence.participationDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
    });
    clearEvidenceFormFiles();
  };

  const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Không đọc được tệp.'));
    reader.onerror = () => reject(new Error(`Không đọc được tệp ${file.name}.`));
    reader.readAsDataURL(file);
  });

  const saveEvidenceDraft = async () => {
    if (!canWrite) return;
    if (!evidenceCriterion || !evidenceForm.declaredActivityName.trim()) { setModalError('Vui lòng nhập tên hoạt động minh chứng.'); return; }
    if (evidenceFormFiles.some((file) => file.size > 8 * 1024 * 1024)) { setModalError('Mỗi tệp minh chứng phải nhỏ hơn 8 MB.'); return; }
    if (selectedTerm?.evidenceBasisWorkflowEnabled && !editingEvidence && !evidenceFormFiles.length && evidenceForm.description.trim().length < 10) {
      setModalError('Với quy trình căn cứ mới không đính kèm tệp, vui lòng nhập mô tả chi tiết tối thiểu 10 ký tự.');
      return;
    }
    setEvidenceBusy(true); setModalError(''); setLoadError(''); setNotice('');
    const payload = {
      termId: effectiveTermId, criterionId: evidenceCriterion.id, criterionCode: evidenceCriterion.code,
      ...(editingEvidence ? { activityId: evidenceForm.activityId || null } : evidenceForm.activityId ? { activityId: evidenceForm.activityId } : {}),
      declaredActivityName: evidenceForm.declaredActivityName.trim(), description: evidenceForm.description.trim(),
      declaredRole: evidenceForm.declaredRole, evidenceType: evidenceForm.evidenceType,
      participationDate: evidenceForm.participationDate ? new Date(`${evidenceForm.participationDate}T00:00:00`).toISOString() : new Date().toISOString(),
      draft: true,
    };
    try {
      const record = editingEvidence ? await apiClient.updateEvidence(editingEvidence.id, payload) : await apiClient.createEvidence(payload);
      clearAiTestResult(record.id);
      setEditingEvidence(record);
      let unsignedCount = 0;
      for (let i = 0; i < evidenceFormFiles.length; i++) {
        const file = evidenceFormFiles[i];
        const staged = stagedFilePreviews[i];
        const dataUrl = staged?.current || (await fileAsDataUrl(file));
        const uploadRes = await apiClient.uploadEvidenceDraftFile(record.id, dataUrl, file.name, file.type || 'application/octet-stream');
        if (uploadRes?.signedUrlAvailable === false) unsignedCount++;
      }
      setEditingEvidence(null); setShowNewEvidenceForm(false); clearEvidenceFormFiles(); setModalError('');
      await load(true);
      if (unsignedCount > 0) {
        setNotice(`Đã lưu hồ sơ và ${unsignedCount} tệp minh chứng an toàn. Liên kết xem tệp tạm thời chưa khởi tạo được, bạn có thể bấm "Tải lại" để thử lại.`);
      } else {
        setNotice('Đã lưu hồ sơ minh chứng nháp. Hồ sơ sẽ được gửi xử lý khi bạn nộp phiếu.');
      }
    } catch (error: any) {
      const message = error.response?.data?.message || error.message || 'Không lưu được hồ sơ minh chứng.';
      setModalError(Array.isArray(message) ? message.join(' ') : message);
    } finally { setEvidenceBusy(false); }
  };

  const removeEvidence = async (evidence: Evidence) => {
    if (!canWrite) return;
    if (!window.confirm(`Xóa hồ sơ “${evidence.declaredActivityName || 'Minh chứng'}”?`)) return;
    setModalError('');
    try {
      await apiClient.deleteEvidenceDraft(evidence.id);
      clearAiTestResult(evidence.id);
      await load(true);
      setNotice('Đã xóa hồ sơ minh chứng.');
      toast.success('Đã xóa hồ sơ minh chứng.');
    } catch (error: any) {
      const msg = error.response?.data?.message || 'Không xóa được hồ sơ minh chứng.';
      setModalError(msg);
      toast.error(msg);
    }
  };

  const removeEvidenceFile = async (evidence: Evidence, fileId: string) => {
    if (!canWrite) return;
    if (!window.confirm('Bạn có chắc muốn xóa tệp minh chứng này?')) return;
    setModalError('');
    try {
      await apiClient.deleteEvidenceDraftFile(evidence.id, fileId);
      clearAiTestResult(evidence.id);
      await load(true);
      toast.success('Đã xóa tệp minh chứng.');
    } catch (error: any) {
      const msg = error.response?.data?.message || 'Không xóa được tệp minh chứng.';
      setModalError(msg);
      toast.error(msg);
    }
  };

  const testEvidenceAi = async (evidence: Evidence): Promise<boolean> => {
    if (!canWrite || evidence.status !== 'DRAFT' || !evidence.files?.length) return false;
    setAiTestingEvidenceId(evidence.id);
    setModalError('');
    setLoadError('');
    setNotice('');
    try {
      const result = await apiClient.testEvidenceAi(evidence.id);
      setAiTestResults(current => ({ ...current, [evidence.id]: result }));
      return true;
    } catch (error: any) {
      const message = error.response?.data?.message || 'Không chạy được AI thử nghiệm.';
      const text = Array.isArray(message) ? message.join(' ') : message;
      if (evidenceCriterion) setModalError(text);
      else setLoadError(text);
      return false;
    } finally {
      setAiTestingEvidenceId(null);
    }
  };

  const clearAiTestResult = (evidenceId: string) => {
    setAiTestResults(current => {
      if (!current[evidenceId]) return current;
      const next = { ...current };
      delete next[evidenceId];
      return next;
    });
  };

  return (
    <div className="space-y-6 pb-10 print:space-y-4 print:pb-0">
      {/* Tiêu đề chuẩn A4 chỉ hiện khi in phiếu */}
      <div className="hidden print:block text-center border-b border-slate-400 pb-3">
        <div className="grid grid-cols-2 text-xs">
          <div>
            <p className="font-semibold uppercase">Đại học Đà Nẵng</p>
            <p className="font-bold uppercase">Trường Đại học Bách khoa</p>
          </div>
          <div>
            <p className="font-bold uppercase">Cộng hòa Xã hội Chủ nghĩa Việt Nam</p>
            <p className="font-semibold underline underline-offset-4">Độc lập - Tự do - Hạnh phúc</p>
          </div>
        </div>
        <h2 className="mt-4 text-base font-bold uppercase text-slate-900">Phiếu đánh giá kết quả rèn luyện sinh viên</h2>
        <p className="text-xs text-slate-700">{selectedTerm?.name || activeTerm.name}</p>
      </div>

      <header className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">{selectedTerm?.name || activeTerm.name}</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Phiếu đánh giá rèn luyện</h1>
          <p className="mt-1 text-sm text-slate-600">Tự đánh giá theo từng tiêu chí và nộp minh chứng để cán bộ xác minh, chốt điểm.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowBatchModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-[#1D6FC2] hover:bg-blue-100 transition"
            >
              <Sparkles className="h-4 w-4" />
              <span>Tải lên hàng loạt AI</span>
            </button>
          )}
          <button type="button" disabled={!canWrite || savingAll || submittingAll} onClick={() => void saveAllScores()} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-sm font-semibold text-blue-800 disabled:opacity-50"><Save className="h-4 w-4" />{savingAll ? 'Đang lưu…' : 'Lưu'}</button>
          {access.isReturned && rubric?.permissions?.effectiveDeadlines?.review && (
            <span className="text-xs font-semibold text-amber-800">Hạn nộp lại phiếu · {new Date(rubric.permissions.effectiveDeadlines.review.deadline).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</span>
          )}
          <button type="button" disabled={!canWrite || savingAll || submittingAll} onClick={() => void submitAll()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"><Check className="h-4 w-4" />{submittingAll ? 'Đang nộp…' : access.isReturned ? 'Nộp lại phiếu' : 'Nộp phiếu'}</button>
          <button onClick={() => window.print()} disabled={loading || !rubric?.rubricVersion} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"><Printer className="h-4 w-4" /> In phiếu</button>
        </div>
      </header>

      {loadError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 print:hidden">{loadError}<button type="button" onClick={() => void load(!loading && !!rubric)} className="ml-2 font-semibold underline">Thử lại</button></div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 print:hidden">{notice}</div>}
      <div className="print:hidden"><StudentAssessmentNotice access={access} termId={effectiveTermId} onRetry={() => { if (!rubric) void load(); else void access.refresh().catch(() => undefined); }} /></div>

      {rubric?.term?.id === effectiveTermId && rubric?.publication && rubric.permissions?.effectiveDeadlines?.appeal?.deadline && (
        <p className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700 print:hidden">
          Hạn phúc khảo hiện hành{' '}
          <strong>
            {new Date(rubric.permissions.effectiveDeadlines.appeal.deadline).toLocaleString('vi-VN', {
              dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
            })}
          </strong>
        </p>
      )}

      <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold text-blue-950">Tiến độ tự đánh giá: {selfEnteredCount}/{categories.reduce((sum, category) => sum + category.criteria.length, 0)} tiêu chí</p><p className="mt-1 text-xs text-blue-800">{autosaving ? 'Đang tự động lưu…' : dirtyScores.current ? 'Có thay đổi chưa đồng bộ' : lastSavedAt ? `Đã lưu lúc ${lastSavedAt.toLocaleTimeString('vi-VN')}` : 'Hệ thống tự lưu sau 2 giây ngừng nhập'}</p></div><div className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-blue-100"><div className="h-full bg-blue-700 transition-all" style={{ width: `${categories.length ? Math.round(selfEnteredCount / Math.max(1, categories.reduce((sum, category) => sum + category.criteria.length, 0)) * 100) : 0}%` }} /></div></div>
      </section>

      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><span className="block text-xs text-slate-500">Sinh viên</span><strong className="text-sm text-slate-900">{user?.fullName || '—'}</strong></div>
        <div><span className="block text-xs text-slate-500">MSSV</span><strong className="text-sm text-slate-900">{user?.studentCode || '—'}</strong></div>
        <div><span className="block text-xs text-slate-500">Tự đánh giá tạm tính</span><strong className="text-sm text-slate-900">{selfTotal} / 100 · {selfEnteredCount}/{categories.reduce((sum, category) => sum + category.criteria.length, 0)} mục đã nhập</strong></div>
        <div><span className="block text-xs text-slate-500">Điểm chính thức</span><strong className="text-sm text-slate-900">{officialScore == null ? 'Chưa có' : `${officialScore} / 100 · ${summary?.classification || 'Đã chốt'}`}</strong></div>
      </section>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Đang tải phiếu và minh chứng…</div>
      ) : !rubric?.rubricVersion ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Kỳ này chưa có bộ tiêu chí được ban hành. Khi quản trị viên thiết lập rubric, phiếu 5 khung sẽ hiển thị tại đây.</div>
      ) : categories.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">Chưa có tiêu chí nào trong bộ tiêu chí của kỳ này.</div>
      ) : (
        <>
          <label className="relative block max-w-xl print:hidden">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo mã, tên hoặc nội dung tiêu chí" className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm" />
          </label>

          <div className="w-full overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full min-w-[780px] table-fixed border-collapse text-left text-xs sm:text-sm">
              <colgroup><col className="w-[5%]" /><col className="w-[33%]" /><col className="w-[7%]" /><col className="w-[11%]" /><col className="w-[18%]" /><col className="w-[13%]" /><col className="w-[13%]" /></colgroup>
              <thead className="bg-slate-50 font-bold text-slate-600 text-[11px] uppercase tracking-wider">
                <tr><th rowSpan={2} className="border-b border-r border-slate-200 px-2 py-3 text-center">STT</th><th rowSpan={2} className="border-b border-r border-slate-200 px-3 py-3">Nội dung tiêu chí</th><th rowSpan={2} className="border-b border-r border-slate-200 px-2 py-3 text-center">Tối đa</th><th rowSpan={2} className="border-b border-r border-slate-200 px-2 py-3 text-center">SV tự chấm</th><th rowSpan={2} className="border-b border-r border-slate-200 px-3 py-3">Minh chứng & Căn cứ</th><th className="border-b border-r border-slate-200 px-2 py-2 text-center">Điểm gợi ý</th><th className="border-b border-slate-200 px-2 py-2 text-center">Khoa chốt</th></tr>
                <tr><th className="border-b border-r border-slate-200 px-2 py-1.5 text-center text-[10px] font-medium normal-case text-slate-500" title="Điểm gợi ý gồm phần đã xác thực từ Trường/Khoa và phần tạm tính từ minh chứng nháp trước khi nộp">Xác thực từ Trường/Khoa · Tạm tính từ minh chứng nháp</th><th className="border-b border-slate-200 px-2 py-1.5 text-center text-[10px] font-medium normal-case text-slate-500">Kết luận chính thức</th></tr>
              </thead>
              <tbody>
                {filteredCategories.map((category, index) => <React.Fragment key={category.key}>
                  <tr className="bg-blue-50/75 font-bold text-slate-900 border-y border-blue-100"><td className="border-r border-blue-100/80 px-2 py-2.5 text-center text-[#1D6FC2]">{['I', 'II', 'III', 'IV', 'V'][Math.max(0, (category.position || index + 1) - 1)] || category.position || index + 1}</td><td className="border-r border-blue-100/80 px-3 py-2.5">{category.name}</td><td className="border-r border-blue-100/80 px-2 py-2.5 text-center">{category.maxScore}</td><td className="border-r border-blue-100/80 px-2 py-2.5 text-center text-[#1D6FC2]">{categorySelfScore(category)} / {category.maxScore}</td><td className="border-r border-blue-100/80 px-3 py-2.5 text-center text-xs font-semibold text-slate-600">{category.criteria.reduce((count, criterion) => count + evidenceFor(criterion).length, 0)} minh chứng</td><td className="border-r border-blue-100/80 px-2 py-2.5 text-center text-[11px] font-medium text-slate-500">Theo hồ sơ</td><td className="px-2 py-2.5 text-center text-[11px] font-semibold text-slate-700">{category.confirmedScore == null ? '—' : `${category.confirmedScore}/${category.maxScore} đ`}</td></tr>
                  {category.criteria.map((criterion) => {
                    const criterionEvidences = evidenceFor(criterion);
                    const assessment = criterion.assessment;
                    const evidencePolicy = getCriterionEvidencePolicy(criterion);
                    const currentSelfScore = scoreValue(criterion) ?? 0;
                    const hasVerifiedGrounding = Boolean(criterion.confirmedActivities?.length || criterion.clubGroundings?.length);
                    const needsEvidenceReminder = !hasVerifiedGrounding && evidencePolicy.required && currentSelfScore > 0 && criterionEvidences.length === 0 && assessment?.suggestedScore == null;
                    return <tr key={criterion.id} className="align-top border-b border-slate-100 hover:bg-slate-50/70 transition-colors">
                      <td className="border-r border-slate-100 px-2 py-3 text-center font-semibold text-slate-700">{criterion.code}</td>
                      <td className="border-r border-slate-100 px-3 py-3"><strong className="font-semibold text-slate-900">{criterion.name}</strong>{criterion.description && <p className="mt-1 whitespace-pre-line break-words text-[11px] leading-4 text-slate-500 sm:text-xs line-clamp-3" title={criterion.description}> {criterion.description}</p>}
                        {!!criterion.academicGroundings?.length && <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/80 p-2 text-xs text-sky-950">
                          <strong>Căn cứ học vụ & quy chế đã đồng bộ</strong>
                          {criterion.academicGroundings.map((g, gIdx) => (
                            <p key={`${g.criterionCode}-${gIdx}`} className="mt-1">
                              {g.summaryItems?.length ? g.summaryItems.join(' · ') : 'Đã tiếp nhận dữ liệu học vụ'}
                              {renderGroundingSource(g.source)}
                            </p>
                          ))}
                          {assessment?.suggestedScore != null && <p className="mt-0.5 font-semibold">Điểm gợi ý theo quy chế: {assessment.suggestedScore} / {criterion.maxScore} điểm</p>}
                        </div>}
                        {!!criterion.clubGroundings?.length && <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">
                          <strong>Đã ghi nhận tham gia CLB / Đoàn thể ({criterion.clubGroundings.length})</strong>
                          {criterion.clubGroundings.map((g) => (
                            <p key={g.id} className="mt-1">
                              {g.organizationName} · {g.roleTitle}{g.source ? ` · ${g.source}` : ''}
                            </p>
                          ))}
                          {assessment?.suggestedScore != null && <p className="mt-0.5 font-semibold">Gợi ý theo rubric · {assessment.suggestedScore} điểm</p>}
                          <p>Đã có danh sách xác nhận, không cần nộp thêm minh chứng cho mục này.</p>
                        </div>}
                        {!!criterion.confirmedActivities?.length && <div className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900">
                          <strong>Đã xác nhận {criterion.confirmedActivities.length} hoạt động</strong>
                          {criterion.confirmedActivities.map(a=><p key={a.id} className="mt-1">{a.name} · {a.organizer} · {a.startDate&&new Date(a.startDate).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})} · {a.facultyId?'Khoa':'Trường'} · {a.formRole==='CONSOLATION_OR_HIGHER'?'Đạt giải từ KK trở lên':a.formRole==='PARTICIPATED'?'Tham gia':(['BAN_TO_CHUC','BTC','ORGANIZER'].includes(a.formRole||'')?'Ban tổ chức / CTV':['CO_VU','CHEERLEADER'].includes(a.formRole||'')?'Cổ vũ':'Tham gia chính')}</p>)}
                          {assessment?.suggestedScore!=null&&<p>Gợi ý theo rubric · {assessment.suggestedScore} điểm</p>}
                          <p>Không cần nộp thêm minh chứng cho các hoạt động này.</p>
                        </div>}</td>
                      <td className="border-r border-slate-100 px-2 py-3 text-center font-semibold text-slate-700">{criterion.maxScore}</td>
                      <td className="border-r border-slate-100 px-2 py-3 text-center"><input aria-label={`Điểm tự đánh giá tiêu chí ${criterion.code}`} type="number" min="0" max={criterion.maxScore} step="0.5" value={draftScores[criterion.id] ?? ''} disabled={!canWrite} onChange={(event) => { dirtyScores.current = true; setDraftScores((current) => ({ ...current, [criterion.id]: event.target.value })); }} className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5 text-center font-semibold focus:bg-white focus:border-[#1D6FC2] focus:outline-none disabled:bg-slate-100" />{(draftScores[criterion.id] ?? '').trim() !== '' && scoreValue(criterion) === null && <span className="mt-1 block text-[10px] text-rose-600">Vượt điểm tối đa</span>}</td>
                      <td className="border-r border-slate-100 px-2.5 py-3">
                        {evidencePolicy.required ? (
                          <div className="space-y-1.5">
                            <span className="inline-block rounded-md border border-blue-200 bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">{hasVerifiedGrounding ? 'Đã có căn cứ' : evidencePolicy.badgeLabel}</span>
                            <button
                              type="button"
                              disabled={!canWrite && criterionEvidences.length === 0}
                              onClick={() => openEvidenceManager(criterion)}
                              className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                            >
                              <FilePlus2 className="h-3.5 w-3.5" />
                              {criterionEvidences.length > 0 ? `Quản lý (${criterionEvidences.length})` : 'Thêm'}
                            </button>
                            {needsEvidenceReminder && <p className="rounded border border-amber-200 bg-amber-50 px-1.5 py-1 text-[9px] leading-3 text-amber-800">Cần nộp minh chứng hoặc có xác nhận hoạt động</p>}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${evidencePolicy.kind === 'AUTO_SYNC' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-slate-100 text-slate-700'}`}>{hasVerifiedGrounding ? 'Đã có căn cứ' : evidencePolicy.badgeLabel}</span>
                            <p className="text-[9px] leading-3 text-slate-500">{evidencePolicy.hint}</p>
                            {criterionEvidences.length > 0 && (
                              <button type="button" onClick={() => openEvidenceManager(criterion)} className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">
                                <FilePlus2 className="h-3 w-3" />
                                Quản lý ({criterionEvidences.length})
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="border-r border-slate-100 px-2 py-3 text-[11px] leading-4">
                        {(() => {
                          const est = estimateSummary.byCriterionId[criterion.id];
                          const showDraftEstimate = Boolean(
                            canWrite && est && est.validDraftCount > 0 && est.deltaFromConfirmed > 0 && est.estimatedScore != null,
                          );
                          const showProcessing = Boolean(canWrite && est && est.aiProcessingCount > 0);
                          const showOutOfTerm = Boolean(canWrite && est && est.outOfTermCount > 0);
                          const showAiRejected = Boolean(canWrite && est && est.aiRejectedCount > 0);
                          const hasPositiveScore = Boolean((assessment?.suggestedScore ?? 0) > 0 || showDraftEstimate);
                          return (
                            <div className="space-y-1.5">
                              {assessment?.suggestedScore != null && (
                                <div>
                                  <strong className="text-blue-800 font-bold text-xs">{assessment.suggestedScore} / {criterion.maxScore} đ</strong>
                                  <span className="block text-[10px] text-slate-500 mt-0.5">Căn cứ đã xác minh</span>
                                </div>
                              )}
                              {showDraftEstimate && est && est.estimatedScore != null && (
                                <div className="rounded-md border border-blue-200 bg-blue-50/80 px-2 py-1.5 space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                                      Dự kiến: {est.estimatedScore} / {criterion.maxScore} đ
                                    </span>
                                  </div>
                                  <span className="block text-[10px] leading-3.5 text-blue-900">
                                    +{est.deltaFromConfirmed} đ từ {est.validDraftCount} MC nháp (chờ Khoa duyệt)
                                  </span>
                                  {est.warning && (
                                    <span className="block text-[9px] leading-3 text-amber-800">
                                      {est.warning}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => applyEstimatedScore(criterion.id, est.estimatedScore!)}
                                    className="inline-flex items-center rounded border border-blue-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1D6FC2] hover:bg-blue-100 transition"
                                  >
                                    Áp dụng
                                  </button>
                                </div>
                              )}
                              {showProcessing && est && (
                                <div className="rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[10px] font-semibold text-violet-700">
                                  Đang chạy AI ({est.aiProcessingCount})…
                                </div>
                              )}
                              {showOutOfTerm && est && (
                                <div className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-medium text-rose-700">
                                  {hasPositiveScore
                                    ? `${est.outOfTermCount} MC không tính (Sai học kỳ)`
                                    : `0 đ · ${est.outOfTermCount} MC sai học kỳ`}
                                </div>
                              )}
                              {showAiRejected && est && (
                                <div className="rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-medium text-rose-700" title={est.aiRejectedReason}>
                                  {hasPositiveScore
                                    ? `${est.aiRejectedCount} MC không tính (${est.aiRejectedReason || 'AI mức ĐỎ'})`
                                    : `0 đ · ${est.aiRejectedReason || 'AI cảnh báo mức ĐỎ'}`}
                                </div>
                              )}
                              {assessment?.suggestedScore == null && !showDraftEstimate && !showProcessing && !showOutOfTerm && !showAiRejected && (
                                criterionEvidences.length ? (
                                  (() => {
                                    let rawScoreSum = 0;
                                    let scoredCount = 0;
                                    let confSum = 0;
                                    let confCount = 0;
                                    let analyzedCount = 0;
                                    let busyCount = 0;
                                    let firstAiEvidenceId: string | null = null;
                                    let firstDraftWithFile: Evidence | null = null;

                                    for (const evidence of criterionEvidences) {
                                      const suggestion = evidence.aiSuggestions?.find((item) => item.criterionId === criterion.id || item.criterion?.id === criterion.id) || evidence.aiSuggestions?.[0];
                                      const storedOcr = (evidence as any).ocrResults?.[0];
                                      const job = evidence.aiProcessingJobs?.[0];
                                      const testResult = aiTestResults[evidence.id];
                                      const testSuggestion = testResult?.suggestions.find((item) => item.criterionId === criterion.id);
                                      const hasAiData = Boolean(testResult || suggestion || storedOcr);
                                      if (hasAiData) {
                                        analyzedCount += 1;
                                        if (!firstAiEvidenceId) firstAiEvidenceId = evidence.id;
                                      }
                                      const confPct = testSuggestion?.confidenceScore != null
                                        ? Math.round(testSuggestion.confidenceScore * 100)
                                        : suggestion?.confidenceScore != null
                                        ? Math.round(suggestion.confidenceScore * 100)
                                        : testResult?.analysis.aiConfidenceScore != null
                                        ? Math.round(testResult.analysis.aiConfidenceScore)
                                        : null;
                                      if (confPct != null) {
                                        confSum += confPct;
                                        confCount += 1;
                                      }
                                      const scoreVal = testSuggestion?.suggestedScore ?? suggestion?.suggestedScore ?? null;
                                      if (scoreVal != null) {
                                        rawScoreSum += Number(scoreVal);
                                        scoredCount += 1;
                                      }
                                      const isBusy = aiTestingEvidenceId === evidence.id || job?.status === 'PROCESSING' || job?.status === 'QUEUED' || evidence.status === 'PROCESSING';
                                      if (isBusy) busyCount += 1;
                                      if (!firstDraftWithFile && evidence.status === 'DRAFT' && Boolean(evidence.files?.length)) {
                                        firstDraftWithFile = evidence;
                                      }
                                    }

                                    const cappedSuggested = Math.min(criterion.maxScore, Math.round(rawScoreSum * 10) / 10);
                                    const avgConfPct = confCount > 0 ? Math.round(confSum / confCount) : null;

                                    return (
                                      <div className="rounded-md border border-slate-100 bg-slate-50/80 px-2 py-2 space-y-1">
                                        {scoredCount > 0 ? (
                                          <strong className={`block font-bold text-xs ${cappedSuggested > 0 ? 'text-blue-800' : 'text-slate-700'}`}>
                                            {cappedSuggested} / {criterion.maxScore} đ
                                          </strong>
                                        ) : avgConfPct != null ? (
                                          <strong className="block font-semibold text-xs text-slate-700">
                                            Tin cậy {avgConfPct}%
                                          </strong>
                                        ) : busyCount > 0 ? (
                                          <span className="block font-semibold text-slate-600">Đang phân tích…</span>
                                        ) : (
                                          <span className="block font-semibold text-slate-500">Chưa phân tích</span>
                                        )}
                                        <span className="block text-[10px] text-slate-500">
                                          {busyCount > 0
                                            ? `Đang xử lý ${busyCount}/${criterionEvidences.length} minh chứng`
                                            : `Tổng từ ${criterionEvidences.length} minh chứng`}
                                        </span>
                                        {analyzedCount > 0 ? (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (criterionEvidences.length === 1 && firstAiEvidenceId) {
                                                setExpandedAiEvidenceId(firstAiEvidenceId);
                                              } else {
                                                openEvidenceManager(criterion);
                                              }
                                            }}
                                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1D6FC2] hover:underline"
                                          >
                                            <Eye className="h-3 w-3" />
                                            {criterionEvidences.length === 1 ? 'Chi tiết AI' : `Chi tiết AI (${analyzedCount})`}
                                          </button>
                                        ) : firstDraftWithFile ? (
                                          <button
                                            type="button"
                                            disabled={!canWrite || aiTestingEvidenceId !== null}
                                            onClick={() => {
                                              if (!firstDraftWithFile) return;
                                              const target = firstDraftWithFile;
                                              void testEvidenceAi(target).then((ok) => { if (ok) setExpandedAiEvidenceId(target.id); });
                                            }}
                                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1D6FC2] hover:underline disabled:opacity-50"
                                          >
                                            <Sparkles className="h-3 w-3" />
                                            {aiTestingEvidenceId === firstDraftWithFile.id ? 'Đang phân tích…' : 'Phân tích'}
                                          </button>
                                        ) : null}
                                      </div>
                                    );
                                  })()
                                ) : (
                                  <span className="text-slate-400">Chưa có căn cứ</span>
                                )
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-2 text-[10px] leading-4">
                        {assessment?.officialScore != null ? (
                          <>
                            <strong className="text-emerald-700">{assessment.officialScore}/{criterion.maxScore} điểm</strong>
                            {assessment.officialReason && <p className="mt-1 break-words text-slate-600">{assessment.officialReason}</p>}
                          </>
                        ) : (
                          <strong className="text-slate-700">
                            {rubric?.term?.workflowEnabled ? 'Chưa công bố' : assessment?.status === 'READY_FOR_REVIEW' ? 'Chờ chốt điểm' : assessment?.status === 'NEEDS_VERIFICATION' || criterionEvidences.length ? 'Chờ xác minh' : 'Chưa đánh giá'}
                          </strong>
                        )}
                      </td>
                    </tr>;
                  })}
                </React.Fragment>)}
                <tr className="bg-blue-50 font-bold text-slate-900"><td colSpan={2} className="border border-slate-300 px-2 py-3">Tổng điểm tự đánh giá tạm tính</td><td className="border border-slate-300 px-1 py-3 text-center">100</td><td className="border border-slate-300 px-1 py-3 text-center text-base">{selfTotal} / 100<div className="text-[9px] font-normal">{selfEnteredCount} mục đã nhập</div></td><td colSpan={3} className="border border-slate-300 px-2 py-3 text-xs font-medium">Đây là điểm tự đánh giá, chưa phải kết quả chính thức.</td></tr>
              </tbody>
            </table>
          </div>
          {/* Khu vực chữ ký chuẩn A4 chỉ hiện khi in phiếu */}
          <div className="hidden print:grid grid-cols-3 gap-6 pt-6 text-center text-xs text-slate-800 break-inside-avoid">
            <div>
              <p className="font-bold uppercase">Sinh viên tự đánh giá</p>
              <p className="italic text-[10px]">(Ký và ghi rõ họ tên)</p>
              <p className="mt-14 font-semibold">{user?.fullName || ''}</p>
            </div>
            <div>
              <p className="font-bold uppercase">Cố vấn học tập / Lớp</p>
              <p className="italic text-[10px]">(Ký và ghi rõ họ tên)</p>
            </div>
            <div>
              <p className="font-bold uppercase">Xác nhận của Khoa</p>
              <p className="italic text-[10px]">(Ký và đóng dấu)</p>
            </div>
          </div>
          {evidenceCriterion && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6 print:hidden" role="dialog" aria-modal="true" aria-labelledby="evidence-modal-title" onMouseDown={(event) => { if (event.target === event.currentTarget) { setEvidenceCriterion(null); setEditingEvidence(null); setExpandedAiEvidenceId(null); } }}>
            <section className="max-h-[90vh] w-full max-w-3xl flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
              <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-4 py-3.5 sm:px-5">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">Tiêu chí {evidenceCriterion.code} · tối đa {evidenceCriterion.maxScore} điểm</p>
                  <h2 id="evidence-modal-title" className="mt-0.5 text-base font-bold text-slate-900">Quản lý minh chứng</h2>
                  <p className="mt-0.5 text-xs text-slate-600 line-clamp-2" title={evidenceCriterion.description || evidenceCriterion.name}>{evidenceCriterion.name}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEvidence(null);
                        setEvidenceForm({ activityId: '', declaredActivityName: '', description: '', declaredRole: 'PARTICIPANT', evidenceType: 'GIAY_CHUNG_NHAN', participationDate: new Date().toISOString().slice(0, 10) });
                        setEvidenceFormFiles([]);
                        setShowNewEvidenceForm((v) => !v);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1D6FC2] hover:bg-blue-100"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      {showNewEvidenceForm && !editingEvidence ? 'Đóng form thêm' : 'Thêm thủ công'}
                    </button>
                  )}
                  <button type="button" disabled={!canWrite} onClick={() => { setEvidenceCriterion(null); setEditingEvidence(null); setShowNewEvidenceForm(false); setExpandedAiEvidenceId(null); setShowBatchModal(true); }} className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-50"><Sparkles className="h-3.5 w-3.5" />Tải thêm bằng AI</button>
                  <button type="button" aria-label="Đóng popup" onClick={() => { setEvidenceCriterion(null); setEditingEvidence(null); setShowNewEvidenceForm(false); setExpandedAiEvidenceId(null); }} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70"><X className="h-5 w-5" /></button>
                </div>
              </header>
              <div className="flex-1 overflow-y-auto space-y-2.5 p-4 sm:p-5">
                {modalError && (
                  <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {modalError}
                  </div>
                )}
                {(!canWrite || access.error) && <StudentAssessmentNotice access={access} termId={effectiveTermId} />}
                {showNewEvidenceForm && !editingEvidence && canWrite && (
                  <form className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5" onSubmit={(event) => { event.preventDefault(); void saveEvidenceDraft(); }}>
                    <p className="text-xs font-bold text-blue-950">Thêm minh chứng mới cho Tiêu chí {evidenceCriterion.code}</p>
                    <fieldset disabled={!canWrite || evidenceBusy} className="space-y-2.5">
                      {isActivityCriterion(evidenceCriterion) && !!evidenceCriterion.confirmedActivities?.length && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 space-y-1.5">
                          <p className="font-semibold">Lưu ý chống nộp trùng hoạt động đã điểm danh:</p>
                          <p className="text-[11px]">Bạn đã có {evidenceCriterion.confirmedActivities.length} hoạt động được xác nhận ở mục này (không cần nộp lại minh chứng). Nếu vẫn muốn đính kèm minh chứng bổ sung cho đúng hoạt động đó, hãy chọn liên kết bên dưới để hệ thống không tính trùng.</p>
                          <label className="block text-[11px] font-semibold text-amber-950">
                            Liên kết hoạt động đã điểm danh (tùy chọn)
                            <select
                              value={evidenceForm.activityId}
                              onChange={(event) => {
                                const actId = event.target.value;
                                const matched = evidenceCriterion.confirmedActivities?.find((a) => a.id === actId);
                                setEvidenceForm((current) => ({
                                  ...current,
                                  activityId: actId,
                                  declaredActivityName: matched && !current.declaredActivityName.trim() ? matched.name : current.declaredActivityName,
                                }));
                              }}
                              className="mt-1 h-8 w-full rounded-md border border-amber-300 bg-white px-2 text-xs text-slate-900"
                            >
                              <option value="">— Hoạt động khác (ngoài danh sách đã điểm danh) —</option>
                              {evidenceCriterion.confirmedActivities.map((a) => (
                                <option key={a.id} value={a.id}>
                                  Đã điểm danh: {a.name} ({a.organizer})
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="text-[11px] font-semibold text-slate-700">
                          Tên hoạt động / thành tích
                          <input required value={evidenceForm.declaredActivityName} onChange={(event) => setEvidenceForm((current) => ({ ...current, declaredActivityName: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs" />
                        </label>
                        <label className="text-[11px] font-semibold text-slate-700">
                          Ngày tham gia
                          <input type="date" value={evidenceForm.participationDate} onChange={(event) => setEvidenceForm((current) => ({ ...current, participationDate: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs" />
                        </label>
                        <label className="text-[11px] font-semibold text-slate-700">
                          Vai trò
                          <select value={evidenceForm.declaredRole} onChange={(event) => setEvidenceForm((current) => ({ ...current, declaredRole: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs">
                            <option value="PARTICIPANT">Người tham gia</option>
                            <option value="ORGANIZER">Ban tổ chức / TNV</option>
                            <option value="CHEERLEADER">Cổ vũ</option>
                          </select>
                        </label>
                        <label className="text-[11px] font-semibold text-slate-700">
                          Loại minh chứng
                          <select value={evidenceForm.evidenceType} onChange={(event) => setEvidenceForm((current) => ({ ...current, evidenceType: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs">
                            {EVIDENCE_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Mô tả / căn cứ
                        <textarea rows={2} value={evidenceForm.description} onChange={(event) => setEvidenceForm((current) => ({ ...current, description: event.target.value }))} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs" placeholder="Mô tả thêm nếu cần..." />
                      </label>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <label className="text-[11px] font-semibold text-slate-600">
                          <span className="mr-2">Đính kèm tệp:</span>
                          <input type="file" multiple accept="image/*,application/pdf" onChange={(event) => void handleSelectEvidenceFormFiles(Array.from(event.target.files || []))} className="text-[11px]" />
                        </label>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => { setShowNewEvidenceForm(false); clearEvidenceFormFiles(); }} className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Hủy</button>
                          <button type="submit" disabled={evidenceBusy} className="rounded-md bg-[#1D6FC2] px-3 py-1 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-50">{evidenceBusy ? 'Đang lưu…' : 'Lưu minh chứng'}</button>
                        </div>
                      </div>
                      {renderStagedFormFileRotators()}
                    </fieldset>
                  </form>
                )}
                <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                  <span>Danh sách minh chứng ({evidenceFor(evidenceCriterion).length})</span>
                  <span>Bấm vào ảnh để phóng to · Bấm Sửa để chỉnh trực tiếp</span>
                </div>
                {evidenceFor(evidenceCriterion).length ? evidenceFor(evidenceCriterion).map((evidence, index) => {
                  const testResult = aiTestResults[evidence.id];
                  const testSuggestion = testResult?.suggestions.find((item) => item.criterionId === evidenceCriterion.id);
                  const storedSuggestion = evidence.aiSuggestions?.find((item) => item.criterionId === evidenceCriterion.id || item.criterion?.id === evidenceCriterion.id) || evidence.aiSuggestions?.[0];
                  const ocr = testResult?.analysis.ocrExtraction;
                  const storedOcr = (evidence as any).ocrResults?.[0];
                  const hasAiInfo = Boolean(testResult || storedSuggestion || storedOcr);
                  const isExpandedAi = expandedAiEvidenceId === evidence.id;
                  const isEditingThis = editingEvidence?.id === evidence.id;
                  const documentChecks = testResult?.analysis.documentChecks ?? storedDocumentChecks(evidence);
                  const codeStatus = ocr?.codeMatched ? 'khớp' : ocr?.codeMismatch ? 'không khớp · ĐỎ' : ocr?.studentCodeExtracted ? 'chưa đối chiếu' : 'không trích xuất được';
                  const firstFile = evidence.files?.[0];
                  const firstIsSigned = firstFile && firstFile.signedUrlAvailable !== false && !firstFile.fileUrl.startsWith('evidence/');
                  const firstIsImage = Boolean(firstFile && (firstFile.fileType?.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(firstFile.fileName || '')));
                  const aiConfPct = testSuggestion?.confidenceScore != null
                    ? Math.round(testSuggestion.confidenceScore * 100)
                    : storedSuggestion?.confidenceScore != null
                    ? Math.round(storedSuggestion.confidenceScore * 100)
                    : testResult?.analysis.aiConfidenceScore != null
                    ? Math.round(testResult.analysis.aiConfidenceScore)
                    : null;

                  return (
                    <article key={evidence.id} className={`rounded-xl border transition ${isEditingThis ? 'border-blue-300 bg-blue-50/20' : 'border-slate-200 bg-white'} p-3`}>
                      <div className="flex items-start gap-3">
                        {/* Thumbnail gọn 56x56 */}
                        <div className="shrink-0">
                          {firstFile && firstIsSigned && firstIsImage ? (
                            <button
                              type="button"
                              onClick={() => setPreviewEvidenceImage({ url: firstFile.fileUrl, name: firstFile.fileName || evidence.declaredActivityName || 'Minh chứng' })}
                              title="Bấm để phóng to ảnh"
                              className="group relative h-14 w-14 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 cursor-zoom-in"
                            >
                              <img src={firstFile.fileUrl} alt={firstFile.fileName || 'Ảnh minh chứng'} className="h-full w-full object-cover" loading="lazy" />
                              <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 opacity-0 transition-opacity group-hover:opacity-100">
                                <ZoomIn className="h-4 w-4 text-white" />
                              </span>
                            </button>
                          ) : (
                            <div className="flex h-14 w-14 flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-500">
                              <span>{evidence.files?.length ? `${evidence.files.length} tệp` : '0 tệp'}</span>
                            </div>
                          )}
                        </div>

                        {/* Thông tin gọn */}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <h4 className="truncate text-sm font-semibold text-slate-900" title={evidence.declaredActivityName || 'Chưa đặt tên'}>
                                #{index + 1} · {evidence.declaredActivityName || 'Chưa đặt tên'}
                                {evidence.supplementDeadline && <span className="block text-amber-800 whitespace-normal">Hạn bổ sung · {new Date(evidence.supplementDeadline).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'})}</span>}
                              </h4>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${evidenceBadgeTone(evidence.status)}`}>
                                  {evidenceStatusLabels[evidence.status] || evidence.status}
                                </span>
                                <span>· {evidence.evidenceType}</span>
                                <span>· {evidence.participationDate ? new Date(evidence.participationDate).toLocaleDateString('vi-VN') : 'Chưa có ngày'}</span>
                                {aiConfPct != null && (
                                  <span className="rounded bg-violet-50 border border-violet-200 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 leading-none">
                                    AI {aiConfPct}%
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Nút thao tác gọn */}
                            <div className="flex flex-wrap items-center gap-1 shrink-0">
                              {hasAiInfo && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedAiEvidenceId(evidence.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-semibold text-violet-800 hover:bg-violet-100 transition"
                                >
                                  <Eye className="h-3 w-3" />
                                  Chi tiết AI
                                </button>
                              )}
                              {evidence.status === 'DRAFT' && (
                                <button
                                  type="button"
                                  disabled={!canWrite || !evidence.files?.length || aiTestingEvidenceId !== null}
                                  onClick={() => { void testEvidenceAi(evidence).then((ok) => { if (ok) setExpandedAiEvidenceId(evidence.id); }); }}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                                >
                                  <Sparkles className="h-3 w-3 text-[#1D6FC2]" />
                                  {aiTestingEvidenceId === evidence.id ? 'Đang phân tích…' : hasAiInfo ? 'Phân tích lại' : 'Phân tích'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={!canWrite || ['APPROVED','NEEDS_SUPPLEMENT'].includes(evidence.status)}
                                onClick={() => {
                                  if (isEditingThis) {
                                    setEditingEvidence(null);
                                    setEvidenceFormFiles([]);
                                  } else {
                                    editEvidence(evidence);
                                  }
                                }}
                                className={`rounded-md border px-2 py-1 text-[11px] font-semibold disabled:opacity-40 ${
                                  isEditingThis ? 'border-blue-300 bg-blue-100 text-blue-900' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {isEditingThis ? 'Đóng sửa' : 'Sửa'}
                              </button>
                              <button
                                type="button"
                                disabled={!canWrite || ['APPROVED','NEEDS_SUPPLEMENT'].includes(evidence.status)}
                                onClick={() => void removeEvidence(evidence)}
                                className="rounded-md border border-rose-200 bg-white p-1 text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                                title="Xóa minh chứng"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Danh sách tệp đính kèm dạng pill nhỏ */}
                          {evidence.files?.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {evidence.files.map((file) => {
                                const isSigned = file.signedUrlAvailable !== false && !file.fileUrl.startsWith('evidence/');
                                const isImage = Boolean(file.fileType?.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(file.fileName || ''));
                                return (
                                  <div key={file.id} className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]">
                                    {isSigned ? (
                                      isImage ? (
                                        <button
                                          type="button"
                                          onClick={() => setPreviewEvidenceImage({ url: file.fileUrl, name: file.fileName || 'Ảnh minh chứng' })}
                                          className="max-w-[180px] truncate font-medium text-blue-700 hover:underline"
                                        >
                                          {file.fileName || 'Tệp minh chứng'}
                                        </button>
                                      ) : (
                                        <a href={file.fileUrl} target="_blank" rel="noreferrer" className="max-w-[180px] truncate font-medium text-blue-700 hover:underline">
                                          {file.fileName || 'Tệp minh chứng'}
                                        </a>
                                      )
                                    ) : (
                                      <span className="max-w-[180px] truncate text-slate-600">{file.fileName || 'Tệp minh chứng'}</span>
                                    )}
                                    {file.fileSize ? <span className="text-[10px] text-slate-400">{(file.fileSize / 1024 / 1024).toFixed(1)}MB</span> : null}
                                    {canWrite && !['APPROVED','NEEDS_SUPPLEMENT'].includes(evidence.status) && (
                                      <button type="button" onClick={() => void removeEvidenceFile(evidence, file.id)} className="text-rose-600 hover:text-rose-800" aria-label="Xóa tệp">
                                        <X className="h-3 w-3" />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Form sửa inline ngay trong card đang chọn */}
                      {isEditingThis && (
                        <form className="mt-3 space-y-2.5 rounded-lg border border-blue-200 bg-white p-3" onSubmit={(event) => { event.preventDefault(); void saveEvidenceDraft(); }}>
                          <fieldset disabled={!canWrite || evidenceBusy} className="space-y-2.5">
                            {isActivityCriterion(evidenceCriterion) && !!evidenceCriterion.confirmedActivities?.length && (
                              <label className="block text-[11px] font-semibold text-amber-900 rounded-md border border-amber-200 bg-amber-50 p-2">
                                Liên kết hoạt động đã điểm danh (tránh cộng trùng nếu cùng 1 hoạt động)
                                <select
                                  value={evidenceForm.activityId}
                                  onChange={(event) => setEvidenceForm((current) => ({ ...current, activityId: event.target.value }))}
                                  className="mt-1 h-8 w-full rounded-md border border-amber-300 bg-white px-2 text-xs text-slate-900"
                                >
                                  <option value="">— Hoạt động khác (ngoài danh sách đã điểm danh) —</option>
                                  {evidenceCriterion.confirmedActivities.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      Đã điểm danh: {a.name} ({a.organizer})
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <label className="text-[11px] font-semibold text-slate-700">
                                Tên hoạt động / thành tích
                                <input required value={evidenceForm.declaredActivityName} onChange={(event) => setEvidenceForm((current) => ({ ...current, declaredActivityName: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs" />
                              </label>
                              <label className="text-[11px] font-semibold text-slate-700">
                                Ngày tham gia
                                <input type="date" value={evidenceForm.participationDate} onChange={(event) => setEvidenceForm((current) => ({ ...current, participationDate: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs" />
                              </label>
                              <label className="text-[11px] font-semibold text-slate-700">
                                Vai trò
                                <select value={evidenceForm.declaredRole} onChange={(event) => setEvidenceForm((current) => ({ ...current, declaredRole: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs">
                                  <option value="PARTICIPANT">Người tham gia</option>
                                  <option value="ORGANIZER">Ban tổ chức / TNV</option>
                                  <option value="CHEERLEADER">Cổ vũ</option>
                                </select>
                              </label>
                              <label className="text-[11px] font-semibold text-slate-700">
                                Loại minh chứng
                                <select value={evidenceForm.evidenceType} onChange={(event) => setEvidenceForm((current) => ({ ...current, evidenceType: event.target.value }))} className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs">
                                  {EVIDENCE_TYPE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Mô tả / căn cứ
                              <textarea rows={2} value={evidenceForm.description} onChange={(event) => setEvidenceForm((current) => ({ ...current, description: event.target.value }))} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs" placeholder="Mô tả thêm nếu cần..." />
                            </label>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <label className="text-[11px] font-semibold text-slate-600">
                                <span className="mr-2">Bổ sung tệp:</span>
                                <input type="file" multiple accept="image/*,application/pdf" onChange={(event) => void handleSelectEvidenceFormFiles(Array.from(event.target.files || []))} className="text-[11px]" />
                              </label>
                              <div className="flex items-center gap-2">
                                <button type="button" onClick={() => { setEditingEvidence(null); clearEvidenceFormFiles(); }} className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Hủy</button>
                                <button type="submit" disabled={evidenceBusy} className="rounded-md bg-[#1D6FC2] px-3 py-1 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-50">{evidenceBusy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
                              </div>
                            </div>
                            {renderStagedFormFileRotators()}
                          </fieldset>
                        </form>
                      )}
                    </article>
                  );
                }) : <p className="rounded-lg bg-slate-50 p-4 text-center text-sm text-slate-500">Chưa có minh chứng cho tiêu chí này.</p>}
              </div>
            </section>
          </div>}

          {rotateFormFileIdx !== null && evidenceFormFiles[rotateFormFileIdx] && stagedFilePreviews[rotateFormFileIdx] && (
            <ImageRotateModal
              open
              fileName={evidenceFormFiles[rotateFormFileIdx].name}
              originalDataUrl={stagedFilePreviews[rotateFormFileIdx].original}
              mimeType={evidenceFormFiles[rotateFormFileIdx].type || 'image/jpeg'}
              initialAngle={stagedFilePreviews[rotateFormFileIdx].angle}
              onClose={() => setRotateFormFileIdx(null)}
              onApply={({ angle, rotatedDataUrl }) => {
                setStagedFilePreviews((prev) => {
                  const cur = prev[rotateFormFileIdx];
                  if (!cur) return prev;
                  return { ...prev, [rotateFormFileIdx]: { ...cur, current: rotatedDataUrl, angle } };
                });
              }}
            />
          )}

          {previewEvidenceImage && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Phóng to ảnh minh chứng"
              onClick={() => setPreviewEvidenceImage(null)}
              className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs print:hidden"
            >
              <div onClick={(e) => e.stopPropagation()} className="relative flex max-h-[90vh] max-w-[90vw] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
                <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-4 py-2.5 text-white">
                  <p className="truncate text-sm font-semibold">{previewEvidenceImage.name}</p>
                  <button type="button" onClick={() => setPreviewEvidenceImage(null)} className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white" aria-label="Đóng">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="flex items-center justify-center overflow-auto bg-slate-950 p-3">
                  <img src={previewEvidenceImage.url} alt={previewEvidenceImage.name} className="max-h-[78vh] max-w-[85vw] rounded-lg object-contain" />
                </div>
              </div>
            </div>
          )}

          {expandedAiEvidenceId && (() => {
            const targetEv = evidences.find((ev) => ev.id === expandedAiEvidenceId);
            if (!targetEv) return null;
            const liveTest = aiTestResults[targetEv.id];
            const liveAnalysis = (liveTest?.analysis || null) as any;
            const storedOcr = (targetEv as any).ocrResults?.[0];
            const storedFields = storedOcr?.extractedFieldsJson || {};
            const storedSug = targetEv.aiSuggestions?.[0];
            const livePred = liveAnalysis?.rubricPrediction || liveAnalysis?.criterionAssessment?.mlPrediction;
            const topCandidates: Array<{ label: string; labelName: string; probability: number }> =
              livePred?.topCandidates || (Array.isArray(storedFields.topCandidates) ? storedFields.topCandidates : []);
            const qualityCheck = liveAnalysis?.qualityCheck || storedFields.qualityCheck || null;
            const documentMarks = liveAnalysis?.documentMarks || storedFields.documentMarks || null;
            const pipelineScore = liveAnalysis?.aiConfidenceScore ?? storedFields.aiConfidenceScore ?? null;
            const ocrConfPct = liveAnalysis?.ocrExtraction?.recognitionConfidence != null
              ? Math.round(liveAnalysis.ocrExtraction.recognitionConfidence)
              : storedOcr?.confidenceScore != null
              ? Math.round(storedOcr.confidenceScore <= 1 ? storedOcr.confidenceScore * 100 : storedOcr.confidenceScore)
              : null;
            const ocrMs = liveAnalysis?.ocrExtraction?.processingTimeMs ?? storedFields.processingTimeMs ?? null;
            const phobertConfPct = livePred?.confidence != null
              ? Math.round(livePred.confidence * 100)
              : storedSug?.confidenceScore != null
              ? Math.round(storedSug.confidenceScore * 100)
              : null;
            const rawText = liveAnalysis?.ocrExtraction?.rawText ?? storedOcr?.extractedText ?? '';
            const actExtracted = liveAnalysis?.ocrExtraction?.activityNameExtracted ?? storedOcr?.activityNameExtracted ?? null;
            const dateExtracted = liveAnalysis?.ocrExtraction?.issuedDateExtracted ?? storedOcr?.dateExtracted ?? null;
            const orgExtracted = liveAnalysis?.ocrExtraction?.organizerExtracted ?? storedOcr?.organizerExtracted ?? null;
            const stuNameExtracted = liveAnalysis?.ocrExtraction?.studentNameExtracted ?? storedOcr?.studentNameExtracted ?? null;
            const stuCodeExtracted = liveAnalysis?.ocrExtraction?.studentCodeExtracted ?? storedOcr?.studentCodeExtracted ?? null;
            const firstFile = targetEv.files?.[0];
            const firstIsSigned = firstFile && firstFile.signedUrlAvailable !== false && !firstFile.fileUrl.startsWith('evidence/');
            const firstIsImage = Boolean(firstFile && (firstFile.fileType?.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(firstFile.fileName || '')));

            return (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Chi tiết phân tích AI & OCR"
                onClick={() => setExpandedAiEvidenceId(null)}
                className="fixed inset-0 z-[58] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs print:hidden"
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
                      <p className="truncate text-xs text-slate-500">{targetEv.declaredActivityName || firstFile?.fileName || 'Hồ sơ minh chứng'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {targetEv.status === 'DRAFT' && Boolean(targetEv.files?.length) && (
                        <button
                          type="button"
                          disabled={!canWrite || aiTestingEvidenceId !== null}
                          onClick={() => void testEvidenceAi(targetEv)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1D6FC2] hover:bg-blue-50 disabled:opacity-40"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {aiTestingEvidenceId === targetEv.id ? 'Đang phân tích…' : 'Phân tích lại'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedAiEvidenceId(null)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        aria-label="Đóng chi tiết AI"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
                    {/* Cột trái: Ảnh minh chứng & Tóm tắt kỹ thuật */}
                    <div className="lg:col-span-5 flex flex-col gap-3">
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950/5 p-2 flex items-center justify-center min-h-[240px]">
                        {firstFile && firstIsSigned && firstIsImage ? (
                          <img src={firstFile.fileUrl} alt={firstFile.fileName || 'Minh chứng'} className="max-h-[55vh] w-full rounded-lg object-contain" />
                        ) : (
                          <div className="text-center text-xs text-slate-500 py-10">
                            <FileText className="mx-auto h-10 w-10 mb-2 text-slate-400" />
                            {firstFile?.fileName || 'Tệp minh chứng'}
                          </div>
                        )}
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                        {pipelineScore != null && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Điểm tổng hợp pipeline</span>
                            <strong className="text-slate-900">{Math.round(pipelineScore)} / 100</strong>
                          </div>
                        )}
                        {qualityCheck && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Chất lượng ảnh</span>
                            <span className={`font-semibold ${qualityCheck.passed ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {qualityCheck.passed ? 'Đạt' : 'Cần chú ý'}
                              {qualityCheck.blurScore != null ? ` (Nét: ${Math.round(qualityCheck.blurScore)})` : ''}
                            </span>
                          </div>
                        )}
                        {documentMarks && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">Dấu đỏ / Chữ ký</span>
                            <span className="font-medium text-slate-800">
                              Dấu: {documentMarks.sealStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'} · Chữ ký: {documentMarks.signatureStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'}
                            </span>
                          </div>
                        )}
                        {storedSug?.reasoning && (
                          <p className="pt-1 border-t border-slate-200/80 text-[11px] text-slate-600 leading-relaxed">
                            {storedSug.reasoning}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Cột phải: Tiến trình 3 bước, Top-3 XLM-RoBERTa & Dữ liệu OCR */}
                    <div className="lg:col-span-7 space-y-4">
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                          Tiến trình xử lý AI
                        </p>
                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-emerald-800">
                            <span className="font-bold block">1. Đọc & Kiểm tra ảnh</span>
                            <span>{qualityCheck?.passed ? 'Ảnh rõ nét' : 'Đã quét tệp'}</span>
                          </div>
                          <div className={`rounded-lg border px-2.5 py-2 ${ocrConfPct != null || rawText ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                            <span className="font-bold block">2. OCR trích xuất chữ</span>
                            <span>
                              {ocrConfPct != null ? `Độ tin cậy ${ocrConfPct}%` : rawText ? 'Đã đọc xong' : 'Chưa có dữ liệu'}
                              {ocrMs ? ` · ${(ocrMs / 1000).toFixed(1)}s` : ''}
                            </span>
                          </div>
                          <div className={`rounded-lg border px-2.5 py-2 ${phobertConfPct != null ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                            <span className="font-bold block">3. XLM-RoBERTa phân loại</span>
                            <span>{phobertConfPct != null ? `Tin cậy ${phobertConfPct}%` : 'Chưa phân loại'}</span>
                          </div>
                        </div>
                      </div>

                      {topCandidates.length > 0 && (
                        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                            <BarChart3 className="h-3.5 w-3.5 text-[#1D6FC2]" />
                            Phần trăm dự đoán tiêu chí (XLM-RoBERTa)
                          </p>
                          <div className="space-y-2">
                            {topCandidates.slice(0, 4).map((cand, idx) => {
                              const pct = Math.round((cand.probability || 0) * 100);
                              return (
                                <div key={`${cand.label}-${idx}`} className="rounded-lg border border-slate-100 bg-slate-50/70 p-2">
                                  <div className="flex items-center justify-between gap-2 text-xs mb-1">
                                    <span className="font-semibold text-slate-800 truncate">{cand.labelName}</span>
                                    <span className="font-bold text-[#1D6FC2] shrink-0">{pct}%</span>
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
                        </div>
                      )}

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                          Dữ liệu OCR đọc được từ ảnh
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="block text-[10px] text-slate-500">Tên hoạt động bóc tách</span>
                            <strong className="text-slate-900">{actExtracted || 'Chưa nhận diện được'}</strong>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="block text-[10px] text-slate-500">Ngày cấp / sự kiện bóc tách</span>
                            <strong className="text-slate-900">{dateExtracted || 'Chưa đọc được'}</strong>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="block text-[10px] text-slate-500">Đơn vị tổ chức</span>
                            <strong className="text-slate-900">{orgExtracted || '—'}</strong>
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2">
                            <span className="block text-[10px] text-slate-500">Tên SV / MSSV đọc được</span>
                            <strong className="text-slate-900">
                              {stuNameExtracted || '—'}
                              {stuCodeExtracted ? ` (${stuCodeExtracted})` : ''}
                            </strong>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-[11px] font-semibold text-slate-600">
                              Văn bản OCR đọc được từ ảnh
                            </span>
                            {rawText.trim() && (
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(rawText.trim());
                                  toast.success('Đã sao chép văn bản OCR.');
                                }}
                                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                              >
                                Sao chép
                              </button>
                            )}
                          </div>
                          {(() => {
                            const rawLines = rawText
                              .split(/\r?\n/)
                              .map((ln: string) => ln.trim())
                              .filter(Boolean);
                            if (!rawLines.length) {
                              return (
                                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                                  Chưa có văn bản OCR được lưu (bấm Phân tích lại nếu muốn đọc lại tệp này).
                                </div>
                              );
                            }
                            return (
                              <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/70">
                                {rawLines.map((line: string, lineIdx: number) => (
                                  <li key={`${lineIdx}-${line.slice(0, 16)}`} className="flex items-start gap-2 px-2.5 py-1.5 text-xs text-slate-800">
                                    <span className="mt-0.5 w-4 shrink-0 text-[10px] font-medium text-slate-400 select-none">
                                      {lineIdx + 1}
                                    </span>
                                    <span className="break-words leading-relaxed">{line}</span>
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
            );
          })()}
          {!filteredCategories.length && <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Không tìm thấy tiêu chí phù hợp.</div>}
        </>
      )}
      {preflight && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" aria-labelledby="preflight-title" className="w-full max-w-lg max-h-[90vh] overflow-auto rounded-2xl bg-white p-5 shadow-2xl space-y-4"><div><h2 id="preflight-title" className="text-lg font-bold text-slate-900">Kiểm tra trước khi nộp</h2><p className="mt-1 text-sm text-slate-600">Đã hoàn thành {preflight.completedCriteria}/{preflight.totalCriteria} tiêu chí{preflight.effectiveDeadline ? ` · Hạn ${new Date(preflight.effectiveDeadline).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : ''}.</p></div>
        <div className="rounded-xl bg-blue-50 p-3 text-sm text-blue-950">
          <strong>Tự đánh giá · {selfTotal}/100 điểm</strong>
          <p>{evidences.filter(e => e.status === 'DRAFT').length} minh chứng nháp sẽ được nộp cùng phiếu.</p>
          <p className="mt-1">Sau khi nộp, bạn chỉ sửa được phiếu khi Khoa trả lại. Yêu cầu bổ sung từng minh chứng vẫn có hạn riêng.</p>
        </div>
        {preflight.blockers.length > 0 && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><strong>Chưa thể nộp:</strong><ul className="mt-2 list-disc pl-5">{preflight.blockers.map(item => <li key={item}>{item}</li>)}</ul></div>}{preflight.warnings.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Cần lưu ý:</strong><ul className="mt-2 list-disc pl-5">{preflight.warnings.map(item => <li key={item}>{item}</li>)}</ul></div>}<div className="flex justify-end gap-2"><button type="button" disabled={submittingAll} onClick={() => setPreflight(null)} className="px-4 py-2 text-sm font-semibold text-slate-600">Quay lại chỉnh sửa</button>{preflight.canSubmit && <button type="button" disabled={submittingAll} onClick={() => void confirmSubmit()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{submittingAll ? 'Đang nộp…' : preflight.warnings.length ? 'Đã hiểu và nộp phiếu' : 'Xác nhận nộp phiếu'}</button>}</div></div></div>}

      {/* Sticky Summary Bar */}
      {!loading && rubric?.rubricVersion && (
        <div className="sticky bottom-3 z-30 flex flex-col gap-2 rounded-xl border border-blue-200 bg-white/95 backdrop-blur-md px-4 py-3 shadow-lg print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
              <div>
                <span className="text-slate-500">Tổng điểm tự chấm: </span>
                <strong className="text-base font-extrabold text-[#1D6FC2]">{selfTotal} / 100</strong>
              </div>
              <span className="text-slate-300">|</span>
              <span className="text-slate-600">
                Đã nhập <strong>{selfEnteredCount}/{categories.reduce((sum, c) => sum + c.criteria.length, 0)}</strong> mục
                {autosaving ? ' · Đang tự lưu…' : dirtyScores.current ? ' · Chưa lưu' : ''}
              </span>
            </div>
            {canWrite && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingAll || submittingAll}
                  onClick={() => void saveAllScores()}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50"
                >
                  {savingAll ? 'Đang lưu…' : 'Lưu nháp'}
                </button>
                <button
                  type="button"
                  disabled={savingAll || submittingAll}
                  onClick={() => void submitAll()}
                  className="rounded-lg bg-[#1D6FC2] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#175A9E] disabled:opacity-50"
                >
                  {submittingAll ? 'Đang nộp…' : access.isReturned ? 'Nộp lại phiếu' : 'Kiểm tra & Nộp phiếu'}
                </button>
              </div>
            )}
          </div>
          {canWrite && (estimateSummary.totalDraftEvidenceCount > 0 || estimateSummary.totalOutOfTermCount > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-blue-100 pt-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-blue-900">
                <span>
                  Điểm dự kiến (nếu minh chứng được duyệt):{' '}
                  <strong className="text-blue-800">{estimateSummary.estimatedTotal} / 100</strong>
                </span>
                {estimateSummary.totalOutOfTermCount > 0 && (
                  <span className="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                    {estimateSummary.totalOutOfTermCount} minh chứng sai học kỳ (0 đ)
                  </span>
                )}
              </div>
              {applicableEstimatedCriteria.length > 0 && (
                <button
                  type="button"
                  onClick={applyAllEstimatedScores}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#1D6FC2] hover:bg-blue-100 transition"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Áp dụng tất cả đề xuất ({applicableEstimatedCriteria.length})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Batch Upload Modal */}
      <BatchEvidenceUploadModal
        open={showBatchModal}
        onClose={() => setShowBatchModal(false)}
        termId={effectiveTermId}
        user={{ fullName: user?.fullName || '', studentCode: user?.studentCode }}
        criteria={categories.flatMap((c) => c.criteria)}
        categories={categories}
        existingEvidences={evidences}
        term={selectedTerm}
        onApplyEstimatedScores={(scoresMap) => {
          if (!canWrite) return;
          const entries = Object.entries(scoresMap);
          if (!entries.length) return;
          dirtyScores.current = true;
          setDraftScores((current) => {
            const next = { ...current };
            for (const [criterionId, score] of entries) {
              const cur = Number(next[criterionId]);
              if (!next[criterionId]?.trim() || !Number.isFinite(cur) || cur < score) {
                next[criterionId] = String(score);
              }
            }
            return next;
          });
        }}
        onSaved={() => load(true)}
      />
    </div>
  );
};
