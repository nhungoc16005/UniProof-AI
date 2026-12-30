import React, { useState, useEffect, useMemo } from 'react';
import { User, Faculty, Class, Role } from '../../types';
import { apiClient } from '../../lib/apiClient';
import {
  Search,
  Plus,
  KeyRound,
  Lock,
  Unlock,
  Building2,
  GraduationCap,
  Users,
  ShieldCheck,
  RefreshCw,
  X,
  Edit3,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  FolderTree,
  ArrowLeft,
  Trash2,
  Layers,
  School,
  FileSpreadsheet,
  AlertCircle,
} from 'lucide-react';
import { ProfileDataIssues } from './ProfileDataIssues';
import { toast } from '../../components/ui/Toast';
import {
  ClassModal,
  CreateUserModal,
  EditUserModal,
  FacultyModal,
  ResetPasswordModals,
} from '../../components/admin/UserFormModals';
import { UserImportModal } from '../../components/admin/UserImportModal';

export const UserManagement: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [classes, setClasses] = useState<Class[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [userPage, setUserPage] = useState(1);

  const [viewMode, setViewMode] = useState<'HIERARCHY' | 'FLAT' | 'ISSUES'>('HIERARCHY');

  // Drilldown state
  const [drillLevel, setDrillLevel] = useState<'FACULTIES' | 'CLASSES' | 'STUDENTS'>('FACULTIES');
  const [currentFaculty, setCurrentFaculty] = useState<Faculty | null>(null);
  const [currentClass, setCurrentClass] = useState<Class | null>(null);

  // Flat search & filters
  const [selectedFaculty, setSelectedFaculty] = useState<string>('ALL');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedRole, setSelectedRole] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    setUserPage(1);
  }, [selectedFaculty, selectedClass, selectedRole, searchTerm]);

  // User modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [temporaryCredential, setTemporaryCredential] = useState<{ email: string; password: string } | null>(null);

  // Faculty modal state
  const [showFacultyModal, setShowFacultyModal] = useState(false);
  const [editingFaculty, setEditingFaculty] = useState<Faculty | null>(null);
  const [facultyFormCode, setFacultyFormCode] = useState('');
  const [facultyFormName, setFacultyFormName] = useState('');

  // Class modal state
  const [showClassModal, setShowClassModal] = useState(false);
  const [editingClass, setEditingClass] = useState<Class | null>(null);
  const [classFormCode, setClassFormCode] = useState('');
  const [classFormName, setClassFormName] = useState('');
  const [classFormCohort, setClassFormCohort] = useState('K21');
  const [classFormFacultyId, setClassFormFacultyId] = useState('');

  // Create user form state
  const [newFullName, setNewFullName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('STUDENT');
  const [newStudentCode, setNewStudentCode] = useState('');
  const [newFacultyId, setNewFacultyId] = useState('');
  const [newClassId, setNewClassId] = useState('');

  // Import modal
  const [showImportModal, setShowImportModal] = useState(false);

  const loadMasterData = async () => {
    try {
      setIsLoading(true);
      setLoadError('');
      const [uList, fList, cList] = await Promise.all([
        apiClient.getAllUsers(),
        apiClient.getFaculties(),
        apiClient.getClasses(),
      ]);
      setUsers(uList);
      setFaculties(fList);
      setClasses(cList);
    } catch {
      setLoadError('Không tải được đầy đủ tài khoản và đơn vị. Vui lòng thử lại.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadMasterData();
  }, []);

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    try {
      setResetBusy(true);
      const result = await apiClient.resetUserPassword(resetTarget.id);
      setTemporaryCredential({ email: result.user.email, password: result.temporaryPassword });
      setResetTarget(null);
      setUsers((current) =>
        current.map((item) => (item.id === result.user.id ? { ...item, isFirstLogin: true } : item))
      );
    } catch (error: any) {
      setLoadError(error.response?.data?.error?.message || 'Không cấp lại được mật khẩu.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleFacultyFilterChange = (facId: string) => {
    setSelectedFaculty(facId);
    if (facId !== 'ALL') {
      const classBelongs = classes.find((c) => c.id === selectedClass && c.facultyId === facId);
      if (!classBelongs) setSelectedClass('ALL');
    }
  };

  const availableClassesInFilter = useMemo(() => {
    if (selectedFaculty === 'ALL') return classes;
    return classes.filter((c) => c.facultyId === selectedFaculty);
  }, [classes, selectedFaculty]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (selectedRole !== 'ALL' && u.role !== selectedRole) return false;
      if (selectedFaculty !== 'ALL') {
        const staffFacMatch = u.facultyId === selectedFaculty;
        const studentFacMatch =
          u.class?.facultyId === selectedFaculty || u.class?.faculty?.id === selectedFaculty;
        if (!staffFacMatch && !studentFacMatch) return false;
      }
      if (selectedClass !== 'ALL' && u.classId !== selectedClass) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const matchName = u.fullName.toLowerCase().includes(q);
        const matchEmail = u.email.toLowerCase().includes(q);
        const matchCode = u.studentCode ? u.studentCode.toLowerCase().includes(q) : false;
        const matchClassName = u.class?.code ? u.class.code.toLowerCase().includes(q) : false;
        if (!matchName && !matchEmail && !matchCode && !matchClassName) return false;
      }
      return true;
    });
  }, [users, selectedRole, selectedFaculty, selectedClass, searchTerm]);

  const stats = useMemo(() => {
    const total = users.length;
    const students = users.filter((u) => u.role === 'STUDENT').length;
    const staff = users.filter((u) => u.role === 'STAFF').length;
    const admins = users.filter((u) => u.role === 'ADMIN').length;
    const active = users.filter((u) => u.isActive).length;
    return { total, students, staff, admins, active, locked: total - active };
  }, [users]);

  const getFacultyStats = (facultyId: string) => {
    const facClasses = classes.filter((c) => c.facultyId === facultyId);
    const classIds = new Set(facClasses.map((c) => c.id));
    const facStudents = users.filter(
      (u) => u.role === 'STUDENT' && u.classId && classIds.has(u.classId)
    );
    const facStaff = users.filter((u) => u.role === 'STAFF' && u.facultyId === facultyId);
    return {
      classCount: facClasses.length,
      studentCount: facStudents.length,
      staffCount: facStaff.length,
    };
  };

  const getClassStats = (classId: string) => {
    const classStudents = users.filter((u) => u.role === 'STUDENT' && u.classId === classId);
    const activeCount = classStudents.filter((u) => u.isActive).length;
    return {
      studentCount: classStudents.length,
      activeCount,
      lockedCount: classStudents.length - activeCount,
    };
  };

  const handleToggleActive = async (id: string, currentActive: boolean) => {
    const actionLabel = currentActive ? 'khóa' : 'mở khóa';
    if (!window.confirm(`Bạn có chắc chắn muốn ${actionLabel} tài khoản này?`)) return;
    setIsSubmitting(true);
    try {
      await apiClient.updateUser(id, { isActive: !currentActive });
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, isActive: !currentActive } : u)));
      toast.success(`Đã ${actionLabel} tài khoản.`);
    } catch (err) {
      console.error('Lỗi cập nhật trạng thái người dùng', err);
      toast.error('Không thể cập nhật trạng thái tài khoản.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Drilldown handlers
  const handleEnterFaculty = (fac: Faculty) => {
    setCurrentFaculty(fac);
    setDrillLevel('CLASSES');
  };

  const handleEnterClass = (cls: Class) => {
    setCurrentClass(cls);
    setDrillLevel('STUDENTS');
  };

  const handleBackToFaculties = () => {
    setCurrentClass(null);
    setCurrentFaculty(null);
    setDrillLevel('FACULTIES');
  };

  const handleBackToClasses = () => {
    setCurrentClass(null);
    setDrillLevel('CLASSES');
  };

  const handleOpenCreateUserModal = (
    prefilledRole?: Role,
    prefilledFacultyId?: string,
    prefilledClassId?: string
  ) => {
    setNewFullName('');
    setNewEmail('');
    setNewRole(prefilledRole || 'STUDENT');
    setNewStudentCode('');
    setNewFacultyId(prefilledFacultyId || currentFaculty?.id || faculties[0]?.id || '');
    setNewClassId(prefilledClassId || currentClass?.id || classes[0]?.id || '');
    setModalError('');
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (!newFullName.trim() || !newEmail.trim()) {
      setModalError('Vui lòng nhập đầy đủ Họ và tên và Email.');
      return;
    }
    if (newRole === 'STUDENT') {
      if (!newStudentCode.trim()) {
        setModalError('Sinh viên bắt buộc phải có Mã số sinh viên (MSSV).');
        return;
      }
      if (!newClassId) {
        setModalError('Sinh viên bắt buộc phải được gán vào một Lớp sinh hoạt.');
        return;
      }
    }
    if (newRole === 'STAFF' && !newFacultyId) {
      setModalError('Cán bộ Khoa bắt buộc phải được gán vào Khoa phụ trách.');
      return;
    }

    try {
      setIsSubmitting(true);
      const payload: any = {
        fullName: newFullName.trim(),
        email: newEmail.trim().toLowerCase(),
        role: newRole,
      };
      if (newRole === 'STUDENT') {
        payload.studentCode = newStudentCode.trim();
        payload.classId = newClassId;
      } else if (newRole === 'STAFF') {
        payload.facultyId = newFacultyId;
      }
      const result = await apiClient.createUser(payload);
      const created = result.user;
      const enrichedUser: User = {
        ...created,
        class: classes.find((c) => c.id === payload.classId),
        faculty: faculties.find((f) => f.id === payload.facultyId),
      };
      setUsers((prev) => [enrichedUser, ...prev]);
      setShowCreateModal(false);
      if (result.temporaryPassword) {
        setTemporaryCredential({ email: created.email, password: result.temporaryPassword });
      } else {
        toast.success(`Đã tạo thành công tài khoản: ${enrichedUser.fullName} (${enrichedUser.email})`);
      }
    } catch (err: any) {
      console.error('Lỗi tạo người dùng', err);
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error?.message ||
        err.message ||
        'Không thể tạo người dùng.';
      setModalError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      setIsSubmitting(true);
      const payload: any = {
        fullName: editingUser.fullName.trim(),
        email: editingUser.email.trim().toLowerCase(),
        isActive: editingUser.isActive,
      };
      if (editingUser.role === 'STUDENT') {
        payload.studentCode = editingUser.studentCode?.trim();
        payload.classId = editingUser.classId;
      } else if (editingUser.role === 'STAFF') {
        payload.facultyId = editingUser.facultyId;
      }
      await apiClient.updateUser(editingUser.id, payload);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === editingUser.id
            ? {
                ...u,
                fullName: editingUser.fullName,
                email: editingUser.email,
                studentCode: editingUser.studentCode,
                classId: editingUser.classId,
                facultyId: editingUser.facultyId,
                isActive: editingUser.isActive,
                class: classes.find((c) => c.id === editingUser.classId),
                faculty: faculties.find((f) => f.id === editingUser.facultyId),
              }
            : u
        )
      );
      setEditingUser(null);
      toast.success('Đã cập nhật thông tin tài khoản thành công!');
    } catch (err: any) {
      console.error('Lỗi cập nhật người dùng', err);
      toast.error('Không thể cập nhật người dùng.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Faculty CRUD
  const handleOpenCreateFaculty = () => {
    setEditingFaculty(null);
    setFacultyFormCode('');
    setFacultyFormName('');
    setShowFacultyModal(true);
  };

  const handleOpenEditFaculty = (fac: Faculty) => {
    setEditingFaculty(fac);
    setFacultyFormCode(fac.code);
    setFacultyFormName(fac.name);
    setShowFacultyModal(true);
  };

  const handleSaveFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!facultyFormCode.trim() || !facultyFormName.trim()) {
      toast.error('Vui lòng nhập đầy đủ Mã Khoa và Tên Khoa.');
      return;
    }
    try {
      setIsSubmitting(true);
      if (editingFaculty) {
        const updated = await apiClient.updateFaculty(editingFaculty.id, {
          code: facultyFormCode.trim().toUpperCase(),
          name: facultyFormName.trim(),
        });
        setFaculties((prev) => prev.map((f) => (f.id === editingFaculty.id ? { ...f, ...updated } : f)));
        if (currentFaculty?.id === editingFaculty.id) {
          setCurrentFaculty((prev) => (prev ? { ...prev, ...updated } : null));
        }
        toast.success('Đã cập nhật Khoa thành công.');
      } else {
        const created = await apiClient.createFaculty({
          code: facultyFormCode.trim().toUpperCase(),
          name: facultyFormName.trim(),
        });
        setFaculties((prev) => [...prev, created]);
        toast.success(`Đã thêm Khoa: ${created.name}`);
      }
      setShowFacultyModal(false);
    } catch (err: any) {
      console.error('Lỗi lưu Khoa', err);
      toast.error(err.response?.data?.message || 'Không thể lưu thông tin Khoa.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteFaculty = async (fac: Faculty) => {
    if (
      !window.confirm(
        `Bạn có chắc chắn muốn khóa Khoa "${fac.name}" (${fac.code})?\nLưu ý: Chỉ xóa được khi Khoa không còn Lớp và Cán bộ.`
      )
    ) {
      return;
    }
    try {
      await apiClient.deleteFaculty(fac.id);
      setFaculties((prev) => prev.filter((f) => f.id !== fac.id));
      toast.success('Đã xóa Khoa thành công.');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể xóa Khoa này.');
    }
  };

  // Class CRUD
  const handleOpenCreateClass = (facId?: string) => {
    setEditingClass(null);
    setClassFormCode('');
    setClassFormName('');
    setClassFormCohort('K21');
    setClassFormFacultyId(facId || currentFaculty?.id || faculties[0]?.id || '');
    setShowClassModal(true);
  };

  const handleOpenEditClass = (cls: Class) => {
    setEditingClass(cls);
    setClassFormCode(cls.code);
    setClassFormName(cls.name || '');
    setClassFormCohort(cls.cohort);
    setClassFormFacultyId(cls.facultyId);
    setShowClassModal(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classFormCode.trim() || !classFormFacultyId) {
      toast.error('Vui lòng nhập Mã Lớp và chọn Khoa trực thuộc.');
      return;
    }
    try {
      setIsSubmitting(true);
      if (editingClass) {
        const updated = await apiClient.updateClass(editingClass.id, {
          code: classFormCode.trim().toUpperCase(),
          name: classFormName.trim() || classFormCode.trim().toUpperCase(),
          cohort: classFormCohort.trim(),
          facultyId: classFormFacultyId,
        });
        setClasses((prev) => prev.map((c) => (c.id === editingClass.id ? { ...c, ...updated } : c)));
        if (currentClass?.id === editingClass.id) {
          setCurrentClass((prev) => (prev ? { ...prev, ...updated } : null));
        }
        toast.success('Đã cập nhật Lớp sinh hoạt thành công.');
      } else {
        const created = await apiClient.createClass({
          code: classFormCode.trim().toUpperCase(),
          name: classFormName.trim() || classFormCode.trim().toUpperCase(),
          cohort: classFormCohort.trim(),
          facultyId: classFormFacultyId,
        });
        setClasses((prev) => [...prev, created]);
        toast.success(`Đã thêm Lớp sinh hoạt: ${created.code}`);
      }
      setShowClassModal(false);
    } catch (err: any) {
      console.error('Lỗi lưu Lớp', err);
      toast.error(err.response?.data?.message || 'Không thể lưu thông tin Lớp.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClass = async (cls: Class) => {
    if (
      !window.confirm(
        `Bạn có chắc chắn muốn xóa Lớp "${cls.code}"?\nLưu ý: Chỉ xóa được khi Lớp không còn sinh viên.`
      )
    ) {
      return;
    }
    try {
      await apiClient.deleteClass(cls.id);
      setClasses((prev) => prev.filter((c) => c.id !== cls.id));
      toast.success('Đã xóa Lớp sinh hoạt thành công.');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể xóa Lớp này.');
    }
  };

  const totalUserPages = Math.max(1, Math.ceil(filteredUsers.length / 25));
  const pagedUsers = filteredUsers.slice((userPage - 1) * 25, userPage * 25);

  const renderUserRowActions = (u: User) => (
    <div className="inline-flex items-center justify-end gap-1">
      <button
        type="button"
        onClick={() => setEditingUser(u)}
        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
        title="Sửa thông tin"
      >
        <Edit3 className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        disabled={isSubmitting}
        onClick={() => handleToggleActive(u.id, u.isActive)}
        className={`p-1.5 rounded-lg transition cursor-pointer disabled:opacity-40 ${
          u.isActive ? 'text-amber-500 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'
        }`}
        title={u.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
      >
        {u.isActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
      </button>
      <button
        type="button"
        onClick={() => setResetTarget(u)}
        className="p-1.5 text-slate-400 hover:text-[#1D6FC2] hover:bg-blue-50 rounded-lg transition cursor-pointer"
        title="Cấp lại mật khẩu tạm"
      >
        <KeyRound className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const renderStatusPill = (isActive: boolean) =>
    isActive ? (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/80">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        <span>Hoạt động</span>
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200/80">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
        <span>Bị khóa</span>
      </span>
    );

  return (
    <div className="space-y-4 pb-10">
      {/* 1. Header chuẩn Admin */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold font-heading text-slate-900 tracking-tight">
            Tài khoản &amp; Đơn vị
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Quản lý cơ cấu Khoa, Lớp sinh hoạt và tài khoản Sinh viên, Cán bộ, Quản trị viên
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadMasterData()}
            disabled={isLoading}
            className="inline-flex items-center justify-center h-9 w-9 bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 rounded-xl transition cursor-pointer"
            title="Tải lại dữ liệu"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Import Excel</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenCreateUserModal()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm tài khoản</span>
          </button>
        </div>
      </div>

      {/* 2. 4 KPI Cards gọn đồng bộ Admin */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white border border-slate-200 border-t-[3px] border-t-[#1D6FC2] rounded-xl p-3 shadow-2xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Tổng tài khoản</span>
            <div className="h-7 w-7 rounded-lg bg-blue-50 text-[#1D6FC2] border border-blue-100 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold font-heading text-slate-900 tabular-nums">{stats.total}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>{stats.active} hoạt động</span>
            <span className="text-slate-300">·</span>
            <span>{stats.locked} khóa</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 border-t-[3px] border-t-sky-500 rounded-xl p-3 shadow-2xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Khoa / Đơn vị</span>
            <div className="h-7 w-7 rounded-lg bg-sky-50 text-sky-600 border border-sky-100 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold font-heading text-sky-700 tabular-nums">{faculties.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Đơn vị quản lý đào tạo</div>
        </div>

        <div className="bg-white border border-slate-200 border-t-[3px] border-t-emerald-500 rounded-xl p-3 shadow-2xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Lớp sinh hoạt</span>
            <div className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold font-heading text-emerald-700 tabular-nums">{classes.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{stats.students} sinh viên ghi danh</div>
        </div>

        <div className="bg-white border border-slate-200 border-t-[3px] border-t-purple-500 rounded-xl p-3 shadow-2xs">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">Cán bộ &amp; Admin</span>
            <div className="h-7 w-7 rounded-lg bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold font-heading text-purple-700 tabular-nums">
            {stats.staff + stats.admins}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {stats.staff} Cán bộ Khoa · {stats.admins} Admin
          </div>
        </div>
      </div>

      {/* 3. Tab điều hướng chế độ xem */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/80">
          <button
            type="button"
            onClick={() => setViewMode('HIERARCHY')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              viewMode === 'HIERARCHY'
                ? 'bg-white text-[#1D6FC2] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5" />
            <span>Cơ cấu Khoa &amp; Lớp</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('FLAT')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              viewMode === 'FLAT'
                ? 'bg-white text-[#1D6FC2] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Tra cứu toàn trường ({users.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('ISSUES')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              viewMode === 'ISSUES'
                ? 'bg-white text-[#1D6FC2] shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            <span>Báo sai hồ sơ</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-center justify-between">
          <span>{loadError}</span>
          <button type="button" className="font-semibold underline cursor-pointer" onClick={() => void loadMasterData()}>
            Thử lại
          </button>
        </div>
      )}

      {/* 4. TAB 1: CƠ CẤU KHOA -> LỚP -> SINH VIÊN */}
      {viewMode === 'HIERARCHY' && (
        <div className="space-y-3">
          {/* Breadcrumb bar */}
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center flex-wrap gap-1.5 text-xs font-semibold text-slate-600">
              <button
                type="button"
                onClick={handleBackToFaculties}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  drillLevel === 'FACULTIES'
                    ? 'bg-blue-50 text-[#1D6FC2] font-bold'
                    : 'hover:bg-slate-100 text-slate-600'
                }`}
              >
                <School className="w-3.5 h-3.5" />
                <span>Toàn trường ({faculties.length} Khoa)</span>
              </button>

              {currentFaculty && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  <button
                    type="button"
                    onClick={handleBackToClasses}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      drillLevel === 'CLASSES'
                        ? 'bg-blue-50 text-[#1D6FC2] font-bold'
                        : 'hover:bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5 text-sky-600" />
                    <span>{currentFaculty.name}</span>
                  </button>
                </>
              )}

              {currentClass && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold border border-emerald-200/70">
                    <GraduationCap className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{currentClass.name || currentClass.code}</span>
                  </span>
                </>
              )}
            </div>

            {drillLevel !== 'FACULTIES' && (
              <button
                type="button"
                onClick={drillLevel === 'STUDENTS' ? handleBackToClasses : handleBackToFaculties}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-lg transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Quay lại</span>
              </button>
            )}
          </div>

          {/* LEVEL 1: BẢNG KHOA GỌN */}
          {drillLevel === 'FACULTIES' && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Danh sách Khoa / Đơn vị đào tạo</h2>
                  <p className="text-[11px] text-slate-500">Chọn một Khoa để quản lý các Lớp sinh hoạt và sinh viên</p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenCreateFaculty}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm Khoa</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-2.5 px-4 w-16 text-center">STT</th>
                      <th className="py-2.5 px-4">Tên Khoa / Đơn vị</th>
                      <th className="py-2.5 px-4 text-center w-24">Lớp</th>
                      <th className="py-2.5 px-4 text-center w-28">Sinh viên</th>
                      <th className="py-2.5 px-4 text-center w-24">Cán bộ</th>
                      <th className="py-2.5 px-4 text-right w-40">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {faculties.map((fac, idx) => {
                      const facStat = getFacultyStats(fac.id);
                      return (
                        <tr
                          key={fac.id}
                          onClick={() => handleEnterFaculty(fac)}
                          className="hover:bg-blue-50/35 transition cursor-pointer group"
                        >
                          <td className="py-3 px-4 text-center font-medium text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 group-hover:text-[#1D6FC2] transition">
                            {fac.name}
                          </td>
                          <td className="py-3 px-4 text-center font-semibold text-slate-700 tabular-nums">
                            {facStat.classCount}
                          </td>
                          <td className="py-3 px-4 text-center font-semibold text-emerald-700 tabular-nums">
                            {facStat.studentCount}
                          </td>
                          <td className="py-3 px-4 text-center font-semibold text-purple-700 tabular-nums">
                            {facStat.staffCount}
                          </td>
                          <td
                            className="py-3 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleOpenEditFaculty(fac)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                                title="Sửa thông tin Khoa"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteFaculty(fac)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Xóa Khoa"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEnterFaculty(fac)}
                                className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50 text-[11px] font-semibold text-[#1D6FC2] transition cursor-pointer"
                              >
                                <span>Xem lớp</span>
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* LEVEL 2: DANH SÁCH LỚP THUỘC KHOA (Banner trắng viền nhấn gọn đẹp) */}
          {drillLevel === 'CLASSES' && currentFaculty && (
            <div className="space-y-3">
              <div className="bg-white border border-slate-200 border-l-4 border-l-[#1D6FC2] rounded-xl p-4 shadow-2xs flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="px-2 py-0.5 rounded-md bg-blue-50 text-[#1D6FC2] font-mono font-bold text-[11px] border border-blue-200/70">
                      {currentFaculty.code}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      Cán bộ phụ trách:{' '}
                      <strong className="text-slate-700">
                        {users
                          .filter((u) => u.role === 'STAFF' && u.facultyId === currentFaculty.id)
                          .map((u) => u.fullName)
                          .join(', ') || 'Chưa phân công'}
                      </strong>
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-slate-900">{currentFaculty.name}</h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenCreateUserModal('STAFF', currentFaculty.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs rounded-lg transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#1D6FC2]" />
                    <span>Gán Cán bộ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenCreateClass(currentFaculty.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-lg transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm Lớp</span>
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
                {classes.filter((c) => c.facultyId === currentFaculty.id).length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <GraduationCap className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-semibold text-slate-600">Khoa này hiện chưa có Lớp sinh hoạt nào.</p>
                    <button
                      type="button"
                      onClick={() => handleOpenCreateClass(currentFaculty.id)}
                      className="px-3.5 py-1.5 bg-[#1D6FC2] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Tạo Lớp đầu tiên
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        <tr>
                          <th className="py-2.5 px-4 w-36">Mã lớp</th>
                          <th className="py-2.5 px-4">Tên lớp · Khóa</th>
                          <th className="py-2.5 px-4 text-center w-28">Sĩ số</th>
                          <th className="py-2.5 px-4 text-center w-36">Trạng thái TK</th>
                          <th className="py-2.5 px-4 text-right w-40">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {classes
                          .filter((c) => c.facultyId === currentFaculty.id)
                          .map((cls) => {
                            const classStat = getClassStats(cls.id);
                            return (
                              <tr
                                key={cls.id}
                                onClick={() => handleEnterClass(cls)}
                                className="hover:bg-emerald-50/30 transition cursor-pointer group"
                              >
                                <td className="py-3 px-4">
                                  <span className="inline-flex px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-mono font-bold text-[11px] border border-emerald-200/70">
                                    {cls.code}
                                  </span>
                                </td>
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-slate-900 group-hover:text-emerald-700 transition">
                                    {cls.name || cls.code}
                                  </div>
                                  <div className="text-[11px] text-slate-400">Khóa {cls.cohort}</div>
                                </td>
                                <td className="py-3 px-4 text-center font-bold text-slate-900 tabular-nums">
                                  {classStat.studentCount} SV
                                </td>
                                <td className="py-3 px-4 text-center text-[11px] text-slate-500 tabular-nums">
                                  <span className="text-emerald-700 font-medium">{classStat.activeCount} hoạt động</span>
                                  {classStat.lockedCount > 0 && (
                                    <span className="text-rose-600 ml-1">· {classStat.lockedCount} khóa</span>
                                  )}
                                </td>
                                <td
                                  className="py-3 px-4 text-right whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditClass(cls)}
                                      className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                                      title="Sửa thông tin Lớp"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteClass(cls)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                      title="Xóa Lớp"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEnterClass(cls)}
                                      className="ml-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50 text-[11px] font-semibold text-emerald-700 transition cursor-pointer"
                                    >
                                      <span>Xem SV</span>
                                      <ChevronRight className="w-3 h-3" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* LEVEL 3: SINH VIÊN TRONG LỚP */}
          {drillLevel === 'STUDENTS' && currentClass && (
            <div className="space-y-3">
              <div className="bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-xl p-4 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-0.5">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-mono font-bold text-[11px] border border-emerald-200/70">
                      {currentClass.code}
                    </span>
                    <span>Khóa {currentClass.cohort}</span>
                    <span>·</span>
                    <span>{currentFaculty?.name}</span>
                  </div>
                  <h2 className="text-base font-bold text-slate-900">
                    {currentClass.name || currentClass.code}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenCreateUserModal('STUDENT', currentFaculty?.id, currentClass.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-lg shadow-2xs transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Thêm Sinh viên</span>
                </button>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700">
                    <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-2.5 px-4 w-12 text-center">STT</th>
                        <th className="py-2.5 px-4">MSSV</th>
                        <th className="py-2.5 px-4">Họ và tên</th>
                        <th className="py-2.5 px-4">Email trường cấp</th>
                        <th className="py-2.5 px-4 text-center">Trạng thái</th>
                        <th className="py-2.5 px-4 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {users
                        .filter((u) => u.role === 'STUDENT' && u.classId === currentClass.id)
                        .map((s, idx) => (
                          <tr key={s.id} className="hover:bg-slate-50/60 transition">
                            <td className="py-3 px-4 text-center font-medium text-slate-400">{idx + 1}</td>
                            <td className="py-3 px-4 font-mono font-semibold text-slate-900">{s.studentCode || '—'}</td>
                            <td className="py-3 px-4 font-semibold text-slate-900">{s.fullName}</td>
                            <td className="py-3 px-4 font-mono text-slate-500 text-[11px]">{s.email}</td>
                            <td className="py-3 px-4 text-center">{renderStatusPill(s.isActive)}</td>
                            <td className="py-3 px-4 text-right">{renderUserRowActions(s)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>

                  {users.filter((u) => u.role === 'STUDENT' && u.classId === currentClass.id).length === 0 && (
                    <div className="p-8 text-center text-xs text-slate-400">
                      Lớp này chưa có sinh viên nào. Bấm &ldquo;Thêm Sinh viên&rdquo; ở trên để ghi danh.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. TAB 2: TRA CỨU TOÀN TRƯỜNG */}
      {viewMode === 'ISSUES' && <ProfileDataIssues embedded />}

      {viewMode === 'FLAT' && (
        <div className="space-y-3">
          {/* Search & Filters Bar đồng bộ chuẩn Safari */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs space-y-3">
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Tìm theo Họ tên, Email, MSSV hoặc Mã lớp..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-9 bg-slate-50/80 focus:bg-white border border-slate-200 rounded-xl pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1D6FC2] focus:ring-2 focus:ring-blue-500/10 transition"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1 sm:flex-initial">
                  <Building2 className="w-3.5 h-3.5 text-[#1D6FC2] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={selectedFaculty}
                    onChange={(e) => handleFacultyFilterChange(e.target.value)}
                    className="w-full h-9 pl-8 pr-8 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#1D6FC2] cursor-pointer appearance-none transition"
                  >
                    <option value="ALL">Tất cả Khoa ({faculties.length})</option>
                    {faculties.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} ({f.code})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="relative min-w-[180px] flex-1 sm:flex-initial">
                  <GraduationCap className="w-3.5 h-3.5 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="w-full h-9 pl-8 pr-8 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-[#1D6FC2] cursor-pointer appearance-none transition"
                  >
                    <option value="ALL">Tất cả Lớp ({availableClassesInFilter.length})</option>
                    {availableClassesInFilter.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.cohort}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Role filter pills */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
              {[
                { id: 'ALL', label: 'Tất cả', count: stats.total },
                { id: 'STUDENT', label: 'Sinh viên', count: stats.students },
                { id: 'STAFF', label: 'Cán bộ Khoa', count: stats.staff },
                { id: 'ADMIN', label: 'Quản trị viên', count: stats.admins },
              ].map((tab) => {
                const isSelected = selectedRole === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedRole(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 text-[#1D6FC2] border border-blue-200/80'
                        : 'bg-slate-50 text-slate-600 border border-slate-200/60 hover:bg-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        isSelected ? 'bg-white text-[#1D6FC2]' : 'bg-slate-200/70 text-slate-500'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Users Table */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700">
                <thead className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Người dùng</th>
                    <th className="py-2.5 px-4">Vai trò</th>
                    <th className="py-2.5 px-4">Khoa / Đơn vị</th>
                    <th className="py-2.5 px-4">Lớp sinh hoạt</th>
                    <th className="py-2.5 px-4 text-center">Trạng thái</th>
                    <th className="py-2.5 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedUsers.map((u) => {
                    const facultyName = u.faculty?.name || u.class?.faculty?.name || 'Toàn trường';
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/60 transition">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{u.fullName}</div>
                          <div className="text-[11px] text-slate-400 font-mono">
                            {u.studentCode ? `${u.studentCode} · ` : ''}
                            {u.email}
                          </div>
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          {u.role === 'STUDENT' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                              Sinh viên
                            </span>
                          )}
                          {u.role === 'STAFF' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-50 text-sky-700 border border-sky-200/60">
                              Cán bộ Khoa
                            </span>
                          )}
                          {u.role === 'ADMIN' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-purple-50 text-purple-700 border border-purple-200/60">
                              Quản trị viên
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4 font-medium text-slate-700">{facultyName}</td>

                        <td className="py-3 px-4">
                          {u.class ? (
                            <span className="text-xs font-medium text-slate-700">
                              {u.class.name || u.class.code}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-center">{renderStatusPill(u.isActive)}</td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">{renderUserRowActions(u)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {filteredUsers.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Không tìm thấy người dùng nào phù hợp với điều kiện lọc.
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/70 border-t border-slate-200 text-xs text-slate-600">
                  <span>
                    Hiển thị <strong>{(userPage - 1) * 25 + 1}</strong>–
                    <strong>{Math.min(userPage * 25, filteredUsers.length)}</strong> /{' '}
                    <strong>{filteredUsers.length}</strong> tài khoản
                  </span>
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={userPage <= 1}
                      onClick={() => setUserPage((p) => p - 1)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-medium text-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Trước</span>
                    </button>
                    <span className="px-2 font-medium tabular-nums">
                      Trang {userPage} / {totalUserPages}
                    </span>
                    <button
                      type="button"
                      disabled={userPage >= totalUserPages}
                      onClick={() => setUserPage((p) => p + 1)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-medium text-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span>Tiếp</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals tách gọn */}
      <CreateUserModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onSubmit={handleCreateSubmit}
        isSubmitting={isSubmitting}
        modalError={modalError}
        role={newRole}
        setRole={setNewRole}
        fullName={newFullName}
        setFullName={setNewFullName}
        email={newEmail}
        setEmail={setNewEmail}
        studentCode={newStudentCode}
        setStudentCode={setNewStudentCode}
        facultyId={newFacultyId}
        setFacultyId={setNewFacultyId}
        classId={newClassId}
        setClassId={setNewClassId}
        faculties={faculties}
        classes={classes}
      />

      <EditUserModal
        user={editingUser}
        setUser={setEditingUser}
        onSubmit={handleEditSubmit}
        isSubmitting={isSubmitting}
        faculties={faculties}
        classes={classes}
      />

      <FacultyModal
        open={showFacultyModal}
        onClose={() => setShowFacultyModal(false)}
        editingFaculty={editingFaculty}
        code={facultyFormCode}
        setCode={setFacultyFormCode}
        name={facultyFormName}
        setName={setFacultyFormName}
        onSubmit={handleSaveFaculty}
        isSubmitting={isSubmitting}
      />

      <ClassModal
        open={showClassModal}
        onClose={() => setShowClassModal(false)}
        editingClass={editingClass}
        code={classFormCode}
        setCode={setClassFormCode}
        name={classFormName}
        setName={setClassFormName}
        cohort={classFormCohort}
        setCohort={setClassFormCohort}
        facultyId={classFormFacultyId}
        setFacultyId={setClassFormFacultyId}
        faculties={faculties}
        onSubmit={handleSaveClass}
        isSubmitting={isSubmitting}
      />

      <UserImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={loadMasterData}
      />

      <ResetPasswordModals
        resetTarget={resetTarget}
        setResetTarget={setResetTarget}
        resetBusy={resetBusy}
        onConfirmReset={() => void handleResetPassword()}
        temporaryCredential={temporaryCredential}
        setTemporaryCredential={setTemporaryCredential}
      />
    </div>
  );
};
