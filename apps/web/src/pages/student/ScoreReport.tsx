import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { useStudentAssessmentAccess } from '../../hooks/useStudentAssessmentAccess';
import { StudentAssessmentNotice } from '../../components/StudentAssessmentNotice';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import { getCriterionEvidencePolicy, type EvidenceRequirementPolicy } from '../../lib/criterionEvidencePolicy';
import { Criterion, Evidence, EvidenceAiTestResult, RubricCategory, RubricPayload } from '../../types';
import { Check, FilePlus2, FlaskConical, Printer, Save, Search, Trash2, X, BookOpen, Sparkles } from 'lucide-react';
import { BatchEvidenceUploadModal } from '../../components/student/BatchEvidenceUploadModal';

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
  const [showRegsModal, setShowRegsModal] = useState(false);
  const [regulations, setRegulations] = useState<any[]>([]);
  const [evidenceCriterion, setEvidenceCriterion] = useState<Criterion | null>(null);
  const [editingEvidence, setEditingEvidence] = useState<Evidence | null>(null);
  const [evidenceForm, setEvidenceForm] = useState({ declaredActivityName: '', description: '', declaredRole: 'PARTICIPANT', evidenceType: 'GIAY_XAC_NHAN', participationDate: new Date().toISOString().slice(0, 10) });
  const [evidenceFormFiles, setEvidenceFormFiles] = useState<File[]>([]);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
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

  const scoreValue = (criterion: Criterion) => {
    const raw = draftScores[criterion.id] ?? '';
    if (!raw.trim()) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= criterion.maxScore ? value : null;
  };
  const selfTotal = categories.reduce((total, category) => total + category.criteria.reduce((subtotal, criterion) => subtotal + (scoreValue(criterion) ?? 0), 0), 0);
  const selfEnteredCount = categories.flatMap((category) => category.criteria).filter((criterion) => scoreValue(criterion) !== null).length;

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

  const confirmSubmit = async () => {
    if (!preflight?.canSubmit || !effectiveTermId || preflight.termId !== currentTermRef.current) return;
    const generation = ++submitGenerationRef.current;
    const targetTermId = effectiveTermId;
    setSubmittingAll(true); setLoadError(''); setNotice('');
    try {
      const result = await apiClient.submitSelfAssessment(targetTermId);
      if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
      setPreflight(null);
      await load(true);
      setNotice(`Đã nộp phiếu và ${result.submittedEvidenceCount} minh chứng. Phiếu hiện đang chờ xử lý.`);
    } catch (error: any) {
      if (currentTermRef.current !== targetTermId || submitGenerationRef.current !== generation) return;
      const message = error.response?.data?.message || 'Không nộp được phiếu.';
      setLoadError(Array.isArray(message) ? message.join(' ') : message);
    } finally { setSubmittingAll(false); }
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

  const openEvidenceManager = (criterion: Criterion) => {
    setEvidenceCriterion(criterion);
    setEditingEvidence(null);
    setEvidenceForm({ declaredActivityName: '', description: '', declaredRole: 'PARTICIPANT', evidenceType: 'GIAY_XAC_NHAN', participationDate: new Date().toISOString().slice(0, 10) });
    setEvidenceFormFiles([]);
  };

  const editEvidence = (evidence: Evidence) => {
    setEditingEvidence(evidence);
    setEvidenceForm({
      declaredActivityName: evidence.declaredActivityName || '', description: evidence.description || '',
      declaredRole: evidence.declaredRole || 'PARTICIPANT', evidenceType: evidence.evidenceType || 'GIAY_XAC_NHAN',
      participationDate: evidence.participationDate ? new Date(evidence.participationDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10),
    });
    setEvidenceFormFiles([]);
  };

  const fileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Không đọc được tệp.'));
    reader.onerror = () => reject(new Error(`Không đọc được tệp ${file.name}.`));
    reader.readAsDataURL(file);
  });

  const saveEvidenceDraft = async () => {
    if (!canWrite) return;
    if (!evidenceCriterion || !evidenceForm.declaredActivityName.trim()) { setLoadError('Vui lòng nhập tên hoạt động minh chứng.'); return; }
    if (evidenceFormFiles.some((file) => file.size > 8 * 1024 * 1024)) { setLoadError('Mỗi tệp minh chứng phải nhỏ hơn 8 MB.'); return; }
    if (selectedTerm?.evidenceBasisWorkflowEnabled && !editingEvidence && !evidenceFormFiles.length && evidenceForm.description.trim().length < 10) {
      setLoadError('Với quy trình căn cứ mới không đính kèm tệp, vui lòng nhập mô tả chi tiết tối thiểu 10 ký tự.');
      return;
    }
    setEvidenceBusy(true); setLoadError(''); setNotice('');
    const payload = {
      termId: effectiveTermId, criterionId: evidenceCriterion.id, criterionCode: evidenceCriterion.code,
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
      for (const file of evidenceFormFiles) {
        const uploadRes = await apiClient.uploadEvidenceDraftFile(record.id, await fileAsDataUrl(file), file.name, file.type || 'application/octet-stream');
        if (uploadRes?.signedUrlAvailable === false) unsignedCount++;
      }
      setEditingEvidence(null); setEvidenceFormFiles([]);
      await load(true);
      if (unsignedCount > 0) {
        setNotice(`Đã lưu hồ sơ và ${unsignedCount} tệp minh chứng an toàn. Liên kết xem tệp tạm thời chưa khởi tạo được, bạn có thể bấm "Tải lại" để thử lại.`);
      } else {
        setNotice('Đã lưu hồ sơ minh chứng nháp. Hồ sơ sẽ được gửi xử lý khi bạn nộp phiếu.');
      }
    } catch (error: any) {
      const message = error.response?.data?.message || error.message || 'Không lưu được hồ sơ minh chứng.';
      setLoadError(Array.isArray(message) ? message.join(' ') : message);
    } finally { setEvidenceBusy(false); }
  };

  const removeEvidence = async (evidence: Evidence) => {
    if (!canWrite) return;
    if (!window.confirm(`Xóa hồ sơ “${evidence.declaredActivityName || 'Minh chứng'}”?`)) return;
    try { await apiClient.deleteEvidenceDraft(evidence.id); clearAiTestResult(evidence.id); await load(true); setNotice('Đã xóa hồ sơ minh chứng.'); }
    catch (error: any) { setLoadError(error.response?.data?.message || 'Không xóa được hồ sơ minh chứng.'); }
  };

  const removeEvidenceFile = async (evidence: Evidence, fileId: string) => {
    if (!canWrite) return;
    try { await apiClient.deleteEvidenceDraftFile(evidence.id, fileId); clearAiTestResult(evidence.id); await load(true); }
    catch (error: any) { setLoadError(error.response?.data?.message || 'Không xóa được tệp minh chứng.'); }
  };

  const testEvidenceAi = async (evidence: Evidence) => {
    if (!canWrite || evidence.status !== 'DRAFT' || !evidence.files?.length) return;
    setAiTestingEvidenceId(evidence.id);
    setLoadError('');
    setNotice('');
    try {
      const result = await apiClient.testEvidenceAi(evidence.id);
      setAiTestResults(current => ({ ...current, [evidence.id]: result }));
    } catch (error: any) {
      const message = error.response?.data?.message || 'Không chạy được AI thử nghiệm.';
      setLoadError(Array.isArray(message) ? message.join(' ') : message);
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
          <button
            type="button"
            onClick={() => {
              setShowRegsModal(true);
              if (!regulations.length) {
                apiClient.getRegulations().then((docs) => setRegulations(Array.isArray(docs) ? docs.filter((d: any) => d.status === 'ACTIVE') : [])).catch(() => {});
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <BookOpen className="h-4 w-4 text-[#1D6FC2]" />
            <span>Quy chế</span>
          </button>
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
          <button type="button" disabled={!canWrite || savingAll || submittingAll} onClick={() => void submitAll()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"><Check className="h-4 w-4" />{submittingAll ? 'Đang nộp…' : access.isReturned ? 'Nộp lại phiếu' : 'Nộp phiếu'}</button>
          <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700"><Printer className="h-4 w-4" /> In phiếu</button>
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
                <tr><th className="border-b border-r border-slate-200 px-2 py-1.5 text-center text-[10px] font-medium normal-case text-slate-500">Học vụ / Căn cứ / AI</th><th className="border-b border-slate-200 px-2 py-1.5 text-center text-[10px] font-medium normal-case text-slate-500">Kết luận chính thức</th></tr>
              </thead>
              <tbody>
                {filteredCategories.map((category, index) => <React.Fragment key={category.key}>
                  <tr className="bg-blue-50/75 font-bold text-slate-900 border-y border-blue-100"><td className="border-r border-blue-100/80 px-2 py-2.5 text-center text-[#1D6FC2]">{['I', 'II', 'III', 'IV', 'V'][Math.max(0, (category.position || index + 1) - 1)] || category.position || index + 1}</td><td className="border-r border-blue-100/80 px-3 py-2.5">{category.name}</td><td className="border-r border-blue-100/80 px-2 py-2.5 text-center">{category.maxScore}</td><td className="border-r border-blue-100/80 px-2 py-2.5 text-center text-[#1D6FC2]">{category.criteria.reduce((sum, criterion) => sum + (scoreValue(criterion) ?? 0), 0)} / {category.maxScore}</td><td className="border-r border-blue-100/80 px-3 py-2.5 text-center text-xs font-semibold text-slate-600">{category.criteria.reduce((count, criterion) => count + evidenceFor(criterion).length, 0)} minh chứng</td><td className="border-r border-blue-100/80 px-2 py-2.5 text-center text-[11px] font-medium text-slate-500">Theo hồ sơ</td><td className="px-2 py-2.5 text-center text-[11px] font-semibold text-slate-700">{category.confirmedScore == null ? '—' : `${category.confirmedScore}/${category.maxScore} đ`}</td></tr>
                  {category.criteria.map((criterion) => {
                    const criterionEvidences = evidenceFor(criterion);
                    const assessment = criterion.assessment;
                    const evidencePolicy = getCriterionEvidencePolicy(criterion);
                    const currentSelfScore = scoreValue(criterion) ?? 0;
                    const needsEvidenceReminder = evidencePolicy.required && currentSelfScore > 0 && criterionEvidences.length === 0 && assessment?.suggestedScore == null;
                    return <tr key={criterion.id} className="align-top border-b border-slate-100 hover:bg-slate-50/70 transition-colors">
                      <td className="border-r border-slate-100 px-2 py-3 text-center font-semibold text-slate-700">{criterion.code}</td>
                      <td className="border-r border-slate-100 px-3 py-3"><strong className="font-semibold text-slate-900">{criterion.name}</strong>{criterion.description && <p className="mt-1 whitespace-pre-line break-words text-[11px] leading-4 text-slate-500 sm:text-xs line-clamp-3" title={criterion.description}>{criterion.description}</p>}</td>
                      <td className="border-r border-slate-100 px-2 py-3 text-center font-semibold text-slate-700">{criterion.maxScore}</td>
                      <td className="border-r border-slate-100 px-2 py-3 text-center"><input aria-label={`Điểm tự đánh giá tiêu chí ${criterion.code}`} type="number" min="0" max={criterion.maxScore} step="0.5" value={draftScores[criterion.id] ?? ''} disabled={!canWrite} onChange={(event) => { dirtyScores.current = true; setDraftScores((current) => ({ ...current, [criterion.id]: event.target.value })); }} className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5 text-center font-semibold focus:bg-white focus:border-[#1D6FC2] focus:outline-none disabled:bg-slate-100" />{(draftScores[criterion.id] ?? '').trim() !== '' && scoreValue(criterion) === null && <span className="mt-1 block text-[10px] text-rose-600">Vượt điểm tối đa</span>}</td>
                      <td className="border-r border-slate-100 px-2 py-3">
                        {evidencePolicy.required ? (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="inline-block rounded-md border border-blue-200 bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">{evidencePolicy.badgeLabel}</span>
                              <button
                                type="button"
                                disabled={!canWrite && criterionEvidences.length === 0}
                                onClick={() => openEvidenceManager(criterion)}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                              >
                                <FilePlus2 className="h-3 w-3" />
                                {criterionEvidences.length > 0 ? `Quản lý (${criterionEvidences.length})` : 'Thêm'}
                              </button>
                            </div>
                            {needsEvidenceReminder && <p className="rounded border border-amber-200 bg-amber-50 px-1.5 py-1 text-[9px] leading-3 text-amber-800">Cần nộp minh chứng hoặc có xác nhận hoạt động</p>}
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${evidencePolicy.kind === 'AUTO_SYNC' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-slate-100 text-slate-700'}`}>{evidencePolicy.badgeLabel}</span>
                              {criterionEvidences.length > 0 && (
                                <button type="button" onClick={() => openEvidenceManager(criterion)} className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100">
                                  <FilePlus2 className="h-3 w-3" />
                                  ({criterionEvidences.length})
                                </button>
                              )}
                            </div>
                            <p className="text-[9px] leading-3 text-slate-500">{evidencePolicy.hint}</p>
                          </div>
                        )}
                        {criterionEvidences.length > 0 && (
                          <ul className="mt-1.5 space-y-1">
                            {criterionEvidences.map((evidence) => (
                              <li key={evidence.id}>
                                <button
                                  type="button"
                                  onClick={() => openEvidenceManager(criterion)}
                                  className="w-full rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40"
                                >
                                  <span className="line-clamp-2 block break-words text-[10px] font-semibold leading-3.5 text-slate-800" title={evidence.declaredActivityName || 'Hồ sơ minh chứng'}>
                                    {evidence.declaredActivityName || 'Hồ sơ minh chứng'}
                                  </span>
                                  <span className="mt-1 flex flex-wrap items-center gap-1">
                                    <span className={`inline-block rounded border px-1 py-0.5 text-[9px] font-semibold leading-none ${evidenceBadgeTone(evidence.status)}`}>
                                      {evidenceStatusLabels[evidence.status] || evidence.status}
                                    </span>
                                    {Boolean(evidence.files?.length) && (
                                      <span className="text-[9px] text-slate-500">{evidence.files?.length} tệp</span>
                                    )}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-2 text-[10px] leading-4">
                        {assessment?.suggestedScore != null ? (
                          <div>
                            <strong className="text-blue-800 font-bold text-xs">{assessment.suggestedScore} / {criterion.maxScore} đ</strong>
                            <span className="block text-[9px] text-slate-500 mt-0.5">Theo căn cứ đã xác minh</span>
                          </div>
                        ) : criterionEvidences.length ? (
                          criterionEvidences.map((evidence) => {
                            const suggestion = evidence.aiSuggestions?.find((item) => item.criterionId === criterion.id || item.criterion?.id === criterion.id) || evidence.aiSuggestions?.[0];
                            const job = evidence.aiProcessingJobs?.[0];
                            const testResult = aiTestResults[evidence.id];
                            const testSuggestion = testResult?.suggestions.find((item) => item.criterionId === criterion.id);
                            const ocr = testResult?.analysis.ocrExtraction;
                            const documentChecks = testResult?.analysis.documentChecks ?? storedDocumentChecks(evidence);
                            const codeStatus = ocr?.codeMatched ? 'khớp' : ocr?.codeMismatch ? 'không khớp · ĐỎ' : ocr?.studentCodeExtracted ? 'chưa đối chiếu' : 'không trích xuất được';
                            const tierLabel = testResult?.analysis.tier === 'RED' ? 'ĐỎ' : testResult?.analysis.tier === 'GREEN' ? 'XANH' : testResult?.analysis.tier ? 'VÀNG' : '—';
                            return (
                              <div key={evidence.id} className="mb-2 break-words border-b border-slate-100 pb-1 last:border-0">
                                <strong className="text-violet-800">{suggestion ? `Đề xuất ${suggestion.suggestedScore ?? '—'}đ` : job?.status === 'PROCESSING' || job?.status === 'QUEUED' ? 'Đang phân tích' : job?.status === 'UNAVAILABLE' || job?.status === 'FAILED' ? 'AI chưa khả dụng · cán bộ sẽ xử lý' : evidence.status === 'PROCESSING' ? 'Đang phân tích' : 'Chờ đối chiếu'}</strong>
                                {suggestion?.reasoning && <p className="mt-1 line-clamp-3 text-slate-600">{suggestion.reasoning}</p>}
                                {!testResult && documentChecks?.length ? <p className="mt-1 text-slate-600">Phân tích nhanh: {shortDocumentSummary(documentChecks)}.</p> : null}
                                {evidence.status === 'DRAFT' && <button type="button" disabled={!canWrite || !evidence.files?.length || aiTestingEvidenceId !== null} onClick={() => void testEvidenceAi(evidence)} className="mt-1 inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-1.5 py-1 font-semibold text-violet-800 disabled:opacity-50"><FlaskConical className="h-3 w-3" />{aiTestingEvidenceId === evidence.id ? 'Đang thử…' : 'Thử AI'}</button>}
                                {testResult && <div className="mt-1 rounded bg-violet-50 p-1.5 text-slate-700"><strong className="text-violet-900">Kết quả chạy thử · không lưu · {tierLabel}</strong>{testSuggestion && <p>Điểm gợi ý: {testSuggestion.suggestedScore ?? '—'}/{criterion.maxScore} · tin cậy {testSuggestion.confidenceScore == null ? '—' : `${Math.round(testSuggestion.confidenceScore * 100)}%`}</p>}<p>OCR: {ocr?.available ? `đã chạy · khớp tên ${Math.round(ocr.nameMatchRatio ?? 0)}% · MSSV ${codeStatus}` : ocr?.errorDetails || 'không khả dụng'}</p><p>Chất lượng tệp: {testResult.analysis.qualityCheck?.qualityScore ?? '—'}/100 (ngưỡng {testResult.analysis.qualityCheck?.qualityThreshold ?? 70}) · {testResult.analysis.qualityCheck?.passed ? 'đạt' : 'cần xem lại'} · kiểm tra chỉnh sửa: {testResult.analysis.forensicCheck ? (testResult.analysis.forensicCheck.isTampered ? 'có tín hiệu ELA' : 'không thấy tín hiệu ELA') : 'chưa chạy do chất lượng tệp'}</p><p className="mt-1 line-clamp-3">{testSuggestion?.reasoning || testResult.analysis.recommendation}</p>{ocr?.rawText && <details className="mt-1"><summary className="cursor-pointer font-semibold">Xem nội dung OCR</summary><p className="mt-1 whitespace-pre-wrap break-words">{ocr.rawText.slice(0, 1000)}</p></details>}</div>}
                              </div>
                            );
                          })
                        ) : (
                          <span className="text-slate-400">Chưa có căn cứ</span>
                        )}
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
          {evidenceCriterion && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-6 print:hidden" role="dialog" aria-modal="true" aria-labelledby="evidence-modal-title" onMouseDown={(event) => { if (event.target === event.currentTarget) setEvidenceCriterion(null); }}>
            <section className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
              <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white p-4 sm:p-5"><div><p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Tiêu chí {evidenceCriterion.code} · tối đa {evidenceCriterion.maxScore} điểm</p><h2 id="evidence-modal-title" className="mt-1 text-lg font-bold text-slate-900">Quản lý minh chứng</h2><p className="mt-1 text-sm text-slate-600">{evidenceCriterion.name}</p>{evidenceCriterion.description && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-700"><strong>Điều kiện hợp lệ theo rubric:</strong> {evidenceCriterion.description}</p>}</div><button type="button" aria-label="Đóng popup" onClick={() => { setEvidenceCriterion(null); setEditingEvidence(null); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></header>
              <div className="space-y-5 p-4 sm:p-5">
                {(!canWrite || access.error) && <StudentAssessmentNotice access={access} termId={effectiveTermId} />}
                <p className="rounded-lg border border-blue-100 bg-blue-50/70 p-3 text-xs leading-5 text-blue-900">Tải lên ảnh chụp hoặc PDF rõ nét của giấy chứng nhận/xác nhận (tối đa 8 MB mỗi tệp). Cán bộ Khoa sẽ đối chiếu và chốt điểm chính thức sau khi bạn nộp phiếu.</p>
                <div className="space-y-2"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-800">Danh sách minh chứng ({evidenceFor(evidenceCriterion).length})</h3><button type="button" disabled={!canWrite} onClick={() => { setEditingEvidence(null); setEvidenceForm({ declaredActivityName: '', description: '', declaredRole: 'PARTICIPANT', evidenceType: 'GIAY_XAC_NHAN', participationDate: new Date().toISOString().slice(0, 10) }); setEvidenceFormFiles([]); }} className="inline-flex items-center gap-1 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><FilePlus2 className="h-4 w-4" />Thêm minh chứng</button></div>
                  {evidenceFor(evidenceCriterion).length ? evidenceFor(evidenceCriterion).map((evidence, index) => {
                    const testResult = aiTestResults[evidence.id];
                    const testSuggestion = testResult?.suggestions.find((item) => item.criterionId === evidenceCriterion.id);
                    const ocr = testResult?.analysis.ocrExtraction;
                    const documentChecks = testResult?.analysis.documentChecks ?? storedDocumentChecks(evidence);
                    const codeStatus = ocr?.codeMatched ? 'khớp' : ocr?.codeMismatch ? 'không khớp · ĐỎ' : ocr?.studentCodeExtracted ? 'chưa đối chiếu' : 'không trích xuất được';
                    return <article key={evidence.id} className="rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-semibold text-slate-900">Minh chứng {index + 1}: {evidence.declaredActivityName || 'Chưa đặt tên'}</h4><p className="mt-1 text-xs text-slate-500">{evidenceStatusLabels[evidence.status] || evidence.status} · {evidence.evidenceType} · {evidence.participationDate ? new Date(evidence.participationDate).toLocaleDateString('vi-VN') : 'Chưa có ngày'}</p>{evidence.description && <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{evidence.description}</p>}</div><div className="flex flex-wrap gap-1"><button type="button" disabled={!canWrite || evidence.status === 'APPROVED'} onClick={() => editEvidence(evidence)} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40">Sửa</button><button type="button" disabled={!canWrite || evidence.status === 'APPROVED'} onClick={() => void removeEvidence(evidence)} className="rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>{evidence.status === 'DRAFT' && <button type="button" disabled={!canWrite || !evidence.files?.length || aiTestingEvidenceId !== null} onClick={() => void testEvidenceAi(evidence)} className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-800 disabled:opacity-40"><FlaskConical className="h-3.5 w-3.5" />{aiTestingEvidenceId === evidence.id ? 'Đang thử…' : 'Thử AI'}</button>}</div></div>
                    {evidence.files?.length > 0 && <ul className="mt-2 space-y-2">{evidence.files.map((file) => {
                      const isSigned = file.signedUrlAvailable !== false && !file.fileUrl.startsWith('evidence/');
                      const isImage = Boolean(file.fileType?.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(file.fileName || ''));
                      return <li key={file.id} className="space-y-1.5 rounded-lg bg-slate-50 px-2.5 py-2 text-xs">
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            {isSigned ? (
                              <a href={file.fileUrl} target="_blank" rel="noreferrer" className="min-w-0 truncate font-medium text-blue-700 hover:underline">{file.fileName || 'Tệp minh chứng'}</a>
                            ) : (
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span className="truncate font-medium text-slate-700" title={file.fileUrl}>{file.fileName || 'Tệp minh chứng'}</span>
                                <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Đã lưu, chưa có liên kết xem</span>
                                <button type="button" onClick={() => void load(true)} className="shrink-0 text-[10px] font-semibold text-blue-700 hover:underline">Tải lại</button>
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="text-slate-500">{file.fileSize ? `${(file.fileSize / 1024 / 1024).toFixed(2)} MB` : file.fileType}</span>
                            {canWrite && evidence.status !== 'APPROVED' && <button type="button" onClick={() => void removeEvidenceFile(evidence, file.id)} className="shrink-0 text-rose-700" aria-label="Xóa tệp"><X className="h-4 w-4" /></button>}
                          </div>
                        </div>
                        {isSigned && isImage && (
                          <a href={file.fileUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border border-slate-200 bg-white">
                            <img src={file.fileUrl} alt={file.fileName || 'Ảnh minh chứng'} className="max-h-56 w-full object-contain" loading="lazy" />
                          </a>
                        )}
                      </li>;
                    })}</ul>}
                    {testResult && <div role="status" className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs leading-5 text-slate-800">
                      <strong className="text-violet-900">Kết quả AI thử nghiệm · không lưu</strong>
                      <p>Độ tin cậy OCR/phân tích: {testResult.analysis.aiConfidenceScore ?? '—'}/100 · {testResult.analysis.tier || 'Chưa phân loại'} · {testResult.analysis.pipelineMode || 'AI pipeline'}</p>
                      <p>Điều kiện rubric tìm thấy: {testResult.analysis.criterionAssessment?.matchScore == null ? 'chưa xác định' : `${testResult.analysis.criterionAssessment.matchScore}%`} · trạng thái {criterionMatchLabels[testResult.analysis.criterionAssessment?.status || ''] || 'chưa đánh giá'} · ngưỡng gợi ý 0 điểm {testResult.analysis.criterionAssessment?.threshold ?? 60}%</p>
                      {testSuggestion && <p>AI gợi ý {testSuggestion.suggestedScore == null ? 'chờ xác minh' : `${testSuggestion.suggestedScore}/${evidenceCriterion.maxScore} điểm`} · tin cậy xử lý {testSuggestion.confidenceScore == null ? '—' : `${Math.round(testSuggestion.confidenceScore * 100)}%`}</p>}
                      <p>OCR: {ocr?.available ? `đã chạy · khớp tên ${Math.round(ocr.nameMatchRatio ?? 0)}% · MSSV ${codeStatus}` : ocr?.errorDetails || 'không khả dụng'}</p>
                      <p>Chất lượng tệp: {testResult.analysis.qualityCheck?.qualityScore ?? '—'}/100 (ngưỡng {testResult.analysis.qualityCheck?.qualityThreshold ?? 70}) · {testResult.analysis.qualityCheck?.passed ? 'đạt' : 'cần xem lại'} · ELA: {testResult.analysis.forensicCheck ? (testResult.analysis.forensicCheck.isTampered ? 'có tín hiệu bất thường' : 'không thấy tín hiệu') : 'chưa chạy do chất lượng tệp'}</p>
                      <p>Độ nét (Laplacian): {testResult.analysis.qualityCheck?.blurScore ?? '—'} · độ sáng: {testResult.analysis.qualityCheck?.brightness ?? '—'}{testResult.analysis.qualityCheck?.skewAngle != null ? ` · góc nghiêng ${testResult.analysis.qualityCheck.skewAngle}°` : ''}</p>
                      {documentChecks?.length ? <section className="rounded border border-violet-100 bg-white p-2"><strong>Checklist phân tích A–Z</strong><ul className="mt-1 space-y-1">{documentChecks.map((check) => <li key={check.key}><strong>{check.label}: {documentCheckStatusLabels[check.status] || check.status}.</strong> {check.details}</li>)}</ul></section> : null}
                      {testResult.analysis.documentMarks && <p>Chữ ký: {testResult.analysis.documentMarks.signatureEvidence} Dấu: {testResult.analysis.documentMarks.sealEvidence}</p>}
                      {testResult.analysis.webVerification?.articleUrl && <p>Nguồn công khai: <a className="text-blue-700 underline" href={testResult.analysis.webVerification.articleUrl} target="_blank" rel="noreferrer">{testResult.analysis.webVerification.articleTitle || testResult.analysis.webVerification.articleUrl}</a></p>}
                      {testResult.analysis.forensicCheck && <details><summary className="cursor-pointer font-semibold">Xem dấu vân tay kỹ thuật</summary><p className="mt-1 break-all">SHA-256: {testResult.analysis.forensicCheck.sha256 || '—'}</p><p className="break-all">pHash: {testResult.analysis.forensicCheck.pHash || '—'} · ELA: {testResult.analysis.forensicCheck.elaAnomalyScore ?? '—'}</p><p>Hash hiện chưa được đối chiếu với kho hồ sơ để kết luận trùng lặp.</p></details>}
                      {!!testResult.analysis.criterionAssessment?.matchedRequirements?.length && <p>Đã thấy: {testResult.analysis.criterionAssessment.matchedRequirements.join('; ')}</p>}
                      {!!testResult.analysis.criterionAssessment?.missingRequirements?.length && <p>Chưa thấy: {testResult.analysis.criterionAssessment.missingRequirements.join('; ')}</p>}
                      <p>{testResult.analysis.criterionAssessment?.reason || testSuggestion?.reasoning || testResult.analysis.recommendation}</p>
                      {ocr?.rawText && <details><summary className="cursor-pointer font-semibold">Xem nội dung OCR</summary><p className="mt-1 whitespace-pre-wrap break-words">{ocr.rawText.slice(0, 2000)}</p></details>}
                    </div>}
                  </article>; }) : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">Chưa có minh chứng cho tiêu chí này.</p>}
                </div>
                <form className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 sm:p-4" onSubmit={(event) => { event.preventDefault(); void saveEvidenceDraft(); }}><fieldset disabled={!canWrite || evidenceBusy} className="space-y-3">
                  <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900">{editingEvidence ? 'Chỉnh sửa hồ sơ' : 'Thêm hồ sơ minh chứng'}</h3>{editingEvidence && <button type="button" onClick={() => { setEditingEvidence(null); setEvidenceFormFiles([]); }} className="text-xs font-semibold text-slate-600">Hủy sửa</button>}</div>
                  <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Tên hoạt động / thành tích<input required value={evidenceForm.declaredActivityName} onChange={(event) => setEvidenceForm((current) => ({ ...current, declaredActivityName: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" placeholder="Ví dụ: Ngày Chủ nhật xanh" /></label><label className="text-xs font-semibold text-slate-700">Ngày tham gia<input type="date" value={evidenceForm.participationDate} onChange={(event) => setEvidenceForm((current) => ({ ...current, participationDate: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" /></label><label className="text-xs font-semibold text-slate-700">Vai trò<select value={evidenceForm.declaredRole} onChange={(event) => setEvidenceForm((current) => ({ ...current, declaredRole: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="PARTICIPANT">Người tham gia</option><option value="ORGANIZER">Ban tổ chức / tình nguyện viên</option><option value="CHEERLEADER">Cổ vũ</option></select></label><label className="text-xs font-semibold text-slate-700">Loại minh chứng<select value={evidenceForm.evidenceType} onChange={(event) => setEvidenceForm((current) => ({ ...current, evidenceType: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="GIAY_KHEN">Giấy khen / Giấy chứng nhận</option><option value="GIAY_XAC_NHAN">Giấy xác nhận có đóng dấu</option><option value="GIAY_HIEN_MAU">Giấy chứng nhận hiến máu</option><option value="VE_CHECKIN">Vé điện tử / check-in QR</option><option value="ANH_SU_KIEN">Ảnh chụp tham gia sự kiện</option><option value="OTHER">Minh chứng khác</option></select></label></div>
                  <label className="block text-xs font-semibold text-slate-700">Mô tả / căn cứ<textarea rows={3} value={evidenceForm.description} onChange={(event) => setEvidenceForm((current) => ({ ...current, description: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm" placeholder="Mô tả nội dung, đơn vị xác nhận hoặc thông tin cần đối chiếu" /></label>
                  <label className="block text-xs font-semibold text-slate-700">Tệp minh chứng (có thể chọn nhiều tệp)<input type="file" multiple accept="image/*,application/pdf" capture="environment" onChange={(event) => setEvidenceFormFiles(Array.from(event.target.files || []))} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs file:mr-2 file:rounded file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:font-semibold file:text-blue-700" /><span className="mt-1 block font-normal text-slate-500">Ảnh/PDF, tối đa 8 MB mỗi tệp; trên điện thoại có thể chụp ảnh trực tiếp.</span></label>
                  {evidenceFormFiles.length > 0 && <p className="text-xs text-blue-800">Tệp mới: {evidenceFormFiles.map((file) => file.name).join(', ')}</p>}
                  <button type="submit" disabled={evidenceBusy} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{evidenceBusy ? 'Đang lưu…' : 'Lưu hồ sơ nháp'}</button>
                </fieldset></form>
                <p className="text-xs leading-5 text-slate-500">Hồ sơ nháp được lưu thật vào hệ thống. Khi bấm Nộp phiếu, các hồ sơ có tệp sẽ chuyển sang xử lý AI và hàng đợi cán bộ.</p>
              </div>
            </section>
          </div>}
          {!filteredCategories.length && <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Không tìm thấy tiêu chí phù hợp.</div>}
        </>
      )}
      {preflight && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/50 p-4"><div role="dialog" aria-modal="true" aria-labelledby="preflight-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl space-y-4"><div><h2 id="preflight-title" className="text-lg font-bold text-slate-900">Kiểm tra trước khi nộp</h2><p className="mt-1 text-sm text-slate-600">Đã hoàn thành {preflight.completedCriteria}/{preflight.totalCriteria} tiêu chí{preflight.effectiveDeadline ? ` · Hạn ${new Date(preflight.effectiveDeadline).toLocaleString('vi-VN')}` : ''}.</p></div>{preflight.blockers.length > 0 && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><strong>Chưa thể nộp:</strong><ul className="mt-2 list-disc pl-5">{preflight.blockers.map(item => <li key={item}>{item}</li>)}</ul></div>}{preflight.warnings.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Cần lưu ý:</strong><ul className="mt-2 list-disc pl-5">{preflight.warnings.map(item => <li key={item}>{item}</li>)}</ul></div>}<div className="flex justify-end gap-2"><button type="button" onClick={() => setPreflight(null)} className="px-4 py-2 text-sm font-semibold text-slate-600">Quay lại chỉnh sửa</button>{preflight.canSubmit && <button type="button" disabled={submittingAll} onClick={() => void confirmSubmit()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{submittingAll ? 'Đang nộp…' : preflight.warnings.length ? 'Đã hiểu và nộp phiếu' : 'Xác nhận nộp phiếu'}</button>}</div></div></div>}

      {/* Sticky Summary Bar */}
      {!loading && rubric?.rubricVersion && (
        <div className="sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white/95 backdrop-blur-md px-4 py-3 shadow-lg print:hidden">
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
      )}

      {/* Batch Upload Modal */}
      <BatchEvidenceUploadModal
        open={showBatchModal}
        onClose={() => setShowBatchModal(false)}
        termId={effectiveTermId}
        user={{ fullName: user?.fullName || '', studentCode: user?.studentCode }}
        criteria={categories.flatMap((c) => c.criteria)}
        onSaved={() => load(true)}
      />

      {/* Regulations Modal */}
      {showRegsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-2xl max-h-[80vh] flex flex-col rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#1D6FC2]" />
                Văn bản quy chế đánh giá ĐRL
              </h2>
              <button type="button" onClick={() => setShowRegsModal(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-200">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {regulations.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">Chưa có văn bản quy chế nào được ban hành.</p>
              ) : (
                regulations.map((doc) => (
                  <article key={doc.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-sm text-slate-900">{doc.title}</h3>
                      {doc.version && <span className="rounded bg-white border border-slate-200 px-2 py-0.5 text-xs font-mono text-slate-600">{doc.version}</span>}
                    </div>
                    {doc.fileUrl && (
                      <a href={doc.fileUrl} target="_blank" rel="noreferrer" className="inline-block text-xs font-semibold text-[#1D6FC2] hover:underline">
                        Mở văn bản đính kèm →
                      </a>
                    )}
                  </article>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
