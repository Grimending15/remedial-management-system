import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../auth/useAuth';
import { AnalyticsBar, AnalyticsDoughnut, AnalyticsLine } from './AnalyticsCharts';
import { ExistingAnalyticsSections } from './ExistingAnalytics';
import { queryKeys } from '../../lib/queryClient';

const kes = (v) => `KES ${Number(v || 0).toLocaleString()}`;
const num = (v) => Number(v || 0).toLocaleString();

function DeltaBadge({ delta, unit }) {
  if (delta == null) return <span className="text-[10px] text-stone-400">no prior period</span>;
  const good = delta >= 0;
  const Icon = good ? TrendingUp : TrendingDown;
  const suffix = unit === 'pp' ? ' pts' : unit === 'kes' ? '' : '';
  const text = unit === 'kes' ? `${good ? '+' : '−'}${kes(Math.abs(delta))}` : `${good ? '+' : '−'}${Math.abs(delta)}${suffix}`;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold tabular-nums ${good ? 'text-brand-primary' : 'text-red-600'}`}>
      <Icon className="h-3 w-3" /> {text} <span className="font-normal text-stone-400">vs prev. term</span>
    </span>
  );
}

function KpiCard({ label, value, delta, unit, sub }) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-stone-900">{value ?? '—'}</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <DeltaBadge delta={delta} unit={unit} />
        {sub && <span className="text-[10px] tabular-nums text-stone-400">{sub}</span>}
      </div>
    </div>
  );
}

function Card({ title, subtitle, action, children }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-stone-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-stone-500">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Toggle({ options, value, onChange }) {
  return (
    <div className="flex rounded-lg bg-stone-100 p-0.5" role="tablist" aria-label="Chart dataset">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${value === opt.value ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'}`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function Sparkline({ values = [] }) {
  const points = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (points.length < 2) return <span className="text-[10px] text-stone-400">—</span>;
  const maxX = Math.max(1, ...points.map(([x]) => x));
  const maxY = Math.max(1, ...points.map(([, v]) => v));
  const minY = Math.min(0, ...points.map(([, v]) => v));
  const range = Math.max(1, maxY - minY);
  const coords = points.map(([x, v]) => `${((x / maxX) * 56 + 2).toFixed(1)},${(16 - ((v - minY) / range) * 13).toFixed(1)}`).join(' ');
  return (
    <svg width="60" height="18" className="inline-block" role="img" aria-label="Weekly trend">
      <polyline points={coords} fill="none" stroke="#11582a" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function SpotlightList({ title, rows }) {
  return (
    <div>
      <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">{title}</h4>
      {rows.length ? (
        <ol className="space-y-2">
          {rows.map((row, i) => (
            <li key={`${row.name}-${i}`} className="flex items-center gap-2 text-xs">
              <span className="w-4 shrink-0 font-bold tabular-nums text-stone-400">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-stone-800">
                {row.className ? `${row.className} · ` : ''}{row.name}
              </span>
              <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-stone-100 sm:block">
                <span className="block h-full rounded-full bg-brand-primary" style={{ width: `${Math.min(100, row.rate || 0)}%` }} />
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-stone-900">{row.rate}%</span>
              <span className="shrink-0 tabular-nums text-stone-400">{row.present}/{row.total}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-stone-400">No data in scope yet.</p>
      )}
    </div>
  );
}

export function OverviewAnalyticsPage() {
  const { selectedYearId, selectedTermId, selectedSectionId, selectedYear, selectedTerm } = useAppContext();
  const { user, hasPermission } = useAuth();
  const isClerk = user?.activeRole === 'remedial_clerk';
  const [gradeId, setGradeId] = useState('');
  const [streamId, setStreamId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [compareBy, setCompareBy] = useState('bySubject');
  const [trendBy, setTrendBy] = useState('attendance');
  const [sorting, setSorting] = useState([]);

  const referenceQuery = useQuery({
    queryKey: ['academics', 'reference', selectedYearId, selectedSectionId, user?.id, user?.activeRole],
    queryFn: async () => (await api.get('/academics/reference')).data.data,
    enabled: Boolean(selectedYearId),
  });
  const grades = referenceQuery.data?.grades || [];
  const subjects = referenceQuery.data?.subjects || [];
  const streamsForGrade = gradeId
    ? (grades.find((g) => Number(g.id) === Number(gradeId))?.streams || [])
    : grades.flatMap((g) => (g.streams || []).map((s) => ({ ...s, className: g.name })));

  const analyticsQuery = useQuery({
    queryKey: ['analytics', 'overview', selectedYearId, selectedTermId, selectedSectionId, gradeId, streamId, subjectId, dateFrom, dateTo, user?.id],
    queryFn: async () => {
      const params = {};
      if (selectedYearId) params.academicYearId = selectedYearId;
      if (selectedTermId) params.termId = selectedTermId;
      if (gradeId) params.gradeLevelId = gradeId;
      if (streamId) params.streamId = streamId;
      if (subjectId) params.subjectId = subjectId;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      return (await api.get('/analytics/overview', { params })).data.data;
    },
    enabled: Boolean(selectedYearId && selectedTermId),
  });

  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard({
      academicYearId: selectedYearId,
      termId: selectedTermId,
      sectionId: selectedSectionId,
      activeRole: user?.activeRole ?? null,
      userId: user?.id ?? null,
    }),
    queryFn: async () => (await api.get('/remedial/dashboard')).data.data,
    enabled: Boolean(user && selectedYearId && selectedTermId),
    placeholderData: (previousData) => previousData,
  });

  const data = analyticsQuery.data;
  const kpis = data?.kpis || {};

  const compareRows = useMemo(() => {
    const source = data?.comparative?.[compareBy] || [];
    return source.map((r) => ({ label: r.name, value: r.rate, sub: `${r.present}/${r.total} present` }));
  }, [data, compareBy]);

  const effectiveTrendBy = isClerk ? 'collections' : trendBy;
  const trendRows = useMemo(() => (data?.trend?.weeks || []).map((w) => (
    effectiveTrendBy === 'attendance'
      ? { label: `W${w.week}`, value: w.attendanceRate, sub: `${num(w.lessons)} lessons` }
      : { label: `W${w.week}`, value: w.collectedKes, sub: kes(w.collectedKes) }
  )), [data, effectiveTrendBy]);

  const tableData = useMemo(() => data?.breakdown?.byStream || [], [data]);
  const columns = useMemo(() => [
    { accessorKey: 'className', header: 'Class' },
    { accessorKey: 'name', header: 'Stream' },
    { accessorKey: 'students', header: 'Students' },
    { accessorKey: 'expectedKes', header: 'Expected', cell: (info) => kes(info.getValue()) },
    { accessorKey: 'collectedKes', header: 'Collected', cell: (info) => kes(info.getValue()) },
    { accessorKey: 'collectionRate', header: 'Collection %', cell: (info) => (info.getValue() == null ? '—' : `${info.getValue()}%`) },
    ...(!isClerk ? [
      { accessorKey: 'attendanceRate', header: 'Attendance %', cell: (info) => `${info.getValue() ?? 0}%` },
      { accessorKey: 'lessons', header: 'Lessons' },
      { id: 'trend', header: 'Trend', enableSorting: false, cell: (info) => <Sparkline values={info.row.original.trend} /> },
    ] : []),
  ], [isClerk]);
  const table = useReactTable({
    data: tableData,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const attTotal = (data?.distribution?.attendanceStatus || []).reduce((s, r) => s + r.value, 0);
  const payTotal = (data?.distribution?.paymentTiers || []).reduce((s, r) => s + r.value, 0);
  const selectClass = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-medium text-stone-700';

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-stone-900">Overview &amp; Analytics</h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {selectedTerm?.name}{selectedYear ? `, ${selectedYear.name}` : ''} · {isClerk ? 'remedial payments only, for your assigned sections' : 'scoped to your assigned role'}
            {data?.previousTerm ? ` · deltas vs ${data.previousTerm.name}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={gradeId} onChange={(e) => { setGradeId(e.target.value); setStreamId(''); }} aria-label="Filter by class" className={selectClass}>
            <option value="">All classes</option>
            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select value={streamId} onChange={(e) => setStreamId(e.target.value)} aria-label="Filter by stream" className={selectClass}>
            <option value="">All streams</option>
            {streamsForGrade.map((s) => <option key={s.id} value={s.id}>{s.className ? `${s.className} · ` : ''}{s.code || s.name}</option>)}
          </select>
          {!isClerk && (
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} aria-label="Filter by subject" className={selectClass}>
              <option value="">All subjects</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" className={selectClass} />
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" className={selectClass} />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      </header>

      {analyticsQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-hidden="true">
          {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-stone-200" />)}
        </div>
      ) : analyticsQuery.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <p className="text-xs font-semibold text-red-800">Analytics could not be loaded.</p>
          <button type="button" onClick={() => analyticsQuery.refetch()} className="mt-2 rounded-md bg-red-700 px-3 py-1.5 text-[11px] font-semibold text-white">Retry</button>
        </div>
      ) : (
        <>
          <section className={`grid gap-3 sm:grid-cols-2 ${isClerk ? 'lg:grid-cols-3' : 'lg:grid-cols-5'}`} aria-label="Key metrics">
            <KpiCard label="Students in scope" value={num(kpis.students?.value)} delta={kpis.students?.delta} unit="count" />
            {!isClerk && <KpiCard label="Attendance rate" value={kpis.attendanceRate?.value == null ? '—' : `${kpis.attendanceRate.value}%`} delta={kpis.attendanceRate?.delta} unit="pp" sub={kpis.lessonsRecorded ? `${num(kpis.lessonsRecorded.value)} lessons` : ''} />}
            <KpiCard label="Collected (remedial)" value={kes(kpis.collectedKes?.value)} delta={kpis.collectedKes?.delta} unit="kes" />
            <KpiCard label="Collection rate" value={kpis.collectionRate?.value == null ? '—' : `${kpis.collectionRate.value}%`} delta={kpis.collectionRate?.delta} unit="pp" />
            {!isClerk && <KpiCard label="At-risk students" value={kpis.atRiskRate?.value == null ? '—' : `${kpis.atRiskRate.value}%`} delta={kpis.atRiskRate?.delta} unit="pp" sub="attendance below 50%" />}
          </section>

          <div className={`grid gap-3 ${isClerk ? '' : 'lg:grid-cols-2'}`}>
            {!isClerk && (
              <Card title="Attendance status" subtitle="Recorded lesson attendance in scope">
                <AnalyticsDoughnut
                  rows={data?.distribution?.attendanceStatus || []}
                  centerValue={num(attTotal)}
                  centerLabel="records"
                />
              </Card>
            )}
            <Card title="Payment tiers" subtitle="Students by remedial payment status">
              <AnalyticsDoughnut
                rows={data?.distribution?.paymentTiers || []}
                centerValue={num(payTotal)}
                centerLabel="students"
              />
            </Card>
          </div>

          {!isClerk && (
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Card
                title="Comparative attendance"
                subtitle="Attendance rate across groups in scope"
                action={(
                  <Toggle
                    value={compareBy}
                    onChange={setCompareBy}
                    options={[
                      { value: 'bySubject', label: 'Subject' },
                      { value: 'byClass', label: 'Class' },
                      ...(data?.comparative?.byTeacher?.length ? [{ value: 'byTeacher', label: 'Teacher' }] : []),
                    ]}
                  />
                )}
              >
                <AnalyticsBar rows={compareRows} valueLabel="Attendance rate" />
              </Card>
            </div>
            <Card title="Spotlight" subtitle="Highest attendance rates (min. 10 records)">
              <div className="space-y-4">
                <SpotlightList title="Top subjects" rows={data?.spotlight?.topSubjects || []} />
                <SpotlightList title="Top streams" rows={data?.spotlight?.topStreams || []} />
                <SpotlightList title="Top teachers" rows={data?.spotlight?.topTeachers || []} />
              </div>
            </Card>
          </div>
          )}

          <Card
            title="Trend across term weeks"
            subtitle="Weekly progression for the selected period and filters"
            action={!isClerk && (
              <Toggle
                value={trendBy}
                onChange={setTrendBy}
                options={[
                  { value: 'attendance', label: 'Attendance %' },
                  { value: 'collections', label: 'Collections KES' },
                ]}
              />
            )}
          >
            <AnalyticsLine
              rows={trendRows}
              valueLabel={effectiveTrendBy === 'attendance' ? 'Attendance rate' : 'Collected KES'}
              suffix={effectiveTrendBy === 'attendance' ? '%' : ''}
            />
          </Card>

          <Card title="Breakdown by stream" subtitle={isClerk ? 'Per-stream students and remedial fees' : 'Per-stream students, fees, attendance and weekly trend'}>
            {tableData.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    {table.getHeaderGroups().map((hg) => (
                      <tr key={hg.id} className="border-b border-stone-200 text-stone-500">
                        {hg.headers.map((header) => (
                          <th key={header.id} className="px-2 py-2 font-semibold">
                            {header.column.getCanSort() ? (
                              <button type="button" onClick={header.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 hover:text-stone-900">
                                {flexRender(header.column.columnDef.header, header.getContext())}
                                {header.column.getIsSorted() === 'asc' ? <ArrowUp className="h-3 w-3" /> : header.column.getIsSorted() === 'desc' ? <ArrowDown className="h-3 w-3" /> : null}
                              </button>
                            ) : flexRender(header.column.columnDef.header, header.getContext())}
                          </th>
                        ))}
                      </tr>
                    ))}
                  </thead>
                  <tbody>
                    {table.getRowModel().rows.map((row) => (
                      <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                        {row.getVisibleCells().map((cell) => (
                          <td key={cell.id} className="px-2 py-2 tabular-nums text-stone-700">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-8 text-center text-xs text-stone-400">No stream data in scope for these filters.</p>
            )}
          </Card>

          <ExistingAnalyticsSections
            dashboardData={dashboardQuery.data}
            user={user}
            hasPermission={hasPermission}
          />
        </>
      )}
    </div>
  );
}
