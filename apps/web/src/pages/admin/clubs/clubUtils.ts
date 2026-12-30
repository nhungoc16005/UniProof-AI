import * as XLSX from 'xlsx';
import type { ClubMemberRecord, GroundingImportBatch } from '../../../types';

export type ClubPreviewRow = {
  studentCode: string;
  fullName?: string;
  className?: string;
  criterionCode: string;
  organizationName: string;
  roleTitle: string;
  source?: string;
  note?: string;
};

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

export function pickCol(row: Record<string, any>, aliases: string[]): string {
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

export function getClubSummary(clubName: string, allItems: ClubMemberRecord[]) {
  const members = allItems.filter((m) => m.organizationName.trim() === clubName.trim());
  const faculties = new Set(members.map((m) => m.student?.class?.faculty?.name).filter(Boolean));
  const leaders = members.filter((m) =>
    /chủ nhiệm|phó|trưởng|bí thư|đội trưởng/i.test(m.roleTitle),
  );
  const latestTimestamp = members.reduce((max, m) => {
    const ts = new Date(m.createdAt).getTime();
    return Number.isFinite(ts) && ts > max ? ts : max;
  }, 0);

  return {
    members,
    facultyCount: faculties.size,
    leadersText:
      leaders
        .slice(0, 2)
        .map((m) => m.student?.fullName || m.student?.studentCode)
        .filter(Boolean)
        .join(', ') || '-',
    latestDateText: latestTimestamp ? new Date(latestTimestamp).toLocaleDateString('vi-VN') : '-',
  };
}

export function exportClubMembersExcel(items: ClubMemberRecord[], clubName?: string) {
  const wb = XLSX.utils.book_new();
  const rows = items.map((m, idx) => ({
    STT: idx + 1,
    MSSV: m.student?.studentCode || '',
    Ho_va_ten: m.student?.fullName || '',
    Lop: m.student?.class?.name || m.student?.class?.code || '',
    Khoa: m.student?.class?.faculty?.name || '',
    Ten_CLB: m.organizationName,
    Chuc_vu: m.roleTitle,
    Ghi_chu: m.note || '',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Danh_sach_CLB');
  const slug = clubName ? clubName.replace(/\s+/g, '_') : 'Tat_ca_CLB';
  XLSX.writeFile(wb, `Danh_sach_CLB_${slug}.xlsx`);
}

export function downloadClubTemplateExcel() {
  const wb = XLSX.utils.book_new();
  const sample = [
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
      Ghi_chu: 'Sinh hoạt định kỳ',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  XLSX.utils.book_append_sheet(wb, ws, 'Danh_sach_CLB');
  XLSX.writeFile(wb, 'Template_Danh_sach_CLB_Truong.xlsx');
}

export function exportBatchDetailsExcel(batch: GroundingImportBatch, details: GroundingImportBatch) {
  const anyDetails = details as any;
  const records =
    (Array.isArray(details.records) && details.records.length ? details.records : null) ||
    (Array.isArray(anyDetails.groundingRecords) && anyDetails.groundingRecords.length ? anyDetails.groundingRecords : null) || [
      ...(Array.isArray(anyDetails.clubLeadershipGroundings) ? anyDetails.clubLeadershipGroundings : []),
      ...(Array.isArray(anyDetails.academicGroundings) ? anyDetails.academicGroundings : []),
      ...(Array.isArray(anyDetails.activityParticipants) ? anyDetails.activityParticipants : []),
    ];
  if (!records.length) return false;
  const wb = XLSX.utils.book_new();
  const rows = records.map((r: any, idx: number) => ({
    STT: idx + 1,
    MSSV: r.student?.studentCode || '',
    Ho_va_ten: r.student?.fullName || '',
    Lop: r.student?.class?.name || r.student?.class?.code || '',
    Ten_CLB: r.organizationName || '',
    Chuc_vu: r.roleTitle || '',
    Trang_thai: r.status || details.status,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Chi_tiet_CLB');
  XLSX.writeFile(wb, `Lo_CLB_${batch.id.substring(0, 8)}.xlsx`);
  return true;
}
