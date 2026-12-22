import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UploadCloud,
  Users,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { apiClient } from '../../../lib/apiClient';
import type { ClubDirectoryResponse, ClubMemberRecord } from '../../../types';
import { toast } from '../../../components/ui/Toast';
import {
  ClubMemberModal,
  CreateClubModal,
  CreateClubState,
  DeleteClubMemberModal,
  MemberModalState,
} from './ClubModals';
import { ClubExcelImportModal } from './ClubExcelImportModal';
import { ClubHistoryModal } from './ClubHistoryModal';
import { exportClubMembersExcel, getClubSummary } from './clubUtils';

export const AdminClubsPage: React.FC = () => {
  const { activeTerm, terms } = useAuth();
  const [params] = useSearchParams();
  const termId = params.get('termId') || activeTerm?.id || '';
  const currentTerm =
    terms.find((t) => t.id === termId) ?? (activeTerm?.id === termId ? activeTerm : undefined);
  const canImport = Boolean(
    currentTerm && ['ACTIVE', 'REVIEWING'].includes(currentTerm.status) && !currentTerm.correctionOnly,
  );

  const [directory, setDirectory] = useState<ClubDirectoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [activeClub, setActiveClub] = useState('');

  const [clubModal, setClubModal] = useState<CreateClubState | null>(null);
  const [savingClub, setSavingClub] = useState(false);

  const [memberModal, setMemberModal] = useState<MemberModalState | null>(null);
  const [savingMember, setSavingMember] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ClubMemberRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [importTargetClub, setImportTargetClub] = useState<string | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const loadDirectory = async () => {
    if (!termId) return;
    setLoading(true);
    try {
      const data = await apiClient.listClubMembers(termId);
      setDirectory(data);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không tải được danh sách CLB.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDirectory();
  }, [termId]);

  const allItems = directory?.items || [];
  const clubsList = directory?.organizations || [];
  const totalFaculties = new Set(
    allItems.map((m) => m.student?.class?.faculty?.name).filter(Boolean),
  ).size;

  const q = search.trim().toLocaleLowerCase('vi');
  const filteredClubs = clubsList.filter((club) => {
    if (!q) return true;
    if (club.name.toLocaleLowerCase('vi').includes(q)) return true;
    return allItems.some(
      (m) =>
        m.organizationName.trim() === club.name.trim() &&
        [m.student?.studentCode, m.student?.fullName, m.student?.class?.name, m.student?.class?.code]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('vi')
          .includes(q),
    );
  });

  const activeClubMembers = activeClub
    ? allItems.filter((m) => {
        if (m.organizationName.trim() !== activeClub.trim()) return false;
        if (!q) return true;
        return [m.student?.studentCode, m.student?.fullName, m.student?.class?.name, m.student?.class?.code, m.roleTitle]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('vi')
          .includes(q);
      })
    : [];

  const handleExportExcel = (clubFilter?: string) => {
    const target = clubFilter ?? activeClub;
    const rows = target
      ? allItems.filter((m) => m.organizationName.trim() === target.trim())
      : allItems;
    if (!rows.length) {
      toast.error('Chưa có thành viên nào để xuất Excel.');
      return;
    }
    exportClubMembersExcel(rows, target || undefined);
  };

  const openAddMemberModal = (defaultClub = activeClub) => {
    const matched = clubsList.some((c) => c.name === defaultClub);
    setMemberModal({
      mode: 'CREATE',
      studentCode: '',
      selectedClubOption: matched ? defaultClub : clubsList[0]?.name || '__CUSTOM__',
      customClubName: matched ? '' : defaultClub,
      roleTitle: 'Thành viên',
      note: '',
    });
  };

  const handleCreateClub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clubModal || savingClub) return;
    const clubName = clubModal.clubName.trim();
    const studentCode = clubModal.studentCode.trim();
    if (!clubName || !studentCode) {
      toast.error('Vui lòng nhập Tên CLB và MSSV thành viên đầu tiên.');
      return;
    }
    setSavingClub(true);
    try {
      await apiClient.createClubMember({
        termId,
        studentCode,
        organizationName: clubName,
        roleTitle: clubModal.roleTitle.trim() || 'Thành viên',
        note: clubModal.note.trim() || undefined,
      });
      toast.success(`Đã tạo "${clubName}" và thêm thành viên đầu tiên.`);
      setClubModal(null);
      await loadDirectory();
      setActiveClub(clubName);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không tạo được CLB.');
    } finally {
      setSavingClub(false);
    }
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberModal || savingMember) return;
    const organizationName =
      memberModal.selectedClubOption === '__CUSTOM__'
        ? memberModal.customClubName.trim()
        : memberModal.selectedClubOption.trim();
    const roleTitle = memberModal.roleTitle.trim();
    if (!organizationName || !roleTitle) {
      toast.error('Vui lòng chọn/nhập Tên CLB và Chức vụ.');
      return;
    }
    setSavingMember(true);
    try {
      if (memberModal.mode === 'CREATE') {
        if (!memberModal.studentCode.trim()) {
          toast.error('Vui lòng nhập MSSV.');
          setSavingMember(false);
          return;
        }
        await apiClient.createClubMember({
          termId,
          studentCode: memberModal.studentCode.trim(),
          organizationName,
          roleTitle,
          note: memberModal.note.trim() || undefined,
        });
        toast.success('Đã thêm thành viên CLB.');
      } else if (memberModal.id) {
        await apiClient.updateClubMember(memberModal.id, {
          organizationName,
          roleTitle,
          note: memberModal.note.trim(),
        });
        toast.success('Đã cập nhật thông tin thành viên.');
      }
      setMemberModal(null);
      await loadDirectory();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không lưu được thông tin thành viên.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiClient.deleteClubMember(deleteTarget.id);
      toast.success(
        `Đã xóa ${deleteTarget.student?.fullName || deleteTarget.student?.studentCode} khỏi ${deleteTarget.organizationName}.`,
      );
      setDeleteTarget(null);
      await loadDirectory();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Không xóa được thành viên này.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 font-sans">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8E8EC] pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-heading text-[#0A0A0A] tracking-tight">
            Quản lý Câu lạc bộ (CLB)
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#6B6B6B]">
            {activeClub
              ? `Danh sách sinh viên đang tham gia ${activeClub}.`
              : 'Chọn một CLB để xem danh sách sinh viên hoặc tạo CLB mới, thêm thành viên và nhập/xuất Excel.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canImport && (
            <>
              <button
                type="button"
                onClick={() =>
                  setClubModal({
                    step: 1,
                    clubName: '',
                    studentCode: '',
                    roleTitle: 'Chủ nhiệm CLB',
                    note: '',
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-3 py-2 text-xs font-semibold text-[#1D6FC2] transition"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm CLB
              </button>
              <button
                type="button"
                onClick={() => openAddMemberModal(activeClub)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8EC] bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition"
              >
                <Plus className="h-3.5 w-3.5 text-[#1D6FC2]" />
                Thêm thành viên
              </button>
              <button
                type="button"
                onClick={() => setImportTargetClub(activeClub)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] px-3.5 py-2 text-xs font-semibold text-white transition shadow-2xs"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                Nhập Excel
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleExportExcel(activeClub)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8EC] bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất Excel
          </button>
          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8E8EC] bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition"
          >
            <History className="h-3.5 w-3.5" />
            Lịch sử nhập
          </button>
        </div>
      </header>

      {!canImport && currentTerm && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-800">
          Kỳ đánh giá không ở trạng thái mở/thẩm định — chỉ xem và xuất Excel.
        </div>
      )}

      {!activeClub && (
        <div className="rounded-xl border border-[#E8E8EC] bg-[#FAFAFA] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#1D6FC2]" />
              <strong className="text-slate-900">{clubsList.length}</strong> CLB / Nhóm hoạt động
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-emerald-600" />
              <strong className="text-slate-900">{allItems.length}</strong> lượt thành viên
            </span>
            <span>
              <strong className="text-slate-900">{totalFaculties}</strong> Khoa có sinh viên tham gia
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Bấm vào từng dòng CLB để xem chi tiết sinh viên và thêm/sửa/xóa.
          </span>
        </div>
      )}

      <section className="rounded-xl border border-[#E8E8EC] bg-white p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {activeClub ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveClub('');
                  setSearch('');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E8E8EC] bg-slate-50 hover:bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Tất cả CLB
              </button>
              <span className="text-sm font-bold text-[#0A0A0A]">{activeClub}</span>
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-[#1D6FC2]">
                {activeClubMembers.length} thành viên
              </span>
            </div>
          ) : (
            <span className="text-sm font-bold text-[#0A0A0A]">
              Danh sách các CLB trong trường ({filteredClubs.length})
            </span>
          )}

          <div className="flex items-center gap-2 flex-1 sm:flex-initial">
            <div className="relative flex-1 sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={activeClub ? 'Tìm MSSV, họ tên, lớp...' : 'Tìm tên CLB hoặc MSSV...'}
                className="w-full rounded-lg border border-[#E8E8EC] pl-8 pr-3 py-1.5 text-xs focus:border-[#1D6FC2] focus:outline-none"
              />
            </div>
            <button
              type="button"
              title="Làm mới"
              onClick={() => void loadDirectory()}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E8E8EC] bg-white text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {!activeClub ? (
          <div className="overflow-x-auto border border-[#E8E8EC] rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFAFA] text-[11px] font-bold text-[#475569] uppercase border-b border-[#E8E8EC]">
                <tr>
                  <th className="px-3.5 py-2.5">Tên CLB / Đội / Nhóm</th>
                  <th className="px-3.5 py-2.5 text-center">Thành viên</th>
                  <th className="px-3.5 py-2.5">Ban chủ nhiệm</th>
                  <th className="px-3.5 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8EC]">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-10 text-center text-slate-500">
                      <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-[#1D6FC2]" />
                      Đang tải danh sách CLB...
                    </td>
                  </tr>
                ) : filteredClubs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-10 text-center text-slate-500">
                      Chưa có CLB nào trong kỳ này. Bấm <strong>Thêm CLB</strong> hoặc <strong>Nhập Excel</strong> để tạo mới.
                    </td>
                  </tr>
                ) : (
                  filteredClubs.map((club) => {
                    const info = getClubSummary(club.name, allItems);
                    return (
                      <tr
                        key={club.name}
                        onClick={() => {
                          setActiveClub(club.name);
                          setSearch('');
                        }}
                        className="hover:bg-slate-50 cursor-pointer transition"
                      >
                        <td className="px-3.5 py-3">
                          <div className="flex items-center gap-2 font-bold text-[#1D6FC2]">
                            <Building2 className="h-4 w-4 shrink-0" />
                            <span>{club.name}</span>
                          </div>
                          <span className="text-[11px] text-slate-500 block mt-0.5 pl-6">
                            {info.facultyCount} Khoa tham gia · Cập nhật {info.latestDateText}
                          </span>
                        </td>
                        <td className="px-3.5 py-3 text-center">
                          <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-[#1D6FC2]">
                            {club.count} SV
                          </span>
                        </td>
                        <td className="px-3.5 py-3 text-slate-700 font-medium">{info.leadersText}</td>
                        <td className="px-3.5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="Xuất Excel CLB này"
                              onClick={() => handleExportExcel(club.name)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveClub(club.name);
                                setSearch('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-[#C2DBF2] bg-[#F0F6FC] hover:bg-[#E1EDF9] px-2.5 py-1 text-[11px] font-semibold text-[#1D6FC2]"
                            >
                              Xem thành viên
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#E8E8EC] rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFAFA] text-[11px] font-bold text-[#475569] uppercase border-b border-[#E8E8EC]">
                <tr>
                  <th className="px-3 py-2.5">MSSV</th>
                  <th className="px-3 py-2.5">Họ tên</th>
                  <th className="px-3 py-2.5">Lớp</th>
                  <th className="px-3 py-2.5">Khoa</th>
                  <th className="px-3 py-2.5">Chức vụ</th>
                  <th className="px-3 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8E8EC]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-slate-500">
                      <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-[#1D6FC2]" />
                      Đang tải thành viên...
                    </td>
                  </tr>
                ) : activeClubMembers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-slate-500">
                      Không tìm thấy thành viên phù hợp trong CLB này.
                    </td>
                  </tr>
                ) : (
                  activeClubMembers.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono font-bold text-slate-900">
                        {item.student?.studentCode || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-800">{item.student?.fullName || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {item.student?.class?.name || item.student?.class?.code || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{item.student?.class?.faculty?.name || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-700 font-medium">{item.roleTitle}</td>
                      <td className="px-3 py-2.5 text-right">
                        {canImport ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="Sửa thành viên"
                              aria-label="Sửa thành viên"
                              onClick={() => {
                                const matched = clubsList.some((c) => c.name === item.organizationName);
                                setMemberModal({
                                  mode: 'EDIT',
                                  id: item.id,
                                  studentCode: item.student?.studentCode || '',
                                  studentName: item.student?.fullName || '',
                                  selectedClubOption: matched ? item.organizationName : '__CUSTOM__',
                                  customClubName: matched ? '' : item.organizationName,
                                  roleTitle: item.roleTitle,
                                  note: item.note || '',
                                });
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Xóa khỏi CLB"
                              aria-label="Xóa khỏi CLB"
                              onClick={() => setDeleteTarget(item)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <datalist id="club-role-suggestions">
        <option value="Chủ nhiệm CLB" />
        <option value="Phó chủ nhiệm" />
        <option value="Ủy viên BCN" />
        <option value="Thành viên" />
      </datalist>

      {clubModal && (
        <CreateClubModal
          state={clubModal}
          saving={savingClub}
          onChange={setClubModal}
          onSubmit={handleCreateClub}
          onSwitchToExcel={(name) => {
            setClubModal(null);
            setImportTargetClub(name);
          }}
          onClose={() => setClubModal(null)}
        />
      )}

      {memberModal && (
        <ClubMemberModal
          state={memberModal}
          clubsList={clubsList}
          saving={savingMember}
          onChange={setMemberModal}
          onSubmit={handleSaveMember}
          onClose={() => setMemberModal(null)}
        />
      )}

      {deleteTarget && (
        <DeleteClubMemberModal
          target={deleteTarget}
          deleting={deleting}
          onConfirm={handleConfirmDelete}
          onClose={() => setDeleteTarget(null)}
        />
      )}

      {importTargetClub !== null && (
        <ClubExcelImportModal
          termId={termId}
          initialTargetClub={importTargetClub}
          clubsList={clubsList}
          onImported={async (savedClub) => {
            await loadDirectory();
            if (savedClub) setActiveClub(savedClub);
          }}
          onClose={() => setImportTargetClub(null)}
        />
      )}

      {showHistoryModal && (
        <ClubHistoryModal
          termId={termId}
          canImport={canImport}
          onChanged={loadDirectory}
          onClose={() => setShowHistoryModal(false)}
        />
      )}
    </div>
  );
};

export default AdminClubsPage;
