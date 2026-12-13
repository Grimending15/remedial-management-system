import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/dateTime';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { DownloadButtons } from '../../lib/downloads';

export function RemedialClaimsPage() {
  const qc = useQueryClient();
  const { selectedYearId, selectedTermId, selectedSectionId } = useAppContext();
  const { user } = useAuth();
  const canSubmit = ['class_teacher', 'academic_chair'].includes(user?.activeRole);
  const [claimAmount, setClaimAmount] = useState('');
  const [claimDescription, setClaimDescription] = useState('');

  const claimsQuery = useQuery({
    queryKey: ['remedial', 'claims', selectedYearId, selectedTermId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/remedial/claims')).data.data || [],
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post('/remedial/claims', {
        amountKes: Number(claimAmount),
        description: claimDescription.trim(),
      });
      return res.data.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['remedial', 'claims'] });
      setClaimAmount('');
      setClaimDescription('');
    },
  });

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-stone-900">Remedial claims</h2>
          <p className="mt-1 text-xs text-stone-500">
            {canSubmit
              ? 'Submit remedial claims for this term. Class teachers and academic chairs can only submit and view their own claims.'
              : 'Claims submitted by class teachers and academic chairs this term.'}
          </p>
        </div>
        <DownloadButtons
          title="Remedial claims"
          filename="remedial-claims"
          rows={claimsQuery.data || []}
          columns={[
            { key: 'description', label: 'Description' },
            { label: 'Submitted by', value: (c) => c.submittedBy?.full_name || '' },
            { key: 'amount_kes', label: 'Amount (KES)' },
            { label: 'Date', value: (c) => formatDateTime(c.created_at) },
          ]}
        />
      </header>

      {canSubmit && (
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-[11px] font-medium text-stone-600">
              Amount (KES)
              <input
                type="number"
                min="1"
                step="1"
                value={claimAmount}
                onChange={(event) => setClaimAmount(event.target.value)}
                placeholder="e.g. 800"
                className="block w-32 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                aria-label="Claim amount in KES"
              />
            </label>
            <label className="min-w-48 flex-1 space-y-1 text-[11px] font-medium text-stone-600">
              Description
              <input
                type="text"
                value={claimDescription}
                onChange={(event) => setClaimDescription(event.target.value)}
                placeholder="What is this claim for?"
                className="block w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs"
                aria-label="Claim description"
              />
            </label>
            <button
              type="button"
              disabled={!(Number(claimAmount) > 0) || !claimDescription.trim() || submitMutation.isPending}
              onClick={() => submitMutation.mutate()}
              className="rounded-md bg-brand-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-dark disabled:opacity-50"
            >
              {submitMutation.isPending ? 'Submitting…' : 'Submit claim'}
            </button>
          </div>
          {submitMutation.isError && (
            <p className="mt-2 text-[11px] text-red-700">{submitMutation.error?.response?.data?.message || 'Claim could not be submitted.'}</p>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div className="divide-y divide-stone-100 text-xs">
          {claimsQuery.isLoading ? (
            <p className="px-4 py-6 text-center text-stone-400">Loading claims…</p>
          ) : claimsQuery.isError ? (
            <p className="px-4 py-6 text-center text-red-700">Claims could not be loaded.</p>
          ) : (claimsQuery.data || []).length === 0 ? (
            <p className="px-4 py-6 text-center text-stone-400">No claims recorded this term.</p>
          ) : (claimsQuery.data || []).map((claim) => (
            <div key={claim.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <span className="font-medium text-stone-800">{claim.description}</span>
                <span className="text-stone-400"> · {claim.submittedBy?.full_name || 'Submitter'} · {formatDateTime(claim.created_at)}</span>
              </div>
              <span className="font-semibold tabular-nums text-brand-primary">KES {Number(claim.amount_kes).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
