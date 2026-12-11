import { useState } from 'react';
import type { ToolProps } from '../types';
import { Button, Icon, Modal, Note } from '../../lib/ui';
import { go } from '../../lib/router';
import { clearHistory, loadHistory, parseQr, removeHistory, type QrEntry } from './qr';
import { copyText } from './common';
import { QrResult, formatName } from './QrScanner';
import './scan.css';

function when(t: number) {
  return new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function QrHistory(_props: ToolProps) {
  const [list, setList] = useState<QrEntry[]>(() => loadHistory());
  const [open, setOpen] = useState<QrEntry | null>(null);
  const [confirm, setConfirm] = useState(false);
  const refresh = () => setList(loadHistory());

  if (!list.length)
    return (
      <div className="sk-tool">
        <Note icon="history">No scanned codes yet. Codes you scan with the QR scanner show up here.</Note>
        <div className="sk-row">
          <Button icon="qr_code_scanner" onClick={() => go('/tool/qrScanner')}>
            Scan a code
          </Button>
        </div>
      </div>
    );

  return (
    <div className="sk-tool">
      <div className="sk-row between wrap">
        <span className="muted">
          {list.length} code{list.length === 1 ? '' : 's'}
        </span>
        <Button small kind="danger" icon="delete_sweep" onClick={() => setConfirm(true)}>
          Clear all
        </Button>
      </div>
      <div className="sk-hist">
        {list.map((e) => {
          const info = parseQr(e.text);
          return (
            <div key={e.time + e.text} className="sk-hist-row">
              <Icon name={info.icon} />
              <button className="sk-hist-text" style={{ all: 'unset', flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => setOpen(e)}>
                <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {info.kind === 'wifi' ? info.fields[0]?.value || 'Wi-Fi' : info.fields[0]?.value || e.text}
                </strong>
                <small className="muted">
                  {info.title} · {formatName(e.format)} · {when(e.time)}
                </small>
              </button>
              <button className="icon-btn" title="Copy" aria-label="Copy" onClick={() => void copyText(e.text)}>
                <Icon name="content_copy" />
              </button>
              {info.action ? (
                <button className="icon-btn" title={info.action.label} aria-label={info.action.label} onClick={() => window.open(info.action!.href, '_blank', 'noopener')}>
                  <Icon name="open_in_new" />
                </button>
              ) : null}
              <button
                className="icon-btn"
                title="Delete"
                aria-label="Delete"
                onClick={() => {
                  removeHistory(e.time);
                  refresh();
                }}
              >
                <Icon name="delete" />
              </button>
            </div>
          );
        })}
      </div>
      {open ? (
        <Modal title="Scanned code" onClose={() => setOpen(null)}>
          <QrResult text={open.text} format={open.format} />
          <p className="muted sk-small">Scanned {when(open.time)}</p>
        </Modal>
      ) : null}
      {confirm ? (
        <Modal title="Clear history" onClose={() => setConfirm(false)}>
          <p>Delete all {list.length} scanned codes from this browser?</p>
          <div className="sk-row end">
            <Button kind="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              kind="danger"
              onClick={() => {
                clearHistory();
                refresh();
                setConfirm(false);
              }}
            >
              Clear all
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
