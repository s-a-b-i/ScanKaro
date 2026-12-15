/**
 * PDF editor: open any PDF and edit it on top of its pages, then save it as a real PDF.
 *  - Text boxes, pen, highlighter, rectangle, circle, line, white-out (covers text so you can
 *    write over it), signature and pictures. Tap Select to move, resize, recolour or delete.
 *  - Undo / redo.
 *  - Page tools: rotate, move earlier / later, duplicate, insert a blank page, delete.
 *  - Save: as a new copy or (for a PDF in Files) replacing the original.
 * The original page content is kept as it is; edits are drawn over it (utils/pdfEdit.ts).
 */
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, FlatList, Image, LayoutChangeEvent, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Ellipse, Line, Path, Rect } from 'react-native-svg';

import { SignaturePad } from '../components/annotate/SignaturePad';
import { Icon } from '../components/Icon';
import { BrandLoader, Spinner } from '../components/Loaders';
import { MenuSheet } from '../components/MenuSheet';
import { useToast } from '../components/Toast';
import { TextPrompt } from '../components/tools/TextPrompt';
import { useTheme } from '../constants/theme';
import { goBackOr } from '../utils/navigation';
import { EditItem, loadPdfPages, newId, PageModel, Pt, saveEditedPdf, shownSize, unsupportedText } from '../utils/pdfEdit';
import { renderPage } from '../utils/pdfRender';
import { isRtlText, loadFormFields, type FieldValue, type FormField } from '../utils/pdfForm';
import { renderFieldPng } from '../utils/pdfFormRender';
import { keepFile, listKept, shareFile } from '../utils/toolFiles';
import { listSignatures, SavedSignature } from '../services/signatures';
import { File } from 'expo-file-system';

type Mode = 'form' | 'select' | 'text' | 'pen' | 'highlight' | 'rect' | 'ellipse' | 'line' | 'whiteout';

const COLORS = ['#111111', '#2563eb', '#e11d48', '#16a34a', '#f59e0b', '#ffffff'];
const HIGHLIGHTS = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4'];

const TOOLS: { mode: Mode | 'sign' | 'image'; label: string; icon: React.ComponentProps<typeof Icon>['name'] }[] = [
  { mode: 'select', label: 'Select', icon: 'touch-app' },
  { mode: 'text', label: 'Text', icon: 'text-fields' },
  { mode: 'pen', label: 'Draw', icon: 'gesture' },
  { mode: 'highlight', label: 'Highlight', icon: 'border-color' },
  { mode: 'whiteout', label: 'White-out', icon: 'format-color-reset' },
  { mode: 'rect', label: 'Box', icon: 'crop-square' },
  { mode: 'ellipse', label: 'Circle', icon: 'radio-button-unchecked' },
  { mode: 'line', label: 'Line', icon: 'horizontal-rule' },
  { mode: 'sign', label: 'Sign', icon: 'draw' },
  { mode: 'image', label: 'Picture', icon: 'add-photo-alternate' },
];

const FORM_TOOL = { mode: 'form' as const, label: 'Fill form', icon: 'edit-note' as const };

const HINT: Partial<Record<Mode, string>> = {
  form: 'Tap a box to fill it',
  select: 'Tap something you added to move, resize or delete it',
  text: 'Tap where the text should go',
  pen: 'Draw with your finger',
  highlight: 'Drag over the text to highlight it',
  whiteout: 'Drag over what you want to cover, then add text on top',
  rect: 'Drag to draw a box',
  ellipse: 'Drag to draw a circle',
  line: 'Drag to draw a line',
};

/** Bounding box of an item in page fractions (text uses its measured size). */
function boxOf(it: EditItem, measured: Map<string, { w: number; h: number }>): { x: number; y: number; w: number; h: number } {
  if (it.kind === 'image') return { x: it.x, y: it.y, w: it.w, h: it.h };
  if (it.kind === 'text') {
    const m = measured.get(it.id) ?? { w: 0.2, h: 0.04 };
    return { x: it.x, y: it.y, w: m.w, h: m.h };
  }
  const pts = it.kind === 'ink' ? it.points : [it.a, it.b];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function moveItem(it: EditItem, dx: number, dy: number): EditItem {
  if (it.kind === 'ink') return { ...it, points: it.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  if (it.kind === 'shape') return { ...it, a: { x: it.a.x + dx, y: it.a.y + dy }, b: { x: it.b.x + dx, y: it.b.y + dy } };
  return { ...it, x: it.x + dx, y: it.y + dy };
}

function scaleItem(it: EditItem, k: number): EditItem {
  if (it.kind === 'text') return { ...it, size: Math.min(0.2, Math.max(0.008, it.size * k)) };
  if (it.kind === 'image') return { ...it, w: it.w * k, h: it.h * k };
  if (it.kind === 'ink' || it.kind === 'shape') return { ...it, width: Math.min(0.06, Math.max(0.001, it.width * k)) };
  return it;
}

export default function PdfEditorScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const { uri, name, keptId } = useLocalSearchParams<{ uri: string; name?: string; keptId?: string }>();
  const baseName = (name ?? 'Document').replace(/\.pdf$/i, '');

  const [pages, setPages] = useState<PageModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<PageModel[][]>([]);
  const [redo, setRedo] = useState<PageModel[][]>([]);
  const [current, setCurrent] = useState(0);
  const [renders, setRenders] = useState<Record<number, string>>({});
  const [mode, setMode] = useState<Mode>('select');
  const [color, setColor] = useState('#111111');
  const [hl, setHl] = useState(HIGHLIGHTS[0]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraftState] = useState<EditItem | null>(null);
  const draftRef = useRef<EditItem | null>(null);
  const setDraft = (next: EditItem | null | ((d: EditItem | null) => EditItem | null)) => {
    draftRef.current = typeof next === 'function' ? next(draftRef.current) : next;
    setDraftState(draftRef.current);
  };
  const [textAt, setTextAt] = useState<null | { x: number; y: number; editId?: string; initial?: string }>(null);
  const [signMenu, setSignMenu] = useState(false);
  const [signPad, setSignPad] = useState(false);
  const [pageMenu, setPageMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const measured = useRef(new Map<string, { w: number; h: number }>());
  // Fillable form (AcroForm): its fields, the values typed so far, and the values last saved.
  const [fields, setFields] = useState<FormField[]>([]);
  const [fills, setFills] = useState<Record<string, FieldValue>>({});
  const [savedFills, setSavedFills] = useState<Record<string, FieldValue>>({});
  const [activeField, setActiveField] = useState<string | null>(null);
  const [fieldList, setFieldList] = useState(false);
  const fillsChanged = fields.some((f) => fills[f.name] !== savedFills[f.name]);
  const dirty = undo.length > 0 || fillsChanged;

  // Open: page sizes, then render each page in the background.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await loadPdfPages(uri);
        if (!alive) return;
        setPages(list);
        const form = await loadFormFields(await new File(uri).bytes());
        if (!alive) return;
        if (form.length) {
          const init = Object.fromEntries(form.map((f) => [f.name, f.value]));
          setFields(form);
          setFills(init);
          setSavedFills(init);
          setMode('form');
          toast.show(`This PDF has ${form.length} fields to fill`);
        }
        for (let i = 0; i < list.length; i++) {
          const r = await renderPage(uri, i, 1400, 85).catch(() => null);
          if (!alive) return;
          if (r) setRenders((m) => ({ ...m, [i]: r.uri }));
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'This PDF could not be opened.');
      }
    })();
    return () => {
      alive = false;
    };
  }, [uri]);

  const page = pages?.[current];
  const shown = page ? shownSize(page) : { w: 1, h: 1 };
  // The page fitted into the space between the header and the tools.
  const pw = area.w && area.h ? Math.min(area.w - 24, (area.h - 16) * (shown.w / shown.h)) : 0;
  const ph = pw * (shown.h / shown.w);

  /** Replaces the pages, remembering the old ones for Undo. */
  const commit = useCallback(
    (next: PageModel[]) => {
      if (!pages) return;
      setUndo((u) => [...u.slice(-49), pages]);
      setRedo([]);
      setPages(next);
    },
    [pages],
  );
  const updateItems = (fn: (items: EditItem[]) => EditItem[]) => {
    if (!pages || !page) return;
    commit(pages.map((p, i) => (i === current ? { ...p, items: fn(p.items) } : p)));
  };
  const addItem = (it: EditItem) => {
    updateItems((items) => [...items, it]);
    if (it.kind === 'text' || it.kind === 'image') {
      setSelected(it.id);
      setMode('select');
    }
  };

  const addItemRef = useRef(addItem);
  addItemRef.current = addItem;

  const doUndo = () => {
    if (!undo.length || !pages) return;
    setRedo((r) => [...r, pages]);
    setPages(undo[undo.length - 1]);
    setUndo((u) => u.slice(0, -1));
    setSelected(null);
  };
  const doRedo = () => {
    if (!redo.length || !pages) return;
    setUndo((u) => [...u, pages]);
    setPages(redo[redo.length - 1]);
    setRedo((r) => r.slice(0, -1));
  };

  // Leaving with changes: ask first.
  const leave = useCallback(() => {
    if (!dirty) return goBackOr(router, '/(tabs)');
    Alert.alert('Discard your changes?', 'The edits you made to this PDF are not saved yet.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => goBackOr(router, '/(tabs)') },
    ]);
  }, [dirty, router]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => sub.remove();
  }, [leave]);

  // ---- Touches on the page -------------------------------------------------------------

  const frac = (x: number, y: number): Pt => ({ x: Math.max(0, Math.min(1, x / pw)), y: Math.max(0, Math.min(1, y / ph)) });
  const drag = useRef<{ start: Pt; last: Pt; moving: string | null } | null>(null);
  const sizeFor = (m: Mode) => (m === 'highlight' ? 0.03 : m === 'pen' ? 0.005 : 0.004);

  const hitTest = (p: Pt): string | null => {
    if (!page) return null;
    const pad = 0.02;
    for (let i = page.items.length - 1; i >= 0; i--) {
      const b = boxOf(page.items[i], measured.current);
      if (p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad) return page.items[i].id;
    }
    return null;
  };

  const onBegin = (x: number, y: number) => {
    if (mode === 'form') return;
    const p = frac(x, y);
    if (mode === 'select') {
      const hit = hitTest(p);
      setSelected(hit);
      drag.current = { start: p, last: p, moving: hit };
      return;
    }
    if (mode === 'text') return;
    drag.current = { start: p, last: p, moving: null };
    if (mode === 'pen' || mode === 'highlight') {
      setDraft({ id: newId(), kind: 'ink', points: [p], color: mode === 'highlight' ? hl : color, width: sizeFor(mode), opacity: mode === 'highlight' ? 0.4 : 1 });
    } else {
      const shape = mode === 'whiteout' ? 'rect' : mode;
      const fill = mode === 'whiteout' ? '#ffffff' : null;
      setDraft({ id: newId(), kind: 'shape', shape, a: p, b: p, color: mode === 'whiteout' ? '#ffffff' : color, width: sizeFor(mode), fill });
    }
  };
  const onMove = (x: number, y: number) => {
    if (mode === 'form') return;
    const d = drag.current;
    if (!d) return;
    const p = frac(x, y);
    if (mode === 'select') {
      if (!d.moving || !pages) return;
      const dx = p.x - d.last.x;
      const dy = p.y - d.last.y;
      d.last = p;
      // Moves live (without an undo step per frame); one step is recorded at the end.
      setPages((ps) => ps && ps.map((pg, i) => (i === current ? { ...pg, items: pg.items.map((it) => (it.id === d.moving ? moveItem(it, dx, dy) : it)) } : pg)));
      return;
    }
    d.last = p;
    setDraft((dr) => {
      if (!dr) return dr;
      if (dr.kind === 'ink') return { ...dr, points: [...dr.points, p] };
      if (dr.kind === 'shape') return { ...dr, b: p };
      return dr;
    });
  };
  const movedFrom = useRef<PageModel[] | null>(null);
  const onEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (mode === 'select') {
      if (d?.moving && movedFrom.current) {
        setUndo((u) => [...u.slice(-49), movedFrom.current!]);
        setRedo([]);
      }
      movedFrom.current = null;
      return;
    }
    const done = draftRef.current;
    if (done) {
      const tiny = done.kind === 'shape' && Math.abs(done.a.x - done.b.x) < 0.01 && Math.abs(done.a.y - done.b.y) < 0.01;
      if (!tiny && !(done.kind === 'ink' && done.points.length < 2)) addItemRef.current(done);
      setDraft(null);
    }
  };
  const onTap = (x: number, y: number) => {
    const p = frac(x, y);
    if (mode === 'form') {
      setActiveField(fieldAt(p));
      return;
    }
    if (mode === 'text') {
      setTextAt({ x: p.x, y: p.y });
      return;
    }
    if (mode === 'select') setSelected(hitTest(p));
  };

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .runOnJS(true)
      .minDistance(2)
      .onBegin((e) => {
        if (mode === 'select' && pages) movedFrom.current = pages;
        onBegin(e.x, e.y);
      })
      .onUpdate((e) => onMove(e.x, e.y))
      .onFinalize(() => onEnd());
    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd((e) => onTap(e.x, e.y));
    return Gesture.Exclusive(pan, tap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pages, current, pw, ph, color, hl, fields]);

  // ---- Form fields -----------------------------------------------------------------------

  const pageFields = page && page.source !== null && page.userRotation === 0 ? fields.filter((f) => f.page === page.source) : [];
  const fieldAt = (p: Pt): string | null => {
    const pad = 0.004;
    const hit = pageFields.find((f) => p.x >= f.box.x - pad && p.x <= f.box.x + f.box.w + pad && p.y >= f.box.y - pad && p.y <= f.box.y + f.box.h + pad && !f.readOnly);
    return hit?.name ?? null;
  };
  const active = fields.find((f) => f.name === activeField) ?? null;
  const editable = fields.filter((f) => !f.readOnly);
  const goField = (name: string) => {
    const f = fields.find((x) => x.name === name);
    if (!f || !pages) return;
    const i = pages.findIndex((p) => p.source === f.page);
    if (i >= 0 && i !== current) setCurrent(i);
    setActiveField(name);
  };
  const stepField = (dir: 1 | -1) => {
    const i = editable.findIndex((f) => f.name === activeField);
    const next = editable[(i + dir + editable.length) % editable.length];
    if (next) goField(next.name);
  };
  const setFill = (name: string, v: FieldValue) => setFills((m) => ({ ...m, [name]: v }));

  // ---- Tools ---------------------------------------------------------------------------

  const placeImage = (imgUri: string, w: number, h: number) => {
    const fw = 0.4;
    const fh = (fw * pw * (h / w)) / ph;
    addItem({ id: newId(), kind: 'image', uri: imgUri, x: 0.5 - fw / 2, y: 0.5 - fh / 2, w: fw, h: fh });
  };
  const placeSignature = (sig: SavedSignature) => {
    Image.getSize(
      sig.uri,
      (w, h) => {
        const fw = 0.32;
        const fh = (fw * pw * (h / w)) / ph;
        addItem({ id: newId(), kind: 'image', uri: sig.uri, x: 0.55, y: 0.8 - fh, w: fw, h: fh });
      },
      () => toast.show('Could not load the signature'),
    );
  };
  const pickTool = async (t: (typeof TOOLS)[number]['mode'] | 'form') => {
    setSelected(null);
    setActiveField(null);
    if (t === 'sign') {
      if (listSignatures().length) setSignMenu(true);
      else setSignPad(true);
      return;
    }
    if (t === 'image') {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      const a = r.canceled ? undefined : r.assets[0];
      if (a) placeImage(a.uri, a.width || 1, a.height || 1);
      return;
    }
    setMode(t);
  };

  const submitText = (text: string) => {
    const at = textAt;
    setTextAt(null);
    if (!at) return;
    if (unsupportedText(text)) {
      Alert.alert('Letters not supported yet', 'Text boxes can be saved in English and other Latin-script languages. Other scripts are coming in a later version.');
      return;
    }
    if (at.editId) {
      updateItems((items) => items.map((it) => (it.id === at.editId && it.kind === 'text' ? { ...it, text } : it)));
      return;
    }
    addItem({ id: newId(), kind: 'text', x: at.x, y: at.y, text, size: 0.028, color: color === '#ffffff' ? '#111111' : color });
  };

  const sel = page?.items.find((it) => it.id === selected) ?? null;
  const changeSel = (fn: (it: EditItem) => EditItem) => updateItems((items) => items.map((it) => (it.id === selected ? fn(it) : it)));

  // ---- Pages ---------------------------------------------------------------------------

  const pageActions = () => {
    if (!pages || !page) return [];
    const set = (next: PageModel[], to = current) => {
      commit(next);
      setCurrent(Math.max(0, Math.min(next.length - 1, to)));
      setSelected(null);
    };
    const swap = (a: number, b: number) => {
      const next = [...pages];
      [next[a], next[b]] = [next[b], next[a]];
      set(next, b);
    };
    return [
      { label: 'Rotate right', icon: 'rotate-right' as const, onPress: () => set(pages.map((p, i) => (i === current ? { ...p, userRotation: (p.userRotation + 90) % 360, items: [] } : p))) },
      ...(current > 0 ? [{ label: 'Move earlier', icon: 'arrow-upward' as const, onPress: () => swap(current, current - 1) }] : []),
      ...(current < pages.length - 1 ? [{ label: 'Move later', icon: 'arrow-downward' as const, onPress: () => swap(current, current + 1) }] : []),
      { label: 'Duplicate page', icon: 'content-copy' as const, onPress: () => set([...pages.slice(0, current + 1), { ...page, key: newId(), items: page.items.map((it) => ({ ...it, id: newId() })) }, ...pages.slice(current + 1)], current + 1) },
      { label: 'Insert blank page after', icon: 'note-add' as const, onPress: () => set([...pages.slice(0, current + 1), { key: newId(), source: null, width: shown.w, height: shown.h, baseRotation: 0, userRotation: 0, items: [] }, ...pages.slice(current + 1)], current + 1) },
      ...(pages.length > 1
        ? [{ label: 'Delete page', icon: 'delete-outline' as const, destructive: true, onPress: () => set(pages.filter((_, i) => i !== current), current) }]
        : []),
    ];
  };

  // ---- Save ----------------------------------------------------------------------------

  const writeCopy = async () => {
    if (!pages) return;
    setSaving(true);
    try {
      const out = await saveEditedPdf(uri, pages, baseName, fields.length ? { fills, render: renderFieldPng } : undefined);
      const kept = await keepFile(out.uri, `${baseName} (${fields.length ? 'filled' : 'edited'}).pdf`, { source: 'tool', origin: 'pdfEdit', move: true });
      setUndo([]);
      setRedo([]);
      setSavedFills(fills);
      Alert.alert('PDF saved', `"${kept.name}" is in Files.`, [
        { text: 'Done', style: 'cancel' },
        { text: 'Share', onPress: () => void shareFile(kept.uri, kept.name, 'application/pdf') },
        { text: 'Open', onPress: () => router.replace({ pathname: '/pdf-viewer', params: { uri: kept.uri, name: kept.name } }) },
      ]);
    } catch (e) {
      Alert.alert('Could not save the PDF', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };
  const writeOver = async () => {
    if (!pages || !keptId) return;
    setSaving(true);
    try {
      const out = await saveEditedPdf(uri, pages, baseName, fields.length ? { fills, render: renderFieldPng } : undefined);
      const target = new File(uri);
      target.write(await out.bytes());
      out.delete();
      await listKept();
      setUndo([]);
      setRedo([]);
      setSavedFills(fills);
      toast.show('Original PDF updated');
    } catch (e) {
      Alert.alert('Could not save the PDF', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };
  const save = () => {
    if (!dirty) return toast.show('No changes to save yet');
    if (keptId) {
      Alert.alert('Save PDF', 'Save your changes as a new copy, or replace the original file?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace original', onPress: () => void writeOver() },
        { text: 'Save as copy', onPress: () => void writeCopy() },
      ]);
    } else {
      Alert.alert('Save PDF', 'Your edited PDF will be saved as a new copy in Files. The original file is not changed.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save copy', onPress: () => void writeCopy() },
      ]);
    }
  };

  // ---- Drawing -------------------------------------------------------------------------

  const renderItem = (it: EditItem, ghost = false) => {
    const isSel = it.id === selected && !ghost;
    if (it.kind === 'ink') {
      const d = it.points.map((p, i) => `${i ? 'L' : 'M'}${(p.x * pw).toFixed(1)},${(p.y * ph).toFixed(1)}`).join(' ');
      return <Path key={it.id} d={d} stroke={it.color} strokeOpacity={it.opacity} strokeWidth={Math.max(1, it.width * pw)} strokeLinecap="round" strokeLinejoin="round" fill="none" />;
    }
    if (it.kind === 'shape') {
      const x1 = it.a.x * pw;
      const y1 = it.a.y * ph;
      const x2 = it.b.x * pw;
      const y2 = it.b.y * ph;
      const sw = Math.max(1, it.width * pw);
      if (it.shape === 'line') return <Line key={it.id} x1={x1} y1={y1} x2={x2} y2={y2} stroke={it.color} strokeWidth={sw} strokeLinecap="round" />;
      const x = Math.min(x1, x2);
      const y = Math.min(y1, y2);
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);
      if (it.shape === 'rect') {
        const white = it.fill === '#ffffff';
        return <Rect key={it.id} x={x} y={y} width={w} height={h} fill={it.fill ?? 'none'} stroke={white ? (ghost || isSel ? '#94a3b8' : 'none') : it.color} strokeDasharray={white ? '4 3' : undefined} strokeWidth={white ? 1 : sw} />;
      }
      return <Ellipse key={it.id} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} fill={it.fill ?? 'none'} stroke={it.color} strokeWidth={sw} />;
    }
    return null;
  };

  if (error) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8" style={{ paddingTop: insets.top }}>
        <Icon name="error-outline" size={40} className="text-error" />
        <Text className="mt-3 text-center font-inter-semibold text-[16px] text-on-surface">{error}</Text>
        <Pressable onPress={() => goBackOr(router, '/(tabs)')} className="mt-6 h-11 justify-center rounded-full bg-primary px-6">
          <Text className="font-inter-semibold text-[15px] text-on-primary">Go back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-surface-container-low" style={{ paddingTop: insets.top }}>
      {/* Header */}
      <View className="h-14 flex-row items-center bg-background px-2">
        <Pressable onPress={leave} accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container">
          <Icon name="arrow-back" size={22} className="text-on-surface" />
        </Pressable>
        <View className="flex-1 px-1">
          <Text className="font-inter-semibold text-[15.5px] text-on-surface" numberOfLines={1}>
            {baseName}
          </Text>
          <Text className="font-inter text-[12px] text-on-surface-variant">{pages ? `Page ${current + 1} of ${pages.length}` : 'Opening…'}</Text>
        </View>
        <Pressable onPress={doUndo} disabled={!undo.length} accessibilityLabel="Undo" hitSlop={4} className="h-11 w-11 items-center justify-center" style={{ opacity: undo.length ? 1 : 0.35 }}>
          <Icon name="undo" size={22} className="text-on-surface" />
        </Pressable>
        <Pressable onPress={doRedo} disabled={!redo.length} accessibilityLabel="Redo" hitSlop={4} className="h-11 w-11 items-center justify-center" style={{ opacity: redo.length ? 1 : 0.35 }}>
          <Icon name="redo" size={22} className="text-on-surface" />
        </Pressable>
        <Pressable onPress={save} disabled={saving} accessibilityRole="button" className="ml-1 h-10 flex-row items-center rounded-full bg-primary px-4 active:opacity-85">
          {saving ? <Spinner size={16} color="#ffffff" /> : <Icon name="save" size={18} dim={false} className="text-on-primary" />}
          <Text className="ml-1.5 font-inter-semibold text-[14px] text-on-primary">Save</Text>
        </Pressable>
      </View>

      {/* Page */}
      <View className="flex-1 items-center justify-center" onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {!pages || !page || !pw ? (
          <BrandLoader size={44} />
        ) : (
          <GestureDetector gesture={gesture}>
            <View collapsable={false} style={{ width: pw, height: ph, backgroundColor: '#ffffff', elevation: 4, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, overflow: 'hidden' }}>
              {page.source !== null ? (
                renders[page.source] ? (
                  (() => {
                    const turned = page.userRotation % 180 !== 0;
                    const iw = turned ? ph : pw;
                    const ih = turned ? pw : ph;
                    return (
                      <Image
                        source={{ uri: renders[page.source] }}
                        style={{ position: 'absolute', width: iw, height: ih, left: (pw - iw) / 2, top: (ph - ih) / 2, transform: [{ rotate: `${page.userRotation}deg` }] }}
                        resizeMode="stretch"
                      />
                    );
                  })()
                ) : (
                  <View className="flex-1 items-center justify-center">
                    <Spinner size={28} />
                  </View>
                )
              ) : null}

              <Svg width={pw} height={ph} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
                {page.items.map((it) => renderItem(it))}
                {draft ? renderItem(draft, true) : null}
              </Svg>

              {page.items.map((it) =>
                it.kind === 'image' ? (
                  <Image
                    key={it.id}
                    source={{ uri: it.uri }}
                    style={{ position: 'absolute', left: it.x * pw, top: it.y * ph, width: it.w * pw, height: it.h * ph }}
                    resizeMode="contain"
                  />
                ) : it.kind === 'text' ? (
                  <Text
                    key={it.id}
                    pointerEvents="none"
                    onLayout={(e) => measured.current.set(it.id, { w: e.nativeEvent.layout.width / pw, h: e.nativeEvent.layout.height / ph })}
                    style={{ position: 'absolute', left: it.x * pw, top: it.y * ph, fontSize: it.size * pw, lineHeight: it.size * pw * 1.25, color: it.color, fontFamily: 'Helvetica' }}
                  >
                    {it.text}
                  </Text>
                ) : null,
              )}

              {/* Selection outline */}
              {sel
                ? (() => {
                    const b = boxOf(sel, measured.current);
                    return (
                      <View
                        pointerEvents="none"
                        style={{ position: 'absolute', left: b.x * pw - 6, top: b.y * ph - 6, width: b.w * pw + 12, height: b.h * ph + 12, borderWidth: 1.5, borderColor: '#2563eb', borderStyle: 'dashed', borderRadius: 6 }}
                      />
                    );
                  })()
                : null}

              {/* Form fields */}
              {mode === 'form'
                ? pageFields.map((f) => {
                    const on = f.name === activeField;
                    const v = fills[f.name];
                    const hBox = f.box.h * ph;
                    return (
                      <View
                        key={f.name}
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: f.box.x * pw,
                          top: f.box.y * ph,
                          width: f.box.w * pw,
                          height: hBox,
                          borderWidth: on ? 2 : 1,
                          borderColor: on ? '#2563eb' : 'rgba(37,99,235,0.45)',
                          backgroundColor: on ? 'rgba(37,99,235,0.14)' : f.readOnly ? 'transparent' : 'rgba(37,99,235,0.06)',
                          justifyContent: 'center',
                          paddingHorizontal: 2,
                        }}
                      >
                        {f.kind === 'check' ? (
                          v ? <Icon name="check" size={Math.max(8, hBox * 0.8)} dim={false} className="text-[#111111]" /> : null
                        ) : v ? (
                          <Text
                            numberOfLines={f.multiline ? 2 : 1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.5}
                            style={{
                              fontSize: Math.max(6, Math.min(14, hBox * (f.multiline ? 0.42 : 0.62))),
                              color: '#111111',
                              textAlign: f.align === 1 ? 'center' : f.align === 2 || isRtlText(String(v)) ? 'right' : 'left',
                              writingDirection: isRtlText(String(v)) ? 'rtl' : 'ltr',
                            }}
                          >
                            {String(v)}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })
                : null}
            </View>
          </GestureDetector>
        )}
      </View>

      {/* Bottom: hint or selection actions, options, tools, pages */}
      <View className="bg-background" style={{ paddingBottom: insets.bottom + 6 }}>
        {mode === 'form' ? (
          <FormBar
            field={active}
            value={active ? fills[active.name] : ''}
            count={editable.length}
            index={active ? editable.findIndex((f) => f.name === active.name) : -1}
            onChange={(v) => active && setFill(active.name, v)}
            onPrev={() => stepField(-1)}
            onNext={() => stepField(1)}
            onDone={() => setActiveField(null)}
            onStart={() => editable[0] && goField(editable[0].name)}
            onList={() => setFieldList(true)}
          />
        ) : sel ? (
          <View className="flex-row items-center justify-between border-b border-outline-variant px-3 py-2">
            <Text className="font-inter-semibold text-[13px] text-on-surface-variant">
              {sel.kind === 'text' ? 'Text' : sel.kind === 'image' ? 'Picture' : sel.kind === 'ink' ? 'Drawing' : 'Shape'} selected
            </Text>
            <View className="flex-row" style={{ gap: 6 }}>
              {sel.kind === 'text' ? <SmallBtn icon="edit" label="Edit" onPress={() => setTextAt({ x: sel.x, y: sel.y, editId: sel.id, initial: sel.text })} /> : null}
              <SmallBtn icon="remove" label="Smaller" onPress={() => changeSel((it) => scaleItem(it, 0.85))} />
              <SmallBtn icon="add" label="Bigger" onPress={() => changeSel((it) => scaleItem(it, 1.18))} />
              <SmallBtn
                icon="delete-outline"
                label="Delete"
                danger
                onPress={() => {
                  updateItems((items) => items.filter((it) => it.id !== selected));
                  setSelected(null);
                }}
              />
            </View>
          </View>
        ) : (
          <Text className="px-4 pt-2 text-center font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
            {HINT[mode]}
          </Text>
        )}

        {/* Colours */}
        <View className="flex-row items-center justify-center px-3 pt-2" style={{ gap: 10, display: mode === 'form' ? 'none' : 'flex' }}>
          {(mode === 'highlight' ? HIGHLIGHTS : COLORS).map((c) => {
            const on = mode === 'highlight' ? hl === c : color === c;
            return (
              <Pressable
                key={c}
                onPress={() => {
                  if (mode === 'highlight') setHl(c);
                  else setColor(c);
                  if (sel && sel.kind !== 'image') changeSel((it) => ({ ...it, color: c }) as EditItem);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Colour ${c}`}
                className="items-center justify-center rounded-full"
                style={{ width: 30, height: 30, borderWidth: on ? 2 : 1, borderColor: on ? '#2563eb' : isDark ? '#3a3a3a' : '#d4d4d8' }}
              >
                <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: c }} />
              </Pressable>
            );
          })}
        </View>

        {/* Tools */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 8, gap: 2 }}>
          {(fields.length ? [FORM_TOOL, ...TOOLS] : TOOLS).map((t) => {
            const on = t.mode === mode;
            return (
              <Pressable key={t.mode} onPress={() => void pickTool(t.mode)} accessibilityRole="button" accessibilityState={{ selected: on }} className="w-[68px] items-center rounded-xl py-1.5 active:opacity-70" style={{ backgroundColor: on ? 'rgba(37,99,235,0.12)' : undefined }}>
                <Icon name={t.icon} size={22} dim={false} className={on ? 'text-primary' : 'text-on-surface'} />
                <Text className={`mt-0.5 font-inter-medium text-[11px] ${on ? 'text-primary' : 'text-on-surface-variant'}`}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Pages */}
        {pages ? (
          <View className="flex-row items-center px-2 pt-2">
            <Pressable onPress={() => setPageMenu(true)} accessibilityRole="button" className="mr-2 h-[58px] w-[58px] items-center justify-center rounded-xl bg-surface-container active:opacity-80">
              <Icon name="auto-stories" size={20} className="text-on-surface" />
              <Text className="mt-0.5 font-inter-semibold text-[10.5px] text-on-surface">Pages</Text>
            </Pressable>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {pages.map((p, i) => {
                const s = shownSize(p);
                const th = 58;
                const tw = Math.max(30, th * (s.w / s.h));
                return (
                  <Pressable
                    key={p.key}
                    onPress={() => {
                      setCurrent(i);
                      setSelected(null);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Page ${i + 1}`}
                    className="items-center justify-center overflow-hidden rounded-md bg-[#ffffff]"
                    style={{ width: tw, height: th, borderWidth: i === current ? 2 : 1, borderColor: i === current ? '#2563eb' : isDark ? '#333' : '#d4d4d8' }}
                  >
                    {p.source !== null && renders[p.source] ? (
                      <Image source={{ uri: renders[p.source] }} style={{ width: tw, height: th, transform: [{ rotate: `${p.userRotation}deg` }] }} resizeMode="contain" />
                    ) : null}
                    <View className="absolute bottom-0.5 right-0.5 rounded px-1" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
                      <Text className="font-inter-bold text-[9px] text-[#ffffff]">{i + 1}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </View>

      <Modal visible={fieldList} animationType="slide" onRequestClose={() => setFieldList(false)}>
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
          <View className="h-14 flex-row items-center border-b border-outline-variant px-2">
            <Pressable onPress={() => setFieldList(false)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={6} className="h-11 w-11 items-center justify-center rounded-full active:bg-surface-container">
              <Icon name="close" size={22} className="text-on-surface" />
            </Pressable>
            <View className="flex-1 px-1">
              <Text className="font-inter-semibold text-[15.5px] text-on-surface">All fields</Text>
              <Text className="font-inter text-[12px] text-on-surface-variant">{editable.length} fields, in the form's order</Text>
            </View>
            <Pressable onPress={() => setFieldList(false)} accessibilityRole="button" className="mr-1 h-10 justify-center rounded-full bg-primary px-4 active:opacity-85">
              <Text className="font-inter-semibold text-[14px] text-on-primary">Done</Text>
            </Pressable>
          </View>
          <FlatList
            data={editable}
            keyExtractor={(f) => f.name}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 14, paddingBottom: insets.bottom + 40 }}
            initialNumToRender={20}
            renderItem={({ item: f }) => (
              <View className="mb-3">
                <Text className="mb-1 font-inter-semibold text-[12.5px] text-on-surface-variant">{f.label}</Text>
                <FieldInput field={f} value={fills[f.name]} onChange={(v) => setFill(f.name, v)} />
              </View>
            )}
          />
        </View>
      </Modal>

      <TextPrompt
        visible={!!textAt}
        title={textAt?.editId ? 'Edit text' : 'Add text'}
        initial={textAt?.initial ?? ''}
        placeholder="Type your text"
        action={textAt?.editId ? 'Save' : 'Add'}
        onCancel={() => setTextAt(null)}
        onSubmit={submitText}
      />

      <MenuSheet
        visible={signMenu}
        title="Sign"
        onClose={() => setSignMenu(false)}
        actions={[
          ...listSignatures()
            .slice(0, 3)
            .map((s, i) => ({ label: i === 0 ? 'Use my last signature' : `Use signature ${i + 1}`, icon: 'draw' as const, onPress: () => placeSignature(s) })),
          { label: 'Draw a new signature', icon: 'gesture' as const, onPress: () => setSignPad(true) },
        ]}
      />
      <SignaturePad
        visible={signPad}
        onCancel={() => setSignPad(false)}
        onSaved={(s) => {
          setSignPad(false);
          placeSignature(s);
        }}
      />
      <MenuSheet visible={pageMenu} title={`Page ${current + 1}`} subtitle="Rotating a page clears the edits on it" onClose={() => setPageMenu(false)} actions={pageActions()} />
    </View>
  );
}

function SmallBtn({ icon, label, onPress, danger }: { icon: React.ComponentProps<typeof Icon>['name']; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="h-9 flex-row items-center rounded-full bg-surface-container px-3 active:opacity-80">
      <Icon name={icon} size={17} dim={false} className={danger ? 'text-error' : 'text-on-surface'} />
      <Text className={`ml-1 font-inter-semibold text-[12.5px] ${danger ? 'text-error' : 'text-on-surface'}`}>{label}</Text>
    </Pressable>
  );
}

/** Typing area for one form field: text (Urdu-aware), a check box, or a choice list. */
function FieldInput({ field, value, onChange, autoFocus, onSubmit }: { field: FormField; value: FieldValue | undefined; onChange: (v: FieldValue) => void; autoFocus?: boolean; onSubmit?: () => void }) {
  if (field.kind === 'check') {
    const on = !!value;
    return (
      <Pressable onPress={() => onChange(!on)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} className="h-11 flex-row items-center rounded-xl bg-surface-container px-3 active:opacity-80">
        <Icon name={on ? 'check-box' : 'check-box-outline-blank'} size={22} dim={false} className={on ? 'text-primary' : 'text-on-surface-variant'} />
        <Text className="ml-2 font-inter-medium text-[14px] text-on-surface">{on ? 'Checked' : 'Not checked'}</Text>
      </Pressable>
    );
  }
  if (field.kind === 'choice' && field.options?.length) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {field.options.map((o) => {
          const on = value === o;
          return (
            <Pressable key={o} onPress={() => onChange(on ? '' : o)} className="h-10 justify-center rounded-full px-4" style={{ backgroundColor: on ? '#2563eb' : 'rgba(127,127,127,0.14)' }}>
              <Text className="font-inter-semibold text-[13.5px]" style={{ color: on ? '#ffffff' : undefined }}>{o}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    );
  }
  const text = typeof value === 'string' ? value : '';
  const rtl = isRtlText(text);
  return (
    <TextInput
      value={text}
      onChangeText={onChange}
      autoFocus={autoFocus}
      multiline={field.multiline}
      maxLength={field.maxLength}
      returnKeyType={field.multiline ? 'default' : 'next'}
      blurOnSubmit={!field.multiline ? false : undefined}
      onSubmitEditing={field.multiline ? undefined : onSubmit}
      placeholder={field.label}
      placeholderTextColor="#9aa3af"
      className="rounded-xl bg-surface-container px-3 font-inter text-[15px] text-on-surface"
      style={{ minHeight: 44, maxHeight: 110, paddingVertical: 10, textAlign: rtl ? 'right' : 'left', writingDirection: rtl ? 'rtl' : 'ltr' }}
    />
  );
}

/** The bar under the page while filling a form: the chosen field's label, its input, and Previous/Next. */
function FormBar(p: {
  field: FormField | null;
  value: FieldValue | undefined;
  count: number;
  index: number;
  onChange: (v: FieldValue) => void;
  onPrev: () => void;
  onNext: () => void;
  onDone: () => void;
  onStart: () => void;
  onList: () => void;
}) {
  if (!p.field) {
    return (
      <View className="flex-row items-center justify-between border-b border-outline-variant px-3 py-2">
        <Text className="flex-1 font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
          Tap a blue box to fill it, or start from the first field
        </Text>
        <View className="flex-row" style={{ gap: 6 }}>
          <SmallBtn icon="list" label="All fields" onPress={p.onList} />
          <SmallBtn icon="play-arrow" label="Start" onPress={p.onStart} />
        </View>
      </View>
    );
  }
  return (
    <View className="border-b border-outline-variant px-3 pb-2 pt-2">
      <View className="mb-1.5 flex-row items-center">
        <Text className="flex-1 font-inter-semibold text-[13px] text-on-surface" numberOfLines={1}>
          {p.field.label}
        </Text>
        <Text className="font-inter text-[12px] text-on-surface-variant">
          {p.index + 1} of {p.count}
        </Text>
      </View>
      <FieldInput key={p.field.name} field={p.field} value={p.value} onChange={p.onChange} autoFocus={p.field.kind === 'text'} onSubmit={p.onNext} />
      <View className="mt-2 flex-row items-center justify-between">
        <SmallBtn icon="list" label="All fields" onPress={p.onList} />
        <View className="flex-row" style={{ gap: 6 }}>
          <SmallBtn icon="chevron-left" label="Previous" onPress={p.onPrev} />
          <SmallBtn icon="chevron-right" label="Next" onPress={p.onNext} />
          <SmallBtn icon="check" label="Done" onPress={p.onDone} />
        </View>
      </View>
    </View>
  );
}
