import React, { useState, useEffect, useMemo } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  X,
  ChevronDown,
  LayoutDashboard,
  ClipboardCheck,
  FileCheck2,
  MessageSquareWarning,
  BookOpen,
  CalendarDays,
  FileSpreadsheet,
  Users,
  ShieldAlert,
  Sparkles,
  Award,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  UserCircle2,
  LogOut,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../lib/apiClient';
import { useNotificationFeed } from '../hooks/useNotificationFeed';
import { roleNavigation, currentNavigation, navigationHref, type NavigationItem } from '../lib/roleNavigation';
import { toast } from '../components/ui/Toast';
import { connectRealtime, disconnectRealtime, useRealtimeEvents } from '../lib/realtime';

const navIconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  '/student': LayoutDashboard,
  '/student/scores': ClipboardCheck,
  '/student/evidence': FileCheck2,
  '/student/appeals': MessageSquareWarning,
  '/officer': LayoutDashboard,
  '/officer/evaluations': ClipboardCheck,
  '/officer/appeals': MessageSquareWarning,
  '/officer/activities': CalendarDays,
  '/officer/grounding-import': FileSpreadsheet,
  '/officer/criteria': BookOpen,
  '/admin': LayoutDashboard,
  '/admin/results': Award,
  '/admin/activities': CalendarDays,
  '/admin/clubs': FileSpreadsheet,
  '/admin/appeals': MessageSquareWarning,
  '/admin/reports': FileSpreadsheet,
  '/admin/terms': Layers,
  '/admin/criteria': BookOpen,
  '/admin/users': Users,
  '/admin/monitoring': ShieldAlert,
  '/ai-test': Sparkles,
};

interface NavGroup {
  title: string;
  items: NavigationItem[];
}

export const AppLayout: React.FC = () => {
  const { user, activeTerm, terms, switchRole, switchTerm, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const notificationFeed = useNotificationFeed(user?.id, location.pathname === '/notifications' ? location.key : undefined);
  const { items: notifications, unreadCount, loading: notificationsLoading, error: notificationLoadError } = notificationFeed;

  useEffect(() => {
    if (!user?.id) {
      disconnectRealtime();
      return;
    }
    connectRealtime();
    return () => {
      disconnectRealtime();
    };
  }, [user?.id]);

  useRealtimeEvents(
    ['NOTIFICATION_CREATED', 'PUBLICATION_UPDATED', 'PROFILE_ISSUE_UPDATED'],
    () => {
      void notificationFeed.reload();
    },
  );
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('edupoint_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('edupoint_sidebar_collapsed', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const selectedTermId = new URLSearchParams(location.search).get('termId') || activeTerm?.id;
  const handleTermChange = (newTermId: string) => {
    const t = terms.find((item) => item.id === newTermId);
    if (t) {
      switchTerm(t);
      const params = new URLSearchParams(location.search);
      params.set('termId', t.id);
      ['classId','facultyId','state','status','filter','q','page','returnTo','jobPage','jobStatus'].forEach(key => params.delete(key));
      let pathname = location.pathname;
      if (/^\/officer\/students\/[^/]+\/assessment$/.test(pathname)) pathname = '/officer/students';
      else if (pathname.startsWith('/officer/review/')) pathname = '/officer/queue';
      else if (pathname.startsWith('/admin/results/') || pathname.startsWith('/admin/evidence/')) pathname = '/admin/results';
      else if (/^\/student\/evidence\/[^/]+/.test(pathname)) pathname = '/student/evidence';
      navigate({ pathname, search: params.toString() });
    }
  };
  const [workCounts, setWorkCounts] = useState<{ key: string; evidence: number; appeals: number } | null>(null);
  const countsKey = user?.id + ':' + selectedTermId + ':' + location.pathname;
  useEffect(() => {
    let cancelled = false;
    if (user?.role === 'STAFF' && selectedTermId) {
      apiClient.getKpiSummary(selectedTermId).then(data => {
        if (!cancelled) setWorkCounts({ key: countsKey, evidence: data.pendingEvidences, appeals: data.pendingAppeals });
      }).catch(() => { if (!cancelled) setWorkCounts(null); });
    }
    return () => { cancelled = true; };
  }, [countsKey, user?.role]);

  const handleMarkAllRead = async () => {
    try {
      await notificationFeed.markAllRead();
    } catch {
      toast.error('Không thể cập nhật thông báo. Vui lòng thử lại.');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // Điều hướng Web theo vai trò; chỉ đưa các luồng Core đã có API vào menu.
  const navGroups: NavGroup[] = useMemo(() => {
    if (!user) return [];

    if (roleNavigation[user.role]) return [{ title: user.role === 'STAFF' ? 'CÁN BỘ KHOA' : 'ADMIN / CTSV', items: roleNavigation[user.role] }];

    return [
      {
        title: 'HỌC KỲ HIỆN TẠI',
        items: [
          { label: 'Tổng quan', path: '/student' },
          { label: 'Chấm điểm rèn luyện', path: '/student/scores' },
        ],
      },
      {
        title: 'HỒ SƠ & KẾT QUẢ',
        items: [
          { label: 'Minh chứng của tôi', path: '/student/evidence' },
          { label: 'Phúc khảo', path: '/student/appeals' },
        ],
      },
    ];
  }, [user]);

  const currentSection = currentNavigation(user?.role || '', location.pathname);
  const sectionHref = (path: string) => navigationHref(path, location.search, activeTerm?.id, location.pathname);

  // Dynamic Breadcrumb resolver
  const breadcrumbs = useMemo(() => {
    const p = location.pathname;
    if (currentSection) {
      const roleLabel = user?.role === 'ADMIN' ? 'Admin/CTSV' : 'Cán bộ Khoa';
      const tab =
        currentSection.tabs?.find(t => p === t.path || p.startsWith(t.path + '/')) ||
        (p.startsWith('/officer/review/')
          ? currentSection.tabs?.find(t => t.path === '/officer/queue')
          : p.startsWith('/officer/students')
            ? currentSection.tabs?.find(t => t.path === '/officer/evaluations')
            : p.startsWith('/admin/evidence/')
              ? currentSection.tabs?.find(t => t.path === '/admin/results')
              : currentSection.tabs?.[0]);
      return [{ label: roleLabel, path: user?.role === 'ADMIN' ? '/admin' : '/officer' }, { label: currentSection.label, path: sectionHref(currentSection.path) }, ...(tab ? [{ label: tab.label, path: sectionHref(tab.path) }] : []), ...(/\/(assessment|review\/[^/]+|evidence\/[^/]+)$/.test(p) || /^\/admin\/results\/[^/]+$/.test(p) ? [{ label: 'Chi tiết hồ sơ' }] : [])];
    }
    const crumbs: { label: string; path?: string }[] = [];

    if (p.startsWith('/student')) {
      crumbs.push({ label: 'Sinh viên', path: '/student' });
      if (p === '/student') return crumbs;
      if (p === '/student/evidence') crumbs.push({ label: 'Minh chứng của tôi' });
      else if (p === '/student/evidence/new') crumbs.push({ label: 'Danh sách minh chứng', path: '/student/evidence' }, { label: 'Nộp minh chứng mới' });
      else if (p.includes('/supplement')) crumbs.push({ label: 'Danh sách minh chứng', path: '/student/evidence' }, { label: 'Bổ sung hồ sơ' });
      else if (p.startsWith('/student/evidence/')) crumbs.push({ label: 'Danh sách minh chứng', path: '/student/evidence' }, { label: 'Chi tiết hồ sơ' });
      else if (p === '/student/scores') crumbs.push({ label: 'Chấm điểm rèn luyện' });
      else if (p === '/student/what-can-i-claim') crumbs.push({ label: 'Chấm điểm rèn luyện', path: '/student/scores' });
      else if (p === '/student/criteria') crumbs.push({ label: 'Chấm điểm rèn luyện', path: '/student/scores' });
      else if (p === '/student/appeals') crumbs.push({ label: 'Khiếu nại điểm' });
    } else if (p.startsWith('/officer')) {
      crumbs.push({ label: 'Cán bộ', path: '/officer' });
      if (p === '/officer') return crumbs;
      if (p === '/officer/evaluations') crumbs.push({ label: 'Xử lý đánh giá theo lớp' });
      else if (p === '/officer/queue') crumbs.push({ label: 'Minh chứng' });
      else if (p.startsWith('/officer/review/')) crumbs.push({ label: 'Minh chứng', path: '/officer/queue' }, { label: 'Chi tiết hồ sơ' });
      else if (p === '/officer/appeals') crumbs.push({ label: 'Phúc khảo' });
      else if (p === '/officer/students') crumbs.push({ label: 'Danh sách đánh giá' });
      else if (p === '/officer/activities' || p === '/officer/external-activities') crumbs.push({ label: 'Quản lý hoạt động' });
      else if (p === '/officer/criteria') crumbs.push({ label: 'Tiêu chí & quy chế' });
    } else if (p.startsWith('/admin')) {
      crumbs.push({ label: 'Quản trị hệ thống', path: '/admin' });
      if (p === '/admin') return crumbs;
      if (p === '/admin/users') crumbs.push({ label: 'Quản lý tài khoản' });
      else if (p === '/admin/terms') crumbs.push({ label: 'Kỳ đánh giá' });
      else if (p === '/admin/criteria' || p === '/admin/rules' || p === '/admin/knowledge-base') crumbs.push({ label: 'Bộ tiêu chí' });
      else if (p === '/admin/activities') crumbs.push({ label: 'Hoạt động cấp Trường' });
      else if (p === '/admin/clubs') crumbs.push({ label: 'Quản lý CLB' });
      else if (p === '/admin/results') crumbs.push({ label: 'Tiếp nhận & công bố' });
      else if (p === '/admin/appeals') crumbs.push({ label: 'Giám sát phúc khảo' });
      else if (p === '/admin/reports' || p === '/admin/historical-results') crumbs.push({ label: 'Báo cáo kết quả' });
      else if (p === '/admin/ai-center' || p === '/admin/ai-config' || p === '/admin/ground-truth' || p === '/admin/ai-evaluation') crumbs.push({ label: 'Trung tâm AI' });
      else if (p === '/admin/monitoring' || p === '/admin/audit-logs' || p === '/admin/health') crumbs.push({ label: 'Giám sát & Kiểm toán' });
    } else if (p === '/ai-test') {
      crumbs.push({ label: 'Chạy thử AI minh chứng' });
    } else if (p === '/account') {
      crumbs.push({ label: 'Hồ sơ & Tài khoản' });
    }

    return crumbs;
  }, [location.pathname, location.search, user?.role, activeTerm?.id]);

  const isNavItemActive = (path: string) => {
    if (roleNavigation[user?.role || '']) return currentSection?.path === path;
    if (path === '/student/evidence') {
      return location.pathname === path || (location.pathname.startsWith(`${path}/`) && !location.pathname.startsWith(`${path}/new`));
    }
    return location.pathname === path || (!['/student', '/officer', '/admin'].includes(path) && location.pathname.startsWith(`${path}/`));
  };

  const [openAccordions, setOpenAccordions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (currentSection?.path) {
      setOpenAccordions({ [currentSection.path]: true });
    } else {
      setOpenAccordions({});
    }
  }, [currentSection?.path]);

  const toggleAccordion = (path: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setOpenAccordions((prev) => ({
      ...prev,
      [path]: prev[path] === undefined ? currentSection?.path !== path : !prev[path],
    }));
  };

  const renderNavItem = (item: NavigationItem, onNavigate?: () => void, collapsed = false, darkSidebar = false) => {
    const hasTabs = Boolean(item.tabs && item.tabs.length > 0);
    const isSectionActive = isNavItemActive(item.path);
    const isOpen = openAccordions[item.path] ?? isSectionActive;

    const NavIcon = navIconMap[item.path];

    if (collapsed) {
      return (
        <Link
          key={item.path}
          to={sectionHref(item.path)}
          onClick={onNavigate}
          title={item.label}
          className={`flex items-center justify-center p-2.5 rounded-xl transition-all duration-150 ${
            darkSidebar
              ? isSectionActive
                ? 'bg-white text-[#1D6FC2] shadow-sm'
                : 'text-blue-100 hover:bg-white/15 hover:text-white'
              : isSectionActive
                ? 'bg-[#E8F2FC] text-[#1D6FC2]'
                : 'text-[#475569] hover:bg-slate-100'
          }`}
        >
          {NavIcon && <NavIcon className="h-5 w-5 shrink-0" />}
        </Link>
      );
    }

    if (!hasTabs) {
      return (
        <Link
          key={item.path}
          to={sectionHref(item.path)}
          onClick={onNavigate}
          className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all duration-150 ${
            darkSidebar
              ? isSectionActive
                ? 'bg-white text-[#1D6FC2] font-bold shadow-sm'
                : 'text-blue-50/90 hover:text-white hover:bg-white/12 font-medium'
              : isSectionActive
                ? 'bg-[#E8F2FC] text-[#1D6FC2] font-semibold shadow-2xs ring-1 ring-[#C7DFF6]'
                : 'text-[#475569] hover:text-[#0F172A] hover:bg-white font-medium'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {NavIcon && (
              <NavIcon
                className={`h-4 w-4 shrink-0 ${
                  darkSidebar
                    ? isSectionActive ? 'text-[#1D6FC2]' : 'text-blue-200'
                    : isSectionActive ? 'text-[#1D6FC2]' : 'text-slate-400'
                }`}
              />
            )}
            <span className="truncate">{item.label}</span>
          </span>
          {item.path === '/officer/appeals' && Boolean(workCounts?.appeals) && (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${darkSidebar ? 'bg-rose-500 text-white' : 'bg-rose-100 text-rose-700'}`}>
              {workCounts?.appeals}
            </span>
          )}
        </Link>
      );
    }

    return (
      <div key={item.path} className="space-y-1">
        <div
          className={`group flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all duration-150 cursor-pointer select-none ${
            darkSidebar
              ? isSectionActive
                ? 'bg-white text-[#1D6FC2] font-bold shadow-sm'
                : 'text-blue-50/90 hover:text-white hover:bg-white/12 font-medium'
              : isSectionActive
                ? 'text-[#1D6FC2] font-semibold bg-[#E8F2FC] ring-1 ring-[#C7DFF6]'
                : 'text-[#475569] hover:text-[#0F172A] hover:bg-white font-medium'
          }`}
          onClick={(e) => toggleAccordion(item.path, e)}
        >
          <Link
            to={sectionHref(item.path)}
            onClick={(e) => {
              e.stopPropagation();
              setOpenAccordions((prev) => ({ ...prev, [item.path]: true }));
              onNavigate?.();
            }}
            className="flex items-center gap-2.5 flex-1 min-w-0"
          >
            {NavIcon && (
              <NavIcon
                className={`h-4 w-4 shrink-0 ${
                  darkSidebar
                    ? isSectionActive ? 'text-[#1D6FC2]' : 'text-blue-200'
                    : isSectionActive ? 'text-[#1D6FC2]' : 'text-slate-400'
                }`}
              />
            )}
            <span className="truncate">{item.label}</span>
          </Link>
          <button
            type="button"
            onClick={(e) => toggleAccordion(item.path, e)}
            className={`p-0.5 rounded transition shrink-0 ${
              darkSidebar
                ? isSectionActive ? 'text-[#1D6FC2] hover:bg-blue-50' : 'text-blue-200 hover:text-white hover:bg-white/15'
                : 'text-slate-400 group-hover:text-slate-600 hover:bg-slate-200/50'
            }`}
            aria-label={isOpen ? 'Thu gọn' : 'Mở rộng'}
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-0' : '-rotate-90'}`}
            />
          </button>
        </div>

        {isOpen && (
          <div className={`ml-4 pl-3 space-y-0.5 py-0.5 ${darkSidebar ? 'border-l border-white/25' : 'border-l border-slate-200/90'}`}>
            {item.tabs!.map((tab) => {
              const isTabActive =
                location.pathname === tab.path ||
                (location.pathname.startsWith(tab.path + '/') && tab.path !== item.path) ||
                (tab.path === '/admin/results' && location.pathname.startsWith('/admin/evidence/')) ||
                (tab.path === '/officer/evaluations' && location.pathname.startsWith('/officer/students')) ||
                (tab.path === '/officer/queue' && location.pathname.startsWith('/officer/review/'));
              const count =
                workCounts?.key === countsKey && tab.path === '/officer/queue'
                  ? workCounts.evidence
                  : undefined;

              return (
                <Link
                  key={tab.path}
                  to={sectionHref(tab.path)}
                  onClick={onNavigate}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                    darkSidebar
                      ? isTabActive
                        ? 'bg-white/20 text-white font-semibold border border-white/25'
                        : 'text-blue-100/85 hover:text-white hover:bg-white/10 font-medium'
                      : isTabActive
                        ? 'bg-white text-[#1D6FC2] font-semibold shadow-2xs border border-slate-200/80'
                        : 'text-[#64748B] hover:text-[#0F172A] hover:bg-white/90 font-medium'
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {typeof count === 'number' && count > 0 && (
                    <span className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${darkSidebar ? 'bg-white text-[#1D6FC2]' : 'bg-blue-100 text-[#1D6FC2]'}`}>
                      {count}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] print:bg-white text-[#0A0A0A] font-sans antialiased">
      
      {/* 1. TOPBAR HEADER (Genesis Precision Header) */}
      <header className="sticky top-0 z-40 bg-[#FFFFFF] border-b border-[#E8E8EC] transition-all print:hidden">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-2 sm:gap-4">
          
          {/* Logo & Mobile Menu Button */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden shrink-0 p-1.5 rounded-[6px] text-[#6B6B6B] hover:text-[#0A0A0A] hover:bg-[#FAFAFA] text-xs font-semibold border border-[#E8E8EC]"
            >
              {mobileMenuOpen ? 'Đóng' : 'Menu'}
            </button>

            <Link to="/" className="flex items-center gap-2 sm:gap-2.5 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D6FC2] rounded-[6px]">
              <img
                src="/dut-logo.png"
                alt="Logo Đại học Bách Khoa"
                className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-sm sm:text-base font-bold font-heading tracking-tight text-[#0A0A0A] leading-none">
                  Edu<span className="text-[#1D6FC2]">Point</span>
                </span>
                <span className="text-[10px] text-[#6B6B6B] hidden sm:block mt-0.5">
                  Đại học Bách Khoa – ĐH Đà Nẵng
                </span>
              </div>
            </Link>
          </div>

          {/* Controls: Term Selector, Role Switcher & User Profile */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
            
            {/* Term Selector */}
            <div className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 bg-[#FFFFFF] hover:bg-[#FAFAFA] border border-[#E8E8EC] rounded-[6px] text-xs font-medium text-[#0A0A0A] transition min-w-0">
              <Calendar className="w-3.5 h-3.5 text-[#1D6FC2] shrink-0" />
              <select
                value={selectedTermId}
                onChange={(e) => handleTermChange(e.target.value)}
                className="bg-transparent border-none text-[#0A0A0A] font-semibold focus:outline-none cursor-pointer text-xs max-w-[92px] sm:max-w-none truncate"
                title="Chọn kỳ học đánh giá"
              >
                {terms.length > 0 ? (
                  terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} {t.status === 'ACTIVE' ? '(Hiện tại)' : ''}
                    </option>
                  ))
                ) : (
                  <option value="" disabled>
                    {activeTerm?.name || 'Chưa có kỳ đánh giá'}
                  </option>
                )}
              </select>
            </div>

            {/* User Official Role Badge (No continuous pulse) */}
            <div className="hidden sm:flex items-center px-2.5 py-1 rounded-[6px] text-xs font-medium bg-[#F0F6FC] text-[#1D6FC2] border border-[#C2DBF2]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1D6FC2] mr-1.5"></span>
              {user?.role === 'STUDENT' ? 'Sinh viên' : user?.role === 'STAFF' ? 'Cán bộ Khoa' : 'Quản trị viên'}
            </div>

            {/* Notifications Button with Bell Icon */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowNotifMenu(!showNotifMenu);
                }}
                className="relative p-2 text-[#6B6B6B] hover:text-[#1D6FC2] hover:bg-[#F0F6FC] rounded-[6px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D6FC2] flex items-center justify-center border border-transparent hover:border-[#E8E8EC]"
                title="Thông báo"
                aria-label="Thông báo"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-[#EF4444] text-white text-[10px] font-bold">
                    {unreadCount}
                  </span>
                )}
              </button>

              {/* Notification Dropdown */}
              {showNotifMenu && (
                <div className="absolute right-0 mt-2 w-80 bg-[#FFFFFF] border border-[#E8E8EC] rounded-[8px] shadow-lg z-50 p-3">
                  <div className="flex items-center justify-between pb-2 border-b border-[#E8E8EC]">
                    <span className="text-xs font-bold font-heading text-[#0A0A0A] uppercase tracking-wider">
                      Thông báo ({unreadCount})
                    </span>
                    <button
                      onClick={handleMarkAllRead}
                      disabled={notificationsLoading || !unreadCount}
                      className="text-[11px] text-[#1D6FC2] hover:text-[#175A9E] hover:underline font-medium"
                    >
                      Đánh dấu đã đọc
                    </button>
                  </div>
                  <div className="divide-y divide-[#E8E8EC] max-h-72 overflow-y-auto mt-1 scrollbar-thin">
                    {notificationLoadError ? (
                      <div className="p-4 text-xs text-[#DC2626]">Không tải được thông báo từ máy chủ.</div>
                    ) : notificationsLoading ? (
                      <div className="p-4 text-xs text-[#6B6B6B]">Đang tải thông báo…</div>
                    ) : notifications.length === 0 ? (
                      <div className="p-4 text-xs text-[#6B6B6B]">Chưa có thông báo.</div>
                    ) : notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-[6px] text-xs transition cursor-pointer ${
                          n.isRead ? 'bg-[#FFFFFF] opacity-75' : 'bg-[#F0F6FC] font-medium'
                        }`}
                        onClick={() => {
                          setShowNotifMenu(false);
                          if (!n.isRead) void notificationFeed.markRead(n.id).catch(() => undefined);
                          if (n.targetPath?.startsWith('/') && !n.targetPath.startsWith('//')) navigate(n.targetPath);
                          else if (user?.role === 'STUDENT') navigate('/student/evidence');
                          else if (user?.role === 'STAFF') navigate('/officer/queue');
                          else navigate('/notifications');
                        }}
                      >
                        <div className="font-semibold text-[#0A0A0A]">{n.title}</div>
                        <div className="text-[#6B6B6B] text-[11px] mt-0.5">{n.content}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>
      </header>

      {/* 2. BODY LAYOUT: FULL-HEIGHT SIDEBAR RAIL + MAIN CONTENT */}
      <div className="flex-1 w-full flex print:block">
        
        {/* Desktop Sidebar: Flush Full-Height Blue Collapsible Rail */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 print:hidden transition-all duration-200 bg-gradient-to-b from-[#1D6FC2] to-[#134D8B] text-white border-r border-[#175A9E]/50 shadow-sm ${
            sidebarCollapsed ? 'w-[68px]' : 'w-60'
          }`}
        >
          <div className="sticky top-14 h-[calc(100vh-3.5rem)] flex flex-col p-3 gap-3">
            <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
              <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between px-1'}`}>
                {!sidebarCollapsed && (
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-100/90">
                    Điều hướng
                  </span>
                )}
                <button
                  type="button"
                  onClick={toggleSidebarCollapsed}
                  title={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
                  aria-label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
                  className="rounded-lg p-1.5 text-blue-100 hover:bg-white/15 hover:text-white transition"
                >
                  {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
                </button>
              </div>

              <nav className="space-y-4">
                {navGroups.map((group, gIdx) => (
                  <div key={gIdx} className="space-y-1">
                    {!sidebarCollapsed && (
                      <div className="px-2.5 py-0.5 text-[10px] font-bold font-heading text-blue-200/80 uppercase tracking-wider">
                        {group.title}
                      </div>
                    )}
                    <div className="space-y-1">
                      {group.items.map((item) => renderNavItem(item, undefined, sidebarCollapsed, true))}
                    </div>
                  </div>
                ))}
              </nav>
            </div>

            {/* Khối Hồ sơ & Đăng xuất hài hòa với panel trái */}
            <div className="shrink-0 pt-3 border-t border-white/15">
              {sidebarCollapsed ? (
                <div className="flex flex-col items-center gap-1.5">
                  <div
                    title={user?.fullName || 'Tài khoản'}
                    className="w-8 h-8 rounded-full bg-white/20 text-white ring-1 ring-white/25 flex items-center justify-center font-semibold text-xs"
                  >
                    {user?.fullName ? user.fullName.split(' ').pop()?.[0] : 'U'}
                  </div>
                  <Link
                    to="/account"
                    title="Hồ sơ & Tài khoản"
                    className={`p-2 rounded-xl transition ${
                      location.pathname === '/account'
                        ? 'bg-white text-[#1D6FC2] shadow-xs'
                        : 'text-blue-100/90 hover:bg-white/12 hover:text-white'
                    }`}
                  >
                    <UserCircle2 className="w-4 h-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    title="Đăng xuất"
                    className="p-2 rounded-xl text-blue-100/80 hover:bg-white/12 hover:text-white transition cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 px-2.5 pb-2 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-white/20 text-white ring-1 ring-white/25 flex items-center justify-center font-semibold text-xs shrink-0">
                      {user?.fullName ? user.fullName.split(' ').pop()?.[0] : 'U'}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{user?.fullName}</div>
                      <div className="text-[11px] text-blue-100/75 truncate">{user?.email}</div>
                    </div>
                  </div>

                  <Link
                    to="/account"
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-all ${
                      location.pathname === '/account'
                        ? 'bg-white text-[#1D6FC2] font-semibold shadow-xs'
                        : 'text-blue-50/90 hover:bg-white/12 hover:text-white font-medium'
                    }`}
                  >
                    <UserCircle2 className={`w-4 h-4 shrink-0 ${location.pathname === '/account' ? 'text-[#1D6FC2]' : 'text-blue-200'}`} />
                    <span>Hồ sơ &amp; Tài khoản</span>
                  </Link>

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-blue-100/85 hover:bg-white/12 hover:text-white transition-all cursor-pointer"
                  >
                    <LogOut className="w-4 h-4 shrink-0 text-blue-200/90" />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="fixed inset-0 bg-[#0A0A0A]/30 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative w-64 bg-[#FFFFFF] h-full p-4 flex flex-col shadow-xl z-10 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E8E8EC] font-bold text-sm text-[#0A0A0A]">
                <span>Menu Điều hướng</span>
                <button onClick={() => setMobileMenuOpen(false)} className="text-[#6B6B6B] hover:text-[#0A0A0A] p-1 rounded-[6px]">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mobile Term Selector */}
              <div className="p-2.5 bg-[#FAFAFA] border border-[#E8E8EC] rounded-[8px] space-y-1">
                <div className="text-[10px] font-bold text-[#9C9C9C] uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-3 h-3 text-[#1D6FC2]" />
                  <span>Kỳ đánh giá</span>
                </div>
                <select
                  value={selectedTermId}
                  onChange={(e) => {
                    handleTermChange(e.target.value);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full bg-[#FFFFFF] border border-[#E8E8EC] text-[#0A0A0A] font-semibold rounded-[6px] px-2 py-1.5 text-xs focus:outline-none"
                >
                  {terms.length > 0 ? (
                    terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.status === 'ACTIVE' ? '(Hiện tại)' : ''}
                      </option>
                    ))
                  ) : (
                    <option value="" disabled>
                      {activeTerm?.name || 'Chưa có kỳ đánh giá'}
                    </option>
                  )}
                </select>
              </div>
              <nav className="space-y-4 overflow-y-auto flex-1">
                {navGroups.map((group, gIdx) => (
                  <div key={gIdx} className="space-y-1">
                    <div className="px-2 text-[10px] font-bold font-heading text-[#9C9C9C] uppercase tracking-wider">
                      {group.title}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item) =>
                        renderNavItem(item, () => setMobileMenuOpen(false))
                      )}
                    </div>
                  </div>
                ))}
              </nav>
              <div className="pt-3 border-t border-[#E8E8EC] space-y-1.5">
                <div className="px-2 pb-1">
                  <div className="text-xs font-bold text-[#0A0A0A] truncate">{user?.fullName}</div>
                  <div className="text-[11px] text-[#6B6B6B] truncate">{user?.email}</div>
                </div>
                <Link
                  to="/account"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 py-2 px-3 text-xs font-medium text-[#0A0A0A] hover:bg-[#F0F6FC] hover:text-[#1D6FC2] rounded-[6px]"
                >
                  <UserCircle2 className="w-3.5 h-3.5" />
                  <span>Hồ sơ &amp; Tài khoản</span>
                </Link>
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleLogout();
                  }}
                  className="w-full flex items-center gap-2 py-2 text-xs font-semibold text-[#EF4444] hover:bg-[#FEF2F2] rounded-[6px] text-left px-3"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-5 print:p-0">
          <div className="max-w-[1440px] mx-auto print:max-w-none">
            {/* Elegant Breadcrumb Navigation */}
            {breadcrumbs.length > 0 && (
              <nav aria-label="Đường dẫn trang" className="mb-4 flex items-center gap-1.5 text-xs text-[#6B6B6B] print:hidden">
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={idx}>
                      {idx > 0 && <span className="text-[#9C9C9C]">/</span>}
                      {crumb.path && !isLast ? (
                        <Link to={crumb.path} className="hover:text-[#1D6FC2] transition">
                          {crumb.label}
                        </Link>
                      ) : (
                        <span className="text-[#0A0A0A] font-semibold">{crumb.label}</span>
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>
            )}

            <Outlet context={notificationFeed} />
          </div>
        </main>
      </div>

    </div>
  );
};
