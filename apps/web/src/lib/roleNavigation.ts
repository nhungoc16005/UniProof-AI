export type NavigationItem = { label: string; path: string; matches?: string[]; tabs?: { label: string; path: string }[] };
export const roleNavigation: Record<string, NavigationItem[]> = {
  STAFF: [
    { label: 'Tổng quan Khoa', path: '/officer', matches: ['/officer', '/officer/reports', '/officer/students/legacy'] },
    {
      label: 'Thẩm định & Bàn giao',
      path: '/officer/evaluations',
      matches: ['/officer/evaluations', '/officer/students', '/officer/queue', '/officer/review'],
      tabs: [
        { label: 'Chấm điểm theo lớp', path: '/officer/evaluations' },
        { label: 'Hàng đợi minh chứng', path: '/officer/queue' },
      ],
    },
    {
      label: 'Hoạt động & Căn cứ Khoa',
      path: '/officer/activities',
      matches: ['/officer/activities', '/officer/external-activities', '/officer/grounding-import'],
      tabs: [
        { label: 'Hoạt động cấp Khoa', path: '/officer/activities' },
        { label: 'Căn cứ Học vụ & Lớp', path: '/officer/grounding-import' },
      ],
    },
    { label: 'Giải quyết phúc khảo', path: '/officer/appeals', matches: ['/officer/appeals'] },
  ],
  ADMIN: [
    { label: 'Bảng điều hành', path: '/admin' },
    {
      label: 'Quản lý đánh giá',
      path: '/admin/results',
      matches: ['/admin/results', '/admin/evidence', '/admin/activities', '/admin/clubs', '/admin/grounding-import', '/admin/appeals', '/admin/reports', '/admin/historical-results'],
      tabs: [
        { label: 'Tiếp nhận & Công bố', path: '/admin/results' },
        { label: 'Hoạt động cấp Trường', path: '/admin/activities' },
        { label: 'Quản lý CLB', path: '/admin/clubs' },
        { label: 'Nhập dữ liệu Học vụ', path: '/admin/grounding-import' },
        { label: 'Giám sát phúc khảo', path: '/admin/appeals' },
      ],
    },
    {
      label: 'Thiết lập kỳ & Tiêu chí',
      path: '/admin/terms',
      matches: ['/admin/terms', '/admin/criteria', '/admin/rules', '/admin/knowledge-base'],
      tabs: [
        { label: 'Kỳ đánh giá', path: '/admin/terms' },
        { label: 'Bộ tiêu chí', path: '/admin/criteria' },
      ],
    },
    {
      label: 'Người dùng & Hệ thống',
      path: '/admin/users',
      matches: ['/admin/users', '/admin/monitoring', '/admin/audit-logs', '/admin/health', '/ai-test'],
      tabs: [
        { label: 'Tài khoản & Đơn vị', path: '/admin/users' },
        { label: 'Giám sát & AI', path: '/admin/monitoring' },
      ],
    },
  ],
};
export const matchesNavigation = (item: NavigationItem, pathname: string) =>
  (item.matches || [item.path]).some(path => pathname === path || (!['/admin', '/officer'].includes(path) && pathname.startsWith(path + '/')));
export function currentNavigation(role: string, pathname: string) {
  return [...(roleNavigation[role] || [])].reverse().find(item => matchesNavigation(item, pathname));
}
export function navigationHref(path: string, search: string, termId?: string, currentPath?: string) {
  const current = new URLSearchParams(search);
  const selectedTerm = current.get('termId') || termId;
  const returnTo = current.get('returnTo');
  if (returnTo?.startsWith('/') && !returnTo.startsWith('//')) {
    const target = new URL(returnTo, 'https://edupoint.invalid');
    if (target.pathname === path && (!target.searchParams.get('termId') || target.searchParams.get('termId') === selectedTerm)) {
      if (selectedTerm) target.searchParams.set('termId', selectedTerm);
      return target.pathname + target.search;
    }
  }
  const params = path === currentPath ? current : new URLSearchParams();
  if (selectedTerm) params.set('termId', selectedTerm);
  return path + (params.size ? '?' + params.toString() : '');
}
