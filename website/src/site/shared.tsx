// Pieces used by more than one tab.
import { useEffect, useState } from 'react';
import { sectionOf, type Tool } from '../data';
import { onFilesChanged, listFiles, getBlob, formatDate, formatSize, type StoredFile } from '../lib/store';
import { Icon, FileIcon } from '../lib/ui';

export function useFiles(opts: { trashed?: boolean; locked?: boolean } = {}): [StoredFile[] | null, () => void] {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const key = `${!!opts.trashed}${!!opts.locked}`;
  const load = () => void listFiles(opts).then(setFiles);
  useEffect(() => {
    load();
    return onFilesChanged(load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [files, load];
}

const thumbCache = new Map<string, string>();

/** Image / PDF first-page thumbnail for a saved file, cached for the session. */
export function Thumb({ file }: { file: StoredFile }) {
  const cacheKey = `${file.id}:${file.updated}`;
  const [src, setSrc] = useState<string | null>(thumbCache.get(cacheKey) ?? null);
  useEffect(() => {
    if (src || (file.kind !== 'image' && file.kind !== 'pdf')) return;
    let alive = true;
    void (async () => {
      try {
        const blob = await getBlob(file.id);
        let url: string;
        if (file.kind === 'pdf') url = await (await import('../lib/pdf')).pdfThumb(blob, 120);
        else {
          const bmp = await createImageBitmap(blob);
          const s = 120 / Math.max(bmp.width, bmp.height);
          const c = document.createElement('canvas');
          c.width = Math.max(1, bmp.width * s);
          c.height = Math.max(1, bmp.height * s);
          c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
          url = c.toDataURL('image/jpeg', 0.75);
        }
        thumbCache.set(cacheKey, url);
        if (alive) setSrc(url);
      } catch {
        /* keep the icon */
      }
    })();
    return () => {
      alive = false;
    };
  }, [cacheKey, file.id, file.kind, src]);
  return src ? <img className="frow-thumb" src={src} alt="" /> : <FileIcon kind={file.kind} />;
}

const TAG: Record<string, string> = { pdf: '#e11d48', image: '#16a34a', audio: '#0d9488', video: '#9333ea', doc: '#2563eb', other: '#64748b' };

export function FileRow({
  file,
  onClick,
  onMenu,
  highlight,
  selected,
  trailing,
}: {
  file: StoredFile;
  onClick: () => void;
  onMenu?: () => void;
  highlight?: boolean;
  selected?: boolean;
  trailing?: React.ReactNode;
}) {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.slice(0, 4) : file.kind;
  return (
    <div
      className={`frow${highlight ? ' hl' : ''}${selected ? ' sel' : ''}`}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => e.key === 'Enter' && onClick()}
    >
      <Thumb file={file} />
      <div className="frow-main">
        <strong>{file.name}</strong>
        <small>
          <span className="tag" style={{ background: `${TAG[file.kind]}1f`, color: TAG[file.kind] }}>
            {ext}
          </span>
          {formatSize(file.size)} · {formatDate(file.updated)}
          {file.folder ? ` · ${file.folder}` : ''}
        </small>
      </div>
      {file.favorite ? <Icon name="star" className="star-on" /> : null}
      {trailing}
      {onMenu ? (
        <button
          className="icon-btn"
          aria-label="More"
          onClick={(e) => {
            e.stopPropagation();
            onMenu();
          }}
        >
          <Icon name="more_vert" />
        </button>
      ) : null}
    </div>
  );
}

/** Coloured square with the category's icon. */
export function CatIcon({ section, size }: { section: string; size?: number }) {
  const sec = sectionOf(section);
  return (
    <span className="cicon" style={{ background: sec?.color ?? '#5b45f0', ...(size ? { width: size, height: size } : null) }}>
      <Icon name={sec?.icon ?? 'apps'} />
    </span>
  );
}

/** One tool as a card: soft coloured icon, name, one line. */
export function ToolCard({ tool }: { tool: Tool }) {
  const color = sectionOf(tool.section)?.color ?? '#5b45f0';
  return (
    <a className="tcard" href={`#/tool/${tool.key}`}>
      <span className="ticon" style={{ background: `${color}17`, color }}>
        <Icon name={tool.icon} />
      </span>
      <span style={{ display: 'grid', gap: 4 }}>
        <strong>
          {tool.label}
          {tool.isNew ? <span className="new">New</span> : null}
        </strong>
        <small>{tool.desc}</small>
      </span>
    </a>
  );
}

export function ToolGrid({ tools }: { tools: Tool[] }) {
  return (
    <div className="tgrid">
      {tools.map((t) => (
        <ToolCard key={t.key} tool={t} />
      ))}
    </div>
  );
}
