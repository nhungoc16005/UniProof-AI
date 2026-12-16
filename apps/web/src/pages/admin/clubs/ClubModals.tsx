import React from 'react';
import { ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react';
import type { ClubMemberRecord } from '../../../types';

export type ClubOption = { name: string; count: number };

export type CreateClubState = {
  step: 1 | 2;
  clubName: string;
  studentCode: string;
  roleTitle: string;
  note: string;
};

export type MemberModalState = {
  mode: 'CREATE' | 'EDIT';
  id?: string;
  studentCode: string;
  studentName?: string;
  selectedClubOption: string;
  customClubName: string;
  roleTitle: string;
  note: string;
};

export const CreateClubModal: React.FC<{
  state: CreateClubState;
  saving: boolean;
  onChange: (next: CreateClubState) => void;
  onSubmit: (e: React.FormEvent) => void;
  onSwitchToExcel: (clubName: string) => void;
  onClose: () => void;
}> = ({ state, saving, onChange, onSubmit, onSwitchToExcel, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
    <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-4">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Thêm CLB mới ({state.step}/2)</h3>
          <p className="text-[11px] text-slate-500">
            {state.step === 1
              ? 'Bước 1: Đặt tên Câu lạc bộ / Đội / Nhóm'
              : `Bước 2: Thêm thành viên đầu tiên cho "${state.clubName}"`}
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1">
          <X className="h-4 w-4" />
        </button>
      </div>

      {state.step === 1 ? (
        <div className="space-y-4 text-xs">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Tên CLB *</label>
            <input
              autoFocus
              value={state.clubName}
              onChange={(e) => onChange({ ...state, clubName: e.target.value })}
              placeholder="Ví dụ: CLB Robotics DUT"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={!state.clubName.trim()}
              onClick={() => onChange({ ...state, step: 2 })}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] text-xs font-semibold text-white disabled:opacity-40"
            >
              Tiếp tục
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">MSSV thành viên đầu tiên *</label>
            <input
              required
              value={state.studentCode}
              onChange={(e) => onChange({ ...state, studentCode: e.target.value })}
              placeholder="Ví dụ: 102210001"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Chức vụ *</label>
            <input
              required
              list="club-role-suggestions"
              value={state.roleTitle}
              onChange={(e) => onChange({ ...state, roleTitle: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Ghi chú</label>
            <input
              value={state.note}
              onChange={(e) => onChange({ ...state, note: e.target.value })}
              placeholder="Tùy chọn"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => onSwitchToExcel(state.clubName.trim())}
              className="text-[11px] font-semibold text-[#1D6FC2] hover:underline"
            >
              Hoặc nhập cả danh sách từ file Excel cho CLB này →
            </button>
          </div>

          <div className="flex justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              onClick={() => onChange({ ...state, step: 1 })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Quay lại
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Đang lưu...' : 'Tạo CLB & Lưu'}
            </button>
          </div>
        </form>
      )}
    </div>
  </div>
);

export const ClubMemberModal: React.FC<{
  state: MemberModalState;
  clubsList: ClubOption[];
  saving: boolean;
  onChange: (next: MemberModalState) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}> = ({ state, clubsList, saving, onChange, onSubmit, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
    <form
      onSubmit={onSubmit}
      className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-3.5"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          {state.mode === 'CREATE' ? 'Thêm thành viên CLB' : 'Cập nhật thành viên CLB'}
        </h3>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 p-1">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3 text-xs">
        <div>
          <label className="font-semibold text-slate-700 block mb-1">Câu lạc bộ (CLB) *</label>
          <select
            value={state.selectedClubOption}
            onChange={(e) => onChange({ ...state, selectedClubOption: e.target.value })}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium"
          >
            {clubsList.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.count} thành viên)
              </option>
            ))}
            <option value="__CUSTOM__">+ Nhập tên CLB mới...</option>
          </select>
          {state.selectedClubOption === '__CUSTOM__' && (
            <input
              required
              value={state.customClubName}
              onChange={(e) => onChange({ ...state, customClubName: e.target.value })}
              placeholder="Nhập tên CLB mới..."
              className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          )}
        </div>
        <div>
          <label className="font-semibold text-slate-700 block mb-1">MSSV *</label>
          <input
            required
            disabled={state.mode === 'EDIT'}
            value={state.studentCode}
            onChange={(e) => onChange({ ...state, studentCode: e.target.value })}
            placeholder="Ví dụ: 102210001"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-100 font-mono"
          />
          {state.studentName && <span className="text-[11px] text-slate-500 mt-1 block">{state.studentName}</span>}
        </div>
        <div>
          <label className="font-semibold text-slate-700 block mb-1">Chức vụ / Vai trò *</label>
          <input
            required
            list="club-role-suggestions"
            value={state.roleTitle}
            onChange={(e) => onChange({ ...state, roleTitle: e.target.value })}
            placeholder="Ví dụ: Chủ nhiệm CLB, Thành viên..."
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />
        </div>
        <div>
          <label className="font-semibold text-slate-700 block mb-1">Ghi chú</label>
          <input
            value={state.note}
            onChange={(e) => onChange({ ...state, note: e.target.value })}
            placeholder="Tùy chọn"
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          Hủy
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-1.5 rounded-lg bg-[#1D6FC2] hover:bg-[#175A9E] text-xs font-semibold text-white disabled:opacity-50"
        >
          {saving ? 'Đang lưu...' : 'Lưu lại'}
        </button>
      </div>
    </form>
  </div>
);

export const DeleteClubMemberModal: React.FC<{
  target: ClubMemberRecord;
  deleting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ target, deleting, onConfirm, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
    <div className="bg-white rounded-xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-4">
      <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
        <Trash2 className="h-4 w-4" /> Xóa thành viên khỏi CLB
      </div>
      <p className="text-xs text-slate-600">
        Xác nhận xóa <strong>{target.student?.studentCode} · {target.student?.fullName}</strong> khỏi{' '}
        <strong>{target.organizationName}</strong>?
      </p>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          disabled={deleting}
          onClick={onClose}
          className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
        >
          Hủy
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={onConfirm}
          className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white disabled:opacity-50"
        >
          {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
        </button>
      </div>
    </div>
  </div>
);
