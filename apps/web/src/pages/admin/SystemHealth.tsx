import React, { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient';
import { Activity, RefreshCw, Database, Server, Cpu } from 'lucide-react';

interface HealthData {
  status: string;
  database: string;
  aiService?: string;
  uptimeSeconds?: number;
  timestamp?: string;
}

export const SystemHealth: React.FC = () => {
  const [healthData, setHealthData] = useState<HealthData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadHealth = async () => {
    setIsRefreshing(true);
    setLoadError('');
    try {
      setHealthData(await apiClient.getSystemHealth());
    } catch {
      setHealthData(null);
      setLoadError('Không thể lấy trạng thái hệ thống từ Backend.');
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => { loadHealth(); }, []);

  const checkedAt = healthData?.timestamp
    ? new Date(healthData.timestamp).toLocaleString('vi-VN')
    : 'Chưa có dữ liệu';
  const uptimeMinutes = healthData?.uptimeSeconds == null
    ? null
    : Math.floor(healthData.uptimeSeconds / 60);

  const statusLabel = (value?: string) => {
    if (value === 'UP' || value === 'healthy') return 'Đang hoạt động';
    if (value === 'NOT_CONFIGURED') return 'Chưa cấu hình · xử lý thủ công';
    if (value === 'CONFIGURED_NOT_CHECKED') return 'Đã cấu hình · chưa kiểm tra kết nối';
    if (value === 'DOWN' || value === 'unhealthy') return 'Không khả dụng';
    return value || 'Chưa có dữ liệu';
  };

  const Status = ({ value }: { value?: string }) => (
    <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${
      value === 'UP' || value === 'healthy'
        ? 'bg-emerald-50 text-emerald-700'
        : value
          ? 'bg-amber-50 text-amber-800'
          : 'bg-slate-100 text-slate-600'
      }`}>{statusLabel(value)}</span>
  );

  return (
    <div className="space-y-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">Trạng thái được lấy trực tiếp từ API kiểm tra sức khỏe của Backend.</p>
        <button onClick={loadHealth} disabled={isRefreshing} className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} /> Làm mới
        </button>
      </div>

      {loadError && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{loadError}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <article className="bg-white border border-slate-200 border-t-[3px] border-t-[#1D6FC2] rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">Cơ sở dữ liệu</span>
            <div className="h-7 w-7 rounded-lg bg-blue-50 text-[#1D6FC2] border border-blue-100 flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3"><Status value={healthData?.database} /></div>
        </article>
        <article className="bg-white border border-slate-200 border-t-[3px] border-t-indigo-500 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">Backend API</span>
            <div className="h-7 w-7 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3"><Status value={healthData?.status} /></div>
        </article>
        <article className="bg-white border border-slate-200 border-t-[3px] border-t-emerald-500 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">Dịch vụ AI</span>
            <div className="h-7 w-7 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
              <Cpu className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3"><Status value={healthData?.aiService} /></div>
        </article>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><Activity className="w-4 h-4 text-[#1D6FC2]" /> Thông tin lần kiểm tra gần nhất</div>
        <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg bg-slate-50 border border-slate-100 p-3"><dt className="text-slate-500">Thời điểm</dt><dd className="mt-1 font-bold text-slate-900">{checkedAt}</dd></div>
          <div className="rounded-lg bg-slate-50 border border-slate-100 p-3"><dt className="text-slate-500">Thời gian hoạt động</dt><dd className="mt-1 font-bold text-slate-900">{uptimeMinutes == null ? 'Chưa có dữ liệu' : `${uptimeMinutes} phút`}</dd></div>
        </dl>
      </section>
    </div>
  );
};
