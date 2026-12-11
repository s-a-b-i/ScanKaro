import { useEffect, useState } from 'react';
import type { Worksheet, Cell } from 'exceljs';
import type { ToolProps } from '../types';
import { Busy, Button, FileList, FilePicker, Note, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { imagesToPdf } from '../../lib/pdf';
import { baseName } from '../../lib/download';
import { escapeHtml, htmlToPageCanvases } from './htmlPages';
import { StartAgain } from './common';
import './scan.css';

const ACCEPT = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_ROWS = 3000;
const PORTRAIT_W = 794 - 2 * 40;
const LANDSCAPE_W = 1123 - 2 * 40;

function colIndex(letters: string) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function decodeRef(ref: string) {
  const m = ref.match(/^\$?([A-Z]+)\$?(\d+)$/i);
  return m ? { c: colIndex(m[1]), r: Number(m[2]) } : null;
}

const argbToCss = (argb?: string) => (argb && /^[0-9a-f]{8}$/i.test(argb) ? `#${argb.slice(2)}` : argb && /^[0-9a-f]{6}$/i.test(argb) ? `#${argb}` : undefined);

function cellText(cell: Cell): string {
  const v = cell.value as unknown;
  if (v == null) return '';
  if (v instanceof Date) return v.toLocaleDateString();
  if (typeof v === 'object' && v && 'result' in v) {
    const r = (v as { result?: unknown }).result;
    if (r instanceof Date) return r.toLocaleDateString();
    return r == null ? '' : String(r);
  }
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  try {
    return cell.text ?? '';
  } catch {
    return String(v);
  }
}

/** One sheet as an HTML table, plus whether it needs landscape. */
export function sheetHtml(ws: Worksheet): { html: string; landscape: boolean; cut: boolean } | null {
  let lastRow = 0;
  let lastCol = 0;
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    row.eachCell({ includeEmpty: false }, (cell, c) => {
      if (cellText(cell).trim() || cell.fill) {
        lastRow = Math.max(lastRow, r);
        lastCol = Math.max(lastCol, c);
      }
    });
  });
  if (!lastRow) return null;
  const cut = lastRow > MAX_ROWS;
  lastRow = Math.min(lastRow, MAX_ROWS);
  lastCol = Math.min(lastCol, 60);

  const widths: number[] = [];
  for (let c = 1; c <= lastCol; c++) {
    const col = ws.getColumn(c);
    widths.push(col.hidden ? 0 : Math.round((col.width ?? 9) * 7 + 5));
  }
  let total = widths.reduce((s, w) => s + w, 0);
  const landscape = total > PORTRAIT_W;
  const avail = landscape ? LANDSCAPE_W : PORTRAIT_W;
  const f = total > avail ? Math.max(0.35, avail / total) : 1;
  const ws2 = widths.map((w) => Math.round(w * f));
  total = ws2.reduce((s, w) => s + w, 0);

  // merged cells
  const skip = new Set<string>();
  const spans = new Map<string, { rs: number; cs: number }>();
  const merges = ((ws as unknown as { model?: { merges?: string[] } }).model?.merges ?? []) as string[];
  for (const m of merges) {
    const [a, b] = m.split(':').map(decodeRef);
    if (!a || !b) continue;
    spans.set(`${a.r},${a.c}`, { rs: b.r - a.r + 1, cs: b.c - a.c + 1 });
    for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) if (r !== a.r || c !== a.c) skip.add(`${r},${c}`);
  }

  let rows = '';
  for (let r = 1; r <= lastRow; r++) {
    const row = ws.getRow(r);
    if (row.hidden) continue;
    const h = row.height ? `height:${Math.round(row.height * 1.33 * f)}px;` : '';
    let tds = '';
    for (let c = 1; c <= lastCol; c++) {
      if (skip.has(`${r},${c}`)) continue;
      if (!ws2[c - 1] && !spans.get(`${r},${c}`)) {
        tds += '<td style="display:none"></td>';
        continue;
      }
      const cell = row.getCell(c);
      const text = cellText(cell);
      const st: string[] = [];
      const font = cell.font;
      if (font?.bold) st.push('font-weight:bold');
      if (font?.italic) st.push('font-style:italic');
      if (font?.underline) st.push('text-decoration:underline');
      const color = argbToCss(font?.color?.argb);
      if (color) st.push(`color:${color}`);
      if (font?.size) st.push(`font-size:${Math.round(font.size * f * 10) / 10}pt`);
      const fill = cell.fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
      const bg = fill?.type === 'pattern' && fill.pattern !== 'none' ? argbToCss(fill.fgColor?.argb) : undefined;
      if (bg) st.push(`background:${bg}`);
      const align = cell.alignment?.horizontal ?? (typeof cell.value === 'number' ? 'right' : undefined);
      if (align && ['left', 'center', 'right', 'justify'].includes(align)) st.push(`text-align:${align}`);
      if (cell.alignment?.wrapText) st.push('white-space:normal');
      const span = spans.get(`${r},${c}`);
      const attrs = span ? `${span.rs > 1 ? ` rowspan="${span.rs}"` : ''}${span.cs > 1 ? ` colspan="${span.cs}"` : ''}` : '';
      tds += `<td${attrs} style="${st.join(';')}">${escapeHtml(text)}</td>`;
    }
    rows += `<tr style="${h}">${tds}</tr>`;
  }
  const cols = ws2.map((w) => `<col style="width:${w}px">`).join('');
  const html = `<h2 class="skp-sheet">${escapeHtml(ws.name)}</h2><table class="skp-xl" style="width:${total}px;font-size:${Math.round(10 * f * 10) / 10}pt"><colgroup>${cols}</colgroup><tbody>${rows}</tbody></table>`;
  return { html, landscape, cut };
}

export default function ExcelToPdf({ tool }: ToolProps) {
  const [file, setFile] = useState<PickedFile | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [cut, setCut] = useState(false);
  const task = useTask();
  const initial = useInitialFiles();
  useEffect(() => {
    if (initial?.[0]) setFile(initial[0]);
  }, [initial]);

  const run = () =>
    void task.run(async () => {
      if (!file) return;
      if (/\.xls$/i.test(file.name)) throw new Error('Old .xls files are not supported. Save it as .xlsx first.');
      const mod = (await import('exceljs')) as unknown as { Workbook?: typeof import('exceljs').Workbook; default?: { Workbook: typeof import('exceljs').Workbook } };
      const Workbook = mod.Workbook ?? mod.default!.Workbook;
      const wb = new Workbook();
      task.setLabel('Reading the spreadsheet…');
      await wb.xlsx.load(await file.blob.arrayBuffer());
      const canvases: HTMLCanvasElement[] = [];
      let anyCut = false;
      const sheets = wb.worksheets.filter((w) => w.state !== 'hidden' && w.state !== 'veryHidden');
      for (const [i, ws] of sheets.entries()) {
        task.setLabel(`Sheet ${i + 1} of ${sheets.length}: ${ws.name}`);
        task.setProgress(i / sheets.length);
        const s = sheetHtml(ws);
        if (!s) continue;
        anyCut ||= s.cut;
        canvases.push(...(await htmlToPageCanvases(s.html, { landscape: s.landscape, margin: 40 })));
      }
      if (!canvases.length) throw new Error('This spreadsheet has no cells with data.');
      setCut(anyCut);
      task.setLabel('Making the PDF…');
      const blob = await imagesToPdf(canvases, { size: 'A4', fit: 'page', margin: 0, quality: 0.9 });
      setOut([{ name: `${baseName(file.name)}.pdf`, blob }]);
    }, 'Getting ready…');

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        {cut ? <Note>Very long sheets were cut at {MAX_ROWS} rows.</Note> : null}
        <StartAgain
          onClick={() => {
            setOut(null);
            setFile(null);
          }}
        />
      </div>
    );

  return (
    <div className="sk-tool">
      {file ? (
        <Panel>
          <FileList files={[file]} onChange={(f) => setFile(f[0] ?? null)} />
        </Panel>
      ) : (
        <FilePicker accept={ACCEPT} onPick={(f) => setFile(f[0])} label="Choose an Excel file" hint=".xlsx files" />
      )}
      <Panel>
        <p className="muted sk-small">Each sheet starts on a new page. Wide sheets turn sideways or shrink to fit. Column widths, bold text and fills are kept; charts are not.</p>
        <Button icon="picture_as_pdf" onClick={run} disabled={!file || task.busy}>
          Convert to PDF
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
