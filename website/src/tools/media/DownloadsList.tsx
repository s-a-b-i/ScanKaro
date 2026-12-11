// Downloads list: what the video downloader saved, with play, share, download and delete.
import { useCallback, useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Button, FileIcon, Icon, Modal, Panel, toast } from '../../lib/ui';
import { deleteFile, formatDate, formatSize, getFile, listFiles, onFilesChanged, type StoredFile } from '../../lib/store';
import { download, share } from '../../lib/download';
import { go } from '../../lib/router';
import { DOWNLOAD_SOURCE } from './fetchMedia';
import { useObjectUrl } from './common';

function Inline({ id, kind }: { id: string; kind: string }) {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    void getFile(id).then((f) => setBlob(f?.blob ?? null));
  }, [id]);
  const url = useObjectUrl(blob);
  if (!url) return <p className="muted m-small">Loading…</p>;
  return kind === 'video' ? (
    <video className="m-video" src={url} controls autoPlay playsInline />
  ) : kind === 'audio' ? (
    <audio className="m-audio" src={url} controls autoPlay />
  ) : (
    <p className="muted m-small">This file can't be played here.</p>
  );
}

export default function DownloadsList(_: ToolProps) {
  const [files, setFiles] = useState<StoredFile[] | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<StoredFile | null>(null);

  const refresh = useCallback(() => {
    void listFiles().then((all) => setFiles(all.filter((f) => f.source === DOWNLOAD_SOURCE)));
  }, []);
  useEffect(() => {
    refresh();
    return onFilesChanged(refresh);
  }, [refresh]);

  const withBlob = async (f: StoredFile, fn: (b: Blob) => unknown) => {
    const full = await getFile(f.id);
    if (full) await fn(full.blob);
    else toast('That file is gone');
  };

  if (files === null) return <p className="muted">Loading…</p>;

  if (!files.length)
    return (
      <Panel>
        <div className="m-empty">
          <Icon name="download_done" />
          <strong>Nothing downloaded yet</strong>
          <span className="muted">Videos and songs you save with the video downloader show up here.</span>
          <Button icon="download" onClick={() => go('/tool/videoDownloader')}>
            Open the video downloader
          </Button>
        </div>
      </Panel>
    );

  const total = files.reduce((t, f) => t + f.size, 0);

  return (
    <div className="m-stack">
      <p className="muted m-small">
        {files.length} file{files.length === 1 ? '' : 's'} · {formatSize(total)}
      </p>
      <div className="m-list">
        {files.map((f) => (
          <div key={f.id} className={`m-dl-item${playing === f.id ? ' on' : ''}`}>
            <div className="m-dl-row">
              <button
                type="button"
                className="m-item-main"
                onClick={() => setPlaying(playing === f.id ? null : f.id)}
                aria-label={playing === f.id ? `Close ${f.name}` : `Play ${f.name}`}
              >
                <FileIcon kind={f.kind} />
                <span className="m-item-text">
                  <strong className="m-ellipsis">{f.name}</strong>
                  <small className="muted">
                    {formatSize(f.size)} · {formatDate(f.created)}
                  </small>
                </span>
              </button>
              <div className="m-dl-actions">
                <button type="button" className="icon-btn" aria-label="Play" title="Play" onClick={() => setPlaying(playing === f.id ? null : f.id)}>
                  <Icon name={playing === f.id ? 'stop' : 'play_arrow'} />
                </button>
                <button type="button" className="icon-btn" aria-label="Share" title="Share" onClick={() => void withBlob(f, (b) => share(b, f.name))}>
                  <Icon name="share" />
                </button>
                <button type="button" className="icon-btn" aria-label="Download" title="Download" onClick={() => void withBlob(f, (b) => download(b, f.name))}>
                  <Icon name="download" />
                </button>
                <button type="button" className="icon-btn" aria-label="Delete" title="Delete" onClick={() => setConfirm(f)}>
                  <Icon name="delete" />
                </button>
              </div>
            </div>
            {playing === f.id ? <Inline id={f.id} kind={f.kind} /> : null}
          </div>
        ))}
      </div>
      {confirm ? (
        <Modal title="Delete this file?" onClose={() => setConfirm(null)}>
          <p>
            <b>{confirm.name}</b> will be removed from Files. This can't be undone.
          </p>
          <div className="modal-foot">
            <Button kind="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              kind="danger"
              icon="delete"
              onClick={() => {
                const f = confirm;
                setConfirm(null);
                if (playing === f.id) setPlaying(null);
                void deleteFile(f.id).then(() => toast('Deleted'));
              }}
            >
              Delete
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
