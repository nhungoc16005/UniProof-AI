import React, { useEffect, useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/apiClient';
import {
  PageHeader,
  StatCard,
  StatusBreakdown,
  FilterBar,
  DataState,
  RankingTable,
} from './shared';
import {
  EvaluationData,
  EvaluationRow,
  errorMessage,
  saveEvaluationExcel,
  evaluationStatus,
} from './EvaluationBoard';
import {
  Download,
  Users,
  Award,
  Clock,
  Building2,
  GraduationCap,
  FileSpreadsheet,
  RefreshCw,
  TrendingUp,
  Layers,
  Eye,
} from 'lucide-react';
import { MultiTermTrendsPanel } from './MultiTermTrendsPanel';

type Report = EvaluationData & {
  totalEvaluated: number;
  pendingStudents: number;
  excludedStudents: number;
  averageScore: number | null;
  distribution: Record<string, number>;
  source: string;
  classProgress: {
    id: string;
    code: string;
    name?: string;
    total: number;
    completed: number;
    pending: number;
    excluded?: number;
    average: number | null;
  }[];
};

export const ResultReports: React.FC<{ admin?: boolean }> = ({ admin = false }) => {
  const { activeTerm } = useAuth();
  const [params, setParams] = useSearchParams();
  const termId = params.get('termId') || activeTerm.id;

  const [response, setResponse] = useState<{ key: string; data: Report } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [reportView, setReportView] = useState<'term' | 'multi-term'>(
    params.get('view') === 'multi-term' ? 'multi-term' : 'term',
  );
  const [tableTab, setTableTab] = useState<'faculties' | 'classes' | 'students'>(
    admin ? 'faculties' : 'classes',
  );

  const facultyId = params.get('facultyId') || '';
  const classId = params.get('classId') || '';
  const query = params.get('q') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = 25;

  const filters = useMemo(() => {
    return {
      ...(facultyId ? { facultyId } : {}),
      ...(classId ? { classId } : {}),
      ...(query ? { q: query } : {}),
      page,
      pageSize,
    };
  }, [facultyId, classId, query, page, pageSize]);

  const requestKey = JSON.stringify({ termId, filters, admin, refresh });
  const data = response?.key === requestKey ? response.data : null;
  const loadError = failure?.key === requestKey ? failure.message : '';
  const loading = Boolean(termId && !data && !loadError);
  const options = response?.data.term.id === termId ? response.data.filters : { classes: [], faculties: [] };
  const hasFilters = Boolean(facultyId || classId || query.trim() || page > 1);

  useEffect(() => {
    let cancelled = false;
    if (!termId) return;

    apiClient
      .getResultReport(termId, filters)
      .then((result) => {
        if (!cancelled) setResponse({ key: requestKey, data: result });
      })
      .catch((err) => {
        if (!cancelled) setFailure({ key: requestKey, message: errorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [requestKey]);

  const setFilter = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key === 'facultyId') next.delete('classId');
      if (key !== 'page') next.delete('page');
      next.set('termId', termId);
      return next;
    });

  const clearFilters = () => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      ['q', 'classId', 'facultyId', 'page'].forEach((k) => next.delete(k));
      next.set('termId', termId);
      return next;
    });
    setTableTab(admin ? 'faculties' : 'classes');
  };

  const exportRows = async () => {
    setExportNotice('');
    setExporting(true);
    try {
      const result = await apiClient.exportResultReport(termId, filters);
      saveEvaluationExcel(result.items, termId);
      setExportNotice('Đã xuất thành công bảng kết quả Excel phù hợp bộ lọc.');
    } catch (err) {
      setExportNotice(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const rows: EvaluationRow[] = data?.items || [];
  const groups = data?.classProgress || [];
  const facultyGroups = data?.facultyProgress || [];

  const effectiveTableTab = useMemo(() => {
    if (query.trim() || classId) return 'students';
    if (tableTab === 'faculties' && (!admin || facultyId)) return 'classes';
    return tableTab;
  }, [tableTab, query, classId, admin, facultyId]);

  const distributionItems = useMemo(() => {
    const dist = data?.distribution || {};
    return [
      { key: 'XUAT_SAC', label: 'Xuất sắc (≥90)', count: dist.XUAT_SAC || 0, color: 'bg-[#10B981]' },
      { key: 'TOT', label: 'Tốt (80–89)', count: dist.TOT || 0, color: 'bg-[#1D6FC2]' },
      { key: 'KHA', label: 'Khá (65–79)', count: dist.KHA || 0, color: 'bg-[#0284C7]' },
      { key: 'TRUNG_BINH', label: 'Trung bình (50–64)', count: dist.TRUNG_BINH || 0, color: 'bg-[#F59E0B]' },
      { key: 'YEU', label: 'Yếu (<50)', count: dist.YEU || 0, color: 'bg-[#EF4444]' },
    ];
  }, [data]);

  const classSummaryColumns = useMemo(
    () => [
      {
        key: 'code',
        header: 'Lớp sinh viên',
        render: (row: any) => (
          <button
            type="button"
            onClick={() => {
              setFilter('classId', row.id);
              setTableTab('students');
            }}
            className="font-bold text-[#1D6FC2] hover:text-[#175A9E] hover:underline text-left"
          >
            {row.name || row.code}
          </button>
        ),
      },
      {
        key: 'total',
        header: 'Sĩ số kỳ',
        render: (row: any) => <span className="tabular-nums">{row.total}</span>,
      },
      {
        key: 'completed',
        header: 'Đã có kết quả',
        render: (row: any) => (
          <span className="font-semibold text-[#10B981] tabular-nums">{row.completed}</span>
        ),
      },
      { key: 'excluded', header: 'Không nộp / loại trừ', render: (row: any) => <span className="tabular-nums">{row.excluded ?? 0}</span> },
      {
        key: 'pending',
        header: 'Chưa có kết quả',
        render: (row: any) => (
          <span className={`tabular-nums ${row.pending > 0 ? 'text-[#F59E0B] font-semibold' : 'text-[#6B6B6B]'}`}>
            {row.pending}
          </span>
        ),
      },
      {
        key: 'rate',
        header: 'Tỷ lệ hoàn thành',
        render: (row: any) => {
          const pct = row.total > 0 ? Math.round(((row.completed + (row.excluded ?? 0)) / row.total) * 100) : 0;
          return (
            <div className="flex items-center gap-2">
              <div className="w-20 h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                <div
                  style={{ width: `${pct}%` }}
                  className={`h-full ${pct === 100 ? 'bg-[#10B981]' : 'bg-[#1D6FC2]'}`}
                />
              </div>
              <span className="text-xs text-[#6B6B6B] tabular-nums">{pct}%</span>
            </div>
          );
        },
      },
      {
        key: 'average',
        header: 'Điểm TB',
        align: 'right' as const,
        render: (row: any) => (
          <span className="font-bold text-[#0A0A0A] tabular-nums">
            {row.average !== null && row.average !== undefined ? row.average : '—'}
          </span>
        ),
      },
    ],
    []
  );

  const facultySummaryColumns = useMemo(
    () => [
      {
        key: 'name',
        header: 'Khoa / Đơn vị',
        render: (row: any) => (
          <button
            type="button"
            onClick={() => {
              setFilter('facultyId', row.id);
              setTableTab('classes');
            }}
            className="font-bold text-[#1D6FC2] hover:text-[#175A9E] hover:underline text-left"
          >
            {row.name}
          </button>
        ),
      },
      {
        key: 'total',
        header: 'Sĩ số',
        render: (row: any) => <span className="tabular-nums">{row.total}</span>,
      },
      {
        key: 'sent',
        header: 'Khoa đã gửi',
        render: (row: any) => (
          <span className="font-semibold text-[#1D6FC2] tabular-nums">{row.sent}</span>
        ),
      },
      {
        key: 'published',
        header: 'Đã công bố',
        render: (row: any) => (
          <span className="font-semibold text-[#10B981] tabular-nums">{row.published}</span>
        ),
      },
      { key: 'excluded', header: 'Không nộp / loại trừ', render: (row: any) => <span className="tabular-nums">{row.excluded ?? 0}</span> },
      {
        key: 'appeals',
        header: 'Phúc khảo',
        align: 'right' as const,
        render: (row: any) => (
          <span className={`tabular-nums ${row.pendingAppeals > 0 ? 'text-[#D97706] font-semibold' : 'text-[#6B6B6B]'}`}>
            {row.pendingAppeals}
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-4 pb-10 font-sans">
      <PageHeader
        title={admin ? 'Báo cáo điểm rèn luyện toàn trường' : 'Báo cáo điểm rèn luyện Khoa'}
        badge={
          data?.term && (
            <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#F0F6FC] text-[#1D6FC2] border border-[#C2DBF2]">
              {data.term.name}
            </span>
          )
        }
        meta={
          reportView === 'term' && data ? (
            <span>
              Cập nhật: {new Date(data.updatedAt).toLocaleString('vi-VN')} · Nguồn:{' '}
              {data.source === 'LEGACY_RUBRIC' ? 'Rubric kỳ lịch sử' : 'Kết quả công bố chính thức'}
            </span>
          ) : undefined
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setReportView('term')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  reportView === 'term'
                    ? 'bg-white text-[#1D6FC2] shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Theo kỳ
              </button>
              <button
                type="button"
                onClick={() => setReportView('multi-term')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  reportView === 'multi-term'
                    ? 'bg-white text-[#1D6FC2] shadow-2xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                Xu hướng đa kỳ
              </button>
            </div>
            {reportView === 'term' && (
              <>
                <button
                  onClick={() => setRefresh((n) => n + 1)}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0A0A0A] bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Làm mới
                </button>
                <button
                  disabled={loading || exporting || !data?.total}
                  onClick={exportRows}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D6FC2] hover:bg-[#175A9E] rounded-lg btn-primary-lift disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exporting ? 'Đang xuất…' : 'Xuất Excel'}
                </button>
              </>
            )}
          </div>
        }
      />

      {reportView === 'multi-term' ? (
        <MultiTermTrendsPanel admin={admin} />
      ) : (
        <>
          {exportNotice && (
            <div
              role="status"
              className="p-3 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46] font-medium"
            >
              {exportNotice}
            </div>
          )}

          {/* FILTER BAR (ẩn dropdown Lớp khi Admin đang ở cấp toàn trường) */}
          <FilterBar
            searchQuery={query}
            onSearchChange={(q) => setFilter('q', q)}
            searchPlaceholder="Tìm theo MSSV hoặc họ tên sinh viên..."
            searchAriaLabel="Tìm sinh viên"
            hasActiveFilters={hasFilters}
            onClearFilters={clearFilters}
            selects={[
              ...(admin
                ? [
                    {
                      key: 'facultyId',
                      label: 'Tất cả Khoa',
                      value: facultyId,
                      options: options.faculties.map((f) => ({ value: f.id, label: f.name })),
                      onChange: (val: string) => setFilter('facultyId', val),
                      ariaLabel: 'Khoa',
                    },
                  ]
                : []),
              ...(!admin || facultyId || classId
                ? [
                    {
                      key: 'classId',
                      label: 'Tất cả lớp',
                      value: classId,
                      options: options.classes.map((c) => ({ value: c.id, label: c.name || c.code })),
                      onChange: (val: string) => setFilter('classId', val),
                      ariaLabel: 'Lớp',
                    },
                  ]
                : []),
            ]}
          />

          <DataState
            loading={loading}
            loadingMessage="Đang tổng hợp báo cáo điểm rèn luyện…"
            error={loadError}
            onRetry={() => setRefresh((n) => n + 1)}
            isEmpty={!termId}
            emptyTitle="Chưa có kỳ đánh giá"
            emptyDescription="Vui lòng chọn kỳ đánh giá để xem báo cáo thống kê."
          >
            {data && (
              <div className="space-y-4">
                {/* 1. GRID 4 STAT CARDS + 2. PHÂN BỐ XẾP LOẠI */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <StatCard
                    label="Sinh viên kỳ"
                    value={data.total}
                    subtitle={`Không nộp / loại trừ: ${data.excludedStudents}`}
                    icon={Users}
                  />
                  <StatCard
                    label="Đã công bố"
                    value={data.totalEvaluated}
                    subtitle="Có điểm chính thức"
                    icon={Award}
                    highlight
                  />
                  <StatCard
                    label="Chưa có kết quả"
                    value={data.pendingStudents}
                    subtitle="Đang chấm hoặc chờ duyệt"
                    icon={Clock}
                  />
                  <StatCard
                    label="Điểm trung bình"
                    value={data.averageScore !== null && data.averageScore !== undefined ? data.averageScore : '—'}
                    subtitle="Tính trên SV có điểm"
                    icon={GraduationCap}
                  />
                </div>

                <StatusBreakdown
                  title="Phân bố xếp loại của sinh viên có điểm"
                  items={distributionItems}
                  total={data.totalEvaluated}
                />

                {/* 3. TAB CHUYỂN GỌN GIỮA: THEO KHOA | THEO LỚP | CHI TIẾT SINH VIÊN */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      {admin && !facultyId && facultyGroups.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTableTab('faculties')}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            effectiveTableTab === 'faculties'
                              ? 'bg-[#1D6FC2] text-white shadow-2xs'
                              : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          Theo Khoa ({facultyGroups.length})
                        </button>
                      )}
                      {groups.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTableTab('classes')}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            effectiveTableTab === 'classes'
                              ? 'bg-[#1D6FC2] text-white shadow-2xs'
                              : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <Layers className="w-3.5 h-3.5" />
                          Theo Lớp ({groups.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTableTab('students')}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          effectiveTableTab === 'students'
                            ? 'bg-[#1D6FC2] text-white shadow-2xs'
                            : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        Chi tiết Sinh viên ({data.total})
                      </button>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      {effectiveTableTab === 'faculties'
                        ? 'Bấm tên Khoa để xem các lớp thuộc Khoa'
                        : effectiveTableTab === 'classes'
                          ? 'Bấm tên Lớp để xem kết quả chi tiết sinh viên'
                          : `Trang ${page} / ${Math.max(1, Math.ceil(data.total / pageSize))}`}
                    </span>
                  </div>

                  {effectiveTableTab === 'faculties' && admin && facultyGroups.length > 0 && (
                    <RankingTable
                      columns={facultySummaryColumns}
                      data={facultyGroups}
                      keyExtractor={(r: any) => r.id}
                      emptyMessage="Chưa có dữ liệu phân công Khoa cho kỳ này."
                    />
                  )}

                  {effectiveTableTab === 'classes' && groups.length > 0 && (
                    <RankingTable
                      columns={classSummaryColumns}
                      data={groups}
                      keyExtractor={(r: any) => r.id}
                      emptyMessage="Chưa có dữ liệu tổng hợp theo lớp."
                    />
                  )}

                  {effectiveTableTab === 'students' && (
                    <>
                      {rows.length === 0 ? (
                        <div className="p-8 text-center text-xs text-[#6B6B6B] border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                          Không tìm thấy sinh viên nào phù hợp với bộ lọc hiện tại.
                        </div>
                      ) : (
                        <div className="overflow-x-auto rounded-xl border border-slate-200">
                          <table className="w-full text-left text-xs sm:text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold text-[11px] uppercase tracking-wider">
                                <th className="py-2.5 px-3.5">Sinh viên</th>
                                <th className="py-2.5 px-3.5">Lớp</th>
                                {admin && <th className="py-2.5 px-3.5">Khoa</th>}
                                <th className="py-2.5 px-3.5">Trạng thái</th>
                                <th className="py-2.5 px-3.5">Điểm</th>
                                <th className="py-2.5 px-3.5">Xếp loại</th>
                                <th className="py-2.5 px-3.5 text-right">Thao tác</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {rows.map((r) => (
                                <tr key={r.studentId} className="hover:bg-slate-50/70 transition-colors">
                                  <td className="py-2.5 px-3.5">
                                    <div className="font-bold text-slate-900">{r.student?.fullName}</div>
                                    <span className="text-[11px] text-slate-500 font-mono">
                                      {r.student?.studentCode}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-slate-700 font-medium">
                                    {r.class?.name || r.class?.code}
                                  </td>
                                  {admin && (
                                    <td className="py-2.5 px-3.5 text-slate-500 text-xs">{r.faculty?.name}</td>
                                  )}
                                  <td className="py-2.5 px-3.5">
                                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 border border-slate-200 text-slate-700">
                                      {evaluationStatus(r)}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 font-mono">
                                    <strong className="text-sm font-bold text-slate-900">
                                      {r.officialScore !== null && r.officialScore !== undefined
                                        ? `${r.officialScore} đ`
                                        : '—'}
                                    </strong>
                                  </td>
                                  <td className="py-2.5 px-3.5">
                                    <span
                                      className={`px-2 py-0.5 rounded text-xs font-semibold ${
                                        r.classification === 'Xuất sắc'
                                          ? 'bg-[#ECFDF5] text-[#065F46]'
                                          : r.classification === 'Tốt'
                                          ? 'bg-[#F0F6FC] text-[#12457A]'
                                          : r.classification === 'Khá'
                                          ? 'bg-[#F0F9FF] text-[#0369A1]'
                                          : r.classification === 'Trung bình'
                                          ? 'bg-[#FFFBEB] text-[#92400E]'
                                          : r.classification === 'Yếu' || r.classification === 'Kém'
                                          ? 'bg-[#FEF2F2] text-[#991B1B]'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      {r.state === 'NOT_SUBMITTED_RECORDED' && (r.exclusionReason || !r.notSubmittedReason) ? '—' : r.classification || 'Chưa công bố'}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-2">
                                      {r.publicationRevision && (
                                        <span className="font-mono text-[11px] text-slate-400">
                                          v{r.publicationRevision}
                                        </span>
                                      )}
                                      <Link
                                        title="Xem phiếu"
                                        aria-label="Xem phiếu"
                                        className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 text-[#1D6FC2] hover:bg-blue-100 transition inline-flex items-center justify-center"
                                        to={
                                          (admin ? '/admin/results/' : '/officer/students/') +
                                          r.studentId +
                                          (admin ? '' : '/assessment') +
                                          '?termId=' +
                                          termId
                                        }
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                      </Link>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3 pt-2 text-xs text-[#6B6B6B]">
                        <span>
                          Hiển thị {rows.length} / {data.total} sinh viên
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            disabled={page <= 1}
                            onClick={() => setFilter('page', String(page - 1))}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-medium"
                          >
                            Trước
                          </button>
                          <span className="font-semibold text-slate-900">
                            {page} / {Math.max(1, Math.ceil(data.total / pageSize))}
                          </span>
                          <button
                            disabled={page * pageSize >= data.total}
                            onClick={() => setFilter('page', String(page + 1))}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-medium"
                          >
                            Sau
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </DataState>
        </>
      )}
    </div>
  );
};
