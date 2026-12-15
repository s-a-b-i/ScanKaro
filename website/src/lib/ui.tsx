// Shared UI for every screen and tool. Styles: src/app/app.css.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { download, share } from './download';
import { EXT_BUILD } from './build';
import { addFile, formatSize, getFile, kindOf, listFiles, type StoredFile } from './store';
import { go, useRoute } from './router';
import { BrandLoader } from './loaders';
import { FileThumb, PreviewModal } from './preview';

export const Icon = ({ name, className = '' }: { name: string; className?: string }) => (
  <span className={`ms ${className}`} aria-hidden="true">
    {name}
  </span>
);

/** A file handed to a tool: from the device, from Files, or made by another step. */
export type PickedFile = { name: string; blob: Blob; id?: string };

// ---------------------------------------------------------------- toast
let toastFn: ((msg: string) => void) | null = null;
export function toast(msg: string) {
  toastFn?.(msg);
}
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<number>(0);
  useEffect(() => {
    toastFn = (m) => {
      setMsg(m);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setMsg(null), 2600);
    };
    return () => {
      toastFn = null;
    };
  }, []);
  return msg ? (
    <div className="toast" role="status">
      {msg}
    </div>
  ) : null;
}

// ---------------------------------------------------------------- busy / errors
/** run(fn) shows a spinner while fn runs and catches errors into `error`. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null); // 0..1 or null
  const [label, setLabel] = useState<string>('');
  const run = useCallback(async <T,>(fn: () => Promise<T>, working = 'Working…'): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    setProgress(null);
    setLabel(working);
    try {
      return await fn();
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, []);
  return { busy, error, setError, progress, setProgress, label, setLabel, run };
}

export function Busy({ task }: { task: ReturnType<typeof useTask> }) {
  if (task.error)
    return (
      <div className="note error">
        <Icon name="error" /> {task.error}
      </div>
    );
  if (!task.busy) return null;
  return (
    <div className="busy">
      <BrandLoader size={26} />
      <span>{task.label}</span>
      {task.progress != null ? (
        <div className="bar">
          <i style={{ width: `${Math.round(task.progress * 100)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- basic controls
export function Button({
  children,
  onClick,
  icon,
  kind = 'primary',
  disabled,
  type = 'button',
  small,
}: {
  children?: ReactNode;
  onClick?: () => void;
  icon?: string;
  kind?: 'primary' | 'ghost' | 'danger' | 'soft';
  disabled?: boolean;
  type?: 'button' | 'submit';
  small?: boolean;
}) {
  return (
    <button type={type} className={`abtn ${kind}${small ? ' small' : ''}`} onClick={onClick} disabled={disabled}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <small className="field-hint">{hint}</small> : null}
    </label>
  );
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; icon?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.icon ? <Icon name={o.icon} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Range({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix = '',
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  suffix?: string;
}) {
  return (
    <label className="field">
      <span className="field-label">
        {label} <b>{value}{suffix}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Panel({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <section className="panel">
      {title ? <h3 className="panel-title">{title}</h3> : null}
      {children}
    </section>
  );
}

export function Note({ children, icon = 'info' }: { children: ReactNode; icon?: string }) {
  return (
    <div className="note">
      <Icon name={icon} /> <span>{children}</span>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- picking files
function matches(accept: string, f: { type: string; name: string }) {
  if (!accept || accept === '*') return true;
  return accept.split(',').some((a) => {
    const t = a.trim().toLowerCase();
    if (t.startsWith('.')) return f.name.toLowerCase().endsWith(t);
    if (t.endsWith('/*')) return f.type.startsWith(t.slice(0, -1));
    return f.type === t;
  });
}

/**
 * Drop zone + "Choose from device" + "From Files". `accept` is like an <input accept>,
 * e.g. "application/pdf" or "image/*" or ".docx".
 */
export function FilePicker({
  accept = '*',
  multiple = false,
  onPick,
  label,
  hint,
  compact,
}: {
  accept?: string;
  multiple?: boolean;
  onPick: (files: PickedFile[]) => void;
  label?: string;
  hint?: string;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [fromFiles, setFromFiles] = useState(false);

  const take = (list: FileList | File[]) => {
    const files = Array.from(list).filter((f) => matches(accept, f));
    if (!files.length) return toast('That file type does not fit this tool');
    onPick((multiple ? files : files.slice(0, 1)).map((f) => ({ name: f.name, blob: f })));
  };

  return (
    <>
      <div
        className={`drop${over ? ' over' : ''}${compact ? ' compact' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files);
        }}
      >
        {!compact ? <Icon name="upload_file" className="drop-icon" /> : null}
        <strong>{label ?? (multiple ? 'Choose files' : 'Choose a file')}</strong>
        {!compact ? <span className="muted">{hint ?? 'Drop here, or pick one of these'}</span> : null}
        <div className="drop-actions">
          <Button icon="folder_open" onClick={() => input.current?.click()}>
            From device
          </Button>
          {EXT_BUILD ? null : (
            <Button icon="folder" kind="ghost" onClick={() => setFromFiles(true)}>
              From Files
            </Button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          hidden
          accept={accept === '*' ? undefined : accept}
          multiple={multiple}
          onChange={(e) => {
            if (e.target.files) take(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {fromFiles && !EXT_BUILD ? (
        <StoredFilePicker
          accept={accept}
          multiple={multiple}
          onClose={() => setFromFiles(false)}
          onPick={(files) => {
            setFromFiles(false);
            onPick(files);
          }}
        />
      ) : null}
    </>
  );
}

function StoredFilePicker({
  accept,
  multiple,
  onClose,
  onPick,
}: {
  accept: string;
  multiple: boolean;
  onClose: () => void;
  onPick: (f: PickedFile[]) => void;
}) {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  useEffect(() => {
    void listFiles().then((all) => setFiles(all.filter((f) => matches(accept, f))));
  }, [accept]);
  const finish = async (ids: string[]) => {
    const out: PickedFile[] = [];
    for (const id of ids) {
      const f = await getFile(id);
      if (f) out.push({ name: f.name, blob: f.blob, id: f.id });
    }
    onPick(out);
  };
  return (
    <Modal title="Choose from Files" onClose={onClose}>
      {!files ? (
        <p className="muted">Loading…</p>
      ) : !files.length ? (
        <p className="muted">No files of this kind in Files yet.</p>
      ) : (
        <div className="pick-list">
          {files.map((f) => {
            const on = chosen.includes(f.id);
            return (
              <button
                key={f.id}
                className={`pick-row${on ? ' on' : ''}`}
                onClick={() =>
                  multiple ? setChosen((c) => (on ? c.filter((x) => x !== f.id) : [...c, f.id])) : void finish([f.id])
                }
              >
                <FileIcon kind={f.kind} />
                <span className="pick-name">{f.name}</span>
                <small className="muted">{formatSize(f.size)}</small>
                {multiple ? <Icon name={on ? 'check_box' : 'check_box_outline_blank'} /> : null}
              </button>
            );
          })}
        </div>
      )}
      {multiple ? (
        <div className="modal-foot">
          <Button disabled={!chosen.length} onClick={() => void finish(chosen)}>
            Use {chosen.length || ''} file{chosen.length === 1 ? '' : 's'}
          </Button>
        </div>
      ) : null}
    </Modal>
  );
}

/** Files passed in the route (#/tool/x?file=a,b), e.g. from Files' "Open with". */
export function useInitialFiles(): PickedFile[] | null {
  const route = useRoute();
  const ids = route.query.get('file');
  const [files, setFiles] = useState<PickedFile[] | null>(null);
  useEffect(() => {
    if (!ids) return setFiles(null);
    void (async () => {
      const out: PickedFile[] = [];
      for (const id of ids.split(',')) {
        const f = await getFile(id);
        if (f) out.push({ name: f.name, blob: f.blob, id: f.id });
      }
      setFiles(out);
    })();
  }, [ids]);
  return files;
}

// ---------------------------------------------------------------- results
const KIND_ICON: Record<string, [string, string]> = {
  pdf: ['picture_as_pdf', '#e11d48'],
  image: ['image', '#16a34a'],
  audio: ['music_note', '#0d9488'],
  video: ['movie', '#9333ea'],
  doc: ['description', '#2563eb'],
  other: ['draft', '#64748b'],
};
export function FileIcon({ kind }: { kind: string }) {
  const [icon, color] = KIND_ICON[kind] ?? KIND_ICON.other;
  return (
    <span className="file-icon" style={{ background: `${color}1f`, color }}>
      <Icon name={icon} />
    </span>
  );
}

/**
 * Shows finished files. Each is saved to Files once (unless save={false}), with buttons to
 * download, share and open it.
 */
export function Result({
  files,
  source,
  save = true,
  title = 'Done',
}: {
  files: PickedFile[];
  source: string;
  save?: boolean;
  title?: string;
}) {
  const [saved, setSaved] = useState<Record<number, string>>({});
  const did = useRef(false);
  useEffect(() => {
    if (did.current || !files.length) return;
    // The extension has no Files library: finished files go straight to the Downloads folder.
    if (EXT_BUILD) {
      did.current = true;
      files.forEach((f, i) => setTimeout(() => download(f.blob, f.name), i * 300));
      return;
    }
    if (!save) return;
    did.current = true;
    void (async () => {
      const ids: Record<number, string> = {};
      for (const [i, f] of files.entries()) ids[i] = (await addFile(f.blob, f.name, { source })).id;
      setSaved(ids);
    })();
  }, [files, save, source]);

  return (
    <section className="result">
      <div className="result-head">
        <Icon name="check_circle" />
        <strong>{title}</strong>
        {EXT_BUILD ? <span className="muted">Saved to Downloads</span> : save ? <span className="muted">Saved to Files</span> : null}
      </div>
      {files.length > 1 ? (
        <div className="result-all">
          <Button small kind="ghost" icon="download" onClick={() => files.forEach((f, i) => setTimeout(() => download(f.blob, f.name), i * 250))}>
            Download all ({files.length})
          </Button>
        </div>
      ) : null}
      {files.map((f, i) => (
        <ResultRow key={i} file={f} savedId={saved[i]} />
      ))}
    </section>
  );
}

function ResultRow({ file, savedId }: { file: PickedFile; savedId?: string }) {
  const [preview, setPreview] = useState(false);
  return (
    <div className="result-row">
      <FileThumb blob={file.blob} name={file.name} size={56} onClick={() => setPreview(true)} />
      {preview ? <PreviewModal blob={file.blob} name={file.name} onClose={() => setPreview(false)} /> : null}
      <div className="result-name">
        <strong>{file.name}</strong>
        <small className="muted">{formatSize(file.blob.size)}</small>
      </div>
      <div className="result-actions">
        <Button small kind="ghost" icon="visibility" onClick={() => setPreview(true)}>
          Preview
        </Button>
        <Button small kind="ghost" icon="share" onClick={() => void share(file.blob, file.name)}>
          Share
        </Button>
        <Button small icon="download" onClick={() => download(file.blob, file.name)}>
          Download
        </Button>
        {savedId && !EXT_BUILD ? (
          <button className="icon-btn" title="Show in Files" onClick={() => go(`/files?show=${savedId}`)}>
            <Icon name="folder_open" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Thumbnails list of picked files with remove / reorder, used by multi-file tools. */
export function FileList({
  files,
  onChange,
  reorder,
}: {
  files: PickedFile[];
  onChange: (f: PickedFile[]) => void;
  reorder?: boolean;
}) {
  const [preview, setPreview] = useState<PickedFile | null>(null);
  const move = (i: number, d: number) => {
    const next = [...files];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  return (
    <div className="flist">
      {preview ? <PreviewModal blob={preview.blob} name={preview.name} onClose={() => setPreview(null)} /> : null}
      {files.map((f, i) => (
        <div key={i + f.name} className="flist-row">
          <FileThumb blob={f.blob} name={f.name} size={46} onClick={() => setPreview(f)} />
          <span className="pick-name">{f.name}</span>
          <small className="muted">{formatSize(f.blob.size)}</small>
          {reorder ? (
            <>
              <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                <Icon name="keyboard_arrow_up" />
              </button>
              <button className="icon-btn" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                <Icon name="keyboard_arrow_down" />
              </button>
            </>
          ) : null}
          <button className="icon-btn" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label="Remove">
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>
  );
}
