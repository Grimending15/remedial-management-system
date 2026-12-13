import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download,FileSpreadsheet,FileText,Printer } from 'lucide-react';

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
    .brand{display:flex;align-items:center;gap:12px;border-bottom:3px solid #11582a;padding-bottom:10px;margin-bottom:14px}
    .brand img{width:48px;height:48px;object-fit:contain}
    .school{font-size:18px;font-weight:700;color:#0d4621}
    .sub{font-size:11px;color:#78716c}
    .module{font-size:14px;font-weight:700;margin:4px 0 2px}
    .gen{font-size:10px;color:#78716c;margin-bottom:10px}
    table{border-collapse:collapse;width:100%}
    th,td{border:1px solid #d6d3d1;padding:5px 8px;font-size:11px}
    th{background:#11582a;color:#fff;text-align:left}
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
  let y = margin;
  if (logo) {
    doc.addImage(logo, 'PNG', margin, y, 14, 14);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(13, 70, 33);
  doc.text(schoolName, margin + (logo ? 17 : 0), y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(120, 113, 108);
  doc.text(SCHOOL_SUBTITLE, margin + (logo ? 17 : 0), y + 10.5);
  y += logo ? 17 : 13;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(28, 25, 23);
  doc.text(String(title), margin, y + 4);
  y += 8.5;
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(120, 113, 108);
  doc.text(generatedLine(), margin, y);
  y += 3;
  doc.setDrawColor(17, 88, 42);
  doc.setLineWidth(0.7);
  doc.line(margin, y, pageWidth - margin, y);
  y += 5;

  const colWidth = contentWidth / columns.length;
  const drawHeader = () => {
    doc.setFillColor(17, 88, 42);
    doc.rect(margin, y - 4.2, contentWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    columns.forEach((c, i) => {
      doc.text(truncateToWidth(doc, c.label, colWidth - 3), margin + i * colWidth + 1.5, y + 0.8);
    });
    y += 3.4;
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
    if (rowIndex % 2 === 1) {
      doc.setFillColor(244, 245, 250);
      doc.rect(margin, y - 4.2, contentWidth, 6.4, 'F');
    }
    doc.setTextColor(41, 37, 36);
    columns.forEach((c, i) => {
      doc.text(truncateToWidth(doc, cellValue(c, row), colWidth - 3), margin + i * colWidth + 1.5, y + 0.8);
    });
    y += 6.4;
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
          <button type="button" className={itemClass} onClick={() => { setOpen(false); downloadPdf({ title, columns, rows, filename, schoolName }); }}>
            <FileText className="h-3.5 w-3.5 text-brand-primary" /> Download PDF
          </button>
          <button type="button" className={itemClass} onClick={() => { setOpen(false); downloadExcel({ title, columns, rows, filename, schoolName }); }}>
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
