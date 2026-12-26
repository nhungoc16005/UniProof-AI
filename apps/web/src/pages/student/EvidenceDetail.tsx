import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import { formatEvidenceTypeLabel, formatSearchEngineLabel, resolveSourceTier } from '../../lib/evidenceTypes';
import { Evidence } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Stepper } from '../../components/ui/Stepper';
import { ScoreDisplay } from '../../components/ui/ScoreDisplay';
import { TwoQuestionsVerification, EvidenceGapBox, VerificationBadge } from '../../components/ui/VerificationBadge';
import { ConfidenceBar } from '../../components/ui/ConfidenceBar';
import {
  ArrowLeft,
  Eye,
  Scale,
  AlertCircle,
  Sparkles,
  UploadCloud,
  Globe,
  Search,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';

export const EvidenceDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { terms } = useAuth();

  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [showExplainModal, setShowExplainModal] = useState(false);
  // Supplement Modal states
  const [showSupplementModal, setShowSupplementModal] = useState(false);
  const [supplementFileName, setSupplementFileName] = useState('');
  const [supplementFileUrl, setSupplementFileUrl] = useState('');
  const [supplementNote, setSupplementNote] = useState('');
  const [supplementError, setSupplementError] = useState('');
  const [isSubmittingSupplement, setIsSubmittingSupplement] = useState(false);

  useEffect(() => {
    if (id) {
      setIsLoading(true);
      setActionError('');
      apiClient.getEvidenceById(id).then((data) => {
        setEvidence(data);
        setIsLoading(false);
      }).catch((err: any) => {
        setActionError(err?.response?.data?.message || 'Không tải được chi tiết minh chứng.');
        setIsLoading(false);
      });
    }
  }, [id]);

  // Tự động cập nhật mỗi 3 giây khi AI đang xử lý nền (QUEUED / PROCESSING)
  useEffect(() => {
    if (!id) return;
    const status = evidence?.aiProcessingJobs?.[0]?.status;
    if (status !== 'QUEUED' && status !== 'PROCESSING') return;
    const timer = window.setInterval(() => {
      apiClient.getEvidenceById(id).then((data) => {
        if (data) setEvidence(data);
      }).catch(() => {});
    }, 3000);
    return () => window.clearInterval(timer);
  }, [id, evidence?.aiProcessingJobs?.[0]?.status]);

  if (isLoading) {
    return <div className="p-8 text-center text-xs text-slate-500">Đang tải chi tiết hồ sơ...</div>;
  }

  if (!evidence) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-xs font-semibold text-slate-700">Không tìm thấy hồ sơ minh chứng</p>
        <Link to="/student/evidence" className="text-xs text-sky-600 hover:underline">
          Quay lại danh sách
        </Link>
      </div>
    );
  }

  const ocr = evidence.ocrResults?.[0];
  const verif = evidence.verificationResults?.[0];
  const ai = evidence.aiSuggestions?.[0];
  const aiJob = evidence.aiProcessingJobs?.[0];
  const aiStatus = aiJob?.status === 'QUEUED' || aiJob?.status === 'PROCESSING'
    ? 'Đang xử lý'
    : aiJob?.status === 'COMPLETED' && ai
      ? 'Đã có phân tích tham khảo'
      : aiJob?.status === 'UNAVAILABLE' || aiJob?.status === 'FAILED' || aiJob?.status === 'CANCELLED'
        ? 'AI không khả dụng · hồ sơ chờ cán bộ xử lý'
        : 'Chưa chạy phân tích AI';
  const review = evidence.reviews?.[0];

  const handleSupplementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidence) return;
    setSupplementError('');
    setActionError('');
    if (!supplementFileUrl) {
      setSupplementError('Vui lòng chọn tệp tài liệu bổ sung (ảnh hoặc PDF, tối đa 8 MB).');
      return;
    }
    setIsSubmittingSupplement(true);
    try {
      await apiClient.supplementEvidence(evidence.id, { fileData: supplementFileUrl, fileName: supplementFileName, fileType: supplementFileUrl.match(/^data:([^;]+)/)?.[1] || 'image/jpeg', explanation: supplementNote || undefined });
      const updated = await apiClient.getEvidenceById(evidence.id);
      setEvidence(updated);
      setShowSupplementModal(false);
      setSupplementFileName('');
      setSupplementFileUrl('');
      setSupplementNote('');
      setActionNotice('Đã gửi bổ sung minh chứng thành công. Hồ sơ đã được chuyển lại cho Cán bộ Khoa xem xét.');
    } catch (err: any) {
      setSupplementError('Không thể nộp bổ sung: ' + (err.response?.data?.message || err.message));
    } finally {
      setIsSubmittingSupplement(false);
    }
  };

  return (
    <div className="space-y-6">
      
      {/* 1. Header Navigation */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Link
            to="/student/evidence"
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition"
            title="Quay lại"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-slate-900">{evidence.declaredActivityName}</h1>
              <StatusBadge status={evidence.status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Mã hồ sơ: <span className="font-mono text-slate-700">{evidence.id}</span> · Nộp lúc: {new Date(evidence.submittedAt).toLocaleString('vi-VN')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {evidence.status === 'NEEDS_SUPPLEMENT' && (
            <button
              disabled={!evidence.permissions?.canSupplement} onClick={() => setShowSupplementModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-sm transition"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Bổ sung minh chứng</span>
            </button>
          )}

          {evidence.permissions?.canAppeal && evidence.criterionAssessmentId ? (
            <Link className="inline-flex items-center gap-2 text-sm text-purple-700"
              to={'/student/appeals?' + new URLSearchParams({termId: evidence.termId, assessmentId: evidence.criterionAssessmentId})}>
              <Scale className="w-4 h-4" /> Phúc khảo điểm
            </Link>
          ) : <span className="text-xs text-slate-500">{evidence.permissions?.appealReason}</span>}
        </div>
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {actionError}
        </div>
      )}
      {actionNotice && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {actionNotice}
        </div>
      )}

      {/* Banner cảnh báo nếu cần bổ sung hồ sơ */}
      {evidence.status === 'NEEDS_SUPPLEMENT' && (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong className="block font-bold text-sm">Hạn bổ sung · {evidence.supplementDeadline && new Date(evidence.supplementDeadline).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})} {!evidence.permissions?.canSupplement && '· Đã khóa'}</strong>
              <p className="mt-0.5 text-amber-800">
                {review?.reason || 'Vui lòng bổ sung bản chụp/scan rõ nét có dấu mộc đỏ hoặc giấy xác nhận hợp lệ.'}
              </p>
            </div>
          </div>
          <button
            disabled={!evidence.permissions?.canSupplement} onClick={() => setShowSupplementModal(true)}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg shadow-sm text-xs shrink-0 transition"
          >
            Bổ sung ngay
          </button>
        </div>
      )}

      {/* 2. Tiến trình xử lý minh chứng */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Tiến trình xử lý minh chứng
          </div>
          {evidence.status === 'DRAFT' && Boolean(ocr || ai) && (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
              Đã quét AI & OCR · Chờ nộp phiếu để Cán bộ Khoa duyệt
            </span>
          )}
        </div>
        <Stepper currentStatus={evidence.status} hasAiPrecheck={Boolean(ocr || ai)} />
      </div>

      {(aiJob || ai) && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700">
          <strong>Phân tích hỗ trợ:</strong> {aiStatus}. Điểm chính thức luôn do Cán bộ Khoa xác nhận.
        </div>
      )}

      {/* 3. Main Split View: Left = File Document, Right = Verification & Extraction */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Image / Document Viewer (45%) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Minh chứng gốc tải lên
              </span>
              <span className="text-[11px] text-slate-500 font-medium">{evidence.files.length} tệp</span>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-900/5 aspect-[4/3] flex items-center justify-center relative group">
              {evidence.files[0]?.fileUrl && evidence.files[0]?.signedUrlAvailable !== false && !evidence.files[0]?.fileUrl.startsWith('evidence/') ? (
                evidence.files[0].fileType === 'application/pdf' || /\.pdf(\?|$)/i.test(evidence.files[0].fileName || '') ? (
                  <div className="text-center p-6 space-y-3">
                    <p className="text-xs font-semibold text-slate-700">{evidence.files[0].fileName || 'Tệp minh chứng PDF'}</p>
                    <a
                      href={evidence.files[0].fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Mở tệp PDF</span>
                    </a>
                  </div>
                ) : (
                  <>
                    <img
                      src={evidence.files[0].fileUrl}
                      alt={evidence.files[0].fileName || 'Minh chứng'}
                      className="w-full h-full object-contain"
                    />
                    <a
                      href={evidence.files[0].fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="absolute bottom-3 right-3 px-2.5 py-1.5 bg-slate-900/80 hover:bg-slate-900 text-white text-[11px] font-semibold rounded-md shadow backdrop-blur transition flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Xem ảnh kích thước thật</span>
                    </a>
                  </>
                )
              ) : evidence.files[0]?.fileUrl ? (
                <div className="text-center p-6 text-slate-600 text-xs space-y-2">
                  <p className="font-semibold text-amber-800">Tệp đã được lưu an toàn nhưng liên kết xem tạm thời chưa sẵn sàng.</p>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 font-semibold hover:bg-blue-100 transition"
                  >
                    Tải lại trang
                  </button>
                </div>
              ) : (
                <div className="text-center p-6 text-slate-400 text-xs">
                  Hồ sơ chưa đính kèm tệp minh chứng
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-600 space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Tên tệp:</span>
              <span className="font-semibold text-slate-800 truncate">{evidence.files[0]?.fileName || 'Chưa có tệp'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">Định dạng & dung lượng:</span>
              <span className="font-semibold text-slate-800">{evidence.files[0]?.fileType || '—'}{evidence.files[0]?.fileSize ? ` · ${(evidence.files[0].fileSize / (1024 * 1024)).toFixed(2)} MB` : ''}</span>
            </div>
          </div>
        </div>

        {/* Right Column: AI Extraction & Verification Results (55%) */}
        <div className="lg:col-span-7 space-y-5">
          
          {/* Block Điểm số (Nguyên tắc 2: Tách biệt điểm đề xuất vs chính thức) */}
          <ScoreDisplay
            score={review?.finalScore}
            maxScore={evidence.criterion?.maxScore || evidence.criterionAssessment?.criterion?.maxScore || 0}
            isOfficial={evidence.status === 'APPROVED' && review?.finalScore != null}
            proposedScore={ai?.suggestedScore}
            approvedBy={review?.reviewer?.fullName}
            approvedDate={review ? new Date(review.createdAt).toLocaleDateString('vi-VN') : undefined}
            onExplainClick={() => setShowExplainModal(true)}
          />

          {/* Cảnh báo sai học kỳ (nếu ngày minh chứng nằm ngoài thời gian học kỳ) */}
          {(() => {
            const evTerm = terms.find((t) => t.id === evidence.termId) || null;
            const docDate = ocr?.dateExtracted || evidence.participationDate || null;
            if (!docDate || !evTerm?.startDate || !evTerm?.endDate) return null;
            const d = new Date(docDate).getTime();
            const s = new Date(evTerm.startDate).getTime();
            const e = new Date(evTerm.endDate).getTime();
            if (!Number.isFinite(d) || !Number.isFinite(s) || !Number.isFinite(e) || (d >= s && d <= e)) return null;
            return (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 flex items-start gap-2.5 shadow-sm">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-rose-800 uppercase tracking-wide text-[11px]">
                    Ngày minh chứng không thuộc học kỳ đang xét
                  </div>
                  <p className="leading-relaxed">
                    Ngày trên minh chứng ({new Date(docDate).toLocaleDateString('vi-VN')}) nằm ngoài khoảng thời gian của {evTerm.name} ({new Date(evTerm.startDate).toLocaleDateString('vi-VN')} – {new Date(evTerm.endDate).toLocaleDateString('vi-VN')}). Cán bộ Khoa sẽ đối chiếu khi thẩm định.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Block Xác minh 2 câu hỏi độc lập (Nguyên tắc 3) */}
          <TwoQuestionsVerification
            activityExists={verif ? verif.activityExistsVerified : null}
            studentParticipation={verif ? verif.studentParticipationVerified : null}
            sourceDesc={verif?.sourceDescription}
          />

          {/* Đối chiếu nguồn công khai (chỉ thông tin công khai an toàn cho SV) */}
          {(() => {
            const webVerif = (ocr?.extractedFieldsJson as any)?.webVerification || null;
            const queryText = (webVerif?.queryUsed || ocr?.activityNameExtracted || evidence.declaredActivityName || '').trim();
            if (!webVerif && !queryText) return null;
            const tierInfo = resolveSourceTier(webVerif);
            const engineLabel = formatSearchEngineLabel(webVerif?.searchEngine);
            return (
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-sky-600" />
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                      Kết quả đối chiếu nguồn công khai
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {engineLabel && (
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {engineLabel}
                      </span>
                    )}
                    {tierInfo && !webVerif?.yearMismatch && !webVerif?.yearUnverified && (
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tierInfo.cls}`}>
                        {tierInfo.label}
                      </span>
                    )}
                  </div>
                </div>
                {webVerif?.articleUrl ? (
                  <div className={`rounded-lg border p-3 text-xs space-y-1 ${webVerif.yearMismatch ? 'border-rose-300 bg-rose-50/70' : webVerif.yearUnverified ? 'border-amber-300 bg-amber-50/70' : 'border-emerald-200 bg-emerald-50/60'}`}>
                    <a href={webVerif.articleUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-sky-800 hover:underline break-all">
                      <span>{webVerif.articleTitle || webVerif.articleUrl}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    {webVerif.warning && <p className="text-[11px] text-amber-900">{webVerif.warning}</p>}
                  </div>
                ) : webVerif?.searched ? (
                  <p className="text-xs text-slate-600">Chưa tìm thấy bài viết công khai khớp trực tiếp; Cán bộ Khoa sẽ đối chiếu theo bản gốc và danh sách tham gia.</p>
                ) : null}
                {queryText && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                    <span className="truncate max-w-[260px]" title={queryText}>
                      Từ khóa: <strong className="text-slate-800">{queryText}</strong>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <a href={`https://duckduckgo.com/?q=${encodeURIComponent(queryText)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100">
                        <Search className="w-3 h-3" />
                        <span>Tra cứu DuckDuckGo</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <a href={`https://www.google.com/search?q=${encodeURIComponent(queryText)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-100">
                        <Search className="w-3 h-3" />
                        <span>Tra cứu Google</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Evidence Gap (Còn thiếu gì?) */}
          {verif?.evidenceGap && evidence.permissions?.canSupplement && (
            <EvidenceGapBox
              gap={verif.evidenceGap}
              onSupplementClick={() => navigate(`/student/evidence/${evidence.id}/supplement`)}
            />
          )}

          {/* Thông tin hồ sơ đã khai báo */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Thông tin hồ sơ đã khai báo
              </span>
              {verif && <VerificationBadge level={verif.verificationLevel} isOfficer={false} />}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block font-medium">Hoạt động / Thành tích</span>
                <span className="text-slate-900 font-semibold">{evidence.declaredActivityName || '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Tiêu chí áp dụng</span>
                <span className="text-slate-900 font-semibold">
                  {evidence.criterionAssessment?.criterion
                    ? `TC${evidence.criterionAssessment.criterion.code} — ${evidence.criterionAssessment.criterion.name}`
                    : evidence.criterion?.name || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Ngày tham gia / cấp</span>
                <span className="text-slate-900 font-semibold">
                  {evidence.participationDate ? new Date(evidence.participationDate).toLocaleDateString('vi-VN') : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Loại minh chứng</span>
                <span className="text-slate-900 font-semibold">{formatEvidenceTypeLabel(evidence.evidenceType)}</span>
              </div>
              {evidence.description && (
                <div className="sm:col-span-2">
                  <span className="text-slate-400 block font-medium">Mô tả / Căn cứ</span>
                  <p className="mt-0.5 text-slate-700 whitespace-pre-line">{evidence.description}</p>
                </div>
              )}
            </div>
          </div>

          {/* Thông tin OCR đọc được từ tài liệu (chỉ hiện khi có dữ liệu OCR) */}
          {ocr && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Dữ liệu trích xuất tự động (OCR)
                  </span>
                  <ConfidenceBar score={ocr.confidenceScore ?? 0} isOfficer={false} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-400 block font-medium">Họ tên sinh viên</span>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="text-slate-900 font-bold">{ocr.studentNameExtracted || '—'}</span>
                    {typeof (ocr.extractedFieldsJson as any)?.nameMatchRatio === 'number' && (() => {
                      const ratio = Math.round((ocr.extractedFieldsJson as any).nameMatchRatio);
                      return (
                        <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ratio >= 75 ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : ratio >= 40 ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
                          Khớp {ratio}%
                        </span>
                      );
                    })()}
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Mã số sinh viên (MSSV)</span>
                  <span className="text-slate-900 font-semibold">{ocr.studentCodeExtracted || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Hoạt động trích xuất</span>
                  <span className="text-slate-900 font-semibold">{ocr.activityNameExtracted || 'Chưa nhận diện được'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Đơn vị tổ chức</span>
                  <span className="text-slate-900 font-semibold">{ocr.organizerExtracted || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Ngày ghi trên chứng nhận</span>
                  <span className="text-slate-900 font-semibold">{ocr.dateExtracted || 'Chưa đọc được'}</span>
                </div>
                {ocr.extractedFieldsJson?.documentMarks && (
                  <div>
                    <span className="text-slate-400 block font-medium">Dấu đỏ / Chữ ký</span>
                    <span className="text-slate-900 font-semibold">
                      Dấu: {ocr.extractedFieldsJson.documentMarks.sealStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'} · Chữ ký: {ocr.extractedFieldsJson.documentMarks.signatureStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'}
                    </span>
                  </div>
                )}
              </div>

              {Array.isArray(ocr.extractedFieldsJson?.topCandidates) && ocr.extractedFieldsJson.topCandidates.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Phần trăm dự đoán tiêu chí (XLM-RoBERTa)
                  </span>
                  <div className="space-y-1.5">
                    {ocr.extractedFieldsJson.topCandidates.slice(0, 3).map((cand: any, idx: number) => {
                      const pct = Math.round((cand.probability || 0) * 100);
                      return (
                        <div key={`${cand.label}-${idx}`} className="rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5">
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-semibold text-slate-800 truncate">{cand.labelName}</span>
                            <span className="font-bold text-sky-700">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className={`h-full rounded-full ${idx === 0 ? 'bg-sky-600' : 'bg-slate-400'}`}
                              style={{ width: `${Math.max(3, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {ocr.extractedText?.trim() && (
                <details className="pt-1">
                  <summary className="cursor-pointer text-xs font-semibold text-sky-700 hover:underline">
                    Xem văn bản OCR đọc được từ ảnh
                  </summary>
                  <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-700">
                    {ocr.extractedText}
                  </pre>
                </details>
              )}
            </div>
          )}

          {/* Lịch sử xử lý từ Cán bộ */}
          {review && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-2">
              <div className="flex items-center justify-between font-bold text-slate-800">
                <span>Nhận xét và quyết định của Cán bộ duyệt</span>
                <span className="text-slate-500 font-normal">
                  {new Date(review.createdAt).toLocaleDateString('vi-VN')}
                </span>
              </div>
              <p className="text-slate-700 bg-white p-2.5 rounded border border-slate-200">
                "{review.reason}"
              </p>
            </div>
          )}

        </div>
      </div>

      {/* Modal Giải thích AI đề xuất (Nguyên tắc 4: Mọi thứ đều giải thích được) */}
      {showExplainModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b">
              <div className="flex items-center gap-2 font-bold text-sky-800">
                <Sparkles className="w-5 h-5 text-sky-600" />
                <span>Giải thích căn cứ đề xuất điểm (AI & Rule Engine)</span>
              </div>
              <button onClick={() => setShowExplainModal(false)} className="text-slate-400 hover:text-slate-600">✕</button>
            </div>

            <div className="text-xs text-slate-700 space-y-3 leading-relaxed">
              <p>
                <strong>Lý do AI đề xuất:</strong> {ai?.reasoning || 'Chưa có phân tích AI cho hồ sơ này.'}
              </p>
              <p className="text-slate-500">Điểm AI (nếu có) chỉ để tham khảo. Cán bộ xác minh hồ sơ và chốt điểm tại tiêu chí trong phiếu đánh giá.</p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setShowExplainModal(false)}
                className="px-4 py-2 bg-sky-600 text-white text-xs font-semibold rounded-lg"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Bổ sung minh chứng trực tiếp */}
      {showSupplementModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
                  <UploadCloud className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Bổ sung hồ sơ minh chứng</h3>
                  <p className="text-[11px] text-slate-500">Tải tài liệu theo yêu cầu thẩm định của Cán bộ</p>
                </div>
              </div>
              <button 
                onClick={() => setShowSupplementModal(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSupplementSubmit} className="space-y-4 text-xs">
              {supplementError && (
                <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {supplementError}
                </div>
              )}
              {/* File Dropzone */}
              <div className="border-2 border-dashed border-slate-200 rounded-xl p-5 text-center hover:bg-slate-50 transition cursor-pointer relative">
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (f.size > 8 * 1024 * 1024) {
                        setSupplementError('Tệp vượt quá dung lượng tối đa 8 MB. Vui lòng chọn tệp nhỏ hơn.');
                        setSupplementFileName('');
                        setSupplementFileUrl('');
                        return;
                      }
                      setSupplementError('');
                      setSupplementFileName(f.name);
                      const reader = new FileReader();
                      reader.onload = (evt) => {
                        if (evt.target?.result) setSupplementFileUrl(evt.target.result as string);
                      };
                      reader.readAsDataURL(f);
                    }
                  }}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
                <UploadCloud className="w-8 h-8 text-amber-500 mx-auto mb-1.5" />
                <span className="font-semibold text-slate-800 block">
                  {supplementFileName || 'Kéo thả hoặc nhấp để chọn tệp tài liệu bổ sung'}
                </span>
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  Hỗ trợ PNG, JPG, WebP, PDF (Dung lượng tối đa 8 MB)
                </span>
              </div>

              {/* Note / Explanation */}
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Nội dung giải trình / Ghi chú cho Cán bộ (Tùy chọn)
                </label>
                <textarea
                  rows={3}
                  value={supplementNote}
                  onChange={(e) => setSupplementNote(e.target.value)}
                  placeholder="VD: Em đã xin lại giấy xác nhận có dấu mộc đỏ của Đoàn trường..."
                  className="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSupplementModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-100 font-semibold rounded-xl text-xs transition"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingSupplement}
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs shadow-sm transition"
                >
                  {isSubmittingSupplement ? 'Đang gửi bổ sung...' : 'Nộp bổ sung ngay'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
