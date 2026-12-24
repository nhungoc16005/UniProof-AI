import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { useAuth } from '../../context/AuthContext';
import { apiClient } from '../../lib/apiClient';
import { parseAcademicTier, parseBooleanVal, parseNonNegativeInteger } from '../../lib/groundingImportValues';
import {
  ImportBatchType,
  GroundingImportBatch,
  PreviewImportResult,
  Term,
} from '../../types';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle2,
  XCircle,
  History,
  Loader2,
} from 'lucide-react';
import { GroundingBatchHistory } from '../../components/officer/GroundingBatchHistory';

function normalizeHeaderKey(key: string): string {
  return key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .toLowerCase()
    .replace(/[\s\-./]+/g, '_');
}

function pickCol(row: Record<string, any>, aliases: string[]): string {
  for (const alias of aliases) {
    if (row[alias] !== undefined && row[alias] !== null && String(row[alias]).trim() !== '') {
      return String(row[alias]).trim();
    }
  }
  const normalizedMap = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      normalizedMap.set(normalizeHeaderKey(k), String(v).trim());
    }
  }
  for (const alias of aliases) {
    const val = normalizedMap.get(normalizeHeaderKey(alias));
    if (val) return val;
  }
  return '';
}

export type GroundingCategory =
  | 'ACADEMIC_1'
  | 'ACADEMIC_3'
  | 'ACADEMIC_7'
  | 'CLUB_LEADERSHIP';

const CATEGORY_CONFIGS: Record<
  GroundingCategory,
  {
    backendType: ImportBatchType;
    criterionCode?: string;
    title: string;
    desc: string;
    criteriaTag: string;
    templateFileName: string;
    sheetName: string;
  }
> = {
  ACADEMIC_1: {
    backendType: 'ACADEMIC',
    criterionCode: '1',
    title: 'TC1: Đi học đầy đủ & Chuyên cần',
    desc: 'Số học phần cấm thi, số lần nhắc nhở / không nghiêm túc trong giờ học',
    criteriaTag: 'Tiêu chí 1 (Tối đa 6đ)',
    templateFileName: 'Template_TC1_Chuyen_can.xlsx',
    sheetName: 'Can_cu_TC1',
  },
  ACADEMIC_3: {
    backendType: 'ACADEMIC',
    criterionCode: '3',
    title: 'TC3: Tinh thần phấn đấu trong học tập',
    desc: 'Xếp loại học tập (GPA), tiến bộ so với kỳ trước, diện cảnh báo học tập',
    criteriaTag: 'Tiêu chí 3 (Tối đa 5đ)',
    templateFileName: 'Template_TC3_Hoc_tap.xlsx',
    sheetName: 'Can_cu_TC3',
  },
  ACADEMIC_7: {
    backendType: 'ACADEMIC',
    criterionCode: '7',
    title: 'TC7: Chấp hành nội quy, quy chế',
    desc: 'Học phí, Tuần SHCD, vi phạm kỷ luật, khảo sát, khóa tài khoản, họp lớp',
    criteriaTag: 'Tiêu chí 7 (Tối đa 15đ)',
    templateFileName: 'Template_TC7_Noi_quy_Quy_che.xlsx',
    sheetName: 'Can_cu_TC7',
  },
  CLUB_LEADERSHIP: {
    backendType: 'CLUB_LEADERSHIP',
    criterionCode: '14',
    title: 'TC14: Ban cán sự lớp & Chi đoàn',
    desc: 'Xác nhận chức vụ lớp trưởng, lớp phó, BCH Chi đoàn, Liên chi thuộc Khoa (CLB học thuật TC4 do CTSV quản lý tại Quản lý CLB)',
    criteriaTag: 'Tiêu chí 14 (Ban cán sự lớp — Tối đa 4đ)',
    templateFileName: 'Template_TC14_Ban_can_su_lop.xlsx',
    sheetName: 'Can_cu_BCS_Lop',
  },
};

export const ImportGroundingData: React.FC<{ mode?: 'ADMIN_SCHOOL' | 'FACULTY' }> = (props) => {
  const mode = props?.mode ?? 'FACULTY';
  const { activeTerm, terms } = useAuth();
  const [params] = useSearchParams();
  const termId = params.get('termId') || activeTerm?.id || '';
  const currentTerm = terms.find((term) => term.id === termId) ?? (activeTerm?.id === termId ? activeTerm : undefined);
  const canImport = Boolean(
    currentTerm?.evidenceBasisWorkflowEnabled &&
    ['ACTIVE', 'REVIEWING'].includes(currentTerm.status) &&
    !currentTerm.correctionOnly,
  );
  return (
    <ImportGroundingWorkspace
      key={`${termId}:${canImport}:${mode}`}
      termId={termId}
      currentTerm={currentTerm}
      canImport={canImport}
      mode={mode}
    />
  );
};

type ImportContext = {
  termId: string;
  category: GroundingCategory;
  file: File;
  idempotencyKey: string;
};

function ImportGroundingWorkspace({
  termId,
  currentTerm,
  canImport,
  mode,
}: {
  termId: string;
  currentTerm?: Term;
  canImport: boolean;
  mode: 'ADMIN_SCHOOL' | 'FACULTY';
}) {
  const [activeTab, setActiveTab] = useState<'NEW_IMPORT' | 'BATCH_HISTORY'>('NEW_IMPORT');

  // Form State
  const [selectedCategory, setSelectedCategory] = useState<GroundingCategory>('ACADEMIC_1');
  const [fileName, setFileName] = useState<string>('');

  // Preview & Confirm State
  const currentImport = useRef<ImportContext | null>(null);
  const [previewSession, setPreviewSession] = useState<{
    context: ImportContext;
    rows: Record<string, unknown>[];
    result: PreviewImportResult;
  } | null>(null);
  const previewResult = previewSession?.result;
  const [rowStatusFilter, setRowStatusFilter] = useState<'ALL' | 'VALID' | 'ERROR' | 'SKIPPED'>('ALL');
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [isConfirming, setIsConfirming] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Batches History State
  const [batches, setBatches] = useState<GroundingImportBatch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => () => { currentImport.current = null; }, []);

  const resetPreview = () => {
    currentImport.current = null;
    setPreviewSession(null);
    setFileName('');
    setRowStatusFilter('ALL');
    setIsPreviewing(false);
    setIsConfirming(false);
    setErrorMsg('');
    setSuccessMsg('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const loadBatches = async () => {
    if (!termId) return;
    setLoadingBatches(true);
    try {
      const data = await apiClient.listGroundingBatches(termId);
      setBatches(data || []);
    } catch (err: any) {
      console.error('Lỗi tải danh sách lô căn cứ:', err);
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'BATCH_HISTORY') {
      void loadBatches();
    }
  }, [activeTab, termId]);

  // Tạo và tải template Excel mẫu theo danh mục
  const handleDownloadTemplate = () => {
    const wb = XLSX.utils.book_new();
    const config = CATEGORY_CONFIGS[selectedCategory];

    if (selectedCategory === 'ACADEMIC_1') {
      const data = [
        {
          MSSV: '102210001',
          Ho_va_ten: 'Nguyễn Văn An (Tùy chọn)',
          Lop: '21TCLC_DT1',
          So_hoc_phan_cam_thi: 0,
          So_lan_nhac_nho: 0,
          Ghi_chu: 'Đi học nghiêm túc đầy đủ',
        },
        {
          MSSV: '102210002',
          Ho_va_ten: 'Trần Thị Bình (Tùy chọn)',
          Lop: '21TCLC_DT1',
          So_hoc_phan_cam_thi: 1,
          So_lan_nhac_nho: 2,
          Ghi_chu: 'Cấm thi 1 môn Toán rời rạc, nhắc nhở 2 lần',
        },
      ];
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, config.sheetName);
      XLSX.writeFile(wb, config.templateFileName);
    } else if (selectedCategory === 'ACADEMIC_3') {
      const data = [
        {
          MSSV: '102210001',
          Ho_va_ten: 'Nguyễn Văn An (Tùy chọn)',
          Lop: '21TCLC_DT1',
          Xep_loai_hoc_tap: 'GIOI',
          Tien_bo_so_voi_ky_truoc: 'CO',
          Canh_bao_hoc_tap: 'KHONG',
          Ghi_chu: 'GPA 3.42, cao hơn kỳ trước',
        },
        {
          MSSV: '102210002',
          Ho_va_ten: 'Trần Thị Bình (Tùy chọn)',
          Lop: '21TCLC_DT1',
          Xep_loai_hoc_tap: 'TRUNG_BINH',
          Tien_bo_so_voi_ky_truoc: 'KHONG',
          Canh_bao_hoc_tap: 'KHONG',
          Ghi_chu: 'GPA 2.30',
        },
      ];
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, config.sheetName);
      XLSX.writeFile(wb, config.templateFileName);
    } else if (selectedCategory === 'ACADEMIC_7') {
      const data = [
        {
          MSSV: '102210001',
          Ho_va_ten: 'Nguyễn Văn An (Tùy chọn)',
          Lop: '21TCLC_DT1',
          Nop_hoc_phi_dung_han: 'CO',
          Tham_gia_tuan_SHCD: 'CO',
          Vi_pham_ky_luat: 'KHONG',
          Tham_gia_khao_sat: 'CO',
          Khoa_tai_khoan_ngoai_y_muon: 0,
          Khong_hoan_thanh_viec_lop: 0,
          Vang_hop_lop_khong_phep: 0,
          Vang_hop_lop_co_phep: 0,
          Ghi_chu: 'Chấp hành đầy đủ nội quy',
        },
        {
          MSSV: '102210002',
          Ho_va_ten: 'Trần Thị Bình (Tùy chọn)',
          Lop: '21TCLC_DT1',
          Nop_hoc_phi_dung_han: 'KHONG',
          Tham_gia_tuan_SHCD: 'CO',
          Vi_pham_ky_luat: 'KHONG',
          Tham_gia_khao_sat: 'CO',
          Khoa_tai_khoan_ngoai_y_muon: 1,
          Khong_hoan_thanh_viec_lop: 1,
          Vang_hop_lop_khong_phep: 1,
          Vang_hop_lop_co_phep: 0,
          Ghi_chu: 'Nợ học phí, vắng họp lớp không phép',
        },
      ];
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, config.sheetName);
      XLSX.writeFile(wb, config.templateFileName);
    } else {
      const data = [
        {
          MSSV: '102210001',
          Ho_va_ten: 'Nguyễn Văn An',
          Lop: '21TCLC_DT1',
          Ma_tieu_chi: '14',
          Ten_to_chuc: 'Lớp 21TCLC_DT1',
          Chuc_vu_vai_tro: 'Lớp trưởng',
          Can_cu_minh_chung: 'Quyết định công nhận BCS lớp',
          Ghi_chu: 'Ban cán sự lớp kỳ 1',
        },
        {
          MSSV: '102210002',
          Ho_va_ten: 'Trần Thị Bình',
          Lop: '21TCLC_DT1',
          Ma_tieu_chi: '14',
          Ten_to_chuc: 'Chi đoàn 21TCLC_DT1',
          Chuc_vu_vai_tro: 'Bí thư Chi đoàn',
          Can_cu_minh_chung: 'Danh sách BCH Chi đoàn Khoa',
          Ghi_chu: 'Hoàn thành tốt nhiệm vụ',
        },
      ];
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, config.sheetName);
      XLSX.writeFile(wb, config.templateFileName);
    }
  };

  // Xử lý khi người dùng chọn file Excel / CSV
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!canImport || !file || !termId) return;

    const context = {
      termId,
      category: selectedCategory,
      file,
      idempotencyKey: `batch_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    };
    currentImport.current = context;
    setPreviewSession(null);
    setRowStatusFilter('ALL');
    setErrorMsg('');
    setSuccessMsg('');
    setFileName(file.name);
    setIsPreviewing(true);

    try {
      const buffer = await file.arrayBuffer();
      if (currentImport.current !== context) return;
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(firstSheet, { defval: '' });

      if (!jsonData || jsonData.length === 0) {
        throw new Error('Tệp không có dữ liệu hoặc bảng tính bị trống.');
      }

      // Map dữ liệu theo từng danh mục
      const mappedRows: Record<string, unknown>[] = [];
      const config = CATEGORY_CONFIGS[context.category];

      for (const row of jsonData) {
        const studentCode = pickCol(row, ['MSSV', 'Ma_SV', 'Ma_sinh_vien', 'StudentCode', 'studentCode']);
        const fullName = pickCol(row, ['Ho_va_ten', 'Ho_ten', 'Họ và tên', 'Họ tên', 'fullName', 'studentName']);
        const className = pickCol(row, ['Lop', 'Lớp', 'Lop_SH', 'Lớp sinh hoạt', 'Ma_lop', 'className', 'classCode']);
        const note = pickCol(row, ['Ghi_chu', 'Ghi chú', 'ghiChu', 'note']);

        if (context.category === 'ACADEMIC_1') {
          mappedRows.push({
            studentCode,
            ...(fullName ? { fullName } : {}),
            ...(className ? { className } : {}),
            criterionCode: '1',
            data: {
              examBans: parseNonNegativeInteger(row['So_hoc_phan_cam_thi'] ?? row['examBans']),
              classWarnings: parseNonNegativeInteger(row['So_lan_nhac_nho'] ?? row['classWarnings']),
            },
            source: file.name,
            note: note || undefined,
          });
        } else if (context.category === 'ACADEMIC_3') {
          mappedRows.push({
            studentCode,
            ...(fullName ? { fullName } : {}),
            ...(className ? { className } : {}),
            criterionCode: '3',
            data: {
              academicTier: parseAcademicTier(row['Xep_loai_hoc_tap'] ?? row['academicTier']),
              improvedFromPreviousTerm: parseBooleanVal(row['Tien_bo_so_voi_ky_truoc'] ?? row['improvedFromPreviousTerm']),
              academicWarning: parseBooleanVal(row['Canh_bao_hoc_tap'] ?? row['academicWarning']),
            },
            source: file.name,
            note: note || undefined,
          });
        } else if (context.category === 'ACADEMIC_7') {
          mappedRows.push({
            studentCode,
            ...(fullName ? { fullName } : {}),
            ...(className ? { className } : {}),
            criterionCode: '7',
            data: {
              tuitionCompliance: parseBooleanVal(row['Nop_hoc_phi_dung_han'] ?? row['tuitionCompliance']),
              studentWeekParticipation: parseBooleanVal(row['Tham_gia_tuan_SHCD'] ?? row['studentWeekParticipation']),
              disciplinaryViolation: parseBooleanVal(row['Vi_pham_ky_luat'] ?? row['disciplinaryViolation']),
              requiredSurveyParticipation: parseBooleanVal(row['Tham_gia_khao_sat'] ?? row['requiredSurveyParticipation']),
              nonCauseAccountLocks: parseNonNegativeInteger(row['Khoa_tai_khoan_ngoai_y_muon'] ?? row['nonCauseAccountLocks']),
              classTaskFailures: parseNonNegativeInteger(row['Khong_hoan_thanh_viec_lop'] ?? row['classTaskFailures']),
              unexcusedClassMeetingAbsences: parseNonNegativeInteger(row['Vang_hop_lop_khong_phep'] ?? row['unexcusedClassMeetingAbsences']),
              excusedClassMeetingAbsences: parseNonNegativeInteger(row['Vang_hop_lop_co_phep'] ?? row['excusedClassMeetingAbsences']),
            },
            source: file.name,
            note: note || undefined,
          });
        } else {
          const criterionCode = pickCol(row, ['Ma_tieu_chi', 'Mã tiêu chí', 'Tieu_chi', 'criterionCode']) || '14';
          const orgName = pickCol(row, ['Ten_CLB', 'Tên CLB', 'CLB', 'Ten_to_chuc', 'Tên tổ chức', 'Don_vi', 'organizationName']);
          const roleTitle = pickCol(row, ['Chuc_vu_vai_tro', 'Chuc_vu', 'Chức vụ', 'Vai_tro', 'Vai trò', 'roleTitle']);
          const sourceText = pickCol(row, ['Can_cu_minh_chung', 'Can_cu', 'Căn cứ', 'source']) || file.name;

          mappedRows.push({
            studentCode,
            ...(fullName ? { fullName } : {}),
            ...(className ? { className } : {}),
            criterionCode,
            organizationName: orgName,
            roleTitle,
            source: sourceText,
            note: note || undefined,
          });
        }
      }

      // Gọi API Preview kiểm tra in-memory
      const preview = await apiClient.previewGroundingImport({
        termId: context.termId,
        type: config.backendType,
        rows: mappedRows,
        source: context.file.name,
      });

      if (currentImport.current !== context) return;
      if (preview.termId !== context.termId) throw new Error('Kết quả xem trước không thuộc kỳ đã chọn. Hãy xem trước lại tệp.');
      setPreviewSession({ context, rows: mappedRows, result: preview });
    } catch (err: any) {
      if (currentImport.current !== context) return;
      setErrorMsg(err.response?.data?.message || err.message || 'Lỗi khi đọc file và kiểm tra dữ liệu.');
    } finally {
      if (currentImport.current === context) setIsPreviewing(false);
    }
  };

  // Xác nhận nhập dữ liệu (Confirm)
  const handleConfirmImport = async () => {
    if (!previewSession || isConfirming) return;
    const { context, rows, result } = previewSession;
    const validCount = previewResult?.validCount ?? previewResult?.validRows ?? 0;
    if (!canImport || !validCount || currentImport.current !== context || context.termId !== termId
      || context.category !== selectedCategory
    ) return;
    if (!window.confirm(`Xác nhận nhập ${validCount} dòng hợp lệ vào hệ thống?`)) return;

    setIsConfirming(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await apiClient.confirmGroundingImport({
        termId: context.termId,
        previewTermId: result.termId,
        type: CATEGORY_CONFIGS[context.category].backendType,
        rows,
        source: context.file.name,
        idempotencyKey: context.idempotencyKey,
      });

      if (currentImport.current !== context) return;
      resetPreview();
      const count = res.validRows || res.recordCount || validCount;
      setSuccessMsg(
        `Đã nhập thành công lô căn cứ ${res.batchId} (${count} dòng hợp lệ). Điểm gợi ý đã được đồng bộ vào phiếu đánh giá của sinh viên.`
      );

      // Chuyển sang xem lịch sử lô
      setActiveTab('BATCH_HISTORY');
    } catch (err: any) {
      if (currentImport.current !== context) return;
      setErrorMsg(err.response?.data?.message || err.message || 'Lỗi khi xác nhận lưu lô căn cứ.');
    } finally {
      if (currentImport.current === context) setIsConfirming(false);
    }
  };

  const previewItems = useMemo(() => {
    if (!previewResult) return [];
    return previewResult.previewItems || (previewResult.rows as any[]) || [];
  }, [previewResult]);

  const filteredPreviewRows = useMemo(() => {
    if (rowStatusFilter === 'ALL') return previewItems;
    return previewItems.filter((r) => r.status === rowStatusFilter);
  }, [previewItems, rowStatusFilter]);

  const validCount = previewResult?.validCount ?? previewResult?.validRows ?? 0;
  const errorCount = previewResult?.errorCount ?? previewResult?.errorRows ?? 0;
  const skippedCount = previewResult?.skippedCount ?? previewResult?.ignoredRows ?? 0;
  const canCommit = previewResult?.canCommit ?? (validCount > 0);

  const workflowEnabled = currentTerm?.evidenceBasisWorkflowEnabled ?? false;

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E8E8EC] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold font-heading text-slate-900 tracking-tight">
              Căn cứ Học vụ &amp; Ban cán sự lớp
            </h1>
            {workflowEnabled ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                Quy trình căn cứ mới
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200">
                Quy trình truyền thống
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {mode === 'ADMIN_SCHOOL'
              ? 'Nhập căn cứ học vụ cấp Trường (TC1, TC3, TC7) để tự động tính điểm gợi ý.'
              : 'Nhập căn cứ học vụ (TC1, TC3, TC7) và Ban cán sự lớp (TC14) thuộc Khoa để tự động tính điểm gợi ý.'}
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="inline-flex rounded-xl border border-slate-200/80 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('NEW_IMPORT')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${activeTab === 'NEW_IMPORT'
              ? 'bg-white text-[#1D6FC2] shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <UploadCloud className="h-3.5 w-3.5" />
            Nhập căn cứ mới
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('BATCH_HISTORY')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${activeTab === 'BATCH_HISTORY'
              ? 'bg-white text-[#1D6FC2] shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <History className="h-3.5 w-3.5" />
            Lịch sử các lô đã nhập
          </button>
        </div>
      </header>

      {/* Thông báo lỗi & thành công */}
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm text-rose-800 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs sm:text-sm text-emerald-800 flex items-start gap-2.5">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* TAB 1: NHẬP CĂN CỨ MỚI */}
      {activeTab === 'NEW_IMPORT' && !canImport && (
        <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
          {!currentTerm
            ? 'Chưa xác định được kỳ đánh giá.'
            : !workflowEnabled
              ? 'Kỳ này áp dụng quy trình truyền thống. Có thể tra cứu các lô đã nhập trong lịch sử.'
              : 'Chỉ nhập căn cứ khi kỳ đang mở hoặc đang thẩm định.'}
        </p>
      )}
      {activeTab === 'NEW_IMPORT' && canImport && (
        <div className="space-y-5">
          {/* Card Bước 1: Chọn nguồn căn cứ */}
          <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-sm font-bold font-heading text-[#0A0A0A] flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1D6FC2] text-[11px] font-bold text-white">
                1
              </span>
              Chọn danh mục căn cứ cần nhập dữ liệu
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(Object.keys(CATEGORY_CONFIGS) as GroundingCategory[])
                .filter((cat) => (mode === 'ADMIN_SCHOOL' ? cat !== 'CLUB_LEADERSHIP' : true))
                .map((cat) => {
                  const info = CATEGORY_CONFIGS[cat];
                  const isSelected = selectedCategory === cat;
                  return (
                    <div
                      key={cat}
                      onClick={() => {
                        if (cat === selectedCategory) return;
                        resetPreview();
                        setSelectedCategory(cat);
                      }}
                      className={`cursor-pointer rounded-xl border p-4 transition text-left flex flex-col justify-between ${isSelected
                        ? 'border-[#1D6FC2] bg-blue-50/40 ring-1 ring-[#1D6FC2]'
                        : 'border-[#E8E8EC] bg-white hover:border-slate-300'
                        }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold font-heading text-[#0A0A0A]">{info.title}</span>
                          {isSelected && <CheckCircle2 className="h-4 w-4 text-[#1D6FC2]" />}
                        </div>
                        <p className="mt-1 text-[11px] text-[#6B6B6B]">{info.desc}</p>
                      </div>
                      <div className="mt-3 border-t border-[#E8E8EC] pt-2">
                        <span className="text-[10px] font-semibold text-[#1D6FC2] block">{info.criteriaTag}</span>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>

          {/* Card Bước 2: Tải file mẫu và Tải lên */}
          <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-sm font-bold font-heading text-[#0A0A0A] flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1D6FC2] text-[11px] font-bold text-white">
                2
              </span>
              Tải file mẫu Excel chuẩn &amp; Tải lên dữ liệu
            </h2>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] px-4 py-2 text-xs font-semibold text-[#1D6FC2] hover:bg-[#E1EDF9] transition cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Tải file mẫu Excel ({CATEGORY_CONFIGS[selectedCategory].templateFileName})
              </button>

              <label className="inline-flex items-center gap-2 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-4 py-2 text-xs font-semibold text-white cursor-pointer transition shadow-2xs">
                <UploadCloud className="h-4 w-4" />
                {isPreviewing ? 'Đang đọc và kiểm tra...' : 'Chọn file Excel để tải lên'}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileChange}
                  disabled={!termId || isConfirming || isPreviewing}
                  className="hidden"
                />
              </label>

              {fileName && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-medium">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  {fileName}
                </span>
              )}
            </div>

            <p className="text-[11px] text-[#6B6B6B]">
              * Hệ thống tự động kiểm tra định dạng và dữ liệu từng dòng. Ô trống hoặc thiếu dữ liệu được giữ trạng thái "Chờ xác minh", tuyệt đối không tự ép kiểu thành 0 điểm hay vi phạm.
            </p>
          </section>

          {/* Card Bước 3: Xem trước kết quả kiểm tra (Preview) */}
          {previewResult && (
            <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8EC] pb-3">
                <div>
                  <h2 className="text-sm font-bold font-heading text-[#0A0A0A] flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1D6FC2] text-[11px] font-bold text-white">
                      3
                    </span>
                    Kết quả kiểm tra dữ liệu trước khi nhập (Preview)
                  </h2>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">
                    Hệ thống sẽ chỉ commit các dòng hợp lệ. Các dòng có lỗi sẽ bị bỏ qua an toàn.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isConfirming || !canCommit || validCount === 0}
                    onClick={handleConfirmImport}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 transition shadow-2xs"
                  >
                    {isConfirming ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Xác nhận nhập {validCount} dòng hợp lệ
                  </button>
                </div>
              </div>

              {/* Thống kê dòng */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <span className="text-[11px] text-slate-500 font-medium block">Tổng số dòng đọc được</span>
                  <span className="text-lg font-bold text-slate-900">{previewResult.totalRows}</span>
                </div>
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3">
                  <span className="text-[11px] text-emerald-700 font-medium block">Hợp lệ & Sẵn sàng</span>
                  <span className="text-lg font-bold text-emerald-800">{validCount}</span>
                </div>
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3">
                  <span className="text-[11px] text-rose-700 font-medium block">Lỗi (sẽ bị bỏ qua)</span>
                  <span className="text-lg font-bold text-rose-800">{errorCount}</span>
                </div>
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                  <span className="text-[11px] text-amber-700 font-medium block">Bỏ qua / Đã có</span>
                  <span className="text-lg font-bold text-amber-800">{skippedCount}</span>
                </div>
              </div>

              {/* Bộ lọc trạng thái dòng */}
              <div className="flex items-center gap-2">
                {(['ALL', 'VALID', 'ERROR', 'SKIPPED'] as const).map((filter) => {
                  const labels = {
                    ALL: `Tất cả (${previewItems.length})`,
                    VALID: `Hợp lệ (${validCount})`,
                    ERROR: `Có lỗi (${errorCount})`,
                    SKIPPED: `Bỏ qua (${skippedCount})`,
                  };
                  return (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setRowStatusFilter(filter)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition ${rowStatusFilter === filter
                        ? 'bg-[#1D6FC2] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                    >
                      {labels[filter]}
                    </button>
                  );
                })}
              </div>

              {/* Bảng chi tiết từng dòng */}
              <div className="overflow-x-auto max-h-[350px] border border-[#E8E8EC] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAFA] text-[11px] font-bold text-[#475569] uppercase border-b border-[#E8E8EC] sticky top-0">
                    <tr>
                      <th className="px-3 py-2 w-12 text-center">STT</th>
                      <th className="px-3 py-2">MSSV</th>
                      <th className="px-3 py-2">Họ tên sinh viên</th>
                      <th className="px-3 py-2">Lớp</th>
                      <th className="px-3 py-2">Tiêu chí</th>
                      <th className="px-3 py-2">Trạng thái</th>
                      <th className="px-3 py-2">Chi tiết lý do / Cảnh báo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8E8EC]">
                    {filteredPreviewRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="px-3 py-2 text-center text-slate-500 font-mono">{row.rowIndex}</td>
                        <td className="px-3 py-2 font-mono font-bold text-slate-900">{row.studentCode}</td>
                        <td className="px-3 py-2 text-slate-700">{row.fullName || (row as any).studentName || '—'}</td>
                        <td className="px-3 py-2 text-slate-600">{row.className || row.classCode || '—'}</td>
                        <td className="px-3 py-2 font-semibold text-[#1D6FC2]">
                          {row.criterionCode ? `TC${row.criterionCode}` : 'Hoạt động'}
                        </td>
                        <td className="px-3 py-2">
                          {row.status === 'VALID' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> Hợp lệ
                            </span>
                          )}
                          {row.status === 'ERROR' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 border border-rose-200">
                              <XCircle className="h-3 w-3" /> Lỗi
                            </span>
                          )}
                          {(row.status === 'SKIPPED' || (row as any).status === 'IGNORED') && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200">
                              <AlertCircle className="h-3 w-3" /> Bỏ qua
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 space-y-1">
                          {row.reason ? (
                            <span className={row.status === 'ERROR' ? 'text-rose-700 font-medium block' : 'text-slate-600 block'}>
                              {row.reason}
                            </span>
                          ) : (
                            !row.warning && <span className="text-slate-400">Đầy đủ căn cứ</span>
                          )}
                          {row.warning && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 border border-amber-200">
                              <AlertCircle className="h-3 w-3 shrink-0" /> {row.warning}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: LỊCH SỬ CÁC LÔ ĐÃ NHẬP */}
      {activeTab === 'BATCH_HISTORY' && (
        <GroundingBatchHistory
          batches={batches}
          loadingBatches={loadingBatches}
          canImport={canImport}
          onRefresh={() => void loadBatches()}
        />
      )}
    </div>
  );
}
export default ImportGroundingData;
