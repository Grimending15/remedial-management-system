import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download,FileSpreadsheet,FileText,Printer } from 'lucide-react';
import { confirmAction } from './notifications';

// Branded report downloads for list pages. "Download" always saves a file
// (Excel .xls or a real PDF generated with jsPDF) — it never opens a print
// dialog. "Print" is a separate menu option that opens the print view.

export const SCHOOL_NAME = "St. Peter's Boys Mumias";
const SCHOOL_SUBTITLE = 'Primary & Junior School — Remedial Portal';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cellValue(column, row) {
  return typeof column.value === 'function' ? column.value(row) : row[column.key];
}

function generatedLine() {
  return `Generated ${new Date().toLocaleString()}`;
}

function reportHtml({ title, columns, rows, schoolName, logoUrl }) {
  const colspan = columns.length;
  const head = columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const body = rows
    .map((row, i) => `<tr class="${i % 2 ? 'alt' : ''}">${columns.map((c) => `<td>${escapeHtml(cellValue(c, row))}</td>`).join('')}</tr>`)
    .join('');
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title><style>
    body{font-family:Arial,sans-serif;color:#1c1917;margin:16px}
    .brand{text-align:center;border-bottom:3px solid #11582a;padding-bottom:12px;margin-bottom:14px}
    .brand img{display:block;margin:0 auto 8px;width:52px;height:52px;object-fit:contain}
    .school{font-size:18px;font-weight:700;color:#0d4621;text-align:center}
    .sub{font-size:11px;color:#78716c;text-align:center}
    .module{font-size:14px;font-weight:700;margin:4px 0 2px;text-align:center}
    .gen{font-size:10px;color:#78716c;margin-bottom:10px;text-align:center}
    table{border-collapse:collapse;width:100%;table-layout:auto}
    th,td{border:1px solid #e7e5e4;padding:5px 8px;font-size:11px;vertical-align:top;word-break:break-word}
    th{background:#11582a;color:#fff;text-align:center}
    tr.alt td{background:#f4f5fa}
    @media print{body{margin:10mm}}
  </style></head><body>
    <div class="brand">
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" />` : ''}
      <div>
        <div class="school">${escapeHtml(schoolName)}</div>
        <div class="sub">${escapeHtml(SCHOOL_SUBTITLE)}</div>
      </div>
    </div>
    <div class="module">${escapeHtml(title)}</div>
    <div class="gen">${escapeHtml(generatedLine())}</div>
    <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    <script>window.addEventListener('load',function(){setTimeout(function(){window.print()},150)})</script>
  </body></html>`;
}

export function downloadExcel({ title, columns, rows, filename, schoolName = SCHOOL_NAME }) {
  const html = reportHtml({ title, columns, rows, schoolName, logoUrl: '' });
  const blob = new Blob([`\ufeff${html}`], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xls') ? filename : `${filename}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function printReport({ title, columns, rows, schoolName = SCHOOL_NAME }) {
  const logoUrl = `${window.location.origin}/logo-small.webp`;
  const html = reportHtml({ title, columns, rows, schoolName, logoUrl });
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(html);
  win.document.close();
}

async function loadLogoDataUrl() {
  try {
    const res = await fetch('/logo-small.webp');
    if (!res.ok) return null;
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function truncateToWidth(doc, text, maxWidth) {
  const str = String(text ?? '');
  if (doc.getTextWidth(str) <= maxWidth) return str;
  let out = str;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) out = out.slice(0, -1);
  return `${out}…`;
}

export async function downloadPdf({ title, columns, rows, filename, schoolName = SCHOOL_NAME }) {
  const { jsPDF } = await import('jspdf');
  const landscape = columns.length > 5;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const logo = await loadLogoDataUrl();
  const centerX = pageWidth / 2;
  let y = margin;
  if (logo) {
    doc.addImage(logo, 'PNG', centerX - 7, y, 14, 14);
    y += 16;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(13, 70, 33);
  doc.text(schoolName, centerX, y + 4, { align: 'center' });
  y += 8;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(120, 113, 108);
  doc.text(SCHOOL_SUBTITLE, centerX, y + 3, { align: 'center' });
  y += 8;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(28, 25, 23);
  doc.text(String(title), centerX, y + 3, { align: 'center', maxWidth: contentWidth });
  y += 8;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(120, 113, 108);
  doc.text(truncateToWidth(doc, generatedLine(), contentWidth), centerX, y, { align: 'center' });
  y += 3.5;
  doc.setDrawColor(17, 88, 42);
  doc.setLineWidth(0.7);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  // Column widths weighted by header/content length so long values get
  // room and short columns stay compact — nothing overlaps or clips early.
  doc.setFontSize(8.5);
  const weights = columns.map((c) => {
    let maxLen = String(c.label || '').length;
    rows.slice(0, 80).forEach((row) => {
      maxLen = Math.max(maxLen, String(cellValue(c, row) ?? '').length);
    });
    return Math.max(6, Math.min(maxLen, 36));
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  const colWidths = weights.map((w) => (contentWidth * w) / totalWeight);
  const colX = [];
  {
    let acc = margin;
    colWidths.forEach((w) => { colX.push(acc); acc += w; });
  }
  const ROW_H = 6.8;
  const drawHeader = () => {
    doc.setFillColor(17, 88, 42);
    doc.rect(margin, y - 4.4, contentWidth, 7.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    columns.forEach((c, i) => {
      doc.text(truncateToWidth(doc, c.label, colWidths[i] - 3), colX[i] + 1.5, y + 0.8, { maxWidth: colWidths[i] - 3 });
    });
    y += 2.8;
  };
  drawHeader();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  rows.forEach((row, rowIndex) => {
    if (y > pageHeight - margin - 8) {
      doc.addPage();
      y = margin;
      drawHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
    }
    const rowTop = y - 4.4;
    if (rowIndex % 2 === 1) {
      doc.setFillColor(244, 245, 250);
      doc.rect(margin, rowTop, contentWidth, ROW_H, 'F');
    }
    doc.setDrawColor(231, 229, 228);
    doc.setLineWidth(0.25);
    columns.forEach((_c, i) => {
      doc.rect(colX[i], rowTop, colWidths[i], ROW_H, 'S');
    });
    doc.setTextColor(41, 37, 36);
    columns.forEach((c, i) => {
      doc.text(truncateToWidth(doc, cellValue(c, row), colWidths[i] - 3), colX[i] + 1.5, y + 0.8, { maxWidth: colWidths[i] - 3 });
    });
    y += ROW_H;
  });

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120, 113, 108);
    doc.text(`${schoolName} — ${title}`, margin, pageHeight - 8);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export function DownloadButtons({ title, columns, rows, filename, schoolName = SCHOOL_NAME, disabled = false }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const itemClass = 'flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] font-medium text-stone-700 hover:bg-brand-tint';
  return (
    <span className="relative inline-flex" ref={ref}>
      <button
        type="button"
        disabled={disabled || !rows.length}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
      >
        <Download className="h-3.5 w-3.5" /> Download <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <span className="absolute right-0 top-[calc(100%+4px)] z-50 block w-44 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 shadow-lg shadow-stone-900/5" role="menu">
          <button type="button" className={itemClass} onClick={async () => {
            setOpen(false);
            const confirmed = await confirmAction({
              title: `Download ${title}?`,
              text: `${rows.length} record${rows.length === 1 ? '' : 's'} will be downloaded as a PDF file.`,
              confirmText: 'Download',
              cancelText: 'Cancel',
              danger: false,
            });
            if (confirmed) downloadPdf({ title, columns, rows, filename, schoolName });
          }}>
            <FileText className="h-3.5 w-3.5 text-brand-primary" /> Download PDF
          </button>
          <button type="button" className={itemClass} onClick={async () => {
            setOpen(false);
            const confirmed = await confirmAction({
              title: `Download ${title}?`,
              text: `${rows.length} record${rows.length === 1 ? '' : 's'} will be downloaded as an Excel file.`,
              confirmText: 'Download',
              cancelText: 'Cancel',
              danger: false,
            });
            if (confirmed) downloadExcel({ title, columns, rows, filename, schoolName });
          }}>
            <FileSpreadsheet className="h-3.5 w-3.5 text-brand-primary" /> Download Excel
          </button>
          <button type="button" className={itemClass} onClick={() => { setOpen(false); printReport({ title, columns, rows, schoolName }); }}>
            <Printer className="h-3.5 w-3.5 text-stone-500" /> Print
          </button>
        </span>
      )}
    </span>
  );
}
