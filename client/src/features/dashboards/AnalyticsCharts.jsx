import { useMemo, useState } from 'react';
import { formatDate } from '../../lib/dateTime';

const DONUT_COLORS = ['#2563eb', '#f59e0b', '#10b981', '#8b5cf6', '#06b6d4', '#f97316', '#f43f5e', '#14b8a6'];

// Circular donut chart: segment sizes proportional to value, legend shows
// each segment's display value (e.g. attendance %) and sub-label (e.g. counts).
export function DonutChart({ segments = [], centerValue, centerLabel }) {
  const total = segments.reduce((sum, s) => sum + (Number(s.value) || 0), 0);
  if (!total) {
    return <p className="text-xs text-stone-400">No data recorded yet.</p>;
  }
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;
  const circles = segments.map((segment, index) => {
    const value = Number(segment.value) || 0;
    const length = (value / total) * circumference;
    const dashOffset = circumference * 0.25 - accumulated;
    accumulated += length;
    return (
      <circle
        key={`${segment.label}-${index}`}
        cx="70"
        cy="70"
        r={radius}
        fill="none"
        stroke={DONUT_COLORS[index % DONUT_COLORS.length]}
        strokeWidth="18"
        strokeDasharray={`${Math.max(0, length - 1.5)} ${circumference - Math.max(0, length - 1.5)}`}
        strokeDashoffset={dashOffset}
      />
    );
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0" role="img" aria-label="Donut chart">
        <circle cx="70" cy="70" r={radius} fill="none" stroke="#e7e5e4" strokeWidth="18" />
        {circles}
        {centerValue !== undefined && (
          <>
            <text x="70" y="69" textAnchor="middle" fontSize="17" fontWeight="700" fill="#1c1917">{centerValue}</text>
            <text x="70" y="85" textAnchor="middle" fontSize="9.5" fill="#78716c">{centerLabel}</text>
          </>
        )}
      </svg>
      <ul className="min-w-44 flex-1 space-y-1.5 text-xs">
        {segments.map((segment, index) => (
          <li key={`${segment.label}-${index}`} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: DONUT_COLORS[index % DONUT_COLORS.length] }} />
            <span className="min-w-0 flex-1 truncate font-medium text-stone-700">{segment.label}</span>
            <span className="shrink-0 font-semibold tabular-nums text-stone-900">{segment.display}</span>
            {segment.sub && <span className="shrink-0 tabular-nums text-stone-400">{segment.sub}</span>}
            <span className="w-10 shrink-0 text-right tabular-nums text-stone-400">
              {total ? `${Math.round(((Number(segment.value) || 0) / total) * 100)}%` : '0%'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WeeklyAttendanceCard({ data }) {
  if (!data) return null;
  return (
    <ChartCard
      title="This week’s attendance"
      subtitle={`${formatDate(data.weekStart)} – ${formatDate(data.weekEnd)} · ${data.present}/${data.total} present (${data.rate}%)`}
    >
      <div className="grid grid-cols-7 gap-1.5">
        {(data.days || []).map((day) => (
          <div
            key={day.dayOfWeek}
            className={`rounded-xl border p-2 text-center ${day.isToday ? 'border-brand-primary bg-brand-tint' : 'border-stone-200 bg-white'}`}
          >
            <p className={`text-[10px] font-bold uppercase tracking-wide ${day.isToday ? 'text-brand-primary' : 'text-stone-500'}`}>{day.dayOfWeek}</p>
            <p className="mt-0.5 text-[10px] tabular-nums text-stone-400">{formatDate(day.date)}</p>
            <p className="mt-1 text-sm font-bold tabular-nums text-stone-900">
              {day.rate === null ? '—' : `${day.rate}%`}
            </p>
            {day.total > 0 && (
              <div className="mx-auto mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
                <div className="h-full rounded-full bg-brand-primary" style={{ width: `${day.rate || 0}%` }} />
              </div>
            )}
            <p className="mt-1 text-[10px] tabular-nums text-stone-400">{day.present}/{day.total}</p>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

// Detailed line graph: gridlined axes with tick labels, an area-shaded
// polyline through every point, labelled data points and hover titles.
export function LineGraph({ rows = [], valueLabel }) {
  if (!rows.length) return <p className="text-xs text-stone-400">No data recorded yet.</p>;
  const W = 640;
  const H = 220;
  const M = { top: 22, right: 14, bottom: 36, left: 46 };
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const max = Math.max(1, ...rows.map((row) => Number(row.value) || 0));
  const niceMax = max * 1.15;
  const ticks = [0, niceMax / 2, niceMax];
  const fmtTick = (v) => {
    if (v >= 1000) return `${Math.round(v / 1000)}k`;
    return `${Math.round(v * 10) / 10}`;
  };
  const x = (i) => M.left + (rows.length === 1 ? plotW / 2 : (i / (rows.length - 1)) * plotW);
  const y = (v) => M.top + plotH - (v / niceMax) * plotH;
  const points = rows.map((row, i) => ({ row, x: x(i), y: y(Number(row.value) || 0) }));
  const line = points.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${M.left},${M.top + plotH} ${line} ${M.left + plotW},${M.top + plotH}`;
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={valueLabel || 'Line graph'}>
        {ticks.map((tick, i) => (
          <g key={i}>
            <line x1={M.left} x2={M.left + plotW} y1={y(tick)} y2={y(tick)} stroke={i === 0 ? '#d6d3d1' : '#e7e5e4'} strokeWidth="1" />
            <text x={M.left - 6} y={y(tick) + 3} textAnchor="end" fontSize="9" fill="#78716c">{fmtTick(tick)}</text>
          </g>
        ))}
        <polygon points={area} fill="#11582a" opacity="0.08" />
        <polyline points={line} fill="none" stroke="#11582a" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={`${p.row.label}-${i}`}>
            <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke="#11582a" strokeWidth="2">
              <title>{`${p.row.label}: ${p.row.display}${p.row.sub ? ` (${p.row.sub})` : ''}`}</title>
            </circle>
            <text x={p.x} y={Math.max(10, p.y - 8)} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#1c1917">{p.row.shortDisplay || p.row.display}</text>
            <text x={p.x} y={H - 12} textAnchor="middle" fontSize="9.5" fill="#57534e">{p.row.label.length > 12 ? `${p.row.label.slice(0, 11)}…` : p.row.label}</text>
          </g>
        ))}
      </svg>
      {valueLabel && <p className="pt-1 text-[10px] text-stone-400">{valueLabel}</p>}
    </div>
  );
}

export function ChartCard({ title, subtitle, children, action }) {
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

// Attendance rates with section -> class -> stream drill-down.
export function AttendanceDrilldown({ data, title = 'Lesson attendance rate' }) {
  const rows = data || [];
  const [sectionId, setSectionId] = useState('');
  const [gradeLevelId, setGradeLevelId] = useState('');
  const [streamId, setStreamId] = useState('');

  const sectionOptions = useMemo(
    () => [...new Map(rows.map((r) => [r.sectionId, r.sectionName || `Section ${r.sectionId}`])).entries()],
    [rows]
  );
  const classOptions = useMemo(
    () => [...new Map(rows
      .filter((r) => !sectionId || Number(r.sectionId) === Number(sectionId))
      .map((r) => [r.gradeLevelId, r.className || r.name])).entries()],
    [rows, sectionId]
  );
  const filtered = rows.filter((r) =>
    (!sectionId || Number(r.sectionId) === Number(sectionId))
    && (!gradeLevelId || Number(r.gradeLevelId) === Number(gradeLevelId))
    && (!streamId || Number(r.streamId) === Number(streamId))
  );
  // Aggregate to the deepest selected level.
  const levelRows = useMemo(() => {
    const keyOf = streamId
      ? (r) => `stream-${r.streamId}`
      : gradeLevelId
        ? (r) => `class-${r.gradeLevelId}`
        : sectionId
          ? (r) => `section-${r.sectionId}`
          : (r) => `class-${r.gradeLevelId}`;
    const labelOf = streamId
      ? (r) => `${r.className ? `${r.className} · ` : ''}${r.name}`
      : gradeLevelId
        ? (r) => `${r.className || r.name}`
        : (r) => (sectionId ? (r.sectionName || `Section ${r.sectionId}`) : (r.className || r.name));
    const map = new Map();
    for (const r of filtered) {
      const key = keyOf(r);
      const entry = map.get(key) || { label: labelOf(r), total: 0, present: 0 };
      entry.total += Number(r.total) || 0;
      entry.present += Number(r.present) || 0;
      map.set(key, entry);
    }
    return [...map.values()]
      .map((e) => ({ ...e, rate: e.total ? Math.round((e.present / e.total) * 100) : 0 }))
      .sort((a, b) => b.rate - a.rate);
  }, [filtered, sectionId, gradeLevelId, streamId]);

  const streamOptions = useMemo(
    () => [...new Map(filtered.map((r) => [r.streamId, `${r.className ? `${r.className} · ` : ''}${r.name}`])).entries()],
    [filtered]
  );

  const selectClass = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-medium text-stone-700';

  return (
    <ChartCard
      title={title}
      subtitle="Present / recorded lessons, by section, class and stream"
      action={(
        <div className="flex shrink-0 flex-wrap gap-1.5">
          {sectionOptions.length > 1 && (
            <select value={sectionId} onChange={(e) => { setSectionId(e.target.value); setGradeLevelId(''); setStreamId(''); }} aria-label="Filter by section" className={selectClass}>
              <option value="">All sections</option>
              {sectionOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          {classOptions.length > 1 && (
            <select value={gradeLevelId} onChange={(e) => { setGradeLevelId(e.target.value); setStreamId(''); }} aria-label="Filter by class" className={selectClass}>
              <option value="">All classes</option>
              {classOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          {streamOptions.length > 1 && (
            <select value={streamId} onChange={(e) => setStreamId(e.target.value)} aria-label="Filter by stream" className={selectClass}>
              <option value="">All streams</option>
              {streamOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
        </div>
      )}
    >
      <DonutChart
        segments={levelRows.map((r) => ({ label: r.label, value: r.total, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))}
        centerValue={`${levelRows.length ? Math.round((levelRows.reduce((s, r) => s + r.present, 0) / Math.max(1, levelRows.reduce((s, r) => s + r.total, 0))) * 100) : 0}%`}
        centerLabel="present overall"
      />
      <div className="mt-4 border-t border-stone-100 pt-3">
        <LineGraph
          rows={levelRows.map((r) => ({ label: r.label, value: r.rate, display: `${r.rate}%`, sub: `${r.present}/${r.total}` }))}
          valueLabel="Attendance rate per group"
        />
      </div>
    </ChartCard>
  );
}
