import React, { useCallback, useEffect, useState } from 'react';
import { useRealtimeEvents } from '../../lib/realtime';
import { Link, useSearchParams } from 'react-router-dom';
import { AuditLogs } from './AuditLogs';
import { AiJobs } from '../../components/AiJobs';
import { AiTestConsole } from '../common/AiTestConsole';
import { apiClient } from '../../lib/apiClient';
import { ShieldCheck, Cpu, Sparkles, Database, Server, RefreshCw } from 'lucide-react';

export const Monitoring: React.FC = () => {
  const [params] = useSearchParams();
  const activeTab = ['audit', 'ai-jobs', 'ai-test'].includes(params.get('tab') || '') ? params.get('tab')! : 'audit';
  const [health, setHealth] = useState<{ status?: string; database?: string; aiService?: string; uptimeSeconds?: number; timestamp?: string } | null>(null);
  const [refreshingHealth, setRefreshingHealth] = useState(false);

  const loadHealth = () => {
    setRefreshingHealth(true);
    apiClient.getSystemHealth()
      .then((res) => setHealth(res))
      .catch(() => { /* ignore */ })
      .finally(() => setRefreshingHealth(false));
  };

  useEffect(() => {
    loadHealth();
  }, [activeTab]);

  const handleRealtimeHealth = useCallback(() => {
    loadHealth();
  }, [activeTab]);

  useRealtimeEvents(['AI_JOB_UPDATED'], handleRealtimeHealth);

  const tabHref = (tab: string) =>
    '/admin/monitoring?' + new URLSearchParams({ ...(params.get('termId') ? { termId: params.get('termId')! } : {}), tab }).toString();

  const statusText = (val?: string) => {
    if (val === 'UP' || val === 'healthy') return 'Hoạt động';
    if (val === 'CONFIGURED_NOT_CHECKED') return 'Đã cấu hình';
    if (val === 'NOT_CONFIGURED') return 'Chưa cấu hình';
    if (val === 'DOWN' || val === 'unhealthy') return 'Không khả dụng';
    return val || '—';
  };

  const statusBadge = (label: string, val?: string, Icon?: React.ComponentType<{ className?: string }>) => {
    const ok = val === 'UP' || val === 'healthy';
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
          ok
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
            : val
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-slate-100 text-slate-600 border-slate-200'
        }`}
      >
        {Icon && <Icon className="w-3 h-3" />}
        <span>{label}:</span>
        <strong>{statusText(val)}</strong>
      </span>
    );
  };

  const healthTitle = health?.timestamp
    ? `Kiểm tra lúc ${new Date(health.timestamp).toLocaleString('vi-VN')}${health.uptimeSeconds != null ? ` · Uptime ${Math.floor(health.uptimeSeconds / 60)} phút` : ''}`
    : 'Trạng thái dịch vụ hệ thống';

  return (
    <div className="space-y-4 font-sans">
      {/* Compact Header + Live Service Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-heading text-slate-900 tracking-tight">
            Giám sát &amp; AI
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi nhật ký thao tác, hàng đợi xử lý AI và kiểm thử OCR/XLM-RoBERTa
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" title={healthTitle}>
          {statusBadge('DB', health?.database, Database)}
          {statusBadge('Backend', health?.status, Server)}
          {statusBadge('AI', health?.aiService, Cpu)}
          <button
            type="button"
            onClick={loadHealth}
            disabled={refreshingHealth}
            title="Kiểm tra lại trạng thái dịch vụ"
            aria-label="Kiểm tra lại trạng thái dịch vụ"
            className="p-1.5 rounded-full border border-slate-200 bg-white text-slate-500 hover:text-[#1D6FC2] hover:border-blue-200 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${refreshingHealth ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 3 Compact Pill Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
        {[
          { key: 'audit', label: 'Nhật ký xử lý', Icon: ShieldCheck },
          { key: 'ai-jobs', label: 'Hàng đợi AI Jobs', Icon: Cpu },
          { key: 'ai-test', label: 'Chạy thử AI', Icon: Sparkles },
        ].map(({ key, label, Icon }) => (
          <Link
            key={key}
            to={tabHref(key)}
            aria-current={activeTab === key ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              activeTab === key
                ? 'bg-white text-[#1D6FC2] shadow-2xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </Link>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'audit' && <AuditLogs />}
      {activeTab === 'ai-jobs' && <AiJobs />}
      {activeTab === 'ai-test' && <AiTestConsole />}
    </div>
  );
};
