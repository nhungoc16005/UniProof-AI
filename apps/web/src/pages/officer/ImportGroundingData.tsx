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
  ClubDirectoryResponse,
  Term,
} from '../../types';
import { toast } from '../../components/ui/Toast';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Eye,
  History,
  Loader2,
  Users,
  Award,
  Search,
  Building2,
} from 'lucide-react';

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
    title: 'Ban cán sự lớp & Ban chủ nhiệm CLB',
    desc: 'Xác nhận chức vụ cán bộ lớp, Đoàn - Hội, Ban chủ nhiệm CLB / Đội / Nhóm',
    criteriaTag: 'TC4, TC13',
    templateFileName: 'Template_Can_cu_Can_bo_CLB.xlsx',
    sheetName: 'Can_cu_CLB_Can_bo',
  },
};

export const ImportGroundingData: React.FC<{ mode?: 'ADMIN_SCHOOL' | 'FACULTY' }> = (props) => {
  const mode = props?.mode ?? 'FACULTY';
  const { activeTerm, terms } = useAuth();
  const [params] = useSearchParams();
  const termId = params.get('termId') || activeTerm?.id || '';
  const currentTerm = terms.find((term) => term.id === termId) ?? (activeTerm?.id === termId ? activeTerm : undefined);
  const canImport =
    mode === 'ADMIN_SCHOOL'
      ? Boolean(currentTerm && ['ACTIVE', 'REVIEWING'].includes(currentTerm.status))
      : Boolean(currentTerm?.evidenceBasisWorkflowEnabled && ['ACTIVE', 'REVIEWING'].includes(currentTerm.status));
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
  const isAdminSchool = mode === 'ADMIN_SCHOOL';
  // Tab: 'CLUB_DIRECTORY' (Admin) | 'NEW_IMPORT' | 'BATCH_HISTORY'
  const [activeTab, setActiveTab] = useState<'CLUB_DIRECTORY' | 'NEW_IMPORT' | 'BATCH_HISTORY'>(
    isAdminSchool ? 'CLUB_DIRECTORY' : 'NEW_IMPORT',
  );

  // Form State
  const [selectedCategory, setSelectedCategory] = useState<GroundingCategory>(
    isAdminSchool ? 'CLUB_LEADERSHIP' : 'ACADEMIC_1',
  );
  const [fileName, setFileName] = useState<string>('');

  // Club Directory State (ADMIN_SCHOOL)
  const [clubDirectory, setClubDirectory] = useState<ClubDirectoryResponse | null>(null);
  const [loadingClubs, setLoadingClubs] = useState<boolean>(false);
  const [clubSearch, setClubSearch] = useState<string>('');
  const [selectedClub, setSelectedClub] = useState<string>('');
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
  const [selectedBatchDetails, setSelectedBatchDetails] = useState<GroundingImportBatch | null>(null);
  const [loadingBatchDetails, setLoadingBatchDetails] = useState<boolean>(false);

  // Revoke Batch Dialog
  const [revokingBatch, setRevokingBatch] = useState<GroundingImportBatch | null>(null);
  const [revokeReason, setRevokeReason] = useState<string>('');
  const [isRevoking, setIsRevoking] = useState<boolean>(false);
  const [revokeError, setRevokeError] = useState<string>('');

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

  // Tải danh sách lô đã nhập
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

  const loadClubDirectory = async () => {
    if (!termId || !isAdminSchool) return;
    setLoadingClubs(true);
    try {
      const data = await apiClient.listClubMembers(termId, {
        search: clubSearch.trim() || undefined,
        organizationName: selectedClub || undefined,
      });
      setClubDirectory(data);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không tải được danh sách CLB / thành viên.');
    } finally {
      setLoadingClubs(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'BATCH_HISTORY') {
      void loadBatches();
    } else if (activeTab === 'CLUB_DIRECTORY' && isAdminSchool) {
      void loadClubDirectory();
    }
  }, [activeTab, termId, selectedClub]);

  const handleExportClubMembers = () => {
    const items = clubDirectory?.items || [];
    if (!items.length) {
      toast.error('Chưa có thành viên nào để xuất Excel.');
      return;
    }
    const wb = XLSX.utils.book_new();
    const rows = items.map((m, idx) =>
      isAdminSchool
        ? {
            STT: idx + 1,
            MSSV: m.student?.studentCode || '',
            Ho_va_ten: m.student?.fullName || '',
            Lop: m.student?.class?.name || m.student?.class?.code || '',
            Khoa: m.student?.class?.faculty?.name || '',
            Ten_CLB: m.organizationName,
            Chuc_vu: m.roleTitle,
            Ghi_chu: m.note || '',
          }
        : {
            STT: idx + 1,
            MSSV: m.student?.studentCode || '',
            Ho_va_ten: m.student?.fullName || '',
            Lop: m.student?.class?.name || m.student?.class?.code || '',
            Khoa: m.student?.class?.faculty?.name || '',
            Ten_CLB: m.organizationName,
            Chuc_vu: m.roleTitle,
            Tieu_chi: `TC${m.criterionCode}`,
            Can_cu: m.source || '',
            Ghi_chu: m.note || '',
          },
    );
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Danh_sach_CLB');
    const slug = selectedClub ? selectedClub.replace(/\s+/g, '_') : 'Tat_ca_CLB';
    XLSX.writeFile(wb, `Danh_sach_CLB_${slug}.xlsx`);
  };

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
      const data = isAdminSchool
        ? [
            {
              MSSV: '102210001',
              Ho_va_ten: 'Nguyễn Văn An',
              Lop: '21TCLC_DT1',
              Ten_CLB: 'CLB Tin học DUT',
              Chuc_vu: 'Chủ nhiệm CLB',
              Ghi_chu: 'CLB cấp Trường',
            },
            {
              MSSV: '102210002',
              Ho_va_ten: 'Trần Thị Bình',
              Lop: '21TCLC_DT1',
              Ten_CLB: 'CLB Tiếng Anh IEC',
              Chuc_vu: 'Thành viên',
              Ghi_chu: 'Tham gia sinh hoạt định kỳ',
            },
          ]
        : [
            {
              MSSV: '102210001',
              Ho_va_ten: 'Nguyễn Văn An',
              Lop: '21TCLC_DT1',
              Ma_tieu_chi: '4',
              Ten_to_chuc: 'Lớp 21TCLC_DT1',
              Chuc_vu_vai_tro: 'Lớp trưởng',
              Can_cu_minh_chung: 'Quyết định công nhận BCS lớp',
              Ghi_chu: 'Ban cán sự lớp kỳ 1',
            },
            {
              MSSV: '102210002',
              Ho_va_ten: 'Trần Thị Bình',
              Lop: '21TCLC_DT1',
              Ma_tieu_chi: '13',
              Ten_to_chuc: 'Liên chi Đoàn Khoa CNTT',
              Chuc_vu_vai_tro: 'Ủy viên BCH',
              Can_cu_minh_chung: 'Giấy xác nhận số 45/GXN-LCĐ',
              Ghi_chu: 'Hỗ trợ công tác Đoàn - Hội',
            },
          ];
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, config.sheetName);
      XLSX.writeFile(wb, isAdminSchool ? 'Template_Danh_sach_CLB_Truong.xlsx' : config.templateFileName);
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
          const criterionCode = isAdminSchool
            ? pickCol(row, ['Ma_tieu_chi', 'Mã tiêu chí', 'Tieu_chi', 'criterionCode']) || '4'
            : pickCol(row, ['Ma_tieu_chi', 'Mã tiêu chí', 'Tieu_chi', 'criterionCode']) || '4';
          const orgName = pickCol(row, ['Ten_CLB', 'Tên CLB', 'CLB', 'Ten_to_chuc', 'Tên tổ chức', 'Don_vi', 'organizationName']);
          const roleTitle = pickCol(row, ['Chuc_vu_vai_tro', 'Chuc_vu', 'Chức vụ', 'Vai_tro', 'Vai trò', 'roleTitle']) || (isAdminSchool ? 'Thành viên' : '');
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

  // Xuất Excel danh sách chi tiết từ một lô đã nhập
  const handleExportBatch = async (batch: GroundingImportBatch) => {
    try {
      const details =
        selectedBatchDetails?.id === batch.id
          ? selectedBatchDetails
          : await apiClient.getGroundingBatch(batch.id);
      const records = details.records || (details as any).groundingRecords || [];
      if (!records.length) {
        toast.error('Lô này chưa có bản ghi chi tiết để xuất.');
        return;
      }
      const wb = XLSX.utils.book_new();
      const rows = records.map((r: any, idx: number) =>
        isAdminSchool
          ? {
              STT: idx + 1,
              MSSV: r.student?.studentCode || '',
              Ho_va_ten: r.student?.fullName || '',
              Lop: r.student?.class?.name || r.student?.class?.code || '',
              Ten_CLB: r.organizationName || '',
              Chuc_vu: r.roleTitle || '',
              Trang_thai: r.status || details.status,
            }
          : {
              STT: idx + 1,
              MSSV: r.student?.studentCode || '',
              Ho_va_ten: r.student?.fullName || '',
              Lop: r.student?.class?.name || r.student?.class?.code || '',
              Tieu_chi: r.criterionCode ? `TC${r.criterionCode}` : '',
              Ten_to_chuc_CLB: r.organizationName || '',
              Chuc_vu_vai_tro: r.roleTitle || '',
              Can_cu: r.source || details.source || '',
              Trang_thai: r.status || details.status,
            },
      );
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, 'Chi_tiet_lo');
      XLSX.writeFile(wb, `Lo_can_cu_${batch.id.substring(0, 8)}.xlsx`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không thể xuất dữ liệu lô này.');
    }
  };

  // Xem chi tiết dòng trong lô
  const handleViewBatchDetails = async (batchId: string) => {
    setLoadingBatchDetails(true);
    try {
      const details = await apiClient.getGroundingBatch(batchId);
      setSelectedBatchDetails(details);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể tải chi tiết lô.');
    } finally {
      setLoadingBatchDetails(false);
    }
  };

  // Thu hồi lô
  const handleConfirmRevoke = async () => {
    if (!canImport || !revokingBatch || revokeReason.trim().length < 5) return;

    setIsRevoking(true);
    setRevokeError('');

    try {
      await apiClient.revokeGroundingBatch(revokingBatch.id, {
        reason: revokeReason.trim(),
      });

      setRevokingBatch(null);
      setRevokeReason('');
      void loadBatches();
      toast.success('Đã thu hồi lô thành công. Điểm gợi ý liên quan đã được tính toán lại.');
    } catch (err: any) {
      setRevokeError(err.response?.data?.message || err.message || 'Không thể thu hồi lô căn cứ.');
    } finally {
      setIsRevoking(false);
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
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E8E8EC] pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold font-heading text-[#0A0A0A] tracking-tight">
              {isAdminSchool ? 'Quản lý Câu lạc bộ (CLB)' : 'Căn cứ Học vụ & Ban cán sự lớp'}
            </h1>
            {!isAdminSchool &&
              (workflowEnabled ? (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
                  Quy trình căn cứ mới
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 border border-slate-200">
                  Quy trình truyền thống
                </span>
              ))}
          </div>
          <p className="mt-1 text-xs sm:text-sm text-[#6B6B6B]">
            {isAdminSchool
              ? 'Quản lý danh sách thành viên các CLB / Đội / Nhóm toàn trường — tải lên hoặc xuất danh sách Excel (MSSV, Họ tên, Lớp, Tên CLB, Chức vụ).'
              : 'Nhập căn cứ học vụ (TC1, TC3, TC7) và Ban cán sự lớp thuộc Khoa để tính điểm gợi ý.'}
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex rounded-lg border border-[#E8E8EC] bg-[#FAFAFA] p-1">
          {isAdminSchool && (
            <button
              type="button"
              onClick={() => setActiveTab('CLUB_DIRECTORY')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'CLUB_DIRECTORY'
                  ? 'bg-white text-[#1D6FC2] shadow-xs'
                  : 'text-[#6B6B6B] hover:text-[#0A0A0A]'
              }`}
            >
              <Users className="h-4 w-4" />
              Danh sách CLB
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('NEW_IMPORT')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'NEW_IMPORT'
                ? 'bg-white text-[#1D6FC2] shadow-xs'
                : 'text-[#6B6B6B] hover:text-[#0A0A0A]'
            }`}
          >
            <UploadCloud className="h-4 w-4" />
            {isAdminSchool ? 'Nhập Excel CLB' : 'Nhập căn cứ mới'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('BATCH_HISTORY')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'BATCH_HISTORY'
                ? 'bg-white text-[#1D6FC2] shadow-xs'
                : 'text-[#6B6B6B] hover:text-[#0A0A0A]'
            }`}
          >
            <History className="h-4 w-4" />
            {isAdminSchool ? 'Lịch sử nhập' : 'Lịch sử các lô đã nhập'}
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

      {/* TAB 0 (ADMIN): DANH SÁCH CLB & THÀNH VIÊN */}
      {isAdminSchool && activeTab === 'CLUB_DIRECTORY' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#E8E8EC] border-t-[3px] border-t-[#1D6FC2] bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-semibold uppercase text-[#6B6B6B] block">Tổng CLB / Nhóm</span>
                <span className="text-xl font-bold text-[#0A0A0A] mt-0.5 block">
                  {clubDirectory?.totalClubs ?? 0}
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-[#EBF3FC] flex items-center justify-center text-[#1D6FC2]">
                <Building2 className="h-4 w-4" />
              </div>
            </div>
            <div className="rounded-xl border border-[#E8E8EC] border-t-[3px] border-t-emerald-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-semibold uppercase text-[#6B6B6B] block">Thành viên đang lọc</span>
                <span className="text-xl font-bold text-emerald-700 mt-0.5 block">
                  {clubDirectory?.total ?? 0}
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="rounded-xl border border-[#E8E8EC] border-t-[3px] border-t-amber-500 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div>
                <span className="text-[11px] font-semibold uppercase text-[#6B6B6B] block">Sinh viên duy nhất</span>
                <span className="text-xl font-bold text-amber-700 mt-0.5 block">
                  {new Set((clubDirectory?.items || []).map((i) => i.student?.studentCode || i.studentId)).size}
                </span>
              </div>
              <div className="h-8 w-8 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600">
                <Award className="h-4 w-4" />
              </div>
            </div>
            <div className="rounded-xl border border-[#E8E8EC] border-t-[3px] border-t-slate-400 bg-white px-4 py-3 flex items-center justify-between shadow-2xs">
              <div className="min-w-0 pr-2">
                <span className="text-[11px] font-semibold uppercase text-[#6B6B6B] block">CLB đang chọn</span>
                <span className="text-sm font-bold text-[#0A0A0A] mt-1 block truncate">
                  {selectedClub || 'Tất cả CLB'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('CLUB_LEADERSHIP');
                  setActiveTab('NEW_IMPORT');
                }}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-2.5 py-1.5 text-[11px] font-semibold text-white transition"
              >
                <UploadCloud className="h-3.5 w-3.5" /> Nhập Excel
              </button>
            </div>
          </div>

          <section className="rounded-xl border border-[#E8E8EC] bg-white p-4 shadow-2xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[210px] max-w-xs">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={clubSearch}
                    onChange={(e) => setClubSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void loadClubDirectory();
                    }}
                    placeholder="Tìm MSSV, họ tên, lớp..."
                    className="w-full rounded-lg border border-[#E8E8EC] pl-8 pr-3 py-1.5 text-xs focus:border-[#1D6FC2] focus:outline-none"
                  />
                </div>
                <select
                  value={selectedClub}
                  onChange={(e) => setSelectedClub(e.target.value)}
                  className="rounded-lg border border-[#E8E8EC] bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="">Tất cả CLB / Đội / Nhóm</option>
                  {(clubDirectory?.organizations || []).map((club) => (
                    <option key={club.name} value={club.name}>
                      {club.name} ({club.count})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void loadClubDirectory()}
                  title="Tìm kiếm / làm mới"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E8E8EC] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className={`h-3.5 w-3.5 ${loadingClubs ? 'animate-spin' : ''}`} />
                  Lọc
                </button>
              </div>
              <button
                type="button"
                onClick={handleExportClubMembers}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-3 py-1.5 text-xs font-semibold text-[#1D6FC2] transition"
              >
                <Download className="h-3.5 w-3.5" /> Xuất Excel danh sách
              </button>
            </div>

            {(clubDirectory?.organizations?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedClub('')}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    !selectedClub ? 'bg-[#1D6FC2] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Tất cả ({clubDirectory?.totalAll ?? 0})
                </button>
                {(clubDirectory?.organizations || []).map((club) => (
                  <button
                    key={club.name}
                    type="button"
                    onClick={() => setSelectedClub(club.name)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      selectedClub === club.name
                        ? 'bg-[#1D6FC2] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {club.name} · {club.count}
                  </button>
                ))}
              </div>
            )}

            <div className="overflow-x-auto border border-[#E8E8EC] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] text-[11px] font-bold text-[#475569] uppercase border-b border-[#E8E8EC]">
                  <tr>
                    <th className="px-3 py-2.5">MSSV</th>
                    <th className="px-3 py-2.5">Họ tên</th>
                    <th className="px-3 py-2.5">Lớp</th>
                    <th className="px-3 py-2.5">Khoa</th>
                    <th className="px-3 py-2.5">Tên CLB / Nhóm</th>
                    <th className="px-3 py-2.5">Chức vụ / Vai trò</th>
                    {!isAdminSchool && <th className="px-3 py-2.5">Tiêu chí</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8EC]">
                  {loadingClubs ? (
                    <tr>
                      <td colSpan={isAdminSchool ? 6 : 7} className="px-3 py-8 text-center text-slate-500">
                        <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-[#1D6FC2]" />
                        Đang tải danh sách CLB...
                      </td>
                    </tr>
                  ) : !(clubDirectory?.items?.length) ? (
                    <tr>
                      <td colSpan={isAdminSchool ? 6 : 7} className="px-3 py-8 text-center text-slate-500">
                        Chưa có danh sách CLB nào trong kỳ này. Hãy chuyển sang tab Nhập Excel CLB để tải lên.
                      </td>
                    </tr>
                  ) : (
                    (clubDirectory?.items || []).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-900">{item.student?.studentCode || '—'}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-800">{item.student?.fullName || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-600">{item.student?.class?.name || item.student?.class?.code || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-600">{item.student?.class?.faculty?.name || '—'}</td>
                        <td className="px-3 py-2.5 font-semibold text-[#1D6FC2]">{item.organizationName}</td>
                        <td className="px-3 py-2.5 text-slate-700">{item.roleTitle}</td>
                        {!isAdminSchool && (
                          <td className="px-3 py-2.5">
                            <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-[#1D6FC2]">
                              TC{item.criterionCode}
                            </span>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 1: NHẬP CĂN CỨ MỚI */}
      {activeTab === 'NEW_IMPORT' && !canImport && (
        <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
          {!currentTerm
            ? 'Chưa xác định được kỳ đánh giá.'
            : !isAdminSchool && !workflowEnabled
              ? 'Kỳ này áp dụng quy trình truyền thống. Có thể tra cứu các lô đã nhập trong lịch sử.'
              : isAdminSchool
                ? 'Chỉ nhập danh sách CLB khi kỳ đang mở hoặc đang thẩm định.'
                : 'Chỉ nhập căn cứ khi kỳ đang mở hoặc đang thẩm định.'}
        </p>
      )}
      {activeTab === 'NEW_IMPORT' && canImport && (
        <div className="space-y-6">
          {/* Card Bước 1: Chọn nguồn căn cứ (chỉ hiển thị cho Khoa; Admin CLB nhập trực tiếp) */}
          {!isAdminSchool && (
            <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
              <h2 className="text-sm font-bold font-heading text-[#0A0A0A] flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1D6FC2] text-[11px] font-bold text-white">
                  1
                </span>
                Chọn danh mục căn cứ cần nhập dữ liệu
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-3">
                {(Object.keys(CATEGORY_CONFIGS) as GroundingCategory[]).map((cat) => {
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
                      className={`cursor-pointer rounded-xl border p-4 transition text-left flex flex-col justify-between ${
                        isSelected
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
          )}

          {/* Card Bước 2: Tải file mẫu và Tải lên */}
          <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-sm font-bold font-heading text-[#0A0A0A] flex items-center gap-2">
              {!isAdminSchool && (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#1D6FC2] text-[11px] font-bold text-white">
                  2
                </span>
              )}
              {isAdminSchool ? 'Tải file mẫu Excel CLB & Tải lên danh sách thành viên' : 'Tải file mẫu Excel chuẩn & Tải lên dữ liệu'}
            </h2>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] px-4 py-2 text-xs font-semibold text-[#1D6FC2] hover:bg-[#E1EDF9] transition"
              >
                <Download className="h-4 w-4" />
                Tải file mẫu Excel ({isAdminSchool ? 'Template_Danh_sach_CLB_Truong.xlsx' : CATEGORY_CONFIGS[selectedCategory].templateFileName})
              </button>

              <label className="inline-flex items-center gap-2 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-4 py-2 text-xs font-semibold text-white cursor-pointer transition shadow-2xs">
                <UploadCloud className="h-4 w-4" />
                {isPreviewing ? 'Đang đọc và kiểm tra...' : 'Chọn file Excel để tải lên'}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileChange}
                  disabled={!termId || isConfirming}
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
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                        rowStatusFilter === filter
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
                      <th className="px-3 py-2">{isAdminSchool ? 'Tên CLB & Chức vụ' : 'Tiêu chí'}</th>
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
                          {isAdminSchool
                            ? ((row as any).data?.organizationName
                                ? `${(row as any).data.organizationName}${(row as any).data?.roleTitle ? ` (${(row as any).data.roleTitle})` : ''}`
                                : 'CLB')
                            : row.criterionCode
                              ? `TC${row.criterionCode}`
                              : 'Hoạt động'}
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
        <section className="rounded-xl border border-[#E8E8EC] bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#E8E8EC] pb-3">
            <div>
              <h2 className="text-sm font-bold font-heading text-[#0A0A0A]">
                Danh sách các lô căn cứ trong kỳ
              </h2>
              <p className="text-xs text-[#6B6B6B] mt-0.5">
                Theo dõi lịch sử nhập, số lượng bản ghi và thực hiện thu hồi lô khi có sai sót dữ liệu.
              </p>
            </div>
            <button
              type="button"
              onClick={loadBatches}
              disabled={loadingBatches}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8EC] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${loadingBatches ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>

          {loadingBatches ? (
            <div className="p-8 text-center text-xs text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1D6FC2] mb-2" />
              Đang tải danh sách lô căn cứ...
            </div>
          ) : batches.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Chưa có lô căn cứ nào được nhập trong kỳ này.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] text-[11px] font-bold text-[#475569] uppercase border-b border-[#E8E8EC]">
                  <tr>
                    <th className="px-3 py-2.5">Mã lô</th>
                    <th className="px-3 py-2.5">Loại căn cứ</th>
                    <th className="px-3 py-2.5">Nội dung / Nguồn</th>
                    <th className="px-3 py-2.5 text-center">Số bản ghi</th>
                    <th className="px-3 py-2.5">Người nhập</th>
                    <th className="px-3 py-2.5">Ngày nhập</th>
                    <th className="px-3 py-2.5 text-center">Trạng thái</th>
                    <th className="px-3 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8EC]">
                  {(isAdminSchool ? batches.filter((b) => b.type === 'CLUB_LEADERSHIP') : batches).map((batch) => {
                    const isRevoked = batch.status === 'REVOKED';
                    return (
                      <tr key={batch.id} className="hover:bg-slate-50">
                        <td className="px-3 py-3 font-mono text-[11px] font-semibold text-slate-800">
                          {batch.id.substring(0, 8)}…
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-semibold text-slate-900 block">
                            {batch.type === 'ACADEMIC'
                              ? 'Học vụ & Kỷ luật'
                              : batch.type === 'ACTIVITY'
                              ? 'Điểm danh hoạt động'
                              : 'Ban cán sự / CLB'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {batch.activity?.name ? (
                            <span className="font-medium text-[#1D6FC2]">{batch.activity.name}</span>
                          ) : (
                            batch.source || 'File tải lên'
                          )}
                        </td>
                        <td className="px-3 py-3 text-center font-bold text-slate-900">
                          {batch.validRows ?? batch.recordCount ?? 0}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {batch.creator?.fullName || 'Cán bộ Khoa'}
                        </td>
                        <td className="px-3 py-3 text-slate-500">
                          {new Date(batch.createdAt).toLocaleString('vi-VN')}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {isRevoked ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 border border-slate-200">
                              <XCircle className="h-3 w-3" /> Đã thu hồi
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" /> Có hiệu lực
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="Xem chi tiết lô"
                              aria-label="Xem chi tiết lô"
                              onClick={() => handleViewBatchDetails(batch.id)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Xuất Excel lô"
                              aria-label="Xuất Excel lô"
                              onClick={() => handleExportBatch(batch)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] text-[#1D6FC2] hover:bg-[#E1EDF9] transition"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            {!isRevoked && canImport && (
                              <button
                                type="button"
                                title="Thu hồi lô"
                                aria-label="Thu hồi lô"
                                onClick={() => {
                                  setRevokingBatch(batch);
                                  setRevokeReason('');
                                  setRevokeError('');
                                }}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal Xem chi tiết lô */}
      {selectedBatchDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full p-5 shadow-xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900">
                  Chi tiết lô căn cứ: {selectedBatchDetails.id}
                </h3>
                <p className="text-xs text-slate-500">
                  Loại: {selectedBatchDetails.type} · {selectedBatchDetails.validRows ?? selectedBatchDetails.recordCount ?? 0} bản ghi
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBatchDetails(null)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500 block">Nguồn dữ liệu:</span>
                  <span className="font-semibold text-slate-800">{selectedBatchDetails.source || '—'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Người nhập:</span>
                  <span className="font-semibold text-slate-800">
                    {selectedBatchDetails.creator?.fullName || selectedBatchDetails.importedBy?.fullName || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Ngày nhập:</span>
                  <span className="font-semibold text-slate-800">
                    {new Date(selectedBatchDetails.createdAt).toLocaleString('vi-VN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Trạng thái:</span>
                  <span className="font-semibold text-slate-800">{selectedBatchDetails.status}</span>
                </div>
              </div>

              {selectedBatchDetails.status === 'REVOKED' && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 space-y-1 text-rose-800">
                  <div className="font-semibold">Lô đã bị thu hồi:</div>
                  <div>Lý do: {selectedBatchDetails.revokeReason || '—'}</div>
                  <div className="text-[11px] text-rose-600">
                    Thu hồi lúc: {selectedBatchDetails.revokedAt ? new Date(selectedBatchDetails.revokedAt).toLocaleString('vi-VN') : '—'}
                  </div>
                </div>
              )}

              {(() => {
                const detailRecords = selectedBatchDetails.records || (selectedBatchDetails as any).groundingRecords || [];
                return Array.isArray(detailRecords) && detailRecords.length > 0 ? (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-60">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-2.5 py-2">MSSV</th>
                          <th className="px-2.5 py-2">Họ tên</th>
                          <th className="px-2.5 py-2">Lớp</th>
                          {!isAdminSchool && <th className="px-2.5 py-2">Tiêu chí</th>}
                          <th className="px-2.5 py-2">{isAdminSchool ? 'Tên CLB & Chức vụ' : 'Tổ chức / Nội dung'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detailRecords.slice(0, 100).map((r: any) => (
                          <tr key={r.id}>
                            <td className="px-2.5 py-1.5 font-mono font-semibold">{r.student?.studentCode || '—'}</td>
                            <td className="px-2.5 py-1.5">{r.student?.fullName || '—'}</td>
                            <td className="px-2.5 py-1.5 text-slate-600">{r.student?.class?.name || r.student?.class?.code || '—'}</td>
                            {!isAdminSchool && (
                              <td className="px-2.5 py-1.5 font-semibold text-[#1D6FC2]">
                                {r.criterionCode ? `TC${r.criterionCode}` : '—'}
                              </td>
                            )}
                            <td className="px-2.5 py-1.5 text-slate-600">
                              {r.organizationName ? `${r.organizationName} (${r.roleTitle || 'Thành viên'})` : r.source || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null;
              })()}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => handleExportBatch(selectedBatchDetails)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] text-xs font-semibold text-[#1D6FC2]"
              >
                <Download className="h-3.5 w-3.5" /> Xuất Excel
              </button>
              <button
                type="button"
                onClick={() => setSelectedBatchDetails(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Thu hồi lô */}
      {revokingBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
              <AlertCircle className="h-5 w-5" />
              Xác nhận thu hồi lô căn cứ
            </div>
            <p className="text-xs text-slate-600">
              Hành động này sẽ vô hiệu hóa toàn bộ các căn cứ trong lô{' '}
              <strong className="font-mono text-slate-900">{revokingBatch.id.substring(0, 8)}…</strong> và tự động tính toán lại điểm gợi ý của các sinh viên liên quan.
            </p>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-800 block">
                Lý do thu hồi (Tối thiểu 5 ký tự) *
              </label>
              <textarea
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Ví dụ: Nhầm lẫn file điểm rèn luyện của học kỳ trước..."
                rows={3}
                className="w-full rounded-lg border border-slate-200 p-2.5 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
            </div>

            {revokeError && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-xs text-rose-800">
                {revokeError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isRevoking}
                onClick={() => setRevokingBatch(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isRevoking || revokeReason.trim().length < 5}
                onClick={handleConfirmRevoke}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white disabled:opacity-40"
              >
                {isRevoking ? 'Đang thu hồi...' : 'Xác nhận thu hồi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default ImportGroundingData;
