import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { notifyError, notifySuccess } from './notifications';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => notifyError(error),
  }),
  mutationCache: new MutationCache({
    onSuccess: (result, _variables, _context, mutation) => {
      if (!mutation.options.meta?.silentSuccess) {
        notifySuccess(result, mutation.options.meta?.successMessage);
      }
    },
    onError: (error) => notifyError(error),
  }),
  defaultOptions: {
    queries: {
      staleTime: 2 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: (failureCount, error) => {
        const status = error?.response?.status;
        if (status === 401 || status === 403 || status === 404) return false;
        return failureCount < 1;
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: 'always',
    },
  },
});

export const queryKeys = {
  authMe: (userId) => ['auth', 'me', userId],
  calendarContext: (sectionId) => ['academic-calendar', 'context', sectionId],
  academicsReference: (scope) => [
    'academics',
    'reference',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.userId,
    scope.activeRole,
  ],
  dashboard: (scope) => [
    'remedial',
    'dashboard',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
  ],
  learners: (scope, status) => [
    'learners',
    'list',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
    status ?? 'ALL',
  ],
  exitedGrade6: (activeRole, userId) => ['learners', 'exited-grade-6', activeRole, userId],
  learnerHistory: (studentId) => ['learners', 'history', studentId],
  adminUsers: (sectionId, activeRole, userId) => ['admin', 'users', sectionId, activeRole, userId],
  adminRoles: ['admin', 'roles'],
  adminPermissions: ['admin', 'permissions'],
  teacherSubjects: (scope) => [
    'lessons',
    'teacher-subjects',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
  ],
  mySubjects: (scope) => [
    'lessons',
    'my-subjects',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.userId,
  ],
  timetable: (scope) => [
    'lessons',
    'timetable',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
  ],
  panelHeadOptions: (scope) => [
    'academics',
    'panel-head-options',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
  ],
  assignmentOptions: (scope) => [
    'academics',
    'assignment-options',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
  ],
  reference: (scope) => [
    'academics',
    'reference',
    scope.academicYearId,
    scope.termId,
    scope.sectionId,
    scope.activeRole,
    scope.userId,
  ],
};
