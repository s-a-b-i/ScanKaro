import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Button, FileList, FilePicker, Panel, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import { baseName } from '../../lib/download';
import { extractPages, median, releaseOcr, type PageData } from './ocr';
import { LangSelect, StartAgain } from './common';
import './scan.css';

const ACCEPT = 'image/*,application/pdf,.pdf';

type Cell = { text: string; x0: number; x1: number };

/** Rows of cells, with columns found from where cells start across the page. */
export function pageToTable(p: PageData): string[][] {
  if (!p.lines.length) return [];
  const medH = median(p.lines.map((l) => l.h)) || 10;
  const rows: Cell[][] = p.lines.map((l) => {
    const cells: Cell[] = [];
    for (const w of l.words) {
      const last = cells[cells.length - 1];
      const gap = last ? w.x - last.x1 : Infinity;
      if (last && gap < Math.max(l.h, medH) * 0.9) {
        last.text += (last.text.endsWith(' ') || w.text.startsWith(' ') ? '' : ' ') + w.text;
        last.x1 = Math.max(last.x1, w.x + w.w);
      } else cells.push({ text: w.text, x0: w.x, x1: w.x + w.w });
    }
    return cells.map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text);
  });
  const tol = Math.max(p.width * 0.015, medH * 1.2);
  const starts = rows
    .filter((r) => r.length >= 2)
    .flatMap((r) => r.map((c) => c.x0))
    .sort((a, b) => a - b);
  const clusters: { sum: number; n: number }[] = [];
  for (const x of starts) {
    const last = clusters[clusters.length - 1];
    if (last && x - last.sum / last.n < tol) {
      last.sum += x;
      last.n++;
    } else clusters.push({ sum: x, n: 1 });
  }
  const cols = clusters.filter((c) => c.n >= 2).map((c) => c.sum / c.n);
  if (!cols.length) return rows.map((r) => [r.map((c) => c.text).join(' ')]);
  return rows.map((r) => {
    const out: string[] = new Array(cols.length).fill('');
    for (const c of r) {
      let k = 0;
      for (let i = 0; i < cols.length; i++) if (cols[i] <= c.x0 + tol) k = i;
      out[k] = out[k] ? `${out[k]} ${c.text}` : c.text;
    }
    return out;
  });
}

const asNumber = (s: string) => {
  const t = s.replace(/[,\s]/g, '');
  return /^[-+]?\d+(\.\d+)?$/.test(t) && t.length < 16 ? Number(t) : null;
};

export default function ToExcel({ tool }: ToolProps) {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [langs, setLangs] = useState('eng');
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const [preview, setPreview] = useState<string[][]>([]);
  const task = useTask();
  const initial = useInitialFiles();
  useEffect(() => {
    if (initial?.length) setFiles(initial);
  }, [initial]);
  useEffect(() => () => releaseOcr(), []);

  const run = () =>
    void task.run(async () => {
      const pages = await extractPages(files, {
        langs,
        onProgress: (label, f) => {
          task.setLabel(label);
          task.setProgress(f);
        },
      });
      task.setLabel('Making the spreadsheet…');
      const mod = (await import('exceljs')) as unknown as { Workbook?: typeof import('exceljs').Workbook; default?: { Workbook: typeof import('exceljs').Workbook } };
      const Workbook = mod.Workbook ?? mod.default!.Workbook;
      const wb = new Workbook();
      wb.creator = 'DoItAll';
      let first: string[][] = [];
      pages.forEach((p, i) => {
        const table = pageToTable(p);
        if (i === 0) first = table;
        const ws = wb.addWorksheet(`Page ${i + 1}`);
        for (const row of table) ws.addRow(row.map((v) => asNumber(v) ?? v));
        const ncols = Math.max(1, ...table.map((r) => r.length));
        for (let c = 1; c <= ncols; c++) {
          const len = Math.max(6, ...table.map((r) => (r[c - 1] ?? '').length));
          ws.getColumn(c).width = Math.min(60, len + 2);
        }
        if (table.length > 1 && table[0].filter(Boolean).length > 1) ws.getRow(1).font = { bold: true };
      });
      const buf = await wb.xlsx.writeBuffer();
      setPreview(first.slice(0, 20));
      setOut([
        {
          name: `${files[0] ? baseName(files[0].name) : 'Table'}.xlsx`,
          blob: new Blob([buf as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        },
      ]);
    }, 'Getting ready…');

  if (out)
    return (
      <div className="sk-tool">
        <Result files={out} source={tool.label} />
        {preview.length ? (
          <Panel title="Page 1 preview">
            <div style={{ overflowX: 'auto' }}>
              <table className="sk-table">
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i}>
                      {r.map((c, j) => (
                        <td key={j}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ) : null}
        <StartAgain
          onClick={() => {
            setOut(null);
            setFiles([]);
          }}
        />
      </div>
    );

  return (
    <div className="sk-tool">
      {files.length ? (
        <Panel>
          <FileList files={files} onChange={setFiles} reorder />
          <FilePicker accept={ACCEPT} multiple compact label="Add more" onPick={(f) => setFiles((x) => [...x, ...f])} />
        </Panel>
      ) : (
        <FilePicker accept={ACCEPT} multiple onPick={setFiles} label="Choose a PDF or photos of tables" hint="Each page becomes its own sheet" />
      )}
      <Panel>
        <LangSelect value={langs} onChange={setLangs} />
        <p className="muted sk-small">Columns are found from where text lines up on the page. Numbers become real numbers you can add up.</p>
        <Button icon="table_chart" onClick={run} disabled={!files.length || task.busy}>
          Make spreadsheet
        </Button>
      </Panel>
      <Busy task={task} />
    </div>
  );
}
