// Time, finance and fun tools, second batch.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Field, Segmented } from '../../lib/ui';
import { Check, Copyable, Grid, Num, Out, Pick, Stats, Table, TextIn, fmt, money, useSaved, useTick } from './ui';

// ---------------------------------------------------------------- stopwatch
const sw = (ms: number) => { const t = Math.floor(ms); const m = Math.floor(t / 60000), s = Math.floor((t % 60000) / 1000), c = Math.floor((t % 1000) / 10); return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`; };
export function Stopwatch() {
  const [base, setBase] = useState(0);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [laps, setLaps] = useState<number[]>([]);
  useTick(33, startAt !== null);
  const now = base + (startAt ? performance.now() - startAt : 0);
  return (
    <div className="kit">
      <div className="kit-box" style={{ textAlign: 'center' }}>
        <div className="kit-big" style={{ fontSize: '4.5rem', fontVariantNumeric: 'tabular-nums' }}>{sw(now)}</div>
        <div className="kit-row" style={{ justifyContent: 'center' }}>
          <Button icon={startAt ? 'pause' : 'play_arrow'} onClick={() => { if (startAt) { setBase(now); setStartAt(null); } else setStartAt(performance.now()); }}>{startAt ? 'Pause' : base ? 'Resume' : 'Start'}</Button>
          <Button kind="ghost" icon="flag" disabled={!startAt} onClick={() => setLaps((l) => [now, ...l])}>Lap</Button>
          <Button kind="ghost" icon="restart_alt" onClick={() => { setBase(0); setStartAt(null); setLaps([]); }}>Reset</Button>
        </div>
      </div>
      {laps.length ? <Table head={['Lap', 'Split', 'Total']} rows={laps.map((t, i) => [laps.length - i, sw(t - (laps[i + 1] ?? 0)), sw(t)])} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------- world clock
const CITIES: [string, string][] = [['Karachi', 'Asia/Karachi'], ['Dubai', 'Asia/Dubai'], ['London', 'Europe/London'], ['New York', 'America/New_York'], ['Los Angeles', 'America/Los_Angeles'], ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney'], ['Paris', 'Europe/Paris'], ['Singapore', 'Asia/Singapore'], ['Toronto', 'America/Toronto'], ['Riyadh', 'Asia/Riyadh'], ['Istanbul', 'Europe/Istanbul'], ['Cairo', 'Africa/Cairo'], ['Delhi', 'Asia/Kolkata'], ['Beijing', 'Asia/Shanghai'], ['Sao Paulo', 'America/Sao_Paulo']];
export function WorldClock() {
  const [sel, setSel] = useSaved<string[]>('clock.cities', ['Asia/Karachi', 'Europe/London', 'America/New_York', 'Asia/Tokyo']);
  useTick(1000);
  const d = new Date();
  return (
    <div className="kit">
      <Grid cols={4}>{sel.map((z) => { const city = CITIES.find((c) => c[1] === z)?.[0] ?? z.split('/').pop()!.replace(/_/g, ' '); const hour = Number(new Intl.DateTimeFormat('en', { timeZone: z, hour: 'numeric', hourCycle: 'h23' }).format(d)); return (
        <div key={z} className="kit-box" style={{ textAlign: 'center' }}><small className="muted">{hour >= 6 && hour < 18 ? 'Day' : 'Night'}</small><div className="kit-big" style={{ fontSize: '2rem', fontVariantNumeric: 'tabular-nums' }}>{new Intl.DateTimeFormat([], { timeZone: z, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(d)}</div><strong>{city}</strong><div className="muted">{new Intl.DateTimeFormat([], { timeZone: z, weekday: 'short', month: 'short', day: 'numeric' }).format(d)}</div><Button small kind="ghost" onClick={() => setSel((s) => s.filter((x) => x !== z))}>Remove</Button></div>); })}</Grid>
      <div className="kit-seg-row">{CITIES.filter((c) => !sel.includes(c[1])).map(([n, z]) => <Button key={z} small kind="ghost" icon="add" onClick={() => setSel((s) => [...s, z])}>{n}</Button>)}</div>
    </div>
  );
}

// ---------------------------------------------------------------- work hours
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export function WorkHours() {
  const [days, setDays] = useSaved('hours.days', [{ d: 'Monday', a: '09:00', b: '17:00', br: 30 }, { d: 'Tuesday', a: '09:00', b: '17:00', br: 30 }, { d: 'Wednesday', a: '09:00', b: '17:00', br: 30 }, { d: 'Thursday', a: '09:00', b: '17:00', br: 30 }, { d: 'Friday', a: '09:00', b: '17:00', br: 30 }, { d: 'Saturday', a: '', b: '', br: 0 }, { d: 'Sunday', a: '', b: '', br: 0 }]);
  const [rate, setRate] = useState(20);
  const set = (i: number, p: Partial<(typeof days)[0]>) => setDays((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const mins = days.map((x) => (x.a && x.b ? Math.max(0, ((toMin(x.b) - toMin(x.a) + 1440) % 1440) - (x.br || 0)) : 0));
  const total = mins.reduce((a, b) => a + b, 0);
  return (
    <div className="kit">
      <Table head={['Day', 'Start', 'End', 'Break (min)', 'Hours']} rows={days.map((x, i) => [x.d, <input key="a" type="time" value={x.a} onChange={(e) => set(i, { a: e.target.value })} />, <input key="b" type="time" value={x.b} onChange={(e) => set(i, { b: e.target.value })} />, <input key="c" type="number" value={x.br} style={{ width: 80 }} onChange={(e) => set(i, { br: Number(e.target.value) })} />, `${fmt(mins[i] / 60, 2)}`])} />
      <Num label="Pay per hour" value={rate} onChange={setRate} />
      <Stats items={[{ label: 'Hours this week', value: fmt(total / 60, 2) }, { label: 'Pay this week', value: money((total / 60) * (rate || 0)) }, { label: 'Per month (x 4.33)', value: `${fmt((total / 60) * 4.33, 1)} h`, hint: money((total / 60) * 4.33 * (rate || 0)) }]} />
    </div>
  );
}

// ---------------------------------------------------------------- Hijri
export function HijriConverter() {
  const [mode, setMode] = useState('g2h');
  const today = new Date().toISOString().slice(0, 10);
  const [g, setG] = useState(today);
  const [hy, setHy] = useState(1447), [hm, setHm] = useState(1), [hd, setHd] = useState(1);
  const f = (d: Date, cal: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-u-ca-' + cal + '-nu-latn', o).format(d);
  const fromHijri = useMemo(() => { for (let ms = Date.UTC(hy - 579, 0, 1) - 40 * 864e5, n = 0; n < 900; ms += 864e5, n++) { const d = new Date(ms); const p = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d); const v = (k: string) => Number(p.find((x) => x.type === k)?.value); if (v('year') === hy && v('month') === hm && v('day') === hd) return d; } return null; }, [hy, hm, hd]);
  const gd = new Date(g + 'T12:00:00');
  const HM = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Awwal', 'Jumada al-Thani', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qi'dah", 'Dhu al-Hijjah'];
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'g2h', label: 'Gregorian to Hijri' }, { value: 'h2g', label: 'Hijri to Gregorian' }]} />
      {mode === 'g2h' ? <>
        <Field label="Gregorian date"><input type="date" value={g} onChange={(e) => setG(e.target.value)} /></Field>
        {!Number.isNaN(gd.getTime()) ? <div className="kit-box"><div className="kit-big">{f(gd, 'islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' })}</div><p className="muted">{f(gd, 'islamic-umalqura', { weekday: 'long' })} · Umm al-Qura calendar. The actual start of a month depends on moon sighting and may differ by a day.</p></div> : null}
      </> : <>
        <Grid cols={3}><Num label="Day" value={hd} onChange={setHd} min={1} max={30} step={1} /><Pick label="Month" value={String(hm)} onChange={(v) => setHm(Number(v))} options={HM.map((m, i) => ({ value: String(i + 1), label: `${i + 1}. ${m}` }))} /><Num label="Year (AH)" value={hy} onChange={setHy} min={1300} max={1600} step={1} /></Grid>
        <div className="kit-box"><div className="kit-big">{fromHijri ? fromHijri.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'No such date'}</div></div>
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- sleep
export function SleepCalculator() {
  const [mode, setMode] = useState('wake');
  const [t, setT] = useState('07:00');
  const [lat, setLat] = useState(15);
  const base = toMin(t);
  const cyc = [3, 4, 5, 6].map((n) => n * 90);
  const fmtT = (m: number) => { const x = ((m % 1440) + 1440) % 1440; const d = new Date(2000, 0, 1, Math.floor(x / 60), x % 60); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'wake', label: 'I want to wake up at…' }, { value: 'bed', label: 'I am going to bed at…' }]} />
      <Grid cols={2}><Field label={mode === 'wake' ? 'Wake-up time' : 'Bedtime'}><input type="time" value={t} onChange={(e) => setT(e.target.value)} /></Field><Num label="Minutes to fall asleep" value={lat} onChange={setLat} min={0} max={60} step={1} /></Grid>
      <Stats items={cyc.slice().reverse().map((c) => ({ label: `${c / 90} cycles (${c / 60} h)`, value: mode === 'wake' ? fmtT(base - c - (lat || 0)) : fmtT(base + c + (lat || 0)), hint: mode === 'wake' ? 'Go to bed at' : 'Wake up at' }))} />
      <p className="muted">A sleep cycle lasts about 90 minutes. Waking at the end of one cycle usually feels easier. Adults need 7 to 9 hours.</p>
    </div>
  );
}

// ---------------------------------------------------------------- cover letter (a template, not AI)
export function CoverLetter() {
  const [v, setV] = useSaved('cover', { name: '', role: '', company: '', manager: '', years: '', skills: '', why: '', achievement: '', tone: 'formal' });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));
  const hi = v.manager.trim() ? `Dear ${v.manager.trim()},` : 'Dear Hiring Manager,';
  const formal = v.tone === 'formal';
  const text = [hi, '',
    `I am writing to apply for the ${v.role || '[role]'} position at ${v.company || '[company]'}.${v.years ? ` With ${v.years} of experience,` : ''} I believe I can make a strong contribution to your team.`, '',
    v.skills ? `My strengths include ${v.skills}.${v.achievement ? ` ${v.achievement}` : ''}` : v.achievement,
    v.why ? `\n${v.why}` : `\n${formal ? 'I am particularly drawn to' : "I'm really excited about"} ${v.company || '[company]'} and the work you do.`, '',
    formal ? 'Thank you for your time and consideration. I would welcome the opportunity to discuss how my background fits your needs.' : "Thanks for reading. I'd love to chat about how I can help.", '',
    formal ? 'Sincerely,' : 'Best regards,', v.name || '[your name]'].filter((x) => x !== undefined).join('\n').replace(/\n{3,}/g, '\n\n');
  return (
    <div className="kit">
      <Grid cols={2}>
        <Field label="Your name"><input value={v.name} onChange={set('name')} /></Field><Field label="Role you apply for"><input value={v.role} onChange={set('role')} /></Field>
        <Field label="Company"><input value={v.company} onChange={set('company')} /></Field><Field label="Hiring manager (optional)"><input value={v.manager} onChange={set('manager')} /></Field>
        <Field label="Experience, like “5 years in sales”"><input value={v.years} onChange={set('years')} /></Field><Field label="Key skills, comma separated"><input value={v.skills} onChange={set('skills')} /></Field>
      </Grid>
      <Field label="One achievement"><textarea rows={2} value={v.achievement} onChange={set('achievement')} /></Field>
      <Field label="Why this company (optional)"><textarea rows={2} value={v.why} onChange={set('why')} /></Field>
      <Segmented value={v.tone} onChange={(tone) => setV((p) => ({ ...p, tone }))} options={[{ value: 'formal', label: 'Formal' }, { value: 'friendly', label: 'Friendly' }]} />
      <Out value={text} label="Your cover letter" name="cover-letter.txt" rows={14} mono={false} />
    </div>
  );
}

// ---------------------------------------------------------------- availability finder
function windows(s: string): [number, number][] { return s.split(/[,;]/).map((x) => x.trim().split(/\s*[-–to]+\s*/)).filter((p) => p.length === 2 && /\d/.test(p[0]) && /\d/.test(p[1])).map(([a, b]) => [toMin(a.padStart(5, '0')), toMin(b.padStart(5, '0'))] as [number, number]).filter(([a, b]) => b > a); }
export function AvailabilityFinder() {
  const [people, setPeople] = useSaved('avail', [{ n: 'Anna', w: '09:00-12:00, 14:00-17:00' }, { n: 'Ben', w: '10:00-15:00' }, { n: 'Chris', w: '08:00-11:30, 13:00-16:00' }]);
  const set = (i: number, p: Partial<(typeof people)[0]>) => setPeople((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const common = useMemo(() => { let cur: [number, number][] = [[0, 1440]]; for (const p of people) { const w = windows(p.w); const next: [number, number][] = []; for (const [a, b] of cur) for (const [c, d] of w) { const s = Math.max(a, c), e = Math.min(b, d); if (e > s) next.push([s, e]); } cur = next; } return cur.sort((x, y) => x[0] - y[0]); }, [people]);
  const t = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return (
    <div className="kit">
      {people.map((p, i) => <div key={i} className="kit-grid" style={{ gridTemplateColumns: '1fr 3fr auto', alignItems: 'end' }}><Field label={i ? '' : 'Person'}><input value={p.n} onChange={(e) => set(i, { n: e.target.value })} /></Field><Field label={i ? '' : 'Free between (24-hour, like 09:00-12:00, 14:00-17:00)'}><input className="kit-mono" value={p.w} onChange={(e) => set(i, { w: e.target.value })} /></Field><Button small kind="ghost" icon="delete" onClick={() => setPeople((r) => r.filter((_, j) => j !== i))}>{''}</Button></div>)}
      <Button kind="ghost" icon="person_add" onClick={() => setPeople((r) => [...r, { n: `Person ${r.length + 1}`, w: '09:00-17:00' }])}>Add a person</Button>
      <div className="kit-box">{common.length ? <><strong className="kit-good">Everyone is free:</strong>{common.map(([a, b], i) => <div key={i} className="kit-big" style={{ fontSize: '1.5rem' }}>{t(a)} to {t(b)} <span className="muted" style={{ fontSize: '1rem' }}>({fmt((b - a) / 60, 2)} h)</span></div>)}</> : <strong className="kit-warn">There is no time when everyone is free.</strong>}</div>
      <p className="muted">Put everyone's times in the same time zone. Use the Time zone converter first if they differ.</p>
    </div>
  );
}

// ---------------------------------------------------------------- finance
export function CagrCalculator() {
  const [a, setA] = useState(10000), [b, setB] = useState(25000), [y, setY] = useState(5);
  const cagr = (Math.pow(b / a, 1 / Math.max(y, 0.0001)) - 1) * 100;
  return (<div className="kit"><Grid cols={3}><Num label="Starting value" value={a} onChange={setA} /><Num label="Ending value" value={b} onChange={setB} /><Num label="Years" value={y} onChange={setY} /></Grid><Stats items={[{ label: 'CAGR (yearly growth)', value: `${fmt(cagr, 2)}%` }, { label: 'Total growth', value: `${fmt(((b - a) / a) * 100, 2)}%` }, { label: 'Gain', value: money(b - a) }]} /></div>);
}
export function StockProfit() {
  const [buy, setBuy] = useState(100), [sell, setSell] = useState(125), [qty, setQty] = useState(50), [fee, setFee] = useState(10), [tax, setTax] = useState(0);
  const cost = buy * qty + fee, rev = sell * qty - fee, gain = rev - cost, taxed = gain > 0 ? gain * (tax / 100) : 0;
  return (<div className="kit"><Grid cols={3}><Num label="Buy price" value={buy} onChange={setBuy} /><Num label="Sell price" value={sell} onChange={setSell} /><Num label="Shares" value={qty} onChange={setQty} /><Num label="Fee per trade" value={fee} onChange={setFee} /><Num label="Tax on gains" value={tax} onChange={setTax} suffix="%" /></Grid><Stats items={[{ label: 'Profit / loss', value: money(gain) }, { label: 'After tax', value: money(gain - taxed) }, { label: 'Return', value: `${fmt((gain / cost) * 100, 2)}%` }, { label: 'Break-even price', value: money((buy * qty + 2 * fee) / qty) }]} /></div>);
}
export function StockAverage() {
  const [rows, setRows] = useSaved('stockavg', [{ p: 100, q: 10 }, { p: 80, q: 20 }]);
  const [cur, setCur] = useState(90);
  const q = rows.reduce((s, r) => s + (r.q || 0), 0), c = rows.reduce((s, r) => s + (r.q || 0) * (r.p || 0), 0);
  const set = (i: number, p: Partial<(typeof rows)[0]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (<div className="kit">{rows.map((r, i) => <Grid key={i} cols={3}><Num label={i ? '' : 'Price'} value={r.p} onChange={(p) => set(i, { p })} /><Num label={i ? '' : 'Shares'} value={r.q} onChange={(q) => set(i, { q })} /><Button small kind="ghost" icon="delete" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>{''}</Button></Grid>)}<Button kind="ghost" icon="add" onClick={() => setRows((r) => [...r, { p: 0, q: 0 }])}>Add a purchase</Button><Num label="Current price" value={cur} onChange={setCur} /><Stats items={[{ label: 'Average price', value: q ? money(c / q) : '–' }, { label: 'Shares', value: fmt(q, 4) }, { label: 'Invested', value: money(c) }, { label: 'Profit / loss now', value: money(q * cur - c), hint: c ? `${fmt(((q * cur - c) / c) * 100, 2)}%` : '' }]} /></div>);
}
export function DebtSnowball() {
  const [debts, setDebts] = useSaved('snowball', [{ n: 'Card', b: 3000, r: 22, m: 90 }, { n: 'Loan', b: 8000, r: 9, m: 200 }, { n: 'Store card', b: 900, r: 26, m: 35 }]);
  const [extra, setExtra] = useState(150);
  const [method, setMethod] = useState('snowball');
  const set = (i: number, p: Partial<(typeof debts)[0]>) => setDebts((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const plan = useMemo(() => {
    const d = debts.map((x) => ({ ...x, bal: x.b })); let month = 0, interest = 0; const done: [string, number][] = [];
    while (d.some((x) => x.bal > 0.005) && month < 600) {
      month++;
      const order = d.filter((x) => x.bal > 0.005).sort((a, b) => (method === 'snowball' ? a.bal - b.bal : b.r - a.r));
      let pool = extra + 0; for (const x of d) { const i = (x.bal * x.r) / 1200; interest += i; x.bal += i; const pay = Math.min(x.bal, x.m); x.bal -= pay; if (x.bal < 0.005) pool += x.m - pay; }
      for (const x of order) { if (pool <= 0) break; const pay = Math.min(x.bal, pool); x.bal -= pay; pool -= pay; }
      for (const x of d) if (x.bal < 0.005 && !done.find((z) => z[0] === x.n)) done.push([x.n, month]);
    }
    return { month, interest, done, ok: month < 600 };
  }, [debts, extra, method]);
  return (
    <div className="kit">
      <Segmented value={method} onChange={setMethod} options={[{ value: 'snowball', label: 'Snowball (smallest balance first)' }, { value: 'avalanche', label: 'Avalanche (highest interest first)' }]} />
      {debts.map((x, i) => <Grid key={i} cols={4}><Field label={i ? '' : 'Debt'}><input value={x.n} onChange={(e) => set(i, { n: e.target.value })} /></Field><Num label={i ? '' : 'Balance'} value={x.b} onChange={(b) => set(i, { b })} /><Num label={i ? '' : 'Interest %'} value={x.r} onChange={(r) => set(i, { r })} /><Num label={i ? '' : 'Minimum / month'} value={x.m} onChange={(m) => set(i, { m })} /></Grid>)}
      <div className="kit-row"><Button kind="ghost" icon="add" onClick={() => setDebts((r) => [...r, { n: `Debt ${r.length + 1}`, b: 1000, r: 15, m: 40 }])}>Add a debt</Button><Button kind="ghost" icon="delete" onClick={() => setDebts((r) => r.slice(0, -1))}>Remove last</Button></div>
      <Num label="Extra you can pay each month" value={extra} onChange={setExtra} />
      {plan.ok ? <><Stats items={[{ label: 'Debt free in', value: `${Math.floor(plan.month / 12)}y ${plan.month % 12}m` }, { label: 'Total interest', value: money(plan.interest) }]} /><Table head={['Paid off', 'In month']} rows={plan.done.map(([n, m]) => [n, m])} /></> : <p className="kit-warn">With these payments the debts never get paid off. Raise the payments.</p>}
    </div>
  );
}

const IBAN_LEN: Record<string, number> = { AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SE: 24, SI: 19, SK: 24, SM: 27, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20 };
export function IbanValidator() {
  const [t, setT] = useState('');
  const iban = t.replace(/\s/g, '').toUpperCase();
  const r = useMemo(() => {
    if (!iban) return null;
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return { ok: false, msg: 'An IBAN starts with 2 letters and 2 digits.' };
    const len = IBAN_LEN[iban.slice(0, 2)];
    if (!len) return { ok: false, msg: 'Unknown country code.' };
    if (iban.length !== len) return { ok: false, msg: `A ${iban.slice(0, 2)} IBAN has ${len} characters. This has ${iban.length}.` };
    const re = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    let rem = 0; for (const ch of re) rem = (rem * 10 + Number(ch)) % 97;
    return rem === 1 ? { ok: true, msg: `Valid IBAN. Country ${iban.slice(0, 2)}, check digits ${iban.slice(2, 4)}.` } : { ok: false, msg: 'The check digits do not match: there is a typing mistake.' };
  }, [iban]);
  return (<div className="kit"><Field label="IBAN"><input className="kit-mono" value={t} onChange={(e) => setT(e.target.value)} placeholder="PK36 SCBL 0000 0011 2345 6702" /></Field>{r ? <div className="kit-box"><div className={`kit-big ${r.ok ? 'kit-good' : 'kit-warn'}`}>{r.ok ? 'Valid' : 'Not valid'}</div><p>{r.msg}</p>{r.ok ? <Copyable label="Formatted" value={iban.replace(/(.{4})/g, '$1 ').trim()} /> : null}</div> : null}<p className="muted">This checks the format and check digits only. It cannot tell if the account exists.</p></div>);
}
export function CreditCardValidator() {
  const [t, setT] = useState('');
  const n = t.replace(/[\s-]/g, '');
  const brand = /^4/.test(n) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'American Express' : /^6(011|5)/.test(n) ? 'Discover' : /^35/.test(n) ? 'JCB' : /^3(0[0-5]|[68])/.test(n) ? 'Diners Club' : /^62/.test(n) ? 'UnionPay' : 'Unknown';
  const luhn = (() => { let s = 0, alt = false; for (let i = n.length - 1; i >= 0; i--) { let d = Number(n[i]); if (alt) { d *= 2; if (d > 9) d -= 9; } s += d; alt = !alt; } return n.length >= 12 && s % 10 === 0; })();
  return (<div className="kit"><Field label="Card number"><input className="kit-mono" inputMode="numeric" value={t} onChange={(e) => setT(e.target.value.replace(/[^\d\s-]/g, ''))} placeholder="4111 1111 1111 1111" autoComplete="off" /></Field>{n.length >= 6 ? <div className="kit-box"><div className={`kit-big ${/^\d+$/.test(n) && luhn ? 'kit-good' : 'kit-warn'}`}>{/^\d+$/.test(n) && luhn ? 'Passes the number check' : 'Does not pass the number check'}</div><p>Type: {brand} · {n.length} digits</p></div> : null}<p className="muted">The check is the standard Luhn test for typing mistakes. It runs here and the number is not sent anywhere. Use test cards like 4111 1111 1111 1111 while developing.</p></div>);
}
export function TypingTimeCalculator() {
  const [words, setWords] = useState(1000), [wpm, setWpm] = useState(40);
  const m = words / Math.max(1, wpm);
  return (<div className="kit"><Grid cols={2}><Num label="Words to type" value={words} onChange={setWords} /><Num label="Your speed (words per minute)" value={wpm} onChange={setWpm} /></Grid><Stats items={[{ label: 'Time needed', value: m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${fmt(m, 1)} min` }, { label: 'Characters (about)', value: fmt(words * 5.7, 0) }, { label: 'At 60 wpm', value: `${fmt(words / 60, 1)} min` }, { label: 'At 80 wpm', value: `${fmt(words / 80, 1)} min` }]} /></div>);
}
export function NumberBase() {
  const [v, setV] = useState('255'), [base, setBase] = useState('10');
  const n = (() => { const s = v.trim().toLowerCase().replace(/^0[xbo]/, '').replace(/[_\s]/g, ''); if (!s) return null; const b = Number(base); const digits = '0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, b); if ([...s].some((c) => !digits.includes(c))) return NaN; try { let r = 0n; for (const c of s) r = r * BigInt(b) + BigInt(digits.indexOf(c)); return r; } catch { return NaN; } })();
  return (<div className="kit"><Grid cols={2}><Field label="Number"><input className="kit-mono" value={v} onChange={(e) => setV(e.target.value)} /></Field><Pick label="Its base" value={base} onChange={setBase} options={[{ value: '2', label: 'Binary (2)' }, { value: '8', label: 'Octal (8)' }, { value: '10', label: 'Decimal (10)' }, { value: '16', label: 'Hexadecimal (16)' }, { value: '32', label: 'Base 32' }, { value: '36', label: 'Base 36' }]} /></Grid>{typeof n === 'bigint' ? <div className="kit">{[2, 8, 10, 16, 32, 36].map((b) => <Copyable key={b} label={`Base ${b}`} value={n.toString(b).toUpperCase()} />)}</div> : n === null ? null : <p className="kit-warn">That is not a valid number in base {base}.</p>}</div>);
}

// ---------------------------------------------------------------- fun and device tests
const SAMPLES = ['The quick brown fox jumps over the lazy dog while the sun sets slowly behind the distant hills.', 'Practice makes progress, so keep your fingers on the home row and your eyes on the screen.', 'A small team can build great things when everyone cares about the details and shares the work.', 'Typing fast is useful, but typing accurately saves time because you never have to fix mistakes.'];
export function TypingSpeedTest() {
  const [text, setText] = useState(SAMPLES[0]);
  const [typed, setTyped] = useState('');
  const [start, setStart] = useState<number | null>(null);
  const [end, setEnd] = useState<number | null>(null);
  useTick(200, start !== null && end === null);
  const reset = () => { setText(SAMPLES[Math.floor(Math.random() * SAMPLES.length)]); setTyped(''); setStart(null); setEnd(null); };
  const correct = [...typed].filter((c, i) => c === text[i]).length;
  const secs = start ? ((end ?? performance.now()) - start) / 1000 : 0;
  const wpm = secs > 1 ? correct / 5 / (secs / 60) : 0;
  const onChange = (v: string) => { if (end) return; if (!start) setStart(performance.now()); setTyped(v); if (v.length >= text.length) setEnd(performance.now()); };
  return (
    <div className="kit">
      <div className="kit-box kit-mono" style={{ fontSize: '1.15rem', lineHeight: 1.7 }}>{[...text].map((c, i) => <span key={i} style={{ color: i >= typed.length ? undefined : typed[i] === c ? '#17803d' : '#c42b2b', background: i === typed.length ? '#ffe066' : undefined, textDecoration: i < typed.length && typed[i] !== c ? 'underline' : undefined }}>{c}</span>)}</div>
      <textarea className="kit-mono" rows={3} value={typed} onChange={(e) => onChange(e.target.value)} placeholder="Start typing here…" autoFocus disabled={!!end} />
      <Stats items={[{ label: 'Speed', value: `${fmt(wpm, 0)} wpm` }, { label: 'Accuracy', value: typed ? `${fmt((correct / typed.length) * 100, 0)}%` : '–' }, { label: 'Time', value: `${fmt(secs, 1)} s` }]} />
      {end ? <p className="kit-good">Finished! Try again to beat your score.</p> : null}
      <Button icon="restart_alt" onClick={reset}>New test</Button>
    </div>
  );
}
export function ClickSpeedTest() {
  const [secs, setSecs] = useState(10);
  const [clicks, setClicks] = useState(0);
  const [start, setStart] = useState<number | null>(null);
  const [best, setBest] = useSaved('cps.best', 0);
  useTick(100, start !== null);
  const left = start ? Math.max(0, secs - (performance.now() - start) / 1000) : secs;
  const done = start !== null && left === 0;
  const cps = clicks / secs;
  useEffect(() => { if (done && cps > best) setBest(cps); }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="kit">
      <Segmented value={String(secs)} onChange={(v) => { setSecs(Number(v)); setClicks(0); setStart(null); }} options={[{ value: '5', label: '5 s' }, { value: '10', label: '10 s' }, { value: '30', label: '30 s' }, { value: '60', label: '60 s' }]} />
      <button type="button" className="kit-box" style={{ height: 200, fontSize: '1.6rem', fontWeight: 800, cursor: 'pointer', userSelect: 'none' }} disabled={done} onMouseDown={() => { if (!start) setStart(performance.now()); setClicks((c) => c + 1); }}>{done ? 'Time is up' : start ? 'Click!' : 'Click here to start'}</button>
      <Stats items={[{ label: 'Clicks', value: clicks }, { label: 'Clicks per second', value: fmt(done ? cps : start ? clicks / Math.max(0.1, secs - left) : 0, 2) }, { label: 'Time left', value: `${fmt(left, 1)} s` }, { label: 'Best (CPS)', value: fmt(best, 2) }]} />
      <Button kind="ghost" icon="restart_alt" onClick={() => { setClicks(0); setStart(null); }}>Try again</Button>
    </div>
  );
}
export function KeyboardTester() {
  const [last, setLast] = useState<KeyboardEvent | null>(null);
  const [pressed, setPressed] = useState<string[]>([]);
  useEffect(() => {
    const d = (e: KeyboardEvent) => { e.preventDefault(); setLast(e); setPressed((p) => (p.includes(e.code) ? p : [...p, e.code])); };
    window.addEventListener('keydown', d);
    return () => window.removeEventListener('keydown', d);
  }, []);
  const rows = ['Escape F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12', 'Backquote Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace', 'Tab KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Backslash', 'CapsLock KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Enter', 'ShiftLeft KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash ShiftRight', 'ControlLeft MetaLeft AltLeft Space AltRight MetaRight ContextMenu ControlRight', 'ArrowLeft ArrowUp ArrowDown ArrowRight'];
  const label = (c: string) => c.replace('Key', '').replace('Digit', '').replace('Arrow', '').replace('Left', ' L').replace('Right', ' R').replace('Bracket', '[').replace('Backquote', '`').replace('Backslash', '\\').replace('Semicolon', ';').replace('Quote', "'").replace('Comma', ',').replace('Period', '.').replace('Slash', '/').replace('Minus', '-').replace('Equal', '=');
  return (
    <div className="kit">
      <div className="kit-box" style={{ textAlign: 'center', minHeight: 90 }}>{last ? <><div className="kit-big">{last.key === ' ' ? 'Space' : last.key}</div><span className="muted">code {last.code} · keyCode {last.keyCode} · {pressed.length} different keys pressed</span></> : <span className="muted">Press any key on your keyboard.</span>}</div>
      {rows.map((r) => <div key={r} className="kit-row" style={{ gap: 4 }}>{r.split(' ').map((c) => <span key={c} style={{ padding: '8px 10px', minWidth: c === 'Space' ? 220 : 36, textAlign: 'center', border: '1px solid var(--border)', borderRadius: 6, fontSize: '0.78rem', fontWeight: 700, background: pressed.includes(c) ? '#2459e0' : 'var(--surface)', color: pressed.includes(c) ? '#fff' : 'inherit' }}>{label(c)}</span>)}</div>)}
      <Button kind="ghost" icon="restart_alt" onClick={() => { setPressed([]); setLast(null); }}>Clear</Button>
    </div>
  );
}
const rnd = (n: number) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
export function DiceRoller() {
  const [n, setN] = useState(2), [sides, setSides] = useState(6), [rolls, setRolls] = useState<number[]>([]), [hist, setHist] = useState<string[]>([]);
  const roll = () => { const r = Array.from({ length: Math.max(1, Math.min(30, n || 1)) }, () => rnd(sides) + 1); setRolls(r); setHist((h) => [`${r.length}d${sides}: ${r.join(' + ')} = ${r.reduce((a, b) => a + b, 0)}`, ...h].slice(0, 8)); };
  return (
    <div className="kit">
      <Grid cols={3}><Num label="Dice" value={n} onChange={setN} min={1} max={30} step={1} /><Pick label="Sides" value={String(sides)} onChange={(v) => setSides(Number(v))} options={[4, 6, 8, 10, 12, 20, 100].map((s) => ({ value: String(s), label: `d${s}` }))} /><span /></Grid>
      <div className="kit-box" style={{ textAlign: 'center' }}><div className="kit-row" style={{ justifyContent: 'center' }}>{rolls.map((r, i) => <span key={i} className="kit-stat" style={{ minWidth: 64, textAlign: 'center' }}><strong>{r}</strong></span>)}</div>{rolls.length ? <div className="kit-big">Total {rolls.reduce((a, b) => a + b, 0)}</div> : <p className="muted">Press Roll.</p>}</div>
      <Button icon="casino" onClick={roll}>Roll</Button>
      {hist.length ? <Out value={hist.join('\n')} label="History" rows={5} /> : null}
    </div>
  );
}
export function CoinFlip() {
  const [side, setSide] = useState<string | null>(null), [count, setCount] = useState({ Heads: 0, Tails: 0 }), [spin, setSpin] = useState(false);
  const flip = () => { setSpin(true); setTimeout(() => { const s = rnd(2) ? 'Heads' : 'Tails'; setSide(s); setCount((c) => ({ ...c, [s]: c[s as 'Heads'] + 1 })); setSpin(false); }, 600); };
  return (<div className="kit"><div className="kit-box" style={{ textAlign: 'center' }}><div className="kit-big" style={{ fontSize: '4rem', transition: 'transform 0.6s', transform: spin ? 'rotateY(900deg)' : 'none' }}>{side ?? '?'}</div></div><Button icon="monetization_on" onClick={flip} disabled={spin}>Flip the coin</Button><Stats items={[{ label: 'Heads', value: count.Heads }, { label: 'Tails', value: count.Tails }]} /></div>);
}
export function SpinnerWheel() {
  const [items, setItems] = useSaved('wheel', 'Pizza\nBurger\nSushi\nBiryani\nSalad\nTacos');
  const [deg, setDeg] = useState(0), [win, setWin] = useState(''), [spin, setSpin] = useState(false);
  const list = items.split('\n').map((x) => x.trim()).filter(Boolean);
  const n = Math.max(1, list.length);
  const COL = ['#2459e0', '#7c3aed', '#db2777', '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#475569'];
  const go = () => { if (spin || !list.length) return; const pick = rnd(n); const target = 360 * 6 + (360 - (pick * (360 / n) + 180 / n)); setSpin(true); setDeg((d) => d - (d % 360) + target); setTimeout(() => { setWin(list[pick]); setSpin(false); }, 4200); };
  const grad = list.length ? `conic-gradient(${list.map((_, i) => `${COL[i % COL.length]} ${(i * 100) / n}% ${((i + 1) * 100) / n}%`).join(', ')})` : '#ddd';
  return (
    <div className="kit">
      <Grid cols={2}>
        <TextIn value={items} onChange={setItems} rows={9} label="Choices (one per line)" />
        <div style={{ display: 'grid', placeItems: 'center', gap: 10 }}>
          <div style={{ position: 'relative', width: 280, height: 280 }}>
            <div style={{ position: 'absolute', top: -10, left: '50%', transform: 'translateX(-50%)', zIndex: 2, width: 0, height: 0, borderLeft: '12px solid transparent', borderRight: '12px solid transparent', borderTop: '24px solid #111' }} />
            <div style={{ width: '100%', height: '100%', borderRadius: '50%', border: '4px solid #111', background: grad, transform: `rotate(${deg}deg)`, transition: spin ? 'transform 4s cubic-bezier(.17,.67,.12,1)' : 'none', position: 'relative', overflow: 'hidden' }}>
              {list.map((l, i) => <span key={i} style={{ position: 'absolute', left: '50%', top: '50%', transformOrigin: '0 0', transform: `rotate(${(i + 0.5) * (360 / n) - 90}deg) translate(60px, -8px)`, color: '#fff', fontWeight: 800, fontSize: n > 10 ? 10 : 13, whiteSpace: 'nowrap', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</span>)}
            </div>
          </div>
          <Button icon="autorenew" onClick={go} disabled={spin}>Spin</Button>
          {win ? <div className="kit-big">{win}</div> : null}
        </div>
      </Grid>
    </div>
  );
}
export function DeadPixelTest() {
  const COLORS = ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff'];
  const [i, setI] = useState(-1);
  useEffect(() => {
    if (i < 0) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setI(-1); else if (e.key === 'ArrowRight' || e.key === ' ') setI((x) => (x + 1) % COLORS.length); else if (e.key === 'ArrowLeft') setI((x) => (x + COLORS.length - 1) % COLORS.length); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [i]);
  return (
    <div className="kit">
      <p>Fill the screen with solid colors and look for pixels that stay a different color.</p>
      <Button icon="fullscreen" onClick={() => { setI(0); void document.documentElement.requestFullscreen?.().catch(() => undefined); }}>Start the test</Button>
      <p className="muted">Click or press Space or the right arrow for the next color. Esc to stop.</p>
      {i >= 0 ? <div onClick={() => setI((x) => (x + 1) % COLORS.length)} style={{ position: 'fixed', inset: 0, zIndex: 99999, background: COLORS[i], cursor: 'none' }} /> : null}
    </div>
  );
}
