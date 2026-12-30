import React from 'react';
import { ChevronDown, X } from 'lucide-react';
import { Class, Faculty, Role, User } from '../../types';

const inputClass =
  'w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#1D6FC2] focus:ring-2 focus:ring-blue-500/10 transition';

const selectClass =
  'w-full h-9 pl-3 pr-8 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-xl appearance-none cursor-pointer focus:outline-none focus:border-[#1D6FC2] focus:ring-2 focus:ring-blue-500/10 transition';

interface CreateUserModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  isSubmitting: boolean;
  modalError: string;
  role: Role;
  setRole: (role: Role) => void;
  fullName: string;
  setFullName: (val: string) => void;
  email: string;
  setEmail: (val: string) => void;
  studentCode: string;
  setStudentCode: (val: string) => void;
  facultyId: string;
  setFacultyId: (val: string) => void;
  classId: string;
  setClassId: (val: string) => void;
  faculties: Faculty[];
  classes: Class[];
}

export const CreateUserModal: React.FC<CreateUserModalProps> = ({
  open,
  onClose,
  onSubmit,
  isSubmitting,
  modalError,
  role,
  setRole,
  fullName,
  setFullName,
  email,
  setEmail,
  studentCode,
  setStudentCode,
  facultyId,
  setFacultyId,
  classId,
  setClassId,
  faculties,
  classes,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg p-6 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Thêm tài khoản mới</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {modalError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-semibold">
            {modalError}
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Vai trò</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'STUDENT', label: 'Sinh viên' },
                { id: 'STAFF', label: 'Cán bộ Khoa' },
                { id: 'ADMIN', label: 'Quản trị viên' },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRole(r.id as Role)}
                  className={`py-2 px-3 text-xs font-semibold rounded-xl border text-center transition cursor-pointer ${
                    role === r.id
                      ? 'bg-blue-50 border-[#1D6FC2] text-[#1D6FC2]'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên</label>
            <input
              type="text"
              required
              placeholder="VD: Nguyễn Văn An"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email trường cấp</label>
            <input
              type="email"
              required
              placeholder="VD: an.nv@dut.udn.vn"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          </div>

          {role === 'STUDENT' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mã số sinh viên (MSSV)</label>
                <input
                  type="text"
                  required
                  placeholder="VD: 102210099"
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lớp sinh hoạt</label>
                <div className="relative">
                  <select
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className={selectClass}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.cohort} ({c.faculty?.name || 'Khoa'})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </>
          )}

          {role === 'STAFF' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa / Đơn vị phụ trách</label>
              <div className="relative">
                <select
                  value={facultyId}
                  onChange={(e) => setFacultyId(e.target.value)}
                  className={selectClass}
                >
                  {faculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.code})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Đang tạo...' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditUserModalProps {
  user: User | null;
  setUser: (user: User | null) => void;
  onSubmit: (e: React.FormEvent) => void;
  isSubmitting: boolean;
  faculties: Faculty[];
  classes: Class[];
}

export const EditUserModal: React.FC<EditUserModalProps> = ({
  user,
  setUser,
  onSubmit,
  isSubmitting,
  faculties,
  classes,
}) => {
  if (!user) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg p-6 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">Cập nhật thông tin tài khoản</h3>
          <button
            type="button"
            onClick={() => setUser(null)}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên</label>
            <input
              type="text"
              required
              value={user.fullName}
              onChange={(e) => setUser({ ...user, fullName: e.target.value })}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={user.email}
              onChange={(e) => setUser({ ...user, email: e.target.value })}
              className={inputClass}
            />
          </div>

          {user.role === 'STUDENT' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mã số sinh viên (MSSV)</label>
                <input
                  type="text"
                  value={user.studentCode || ''}
                  onChange={(e) => setUser({ ...user, studentCode: e.target.value })}
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Chuyển Lớp sinh hoạt</label>
                <div className="relative">
                  <select
                    value={user.classId || ''}
                    onChange={(e) => setUser({ ...user, classId: e.target.value })}
                    className={selectClass}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} · {c.cohort} ({c.faculty?.name || 'Khoa'})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </>
          )}

          {user.role === 'STAFF' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Chuyển Khoa phụ trách</label>
              <div className="relative">
                <select
                  value={user.facultyId || ''}
                  onChange={(e) => setUser({ ...user, facultyId: e.target.value })}
                  className={selectClass}
                >
                  {faculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.code})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Trạng thái tài khoản</label>
            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700">
                <input
                  type="radio"
                  name="isActive"
                  checked={user.isActive}
                  onChange={() => setUser({ ...user, isActive: true })}
                  className="text-[#1D6FC2]"
                />
                <span>Hoạt động</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700">
                <input
                  type="radio"
                  name="isActive"
                  checked={!user.isActive}
                  onChange={() => setUser({ ...user, isActive: false })}
                  className="text-rose-600"
                />
                <span>Khóa tài khoản</span>
              </label>
            </div>
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setUser(null)}
              className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface FacultyModalProps {
  open: boolean;
  onClose: () => void;
  editingFaculty: Faculty | null;
  code: string;
  setCode: (val: string) => void;
  name: string;
  setName: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  isSubmitting: boolean;
}

export const FacultyModal: React.FC<FacultyModalProps> = ({
  open,
  onClose,
  editingFaculty,
  code,
  setCode,
  name,
  setName,
  onSubmit,
  isSubmitting,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">
            {editingFaculty ? 'Sửa thông tin Khoa' : 'Thêm Khoa / Đơn vị mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mã Khoa (Viết tắt)</label>
            <input
              type="text"
              required
              placeholder="VD: CNTT, DDT, KT, CK..."
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} font-mono uppercase`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tên Khoa đầy đủ</label>
            <input
              type="text"
              required
              placeholder="VD: Khoa Công nghệ Thông tin"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Đang lưu...' : 'Lưu Khoa'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ClassModalProps {
  open: boolean;
  onClose: () => void;
  editingClass: Class | null;
  code: string;
  setCode: (val: string) => void;
  name: string;
  setName: (val: string) => void;
  cohort: string;
  setCohort: (val: string) => void;
  facultyId: string;
  setFacultyId: (val: string) => void;
  faculties: Faculty[];
  onSubmit: (e: React.FormEvent) => void;
  isSubmitting: boolean;
}

export const ClassModal: React.FC<ClassModalProps> = ({
  open,
  onClose,
  editingClass,
  code,
  setCode,
  name,
  setName,
  cohort,
  setCohort,
  facultyId,
  setFacultyId,
  faculties,
  onSubmit,
  isSubmitting,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">
            {editingClass ? 'Sửa thông tin Lớp sinh hoạt' : 'Thêm Lớp sinh hoạt mới'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mã Lớp (Duy nhất)</label>
            <input
              type="text"
              required
              placeholder="VD: 21TCLC_DT1, 20T2, 22KT1..."
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${inputClass} font-mono uppercase`}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tên Lớp (Mô tả)</label>
            <input
              type="text"
              placeholder="VD: Lớp Chất lượng cao Đề án Tin học K21"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Khóa học</label>
            <input
              type="text"
              required
              placeholder="VD: K21, K22, K23..."
              value={cohort}
              onChange={(e) => setCohort(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa trực thuộc</label>
            <div className="relative">
              <select
                value={facultyId}
                onChange={(e) => setFacultyId(e.target.value)}
                className={selectClass}
              >
                {faculties.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.code})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-200 text-slate-600 font-semibold text-xs rounded-xl hover:bg-slate-50 transition cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-[#1D6FC2] hover:bg-[#175EA5] text-white font-semibold text-xs rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? 'Đang lưu...' : 'Lưu Lớp'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ResetPasswordModalsProps {
  resetTarget: User | null;
  setResetTarget: (u: User | null) => void;
  resetBusy: boolean;
  onConfirmReset: () => void;
  temporaryCredential: { email: string; password: string } | null;
  setTemporaryCredential: (cred: { email: string; password: string } | null) => void;
}

export const ResetPasswordModals: React.FC<ResetPasswordModalsProps> = ({
  resetTarget,
  setResetTarget,
  resetBusy,
  onConfirmReset,
  temporaryCredential,
  setTemporaryCredential,
}) => (
  <>
    {resetTarget && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
        <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-xl border border-slate-200">
          <h2 className="font-bold text-slate-900">Cấp lại mật khẩu tạm</h2>
          <p className="text-sm text-slate-600">
            Tất cả phiên hiện tại của <strong>{resetTarget.fullName}</strong> sẽ bị thu hồi. Người dùng phải đổi mật khẩu ở lần đăng nhập tiếp theo.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={resetBusy}
              onClick={onConfirmReset}
              className="rounded-xl bg-[#1D6FC2] hover:bg-[#175EA5] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {resetBusy ? 'Đang cấp…' : 'Cấp mật khẩu tạm'}
            </button>
          </div>
        </div>
      </div>
    )}
    {temporaryCredential && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4">
        <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-xl border border-slate-200">
          <h2 className="font-bold text-slate-900">Mật khẩu chỉ hiển thị một lần</h2>
          <p className="text-sm text-slate-600">Hãy chuyển thông tin qua kênh an toàn. EduPoint không lưu mật khẩu rõ.</p>
          <div className="rounded-xl bg-slate-950 p-4 font-mono text-sm text-white">
            <p>{temporaryCredential.email}</p>
            <p className="mt-2 text-emerald-300">{temporaryCredential.password}</p>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(`${temporaryCredential.email}\n${temporaryCredential.password}`)}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Sao chép
            </button>
            <button
              type="button"
              onClick={() => setTemporaryCredential(null)}
              className="rounded-xl bg-[#1D6FC2] hover:bg-[#175EA5] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Tôi đã lưu
            </button>
          </div>
        </div>
      </div>
    )}
  </>
);
