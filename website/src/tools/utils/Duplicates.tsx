// Finds files with exactly the same bytes (SHA-256), and lets you trash the extra copies.
import { useState } from 'react';
import { sha256Hex } from '../../lib/crypto';
import { go } from '../../lib/router';
import { formatSize, getBlob, listFiles, trashFile, type StoredFile } from '../../lib/store';
import { Busy, Button, Icon, Panel, toast, useTask } from '../../lib/ui';
import { FileRow } from '../../site/shared';
import type { ToolProps } from '../types';

export default function Duplicates(_: ToolProps) {
  const [groups, setGroups] = useState<StoredFile[][] | null>(null);
  const task = useTask();

  const scan = () =>
    void task.run(async () => {
      const files = await listFiles();
      const bySize = new Map<number, StoredFile[]>();
      files.forEach((f) => bySize.set(f.size, [...(bySize.get(f.size) ?? []), f]));
      const candidates = [...bySize.values()].filter((g) => g.length > 1).flat();
      const byHash = new Map<string, StoredFile[]>();
      for (const [i, f] of candidates.entries()) {
        task.setProgress(i / Math.max(1, candidates.length));
        const h = await sha256Hex(await getBlob(f.id));
        byHash.set(h, [...(byHash.get(h) ?? []), f]);
      }
      setGroups([...byHash.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => a.created - b.created)));
    }, 'Comparing files…');

  const trashExtras = (g: StoredFile[]) =>
    void Promise.all(g.slice(1).map((f) => trashFile(f.id))).then(() => {
      setGroups((all) => all?.filter((x) => x !== g) ?? null);
      toast(`${g.length - 1} copy moved to Trash`);
    });

  return (
    <>
      <Panel>
        <p className="muted">Looks through everything in Files for files that are exactly the same.</p>
        <div className="actions">
          <Button icon="search" onClick={scan} disabled={task.busy}>
            {groups ? 'Look again' : 'Find duplicates'}
          </Button>
        </div>
      </Panel>
      <Busy task={task} />
      {groups && !groups.length ? (
        <div className="empty-state">
          <Icon name="check_circle" />
          <strong>No duplicates</strong>
          <span>Every file in Files is different.</span>
        </div>
      ) : null}
      {groups?.map((g, i) => (
        <Panel key={i} title={`${g.length} copies · ${formatSize(g[0].size)} each`}>
          <div className="frows">
            {g.map((f, j) => (
              <FileRow key={f.id} file={f} onClick={() => go(`/files?show=${f.id}`)} trailing={j === 0 ? <span className="muted">Oldest</span> : null} />
            ))}
          </div>
          <div className="actions">
            <Button small kind="ghost" icon="delete" onClick={() => trashExtras(g)}>
              Keep the oldest, trash the rest
            </Button>
          </div>
        </Panel>
      ))}
    </>
  );
}
