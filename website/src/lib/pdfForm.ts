/**
 * Fillable PDF forms (AcroForm): read the fields with their place on the page, and write values back so the
 * file stays fillable in DoItAll, Acrobat and other readers.
 *
 * Text in scripts the PDF's own font can't draw (Urdu, Arabic, Hindi and others) is given an appearance
 * drawn by the browser's text engine (see pdfFormRender.ts), because pdf-lib can't join or order those
 * letters. The value itself is still stored in the field, so it can be edited again later.
 */
import {
  concatTransformationMatrix,
  drawObject,
  PDFBool,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFField,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFString,
  PDFTextField,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib';

export type FieldKind = 'text' | 'check' | 'choice';
export type FieldValue = string | boolean;

export type FormField = {
  /** The field's full name; the key in a fills map. */
  name: string;
  /** Short readable name ("Row 3 - Program"), from the field's tooltip when it has one. */
  label: string;
  kind: FieldKind;
  /** Zero-based page of the original PDF. */
  page: number;
  /** Where the field sits on the page as shown (its own rotation applied), in 0..1 fractions. */
  box: { x: number; y: number; w: number; h: number };
  /** Field size in PDF points. */
  widthPt: number;
  heightPt: number;
  value: FieldValue;
  multiline: boolean;
  /** 0 left, 1 centre, 2 right. */
  align: 0 | 1 | 2;
  /** Font size from the field (points), 0 = fit to the box. */
  fontSize: number;
  maxLength?: number;
  options?: string[];
  readOnly: boolean;
};

export type FieldRenderer = (
  text: string,
  widthPt: number,
  heightPt: number,
  opts: { align: 0 | 1 | 2; multiline: boolean; fontSize: number },
) => Uint8Array;

/** Letters the standard PDF font (WinAnsi) can draw; anything else needs a drawn appearance. */
export const isLatinText = (s: string) => !/[^\u0000-ÿ–—‘’“”•…€]/.test(s);
/** True when text is mostly right-to-left (Arabic-script, Hebrew). */
export const isRtlText = (s: string) => /[֐-ࣿיִ-﷿ﹰ-﻿]/.test(s);

function decode(obj: unknown): string | undefined {
  if (obj instanceof PDFString || obj instanceof PDFHexString) return obj.decodeText();
  return undefined;
}

function prettyName(name: string) {
  const last = name.split('.').pop() ?? name;
  return last
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b0+(\d)/g, '$1')
    .replace(/^./, (c) => c.toUpperCase());
}

/** A rectangle in page space as a box in fractions of the page as shown (page rotation applied). */
function toShownBox(r: { x: number; y: number; width: number; height: number }, crop: { x: number; y: number; width: number; height: number }, rot: number) {
  // Corners as fractions of the unrotated page, from the top-left.
  const a1 = (r.x - crop.x) / crop.width;
  const a2 = (r.x + r.width - crop.x) / crop.width;
  const b1 = 1 - (r.y + r.height - crop.y) / crop.height;
  const b2 = 1 - (r.y - crop.y) / crop.height;
  const map = (a: number, b: number) => {
    if (rot === 90) return { u: 1 - b, v: a };
    if (rot === 180) return { u: 1 - a, v: 1 - b };
    if (rot === 270) return { u: b, v: 1 - a };
    return { u: a, v: b };
  };
  const p = map(a1, b1);
  const q = map(a2, b2);
  return { x: Math.min(p.u, q.u), y: Math.min(p.v, q.v), w: Math.abs(q.u - p.u), h: Math.abs(q.v - p.v) };
}

function daFontSize(field: PDFField): number {
  const da = (field.acroField as unknown as { getDefaultAppearance?: () => string | undefined }).getDefaultAppearance?.() ?? '';
  const m = /([\d.]+)\s+Tf/.exec(da);
  return m ? Number(m[1]) : 0;
}

/** Fields of a PDF file's form (empty when it has none). */
export async function loadFormFields(bytes: Uint8Array): Promise<FormField[]> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return doc.isEncrypted ? [] : readFormFields(doc);
  } catch {
    return [];
  }
}

/** The form's fields in document order (the order Next moves through). Empty when the PDF has no form. */
export function readFormFields(doc: PDFDocument): FormField[] {
  let fields: PDFField[];
  try {
    fields = doc.getForm().getFields();
  } catch {
    return [];
  }
  const pages = doc.getPages();
  const out: FormField[] = [];
  for (const f of fields) {
    let kind: FieldKind;
    let value: FieldValue;
    let options: string[] | undefined;
    if (f instanceof PDFTextField) {
      kind = 'text';
      value = f.getText() ?? '';
    } else if (f instanceof PDFCheckBox) {
      kind = 'check';
      value = f.isChecked();
    } else if (f instanceof PDFDropdown || f instanceof PDFOptionList) {
      kind = 'choice';
      options = f.getOptions();
      value = f.getSelected()[0] ?? '';
    } else continue; // radio groups, buttons and signatures are left as they are

    const widget = f.acroField.getWidgets()[0];
    if (!widget) continue;
    const ref = doc.context.getObjectRef(widget.dict);
    const page = ref ? doc.findPageForAnnotationRef(ref) : undefined;
    const pageIndex = page ? pages.indexOf(page) : -1;
    if (pageIndex < 0 || !page) continue;
    const rect = widget.getRectangle();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const tu = decode(f.acroField.dict.get(PDFName.of('TU')));
    const q = Number((f.acroField.dict.get(PDFName.of('Q')) ?? doc.getForm().acroForm.dict.get(PDFName.of('Q')))?.toString() ?? 0);

    out.push({
      name: f.getName(),
      label: tu?.trim() || prettyName(f.getName()),
      kind,
      page: pageIndex,
      box: toShownBox(rect, page.getCropBox(), rot),
      widthPt: rect.width,
      heightPt: rect.height,
      value,
      multiline: f instanceof PDFTextField ? f.isMultiline() : false,
      align: (q === 1 || q === 2 ? q : 0) as 0 | 1 | 2,
      fontSize: daFontSize(f),
      maxLength: f instanceof PDFTextField ? f.getMaxLength() : undefined,
      options,
      readOnly: f.isReadOnly(),
    });
  }
  return out;
}

/** An appearance made of one picture, filling the widget. */
async function setImageAppearance(doc: PDFDocument, field: PDFTextField | PDFDropdown, png: Uint8Array) {
  const image = await doc.embedPng(png);
  for (const widget of field.acroField.getWidgets()) {
    const { width, height } = widget.getRectangle();
    const stream = doc.context.formXObject(
      [pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, 0, 0), drawObject('Im0'), popGraphicsState()],
      { BBox: [0, 0, width, height], Resources: { XObject: { Im0: image.ref } } },
    );
    widget.setNormalAppearance(doc.context.register(stream));
  }
}

/**
 * Writes `fills` (field name -> value) into the form and gives every filled text field an appearance,
 * so the values show in every PDF reader and stay editable.
 */
export async function applyFormFills(doc: PDFDocument, fills: Record<string, FieldValue>, render: FieldRenderer) {
  const form = doc.getForm();
  const meta = new Map(readFormFields(doc).map((f) => [f.name, f]));
  for (const f of form.getFields()) {
    const name = f.getName();
    const m = meta.get(name);
    if (!m || m.readOnly) continue;
    const next = name in fills ? fills[name] : m.value;

    if (f instanceof PDFTextField) {
      let text = String(next ?? '');
      if (m.maxLength) text = text.slice(0, m.maxLength);
      if (!text) {
        f.setText(undefined);
        continue;
      }
      if (isLatinText(text) && !m.multiline) {
        f.setText(text); // short Latin text: pdf-lib draws a normal text appearance on save
      } else {
        f.acroField.setValue(PDFHexString.fromText(text));
        await setImageAppearance(doc, f, render(text, m.widthPt, m.heightPt, { align: m.align, multiline: m.multiline, fontSize: m.fontSize }));
        form.markFieldAsClean(f.ref);
      }
    } else if (f instanceof PDFCheckBox) {
      if (next) f.check();
      else f.uncheck();
    } else if (f instanceof PDFDropdown || f instanceof PDFOptionList) {
      const v = String(next ?? '');
      if (!v) {
        f.clear();
        continue;
      }
      if (f instanceof PDFDropdown && !isLatinText(v)) {
        f.acroField.setValues([PDFHexString.fromText(v)]);
        await setImageAppearance(doc, f, render(v, m.widthPt, m.heightPt, { align: m.align, multiline: false, fontSize: m.fontSize }));
        form.markFieldAsClean(f.ref);
      } else {
        try {
          f.select(v);
        } catch {
          /* value not in the list: leave the field as it was */
        }
      }
    }
  }
  // Every filled field now has its own appearance; readers should use it instead of redrawing with
  // their default font (which is what breaks Urdu and other scripts).
  form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.False);
}
