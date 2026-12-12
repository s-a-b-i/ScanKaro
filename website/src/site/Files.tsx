import { useEffect, useMemo, useRef, useState } from 'react';
import { OPEN_WITH, toolByKey } from '../data';
import { download, share } from '../lib/download';
import { go, openTool, useRoute } from '../lib/router';
import {
  addFile,
  addFolder,
  deleteFile,
  getBlob,
  listFolders,
  moveToFolder,
  removeFolder,
  renameFile,
  restoreFile,
  setFavorite,
  trashFile,
  type StoredFile,
} from '../lib/store';
import { Button, Icon, Modal, toast } from '../lib/ui';
import { FileRow, useFiles } from './shared';
import { BrandLoader, SkeletonRows } from '../lib/loaders';
import { PdfPages } from '../lib/preview';

const FILTERS = [
  { key: 'all', label: 'All', icon: 'folder' },
  { key: 'documents', label: 'Documents', icon: 'description' },
  { key: 'images', label: 'Images', icon: 'image' },
  { key: 'audio', label: 'Music', icon: 'music_note' },
  { key: 'video', label: 'Videos', icon: 'movie' },
  { key: 'favorites', label: 'Favorites', icon: 'star' },
  { key: 'trash', label: 'Trash', icon: 'delete' },
] as const;

function fits(f: StoredFile, filter: string) {
  switch (filter) {
    case 'documents':
      return f.kind === 'pdf' || f.kind === 'doc';
    case 'images':
      return f.kind === 'image';
    case 'audio':
      return f.kind === 'audio';
    case 'video':
      return f.kind === 'video';
    case 'favorites':
      return !!f.favorite;
    default:
      return true;
  }
}

export default function Files() {
  const route = useRoute();
  const filter = route.query.get('filter') ?? 'all';
  const showId = route.query.get('show');
  const trash = filter === 'trash';
  const [files] = useFiles({ trashed: trash });
  const [folders, setFolders] = useState(listFolders);
  const [folder, setFolder] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<StoredFile | null>(null);
  const [preview, setPreview] = useState<StoredFile | null>(null);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<null | { kind: 'rename' | 'move' | 'folder'; file?: StoredFile }>(null);
  const upload = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (route.query.get('add')) setTimeout(() => upload.current?.click(), 50);
  }, [route.query]);

  // #/files?show=<id>: open that file's preview once files are loaded.
  useEffect(() => {
    if (showId && files) {
      const f = files.find((x) => x.id === showId);
      if (f) setPreview(f);
    }
  }, [showId, files]);

  const shown = useMemo(() => {
    if (!files) return [];
    const query = q.trim().toLowerCase();
    return files.filter((f) => fits(f, filter) && (folder === null || f.folder === folder) && (!query || f.name.toLowerCase().includes(query)));
  }, [files, filter, folder, q]);

  const setFilter = (key: string) => {
    setFolder(null);
    setSelected(null);
    go(key === 'all' ? '/files' : `/files?filter=${key}`);
  };

  const addFromDevice = async (list: FileList) => {
    for (const f of Array.from(list)) await addFile(f, f.name, { folder: folder ?? undefined, source: 'Added' });
    toast(list.length === 1 ? 'Added to Files' : `${list.length} files added`);
  };

  const doShare = async (f: StoredFile) => share(await getBlob(f.id), f.name);
  const doDownload = async (f: StoredFile) => download(await getBlob(f.id), f.name);

  const toggleSel = (id: string) => setSelected((s) => (s ? (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]) : [id]));
  const selFiles = files?.filter((f) => selected?.includes(f.id)) ?? [];
  const selKind = selFiles.length && selFiles.every((f) => f.kind === selFiles[0].kind) ? selFiles[0].kind : null;

  return (
    <>
      <div className="band">
        <div className="wrap page-hd">
          <div className="crumbs">
            <a href="#/">Home</a> / My files
          </div>
          <h1 className="page-title">My files</h1>
          <p>Everything you make with a tool is kept here, in this browser on this device. Nothing is uploaded. Clearing your browser data removes it.</p>
        </div>
      </div>
      <div className="wrap" style={{ padding: '28px 0 88px' }}>
      <div className="page-head">
        <span className="muted" style={{ flex: 1 }}>{files ? `${files.length} ${trash ? 'in Trash' : files.length === 1 ? 'file' : 'files'}` : ''}</span>
        {!trash ? (
          <Button kind="ghost" icon="filter_none" small onClick={() => openTool('duplicates')}>
            Find duplicates
          </Button>
        ) : null}
        {!trash ? (
          <>
            <Button kind="ghost" icon="create_new_folder" small onClick={() => setDialog({ kind: 'folder' })}>
              Folder
            </Button>
            <Button icon="add" small onClick={() => upload.current?.click()}>
              Add files
            </Button>
          </>
        ) : null}
        <input
          ref={upload}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void addFromDevice(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <label className="app-search">
        <Icon name="search" />
        <input className="bare" type="search" placeholder="Search files" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>

      <div className="tabs-line">
        {FILTERS.map((f) => (
          <button key={f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      {!trash && folders.length ? (
        <div className="folders">
          {folders.map((name) => (
            <button key={name} className={`folder${folder === name ? ' on' : ''}`} onClick={() => setFolder(folder === name ? null : name)}>
              <Icon name={folder === name ? 'folder_open' : 'folder'} />
              <span className="pick-name">{name}</span>
              <small>{files?.filter((f) => f.folder === name).length ?? 0}</small>
            </button>
          ))}
        </div>
      ) : null}

      {folder ? (
        <div className="actions" style={{ marginBottom: 12 }}>
          <strong style={{ marginRight: 'auto' }}>
            <Icon name="folder_open" /> {folder}
          </strong>
          <Button
            small
            kind="ghost"
            icon="delete"
            onClick={() => {
              if (!confirm(`Delete the folder “${folder}”? Its files stay in Files.`)) return;
              void removeFolder(folder).then(() => {
                setFolders(listFolders());
                setFolder(null);
              });
            }}
          >
            Delete folder
          </Button>
        </div>
      ) : null}

      {selected ? (
        <div className="selbar">
          <strong>{selected.length} selected</strong>
          {selKind === 'pdf' && selected.length > 1 ? (
            <Button small icon="call_merge" onClick={() => openTool('mergePdfs', selected)}>
              Merge
            </Button>
          ) : null}
          {selKind === 'image' ? (
            <Button small icon="picture_as_pdf" onClick={() => openTool('imagesToPdf', selected)}>
              Make PDF
            </Button>
          ) : null}
          {selKind === 'audio' && selected.length > 1 ? (
            <Button small icon="merge" onClick={() => openTool('joinAudio', selected)}>
              Join
            </Button>
          ) : null}
          {selKind === 'video' && selected.length > 1 ? (
            <Button small icon="video_library" onClick={() => openTool('joinVideos', selected)}>
              Join
            </Button>
          ) : null}
          <Button small kind="ghost" icon="download" onClick={() => selFiles.forEach((f, i) => setTimeout(() => void doDownload(f), i * 250))}>
            Download
          </Button>
          <Button
            small
            kind="ghost"
            icon={trash ? 'delete_forever' : 'delete'}
            onClick={() => {
              if (trash && !confirm(`Delete ${selected.length} file(s) for good?`)) return;
              void Promise.all(selected.map((id) => (trash ? deleteFile(id) : trashFile(id)))).then(() => setSelected(null));
            }}
          >
            {trash ? 'Delete' : 'Trash'}
          </Button>
          <button className="icon-btn" aria-label="Cancel" onClick={() => setSelected(null)}>
            <Icon name="close" />
          </button>
        </div>
      ) : null}

      {trash && files?.length ? (
        <div className="actions" style={{ marginBottom: 12 }}>
          <span className="muted" style={{ marginRight: 'auto' }}>
            Files in Trash can be put back or deleted for good.
          </span>
          <Button
            small
            kind="danger"
            icon="delete_forever"
            onClick={() => {
              if (confirm('Empty the Trash? These files will be deleted for good.')) void Promise.all(files.map((f) => deleteFile(f.id)));
            }}
          >
            Empty Trash
          </Button>
        </div>
      ) : null}

      {files === null ? (
        <SkeletonRows count={6} />
      ) : shown.length ? (
        <div className="frows">
          {shown.map((f) => (
            <FileRow
              key={f.id}
              file={f}
              highlight={f.id === showId}
              selected={selected?.includes(f.id)}
              onClick={() => (selected ? toggleSel(f.id) : setPreview(f))}
              onMenu={() => setMenu(f)}
              trailing={
                trash ? (
                  <Button small kind="ghost" icon="restore" onClick={() => void restoreFile(f.id).then(() => toast('Put back'))}>
                    Restore
                  </Button>
                ) : null
              }
            />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Icon name={trash ? 'delete' : 'folder_off'} />
          <strong>{trash ? 'Trash is empty' : q ? 'No files match' : 'No files here yet'}</strong>
          {!trash && !q ? <span>Add files from your device, or open any tool. What you make shows up here.</span> : null}
          {!trash && !q ? (
            <a className="btn btn-line" href="#/tools" style={{ marginTop: 10 }}>
              Browse tools
            </a>
          ) : null}
        </div>
      )}
      </div>

      {menu ? (
        <Modal title={menu.name} onClose={() => setMenu(null)}>
          <div className="menu">
            {!trash ? (
              <>
                <button onClick={() => (setPreview(menu), setMenu(null))}>
                  <Icon name="visibility" /> Open
                </button>
                <button onClick={() => (toggleSel(menu.id), setMenu(null))}>
                  <Icon name="check_box" /> Select
                </button>
                <button onClick={() => (setDialog({ kind: 'rename', file: menu }), setMenu(null))}>
                  <Icon name="edit" /> Rename
                </button>
                <button onClick={() => (setDialog({ kind: 'move', file: menu }), setMenu(null))}>
                  <Icon name="drive_file_move" /> Move to folder
                </button>
                <button onClick={() => void setFavorite(menu.id, !menu.favorite).then(() => setMenu(null))}>
                  <Icon name={menu.favorite ? 'star_border' : 'star'} /> {menu.favorite ? 'Remove from favorites' : 'Add to favorites'}
                </button>
                <button onClick={() => void doShare(menu)}>
                  <Icon name="share" /> Share
                </button>
                <button onClick={() => void doDownload(menu)}>
                  <Icon name="download" /> Download
                </button>
                <hr />
                <button className="danger" onClick={() => void trashFile(menu.id).then(() => (setMenu(null), toast('Moved to Trash')))}>
                  <Icon name="delete" /> Move to Trash
                </button>
              </>
            ) : (
              <>
                <button onClick={() => void restoreFile(menu.id).then(() => setMenu(null))}>
                  <Icon name="restore" /> Restore
                </button>
                <button className="danger" onClick={() => void deleteFile(menu.id).then(() => setMenu(null))}>
                  <Icon name="delete_forever" /> Delete for good
                </button>
              </>
            )}
          </div>
          {!trash && OPEN_WITH[menu.kind]?.length ? <OpenWith file={menu} /> : null}
        </Modal>
      ) : null}

      {preview ? (
        <Preview
          file={preview}
          onClose={() => {
            setPreview(null);
            if (showId) go(filter === 'all' ? '/files' : `/files?filter=${filter}`);
          }}
          onMenu={() => {
            setMenu(preview);
            setPreview(null);
          }}
        />
      ) : null}

      {dialog?.kind === 'folder' ? (
        <TextDialog
          title="New folder"
          label="Folder name"
          initial=""
          action="Create"
          onClose={() => setDialog(null)}
          onDone={(name) => {
            addFolder(name);
            setFolders(listFolders());
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'rename' && dialog.file ? (
        <TextDialog
          title="Rename"
          label="Name"
          initial={dialog.file.name}
          action="Rename"
          onClose={() => setDialog(null)}
          onDone={(name) => void renameFile(dialog.file!.id, name).then(() => setDialog(null))}
        />
      ) : null}
      {dialog?.kind === 'move' && dialog.file ? (
        <Modal title="Move to folder" onClose={() => setDialog(null)}>
          <div className="menu">
            <button onClick={() => void moveToFolder(dialog.file!.id, undefined).then(() => setDialog(null))}>
              <Icon name="folder_off" /> No folder
            </button>
            {folders.map((name) => (
              <button key={name} onClick={() => void moveToFolder(dialog.file!.id, name).then(() => (setDialog(null), toast(`Moved to ${name}`)))}>
                <Icon name={dialog.file!.folder === name ? 'folder_open' : 'folder'} /> {name}
              </button>
            ))}
            <hr />
            <button
              onClick={() => {
                const name = prompt('New folder name')?.trim();
                if (!name) return;
                addFolder(name);
                setFolders(listFolders());
                void moveToFolder(dialog.file!.id, name).then(() => setDialog(null));
              }}
            >
              <Icon name="create_new_folder" /> New folder
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function OpenWith({ file }: { file: StoredFile }) {
  return (
    <>
      <h3 style={{ fontSize: '0.95rem' }}>Open with</h3>
      <div className="openwith">
        {OPEN_WITH[file.kind].map((key) => {
          const t = toolByKey(key);
          return t ? (
            <button key={key} onClick={() => openTool(key, [file.id])}>
              <Icon name={t.icon} /> {t.label}
            </button>
          ) : null;
        })}
      </div>
    </>
  );
}

function Preview({ file, onClose, onMenu }: { file: StoredFile; onClose: () => void; onMenu: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let u = '';
    void getBlob(file.id).then(async (b) => {
      u = URL.createObjectURL(b);
      setUrl(u);
      setBlob(b);
      if (b.type.startsWith('text/') || /\.(txt|csv|vcf|json|md)$/i.test(file.name)) setText(await b.text());
    });
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [file.id, file.name]);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-label={file.name} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{file.name}</h3>
          <div className="actions">
            <button className="icon-btn" aria-label="Favorite" onClick={() => void setFavorite(file.id, !file.favorite)}>
              <Icon name={file.favorite ? 'star' : 'star_border'} />
            </button>
            <button className="icon-btn" aria-label="More" onClick={onMenu}>
              <Icon name="more_vert" />
            </button>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <Icon name="close" />
            </button>
          </div>
        </div>
        <div className="modal-body">
          <div className="preview">
            {!url ? (
              <div className="page-loader"><BrandLoader size={40} /></div>
            ) : file.kind === 'image' ? (
              <img src={url} alt={file.name} />
            ) : file.kind === 'pdf' ? (
              blob ? <PdfPages blob={blob} /> : null
            ) : file.kind === 'audio' ? (
              <audio src={url} controls autoPlay />
            ) : file.kind === 'video' ? (
              <video src={url} controls autoPlay playsInline />
            ) : text != null ? (
              <pre>{text}</pre>
            ) : (
              <div className="empty-state">
                <Icon name="draft" />
                <span>No preview for this file type. Download it or open it with a tool.</span>
              </div>
            )}
          </div>
          <div className="actions">
            <Button icon="download" onClick={() => void getBlob(file.id).then((b) => download(b, file.name))}>
              Download
            </Button>
            <Button kind="ghost" icon="share" onClick={() => void getBlob(file.id).then((b) => share(b, file.name))}>
              Share
            </Button>
            {file.kind === 'pdf' ? (
              <Button kind="soft" icon="edit_document" onClick={() => openTool('editPdf', [file.id])}>
                Edit PDF
              </Button>
            ) : null}
            {file.kind === 'image' ? (
              <Button kind="soft" icon="tune" onClick={() => openTool('enhance', [file.id])}>
                Edit photo
              </Button>
            ) : null}
          </div>
          {OPEN_WITH[file.kind]?.length ? <OpenWith file={file} /> : null}
        </div>
      </div>
    </div>
  );
}

function TextDialog({
  title,
  label,
  initial,
  action,
  onClose,
  onDone,
}: {
  title: string;
  label: string;
  initial: string;
  action: string;
  onClose: () => void;
  onDone: (v: string) => void;
}) {
  const [v, setV] = useState(initial);
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          if (v.trim()) onDone(v.trim());
        }}
      >
        <span className="field-label">{label}</span>
        <input type="text" autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />
        <div className="modal-foot" style={{ marginTop: 10 }}>
          <Button kind="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!v.trim()}>
            {action}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
