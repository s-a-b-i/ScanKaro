// Fill PDF form: type straight into a fillable PDF's fields on the page (like Acrobat's Fill & Sign) and save
// it still fillable. Urdu, Arabic and other scripts get a correctly shaped appearance (see lib/pdfFormRender).
import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, pdfBlob, renderPages } from '../../lib/pdf';
import { applyFormFills, isRtlText, readFormFields, type FieldValue, type FormField } from '../../lib/pdfForm';
import { loadFormFonts, renderFieldPng } from '../../lib/pdfFormRender';
import { baseName } from '../../lib/download';
import { go } from '../../lib/router';
import { Busy, Button, FilePicker, Icon, Note, Result, useInitialFiles, useTask, type PickedFile } from '../../lib/ui';
import type { ToolProps } from '../types';
import './fillform.css';

type PageImg = { src: string; w: number; h: number };

/** Font size for a field on screen, in % of the page width (cqw), from its size in points. */
function fieldFontCqw(f: FormField) {
  const pageWidthPt = f.box.w > 0 ? f.widthPt / f.box.w : 595;
  const pt = f.fontSize > 0 ? f.fontSize : Math.min(12, f.heightPt * (f.multiline ? 0.5 : 0.62));
  return (pt / pageWidthPt) * 100;
}

export default function FillForm(_: ToolProps) {
  const initial = useInitialFiles();
  const task = useTask();
  const [file, setFile] = useState<PickedFile | null>(null);
  const [fields, setFields] = useState<FormField[] | null>(null);
  const [pages, setPages] = useState<PageImg[]>([]);
  const [fills, setFills] = useState<Record<string, FieldValue>>({});
  const [active, setActive] = useState<string | null>(null);
  const [out, setOut] = useState<PickedFile[] | null>(null);
  const took = useRef(false);

  const open = (f: PickedFile) =>
    void task.run(async () => {
      setOut(null);
      void loadFormFonts();
      const doc = await PDFDocument.load(new Uint8Array(await f.blob.arrayBuffer()), { ignoreEncryption: true });
      if (doc.isEncrypted) throw new Error('This PDF is locked with a password. Remove it first with Unlock PDF.');
      const list = readFormFields(doc);
      setFile(f);
      setFields(list);
      setFills(Object.fromEntries(list.map((x) => [x.name, x.value])));
      setActive(null);
      if (!list.length) return setPages([]);
      task.setLabel('Showing the pages…');
      const canvases = await renderPages(f.blob, { scale: 2, noForms: true, onPage: (d, t) => task.setProgress(d / t) });
      setPages(canvases.map((c) => ({ src: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height })));
    }, 'Opening the form…');

  useEffect(() => {
    if (took.current || !initial?.length) return;
    took.current = true;
    open(initial[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const editable = useMemo(() => (fields ?? []).filter((f) => !f.readOnly), [fields]);
  const index = editable.findIndex((f) => f.name === active);
  const activeField = index >= 0 ? editable[index] : null;
  const filled = editable.filter((f) => fills[f.name] !== '' && fills[f.name] !== false && fills[f.name] != null).length;
  const changed = (fields ?? []).some((f) => fills[f.name] !== f.value);

  const focusField = (i: number) => {
    const f = editable[(i + editable.length) % editable.length];
    if (!f) return;
    const el = document.getElementById(`ff-${f.name}`) as HTMLElement | null;
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const save = () =>
    file &&
    void task.run(async () => {
      await loadFormFonts();
      const doc = await PDFDocument.load(new Uint8Array(await file.blob.arrayBuffer()), { ignoreEncryption: true });
      await applyFormFills(doc, fills, renderFieldPng);
      doc.setProducer('DoItAll');
      setOut([{ name: `${baseName(file.name)} (filled).pdf`, blob: pdfBlob(await doc.save()) }]);
    }, 'Saving your form…');

  if (out)
    return (
      <div className="ff">
        <Result files={out} source="Fill PDF form" title="Form saved, still fillable" />
        <div className="actions">
          <Button kind="ghost" icon="edit_note" onClick={() => setOut(null)}>
            Keep filling
          </Button>
          <Button
            kind="ghost"
            icon="restart_alt"
            onClick={() => {
              setOut(null);
              setFile(null);
              setFields(null);
              setPages([]);
            }}
          >
            Fill another form
          </Button>
        </div>
      </div>
    );

  if (!file || !fields)
    return (
      <div className="ff">
        <FilePicker accept="application/pdf,.pdf" onPick={(f) => f[0] && open(f[0])} label="Choose a fillable PDF" hint="A PDF form with fields to type into" />
        <Busy task={task} />
      </div>
    );

  if (!fields.length)
    return (
      <div className="ff">
        <Note icon="info">
          <strong>{file.name}</strong> has no fillable fields. To write on it anyway, use Edit PDF, which can add text anywhere on the page.
        </Note>
        <div className="actions">
          <Button icon="edit_document" onClick={() => go('/tool/editPdf')}>
            Open Edit PDF
          </Button>
          <Button kind="ghost" icon="folder_open" onClick={() => (setFile(null), setFields(null))}>
            Choose another PDF
          </Button>
        </div>
      </div>
    );

  return (
    <div className="ff">
      <div className="ff-bar">
        <div className="ff-bar-info">
          <strong>{activeField ? activeField.label : file.name}</strong>
          <small className="muted">
            {activeField ? `Field ${index + 1} of ${editable.length}` : `${filled} of ${editable.length} fields filled. Click a box to type, Tab moves to the next.`}
          </small>
        </div>
        <div className="actions">
          <button className="icon-btn" title="Previous field" aria-label="Previous field" onClick={() => focusField(index < 0 ? editable.length - 1 : index - 1)}>
            <Icon name="chevron_left" />
          </button>
          <button className="icon-btn" title="Next field" aria-label="Next field" onClick={() => focusField(index < 0 ? 0 : index + 1)}>
            <Icon name="chevron_right" />
          </button>
          <Button kind="ghost" small icon="ink_eraser" onClick={() => setFills(Object.fromEntries(editable.map((f) => [f.name, f.kind === 'check' ? false : ''])))}>
            Clear all
          </Button>
          <Button small icon="save" onClick={save} disabled={task.busy}>
            Save PDF
          </Button>
        </div>
      </div>
      <Busy task={task} />

      <div className="ff-pages">
        {pages.map((pg, pi) => (
          <div key={pi} className="ff-page" style={{ aspectRatio: `${pg.w} / ${pg.h}` }}>
            <img src={pg.src} alt={`Page ${pi + 1}`} draggable={false} />
            {(fields ?? [])
              .filter((f) => f.page === pi)
              .map((f) => {
                const style = {
                  left: `${f.box.x * 100}%`,
                  top: `${f.box.y * 100}%`,
                  width: `${f.box.w * 100}%`,
                  height: `${f.box.h * 100}%`,
                  fontSize: `${fieldFontCqw(f)}cqw`,
                } as const;
                const common = {
                  id: `ff-${f.name}`,
                  title: f.label,
                  'aria-label': f.label,
                  disabled: f.readOnly,
                  onFocus: () => setActive(f.name),
                };
                const v = fills[f.name];
                if (f.kind === 'check')
                  return (
                    <label key={f.name} className="ff-field ff-check" style={style}>
                      <input type="checkbox" {...common} checked={!!v} onChange={(e) => setFills((m) => ({ ...m, [f.name]: e.target.checked }))} />
                    </label>
                  );
                if (f.kind === 'choice')
                  return (
                    <select key={f.name} className="ff-field" style={style} {...common} value={String(v ?? '')} onChange={(e) => setFills((m) => ({ ...m, [f.name]: e.target.value }))}>
                      <option value="" />
                      {f.options?.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  );
                const text = String(v ?? '');
                const align = f.align === 1 ? 'center' : f.align === 2 || isRtlText(text) ? 'right' : 'left';
                const onChange = (e: { target: { value: string } }) => setFills((m) => ({ ...m, [f.name]: e.target.value }));
                return f.multiline ? (
                  <textarea key={f.name} className="ff-field" style={{ ...style, textAlign: align }} dir="auto" maxLength={f.maxLength} value={text} onChange={onChange} {...common} />
                ) : (
                  <input key={f.name} className="ff-field" style={{ ...style, textAlign: align }} dir="auto" maxLength={f.maxLength} value={text} onChange={onChange} {...common} />
                );
              })}
          </div>
        ))}
      </div>

      {changed ? (
        <div className="ff-save-bottom">
          <Button icon="save" onClick={save} disabled={task.busy}>
            Save filled PDF
          </Button>
        </div>
      ) : null}
    </div>
  );
}
