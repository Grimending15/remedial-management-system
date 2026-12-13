import { Users, History } from 'lucide-react';
import { DashboardShell } from './DashboardShell';
import { useAuth } from '../auth/useAuth';
import { LearnerHistoryView } from '../learners/LearnerHistoryView';
import { useDashboardRoute } from './DashboardRouteContext';

export function ParentDashboard() {
  const { user } = useAuth();
  return (
    <DashboardShell
      title="Parent Portal"
      subtitle="Your children, attendance and remedial payments"
      showLearnersPanel={false}
    >
      <ParentDashboardContent user={user} />
    </DashboardShell>
  );
}

function ParentDashboardContent({ user }) {
  const { segments, navigateTo } = useDashboardRoute();
  const selectedStudentId = segments[0] === 'overview' && segments[1] === 'history'
    ? Number(segments[2])
    : null;
  const linkedBoys = user?.linkedBoys || [];

  return selectedStudentId ? (
        <LearnerHistoryView
          studentId={selectedStudentId}
          page
          onClose={() => navigateTo('')}
        />
      ) : <section className="bg-white rounded-lg border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-100 flex items-center gap-2">
          <Users className="w-4 h-4 text-brand-primary" />
          <h2 className="text-sm font-semibold text-stone-900">
            Linked students ({linkedBoys.length})
          </h2>
        </div>
        <div className="divide-y divide-stone-100">
          {linkedBoys.map((boy) => (
            <div key={boy.id} className="p-5 flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-stone-900">{boy.full_name}</span>
                  <span className="text-xs font-mono text-stone-500">
                    ({boy.admission_number})
                  </span>
                  <span className="px-2 py-0.5 rounded bg-brand-tint text-brand-primary text-[11px] font-semibold">
                    {boy.relationship}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700 text-[11px] font-semibold">
                    {boy.current_status}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-600">
                  {(boy.enrollments || []).map((enr) => (
                    <span
                      key={enr.id}
                      className="px-2.5 py-1 rounded-md bg-stone-100 text-stone-700"
                    >
                      {enr.academicYear?.name} {enr.term?.name}: {enr.gradeLevel?.name}{' '}
                      {enr.stream?.name} ({enr.enrollment_status})
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigateTo('overview', 'history', boy.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                <History className="w-3.5 h-3.5" /> View history
              </button>
            </div>
          ))}
        </div>
      </section>;
}
