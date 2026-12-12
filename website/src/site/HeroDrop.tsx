// Home hero drop area: drop or choose any file, see a real preview, and pick from the tools that fit it.
// The file is kept in My files and opened in the chosen tool straight away.
import { useRef, useState } from 'react';
import { OPEN_WITH, sectionOf, toolByKey, type Tool } from '../data';
import { FileThumb } from '../lib/preview';
import { openTool } from '../lib/router';
import { addFile, formatSize, kindOf, type FileKind } from '../lib/store';
import { Icon } from '../lib/ui';

type Dropped = { file: File; kind: FileKind };

const KIND_NAME: Record<FileKind, string> = { pdf: 'PDF', image: 'Photo', audio: 'Audio', video: 'Video', doc: 'Document', other: 'File' };

function suggestions(items: Dropped[]): Tool[] {
  const kind = items[0].kind;
  const many = items.length > 1 && items.every((d) => d.kind === kind);
  let keys = [...(OPEN_WITH[kind] ?? [])];
  if (many && kind === 'pdf') keys = ['mergePdfs', ...keys.filter((k) => k !== 'mergePdfs')];
  if (many && kind === 'image') keys = ['imagesToPdf', ...keys.filter((k) => k !== 'imagesToPdf')];
  if (many && kind === 'video') keys = ['joinVideos', ...keys.filter((k) => k !== 'joinVideos')];
  if (many && kind === 'audio') keys = ['joinAudio', ...keys.filter((k) => k !== 'joinAudio')];
  if (kind === 'image' && !many) keys = ['scanToPdf', ...keys];
  return keys.map(toolByKey).filter(Boolean).slice(0, 8) as Tool[];
}

export default function HeroDrop() {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [items, setItems] = useState<Dropped[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const take = (list: FileList | null) => {
    const files = Array.from(list ?? []).slice(0, 20);
    if (files.length) setItems(files.map((f) => ({ file: f, kind: kindOf(f.type, f.name) })));
  };

  const open = async (key: string) => {
    if (!items) return;
    setOpening(key);
    const ids: string[] = [];
    for (const d of items) ids.push((await addFile(d.file, d.file.name, { source: 'Added' })).id);
    openTool(key, ids);
  };

  if (items) {
    const tools = suggestions(items);
    const first = items[0];
    return (
      <div className="hdrop picked">
        <div className="hdrop-file">
          <FileThumb blob={first.file} name={first.file.name} size={64} />
          <div style={{ minWidth: 0 }}>
            <strong className="hdrop-name">{items.length > 1 ? `${items.length} files` : first.file.name}</strong>
            <small className="muted">
              {KIND_NAME[first.kind]}
              <span style={{ marginLeft: 10 }}>{formatSize(items.reduce((s, d) => s + d.file.size, 0))}</span>
            </small>
          </div>
          <button className="icon-btn" onClick={() => setItems(null)} aria-label="Choose another file" title="Choose another file">
            <Icon name="close" />
          </button>
        </div>
        {tools.length ? (
          <>
            <p className="hdrop-ask">What do you want to do with it?</p>
            <div className="hdrop-tools">
              {tools.map((t) => (
                <button key={t.key} className="hdrop-tool" disabled={!!opening} onClick={() => void open(t.key)}>
                  <Icon name={t.icon} className="hdrop-ticon" />
                  <span style={{ color: opening === t.key ? 'var(--primary)' : undefined }}>{opening === t.key ? 'Opening…' : t.label}</span>
                </button>
              ))}
            </div>
            <a className="hdrop-more" href={`#/tools/${sectionOf(tools[0].section)?.key ?? ''}`}>
              More {KIND_NAME[first.kind].toLowerCase()} tools
            </a>
          </>
        ) : (
          <p className="hdrop-ask">No tool works with this file type yet. Try a PDF, photo, video, audio or Office file.</p>
        )}
      </div>
    );
  }

  return (
    <div
      className={`hdrop${over ? ' over' : ''}`}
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
      <div className="hdrop-stack" aria-hidden="true">
        <span className="hdrop-doc d1">
          <Icon name="picture_as_pdf" />
        </span>
        <span className="hdrop-doc d2">
          <Icon name="image" />
        </span>
        <span className="hdrop-doc d3">
          <Icon name="movie" />
        </span>
      </div>
      <strong className="hdrop-title">Drop any file here</strong>
      <span className="muted">We’ll show you what you can do with it</span>
      <button className="btn btn-primary" onClick={() => input.current?.click()}>
        <Icon name="upload_file" /> Choose a file
      </button>
      <small className="hdrop-types">PDF, Word, Excel, PowerPoint, JPG, PNG, WebP, MP4, MP3 and more</small>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
