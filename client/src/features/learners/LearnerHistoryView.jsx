import { useQuery } from '@tanstack/react-query';
import { X, Loader2, GraduationCap, CalendarCheck, CreditCard } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/dateTime';
import { queryKeys } from '../../lib/queryClient';

export function LearnerHistoryView({ studentId, onClose, page = false }) {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.learnerHistory(studentId),
    queryFn: async () => {
      const res = await api.get(`/learners/${studentId}/history`);
      return res.data.data;
    },
  });

  return (
    <div className={page ? 'bg-white rounded-lg border border-stone-200 shadow-xs' : 'fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4'}>
      <div className={page ? 'w-full flex flex-col' : 'bg-white rounded-lg border border-stone-200 max-w-3xl w-full max-h-[85vh] flex flex-col shadow-sm'}>
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-stone-900">Retained Lifecycle History</h2>
            <p className="text-xs text-stone-500">
              100% permanent archive across all academic years, terms, and sections
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-xs">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-stone-500 gap-2">
              <Loader2 className="w-5 h-5 animate-spin" /> Loading retained records...
            </div>
          ) : data ? (
            <>
              <div className="rounded-lg bg-stone-50 border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-stone-900">{data.student.full_name}</div>
                  <div className="text-stone-500 font-mono">
                    Adm: {data.student.admission_number} • Gender: {data.student.gender}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded bg-brand-100 text-brand-800 font-semibold">
                    {data.student.current_status}
                  </span>
                  <span className="px-2.5 py-1 rounded bg-stone-200 text-stone-800 font-semibold">
                    Returned Count: {data.student.returned_count}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="font-semibold text-stone-800 mb-2 flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-brand-700" />
                  Enrollment Timeline ({data.enrollments.length})
                </h4>
                <div className="space-y-2">
                  {data.enrollments.map((enr) => (
                    <div
                      key={enr.id}
                      className="rounded-lg border border-stone-200 px-3.5 py-2.5 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-semibold text-stone-900">
                          {enr.academicYear?.name} {enr.term?.name}
                        </span>{' '}
                        <span className="text-stone-600">
                          — {enr.section?.code} • {enr.gradeLevel?.name} {enr.stream?.name}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700 font-medium">
                        {enr.enrollment_status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="font-semibold text-stone-800 mb-2 flex items-center gap-1.5">
                  <CalendarCheck className="w-4 h-4 text-brand-600" />
                  Retained Lesson Attendance ({data.attendances.length})
                </h4>
                <div className="space-y-1.5">
                  {data.attendances.map((att) => (
                    <div
                      key={att.id}
                      className="rounded-lg border border-stone-100 bg-stone-50/70 px-3.5 py-2 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-medium text-stone-800">{formatDate(att.attendance_date)}</span>{' '}
                        <span className="text-stone-500">
                          ({att.academicYear?.name} {att.term?.name}) •{' '}
                          {att.timetableSlot?.subject?.name} — {att.timetableSlot?.period?.name}
                        </span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          att.status === 'PRESENT'
                            ? 'bg-brand-100 text-brand-primary'
                            : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {att.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="font-semibold text-stone-800 mb-2 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-amber-600" />
                  Retained Remedial Payments ({data.payments.length})
                </h4>
                <div className="space-y-1.5">
                  {data.payments.map((pay) => (
                    <div
                      key={pay.id}
                      className="rounded-lg border border-stone-100 bg-stone-50/70 px-3.5 py-2 flex items-center justify-between"
                    >
                      <div>
                        <span className="font-semibold text-stone-900">
                          KES {Number(pay.amount_paid_kes).toLocaleString()}
                        </span>{' '}
                        <span className="text-stone-500">
                          • {pay.payment_method} ({pay.reference_code}) — {pay.academicYear?.name}{' '}
                          {pay.term?.name}
                        </span>
                      </div>
                      <span className="text-stone-500">
                        {formatDate(pay.paid_at)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
