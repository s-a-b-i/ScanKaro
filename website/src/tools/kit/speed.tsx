// Internet speed test: response time (ping, jitter, loss), download and upload against Cloudflare's public speed test
// server, shown on a gauge. Nothing about you is sent except the test data itself; the result stays on this page.
import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '../../lib/ui';
import { fmt } from './ui';

const BASE = 'https://speed.cloudflare.com';
type Phase = 'idle' | 'ping' | 'down' | 'up' | 'done';
const mbps = (bytes: number, ms: number) => (bytes * 8) / 1e6 / (Math.max(1, ms) / 1000);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };

// ---------------------------------------------------------------- gauge
const TICKS = [0, 5, 10, 25, 50, 100, 250, 500, 1000];
const frac = (v: number) => Math.min(1, Math.log10(1 + Math.max(0, v)) / Math.log10(1001));
const R = 118, CX = 150, CY = 150;
const pt = (f: number, r = R) => { const a = Math.PI * (1 - f); return [CX + r * Math.cos(a), CY - r * Math.sin(a)]; };
const ARC = `M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`;
const ARC_LEN = Math.PI * R;

function Gauge({ value, label, color }: { value: number; label: string; color: string }) {
  const f = frac(value);
  const [nx, ny] = pt(f, R - 30);
  return (
    <svg viewBox="0 0 300 236" role="img" aria-label={`${fmt(value, 1)} megabits per second`} style={{ width: '100%', maxWidth: 420 }}>
      <path d={ARC} fill="none" stroke="#e3e6ee" strokeWidth={18} strokeLinecap="round" />
      <path d={ARC} fill="none" stroke={color} strokeWidth={18} strokeLinecap="round" strokeDasharray={`${f * ARC_LEN} ${ARC_LEN}`} style={{ transition: 'stroke-dasharray 0.35s ease-out, stroke 0.3s' }} />
      {TICKS.map((t) => { const [x1, y1] = pt(frac(t), R - 14), [x2, y2] = pt(frac(t), R + 4), [tx, ty] = pt(frac(t), R + 17); return (
        <g key={t}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#9aa3b2" strokeWidth={1.5} /><text x={tx} y={ty + 4} textAnchor="middle" fontSize={10} fontWeight={700} fill="#6b7280">{t}</text></g>
      ); })}
      <line x1={CX} y1={CY} x2={nx} y2={ny} stroke="#111" strokeWidth={4} strokeLinecap="round" style={{ transition: 'all 0.35s ease-out' }} />
      <circle cx={CX} cy={CY} r={10} fill="#111" /><circle cx={CX} cy={CY} r={4} fill="#fff" />
      <text x={CX} y={CY + 52} textAnchor="middle" fontSize={40} fontWeight={800} fill="#111" style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(value, value >= 100 ? 0 : 1)}</text>
      <text x={CX} y={CY + 72} textAnchor="middle" fontSize={13} fontWeight={700} fill="#6b7280">{label}</text>
    </svg>
  );
}

function Spark({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return <div style={{ height: 56 }} />;
  const max = Math.max(...data, 1);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 300},${56 - (v / max) * 50}`).join(' ');
  return (
    <svg viewBox="0 0 300 56" preserveAspectRatio="none" style={{ width: '100%', height: 56 }} aria-hidden>
      <polyline points={`0,56 ${pts} 300,56`} fill={color} fillOpacity={0.15} stroke="none" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const STEPS: { id: Phase; label: string; icon: string }[] = [{ id: 'ping', label: 'Ping', icon: 'network_ping' }, { id: 'down', label: 'Download', icon: 'download' }, { id: 'up', label: 'Upload', icon: 'upload' }];
const ORDER: Phase[] = ['idle', 'ping', 'down', 'up', 'done'];

export function SpeedTest() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [ping, setPing] = useState<{ ms: number; min: number; jitter: number; loss: number } | null>(null);
  const [down, setDown] = useState<number | null>(null);
  const [up, setUp] = useState<number | null>(null);
  const [live, setLive] = useState(0);
  const [trace, setTrace] = useState<number[]>([]);
  const [server, setServer] = useState<{ place: string; ip: string } | null>(null);
  const [err, setErr] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const run = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setErr(''); setPing(null); setDown(null); setUp(null); setLive(0); setTrace([]); setServer(null);
    try {
      // ---- 1. ping: the time of a tiny request. The first two are warm-up (connection set-up). A request that does not
      // answer within 3 seconds counts as lost.
      setPhase('ping');
      const rtt: number[] = []; let lost = 0; const N = 14;
      for (let i = 0; i < N; i++) {
        const one = new AbortController(); const cancel = () => one.abort(); ac.signal.addEventListener('abort', cancel);
        const timer = setTimeout(cancel, 3000);
        const t = performance.now();
        try {
          const res = await fetch(`${BASE}/__down?bytes=0&r=${Math.random()}`, { cache: 'no-store', signal: one.signal });
          const ms = performance.now() - t;
          if (i >= 2) rtt.push(ms);
          if (i === 0) setServer({ place: [res.headers.get('cf-meta-city'), res.headers.get('cf-meta-country')].filter(Boolean).join(', ') || 'Cloudflare', ip: res.headers.get('cf-meta-ip') ?? '' });
          setLive(ms);
        } catch { if (ac.signal.aborted) throw new DOMException('Stopped', 'AbortError'); lost++; } finally { clearTimeout(timer); ac.signal.removeEventListener('abort', cancel); }
        setTrace(rtt.slice());
      }
      if (!rtt.length) throw new Error('No answer');
      setPing({ ms: median(rtt), min: Math.min(...rtt), jitter: rtt.slice(1).reduce((s, v, i) => s + Math.abs(v - rtt[i]), 0) / Math.max(1, rtt.length - 1), loss: (lost / N) * 100 });

      // ---- 2. download: four streams for 9 seconds; the first second is ramp-up and is left out of the result
      setPhase('down'); setLive(0); setTrace([]);
      let got = 0, warmBytes = 0, warmAt = 0, lastB = 0, lastT = 0;
      const t0 = performance.now(), stop = t0 + 9000;
      const samples: number[] = [];
      // The server limits very large requests when it is busy, so start at 10 MB and fall back to smaller ones.
      let size = 10_000_000;
      const stream = async () => {
        while (performance.now() < stop) {
          // A busy server answers big requests with an error the browser reports as a failed fetch, so any failure means: try smaller.
          let res: Response;
          try {
            res = await fetch(`${BASE}/__down?bytes=${size}&r=${Math.random()}`, { cache: 'no-store', signal: ac.signal });
          } catch (e) {
            if (ac.signal.aborted) throw e;
            if (size > 1_000_000) { size = Math.max(1_000_000, Math.floor(size / 4)); await new Promise((r) => setTimeout(r, 300)); continue; }
            await new Promise((r) => setTimeout(r, 500)); // limited for now: wait and try again until the time is up
            continue;
          }
          if (!res.ok) {
            if (res.status === 429 && size > 1_000_000) { size = Math.max(1_000_000, Math.floor(size / 4)); await new Promise((r) => setTimeout(r, 300)); continue; }
            await new Promise((r) => setTimeout(r, 500));
            continue;
          }
          const reader = res.body!.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            got += value.length;
            const now = performance.now();
            if (!warmAt && now - t0 > 1000) { warmAt = now; warmBytes = got; }
            if (now - lastT > 250) { const v = mbps(got - lastB, now - lastT || 1); if (lastT) { samples.push(v); setLive(samples.slice(-4).reduce((a, b) => a + b, 0) / Math.min(4, samples.length)); setTrace(samples.slice()); } lastB = got; lastT = now; }
            if (now >= stop) { void reader.cancel(); break; }
          }
        }
      };
      await Promise.all([stream(), stream(), stream(), stream()]);
      if (got < 200_000) throw new Error('The test server is busy or not reachable. Try again in a minute');
      const dl = warmAt ? mbps(got - warmBytes, performance.now() - warmAt) : mbps(got, performance.now() - t0);
      setDown(dl); setLive(dl);

      // ---- 3. upload: three posts at a time for 8 seconds, with real progress from XMLHttpRequest
      setPhase('up'); setLive(0); setTrace([]);
      const chunk = new Blob(Array.from({ length: 64 }, () => crypto.getRandomValues(new Uint8Array(65536)))); // 4 MB
      let sent = 0, uWarmAt = 0, uWarm = 0, ulastB = 0, ulastT = 0;
      const u0 = performance.now(), ustop = u0 + 8000;
      const usamples: number[] = [];
      const post = () => new Promise<void>((resolve, reject) => {
        const x = new XMLHttpRequest(); let prev = 0;
        x.open('POST', `${BASE}/__up`);
        x.upload.onprogress = (e) => {
          sent += e.loaded - prev; prev = e.loaded;
          const now = performance.now();
          if (!uWarmAt && now - u0 > 1000) { uWarmAt = now; uWarm = sent; }
          if (now - ulastT > 250) { const v = mbps(sent - ulastB, now - ulastT || 1); if (ulastT) { usamples.push(v); setLive(usamples.slice(-4).reduce((a, b) => a + b, 0) / Math.min(4, usamples.length)); setTrace(usamples.slice()); } ulastB = sent; ulastT = now; }
        };
        x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(x.status === 429 ? 'The test server is busy. Try again in a minute' : `server answered ${x.status}`))); x.onerror = () => reject(new Error('upload')); x.onabort = () => reject(new DOMException('Stopped', 'AbortError'));
        ac.signal.addEventListener('abort', () => x.abort());
        x.send(chunk);
      });
      const lane = async () => {
        while (performance.now() < ustop) {
          try { await post(); } catch (e) { if (ac.signal.aborted) throw e; await new Promise((r) => setTimeout(r, 500)); }
        }
      };
      await Promise.all([lane(), lane(), lane()]);
      if (sent < 200_000) throw new Error('The test server is busy or not reachable. Try again in a minute');
      const ul = uWarmAt ? mbps(sent - uWarm, performance.now() - uWarmAt) : mbps(sent, performance.now() - u0);
      setUp(ul); setLive(ul);
      setPhase('done');
    } catch (e) {
      if (ac.signal.aborted || (e as Error).name === 'AbortError') setPhase('idle');
      else { setErr(`The test could not finish (${(e as Error).message || 'network error'}). Check your connection and try again.`); setPhase('idle'); }
    }
  };

  const running = phase === 'ping' || phase === 'down' || phase === 'up';
  const at = ORDER.indexOf(phase);
  const gaugeValue = phase === 'ping' ? 0 : phase === 'done' ? (down ?? 0) : live;
  const color = phase === 'up' ? '#7c3aed' : '#2459e0';
  const gaugeLabel = phase === 'idle' ? 'Mbps' : phase === 'ping' ? `Checking response… ${fmt(live, 0)} ms` : phase === 'down' ? 'Download, Mbps' : phase === 'up' ? 'Upload, Mbps' : 'Download, Mbps';
  const grade = (v: number) => (v >= 100 ? 'Excellent' : v >= 25 ? 'Good' : v >= 10 ? 'Fair' : 'Slow');
  const cards: { label: string; value: string; unit: string; hint?: string; ok: boolean }[] = [
    { label: 'Download', value: down === null ? '–' : fmt(down, 1), unit: 'Mbps', hint: down === null ? '' : grade(down), ok: down !== null },
    { label: 'Upload', value: up === null ? '–' : fmt(up, 1), unit: 'Mbps', hint: up === null ? '' : grade(up), ok: up !== null },
    { label: 'Ping', value: ping ? fmt(ping.ms, 0) : '–', unit: 'ms', hint: ping ? `lowest ${fmt(ping.min, 0)} ms` : '', ok: !!ping },
    { label: 'Jitter', value: ping ? fmt(ping.jitter, 1) : '–', unit: 'ms', hint: ping ? (ping.jitter < 10 ? 'Steady' : ping.jitter < 30 ? 'Some variation' : 'Unstable') : '', ok: !!ping },
    { label: 'Packet loss', value: ping ? fmt(ping.loss, 0) : '–', unit: '%', hint: ping ? (ping.loss === 0 ? 'None lost' : 'Some requests lost') : '', ok: !!ping },
  ];
  return (
    <div className="kit">
      <div className="kit-box" style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
        <div className="kit-row" style={{ gap: 6 }}>
          {STEPS.map((s) => { const done = at > ORDER.indexOf(s.id); const cur = phase === s.id; return (
            <span key={s.id} className="kit-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', borderRadius: 999, border: '2px solid #111', fontWeight: 800, fontSize: '0.8rem', background: cur ? color : done ? '#dbe6ff' : '#fff', color: cur ? '#fff' : '#111' }}>
              <Icon name={done ? 'check' : s.icon} />{s.label}
            </span>); })}
        </div>
        <Gauge value={gaugeValue} label={gaugeLabel} color={color} />
        {phase === 'down' || phase === 'up' || phase === 'ping' ? <div style={{ width: '100%', maxWidth: 420 }}><Spark data={trace} color={color} /></div> : null}
        {running ? <Button kind="ghost" icon="stop" onClick={() => abort.current?.abort()}>Stop</Button> : <Button icon={phase === 'done' ? 'refresh' : 'speed'} onClick={() => void run()}>{phase === 'done' ? 'Test again' : 'Start the test'}</Button>}
        {server ? <p className="muted" style={{ margin: 0 }}>Test server: {server.place}{server.ip ? ` · your address ${server.ip}` : ''}</p> : null}
      </div>
      <div className="kit-stats">
        {cards.map((c) => (
          <div key={c.label} className="kit-stat">
            <span>{c.label}</span>
            <strong>{c.value} <small style={{ fontSize: '0.85rem', fontWeight: 700 }}>{c.ok ? c.unit : ''}</small></strong>
            {c.hint ? <small>{c.hint}</small> : null}
          </div>
        ))}
      </div>
      {err ? <p className="kit-warn">{err}</p> : null}
      <p className="muted">The test uses up to about 100 MB for download and 30 MB or more for upload. It talks to Cloudflare's public speed test server. Results depend on that server's distance and on other things using your connection.</p>
    </div>
  );
}
