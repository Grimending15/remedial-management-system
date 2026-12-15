import { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Doughnut, Bar, Line } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler,
);

export const CHART_COLORS = ['#11582a', '#cea83d', '#2563eb', '#8b5cf6', '#06b6d4', '#f97316', '#f43f5e', '#14b8a6'];

const centerTextPlugin = {
  id: 'centerText',
  afterDraw(chart, _args, opts) {
    if (!opts?.display) return;
    const { ctx } = chart;
    const area = chart.chartArea;
    if (!area) return;
    const x = (area.left + area.right) / 2;
    const y = (area.top + area.bottom) / 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 15px inherit';
    ctx.fillStyle = '#1c1917';
    ctx.fillText(String(opts.value ?? ''), x, y - 6);
    ctx.font = '400 10px inherit';
    ctx.fillStyle = '#78716c';
    ctx.fillText(String(opts.subLabel ?? ''), x, y + 10);
    ctx.restore();
  },
};

function pctTooltip() {
  return {
    backgroundColor: '#1c1917',
    padding: 10,
    titleFont: { size: 12 },
    bodyFont: { size: 11 },
    callbacks: {
      label(context) {
        const raw = context.raw;
        if (raw && typeof raw === 'object' && 'percentage' in raw) {
          return ` ${raw.value} (${raw.percentage}%)`;
        }
        const parsed = context.parsed?.y ?? context.parsed;
        return ` ${parsed}`;
      },
    },
  };
}

export function AnalyticsDoughnut({ title, rows, centerValue, centerLabel, onItemClick, tall = false }) {
  const data = useMemo(() => ({
    labels: rows.map((r) => r.label),
    datasets: [{
      data: rows.map((r) => ({ value: r.value, percentage: r.percentage })),
      backgroundColor: rows.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]),
      borderWidth: 2,
      borderColor: '#ffffff',
      hoverOffset: 6,
    }],
  }), [rows]);
  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    cutout: '62%',
    onHover: onItemClick
      ? (event, elements) => {
          if (event?.native?.target) {
            event.native.target.style.cursor = elements.length ? 'pointer' : 'default';
          }
        }
      : undefined,
    onClick: onItemClick
      ? (_event, elements) => {
          if (elements.length > 0) {
            const idx = elements[0].index;
            onItemClick(rows[idx], idx);
          }
        }
      : undefined,
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 }, padding: 12 } },
      centerText: { display: true, value: centerValue, subLabel: centerLabel },
      tooltip: pctTooltip(),
    },
  }), [centerValue, centerLabel, onItemClick, rows]);
  if (!rows.length) return <ChartPlaceholder title={title} />;
  return (
    <div>
      {title && <h3 className="mb-1 text-xs font-semibold text-stone-800">{title}</h3>}
      <div className={`relative ${tall ? 'h-80' : 'h-56'}`}>
        <Doughnut data={data} options={options} plugins={[centerTextPlugin]} />
      </div>
    </div>
  );
}

// Draws a value label above every bar so all bars are labelled consistently.
const barValueLabelsPlugin = {
  id: 'barValueLabels',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts?.display || !opts.labels?.length) return;
    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.font = '600 10px inherit';
    ctx.fillStyle = '#1c1917';
    ctx.textAlign = 'center';
    meta.data.forEach((bar, i) => {
      const label = opts.labels[i];
      if (label != null) {
        ctx.fillText(String(label), bar.x, Math.max(chart.chartArea.top + 8, bar.y - 4));
      }
    });
    ctx.restore();
  },
};

export function AnalyticsBar({ rows, valueLabel = '', suffix = '%', onItemClick, tall = false }) {
  const data = useMemo(() => ({
    labels: rows.map((r) => r.label),
    datasets: [{
      label: valueLabel || 'Rate',
      data: rows.map((r) => r.value),
      backgroundColor: rows.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]),
      borderRadius: 6,
      maxBarThickness: 42,
    }],
  }), [rows, valueLabel]);
  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    onHover: onItemClick
      ? (event, elements) => {
          if (event?.native?.target) {
            event.native.target.style.cursor = elements.length ? 'pointer' : 'default';
          }
        }
      : undefined,
    onClick: onItemClick
      ? (_event, elements) => {
          if (elements.length > 0) {
            const idx = elements[0].index;
            onItemClick(rows[idx], idx);
          }
        }
      : undefined,
    layout: { padding: { top: 16 } },
    plugins: {
      legend: { display: false },
      barValueLabels: {
        display: true,
        labels: rows.map((r) => r.shortDisplay || r.display || `${r.value}${suffix}`),
      },
      tooltip: {
        ...pctTooltip(),
        callbacks: {
          label: (context) => {
            const row = rows[context.dataIndex];
            const base = ` ${context.parsed.y}${suffix}`;
            return row?.sub ? `${base} · ${row.sub}` : base;
          },
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        ticks: {
          font: { size: 10 },
          autoSkip: false,
          maxRotation: 35,
          minRotation: 0,
        },
      },
      y: { beginAtZero: true, grid: { color: '#f0efed' }, ticks: { font: { size: 10 }, callback: (v) => `${v}${suffix}` } },
    },
  }), [rows, suffix, onItemClick]);
  if (!rows.length) return <p className="py-10 text-center text-xs text-stone-400">No data recorded yet.</p>;
  const minWidthPx = rows.length > 8 ? rows.length * 56 : 0;
  return (
    <div className="overflow-x-auto">
      <div
        className={`relative ${tall ? 'h-96' : 'h-64'}`}
        style={minWidthPx ? { minWidth: `${minWidthPx}px` } : undefined}
      >
        <Bar data={data} options={options} plugins={[barValueLabelsPlugin]} />
      </div>
    </div>
  );
}

export function AnalyticsLine({ rows, valueLabel = '', suffix = '%', color = '#11582a', tall = false }) {
  const data = useMemo(() => ({
    labels: rows.map((r) => r.label),
    datasets: [{
      label: valueLabel || 'Trend',
      data: rows.map((r) => r.value),
      borderColor: color,
      backgroundColor: 'rgba(17, 88, 42, 0.08)',
      fill: true,
      tension: 0.35,
      borderWidth: 2.5,
      pointRadius: 3.5,
      pointHoverRadius: 5,
      pointBackgroundColor: '#ffffff',
      pointBorderColor: color,
      pointBorderWidth: 2,
      spanGaps: true,
    }],
  }), [rows, valueLabel, color]);
  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: 'index' },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...pctTooltip(),
        callbacks: {
          label: (context) => {
            const row = rows[context.dataIndex];
            if (context.parsed.y == null) return ' No data';
            const base = ` ${context.parsed.y}${suffix}`;
            return row?.sub ? `${base} · ${row.sub}` : base;
          },
        },
      },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 11 } },
      y: { beginAtZero: true, grid: { color: '#f0efed' }, ticks: { font: { size: 10 }, callback: (v) => `${v}${suffix}` } },
    },
  }), [rows, suffix]);
  if (!rows.length) return <p className="py-10 text-center text-xs text-stone-400">No data recorded yet.</p>;
  return (
    <div className={`relative ${tall ? 'h-96' : 'h-64'}`}>
      <Line data={data} options={options} />
    </div>
  );
}

function ChartPlaceholder({ title }) {
  return (
    <div>
      {title && <h3 className="mb-1 text-xs font-semibold text-stone-800">{title}</h3>}
      <p className="py-10 text-center text-xs text-stone-400">No data recorded yet.</p>
    </div>
  );
}
