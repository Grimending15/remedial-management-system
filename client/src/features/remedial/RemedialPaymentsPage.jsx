import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, X } from 'lucide-react';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/dateTime';
import { useAppContext } from '../../context/AppContext';
import { Modal } from '../../components/Modal';
import { DownloadButtons } from '../../lib/downloads';

const METHOD_LABELS = {
  CASH: 'Cash',
  MPESA: 'M-Pesa',
  BANK: 'Bank',
};

export function RemedialPaymentsPage({ payments = [], feeStructures = [], paymentRoster = [], canCollect = false, canConfigureFees = false, loading = false }) {
  const qc = useQueryClient();
  const { selectedYearId, selectedTermId, selectedSectionId } = useAppContext();
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [feeAmount, setFeeAmount] = useState('');
  const [detailStudentId, setDetailStudentId] = useState(null);
  const [listSearch, setListSearch] = useState('');
  const [listStatus, setListStatus] = useState('ALL');
  const [paymentAmountOpen, setPaymentAmountOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const studentsQuery = useQuery({
    queryKey: ['remedial', 'payment-students', debouncedSearch, selectedYearId, selectedTermId, selectedSectionId],
    queryFn: async () => {
      const res = await api.get('/remedial/payment-students', { params: { search: debouncedSearch } });
      return res.data.data || [];
    },
    enabled: modalOpen && debouncedSearch.length >= 2,
  });

  const saveFeeMutation = useMutation({
    mutationFn: async () => {
      const res = await api.put('/remedial/fee-structures', {
        amountKes: Number(feeAmount),
      });
      return res.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['remedial', 'dashboard'] });
      setFeeAmount('');
      setPaymentAmountOpen(false);
    },
  });

  const recordMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/remedial/payments', {
        studentId: selectedStudent.studentId,
        amountPaidKes: Number(amount),
        paymentMethod: 'CASH',
        ...(reference.trim() ? { referenceCode: reference.trim() } : {}),
      });
      return res;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['remedial', 'dashboard'] });
      setReceipt(res?.data?.data || null);
    },
  });

  const closePaymentModal = () => {
    setModalOpen(false);
    setReceipt(null);
    setSelectedStudent(null);
    setSearch('');
    setAmount('');
    setReference('');
  };

  const feeForGrade = (gradeLevelId) => feeStructures.find(
    (fee) => Number(fee.grade_level_id) === Number(gradeLevelId)
  ) || feeStructures[0] || null;

  const paidByStudent = payments.reduce((totals, payment) => {
    const key = Number(payment.student_id);
    totals[key] = (totals[key] || 0) + Number(payment.amount_paid_kes || 0);
    return totals;
  }, {});

  const balanceForPayment = (payment) => {
    const fee = feeForGrade(payment.gradeLevel?.id);
    if (!fee) return null;
    return Math.max(Number(fee.amount_kes) - (paidByStudent[Number(payment.student_id)] || 0), 0);
  };

  const selectedFee = selectedStudent ? feeForGrade(selectedStudent.gradeLevel?.id) : null;
  const selectedPaid = selectedStudent ? (paidByStudent[Number(selectedStudent.studentId)] || 0) : 0;

  const totalCollected = payments.reduce(
    (sum, payment) => sum + Number(payment.amount_paid_kes || 0),
    0
  );

  return (
    <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-stone-900">
          Remedial payments ({payments.length})
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-stone-500">
            Collected: <span className="font-semibold text-brand-primary">KES {totalCollected.toLocaleString()}</span>
          </span>
          <DownloadButtons
            title="Remedial payments"
            filename="remedial-payments"
            rows={paymentRoster.length ? paymentRoster : payments}
            columns={[
              { label: 'Student', value: (r) => r.fullName || r.student?.full_name || '' },
              { label: 'Admission no.', value: (r) => r.admissionNumber || r.student?.admission_number || '' },
              { label: 'Fee (KES)', value: (r) => r.feeAmountKes ?? feeForGrade(r.gradeLevel?.id)?.amount_kes ?? '' },
              { label: 'Paid (KES)', value: (r) => r.paidKes ?? r.amount_paid_kes ?? 0 },
              { label: 'Balance (KES)', value: (r) => r.balanceKes ?? balanceForPayment(r) ?? '' },
              { label: 'Status', value: (r) => r.status || '' },
            ]}
          />
          {canConfigureFees && (
            <button type="button" onClick={() => setPaymentAmountOpen(true)} className="text-xs font-medium text-brand-dark hover:underline">
              Payment Amount
            </button>
          )}
          {canCollect && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded bg-brand-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-dark"
            >
              <Plus className="h-3.5 w-3.5" /> Add payment
            </button>
          )}
        </div>
      </div>

      {canConfigureFees && (
        <Modal open={paymentAmountOpen} onClose={() => setPaymentAmountOpen(false)} title="Payment Amount">
        <div className="px-4 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <h3 className="text-xs font-semibold text-stone-900">Schoolwide term fee (admin)</h3>
              <p className="mt-0.5 text-[11px] text-stone-500">One amount for every class this term. Balances are calculated from it automatically.</p>
            </div>
            <label className="space-y-1 text-[11px] font-medium text-stone-600">
              Amount (KES)
              <input
                type="number"
                min="1"
                step="1"
                value={feeAmount}
                onChange={(event) => setFeeAmount(event.target.value)}
                placeholder="e.g. 5000"
                className="block w-32 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                aria-label="Schoolwide fee amount in KES"
              />
            </label>
            <button
              type="button"
              disabled={!(Number(feeAmount) > 0) || saveFeeMutation.isPending}
              onClick={() => saveFeeMutation.mutate()}
              className="rounded-md bg-brand-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-50"
            >
              {saveFeeMutation.isPending ? 'Saving…' : 'Set fee'}
            </button>
          </div>
          {feeStructures.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[...new Set(feeStructures.map((fee) => Number(fee.amount_kes)))].map((amount) => (
                <span key={amount} className="rounded-full bg-brand-tint px-2.5 py-1 text-[10px] font-medium text-brand-primary">
                  KES {amount.toLocaleString()} this term
                </span>
              ))}
            </div>
          )}
          {saveFeeMutation.isError && (
            <p className="mt-1 text-[11px] text-red-700">{saveFeeMutation.error?.response?.data?.message || 'Fee amount could not be saved.'}</p>
          )}
        </div>
        </Modal>
      )}


      <div className="border-b border-stone-100 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative block w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={listSearch}
              onChange={(event) => setListSearch(event.target.value)}
              placeholder="Search student by name or admission number…"
              aria-label="Search students"
              className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-xs focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/15"
            />
          </label>
          {paymentRoster.length > 0 && [
            { value: 'ALL', label: 'All' },
            { value: 'PAID', label: 'Paid' },
            { value: 'UNPAID', label: 'Not paid' },
            { value: 'PARTIAL', label: 'Incomplete' },
          ].map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setListStatus(filter.value)}
              aria-pressed={listStatus === filter.value}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                listStatus === filter.value
                  ? 'bg-brand-primary text-white'
                  : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>
      <div className="divide-y divide-stone-100 text-xs">
        {loading ? (
          <div className="px-4 py-6 text-center text-stone-500">Loading payments…</div>
        ) : (paymentRoster.length ? paymentRoster : []).length === 0 && payments.length === 0 ? (
          <div className="px-4 py-6 text-center text-stone-400">No payments recorded in this term.</div>
        ) : (
          (paymentRoster.length
            ? paymentRoster.map((row) => ({
              studentId: row.studentId,
              fullName: row.fullName,
              admissionNumber: row.admissionNumber,
              status: row.status,
            }))
            : [...new Map(payments.map((pay) => [Number(pay.student_id), pay])).values()]
              .map((pay) => ({
                studentId: Number(pay.student_id),
                fullName: pay.student?.full_name || 'Student',
                admissionNumber: pay.student?.admission_number || '',
                status: 'PAID',
              })))
            .filter((student) => {
              if (listStatus !== 'ALL' && paymentRoster.length && student.status !== listStatus) return false;
              const term = listSearch.trim().toLowerCase();
              if (!term) return true;
              return `${student.fullName || ''} ${student.admissionNumber || ''}`.toLowerCase().includes(term);
            })
            .map((student) => (
            <button
              key={student.studentId}
              type="button"
              onClick={() => setDetailStudentId(Number(student.studentId))}
              className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-stone-50"
              aria-label={`View payment details for ${student.fullName || 'student'}`}
            >
              <span className="font-semibold text-stone-900">{student.fullName}</span>
              <span className="text-stone-400">›</span>
            </button>
          ))
        )}
      </div>

      <Modal
        open={detailStudentId !== null}
        onClose={() => setDetailStudentId(null)}
        title="Student payment details"
        wide
      >
        {(() => {
          const studentPayments = payments.filter((pay) => Number(pay.student_id) === Number(detailStudentId));
          const first = studentPayments[0];
          const rosterRow = paymentRoster.find((row) => Number(row.studentId) === Number(detailStudentId)) || null;
          if (!first && !rosterRow) return <p className="text-xs text-stone-500">No payments recorded for this student.</p>;
          const fee = feeForGrade(first?.gradeLevel?.id ?? rosterRow?.gradeLevelId);
          const totalPaid = rosterRow ? Number(rosterRow.paidKes || 0) : studentPayments.reduce((sum, pay) => sum + Number(pay.amount_paid_kes || 0), 0);
          const balance = fee ? Math.max(Number(fee.amount_kes) - totalPaid, 0) : null;
          return (
            <div className="space-y-4 text-xs">
              <div>
                <p className="text-sm font-bold text-stone-900">{first?.student?.full_name || rosterRow?.fullName}</p>
                <p className="mt-0.5 text-stone-500">
                  {first?.student?.admission_number || rosterRow?.admissionNumber}
                  {(first?.gradeLevel?.name || first?.stream?.name) && (
                    <> · {first.gradeLevel?.name} {first.stream?.code || first.stream?.name}</>
                  )}
                </p>
              </div>
              <dl className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                  <dt className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Term fee</dt>
                  <dd className="mt-1 text-sm font-bold text-stone-900">{fee ? `KES ${Number(fee.amount_kes).toLocaleString()}` : '—'}</dd>
                </div>
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                  <dt className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Total paid</dt>
                  <dd className="mt-1 text-sm font-bold text-brand-primary">KES {totalPaid.toLocaleString()}</dd>
                </div>
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                  <dt className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Balance</dt>
                  <dd className={`mt-1 text-sm font-bold ${balance > 0 ? 'text-amber-700' : 'text-brand-primary'}`}>
                    {balance === null ? '—' : balance > 0 ? `KES ${balance.toLocaleString()}` : 'Fully paid'}
                  </dd>
                </div>
              </dl>
              <div className="divide-y divide-stone-100">
                {studentPayments.map((pay) => (
                  <div key={pay.id} className="flex items-center justify-between py-2.5">
                    <div className="text-stone-500 tabular-nums">
                      {METHOD_LABELS[pay.payment_method] || pay.payment_method} • {pay.reference_code} • {formatDateTime(pay.paid_at)}
                    </div>
                    <span className="font-semibold tabular-nums text-brand-primary">KES {Number(pay.amount_paid_kes).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </Modal>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 p-4"
          onClick={closePaymentModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Add remedial payment"
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-stone-200 bg-white p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h3 className="text-sm font-semibold text-stone-900">Add payment</h3>
              <button
                type="button"
                aria-label="Close add payment form"
                onClick={closePaymentModal}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {receipt ? (
              <div className="space-y-3 text-xs" role="status" aria-label="Payment receipt">
                <div className="rounded-lg border border-brand-200 bg-brand-tint p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-brand-primary">Remedial payment receipt</p>
                  <dl className="mt-3 space-y-1.5 tabular-nums text-stone-700">
                    <div className="flex justify-between"><dt>Receipt No.</dt><dd className="font-semibold">{receipt.reference_code || receipt.receipt?.referenceCode}</dd></div>
                    <div className="flex justify-between"><dt>Student</dt><dd className="font-semibold">{selectedStudent?.full_name}</dd></div>
                    <div className="flex justify-between"><dt>Amount paid</dt><dd className="font-semibold">KES {Number(receipt.amount_paid_kes).toLocaleString()}</dd></div>
                    <div className="flex justify-between"><dt>Total paid (term)</dt><dd>KES {Number(receipt.totalPaidKes ?? receipt.receipt?.totalPaidKes ?? 0).toLocaleString()}</dd></div>
                    {receipt.configuredAmountKes != null && (
                      <div className="flex justify-between"><dt>Term fee</dt><dd>KES {Number(receipt.configuredAmountKes).toLocaleString()}</dd></div>
                    )}
                    {receipt.balanceKes != null && (
                      <div className="flex justify-between font-semibold text-brand-primary">
                        <dt>Balance</dt>
                        <dd>{receipt.balanceKes > 0 ? `KES ${Number(receipt.balanceKes).toLocaleString()}` : 'Fully paid'}</dd>
                      </div>
                    )}
                    {(receipt.receipt?.allocations || []).length > 0 && (
                      <div className="border-t border-brand-200 pt-2">
                        <dt className="font-semibold">Applied to</dt>
                        {(receipt.receipt.allocations).map((allocation) => (
                          <div key={`${allocation.academicYearId}-${allocation.termId}`} className="flex justify-between">
                            <dd>{allocation.termName || `Term ${allocation.termId}`}</dd>
                            <dd>KES {Number(allocation.amountKes).toLocaleString()}
                              {allocation.balanceKes !== null && allocation.balanceKes !== undefined
                                ? allocation.balanceKes > 0
                                  ? ` · balance KES ${Number(allocation.balanceKes).toLocaleString()}`
                                  : ' · fully paid'
                                : ''}
                            </dd>
                          </div>
                        ))}
                      </div>
                    )}
                  </dl>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => window.print()} className="rounded border border-stone-300 px-3 py-2 font-medium text-stone-700 hover:bg-stone-50">
                    Print receipt
                  </button>
                  <button type="button" onClick={closePaymentModal} className="rounded bg-brand-primary px-3 py-2 font-medium text-white hover:bg-brand-dark">
                    Done
                  </button>
                </div>
              </div>
            ) : (
            <form
              className="space-y-3 text-xs"
              onSubmit={(event) => {
                event.preventDefault();
                if (selectedStudent && Number(amount) > 0) recordMutation.mutate();
              }}
            >
              <label className="block space-y-1 text-stone-600">
                Student
                <span className="relative block">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <input
                    type="search"
                    value={selectedStudent ? `${selectedStudent.full_name} (${selectedStudent.admission_number})` : search}
                    onChange={(event) => {
                      setSelectedStudent(null);
                      setSearch(event.target.value);
                    }}
                    placeholder="Search by name or admission number…"
                    className="w-full rounded-md border border-stone-300 bg-white py-2 pl-8 pr-2.5 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
                  />
                </span>
              </label>

              {!selectedStudent && debouncedSearch.length >= 2 && (
                <div className="max-h-48 divide-y divide-stone-100 overflow-y-auto rounded-md border border-stone-200">
                  {studentsQuery.isLoading ? (
                    <p className="px-3 py-3 text-stone-500">Searching…</p>
                  ) : (studentsQuery.data || []).length === 0 ? (
                    <p className="px-3 py-3 text-stone-500">No students found.</p>
                  ) : (
                    (studentsQuery.data || []).map((student) => (
                      <button
                        key={student.enrollmentId}
                        type="button"
                        onClick={() => setSelectedStudent(student)}
                        className="block w-full px-3 py-2 text-left hover:bg-stone-50"
                      >
                        <span className="font-medium text-stone-900">{student.full_name}</span>{' '}
                        <span className="text-stone-500">
                          ({student.admission_number}) · {student.gradeLevel?.name} {student.stream?.code || student.stream?.name}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              {selectedStudent && (
                <div className="rounded-md border border-brand-200 bg-brand-tint px-3 py-2 tabular-nums text-stone-700">
                  {selectedFee ? (
                    <>
                      Term fee: <span className="font-semibold">KES {Number(selectedFee.amount_kes).toLocaleString()}</span>
                      {' · '}Already paid: <span className="font-semibold">KES {selectedPaid.toLocaleString()}</span>
                      {' · '}Balance: <span className="font-semibold text-brand-primary">KES {Math.max(Number(selectedFee.amount_kes) - selectedPaid, 0).toLocaleString()}</span>
                    </>
                  ) : (
                    'No term fee has been configured for this class yet.'
                  )}
                </div>
              )}

              <label className="block space-y-1 text-stone-600">
                Amount (KES)
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="Amount paid"
                  className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
                />
              </label>

              <fieldset className="space-y-1">
                <legend className="text-stone-600">Payment method</legend>
                <div className="flex gap-2">
                  <label className="flex flex-1 cursor-pointer items-center gap-2 rounded-md border border-brand-700 bg-brand-tint px-3 py-2 font-medium text-stone-900">
                    <input type="radio" name="payment-method" value="CASH" checked readOnly />
                    Cash
                  </label>
                  <label className="flex flex-1 items-center gap-2 rounded-md border border-stone-200 px-3 py-2 text-stone-400">
                    <input type="radio" name="payment-method" value="MPESA" disabled />
                    M-Pesa
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px]">Coming soon</span>
                  </label>
                </div>
              </fieldset>

              <label className="block space-y-1 text-stone-600">
                Receipt number <span className="text-stone-400">(optional)</span>
                <input
                  type="text"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Leave blank to generate one"
                  className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 focus:outline-none"
                />
              </label>

              {recordMutation.isError && (
                <p className="text-red-700">
                  {recordMutation.error?.response?.data?.message || 'The payment could not be recorded.'}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closePaymentModal}
                  className="rounded border border-stone-300 px-3 py-2 font-medium text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedStudent || !(Number(amount) > 0) || recordMutation.isPending}
                  className="rounded bg-brand-primary px-3 py-2 font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                >
                  {recordMutation.isPending ? 'Saving…' : 'Record payment'}
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
