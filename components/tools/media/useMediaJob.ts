/**
 * Runs one native media job for a tool screen: drives the shell's Busy overlay (message,
 * progress bar, Cancel) and returns the result, or null when the user cancelled.
 */
import { useCallback, useRef, useState } from 'react';

import { JobHandle, runJob } from '../../../utils/videoTools';
import type { Busy } from '../ToolKit';

export function useMediaJob() {
  const [busy, setBusy] = useState<Busy>(null);
  const current = useRef<JobHandle<unknown> | null>(null);

  const run = useCallback(async <T,>(message: string, start: (jobId: string) => Promise<T>): Promise<T | null> => {
    const handle = runJob(start, (p) => setBusy((b) => (b ? { ...b, progress: p } : b)));
    current.current = handle;
    setBusy({ message, progress: 0, onCancel: () => handle.cancel() });
    try {
      return await handle.promise;
    } catch (e) {
      if (e instanceof Error && e.message === 'cancelled') return null;
      throw e;
    } finally {
      current.current = null;
      setBusy(null);
    }
  }, []);

  /** Stops a running job (e.g. when the screen closes). */
  const cancel = useCallback(() => current.current?.cancel(), []);

  return { busy, setBusy, run, cancel };
}
