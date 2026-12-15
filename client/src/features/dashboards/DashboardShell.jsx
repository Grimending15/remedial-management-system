import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  CalendarClock,
  CreditCard,
  Receipt,
  UserCog,
  Layers,
  BookOpen,
  Shield,
  KeyRound,
  LogOut,
  PanelLeft,
  X,
  GraduationCap,
  CheckCircle2,
  UserCheck,
  Bell,
  UserRound,
  Settings,
  ChevronDown,
  ArrowLeft,
  TrendingUp,
} from 'lucide-react';
import { api } from '../../lib/api';
import { ChartCard, LineGraph } from './AnalyticsCharts';
import { formatDateTime, formatTime } from '../../lib/dateTime';
import { queryKeys } from '../../lib/queryClient';
import { useAppContext } from '../../context/AppContext';
import { getDashboardPathForUser, useAuth } from '../auth/useAuth';
import { usePermissions } from '../auth/permissions';
import { RoleSwitchPill } from '../auth/RoleSwitchPill';
import { SectionSwitcher } from '../auth/SectionSwitcher';
import { TermYearSwitcher } from '../academic-calendar/TermYearSwitcher';
import { HistoricalBanner } from '../academic-calendar/HistoricalBanner';
import { DashboardRouteProvider } from './DashboardRouteContext';
import { NotFoundPage } from '../errors/ErrorPages';
import { confirmAction } from '../../lib/notifications';

function StatCard({ label, icon, value, loading, format, color, subValue }) {
  if (loading) {
    return (
      <div className="bg-white rounded-lg border border-stone-200 p-5 min-h-[84px] animate-pulse" aria-hidden="true">
        <div className="flex items-center justify-between text-xs text-stone-500">
          <div className="h-3 w-24 bg-stone-200 rounded" />
          <div className="h-8 w-8 shrink-0 bg-stone-200 rounded-md" />
        </div>
        <div className="mt-1 h-7 w-16 bg-stone-200 rounded" />
        {subValue && <div className="mt-0.5 h-4 w-28 bg-stone-200 rounded" />}
      </div>
    );
  }
  return (
    <div className="bg-white rounded-lg border border-stone-200 p-5 min-h-[84px]">
      <div className="flex items-center justify-between text-xs font-medium text-stone-500">
        <span>{label}</span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-tint text-brand-700">
          {icon}
        </span>
      </div>
      <div className="mt-1.5 text-[22px] font-bold leading-6 tabular-nums text-stone-900">
        {format(value)}
      </div>
      {subValue !== undefined && subValue !== null && (
        <div className="mt-0.5 text-xs font-normal tabular-nums text-stone-400">
          {format({ present: value, total: subValue })}
        </div>
      )}
    </div>
  );
}

function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const notificationsQuery = useQuery({
    queryKey: ['lessons', 'notifications'],
    queryFn: async () => (await api.get('/lessons/notifications')).data.data,
    refetchInterval: 60000,
  });
  const markRead = useMutation({
    mutationFn: async (id) => api.patch(`/lessons/notifications/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lessons', 'notifications'] }),
  });
  const deleteAll = useMutation({
    mutationFn: async () => api.delete('/lessons/notifications'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lessons', 'notifications'] }),
  });
  const notifications = notificationsQuery.data?.notifications || [];
  const unread = notificationsQuery.data?.unreadCount ?? notifications.filter((n) => !n.read_at).length;
  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Lesson notifications"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-bold text-stone-900">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+0.5rem)] z-50 max-h-80 w-80 overflow-y-auto rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg shadow-stone-900/5">
          <div className="flex items-center justify-between border-b border-stone-100 px-3 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Lesson reminders</span>
            {notifications.length > 0 && (
              <button
                type="button"
                disabled={deleteAll.isPending}
                onClick={async () => {
                  const confirmed = await confirmAction({
                    title: 'Delete all notifications?',
                    text: 'All lesson reminders in this list will be removed. New reminders will still arrive before upcoming lessons.',
                    confirmText: 'Delete all',
                  });
                  if (confirmed) deleteAll.mutate();
                }}
                className="text-[10px] font-medium text-red-600 hover:underline disabled:opacity-50"
              >
                {deleteAll.isPending ? 'Deleting…' : 'Delete all'}
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="px-3 py-4 text-xs text-stone-400">No notifications yet.</p>
          ) : notifications.map((notification) => (
            <button
              key={notification.id}
              type="button"
              onClick={() => { if (!notification.read_at) markRead.mutate(notification.id); }}
              className={`block w-full rounded-lg px-3 py-2 text-left text-xs transition-colors hover:bg-stone-50 ${notification.read_at ? 'text-stone-500' : 'font-medium text-stone-800'}`}
            >
              {notification.message}
              {!notification.read_at && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-brand-primary align-middle" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TimetableRowSkeleton() {
  return (
    <div className="px-4 py-3 animate-pulse" aria-hidden="true">
      <div className="flex items-center justify-between">
        <div>
          <div className="h-4 w-32 bg-stone-200 rounded" />
          <div className="mt-1 h-3 w-40 bg-stone-200 rounded" />
        </div>
        <div className="w-16 h-5 bg-stone-200 rounded" />
      </div>
    </div>
  );
}

function PaymentRowSkeleton() {
  return (
    <div className="px-4 py-3 animate-pulse" aria-hidden="true">
      <div className="flex items-center justify-between">
        <div>
          <div className="h-4 w-28 bg-stone-200 rounded" />
          <div className="mt-1 h-3 w-48 bg-stone-200 rounded" />
        </div>
        <div className="w-20 h-5 bg-stone-200 rounded" />
      </div>
    </div>
  );
}

const UsersPage = lazy(() => import('../admin/UsersPage').then((module) => ({ default: module.UsersPage })));
const StudentsPage = lazy(() => import('../admin/StudentsPage').then((module) => ({ default: module.StudentsPage })));
const RolesPage = lazy(() => import('../admin/RolesPage').then((module) => ({ default: module.RolesPage })));
const PermissionsPage = lazy(() => import('../admin/PermissionsPage').then((module) => ({ default: module.PermissionsPage })));
const SchoolManagementPage = lazy(() => import('../admin/SchoolManagementPage').then((module) => ({
  default: module.SchoolManagementPage,
})));
const ParentManagementPage = lazy(() => import('../admin/ParentManagementPage').then((module) => ({
  default: module.ParentManagementPage,
})));
const ProfileSettingsPage = lazy(() => import('../account/ProfileSettingsPage').then((module) => ({
  default: module.ProfileSettingsPage,
})));
const LessonsPage = lazy(() => import('../lessons/LessonsPage').then((module) => ({ default: module.LessonsPage })));
const TimetablePage = lazy(() => import('../lessons/TimetableGrid').then((module) => ({ default: module.TimetablePageNew })));
const TeacherSubjectPage = lazy(() => import('../lessons/TeacherSubjectPage').then((module) => ({
  default: module.TeacherSubjectPage,
})));
const ScopedTeachersPage = lazy(() => import('../lessons/ScopedTeachersPage').then((module) => ({
  default: module.ScopedTeachersPage,
})));
const RemedialPaymentsPage = lazy(() => import('../remedial/RemedialPaymentsPage').then((module) => ({
  default: module.RemedialPaymentsPage,
})));
const RemedialClaimsPage = lazy(() => import('../remedial/RemedialClaimsPage').then((module) => ({
  default: module.RemedialClaimsPage,
})));
const OverviewAnalyticsPage = lazy(() => import('../analytics/OverviewAnalyticsPage').then((module) => ({ default: module.OverviewAnalyticsPage })));
const ClerkClassesPage = lazy(() => import('../remedial/ClerkClassesPage').then((module) => ({
  default: module.ClerkClassesPage,
})));

export function DashboardShell({ title, subtitle, children, showLearnersPanel = true }) {
  const { user, logout } = useAuth();
  const { hasPermission, hasAnyPermission } = usePermissions();
  const { selectedYearId, selectedTermId, selectedSectionId, sections, selectSection, academicYears, selectYearAndTerm } = useAppContext();
  const navigate = useNavigate();
  const location = useLocation();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef(null);
  const sidebarNavRef = useRef(null);
  const sidebarScrollRef = useRef(0);

  useEffect(() => {
    if (sidebarNavRef.current) {
      sidebarNavRef.current.scrollTop = sidebarScrollRef.current;
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!accountMenuOpen) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!accountMenuRef.current?.contains(event.target)) setAccountMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountMenuOpen]);

  const scopeKey = useMemo(
    () => ({
      academicYearId: selectedYearId,
      termId: selectedTermId,
      sectionId: selectedSectionId,
      activeRole: user?.activeRole ?? null,
      userId: user?.id ?? null,
    }),
    [selectedYearId, selectedTermId, selectedSectionId, user?.activeRole, user?.id]
  );
  const hasSelectedPeriod = Boolean(selectedYearId && selectedTermId);

  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard(scopeKey),
    queryFn: async () => {
      const res = await api.get('/remedial/dashboard');
      return res.data.data;
    },
    enabled: Boolean(user && hasSelectedPeriod),
    refetchOnWindowFocus: false,
    placeholderData: (previousData) => previousData,
  });

  if (!user) return null;

  const basePath = getDashboardPathForUser(user);
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const routeSegments = normalizedPath.startsWith(basePath)
    ? normalizedPath.slice(basePath.length).split('/').filter(Boolean)
    : [];
  const activeTab = routeSegments[0] || 'overview';
  const allowedSectionIds = user.authScope?.isUnrestricted
    ? sections.map((section) => Number(section.id))
    : (user.authScope?.sectionAccessIds || user.authScope?.sectionIds || []).map(Number);
  const availableSections = sections.filter((section) =>
    allowedSectionIds.includes(Number(section.id))
  );
  const requiresSectionChoice =
    !user.authScope?.isUnrestricted &&
    availableSections.length > 1 &&
    !selectedSectionId &&
    ['overview', 'students', 'timetable', 'lessons', 'teachers', 'subjects', 'academics', 'fees', 'parents', 'users'].includes(activeTab);
  const navigateTo = (...segments) => {
    const suffix = segments.filter(Boolean).join('/');
    navigate(suffix ? `${basePath}/${suffix}` : basePath);
  };
  const dashboardRoute = { basePath, segments: routeSegments, activeTab, navigateTo };

  const dashboardData = dashboardQuery.isError ? null : dashboardQuery.data;
  const stats = dashboardData?.stats;
  const dashboardValue = (value) => {
    if (!hasSelectedPeriod || dashboardQuery.isError) return '—';
    if (dashboardQuery.isLoading) return '…';
    return value ?? 0;
  };
  const dashboardErrorMessage =
    dashboardQuery.error?.friendlyMessage ||
    dashboardQuery.error?.response?.data?.message ||
    'Dashboard data could not be loaded.';
  const isAdminOrSuper = user.activeRole === 'superadmin' || user.activeRole === 'admin';
  const isPanelHead = user.activeRole === 'panel_head';
  const useAnalyticsOverview = ['admin', 'superadmin', 'academic_chair', 'class_teacher', 'teacher', 'remedial_clerk', 'panel_head'].includes(user.activeRole);
  // Shared with the Analytics page (same query key for the default filters),
  // so summary trends here reuse the page's cached calculation.
  const overviewTrendsQuery = useQuery({
    queryKey: ['analytics', 'overview', selectedYearId, selectedTermId, selectedSectionId, '', '', '', '', '', '', '', '', user?.id],
    queryFn: async () => (await api.get('/analytics/overview', {
      params: {
        ...(selectedYearId ? { academicYearId: selectedYearId } : {}),
        ...(selectedTermId ? { termId: selectedTermId } : {}),
      },
    })).data.data,
    enabled: Boolean(user && hasSelectedPeriod && useAnalyticsOverview),
    placeholderData: (previousData) => previousData,
  });
  const overviewTrends = overviewTrendsQuery.data;
  const canViewAcademicDirectories = ['superadmin', 'admin', 'academic_chair', 'class_teacher', 'panel_head'].includes(user.activeRole);
  const navGroups = [
    {
      label: null,
      items: [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard, visible: true },
        {
          id: 'analytics',
          label: 'Analytics',
          icon: TrendingUp,
          visible:
            isAdminOrSuper ||
            hasAnyPermission(['learners.view', 'fees.view', 'timetable.view', 'lessons.status.manage']),
        },
        {
          id: 'calendar',
          label: 'Academic Years & Terms',
          icon: CalendarClock,
          visible: isAdminOrSuper || user.activeRole === 'remedial_clerk',
        },
        {
          id: 'academics',
          label: 'Classes & Streams',
          icon: Layers,
          visible: isAdminOrSuper || user.activeRole === 'remedial_clerk',
        },
        {
          id: 'subjects',
          label: 'Subjects',
          icon: BookOpen,
          visible: user.activeRole !== 'panel_head' && (canViewAcademicDirectories || user.activeRole === 'teacher') && (hasPermission('timetable.view') || user.activeRole === 'academic_chair'),
        },
        {
          id: 'teachers',
          label: 'Teachers',
          icon: UserCheck,
          visible: canViewAcademicDirectories && hasPermission('teachers.view'),
        },
        {
          id: 'students',
          label: 'Students',
          icon: GraduationCap,
          visible: !['teacher', 'panel_head', 'class_teacher'].includes(user.activeRole) && (isAdminOrSuper || user.activeRole === 'remedial_clerk' || hasPermission('learners.manage')),
        },
        {
          id: 'parents',
          label: 'Parents',
          icon: UserCheck,
          visible: hasPermission('parents.manage'),
        },
        { id: 'users', label: 'Staff', icon: UserCog, visible: isAdminOrSuper },
        {
          id: 'timetable',
          label: 'Timetable',
          icon: CalendarClock,
          visible: user.activeRole !== 'remedial_clerk' && hasPermission('timetable.view'),
        },
        {
          id: 'lessons',
          label: 'Lessons',
          icon: BookOpen,
          visible: user.activeRole !== 'remedial_clerk' && (hasPermission('timetable.view') || hasPermission('lessons.manage') || hasPermission('lessons.status.manage')),
        },
        {
          id: 'fees',
          label: 'Remedial Payment',
          icon: CreditCard,
          visible: hasPermission('fees.view'),
        },
        {
          id: 'claims',
          label: 'Remedial Claims',
          icon: Receipt,
          visible: ['class_teacher', 'academic_chair', 'admin', 'superadmin', 'parent'].includes(user.activeRole),
        },
        { id: 'roles', label: 'Roles', icon: Shield, visible: isAdminOrSuper },
        { id: 'permissions', label: 'Permissions', icon: KeyRound, visible: isAdminOrSuper },
      ],
    },
  ]
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.visible
        && (user.activeRole !== 'remedial_clerk' || ['overview', 'analytics', 'calendar', 'students', 'fees', 'academics'].includes(item.id))
        && (user.activeRole !== 'parent' || ['overview', 'analytics', 'fees', 'claims'].includes(item.id))),
    }))
    .filter((group) => group.items.length > 0);

  const navItems = navGroups.flatMap((group) => group.items);

  const pageTitles = {
    profile: ['Edit profile', 'Your personal and contact information'],
    settings: ['Settings', 'Password and account security'],
    users: ['Staff', 'Staff accounts'],
    parents: ['Parents', 'Parent accounts linked to students'],
    students: ['Students', 'Student records and enrollment'],
    calendar: ['Academic Years & Terms', 'Academic years and terms'],
    academics: ['Classes & Streams', 'Classes and their streams'],
    subjects: [
      'Subjects',
      isPanelHead ? 'Subjects assigned to you' : 'Subject list. Assign teachers from the Timetable',
    ],
    roles: ['Roles', 'Assign roles to staff'],
    permissions: ['Permissions', 'Permissions by user'],
    timetable: ['Timetable', 'Lessons by class and stream'],
    lessons: ['Lessons', 'Schedule lessons for a class'],
    teachers: ['Teachers', subtitle],
    fees: ['Remedial Payment', 'Cash payments for remedial lessons'],
    claims: ['Remedial Claims', 'Submit and view remedial claims'],
    analytics: ['Analytics', 'Scoped performance, attendance and payments analytics'],
  };
  const isAssignedClassRole = ['academic_chair', 'class_teacher', 'teacher'].includes(user.activeRole);
  const overviewTitle = isAssignedClassRole || user.activeRole === 'panel_head'
    ? dashboardData?.assignmentHeading ||
      user.assignmentHeading ||
      (user.activeRole === 'academic_chair'
        ? 'No class assigned'
        : user.activeRole === 'panel_head'
          ? 'No subject assigned'
          : 'No stream assigned')
    : title;
  const [pageTitle, pageSubtitle] = activeTab === 'overview'
    ? [overviewTitle, subtitle]
    : pageTitles[activeTab] || [title, subtitle];
  const initials = (user.fullName || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const handleSelectTab = useCallback((id) => {
    navigateTo(id === 'overview' ? '' : id);
    setSidebarOpen(false);
  }, [navigateTo, setSidebarOpen]);

  const handleToggleSidebar = useCallback(() => {
    if (window.innerWidth < 1024) {
      setSidebarOpen((prev) => !prev);
    } else {
      setSidebarCollapsed((prev) => !prev);
    }
  }, [setSidebarOpen, setSidebarCollapsed]);

  const knownPageIds = new Set([
    'overview', 'timetable', 'lessons', 'teachers', 'fees', 'users',
    'parents', 'students', 'calendar', 'academics', 'subjects', 'claims', 'analytics',
    'roles', 'permissions', 'profile', 'settings',
  ]);
  const isPermittedTab =
    activeTab === 'overview' ||
    activeTab === 'profile' ||
    activeTab === 'settings' ||
    navItems.some((item) => item.id === activeTab);

  if (!knownPageIds.has(activeTab) || !isPermittedTab) return <NotFoundPage />;

  return (
    <DashboardRouteProvider value={dashboardRoute}>
    <div className="flex h-screen overflow-hidden bg-surface">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-stone-950/45 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[17rem] ${
          sidebarCollapsed ? 'lg:w-[4.75rem]' : 'lg:w-[17rem]'
        } flex flex-col overflow-hidden border-r border-brand-dark bg-brand-primary text-white transition-[width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:relative lg:h-screen lg:shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        <div className={`flex h-[60px] shrink-0 items-center border-b-2 border-gold-500/80 ${
          sidebarCollapsed ? 'justify-center px-2 lg:justify-start lg:px-3' : 'justify-between px-4'
        }`}>
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/30 bg-white p-1">
              <img
                src="/logo-small.webp"
                alt="St. Peter's Boys Mumias school crest"
                width="36"
                height="36"
                className="h-full w-full object-contain"
              />
            </div>
            <div className={`min-w-0 overflow-hidden whitespace-nowrap transition-[max-width,opacity,transform] duration-300 ease-out ${
              sidebarCollapsed
                ? 'max-w-40 translate-x-0 opacity-100 lg:max-w-0 lg:-translate-x-2 lg:opacity-0'
                : 'max-w-40 translate-x-0 opacity-100'
            }`}>
              <div className="truncate text-[13px] font-semibold text-white">St. Peter&apos;s Boys</div>
              <div className="mt-0.5 text-[10px] text-white/60">Mumias · School Portal</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-2 text-white/60 transition-colors hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav
          ref={sidebarNavRef}
          onScroll={(event) => {
            sidebarScrollRef.current = event.currentTarget.scrollTop;
          }}
          className={`flex-1 overflow-y-auto px-3 py-4 space-y-1 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.35)_transparent] ${
            sidebarCollapsed ? 'lg:px-2' : ''
          }`}
        >
          {navGroups.map((group) => (
            <div key={group.label}>
              {!sidebarCollapsed && group.label && (
                <div className="mb-1.5 px-5 text-[10px] font-semibold uppercase tracking-wider text-white/40">
                  {group.label}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectTab(item.id)}
                      title={sidebarCollapsed ? item.label : undefined}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`group relative flex h-10 w-full items-center gap-3 rounded-md px-3 text-[13px] font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                        sidebarCollapsed ? 'lg:justify-center lg:px-2' : ''
                      } ${
                        isActive
                          ? 'bg-white font-semibold text-brand-primary'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="relative flex shrink-0">
                        <Icon className={`h-[18px] w-[18px] transition-colors ${
                          isActive ? 'text-brand-primary' : 'text-white/60 group-hover:text-white'
                        }`} />
                      </span>
                      <span className={`overflow-hidden whitespace-nowrap text-left transition-[max-width,opacity,transform] duration-250 ease-out ${
                        sidebarCollapsed
                          ? 'max-w-52 translate-x-0 opacity-100 lg:max-w-0 lg:-translate-x-1 lg:opacity-0'
                          : 'max-w-52 translate-x-0 opacity-100'
                      }`}>
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-white/15 p-3">
          <div className={`flex items-center gap-3 rounded-lg p-2.5 ${
            sidebarCollapsed ? 'lg:justify-center lg:p-2' : ''
          }`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-brand-primary ring-1 ring-white/30">
              {initials}
            </span>
            <div className={`min-w-0 flex-1 overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 ${
              sidebarCollapsed ? 'max-w-40 opacity-100 lg:max-w-0 lg:opacity-0' : 'max-w-40 opacity-100'
            }`}>
              <div className="truncate text-xs font-semibold text-white">{user.fullName}</div>
              <div className="mt-0.5 truncate text-[10px] text-white/60">{user.activeRoleName}</div>
            </div>
            <button
              type="button"
              onClick={() => logout.mutate()}
              title="Sign out"
              aria-label="Sign out"
              className={`rounded-lg p-2 text-white/60 transition-colors hover:bg-white/10 hover:text-white ${
                sidebarCollapsed ? 'block lg:hidden' : 'block'
              }`}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => logout.mutate()}
              title="Sign out"
              aria-label="Sign out"
              className="mt-2 hidden w-full justify-center rounded-lg p-2 text-white/60 transition-colors hover:bg-white/10 hover:text-white lg:flex"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="sticky top-0 z-30 shrink-0 border-b border-brand-dark bg-brand-dark px-4 py-3 text-white sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
            <div className="order-1 flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                aria-label="Toggle sidebar"
                onClick={handleToggleSidebar}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer motion-reduce:transition-none"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-[15px] font-semibold tracking-tight text-white sm:text-base">{pageTitle}</h1>
                <p className="hidden truncate text-[11px] text-white/70 sm:block">{pageSubtitle}</p>
              </div>
            </div>

            <div className="order-3 flex w-full items-center gap-2 overflow-x-auto pb-0.5 md:order-2 md:ml-auto md:w-auto md:justify-end md:overflow-visible md:pb-0">
              <TermYearSwitcher />
              <SectionSwitcher />
              <RoleSwitchPill />
            </div>

            <div className="relative order-2 ml-auto flex items-center gap-2 md:order-3 md:ml-0" ref={accountMenuRef}>
                {['teacher', 'class_teacher'].includes(user.activeRole) && <NotificationBell />}
                <button
                  type="button"
                  aria-label="Open account menu"
                  aria-haspopup="menu"
                  aria-expanded={accountMenuOpen}
                  onClick={() => setAccountMenuOpen((open) => !open)}
                  className="group flex items-center gap-2 rounded-md border border-transparent p-1.5 pr-2 transition-colors hover:border-white/20 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[10px] font-semibold text-brand-primary">
                    {initials}
                  </span>
                  <span className="hidden text-left sm:block">
                    <span className="block max-w-32 truncate text-xs font-semibold text-white">
                      {user.fullName}
                    </span>
                    <span className="block text-[10px] text-white/70">{user.activeRoleName}</span>
                  </span>
                  <ChevronDown className={`hidden h-3.5 w-3.5 text-white/70 transition-transform duration-200 sm:block ${
                    accountMenuOpen ? 'rotate-180' : ''
                  }`} />
                </button>
                <div
                  role="menu"
                  aria-label="Account options"
                  className={`absolute right-0 top-[calc(100%+0.65rem)] z-50 w-60 origin-top-right rounded-lg border border-stone-200 bg-white p-1.5 shadow-sm shadow-stone-900/5 transition-[opacity,transform,visibility] duration-200 ease-out ${
                    accountMenuOpen
                      ? 'visible translate-y-0 scale-100 opacity-100'
                      : 'invisible -translate-y-1 scale-[0.98] opacity-0'
                  }`}
                >
                  <div className="border-b border-stone-100 px-3 py-3">
                    <div className="truncate text-xs font-semibold text-stone-900">{user.fullName}</div>
                    <div className="truncate text-[11px] text-stone-500">{user.email || user.phone}</div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleSelectTab('profile');
                      setAccountMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs text-stone-700 transition-colors hover:bg-brand-tint hover:text-brand-primary"
                  >
                    <UserRound className="h-4 w-4 text-stone-400" />
                    <span>Edit profile</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleSelectTab('settings');
                      setAccountMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs text-stone-700 transition-colors hover:bg-brand-tint hover:text-brand-primary"
                  >
                    <Settings className="h-4 w-4 text-stone-400" />
                    Settings
                  </button>
                  <div className="my-1 border-t border-stone-100" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => logout.mutate()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs text-red-700 transition-colors hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </button>
                </div>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-7 max-w-6xl w-full mx-auto space-y-5">
          {((typeof window !== 'undefined' && window.history.state?.idx > 0 && activeTab !== 'overview') || routeSegments.length > 1) && (
            <div>
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
            </div>
          )}
          <HistoricalBanner className="mb-3" />
          {activeTab === 'overview' && !hasSelectedPeriod && (
            <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              No academic year and term are available for this dashboard view. Configure the academic calendar and try again.
            </div>
          )}
          {activeTab === 'overview' && dashboardQuery.isError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <span>{dashboardErrorMessage}</span>
              <button
                type="button"
                onClick={() => dashboardQuery.refetch()}
                className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-red-100"
              >
                Retry
              </button>
            </div>
          )}
          {activeTab === 'overview' && dashboardQuery.isLoading && (
            <div role="status" className="rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
              Loading dashboard data…
            </div>
          )}

          {requiresSectionChoice ? (
            <section>
              <h2 className="mb-1 text-sm font-semibold text-stone-900">Choose a section</h2>
              <p className="mb-3 text-xs text-stone-500">Select the section you want to work in. Your access is limited to your assigned sections.</p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {availableSections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => selectSection(Number(section.id))}
                    className="rounded-lg border border-stone-200 bg-white p-4 text-left hover:border-brand-600 hover:bg-brand-tint"
                  >
                    <span className="block text-sm font-semibold text-stone-900">{section.name}</span>
                    <span className="mt-1 block text-xs text-stone-500">{section.code}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : <Suspense fallback={
            <div className="rounded-lg border border-stone-200 bg-white p-5 min-h-[120px]" role="status" aria-label="Loading page">
              <div className="animate-pulse space-y-3" aria-hidden="true">
                <div className="h-4 w-40 bg-stone-200 rounded" />
                <div className="h-3 w-64 max-w-full bg-stone-200 rounded" />
                <div className="h-24 bg-stone-100 rounded" />
              </div>
            </div>
          }>
          {activeTab === 'overview' && useAnalyticsOverview && (
            <>
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Dashboard statistics">
                {['admin', 'superadmin', 'academic_chair', 'class_teacher', 'remedial_clerk'].includes(user.activeRole) && (
                  <StatCard
                    label={user.activeRole === 'class_teacher' ? 'Students in your stream' : 'Students'}
                    icon={<GraduationCap className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.studentsCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}
                {stats?.activeStudentsCount != null && (
                  <StatCard
                    label="Active students"
                    icon={<GraduationCap className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.activeStudentsCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}
                {stats?.totalStaffCount != null && (
                  <StatCard
                    label="Total staff"
                    icon={<UserCheck className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.totalStaffCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}
                {stats?.todayAttendance && user.activeRole !== 'remedial_clerk' && (
                  <StatCard
                    label="Today's attendance"
                    icon={<CheckCircle2 className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.todayAttendance}
                    loading={dashboardQuery.isLoading}
                    format={(v) => (v?.rate == null ? '—' : `${v.rate}%`)}
                    color="text-stone-900"
                  />
                )}
                {stats?.outstandingKes != null && (
                  <StatCard
                    label="Outstanding fees"
                    icon={<CreditCard className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.outstandingKes}
                    loading={dashboardQuery.isLoading}
                    format={(v) => `KES ${(v ?? 0).toLocaleString()}`}
                    color="text-stone-900"
                  />
                )}
                {user.activeRole !== 'remedial_clerk' && user.activeRole !== 'teacher' && (
                  <StatCard
                    label="Teachers"
                    icon={<UserCheck className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.teachersCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}
                {['admin', 'superadmin', 'academic_chair', 'class_teacher'].includes(user.activeRole) && (
                  <StatCard
                    label="Parents"
                    icon={<UserRound className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.parentsCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}
                {['admin', 'superadmin', 'academic_chair', 'class_teacher', 'remedial_clerk'].includes(user.activeRole) && (
                  <StatCard
                    label="Remedial Collected"
                    icon={<CreditCard className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.totalCollectedKes}
                    loading={dashboardQuery.isLoading}
                    format={(v) => `KES ${(v ?? 0).toLocaleString()}`}
                    color="text-brand-primary"
                  />
                )}
                {user.activeRole === 'academic_chair' && (
                  <StatCard
                    label="Lessons this term"
                    icon={<BookOpen className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.timetableSlotCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}
                {user.activeRole === 'teacher' && (
                  <>
                    <StatCard
                      label="My lessons this term"
                      icon={<BookOpen className="w-4 h-4 text-brand-primary" />}
                      value={dashboardQuery.isLoading ? null : stats?.timetableSlotCount}
                      loading={dashboardQuery.isLoading}
                      format={(v) => String(v ?? 0)}
                      color="text-stone-900"
                    />
                    <StatCard
                      label="My attendance records"
                      icon={<CheckCircle2 className="w-4 h-4 text-brand-primary" />}
                      value={dashboardQuery.isLoading ? null : stats?.presentCount}
                      loading={dashboardQuery.isLoading}
                      format={(v) => `${v ?? 0} / ${stats?.attendanceRecordsCount ?? 0} present`}
                      color="text-stone-900"
                    />
                  </>
                )}
              </section>

              {(overviewTrends?.enrollment?.byTerm?.length > 0 || overviewTrends?.trend?.weeks?.some((w) => w.attendanceRate != null) || overviewTrends?.trend?.weeks?.some((w) => w.collectedKes > 0)) && (
                <section className="grid gap-3 lg:grid-cols-3" aria-label="Summary trends">
                  {overviewTrends?.enrollment?.byTerm?.length > 0 && (
                    <ChartCard title="Enrollment by term" subtitle="Distinct enrolled students per term this year">
                      <LineGraph rows={(overviewTrends.enrollment.byTerm || []).map((r) => ({ label: r.name, value: r.students, display: String(r.students) }))} valueLabel="Enrolled students" suffix="" />
                    </ChartCard>
                  )}
                  {overviewTrends?.visibility?.attendance && overviewTrends?.trend?.weeks?.some((w) => w.attendanceRate != null) && (
                    <ChartCard title="Teacher attendance trend" subtitle="Weekly teacher lesson delivery rate this term">
                      <LineGraph rows={(overviewTrends.trend.weeks || []).filter((w) => w.attendanceRate != null).map((w) => ({ label: `W${w.week}`, value: w.attendanceRate, display: `${w.attendanceRate}%`, sub: `${w.lessons} lessons` }))} valueLabel="Teacher attendance rate" />
                    </ChartCard>
                  )}
                  {overviewTrends?.trend?.weeks?.some((w) => w.collectedKes > 0) && (
                    <ChartCard title="Fee collection trend" subtitle="Weekly remedial fees collected this term">
                      <LineGraph rows={(overviewTrends.trend.weeks || []).map((w) => ({ label: `W${w.week}`, value: w.collectedKes, display: `KES ${Number(w.collectedKes).toLocaleString()}`, shortDisplay: Number(w.collectedKes) >= 1000 ? `${Math.round(Number(w.collectedKes) / 1000)}k` : String(Number(w.collectedKes || 0)) }))} valueLabel="Collected KES" suffix="" />
                    </ChartCard>
                  )}
                </section>
              )}

              <section className="flex flex-col gap-3 rounded-2xl border border-brand-100 bg-brand-tint p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Detailed analytics">
                <div>
                  <h3 className="text-xs font-semibold text-stone-900">Detailed analytics</h3>
                  <p className="mt-0.5 text-[11px] text-stone-600">Full attendance, payments, trends and breakdowns for your scope, with previous-term comparisons.</p>
                </div>
                <button type="button" onClick={() => handleSelectTab('analytics')} className="shrink-0 rounded-lg bg-brand-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-dark">Open analytics</button>
              </section>
              {children}
            </>
          )}

          {activeTab === 'overview' && !useAnalyticsOverview && (
            <>
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="Dashboard statistics">
                {!isPanelHead && hasPermission('learners.view') && (
                  <StatCard
                    label={user.activeRole === 'class_teacher' ? 'Students in your stream' : 'Students in scope'}
                    icon={<GraduationCap className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.studentsCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}

                {hasPermission('fees.view') && (
                  <StatCard
                    label="Remedial Payment"
                    icon={<CreditCard className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.totalCollectedKes}
                    loading={dashboardQuery.isLoading}
                    format={(v) => `KES ${(v ?? 0).toLocaleString()}`}
                    color="text-brand-primary"
                  />
                )}

                {hasPermission('timetable.view') && (
                  <StatCard
                    label="Teachers in scope"
                    icon={<UserCheck className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.teachersCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => String(v ?? 0)}
                    color="text-stone-900"
                  />
                )}

                {!isPanelHead && hasPermission('attendance.view') && (
                  <StatCard
                    label="Attendance"
                    icon={<CheckCircle2 className="w-4 h-4 text-brand-primary" />}
                    value={dashboardQuery.isLoading ? null : stats?.presentCount}
                    loading={dashboardQuery.isLoading}
                    format={(v) => `${v ?? 0} / ${stats?.attendanceRecordsCount ?? 0} attendance entries`}
                    color="text-stone-900"
                  />
                )}
              </section>

              <section className="flex flex-col gap-3 rounded-2xl border border-brand-100 bg-brand-tint p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Detailed analytics">
                <div>
                  <h3 className="text-xs font-semibold text-stone-900">Detailed analytics</h3>
                  <p className="mt-0.5 text-[11px] text-stone-600">Full attendance, payments, trends and breakdowns for your scope, with previous-term comparisons.</p>
                </div>
                <button type="button" onClick={() => handleSelectTab('analytics')} className="shrink-0 rounded-lg bg-brand-primary px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-dark">Open analytics</button>
              </section>
              {children}
            </>
          )}

          {activeTab === 'overview' && !useAnalyticsOverview && hasPermission('timetable.view') && (
            <section className="bg-white rounded-lg border border-stone-200 overflow-hidden min-h-[200px]">
              <div className="px-4 py-3 border-b border-stone-100 font-semibold text-sm text-stone-900">
                Remedial Timetable ({dashboardQuery.isSuccess ? dashboardData?.timetableSlots?.length ?? 0 : '—'})
              </div>
              <div className="divide-y divide-stone-100 text-xs">
                {dashboardQuery.isLoading && (
                  <>
                    <TimetableRowSkeleton />
                    <TimetableRowSkeleton />
                    <TimetableRowSkeleton />
                  </>
                )}
                {dashboardQuery.isError && (
                  <div className="px-4 py-6 text-center text-red-700">Timetable data is unavailable.</div>
                )}
                {dashboardQuery.isSuccess && (dashboardData?.timetableSlots || []).map((slot) => (
                  <div key={slot.id} className="px-4 py-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-stone-900">
                        {slot.day_of_week} • {slot.subject?.name} ({slot.gradeLevel?.name}{' '}
                        {slot.stream?.name})
                      </div>
                      <div className="text-stone-500">
                        {slot.period?.name} ({formatTime(slot.period?.start_time)}–{formatTime(slot.period?.end_time)}) •{' '}
                        {slot.teacher?.full_name}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700 font-medium">
                      {slot.section?.code}
                    </span>
                  </div>
                ))}
                {dashboardQuery.isSuccess && dashboardData.timetableSlots.length === 0 && (
                  <div className="px-4 py-6 text-center text-stone-400">
                    No timetable slots in this term/section scope.
                  </div>
                )}
              </div>
            </section>
          )}

          {activeTab === 'timetable' && hasPermission('timetable.view') && <TimetablePage />}
          {activeTab === 'lessons' && (
            (hasPermission('timetable.view') || hasPermission('lessons.manage') || hasPermission('lessons.status.manage')) && <LessonsPage />
          )}
          {activeTab === 'teachers' && hasPermission('teachers.view') && (
            hasPermission('teacher_subjects.manage') ? <TeacherSubjectPage /> : <ScopedTeachersPage />
          )}

          {activeTab === 'overview' && !useAnalyticsOverview && hasPermission('fees.view') && (
            <section className="bg-white rounded-lg border border-stone-200 overflow-hidden min-h-[200px]">
              <div className="px-4 py-3 border-b border-stone-100 font-semibold text-sm text-stone-900">
                Remedial Payments ({dashboardQuery.data?.payments?.length ?? 0})
              </div>
              <div className="divide-y divide-stone-100 text-xs">
                {dashboardQuery.isLoading ? (
                  <>
                    <PaymentRowSkeleton />
                    <PaymentRowSkeleton />
                    <PaymentRowSkeleton />
                  </>
                ) : (
                  (dashboardQuery.data?.payments || []).map((pay) => {
                    const payFee = (dashboardQuery.data?.feeStructures || []).find(
                      (fee) => Number(fee.grade_level_id) === Number(pay.gradeLevel?.id)
                    ) || (dashboardQuery.data?.feeStructures || [])[0] || null;
                    const payTotal = (dashboardQuery.data?.payments || [])
                      .filter((entry) => Number(entry.student_id) === Number(pay.student_id))
                      .reduce((sum, entry) => sum + Number(entry.amount_paid_kes || 0), 0);
                    const payBalance = payFee ? Math.max(Number(payFee.amount_kes) - payTotal, 0) : null;
                    return (
                  <div key={pay.id} className="px-4 py-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-stone-900">
                        {pay.student?.full_name}{' '}
                        <span className="text-stone-400">({pay.student?.admission_number})</span>
                        {(pay.gradeLevel?.name || pay.stream?.name) && (
                          <span className="font-normal text-stone-400">
                            {' '}· {pay.gradeLevel?.name} {pay.stream?.code || pay.stream?.name}
                          </span>
                        )}
                      </div>
                      <div className="text-stone-500">
                        {pay.payment_method} • {pay.reference_code} • {formatDateTime(pay.paid_at)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold tabular-nums text-brand-primary">
                        KES {Number(pay.amount_paid_kes).toLocaleString()}
                      </div>
                      {payBalance !== null && (
                        <div className={`mt-0.5 text-[11px] font-medium tabular-nums ${payBalance > 0 ? 'text-amber-700' : 'text-brand-primary'}`}>
                          {payBalance > 0 ? `Balance KES ${payBalance.toLocaleString()}` : 'Fully paid'}
                        </div>
                      )}
                    </div>
                  </div>
                    );
                  })
                )}
                {(dashboardQuery.data?.payments?.length ?? 0) === 0 && !dashboardQuery.isLoading && (
                  <div className="px-4 py-6 text-center text-stone-400">
                    No payments recorded in this term scope.
                  </div>
                )}
              </div>
            </section>
          )}

          {activeTab === 'fees' && hasPermission('fees.view') && (
            <RemedialPaymentsPage
              payments={dashboardQuery.data?.payments || []}
              paymentRoster={dashboardQuery.data?.paymentRoster || []}
              feeStructures={dashboardQuery.data?.feeStructures || []}
              canCollect={hasPermission('fees.collect') && !['class_teacher', 'academic_chair'].includes(user.activeRole)}
              canConfigureFees={isAdminOrSuper}
              loading={dashboardQuery.isLoading}
            />
          )}
          {activeTab === 'claims' && ['class_teacher', 'academic_chair', 'admin', 'superadmin', 'parent'].includes(user.activeRole) && (
            <RemedialClaimsPage />
          )}
          {activeTab === 'analytics' && (
            <OverviewAnalyticsPage />
          )}
          {activeTab === 'users' && isAdminOrSuper && <UsersPage />}
          {activeTab === 'parents' && hasPermission('parents.manage') && <ParentManagementPage />}
          {activeTab === 'students' && (isAdminOrSuper || hasPermission('learners.manage')) && <StudentsPage />}
          {activeTab === 'calendar' && user.activeRole === 'remedial_clerk' && (() => {
            const clerkYear = (academicYears || []).find((y) => Number(y.id) === Number(selectedYearId)) || null;
            const clerkFee = (dashboardQuery.data?.feeStructures || [])[0] ? Number(dashboardQuery.data.feeStructures[0].amount_kes) : null;
            const clerkExpected = clerkFee !== null ? clerkFee * (stats?.studentsCount || 0) : null;
            const clerkCollected = Number(stats?.totalCollectedKes || 0);
            return (
            <section className="space-y-3" aria-label="Academic years and terms payments (read only)">
              <div>
                <h2 className="text-sm font-bold text-stone-900">Academic Years &amp; Terms</h2>
                <p className="mt-0.5 text-xs text-stone-500">Select an academic year and term to view its remedial payments by class and stream. Read only for the remedial clerk.</p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="space-y-1 text-[11px] font-medium text-stone-600">
                  Academic year
                  <select
                    value={selectedYearId ? String(selectedYearId) : ''}
                    onChange={(event) => {
                      const nextYear = (academicYears || []).find((y) => Number(y.id) === Number(event.target.value));
                      const nextTerm = nextYear?.terms?.find((t) => t.is_current) || nextYear?.terms?.[0];
                      if (nextYear && nextTerm) selectYearAndTerm(Number(nextYear.id), Number(nextTerm.id));
                    }}
                    className="block rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                    aria-label="Select academic year"
                  >
                    {(academicYears || []).map((year) => (
                      <option key={year.id} value={year.id}>{year.name}{year.is_current ? ' · Active' : ''}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-medium text-stone-600">
                  Term
                  <select
                    value={selectedTermId ? String(selectedTermId) : ''}
                    onChange={(event) => selectYearAndTerm(Number(selectedYearId), Number(event.target.value))}
                    className="block rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                    aria-label="Select term"
                  >
                    {(clerkYear?.terms || []).map((term) => (
                      <option key={term.id} value={term.id}>{term.name}{term.is_current ? ' · Active' : ''}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Expected (fee × students)</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-stone-900">
                    {clerkExpected !== null ? `KES ${clerkExpected.toLocaleString()}` : '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-400">
                    {clerkFee !== null ? `KES ${clerkFee.toLocaleString()} × ${stats?.studentsCount || 0} students` : 'No fee configured for this term'}
                  </p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Collected</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-brand-primary">KES {clerkCollected.toLocaleString()}</p>
                  <p className="mt-0.5 text-[11px] text-stone-400">{stats?.paymentsCount || 0} payments this term</p>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white p-4">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Outstanding</p>
                  <p className={`mt-1 text-lg font-bold tabular-nums ${clerkExpected !== null && clerkExpected - clerkCollected > 0 ? 'text-amber-700' : 'text-brand-primary'}`}>
                    {clerkExpected !== null ? (clerkExpected - clerkCollected > 0 ? `KES ${(clerkExpected - clerkCollected).toLocaleString()}` : 'Fully paid') : '—'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-400">Expected minus collected</p>
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                    <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
                      <tr>
                        <th className="px-4 py-3 font-medium">Class</th>
                        <th className="px-4 py-3 font-medium">Students</th>
                        <th className="px-4 py-3 font-medium">Expected</th>
                        <th className="px-4 py-3 font-medium">Collected</th>
                        <th className="px-4 py-3 font-medium">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {(dashboardQuery.data?.paymentsAnalytics?.byClass || []).length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-6 text-center text-stone-400">No payment data for this year and term in your scope.</td></tr>
                      ) : (dashboardQuery.data.paymentsAnalytics.byClass || []).map((row) => {
                        const rowFee = (dashboardQuery.data?.feeStructures || []).find((f) => Number(f.grade_level_id) === Number(row.gradeLevelId));
                        const rowFeeAmount = rowFee ? Number(rowFee.amount_kes) : clerkFee;
                        const rowExpected = rowFeeAmount !== null && rowFeeAmount !== undefined ? rowFeeAmount * (row.studentCount || 0) : null;
                        const rowBalance = rowExpected !== null ? Math.max(rowExpected - Number(row.totalCollectedKes || 0), 0) : null;
                        return (
                          <tr key={row.gradeLevelId} className="hover:bg-stone-50/80">
                            <td className="px-4 py-3 font-semibold text-stone-900">{row.name}</td>
                            <td className="px-4 py-3 text-stone-700">{row.studentCount || 0}</td>
                            <td className="px-4 py-3 text-stone-700">{rowExpected !== null ? `KES ${rowExpected.toLocaleString()}` : '—'}</td>
                            <td className="px-4 py-3 font-medium text-stone-800">KES {Number(row.totalCollectedKes || 0).toLocaleString()}</td>
                            <td className={`px-4 py-3 font-medium ${rowBalance > 0 ? 'text-amber-700' : 'text-brand-primary'}`}>
                              {rowBalance === null ? '—' : rowBalance > 0 ? `KES ${rowBalance.toLocaleString()}` : 'Fully paid'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
            );
          })()}
          {activeTab === 'calendar' && isAdminOrSuper && <SchoolManagementPage section="calendar" />}
          {activeTab === 'academics' && user.activeRole === 'remedial_clerk' && (
            <ClerkClassesPage
              paymentsAnalytics={dashboardQuery.data?.paymentsAnalytics}
              paymentRoster={dashboardQuery.data?.paymentRoster || []}
              feeStructures={dashboardQuery.data?.feeStructures || []}
              canCollect={hasPermission('fees.collect')}
            />
          )}
          {activeTab === 'academics' && isAdminOrSuper && <SchoolManagementPage section="academics" />}
          {activeTab === 'subjects' && (canViewAcademicDirectories || user.activeRole === 'teacher') && hasPermission('timetable.view') && (
            <SchoolManagementPage section="subjects" readOnly={!hasPermission('academics.manage')} />
          )}
          {activeTab === 'roles' && isAdminOrSuper && <RolesPage />}
          {activeTab === 'permissions' && isAdminOrSuper && <PermissionsPage />}
          {activeTab === 'profile' && <ProfileSettingsPage mode="profile" />}
          {activeTab === 'settings' && <ProfileSettingsPage mode="settings" />}
          </Suspense>}
        </main>
      </div>
    </div>
    </DashboardRouteProvider>
  );
}

