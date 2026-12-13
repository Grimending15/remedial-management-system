import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { Modal } from '../../components/Modal';

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'PAID', label: 'Paid' },
  { value: 'UNPAID', label: 'Not paid' },
  { value: 'PARTIAL', label: 'Incomplete' },
];

// Remedial clerk's Classes & Streams view: read-only, payments only.
// Flow: choose a class, then a stream — only then are that stream's
// students and their payment status shown for this term.
export function ClerkClassesPage({ paymentRoster = [], feeStructures = [], canCollect = false }) {
  const qc = useQueryClient();
  const { selectedYearId } = useAppContext();
  const [selectedGradeId, setSelectedGradeId] = useState('');
  const [selectedStreamId, setSelectedStreamId] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [payingStudent, setPayingStudent] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payReference, setPayReference] = useState('');
  const [payReceipt, setPayReceipt] = useState(null);

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/remedial/payments', {
        studentId: payingStudent.studentId,
        amountPaidKes: Number(payAmount),
        paymentMethod: 'CASH',
        ...(payReference.trim() ? { referenceCode: payReference.trim() } : {}),
      });
      return res.data.data;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['remedial', 'dashboard'] });
      setPayReceipt(data);
    },
  });

  const closePayModal = () => {
    setPayingStudent(null);
    setPayAmount('');
    setPayReference('');
    setPayReceipt(null);
  };

  const referenceQuery = useQuery({
    queryKey: ['academics', 'reference', selectedYearId, 'clerk-classes'],
    queryFn: async () => (await api.get('/academics/reference')).data.data,
    enabled: Boolean(selectedYearId),
  });

  const grades = referenceQuery.data?.grades || [];
  const selectedGrade = grades.find((g) => Number(g.id) === Number(selectedGradeId)) || null;
  const selectedStream = (selectedGrade?.streams || []).find((s) => Number(s.id) === Number(selectedStreamId)) || null;

  const feeForGrade = (gradeLevelId) => {
    const fee = feeStructures.find((f) => Number(f.grade_level_id) === Number(gradeLevelId));
    return fee ? Number(fee.amount_kes) : (feeStructures[0] ? Number(feeStructures[0].amount_kes) : null);
  };

  const streamRoster = useMemo(
    () => paymentRoster.filter((row) => Number(row.streamId) === Number(selectedStreamId)),
    [paymentRoster, selectedStreamId]
  );
  const feeAmount = selectedGrade ? feeForGrade(selectedGrade.id) : null;
  const expectedKes = feeAmount !== null ? feeAmount * streamRoster.length : null;
  const collectedKes = streamRoster.reduce((sum, row) => sum + Number(row.paidKes || 0), 0);
  const remainderKes = expectedKes !== null ? Math.max(expectedKes - collectedKes, 0) : null;

  const visibleStudents = streamRoster.filter((row) => {
    if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return `${row.fullName} ${row.admissionNumber}`.toLowerCase().includes(term);
  });

  const statusPill = (status) => {
    if (status === 'PAID') return 'bg-brand-tint text-brand-primary';
    if (status === 'PARTIAL') return 'bg-amber-100 text-amber-800';
    return 'bg-red-50 text-red-700';
  };

  const reportRowsFor = (rows) => [
    ['Student', 'Admission No.', 'Stream', 'Fee (KES)', 'Paid (KES)', 'Balance (KES)', 'Status'],
    ...rows.map((row) => [
      row.fullName,
      row.admissionNumber,
      row.streamName || '',
      row.feeAmountKes ?? feeForGrade(row.gradeLevelId) ?? '',
      Number(row.paidKes || 0),
      row.balanceKes ?? '',
      row.status === 'PAID' ? 'Paid' : row.status === 'PARTIAL' ? 'Incomplete' : 'Not paid',
    ]),
  ];

  const downloadCsv = (filename, rows) => {
    const csv = rows.map((cols) => cols.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const printPdfReport = (title, rows) => {
    const win = window.open('', '_blank');
    if (!win) return;
    const [header, ...body] = rows;
    win.document.write(`<html><head><title>${title}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#1c1917}h1{font-size:16px}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #d6d3d1;padding:6px 8px;text-align:left}th{background:#eff5f0}</style></head><body><h1>${title}</h1><table><thead><tr>${header.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map((cols) => `<tr>${cols.map((c) => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  const exportButtons = (label, rows, totalsLine) => (
    <div className="flex items-center gap-1.5">
      <span className="hidden text-[11px] tabular-nums text-stone-400 sm:inline">{totalsLine}</span>
      <button
        type="button"
        disabled={!rows.length}
        onClick={() => downloadCsv(`${label.replace(/\s+/g, '-').toLowerCase()}-payments.csv`, reportRowsFor(rows))}
        className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
      >
        Excel
      </button>
      <button
        type="button"
        disabled={!rows.length}
        onClick={() => printPdfReport(`${label} — remedial payments report`, reportRowsFor(rows))}
        className="rounded-md bg-brand-primary px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
      >
        PDF
      </button>
    </div>
  );

  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-sm font-bold text-stone-900">Classes &amp; Streams</h2>
        <p className="mt-1 text-xs text-stone-500">
          Choose a class, then a stream, to view its students’ remedial payments for this term. Read only for the remedial clerk.
        </p>
      </header>

      {/* Step 1: choose class */}
      {referenceQuery.isLoading ? (
        <p className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-400">Loading classes…</p>
      ) : !selectedGrade ? (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {grades.map((grade) => (
            <button
              key={grade.id}
              type="button"
              onClick={() => { setSelectedGradeId(String(grade.id)); setSelectedStreamId(''); setStatusFilter('ALL'); setSearch(''); }}
              className="rounded-2xl border border-stone-200 bg-white p-4 text-left transition-colors hover:border-brand-primary hover:bg-brand-tint/50"
            >
              <span className="block text-sm font-bold text-stone-900">{grade.name}</span>
              <span className="mt-0.5 block text-[11px] text-stone-500">
                {(grade.streams || []).length} {(grade.streams || []).length === 1 ? 'stream' : 'streams'} · choose to continue
              </span>
            </button>
          ))}
          {grades.length === 0 && (
            <p className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-400 sm:col-span-2 lg:col-span-3">No classes in your scope this term.</p>
          )}
        </div>
      ) : !selectedStream ? (
        /* Step 2: choose stream */
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setSelectedGradeId('')}
            className="text-xs font-medium text-brand-primary hover:underline"
          >
            ← All classes
          </button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-stone-900">{selectedGrade.name} — choose a stream</h3>
            {exportButtons(
              `${selectedGrade.name} class`,
              paymentRoster.filter((row) => Number(row.gradeLevelId) === Number(selectedGrade.id)),
              `${paymentRoster.filter((row) => Number(row.gradeLevelId) === Number(selectedGrade.id)).length} students`
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(selectedGrade.streams || []).map((stream) => {
              const roster = paymentRoster.filter((row) => Number(row.streamId) === Number(stream.id));
              const collected = roster.reduce((sum, row) => sum + Number(row.paidKes || 0), 0);
              const fee = feeForGrade(selectedGrade.id);
              const outstanding = fee !== null ? Math.max(fee * roster.length - collected, 0) : null;
              return (
                <button
                  key={stream.id}
                  type="button"
                  onClick={() => { setSelectedStreamId(String(stream.id)); setStatusFilter('ALL'); setSearch(''); }}
                  className="flex items-center gap-4 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-brand-primary hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
                  aria-label={`View ${selectedGrade.name} ${stream.code || stream.name} payments`}
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-primary text-sm font-bold text-white">
                    {stream.code || stream.name}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-stone-900">{stream.name} stream</span>
                    <span className="mt-0.5 block text-[11px] tabular-nums text-stone-500">
                      {roster.length} students · Paid KES {collected.toLocaleString()}
                      {outstanding !== null && (
                        <> · <span className={outstanding > 0 ? 'font-medium text-amber-700' : 'font-medium text-brand-primary'}>{outstanding > 0 ? `Balance KES ${outstanding.toLocaleString()}` : 'Fully paid'}</span></>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 text-stone-300">›</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* Step 3: stream payment detail */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button type="button" onClick={() => setSelectedStreamId('')} className="font-medium text-brand-primary hover:underline">
              ← Streams
            </button>
            <button type="button" onClick={() => { setSelectedGradeId(''); setSelectedStreamId(''); }} className="font-medium text-brand-primary hover:underline">
              ← All classes
            </button>
            <span className="font-bold text-stone-900">{selectedGrade.name} · {selectedStream.code || selectedStream.name}</span>
            <span className="ml-auto">
              {exportButtons(
                `${selectedGrade.name} ${selectedStream.code || selectedStream.name}`,
                streamRoster,
                `${streamRoster.length} students`
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Expected (fee × students)</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-stone-900">
                {expectedKes !== null ? `KES ${expectedKes.toLocaleString()}` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-400">
                {feeAmount !== null ? `KES ${feeAmount.toLocaleString()} × ${streamRoster.length} students` : 'No fee configured'}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Collected</p>
              <p className="mt-1 text-lg font-bold tabular-nums text-brand-primary">KES {collectedKes.toLocaleString()}</p>
              <p className="mt-0.5 text-[11px] text-stone-400">From all students in this stream</p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-[10px] font-medium uppercase tracking-wide text-stone-500">Remainder</p>
              <p className={`mt-1 text-lg font-bold tabular-nums ${remainderKes > 0 ? 'text-amber-700' : 'text-brand-primary'}`}>
                {remainderKes !== null ? (remainderKes > 0 ? `KES ${remainderKes.toLocaleString()}` : 'Fully paid') : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-stone-400">Expected minus collected</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                onClick={() => setStatusFilter(filter.value)}
                aria-pressed={statusFilter === filter.value}
                className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                  statusFilter === filter.value
                    ? 'bg-brand-primary text-white'
                    : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {filter.label}
                <span className="ml-1 tabular-nums">
                  {filter.value === 'ALL'
                    ? streamRoster.length
                    : streamRoster.filter((r) => r.status === filter.value).length}
                </span>
              </button>
            ))}
            <label className="relative ml-auto block w-full sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search student in this stream…"
                aria-label="Search students in this stream"
                className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-xs focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/15"
              />
            </label>
          </div>

          <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs tabular-nums">
                <thead className="border-b border-stone-200 bg-stone-50 text-stone-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student</th>
                    <th className="px-4 py-3 font-medium">Paid</th>
                    <th className="px-4 py-3 font-medium">Balance</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    {canCollect && <th className="px-4 py-3 font-medium">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {visibleStudents.length === 0 ? (
                    <tr><td colSpan={canCollect ? 5 : 4} className="px-4 py-6 text-center text-stone-400">No students match this filter in this stream.</td></tr>
                  ) : visibleStudents.map((row) => (
                    <tr key={row.studentId} className="hover:bg-stone-50/80">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-stone-900">{row.fullName}</span>
                        <span className="text-stone-400"> · {row.admissionNumber}</span>
                      </td>
                      <td className="px-4 py-3 font-medium text-stone-800">KES {Number(row.paidKes || 0).toLocaleString()}</td>
                      <td className="px-4 py-3 text-stone-600">
                        {row.balanceKes === null ? '—' : row.balanceKes > 0 ? `KES ${Number(row.balanceKes).toLocaleString()}` : 'Fully paid'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusPill(row.status)}`}>
                          {row.status === 'PAID' ? 'Paid' : row.status === 'PARTIAL' ? 'Incomplete' : 'Not paid'}
                        </span>
                      </td>
                      {canCollect && (
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => { setPayingStudent(row); setPayAmount(''); setPayReference(''); setPayReceipt(null); }}
                            className="rounded-md bg-brand-primary px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-dark"
                          >
                            Add payment
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      <Modal open={payingStudent !== null} onClose={closePayModal} title={payingStudent ? `Add payment — ${payingStudent.fullName}` : 'Add payment'}>
        {payReceipt ? (
          <div className="space-y-3 text-xs" role="status" aria-label="Payment receipt">
            <div className="rounded-xl border border-brand-200 bg-brand-tint p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-brand-primary">Remedial payment receipt</p>
              <dl className="mt-3 space-y-1.5 tabular-nums text-stone-700">
                <div className="flex justify-between"><dt>Receipt No.</dt><dd className="font-semibold">{payReceipt.reference_code || payReceipt.receipt?.referenceCode}</dd></div>
                <div className="flex justify-between"><dt>Student</dt><dd className="font-semibold">{payingStudent?.fullName}</dd></div>
                <div className="flex justify-between"><dt>Amount paid</dt><dd className="font-semibold">KES {Number(payReceipt.amount_paid_kes).toLocaleString()}</dd></div>
                {payReceipt.balanceKes != null && (
                  <div className="flex justify-between font-semibold text-brand-primary">
                    <dt>Balance</dt>
                    <dd>{payReceipt.balanceKes > 0 ? `KES ${Number(payReceipt.balanceKes).toLocaleString()}` : 'Fully paid'}</dd>
                  </div>
                )}
                {(payReceipt.receipt?.allocations || []).length > 1 && (
                  <div className="border-t border-brand-200 pt-2">
                    <dt className="font-semibold">Applied to</dt>
                    {payReceipt.receipt.allocations.map((allocation) => (
                      <div key={`${allocation.academicYearId}-${allocation.termId}`} className="flex justify-between">
                        <dd>{allocation.termName || `Term ${allocation.termId}`}</dd>
                        <dd>KES {Number(allocation.amountKes).toLocaleString()}</dd>
                      </div>
                    ))}
                  </div>
                )}
              </dl>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closePayModal} className="rounded bg-brand-primary px-3 py-2 font-medium text-white hover:bg-brand-dark">
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-3 text-xs"
            onSubmit={(event) => {
              event.preventDefault();
              if (payingStudent && Number(payAmount) > 0) recordPaymentMutation.mutate();
            }}
          >
            {payingStudent && (
              <div className="rounded-md border border-brand-200 bg-brand-tint px-3 py-2 tabular-nums text-stone-700">
                Term fee: <span className="font-semibold">KES {Number(payingStudent.feeAmountKes ?? feeForGrade(payingStudent.gradeLevelId) ?? 0).toLocaleString()}</span>
                {' · '}Already paid: <span className="font-semibold">KES {Number(payingStudent.paidKes || 0).toLocaleString()}</span>
                {' · '}Balance: <span className="font-semibold text-brand-primary">KES {Number(payingStudent.balanceKes ?? 0).toLocaleString()}</span>
              </div>
            )}
            <label className="block space-y-1 text-stone-600">
              Amount (KES)
              <input
                required
                type="number"
                min="1"
                step="1"
                value={payAmount}
                onChange={(event) => setPayAmount(event.target.value)}
                placeholder="Amount paid"
                className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/15"
              />
            </label>
            <label className="block space-y-1 text-stone-600">
              Receipt number <span className="text-stone-400">(optional)</span>
              <input
                type="text"
                value={payReference}
                onChange={(event) => setPayReference(event.target.value)}
                placeholder="Leave blank to generate one"
                className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/15"
              />
            </label>
            {recordPaymentMutation.isError && (
              <p className="text-red-700">{recordPaymentMutation.error?.response?.data?.message || 'Payment could not be recorded.'}</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={closePayModal} className="rounded border border-stone-300 px-3 py-2 font-medium text-stone-700 hover:bg-stone-50">
                Cancel
              </button>
              <button
                type="submit"
                disabled={!(Number(payAmount) > 0) || recordPaymentMutation.isPending}
                className="rounded bg-brand-primary px-3 py-2 font-medium text-white hover:bg-brand-dark disabled:opacity-40"
              >
                {recordPaymentMutation.isPending ? 'Saving…' : 'Record payment'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
