import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { Evidence, ReviewDecision, RubricPayload } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { AiResultPanel } from '../../components/AiResultPanel';
import { TwoQuestionsVerification, VerificationBadge } from '../../components/ui/VerificationBadge';
import { ConfidenceBar } from '../../components/ui/ConfidenceBar';
import { toast } from '../../components/ui/Toast';
import { BookOpen, Search, X, CheckCircle, HelpCircle, Sparkles, RefreshCw, ChevronDown } from 'lucide-react';

interface BoundingBox {
  id: string;
  field: 'name' | 'code' | 'activity' | 'organizer' | 'date';
  label: string;
  top: number;
  left: number;
  width: number;
  height: number;
  value: string;
  confidence: number;
}

export const ReviewDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [rubric, setRubric] = useState<RubricPayload | null>(null);
  const [loadError, setLoadError] = useState('');
  const rawReturnTo = params.get('returnTo') || '';
  const safeReturnTo =
    (rawReturnTo.startsWith('/officer/queue?') || rawReturnTo.startsWith('/officer/students/')) && !rawReturnTo.startsWith('//')
      ? rawReturnTo
      : '';
  const backTo = safeReturnTo || '/officer/queue?termId=' + (params.get('termId') || '');


  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [claimLockMessage, setClaimLockMessage] = useState('');
  const [isClaimedByMe, setIsClaimedByMe] = useState(false);
  useEffect(() => {
    if (evidence?.termId) apiClient.getRubric(evidence.termId).then(setRubric).catch(() => setLoadError('Không tải được tiêu chí của kỳ.'));
  }, [evidence?.termId]);

  // Document Viewer Controls
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [highContrast, setHighContrast] = useState<boolean>(false);
  const [showBoxes, setShowBoxes] = useState<boolean>(true);
  const [hoveredField, setHoveredField] = useState<string | null>(null);
  const [selectedBox, setSelectedBox] = useState<BoundingBox | null>(null);

  // Decision Bar State
  const [activeAction, setActiveAction] = useState<ReviewDecision | null>(null);
  const [finalScoreInput, setFinalScoreInput] = useState<number | undefined>(undefined);
  const [reasonInput, setReasonInput] = useState('');
  const [rejectBasisInput, setRejectBasisInput] = useState('REJECT_BASIS_UNVERIFIED');
  const [missingItemInput, setMissingItemInput] = useState('');
  const [deadlineInput, setDeadlineInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmSupplementLimit, setConfirmSupplementLimit] = useState<Date | null>(null);

  // O04: External Source Verification Drawer
  const [showAddSourceDrawer, setShowAddSourceDrawer] = useState(false);
  const [o04Level, setO04Level] = useState<1 | 2 | 3 | 4>(2);
  const [o04SourceName, setO04SourceName] = useState('');
  const [o04SourceUrl, setO04SourceUrl] = useState('');
  const [o04ConfirmActivity, setO04ConfirmActivity] = useState(true);
  const [o04ConfirmStudent, setO04ConfirmStudent] = useState(true);
  const [o04Note, setO04Note] = useState('');
  const [savedSources, setSavedSources] = useState<{ id: string; name: string; level: number; url?: string; confirmedActivity: boolean; confirmedStudent: boolean }[]>([]);

  // Quick Regulation/Criteria Reference Drawer
  const [showCriteriaGuideDrawer, setShowCriteriaGuideDrawer] = useState(false);
  const [criteriaSearch, setCriteriaSearch] = useState('');

  const fetchEvidence = () => {
    if (id) {
      setIsLoading(true);
      setLoadError('');
      setDeadlineInput('');
      setClaimLockMessage('');
      apiClient.getEvidenceById(id).then((data) => {
        setEvidence(data);
        setSavedSources((data?.verificationResults || []).map(v => ({ id:v.id, name:v.sourceDescription, level:v.verificationLevel, confirmedActivity:v.activityExistsVerified, confirmedStudent:v.studentParticipationVerified })));
        if (data?.aiSuggestions?.[0]?.suggestedScore != null) {
          setFinalScoreInput(data.aiSuggestions[0].suggestedScore);
        }
        if (data?.permissions?.canReview) {
          apiClient.claimEvidence(id)
            .then(() => setIsClaimedByMe(true))
            .catch((err: any) => {
              if (err?.response?.status === 409) {
                setIsClaimedByMe(false);
                setClaimLockMessage(err.response?.data?.message || 'Hồ sơ đang được cán bộ khác khóa xử lý.');
              }
            });
        }
        setLoadError('');
        setIsLoading(false);
      }).catch(() => { setLoadError('Không tải được minh chứng.'); setIsLoading(false); });
    }
  };

  const handleReleaseClaim = async () => {
    if (!id) return;
    try {
      await apiClient.releaseEvidence(id);
      setIsClaimedByMe(false);
      navigate(backTo);
    } catch (err: any) {
      setLoadError(err.response?.data?.message || 'Không trả lại được khóa hồ sơ.');
    }
  };

  useEffect(() => {
    fetchEvidence();
  }, [id]);

  // Tự động cập nhật mỗi 3 giây khi hồ sơ vừa nộp đang chờ AI chạy xong
  useEffect(() => {
    if (!id) return;
    const status = evidence?.aiProcessingJobs?.[0]?.status;
    if (status !== 'QUEUED' && status !== 'PROCESSING') return;
    const timer = window.setInterval(() => {
      apiClient.getEvidenceById(id).then((data) => {
        if (!data) return;
        setEvidence(data);
        if (data.aiSuggestions?.[0]?.suggestedScore != null) {
          setFinalScoreInput((prev) => prev ?? data.aiSuggestions![0].suggestedScore);
        }
      }).catch(() => {});
    }, 3000);
    return () => window.clearInterval(timer);
  }, [id, evidence?.aiProcessingJobs?.[0]?.status]);

  const canReview = evidence?.permissions?.canReview ?? false;
  const canRequestSupplement = canReview && !!evidence?.permissions?.reviewDeadline
    && Date.parse(evidence.permissions.reviewDeadline) > Date.now();

  // Global hotkeys for rapid review (A = Approve, S = Score adjust, B = Supplement, R = Reject, Esc = Cancel)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!canReview) return;
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
        return;
      }

      if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setActiveAction('APPROVED');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        if (!evidence?.criterionAssessment?.criterion?.rubricVersionId) setActiveAction('SCORE_ADJUSTED');
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        if (canRequestSupplement) setActiveAction('SUPPLEMENT_REQUESTED');
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setActiveAction('REJECTED');
      } else if (e.key === 'Escape') {
        setActiveAction(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [evidence?.criterionAssessment?.criterion?.rubricVersionId, canReview]);

  if (isLoading) {
    return (
      <div className="min-h-[400px] flex flex-col items-center justify-center space-y-2">
        <span className="text-xs font-semibold text-slate-500">Đang tải hồ sơ xét duyệt...</span>
      </div>
    );
  }

  if (!evidence) {
    return (
      <div className="p-8 text-center space-y-3 bg-white border border-slate-200 rounded-xl">
        <p className="text-xs font-semibold text-slate-700">Hồ sơ không tồn tại hoặc đã bị xóa.</p>
        <Link to={backTo} className="text-xs text-sky-600 hover:underline font-bold">
          Quay lại Hàng đợi
        </Link>
      </div>
    );
  }

  const ocr = evidence.ocrResults?.[0];
  const verif = evidence.verificationResults?.[0];
  const ai = evidence.aiSuggestions?.[0];
  const usesVersionedRubric = Boolean(evidence.criterionAssessment?.criterion?.rubricVersionId);

  // OCR API currently returns extracted fields, not document coordinates.
  const boundingBoxes: BoundingBox[] = [];

  const handleDecisionSubmit = async (decision: ReviewDecision, skipSupplementConfirm = false) => {
    if (!canReview) return;
    if (decision === 'SUPPLEMENT_REQUESTED') {
      if (!canRequestSupplement || !missingItemInput.trim()) {
        toast.error('Kiểm tra hạn và nhập nội dung cần bổ sung.');
        return;
      }
      const limit = deadlineInput ? new Date(deadlineInput + '+07:00') : new Date(evidence!.permissions!.reviewDeadline!);
      if (limit <= new Date() || limit > new Date(evidence!.permissions!.reviewDeadline!)) {
        toast.error('Hạn bổ sung phải sau hiện tại và không vượt hạn chấm.');
        return;
      }
      if (!reasonInput.trim()) {
        toast.error('Bắt buộc phải nhập lý do khi Yêu cầu bổ sung.');
        return;
      }
      if (!skipSupplementConfirm) {
        setConfirmSupplementLimit(limit);
        return;
      }
    }
    if (!usesVersionedRubric && (decision === 'APPROVED' || decision === 'SCORE_ADJUSTED') && finalScoreInput === undefined) {
      toast.error('Cần có điểm được xác định từ căn cứ đã đối chiếu trước khi duyệt.');
      return;
    }
    if ((decision === 'REJECTED' || decision === 'SUPPLEMENT_REQUESTED' || decision === 'SCORE_ADJUSTED') && !reasonInput.trim()) {
      toast.error('Bắt buộc phải nhập lý do khi Từ chối, Sửa điểm hoặc Yêu cầu bổ sung.');
      return;
    }

    setConfirmSupplementLimit(null);
    setIsSubmitting(true);
    try {
      await apiClient.reviewEvidence(evidence.id, {
        decision: decision,
        expectedVersion: evidence.version,
        finalScore: !usesVersionedRubric && (decision === 'APPROVED' || decision === 'SCORE_ADJUSTED') ? finalScoreInput : undefined,
        reason: reasonInput || (decision === 'APPROVED' ? 'Đã đối chiếu khớp minh chứng hợp lệ.' : ''),
        rejectBasis: decision === 'REJECTED' ? rejectBasisInput : undefined,
        missingItem: decision === 'SUPPLEMENT_REQUESTED' ? missingItemInput : undefined,
        supplementDeadline: decision === 'SUPPLEMENT_REQUESTED' && deadlineInput ? new Date(deadlineInput + '+07:00').toISOString() : undefined,
      });

      toast.success(`Đã hoàn tất xử lý hồ sơ: ${decision}`);
      navigate(backTo);
    } catch (err: any) {
      setLoadError(err.response?.data?.message || 'Không lưu được quyết định duyệt.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 pb-28 relative">
      {!canReview && <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">{evidence.permissions?.reviewReason || 'Hồ sơ đã có quyết định, chưa nộp hoặc đã khóa.'}</p>}
      {claimLockMessage && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {claimLockMessage}
        </div>
      )}
      {loadError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{loadError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link className="inline-block text-sm font-semibold text-blue-700" to={`/officer/students/${evidence.studentId}/assessment?termId=${evidence.termId}&returnTo=${encodeURIComponent(backTo)}`}>Xem chi tiết đánh giá →</Link>
        {isClaimedByMe && (
          <button
            type="button"
            onClick={() => void handleReleaseClaim()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Trả lại hàng đợi (Mở khóa)
          </button>
        )}
      </div>
      
      {/* 1. Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link
              to={backTo}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              ← Hàng đợi
            </Link>
            <span className="text-slate-300">/</span>
            <span className="text-xs font-mono text-slate-400">ID: {evidence.id}</span>
            <StatusBadge status={evidence.status} isOfficer={true} />
          </div>

          <h1 className="text-lg font-bold text-slate-900">{evidence.declaredActivityName}</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Sinh viên: <strong className="text-slate-900">{evidence.student?.fullName || 'Chưa cập nhật'}</strong> ({evidence.student?.studentCode || 'N/A'})
            {evidence.student?.class?.name || evidence.student?.class?.code ? ` · Lớp ${evidence.student?.class?.name || evidence.student?.class?.code}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowCriteriaGuideDrawer(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#1d6fc2] font-bold text-xs rounded-xl border border-blue-200 transition shadow-xs"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Tra cứu 16 tiêu chí</span>
          </button>

          {/* Hotkey Guide */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 font-mono">
            <span>Phím tắt:</span>
            <span className="font-bold text-slate-800">[A] Duyệt</span>
            {!usesVersionedRubric && <><span>·</span><span className="font-bold text-slate-800">[S] Sửa điểm</span></>}
            <span>·</span>
            <span className="font-bold text-slate-800">[B] Bổ sung</span>
            <span>·</span>
            <span className="font-bold text-slate-800">[R] Từ chối</span>
          </div>
        </div>
      </div>

      {/* 2. Main Split View Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left Panel: Clean Document Viewer (Col 6) */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
          
          {/* Viewer Toolbar */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Minh chứng gốc tải lên
            </span>

            <div className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(0.7, +(z - 0.2).toFixed(1)))}
                className="px-2 py-1 text-slate-600 hover:bg-slate-100 rounded transition font-mono"
              >
                -
              </button>
              <span className="text-[11px] font-mono px-1 text-slate-500">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(2.5, +(z + 0.2).toFixed(1)))}
                className="px-2 py-1 text-slate-600 hover:bg-slate-100 rounded transition font-mono"
              >
                +
              </button>
              <div className="w-px h-3 bg-slate-200 mx-1" />
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="px-2 py-1 text-slate-600 hover:bg-slate-100 rounded transition text-xs font-medium"
              >
                Xoay 90°
              </button>
              <button
                type="button"
                onClick={() => setHighContrast(!highContrast)}
                className={`px-2 py-1 rounded transition text-xs font-medium ${
                  highContrast ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Mộc đỏ
              </button>
              <button
                type="button"
                onClick={() => setShowBoxes(!showBoxes)}
                className={`px-2 py-1 rounded transition text-xs font-medium ${
                  showBoxes ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Khung OCR
              </button>
            </div>
          </div>

          {/* Interactive Document Stage */}
          <div className="relative border border-slate-200 rounded-xl overflow-hidden bg-slate-50 min-h-[460px] flex items-center justify-center p-2 select-none">
            <div 
              className="relative transition-transform duration-200 origin-center max-w-full"
              style={{
                transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                filter: highContrast ? 'contrast(160%) saturate(140%)' : 'none',
              }}
            >
              {(() => {
                const primaryFile = evidence.files?.[0];
                const isSigned = primaryFile?.fileUrl && primaryFile?.signedUrlAvailable !== false && !primaryFile?.fileUrl.startsWith('evidence/');
                if (isSigned) {
                  return (
                    <img
                      src={primaryFile.fileUrl}
                      alt="Minh chứng"
                      className="max-h-[500px] w-auto object-contain rounded shadow-md block"
                    />
                  );
                }
                if (primaryFile?.fileUrl) {
                  return (
                    <div className="p-8 text-center space-y-3">
                      <p className="text-xs font-semibold text-amber-800">
                        Tệp đã được lưu an toàn nhưng chưa có liên kết xem tạm thời.
                      </p>
                      <button
                        type="button"
                        onClick={fetchEvidence}
                        className="px-3 py-1.5 rounded-lg bg-sky-50 text-sky-700 font-semibold text-xs hover:bg-sky-100 transition inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Thử tải lại</span>
                      </button>
                    </div>
                  );
                }
                return (
                  <div className="p-8 text-center text-xs text-slate-400">
                    Hồ sơ này không có tệp ảnh minh chứng đính kèm.
                  </div>
                );
              })()}

              {/* Bounding Boxes Layer */}
              {showBoxes && boundingBoxes.map((box) => {
                const isHovered = hoveredField === box.field;
                const isSelected = selectedBox?.id === box.id;

                return (
                  <div
                    key={box.id}
                    onClick={() => setSelectedBox(box)}
                    onMouseEnter={() => setHoveredField(box.field)}
                    onMouseLeave={() => setHoveredField(null)}
                    style={{
                      top: `${box.top}%`,
                      left: `${box.left}%`,
                      width: `${box.width}%`,
                      height: `${box.height}%`,
                    }}
                    className={`absolute cursor-pointer transition-all duration-150 rounded border-2 ${
                      isHovered || isSelected
                        ? 'border-sky-500 bg-sky-500/20 ring-2 ring-sky-300 z-20'
                        : 'border-emerald-500/70 bg-emerald-500/10 hover:border-sky-500 z-10'
                    }`}
                  >
                    <span className="absolute -top-4 left-0 bg-slate-900 text-white text-[9px] font-mono px-1 rounded pointer-events-none whitespace-nowrap">
                      {box.label} ({Math.round(box.confidence * 100)}%)
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Quick Box Inspector */}
            {selectedBox && (
              <div className="absolute bottom-3 left-3 right-3 bg-white border border-slate-200 rounded-lg p-3 shadow-lg flex items-center justify-between text-xs">
                <div>
                  <span className="text-[10px] text-slate-400 block font-mono">{selectedBox.label}:</span>
                  <strong className="text-slate-900 font-semibold">{selectedBox.value}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    Độ tin cậy: {Math.round(selectedBox.confidence * 100)}%
                  </span>
                  <button 
                    onClick={() => setSelectedBox(null)}
                    className="text-slate-400 hover:text-slate-700 text-xs px-1"
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border bg-slate-50 p-3 text-xs text-slate-600">{evidence.anomalyFlags?.length ? evidence.anomalyFlags.map(flag => <p key={flag.id}>{flag.description}</p>) : 'Chưa ghi nhận cảnh báo bất thường. Đây không phải kết luận ảnh không bị chỉnh sửa.'}</div>

        </div>

        {/* Right Panel: Analysis, Verification & Decision (Col 6) */}
        <div className="lg:col-span-6 space-y-4">

          {evidence.aiMode === 'ASSIST' && (evidence.aiProcessingJobs?.[0]?.pipelineRuns?.[0]?.output || evidence.aiProcessingJobs?.[0]?.error) && (() => {
            const latestJob = evidence.aiProcessingJobs?.[0];
            const output = latestJob?.pipelineRuns?.[0]?.output;
            return <AiResultPanel mode={evidence.aiMode} result={{
              kind: 'pipeline',
              score: output?.score ?? output?.confidenceScore ?? output?.aiConfidenceScore ?? null,
              checkerResults: output?.checkerResults ?? [],
              scoreBreakdown: output?.scoreBreakdown ?? [],
              decisionReason: output?.decisionReason,
              error: latestJob?.error,
            }} />;
          })()}
          
          {/* Section 1: OCR Cross-check */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                1. Trích xuất OCR & Đối chiếu trường
              </span>
              {ocr?.confidenceScore != null ? <ConfidenceBar score={ocr.confidenceScore} isOfficer={true} /> : <span className="text-[11px] text-slate-500">Chưa có dữ liệu độ tin cậy OCR</span>}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div 
                onMouseEnter={() => setHoveredField('name')}
                onMouseLeave={() => setHoveredField(null)}
                className={`p-2.5 rounded-xl border transition cursor-pointer ${
                  hoveredField === 'name' 
                    ? 'bg-sky-50 border-sky-400' 
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span className="text-slate-400 text-[10px] block">Họ tên trên chứng nhận</span>
                <span className="font-bold text-slate-900 block">{ocr?.studentNameExtracted || evidence.student?.fullName || 'Chưa trích xuất'}</span>
              </div>

              <div 
                onMouseEnter={() => setHoveredField('code')}
                onMouseLeave={() => setHoveredField(null)}
                className={`p-2.5 rounded-xl border transition cursor-pointer ${
                  hoveredField === 'code' 
                    ? 'bg-sky-50 border-sky-400' 
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span className="text-slate-400 text-[10px] block">MSSV trích xuất</span>
                <span className={`font-bold block ${ocr?.extractedFieldsJson?.codeMismatch ? 'text-red-700' : 'text-slate-900'}`}>{ocr?.studentCodeExtracted || 'Chưa trích xuất'}{ocr?.extractedFieldsJson?.codeMismatch ? ' · KHÔNG KHỚP MSSV HỒ SƠ' : ''}</span>
              </div>

              <div 
                onMouseEnter={() => setHoveredField('activity')}
                onMouseLeave={() => setHoveredField(null)}
                className={`p-2.5 rounded-xl border transition cursor-pointer ${
                  hoveredField === 'activity' 
                    ? 'bg-sky-50 border-sky-400' 
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span className="text-slate-400 text-[10px] block">Hoạt động trích xuất</span>
                <span className="font-semibold text-slate-800 line-clamp-1">
                  {ocr?.activityNameExtracted || evidence.declaredActivityName}
                </span>
              </div>

              <div 
                onMouseEnter={() => setHoveredField('organizer')}
                onMouseLeave={() => setHoveredField(null)}
                className={`p-2.5 rounded-xl border transition cursor-pointer ${
                  hoveredField === 'organizer' 
                    ? 'bg-sky-50 border-sky-400' 
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span className="text-slate-400 text-[10px] block">Đơn vị tổ chức</span>
                <span className="font-semibold text-slate-800 line-clamp-1">
                  {ocr?.organizerExtracted || 'Chưa có dữ liệu trích xuất'}
                </span>
              </div>
            </div>
          </div>

          {/* Section 2: Verification Checklist */}
          <TwoQuestionsVerification
            activityExists={verif ? verif.activityExistsVerified : null}
            studentParticipation={verif ? verif.studentParticipationVerified : null}
            sourceDesc={verif?.sourceDescription || 'Chưa có thông tin đối chứng độc lập'}
          />

          {verif ? <VerificationBadge level={verif.verificationLevel} isOfficer={true} /> : <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">Chưa có kết quả xác minh độc lập cho hồ sơ này.</div>}

          {/* O04: Recorded Sources */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Nguồn chứng cứ đã ghi nhận ({savedSources.length})
              </span>
              <button
                type="button"
                disabled={!canReview || isSubmitting}
                onClick={() => setShowAddSourceDrawer(true)}
                className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition"
              >
                + Thêm nguồn xác minh
              </button>
            </div>

            <div className="space-y-1.5 text-xs">
              {savedSources.map((s) => (
                <div key={s.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-900 block">{s.name}</span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      Cấp L{s.level} · {s.confirmedActivity && s.confirmedStudent ? 'Khớp cả 2 câu hỏi' : 'Khớp 1 phần'}
                    </span>
                  </div>
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noreferrer" className="text-sky-600 hover:underline text-[11px] font-medium">
                      Tra cứu trực tuyến →
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Section 3: Rule Engine Flow */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                3. Đề xuất AI & Khống chế Trần Quy chế
              </span>
              <span className="text-[10px] font-mono text-slate-500">Rubric kỳ đang chọn</span>
            </div>

            <div className="flex items-center justify-between text-xs font-medium p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <div>
                <span className="text-slate-400 block text-[10px]">AI Đề xuất</span>
                <strong className="text-slate-900 text-sm">{ai?.suggestedScore ?? 'Chưa có đề xuất'}{ai?.suggestedScore != null ? ' đ' : ''}</strong>
              </div>
              <div>
                <span className="text-slate-400 block text-[10px]">Tiêu chí liên kết / điểm tối đa</span>
                <strong className="text-slate-700 text-sm">{evidence.criterionAssessment?.criterion?.code || ai?.criterion?.code || 'Chưa gắn tiêu chí'} · {evidence.criterionAssessment?.criterion?.maxScore ?? ai?.criterion?.maxScore ?? '—'} đ</strong>
              </div>
            </div>

            {(() => {
              const mismatchFlag = (evidence.anomalyFlags || []).find(
                (f: any) => typeof f?.description === 'string' && f.description.includes('[AI_CRITERION_MISMATCH]'),
              );
              const runMismatch = (evidence.aiProcessingJobs?.[0]?.pipelineRuns?.[0]?.output as any)?.criterionMismatch;
              if (!mismatchFlag && !runMismatch) return null;
              return (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                  <strong className="block font-bold text-amber-900">
                    Cảnh báo AI lệch tiêu chí
                  </strong>
                  <p className="mt-0.5 leading-relaxed">
                    {mismatchFlag?.description?.replace('[AI_CRITERION_MISMATCH] ', '') ||
                      `AI dự đoán minh chứng phù hợp hơn với TC${runMismatch?.predictedCode}${runMismatch?.predictedLabelName ? ` (${runMismatch.predictedLabelName})` : ''} (${Math.round((runMismatch?.confidence || 0) * 100)}%) thay vì TC${runMismatch?.selectedCode} sinh viên chọn.`}
                  </p>
                </div>
              );
            })()}

            <p className="text-[11px] text-slate-600 italic">
              Căn cứ AI: {ai?.reasoning || 'Chưa có kết quả phân tích AI cho hồ sơ này.'}
            </p>
          </div>

          {/* Section 4: Officer decision */}
          <div className="bg-white border-2 border-slate-300 rounded-2xl p-5 shadow-sm space-y-4">

            {/* AI suggestions never submit or approve evidence by themselves. */}
            {ai?.suggestedScore !== undefined && (
              <div className="p-3.5 bg-gradient-to-r from-blue-50/80 to-emerald-50/80 border border-blue-200/90 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                    AI phân tích tham khảo · cần cán bộ xác minh
                  </span>
                  <p className="text-[11px] text-slate-600">
                    Đề xuất điểm: <strong className="text-[#1d6fc2] font-bold">{ai.suggestedScore} điểm</strong>. Đây chưa phải kết quả duyệt hay điểm chính thức.
                  </p>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Quyết định thẩm định thủ công
              </span>
              <span className="text-[11px] text-slate-400">Phím tắt: [A] {usesVersionedRubric ? '' : '[S] '}[B] [R] · [Esc] Hủy</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <button
                type="button"
                disabled={!canReview || isSubmitting}
                onClick={() => setActiveAction('APPROVED')}
                className={`py-2 px-2 text-xs font-bold rounded-xl border transition text-center ${
                  activeAction === 'APPROVED'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {usesVersionedRubric ? 'Xác nhận minh chứng [A]' : 'Duyệt hồ sơ [A]'}
              </button>

              {!usesVersionedRubric && <button
                type="button"
                disabled={!canReview || isSubmitting}
                onClick={() => setActiveAction('SCORE_ADJUSTED')}
                className={`py-2 px-2 text-xs font-bold rounded-xl border transition text-center ${
                  activeAction === 'SCORE_ADJUSTED'
                    ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                    : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Sửa điểm [S]
              </button>}

              <button
                type="button"
                disabled={!canRequestSupplement || isSubmitting}
                onClick={() => setActiveAction('SUPPLEMENT_REQUESTED')}
                className={`py-2 px-2 text-xs font-bold rounded-xl border transition text-center ${
                  activeAction === 'SUPPLEMENT_REQUESTED'
                    ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                    : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Bổ sung [B]
              </button>

              <button
                type="button"
                disabled={!canReview || isSubmitting}
                onClick={() => setActiveAction('REJECTED')}
                className={`py-2 px-2 text-xs font-bold rounded-xl border transition text-center ${
                  activeAction === 'REJECTED'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                    : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Từ chối [R]
              </button>
            </div>

            {/* Action Form Submissions */}
            {activeAction === 'APPROVED' && (() => {
              if (usesVersionedRubric) return <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3 text-xs"><p className="text-sm text-emerald-950">Xác nhận tính hợp lệ của minh chứng. Điểm chính thức được cán bộ chốt riêng tại phiếu đánh giá tiêu chí của sinh viên.</p><button type="button" disabled={!canReview || isSubmitting} onClick={() => handleDecisionSubmit('APPROVED')} className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm transition">Xác nhận minh chứng hợp lệ</button></div>;
              const appliedCriterion = evidence?.criterion || evidence?.aiSuggestions?.[0]?.criterion;
              const maxLimit = appliedCriterion?.maxScore ?? 0;
              return (
                <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-3 text-xs">
                  {/* Cap Tracker Widget */}
                  {appliedCriterion && (
                    <div className="p-2.5 bg-white/90 border border-emerald-200 rounded-lg space-y-1">
                      <div className="flex items-center justify-between text-emerald-950 font-bold">
                        <span className="truncate pr-2">Mục áp dụng: {appliedCriterion.name}</span>
                        <span className="shrink-0 bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded text-[11px] border border-emerald-300">
                          Trần tối đa: {maxLimit}đ
                        </span>
                      </div>
                      {finalScoreInput !== undefined && finalScoreInput > maxLimit && (
                        <p className="text-[11px] text-amber-700 font-bold pt-0.5">
                          Cảnh báo: Điểm duyệt ({finalScoreInput}đ) vượt mức trần tối đa quy định ({maxLimit}đ)!
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-emerald-950">Điểm phê duyệt chính thức:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.5"
                        max={maxLimit}
                        value={finalScoreInput}
                        onChange={(e) => setFinalScoreInput(e.target.value === '' ? undefined : parseFloat(e.target.value))}
                        className="w-24 p-1.5 border border-emerald-300 rounded font-bold text-center bg-white text-emerald-900 text-sm"
                      />
                      <span className="font-bold text-emerald-900">điểm</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSubmitting || finalScoreInput === undefined || finalScoreInput > maxLimit}
                    onClick={() => handleDecisionSubmit('APPROVED')}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm transition"
                  >
                    Xác nhận Duyệt hồ sơ & Ghi điểm
                  </button>
                </div>
              );
            })()}

            {activeAction === 'SCORE_ADJUSTED' && (() => {
              const appliedCriterion = evidence?.criterion || evidence?.aiSuggestions?.[0]?.criterion;
              const maxLimit = appliedCriterion?.maxScore ?? 0;
              return (
                <div className="p-4 bg-sky-50/70 border border-sky-200 rounded-xl space-y-3 text-xs">
                  {/* Cap Tracker Widget */}
                  {appliedCriterion && (
                    <div className="p-2.5 bg-white/90 border border-sky-200 rounded-lg space-y-1">
                      <div className="flex items-center justify-between text-sky-950 font-bold">
                        <span className="truncate pr-2">Mục áp dụng: {appliedCriterion.name}</span>
                        <span className="shrink-0 bg-sky-100 text-sky-800 px-2 py-0.5 rounded text-[11px] border border-sky-300">
                          Trần tối đa: {maxLimit}đ
                        </span>
                      </div>
                      {finalScoreInput !== undefined && finalScoreInput > maxLimit && (
                        <p className="text-[11px] text-amber-700 font-bold pt-0.5">
                          Cảnh báo: Điểm sửa ({finalScoreInput}đ) vượt mức trần tối đa ({maxLimit}đ)!
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-950">Điểm điều chỉnh mới:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.5"
                        max={maxLimit}
                        value={finalScoreInput}
                        onChange={(e) => setFinalScoreInput(e.target.value === '' ? undefined : parseFloat(e.target.value))}
                        className="w-24 p-1.5 border border-sky-300 rounded font-bold text-center bg-white text-sky-900 text-sm"
                      />
                      <span className="font-bold text-sky-900">điểm</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-sky-950 mb-1">
                      Lý do điều chỉnh điểm:
                    </label>
                    <textarea
                      rows={2}
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                      placeholder="VD: Điều chỉnh về mức 3.0đ do đạt giải khuyến khích theo Điều 5."
                      className="w-full p-2 border border-sky-300 rounded-xl bg-white"
                      required
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!canReview || isSubmitting}
                    onClick={() => handleDecisionSubmit('SCORE_ADJUSTED')}
                    className="w-full py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-xl shadow-sm transition"
                  >
                    Lưu điểm điều chỉnh
                  </button>
                </div>
              );
            })()}

            {activeAction === 'SUPPLEMENT_REQUESTED' && (
              <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-xl space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-amber-950 mb-1">
                    Giấy tờ cần bổ sung cụ thể:
                  </label>
                  <input
                    type="text"
                    value={missingItemInput}
                    onChange={(e) => setMissingItemInput(e.target.value)}
                    placeholder="VD: Ảnh chụp thẻ đeo đại biểu hoặc Email xác nhận của BTC..."
                    className="w-full p-2 border border-amber-300 rounded-xl bg-white"
                    required
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-950">Hạn bổ sung (giờ Việt Nam). Để trống dùng hạn chấm {evidence.permissions?.reviewDeadline && new Date(evidence.permissions.reviewDeadline).toLocaleString('vi-VN', { timeZone:'Asia/Ho_Chi_Minh' })}</span>
                  <input
                    type="datetime-local"
                    value={deadlineInput}
                    onChange={(e) => setDeadlineInput(e.target.value)}
                    className="p-1.5 border border-amber-300 rounded-xl bg-white font-semibold text-amber-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-950 mb-1">Lý do yêu cầu:</label>
                  <textarea
                    rows={2}
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    placeholder="VD: Ảnh giấy chứng nhận bị mờ con dấu, cần thẻ đeo đối chiếu."
                    className="w-full p-2 border border-amber-300 rounded-xl bg-white"
                    required
                  />
                </div>
                <button
                  type="button"
                  disabled={!canRequestSupplement || isSubmitting}
                  onClick={() => handleDecisionSubmit('SUPPLEMENT_REQUESTED')}
                  className="w-full py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl shadow-sm transition"
                >
                  Gửi yêu cầu bổ sung cho Sinh viên
                </button>
              </div>
            )}

            {activeAction === 'REJECTED' && (
              <div className="p-4 bg-rose-50/70 border border-rose-200 rounded-xl space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-rose-950 mb-1">
                    Căn cứ từ chối:
                  </label>
                  <div className="relative">
                    <select
                      value={rejectBasisInput}
                      onChange={(e) => setRejectBasisInput(e.target.value)}
                      className="h-9 w-full appearance-none pl-3 pr-8 border border-rose-300 rounded-xl bg-white font-semibold text-rose-900 focus:outline-none focus:border-rose-500 cursor-pointer"
                    >
                      <option value="REJECT_BASIS_UNVERIFIED">Không tìm thấy thông tin xác minh sau đối chiếu</option>
                      <option value="REJECT_BASIS_INCONSISTENT">Phát hiện mâu thuẫn họ tên / MSSV / thời gian</option>
                      <option value="REJECT_BASIS_OUT_OF_TERM">Hoạt động diễn ra ngoài khung thời gian của kỳ</option>
                      <option value="REJECT_BASIS_DUPLICATE">Minh chứng đã được nộp và tính điểm ở tiêu chí khác</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-rose-500" />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-rose-950">
                      Giải thích lý do cụ thể gửi sinh viên:
                    </label>
                    <span className="text-[10px] text-rose-700">Chọn mẫu nhanh bên dưới:</span>
                  </div>

                  {/* 1-click Quick Rejection Reasons */}
                  <div className="flex flex-wrap gap-1.5 pb-2">
                    {[
                      'Minh chứng mờ/không thể đọc rõ nội dung và con dấu xác nhận.',
                      'Thời gian hoạt động không nằm trong phạm vi học kỳ đánh giá.',
                      'Họ tên hoặc MSSV trên minh chứng không trùng khớp với hồ sơ.',
                      'Sai mục tiêu chí đánh giá quy định theo thang điểm 16 mục.',
                      'Trùng lặp với minh chứng đã được cộng điểm trước đó.',
                    ].map((tpl, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setReasonInput(tpl)}
                        className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white text-rose-800 hover:bg-rose-100 border border-rose-200 transition cursor-pointer shadow-2xs"
                      >
                        + {tpl.slice(0, 30)}...
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={2}
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                    placeholder="Nêu rõ lý do từ chối để sinh viên nắm rõ căn cứ quy chế..."
                    className="w-full p-2 border border-rose-300 rounded-xl bg-white"
                    required
                  />
                </div>

                <button
                  type="button"
                  disabled={!canReview || isSubmitting}
                  onClick={() => handleDecisionSubmit('REJECTED')}
                  className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl shadow-sm transition"
                >
                  Xác nhận Từ chối hồ sơ
                </button>
              </div>
            )}
          </div>

        </div>

      </div>

      {/* Modal xác nhận Yêu cầu bổ sung */}
      {confirmSupplementLimit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Xác nhận yêu cầu bổ sung minh chứng</h3>
              <button type="button" onClick={() => setConfirmSupplementLimit(null)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-slate-600 leading-relaxed">
              <p>
                Yêu cầu sinh viên bổ sung riêng minh chứng <strong className="text-slate-900">“{evidence?.declaredActivityName || 'Chưa đặt tên'}”</strong> đến{' '}
                <strong className="text-amber-800">{confirmSupplementLimit.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</strong>.
              </p>
              <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-amber-900">
                Phiếu tự đánh giá của sinh viên vẫn giữ nguyên trạng thái khóa chỉnh sửa; sinh viên chỉ bổ sung tệp/mô tả cho riêng minh chứng này.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setConfirmSupplementLimit(null)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleDecisionSubmit('SUPPLEMENT_REQUESTED', true)}
                className="rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? 'Đang gửi…' : 'Xác nhận gửi yêu cầu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Bottom Quick Bar */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-white border border-slate-300 text-slate-900 px-5 py-2.5 rounded-full shadow-xl flex items-center gap-3 text-xs">
        <span className="text-slate-400 font-medium hidden sm:inline">Phê duyệt:</span>
        <button
          disabled={!canReview || isSubmitting}
                onClick={() => setActiveAction('APPROVED')}
          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-full transition"
        >
          [A] Xác nhận minh chứng
        </button>
        {!usesVersionedRubric && <button
          disabled={!canReview || isSubmitting}
                onClick={() => setActiveAction('SCORE_ADJUSTED')}
          className="px-3 py-1 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-full transition"
        >
          [S] Sửa điểm
        </button>}
        <button
          disabled={!canRequestSupplement || isSubmitting}
                onClick={() => setActiveAction('SUPPLEMENT_REQUESTED')}
          className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-full transition"
        >
          [B] Bổ sung
        </button>
        <button
          disabled={!canReview || isSubmitting}
                onClick={() => setActiveAction('REJECTED')}
          className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-full transition"
        >
          [R] Từ chối
        </button>
      </div>

      {/* O04: Drawer Thêm nguồn xác minh ngoài trường */}
      {showAddSourceDrawer && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  Thêm Nguồn Xác Minh Ngoài Trường (O04)
                </h3>
                <span className="text-[11px] text-slate-500">
                  Ghi nhận căn cứ chứng minh độc lập cho hoạt động
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setShowAddSourceDrawer(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                ✕
              </button>
            </div>

            {/* Level selection */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-2">
                Chọn cấp độ chứng cứ:
              </label>
              <div className="grid grid-cols-4 gap-2 text-xs">
                {[
                  { lvl: 1 as const, label: 'L1: Cổng dữ liệu / QR' },
                  { lvl: 2 as const, label: 'L2: Công văn / Thư BTC' },
                  { lvl: 3 as const, label: 'L3: Báo chí / MXH' },
                  { lvl: 4 as const, label: 'L4: Thẩm định riêng' },
                ].map((opt) => (
                  <button
                    key={opt.lvl}
                    type="button"
                    onClick={() => {
                      setO04Level(opt.lvl);
                      if (opt.lvl === 4) setO04ConfirmStudent(false);
                      else setO04ConfirmStudent(true);
                    }}
                    className={`p-2.5 rounded-xl border text-center transition ${
                      o04Level === opt.lvl
                        ? 'bg-slate-900 text-white font-bold'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs">{opt.label}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Two independent question checkboxes */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-slate-800 font-medium">
                <input
                  type="checkbox"
                  checked={o04ConfirmActivity}
                  onChange={(e) => setO04ConfirmActivity(e.target.checked)}
                  className="rounded text-slate-900 focus:ring-slate-900 w-4 h-4"
                />
                <span>1. Nguồn xác nhận: <strong>Hoạt động có diễn ra trong thực tế</strong></span>
              </label>
              <label className={`flex items-center gap-2 text-slate-800 font-medium ${o04Level === 4 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
                <input
                  type="checkbox"
                  disabled={o04Level === 4}
                  checked={o04ConfirmStudent}
                  onChange={(e) => setO04ConfirmStudent(e.target.checked)}
                  className="rounded text-slate-900 focus:ring-slate-900 w-4 h-4"
                />
                <span>2. Nguồn xác nhận: <strong>Đúng sinh viên này có tham gia</strong></span>
              </label>
            </div>

            {/* Input Details */}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Tên đơn vị / Nguồn tài liệu xác thực <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={o04SourceName}
                  onChange={(e) => setO04SourceName(e.target.value)}
                  placeholder="VD: Cổng thông tin Thành đoàn Đà Nẵng..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Đường dẫn (URL) tra cứu
                </label>
                <input
                  type="url"
                  value={o04SourceUrl}
                  onChange={(e) => setO04SourceUrl(e.target.value)}
                  placeholder="https://thanhdoan.danang.gov.vn/tra-cuu"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Ghi chú trích lục
                </label>
                <textarea
                  rows={2}
                  value={o04Note}
                  onChange={(e) => setO04Note(e.target.value)}
                  placeholder="Trích dẫn nội dung xác nhận..."
                  className="w-full p-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>

            {/* Drawer Actions */}
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowAddSourceDrawer(false)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 text-xs font-semibold rounded-xl"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!canReview || isSubmitting}
                onClick={async () => {
                  if (!o04SourceName.trim() || !o04Note.trim()) { setLoadError('Cần nhập tên nguồn và ghi chú căn cứ.'); return; }
                  setIsSubmitting(true); setLoadError('');
                  try {
                    await apiClient.addVerificationSource(evidence.id, { sourceName:o04SourceName, sourceUrl:o04SourceUrl || undefined, note:o04Note, level:o04Level, confirmedActivity:o04ConfirmActivity, confirmedStudent:o04Level === 4 ? false : o04ConfirmStudent });
                    const updated = await apiClient.getEvidenceById(evidence.id);
                    setEvidence(updated);
                    setSavedSources((updated?.verificationResults || []).map(v=>({id:v.id,name:v.sourceDescription,level:v.verificationLevel,confirmedActivity:v.activityExistsVerified,confirmedStudent:v.studentParticipationVerified})));
                    setShowAddSourceDrawer(false); setO04SourceName(''); setO04SourceUrl(''); setO04Note('');
                  } catch(err: any) { setLoadError(err.response?.data?.message || 'Không lưu được nguồn xác minh.'); }
                  finally { setIsSubmitting(false); }
                }}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow"
              >
                Lưu nguồn xác minh
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Criteria Quick Reference Slide-over Drawer */}
      {showCriteriaGuideDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-sky-400" />
                <span className="font-bold text-xs uppercase tracking-wider">
                  Tra cứu quy chế 16 tiêu chí ĐRL
                </span>
              </div>
              <button
                onClick={() => setShowCriteriaGuideDrawer(false)}
                className="p-1 hover:bg-slate-800 rounded transition text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search Box */}
            <div className="p-3 bg-slate-50 border-b border-slate-200">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={criteriaSearch}
                  onChange={(e) => setCriteriaSearch(e.target.value)}
                  placeholder="Tìm theo tên tiêu chí, khung, điểm tối đa..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Criteria List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {(rubric?.categories || []).map(category => ({ cat: category.name + ' (Tối đa ' + category.maxScore + 'đ)', items: category.criteria.map(c => ({ code: 'Mục ' + c.code, name: c.name, max: c.maxScore, docs: c.description })) }))
                .map((group) => ({
                  ...group,
                  items: group.items.filter(
                    (it) =>
                      !criteriaSearch.trim() ||
                      it.name.toLowerCase().includes(criteriaSearch.toLowerCase()) ||
                      it.code.toLowerCase().includes(criteriaSearch.toLowerCase()) ||
                      group.cat.toLowerCase().includes(criteriaSearch.toLowerCase())
                  ),
                }))
                .filter((group) => group.items.length > 0)
                .map((group, gIdx) => (
                  <div key={gIdx} className="space-y-2">
                    <span className="font-bold text-[11px] text-slate-700 uppercase tracking-wider block bg-slate-100 px-2 py-1 rounded">
                      {group.cat}
                    </span>
                    <div className="space-y-2 pl-1">
                      {group.items.map((item, iIdx) => (
                        <div
                          key={iIdx}
                          className="p-2.5 rounded-lg border border-slate-200 bg-white hover:border-sky-300 transition space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-bold text-slate-900 leading-tight">
                              {item.code}: {item.name}
                            </span>
                            <span className="font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded text-[11px] whitespace-nowrap border border-sky-200">
                              +{item.max} đ
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            <strong>Hồ sơ minh chứng:</strong> {item.docs}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>

            {/* Drawer Footer */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 flex justify-between items-center text-xs">
              <span className="text-slate-400 text-[11px]">Quy chế ĐRL ĐH Đà Nẵng</span>
              <button
                onClick={() => setShowCriteriaGuideDrawer(false)}
                className="px-3.5 py-1.5 bg-slate-900 text-white font-semibold rounded-lg hover:bg-slate-800 transition"
              >
                Đóng tra cứu
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
