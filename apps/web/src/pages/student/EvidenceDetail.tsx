import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient';
import { useAuth } from '../../context/AuthContext';
import { formatEvidenceTypeLabel } from '../../lib/evidenceTypes';
import { Evidence } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Stepper } from '../../components/ui/Stepper';
import { ScoreDisplay } from '../../components/ui/ScoreDisplay';
import { TwoQuestionsVerification, EvidenceGapBox, VerificationBadge } from '../../components/ui/VerificationBadge';
import { ConfidenceBar } from '../../components/ui/ConfidenceBar';
import {
  ArrowLeft,
  Eye,
  HelpCircle,
  Scale,
  AlertCircle,
  Sparkles,
  UploadCloud,
  ExternalLink,
  Globe,
  Search,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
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
  const [showConfidenceBreakdown, setShowConfidenceBreakdown] = useState(false);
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
  const extraFields = (ocr?.extractedFieldsJson || {}) as Record<string, any>;
  const webVerif = extraFields.webVerification || null;
  const sceneVision = extraFields.sceneVision || null;
  const qualityCheck = extraFields.qualityCheck || null;
  const forensicCheck = extraFields.forensicCheck || null;
  const nameMatchRatio: number | null =
    typeof extraFields.nameMatchRatio === 'number' ? Math.round(extraFields.nameMatchRatio) : null;

  const rawQueryUsed = typeof webVerif?.queryUsed === 'string' ? webVerif.queryUsed.trim() : '';
  const isGarbageQuery = /^(?:gemini[\s_]*generated|img[\s_\-\d]|dsc[\s_\-\d]|screenshot|ảnh chụp|z\d{10,}|download|tải xuống)/i.test(rawQueryUsed);

  const fallbackUrlMatch = verif?.sourceDescription?.match(/https?:\/\/[^\s)]+/i);
  const matchedSourceUrl: string | null = isGarbageQuery
    ? null
    : (typeof webVerif?.articleUrl === 'string' && webVerif.articleUrl.trim()) ||
      (typeof webVerif?.matchedArticleUrl === 'string' && webVerif.matchedArticleUrl.trim()) ||
      (fallbackUrlMatch ? fallbackUrlMatch[0] : null);
  const matchedSourceTitle: string | null = isGarbageQuery
    ? null
    : (typeof webVerif?.articleTitle === 'string' && webVerif.articleTitle.trim()) ||
      (typeof webVerif?.matchedArticleTitle === 'string' && webVerif.matchedArticleTitle.trim()) ||
      null;
  const sourceTier: string | null =
    webVerif?.sourceTier ||
    (matchedSourceUrl && Number(webVerif?.confidenceBoost || 0) >= 20
      ? 'official'
      : matchedSourceUrl && Number(webVerif?.confidenceBoost || 0) >= 15
      ? 'news'
      : matchedSourceUrl && /facebook\.com|fb\.com|youtube\.com|tiktok\.com|instagram\.com/i.test(matchedSourceUrl)
      ? 'social'
      : matchedSourceUrl
      ? 'public'
      : null);
  const sourceTierLabel: Record<string, { label: string; cls: string }> = {
    official: { label: 'Nguồn chính thống (Trường / Đoàn - Hội)', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    news: { label: 'Báo chí / Trang tin', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
    social: { label: 'Mạng xã hội / Fanpage', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
    public: { label: 'Nguồn web công khai', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  };
  const searchQueryText =
    (!isGarbageQuery && rawQueryUsed) ||
    ocr?.activityNameExtracted ||
    evidence.declaredActivityName ||
    '';
  const duckDuckGoUrl = searchQueryText
    ? `https://duckduckgo.com/?q=${encodeURIComponent(searchQueryText)}`
    : null;
  const googleSearchUrl = searchQueryText
    ? `https://www.google.com/search?q=${encodeURIComponent(searchQueryText)}`
    : null;
  const hasSourceVerification = Boolean(
    matchedSourceUrl ||
      (verif &&
        (verif.verificationLevel >= 2 ||
          /https?:\/\/|đối chiếu nguồn web|đã đối chiếu nguồn|danh sách trường|danh sách khoa/i.test(
            verif.sourceDescription || '',
          ))),
  );
  const aiConfidenceScore: number | null =
    typeof extraFields.aiConfidenceScore === 'number' ? Math.round(extraFields.aiConfidenceScore) : null;
  const scoringProfileLabel: string | null =
    typeof extraFields.scoringProfileLabel === 'string' && extraFields.scoringProfileLabel.trim()
      ? extraFields.scoringProfileLabel.trim()
      : null;
  const breakdownLabelMap: Record<string, string> = {
    base: 'Điểm nền tiếp nhận hồ sơ',
    base_and_routing: 'Điểm nền tiếp nhận hồ sơ',
    quality: 'Chất lượng ảnh (độ nét / phân giải)',
    ocr: 'Trích xuất văn bản OCR tiếng Việt',
    blood_ocr: 'Nhận diện Giấy hiến máu & thể tích máu',
    name_match: 'Khớp họ tên sinh viên (≥ 85%)',
    identity: 'Đối chiếu danh tính (Họ tên / MSSV)',
    student_code: 'Khớp MSSV trên danh sách (bắt buộc)',
    student_code_bonus: 'Khớp MSSV (cộng thêm nếu có)',
    document_marks: 'Con dấu đỏ / Chữ ký xác nhận',
    public_source: 'Đối chiếu nguồn web công khai',
    cccd_or_source: 'Khớp CCCD / Nguồn đợt hiến máu',
    qr: 'Mã QR / Mã vé xác minh',
    qr_bonus: 'Mã QR xác minh (cộng thêm nếu có)',
    scene_vision: 'Nhận diện bối cảnh sự kiện (Model 2)',
    face_detection: 'Phát hiện người tham gia tại sự kiện',
    event_context_ocr: 'Chữ băng rôn / phông nền sự kiện',
    tamper_penalty: 'Phân tích chỉnh sửa ảnh (Forensics)',
    policy_cap: 'Giới hạn trần theo quy tắc xác minh',
    participation_cap: 'Chờ xác nhận danh sách tham gia (trần 92đ)',
  };
  const resolveBreakdownDetail = (comp: string, row: any, pts: number): string => {
    if (typeof row?.detail === 'string' && row.detail.trim()) return row.detail.trim();
    switch (comp) {
      case 'base':
      case 'base_and_routing':
        return 'Mặc định khi tệp hợp lệ';
      case 'quality':
        return pts > 0
          ? `Ảnh rõ nét${qualityCheck?.blurScore != null ? ` (độ nét ${Math.round(qualityCheck.blurScore)})` : ''}`
          : 'Ảnh mờ hoặc chưa đạt ngưỡng chất lượng';
      case 'ocr':
      case 'blood_ocr':
        return pts > 0 ? 'Đọc được nội dung chữ từ minh chứng' : 'Chưa đọc được nội dung chữ';
      case 'name_match':
        return nameMatchRatio != null ? `Tỷ lệ khớp họ tên ${nameMatchRatio}%` : pts > 0 ? 'Khớp họ tên sinh viên' : 'Chưa khớp họ tên ≥ 85%';
      case 'identity':
        return nameMatchRatio != null ? `Tỷ lệ khớp họ tên ${nameMatchRatio}%` : pts > 0 ? 'Khớp thông tin sinh viên' : 'Chưa đối chiếu được danh tính';
      case 'student_code':
      case 'student_code_bonus':
        return ocr?.studentCodeExtracted ? `Khớp MSSV ${ocr.studentCodeExtracted}` : 'Không có MSSV trên giấy (không bị trừ điểm)';
      case 'document_marks':
        return pts > 0 ? 'Phát hiện chữ ký hoặc con dấu xác nhận' : 'Chưa thấy rõ dấu đỏ / chữ ký';
      case 'public_source':
        return matchedSourceUrl
          ? `${(sourceTier && sourceTierLabel[sourceTier]?.label) || 'Nguồn công khai'}`
          : 'Chưa tìm thấy nguồn web chính thống khớp';
      case 'qr':
      case 'qr_bonus':
        return pts > 0 ? 'Mã QR hợp lệ & khớp hoạt động' : 'Không có mã QR trên giấy (không bị trừ điểm)';
      case 'tamper_penalty':
        return pts < 0 ? 'Phát hiện dấu hiệu bất thường / chỉnh sửa' : 'Chưa phát hiện dấu hiệu chỉnh sửa';
      case 'policy_cap':
        return 'Giới hạn trần VÀNG MẠNH vì chưa có nguồn web chính thống/QR xác minh';
      default:
        return String(row?.source || '');
    }
  };
  const serverBreakdown: Array<{ label: string; delta: number; detail: string; status: 'plus' | 'minus' | 'zero' }> =
    Array.isArray(extraFields.scoreBreakdown) && extraFields.scoreBreakdown.length > 0
      ? extraFields.scoreBreakdown.map((row: any) => {
          const pts = Math.round(Number(row?.score ?? 0));
          const comp = String(row?.component || '');
          return {
            label: String(row?.label || breakdownLabelMap[comp] || comp || 'Hạng mục'),
            delta: pts,
            detail: resolveBreakdownDetail(comp, row, pts),
            status: pts > 0 ? 'plus' : pts < 0 ? 'minus' : 'zero',
          };
        })
      : [];
  const fallbackConfidenceItems: Array<{ label: string; delta: number; detail: string; status: 'plus' | 'minus' | 'zero' }> = [
    { label: 'Điểm nền tiếp nhận hồ sơ', delta: 25, detail: 'Mặc định khi tệp hợp lệ', status: 'plus' },
    {
      label: 'Chất lượng ảnh (độ nét / phân giải)',
      delta: qualityCheck?.passed ? 15 : 0,
      detail: qualityCheck?.passed
        ? `Ảnh rõ nét${qualityCheck.blurScore != null ? ` (${Math.round(qualityCheck.blurScore)})` : ''}`
        : 'Chưa đạt hoặc chưa kiểm tra',
      status: qualityCheck?.passed ? 'plus' : 'zero',
    },
    {
      label: 'Trích xuất văn bản OCR tiếng Việt',
      delta: ocr ? 10 : 0,
      detail: ocr ? 'Đọc được nội dung chữ từ ảnh' : 'Chưa có dữ liệu OCR',
      status: ocr ? 'plus' : 'zero',
    },
    {
      label: 'Khớp họ tên sinh viên (≥ 85%)',
      delta: nameMatchRatio != null && nameMatchRatio >= 85 ? 20 : 0,
      detail: nameMatchRatio != null ? `Tỷ lệ khớp ${nameMatchRatio}%` : 'Chưa đối chiếu được tên',
      status: nameMatchRatio != null && nameMatchRatio >= 85 ? 'plus' : 'zero',
    },
    {
      label: 'Khớp MSSV (cộng thêm nếu có)',
      delta: ocr?.studentCodeExtracted ? 10 : 0,
      detail: ocr?.studentCodeExtracted ? `Đọc thấy MSSV ${ocr.studentCodeExtracted}` : 'Không có MSSV trên giấy (không bị trừ điểm)',
      status: ocr?.studentCodeExtracted ? 'plus' : 'zero',
    },
    {
      label: 'Đối chiếu nguồn web công khai',
      delta: matchedSourceUrl ? Math.min(20, Number(webVerif?.confidenceBoost || 0)) : 0,
      detail: matchedSourceUrl
        ? `${(sourceTier && sourceTierLabel[sourceTier]?.label) || 'Nguồn công khai'} (tương đồng ${Math.round((webVerif?.matchScore || 0) * 100)}%)`
        : 'Chưa tìm thấy nguồn web khớp đúng trường/sự kiện',
      status: matchedSourceUrl && Number(webVerif?.confidenceBoost || 0) > 0 ? 'plus' : 'zero',
    },
    {
      label: 'Phân tích chỉnh sửa / dựng phẳng (Forensics)',
      delta: forensicCheck?.isTampered ? -25 : 0,
      detail: forensicCheck?.isTampered ? 'Phát hiện dấu hiệu bất thường (-25đ)' : 'Chưa phát hiện chỉnh sửa',
      status: forensicCheck?.isTampered ? 'minus' : 'zero',
    },
  ];
  const confidenceItems = serverBreakdown.length > 0 ? serverBreakdown : fallbackConfidenceItems;
  const rawConfidenceSum = confidenceItems.reduce((sum, it) => sum + it.delta, 0);
  const evidenceTerm = terms.find((t) => t.id === evidence.termId) || null;
  const docDateForTerm = ocr?.dateExtracted || evidence.participationDate || null;
  const computedTermMismatch = Boolean(
    extraFields.termMismatch ||
      (docDateForTerm &&
        evidenceTerm?.startDate &&
        evidenceTerm?.endDate &&
        (() => {
          const d = new Date(docDateForTerm).getTime();
          const s = new Date(evidenceTerm.startDate).getTime();
          const e = new Date(evidenceTerm.endDate).getTime();
          return Number.isFinite(d) && Number.isFinite(s) && Number.isFinite(e) && (d < s || d > e);
        })()),
  );
  const termMismatchMessage: string | null =
    extraFields.termMismatchReason ||
    (computedTermMismatch && docDateForTerm && evidenceTerm?.startDate && evidenceTerm?.endDate
      ? `Ngày trên minh chứng (${new Date(docDateForTerm).toLocaleDateString('vi-VN')}) nằm ngoài khoảng thời gian của ${evidenceTerm.name} (${new Date(evidenceTerm.startDate).toLocaleDateString('vi-VN')} – ${new Date(evidenceTerm.endDate).toLocaleDateString('vi-VN')}) → Không hợp lệ cho học kỳ này (0 điểm).`
      : null);

  const displayedConfidenceScore = computedTermMismatch
    ? 0
    : aiConfidenceScore ?? Math.max(0, Math.min(100, rawConfidenceSum));
  const sceneClassLabels: Record<string, string> = {
    GIAY_KHEN_GCN: 'Giấy khen / Giấy chứng nhận',
    GIAY_HIEN_MAU: 'Giấy chứng nhận hiến máu',
    SU_KIEN_HOI_TRUONG: 'Sự kiện hội trường / Hội thảo',
    SU_KIEN_TINH_NGUYEN: 'Hoạt động tình nguyện / Cộng đồng',
    SU_KIEN_VAN_NGHE_THE_THAO: 'Văn nghệ / Thể thao',
    SU_KIEN_CLB_NGAY_HOI: 'CLB / Ngày hội / Hội trại',
    KHONG_PHAI_MINH_CHUNG: 'Không phải minh chứng hợp lệ',
  };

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

          <Link
            to="/regulations"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 border border-sky-200 rounded-lg transition"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Tra cứu quy chế</span>
          </Link>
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
        <Stepper
          currentStatus={evidence.status}
          hasAiPrecheck={Boolean(ocr || ai)}
          hasSourceVerification={hasSourceVerification}
        />
      </div>

      {(aiJob || ai || ocr) && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-3">
          <div>
            <strong>Phân tích hỗ trợ:</strong> {aiStatus}. Điểm chính thức luôn do Cán bộ Khoa xác nhận.
          </div>
          <div className="relative flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-bold text-xs ${
                displayedConfidenceScore >= 85
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : displayedConfidenceScore >= 60
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Điểm tin cậy AI: {displayedConfidenceScore} / 100
            </span>
            <button
              type="button"
              onClick={() => setShowConfidenceBreakdown((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 font-semibold text-[11px] transition cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>Chi tiết cộng điểm</span>
            </button>

            {showConfidenceBreakdown && (
              <div className="absolute right-0 top-full mt-2 z-40 w-[340px] sm:w-[390px] rounded-xl border border-slate-200 bg-white p-4 shadow-xl space-y-2.5">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div>
                    <span className="text-xs font-bold text-slate-900 uppercase tracking-wide block">
                      Bảng cộng điểm tin cậy AI
                    </span>
                    {scoringProfileLabel && (
                      <span className="text-[10px] font-semibold text-sky-700">
                        Thang điểm: {scoringProfileLabel}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowConfidenceBreakdown(false)}
                    className="text-xs font-semibold text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
                <ul className="space-y-1.5 text-xs">
                  {confidenceItems.map((it) => (
                    <li key={it.label} className="flex items-start justify-between gap-2 py-1 border-b border-slate-50 last:border-0">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800">{it.label}</div>
                        <div className="text-[11px] text-slate-500">{it.detail}</div>
                      </div>
                      <span
                        className={`shrink-0 font-bold px-2 py-0.5 rounded text-[11px] ${
                          it.status === 'plus'
                            ? 'bg-emerald-50 text-emerald-700'
                            : it.status === 'minus'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {it.delta > 0 ? `+${it.delta}` : it.delta}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">Tổng điểm tin cậy (sau giới hạn):</span>
                  <span className="font-black text-sky-700 text-sm">{displayedConfidenceScore} / 100</span>
                </div>
                {rawConfidenceSum > displayedConfidenceScore && (
                  <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                    Tổng thô là {Math.min(100, rawConfidenceSum)}đ nhưng được giới hạn ở {displayedConfidenceScore}đ do còn bước xác minh (dấu đỏ / phôi / MSSV) cần cán bộ đối chiếu.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Main Split View: Left = File Document, Right = Verification & Extraction */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* Left Column: Image / Document Viewer (45%) */}
        <div className="lg:col-span-5 lg:sticky lg:top-6 bg-white border border-slate-200 rounded-xl p-4 shadow-sm space-y-4">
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

          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-600 space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400 shrink-0">Tên tệp:</span>
              <span className="font-semibold text-slate-800 truncate" title={evidence.files[0]?.fileName || ''}>
                {evidence.files[0]?.fileName || 'Chưa có tệp'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-400 shrink-0">Định dạng & dung lượng:</span>
              <span className="font-semibold text-slate-800">{evidence.files[0]?.fileType || '—'}{evidence.files[0]?.fileSize ? ` · ${(evidence.files[0].fileSize / (1024 * 1024)).toFixed(2)} MB` : ''}</span>
            </div>
          </div>

          {(qualityCheck || forensicCheck || sceneVision || extraFields.documentMarks) && (
            <div className="p-3 bg-slate-50/70 rounded-lg border border-slate-200 text-xs space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Kiểm tra hình ảnh & thật / giả (Forensics)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {forensicCheck && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${forensicCheck.isTampered ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                    {forensicCheck.isTampered ? <AlertTriangle className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                    {forensicCheck.isTampered ? 'Nghi vấn chỉnh sửa / dựng phẳng' : 'Chưa phát hiện chỉnh sửa'}
                    {typeof forensicCheck.elaAnomalyScore === 'number' ? ` · ELA ${(forensicCheck.elaAnomalyScore * 100).toFixed(1)}%` : ''}
                  </span>
                )}
                {forensicCheck?.isScreenshot && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-medium">
                    <AlertTriangle className="w-3 h-3" />
                    Ảnh chụp màn hình
                  </span>
                )}
                {qualityCheck && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${qualityCheck.passed ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                    {qualityCheck.passed ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                    {qualityCheck.passed ? 'Ảnh rõ nét' : 'Ảnh mờ / cần chú ý'}
                    {qualityCheck.blurScore != null ? ` (${Math.round(qualityCheck.blurScore)})` : ''}
                  </span>
                )}
                {extraFields.documentMarks && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white text-slate-700 text-[11px] font-medium">
                    <ShieldCheck className="w-3 h-3 text-sky-600" />
                    Dấu: {extraFields.documentMarks.sealStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'} · Chữ ký: {extraFields.documentMarks.signatureStatus === 'PRESENT' ? 'Có' : 'Chưa rõ'}
                  </span>
                )}
                {sceneVision?.sceneClass && (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium ${sceneVision.sceneClass === 'KHONG_PHAI_MINH_CHUNG' ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-sky-50 text-sky-800 border-sky-200'}`}>
                    Bối cảnh (Model 2): {sceneClassLabels[sceneVision.sceneClass] || sceneVision.sceneClass}
                    {typeof (sceneVision.sceneConfidence ?? sceneVision.confidence) === 'number'
                      ? ` (${Math.round((sceneVision.sceneConfidence ?? sceneVision.confidence) * 100)}%)`
                      : ''}
                  </span>
                )}
              </div>
              {Array.isArray(forensicCheck?.warnings) && forensicCheck.warnings.length > 0 && (
                <ul className="space-y-1 pt-1 border-t border-slate-200/70 text-[11px] text-rose-700 list-disc list-inside">
                  {forensicCheck.warnings.map((w: string, idx: number) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Right Column: AI Extraction & Verification Results (55%) */}
        <div className="lg:col-span-7 space-y-5">
          
          {/* Block Điểm số (Nguyên tắc 2: Tách biệt điểm đề xuất vs chính thức) */}
          <ScoreDisplay
            score={review?.finalScore}
            maxScore={evidence.criterion?.maxScore || evidence.criterionAssessment?.criterion?.maxScore || 0}
            isOfficial={evidence.status === 'APPROVED' && review?.finalScore != null}
            proposedScore={computedTermMismatch ? 0 : ai?.suggestedScore}
            approvedBy={review?.reviewer?.fullName}
            approvedDate={review ? new Date(review.createdAt).toLocaleDateString('vi-VN') : undefined}
            onExplainClick={() => setShowExplainModal(true)}
          />

          {/* Cảnh báo sai học kỳ (ngày trên minh chứng ngoài khoảng thời gian học kỳ đang xét) */}
          {computedTermMismatch && termMismatchMessage && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900 flex items-start gap-2.5 shadow-sm">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-rose-800 uppercase tracking-wide text-[11px]">
                  Ngày minh chứng không thuộc học kỳ đang xét (0 điểm)
                </div>
                <p className="leading-relaxed">{termMismatchMessage}</p>
              </div>
            </div>
          )}

          {/* Block Xác minh 2 câu hỏi độc lập (Nguyên tắc 3) */}
          <TwoQuestionsVerification
            activityExists={verif ? verif.activityExistsVerified : null}
            studentParticipation={verif ? verif.studentParticipationVerified : null}
          />

          {/* Block Đối chiếu nguồn chi tiết (có link nguồn bấm trực tiếp hoặc ghi rõ không tìm thấy) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Kết quả đối chiếu nguồn
                </span>
              </div>
              {matchedSourceUrl ? (
                webVerif?.yearMismatch ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-rose-300 bg-rose-50 text-rose-800 text-[11px] font-bold">
                    <AlertTriangle className="w-3 h-3" />
                    Nghi vấn lệch năm{Array.isArray(webVerif?.matchedYears) && webVerif.matchedYears.length ? ` (Nguồn: ${webVerif.matchedYears.join('/')})` : ''}
                  </span>
                ) : webVerif?.yearUnverified ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-800 text-[11px] font-bold">
                    <AlertTriangle className="w-3 h-3" />
                    Chưa khớp năm — cần kiểm tra ngày đăng
                  </span>
                ) : (
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${(sourceTier && sourceTierLabel[sourceTier]?.cls) || 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                    <CheckCircle2 className="w-3 h-3" />
                    {(sourceTier && sourceTierLabel[sourceTier]?.label) || 'Tìm thấy nguồn công khai'}
                  </span>
                )
              ) : hasSourceVerification ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold">
                  <AlertTriangle className="w-3 h-3" />
                  Không tìm thấy nguồn công khai khớp
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-slate-200 bg-slate-100 text-slate-600 text-[11px] font-semibold">
                  Chưa chạy đối chiếu nguồn
                </span>
              )}
            </div>

            {matchedSourceUrl ? (
              <div
                className={`rounded-lg border p-3.5 space-y-2 text-xs ${
                  webVerif?.yearMismatch
                    ? 'border-rose-300 bg-rose-50/70'
                    : webVerif?.yearUnverified
                    ? 'border-amber-300 bg-amber-50/70'
                    : 'border-emerald-200 bg-emerald-50/60'
                }`}
              >
                {webVerif?.warning && (
                  <div
                    className={`rounded-md px-2.5 py-2 text-[11px] font-semibold flex items-start gap-1.5 ${
                      webVerif?.yearMismatch
                        ? 'bg-rose-100 text-rose-900 border border-rose-200'
                        : 'bg-amber-100 text-amber-900 border border-amber-200'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{webVerif.warning}</span>
                  </div>
                )}
                {matchedSourceTitle && (
                  <div className="font-bold text-slate-900 leading-snug">{matchedSourceTitle}</div>
                )}
                <a
                  href={matchedSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sky-700 hover:text-sky-900 font-semibold underline break-all"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>{matchedSourceUrl}</span>
                </a>
                {typeof webVerif?.matchScore === 'number' && (
                  <div className={`text-[11px] ${webVerif?.yearMismatch ? 'text-rose-800' : webVerif?.yearUnverified ? 'text-amber-900' : 'text-emerald-800'}`}>
                    Độ tương đồng tên hoạt động: <strong>{Math.round(webVerif.matchScore * 100)}%</strong>
                    {webVerif?.confidenceBoost ? ` · Cộng điểm tin cậy: +${webVerif.confidenceBoost}` : ' · Không cộng điểm tin cậy'}
                  </div>
                )}
                {!webVerif?.yearMismatch && !webVerif?.yearUnverified && sourceTier && sourceTier !== 'official' && (
                  <p className="text-[11px] text-slate-600 pt-1 border-t border-emerald-200/70">
                    Lưu ý: Nguồn {sourceTier === 'social' ? 'mạng xã hội / Fanpage' : sourceTier === 'news' ? 'báo chí' : 'công khai'} chỉ cộng điểm tin cậy tham khảo, không tự bật <strong>ĐÃ XÁC NHẬN</strong> ở Câu hỏi 1 (chỉ nguồn chính thống <code>.edu.vn</code> / Trường hoặc danh sách điểm danh mới tự xác nhận).
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 space-y-2 text-xs text-amber-950">
                <p className="font-semibold">
                  {hasSourceVerification
                    ? 'Không tìm thấy bài viết công khai nào khớp trực tiếp với tên hoạt động này.'
                    : 'Hồ sơ này chưa chạy bước tra cứu nguồn web công khai.'}
                </p>
                <p className="text-[11px] text-amber-900/80 leading-relaxed">
                  Phạm vi nguồn đối chiếu của hệ thống: Cổng thông tin các trường ĐH (<code>dut.udn.vn</code>, <code>due.udn.vn</code>, <code>ute.udn.vn</code>, <code>udn.vn</code>...), báo chí chính thống, mạng xã hội/fanpage công khai và danh sách hoạt động nội bộ Trường/Khoa. Với các hoạt động nội bộ chưa đăng báo, Cán bộ Khoa sẽ xác minh dựa trên bản gốc và danh sách tham gia.
                </p>
                {webVerif?.errorDetails && (
                  <p className="text-[11px] text-slate-600">Chi tiết tra cứu: {webVerif.errorDetails}</p>
                )}
              </div>
            )}

            {searchQueryText && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
                <div className="min-w-0 truncate" title={searchQueryText}>
                  <span className="text-slate-400">Từ khóa tra cứu: </span>
                  <span className="font-medium text-slate-800">{searchQueryText}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {duckDuckGoUrl && (
                    <a
                      href={duckDuckGoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold transition"
                    >
                      <Search className="w-3 h-3" />
                      <span>Tra cứu DuckDuckGo</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {googleSearchUrl && (
                    <a
                      href={googleSearchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 font-semibold transition"
                    >
                      <Search className="w-3 h-3" />
                      <span>Tra cứu Google</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Evidence Gap (Còn thiếu gì?) */}
          {verif?.evidenceGap && (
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
                    {nameMatchRatio != null && (
                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${nameMatchRatio >= 75 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : nameMatchRatio >= 40 ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                        Khớp {nameMatchRatio}%
                      </span>
                    )}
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
                <strong>Lý do AI đề xuất:</strong>{' '}
                {computedTermMismatch && termMismatchMessage
                  ? termMismatchMessage
                  : ai?.reasoning || 'Chưa có phân tích AI cho hồ sơ này.'}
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
