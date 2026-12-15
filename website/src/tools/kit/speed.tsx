// Internet speed test: ping, download and upload against Cloudflare's public speed test files. Nothing about you is
// sent except the test data itself; the result stays on this page.
import { useRef, useState } from 'react';
import { Button } from '../../lib/ui';
import { Stats, fmt } from './ui';

const BASE = 'https://speed.cloudflare.com';
type Phase = 'idle' | 'ping' | 'down' | 'up' | 'done';
const mbps = (bytes: number, ms: number) => (bytes * 8) / 1e6 / (ms / 1000);

export function SpeedTest() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [ping, setPing] = useState<number | null>(null);
  const [jitter, setJitter] = useState<number | null>(null);
  const [down, setDown] = useState<number | null>(null);
  const [up, setUp] = useState<number | null>(null);
  const [live, setLive] = useState(0);
  const [err, setErr] = useState('');
  const abort = useRef<AbortController | null>(null);

  const run = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setErr(''); setPing(null); setJitter(null); setDown(null); setUp(null); setLive(0);
    try {
      // 1. ping: the time of a tiny request, several times
      setPhase('ping');
      const times: number[] = [];
      for (let i = 0; i < 8; i++) {
        const t = performance.now();
        await fetch(`${BASE}/__down?bytes=0&r=${Math.random()}`, { cache: 'no-store', signal: ac.signal });
        times.push(performance.now() - t);
      }
      const warm = times.slice(1);
      setPing(Math.min(...warm));
      setJitter(warm.slice(1).reduce((s, v, i) => s + Math.abs(v - warm[i]), 0) / Math.max(1, warm.length - 1));

      // 2. download: four parallel streams for about 8 seconds
      setPhase('down');
      let got = 0;
      const t0 = performance.now();
      const stop = t0 + 8000;
      const stream = async () => {
        while (performance.now() < stop) {
          const res = await fetch(`${BASE}/__down?bytes=25000000&r=${Math.random()}`, { cache: 'no-store', signal: ac.signal });
          const reader = res.body!.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            got += value.length;
            setLive(mbps(got, performance.now() - t0));
            if (performance.now() >= stop) { void reader.cancel(); break; }
          }
        }
      };
      await Promise.all([stream(), stream(), stream(), stream()]);
      setDown(mbps(got, performance.now() - t0));

      // 3. upload: a few 4 MB posts at once, three rounds
      setPhase('up');
      const chunk = new Blob(Array.from({ length: 64 }, () => crypto.getRandomValues(new Uint8Array(65536))));
      let sent = 0;
      const u0 = performance.now();
      for (let round = 0; round < 3; round++) {
        await Promise.all([0, 1, 2].map(() => fetch(`${BASE}/__up`, { method: 'POST', body: chunk, cache: 'no-store', signal: ac.signal }).then(() => { sent += chunk.size; setLive(mbps(sent, performance.now() - u0)); })));
      }
      setUp(mbps(sent, performance.now() - u0));
      setPhase('done');
    } catch (e) {
      if (ac.signal.aborted) setPhase('idle');
      else { setErr('The test could not finish. Check your connection and try again.'); setPhase('idle'); }
      void e;
    }
  };

  const running = phase === 'ping' || phase === 'down' || phase === 'up';
  const label = phase === 'ping' ? 'Checking response time…' : phase === 'down' ? 'Testing download…' : phase === 'up' ? 'Testing upload…' : phase === 'done' ? 'Done' : 'Ready';
  const big = phase === 'down' || phase === 'up' ? live : phase === 'done' ? down : null;
  return (
    <div className="kit">
      <div className="kit-box" style={{ textAlign: 'center' }}>
        <div className="muted">{label}</div>
        <div className="kit-big" style={{ fontSize: '4rem', fontVariantNumeric: 'tabular-nums' }}>{big === null ? '–' : fmt(big, 1)}</div>
        <div className="muted">Mbps {phase === 'up' ? '(upload)' : '(download)'}</div>
        <div className="kit-row" style={{ justifyContent: 'center', marginTop: 12 }}>
          {running ? <Button kind="ghost" icon="stop" onClick={() => abort.current?.abort()}>Stop</Button> : <Button icon="speed" onClick={() => void run()}>{phase === 'done' ? 'Test again' : 'Start the test'}</Button>}
        </div>
      </div>
      <Stats items={[{ label: 'Download', value: down === null ? '–' : `${fmt(down, 1)} Mbps` }, { label: 'Upload', value: up === null ? '–' : `${fmt(up, 1)} Mbps` }, { label: 'Ping', value: ping === null ? '–' : `${fmt(ping, 0)} ms` }, { label: 'Jitter', value: jitter === null ? '–' : `${fmt(jitter, 1)} ms` }]} />
      {err ? <p className="kit-warn">{err}</p> : null}
      <p className="muted">The test downloads about 100 MB and uploads about 36 MB, so it uses some data. It talks to Cloudflare's public speed test server. Results depend on that server's distance and on other things using your connection.</p>
    </div>
  );
}
