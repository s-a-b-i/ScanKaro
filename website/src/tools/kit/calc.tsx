// Calculators and converters for everyday use. Everything is computed on this device.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Field, Segmented } from '../../lib/ui';
import { Check, Copyable, Grid, Num, Pick, Stats, Table, fmt, money, useSaved, useTick } from './ui';

// ---------------------------------------------------------------- unit converter
type U = { [unit: string]: number };
const UNITS: Record<string, { label: string; base: U }> = {
  length: { label: 'Length', base: { meter: 1, kilometer: 1000, centimeter: 0.01, millimeter: 0.001, mile: 1609.344, yard: 0.9144, foot: 0.3048, inch: 0.0254, 'nautical mile': 1852 } },
  mass: { label: 'Weight', base: { kilogram: 1, gram: 0.001, milligram: 1e-6, tonne: 1000, pound: 0.45359237, ounce: 0.028349523125, stone: 6.35029318, tola: 0.01166 } },
  volume: { label: 'Volume', base: { liter: 1, milliliter: 0.001, 'cubic meter': 1000, 'US gallon': 3.785411784, 'UK gallon': 4.54609, 'US cup': 0.2365882365, 'US fluid ounce': 0.0295735296, 'US tablespoon': 0.01478676478, 'US teaspoon': 0.00492892159 } },
  area: { label: 'Area', base: { 'square meter': 1, 'square kilometer': 1e6, hectare: 1e4, acre: 4046.8564224, 'square foot': 0.09290304, 'square inch': 0.00064516, 'square yard': 0.83612736, 'square mile': 2589988.110336, marla: 25.2929, kanal: 505.857 } },
  speed: { label: 'Speed', base: { 'meter/second': 1, 'kilometer/hour': 1 / 3.6, 'mile/hour': 0.44704, knot: 0.514444, 'foot/second': 0.3048, mach: 340.29 } },
  time: { label: 'Time', base: { second: 1, millisecond: 0.001, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629746, year: 31556952 } },
  data: { label: 'Data', base: { byte: 1, kilobyte: 1024, megabyte: 1048576, gigabyte: 1073741824, terabyte: 1099511627776, bit: 0.125, kilobit: 128, megabit: 131072 } },
  energy: { label: 'Energy', base: { joule: 1, kilojoule: 1000, calorie: 4.184, kilocalorie: 4184, 'watt hour': 3600, 'kilowatt hour': 3.6e6, BTU: 1055.056 } },
  pressure: { label: 'Pressure', base: { pascal: 1, kilopascal: 1000, bar: 1e5, psi: 6894.757, atmosphere: 101325, mmHg: 133.322 } },
  angle: { label: 'Angle', base: { degree: 1, radian: 180 / Math.PI, gradian: 0.9, turn: 360 } },
  temperature: { label: 'Temperature', base: { celsius: 1, fahrenheit: 1, kelvin: 1 } },
};
const toC = (v: number, u: string) => (u === 'fahrenheit' ? ((v - 32) * 5) / 9 : u === 'kelvin' ? v - 273.15 : v);
const fromC = (c: number, u: string) => (u === 'fahrenheit' ? (c * 9) / 5 + 32 : u === 'kelvin' ? c + 273.15 : c);
export function UnitConverter() {
  const [cat, setCat] = useState('length');
  const [val, setVal] = useState(1);
  const [from, setFrom] = useState('meter');
  const [to, setTo] = useState('foot');
  const units = Object.keys(UNITS[cat].base);
  const pick = (c: string) => { setCat(c); const u = Object.keys(UNITS[c].base); setFrom(u[0]); setTo(u[1] ?? u[0]); };
  const conv = (v: number, a: string, b: string) => (cat === 'temperature' ? fromC(toC(v, a), b) : (v * UNITS[cat].base[a]) / UNITS[cat].base[b]);
  const res = conv(val, from, to);
  return (
    <div className="kit">
      <div className="kit-seg-row">{Object.entries(UNITS).map(([k, v]) => <Button key={k} small kind={cat === k ? 'primary' : 'ghost'} onClick={() => pick(k)}>{v.label}</Button>)}</div>
      <Grid cols={3}>
        <Num label="Value" value={val} onChange={setVal} />
        <Pick label="From" value={from} onChange={setFrom} options={units.map((u) => ({ value: u, label: u }))} />
        <Pick label="To" value={to} onChange={setTo} options={units.map((u) => ({ value: u, label: u }))} />
      </Grid>
      <div className="kit-box"><div className="kit-big">{Number.isFinite(res) ? fmt(res, 8) : '–'}</div><span className="muted">{to}</span> <Button small kind="ghost" icon="swap_horiz" onClick={() => { setFrom(to); setTo(from); setVal(Number(res.toPrecision(10))); }}>Swap</Button></div>
      <Table head={['Unit', `${fmt(val, 6)} ${from} equals`]} rows={units.filter((u) => u !== from).map((u) => [u, fmt(conv(val, from, u), 8)])} />
    </div>
  );
}

// ---------------------------------------------------------------- percentage
export function PercentageCalculator() {
  const [a, setA] = useState(15), [b, setB] = useState(200), [c, setC] = useState(50), [d, setD] = useState(80), [e, setE] = useState(100), [f, setF] = useState(20);
  const Row = ({ children, result }: { children: React.ReactNode; result: string }) => <div className="kit-box kit-row">{children}<span className="kit-grow" /><strong className="kit-big" style={{ fontSize: '1.5rem' }}>{result}</strong></div>;
  return (
    <div className="kit">
      <Row result={fmt((a / 100) * b, 6)}>What is <Num label="" value={a} onChange={setA} suffix="%" /> of <Num label="" value={b} onChange={setB} /> ?</Row>
      <Row result={`${fmt((c / d) * 100, 4)}%`}><Num label="" value={c} onChange={setC} /> is what percent of <Num label="" value={d} onChange={setD} /> ?</Row>
      <Row result={`${fmt(((f - e) / Math.abs(e)) * 100, 4)}%`}>Change from <Num label="" value={e} onChange={setE} /> to <Num label="" value={f} onChange={setF} /></Row>
      <Table head={['Increase / decrease', 'Result']} rows={[[`${fmt(b, 4)} + ${fmt(a, 4)}%`, fmt(b * (1 + a / 100), 6)], [`${fmt(b, 4)} − ${fmt(a, 4)}%`, fmt(b * (1 - a / 100), 6)]]} />
    </div>
  );
}

// ---------------------------------------------------------------- dates
const dstr = (d: Date) => d.toISOString().slice(0, 10);
function ymd(a: Date, b: Date) {
  let y = b.getFullYear() - a.getFullYear(), m = b.getMonth() - a.getMonth(), d = b.getDate() - a.getDate();
  if (d < 0) { m--; d += new Date(b.getFullYear(), b.getMonth(), 0).getDate(); }
  if (m < 0) { y--; m += 12; }
  return { y, m, d };
}
export function DateCalculator() {
  const [s, setS] = useState(dstr(new Date()));
  const [e, setE] = useState(dstr(new Date(Date.now() + 30 * 864e5)));
  const [add, setAdd] = useState(90);
  const A = new Date(s + 'T00:00:00'), B = new Date(e + 'T00:00:00');
  const ok = !Number.isNaN(A.getTime()) && !Number.isNaN(B.getTime());
  const [lo, hi] = A <= B ? [A, B] : [B, A];
  const days = ok ? Math.round((hi.getTime() - lo.getTime()) / 864e5) : 0;
  const biz = (() => { let n = 0; for (let i = 0; i < days; i++) { const x = new Date(lo.getTime() + i * 864e5).getDay(); if (x !== 0 && x !== 6) n++; } return n; })();
  const x = ok ? ymd(lo, hi) : { y: 0, m: 0, d: 0 };
  const r = new Date(A.getTime() + add * 864e5);
  return (
    <div className="kit">
      <Grid cols={2}>
        <Field label="From"><input type="date" value={s} onChange={(v) => setS(v.target.value)} /></Field>
        <Field label="To"><input type="date" value={e} onChange={(v) => setE(v.target.value)} /></Field>
      </Grid>
      {ok ? <Stats items={[{ label: 'Difference', value: `${x.y}y ${x.m}m ${x.d}d` }, { label: 'Total days', value: fmt(days, 0) }, { label: 'Weeks', value: fmt(days / 7, 1) }, { label: 'Working days', value: fmt(biz, 0), hint: 'Monday to Friday' }]} /> : null}
      <div className="kit-box kit"><strong>Add or subtract days from the first date</strong><Num label="Days (negative to go back)" value={add} onChange={setAdd} step={1} />{ok && Number.isFinite(add) ? <p className="kit-big" style={{ fontSize: '1.4rem' }}>{r.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p> : null}</div>
    </div>
  );
}

export function AgeCalculator() {
  const [dob, setDob] = useState('');
  const [on, setOn] = useState(dstr(new Date()));
  const a = new Date(dob + 'T00:00:00'), b = new Date(on + 'T00:00:00');
  const ok = dob && !Number.isNaN(a.getTime()) && !Number.isNaN(b.getTime()) && a <= b;
  const x = ok ? ymd(a, b) : null;
  const next = ok ? (() => { const n = new Date(b.getFullYear(), a.getMonth(), a.getDate()); if (n < b) n.setFullYear(n.getFullYear() + 1); return n; })() : null;
  return (
    <div className="kit">
      <Grid cols={2}><Field label="Date of birth"><input type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></Field><Field label="Age on"><input type="date" value={on} onChange={(e) => setOn(e.target.value)} /></Field></Grid>
      {x && next ? <>
        <div className="kit-box"><div className="kit-big">{x.y} years, {x.m} months, {x.d} days</div></div>
        <Stats items={[{ label: 'Total months', value: fmt(x.y * 12 + x.m, 0) }, { label: 'Total weeks', value: fmt((b.getTime() - a.getTime()) / 6048e5, 0) }, { label: 'Total days', value: fmt((b.getTime() - a.getTime()) / 864e5, 0) }, { label: 'Next birthday', value: `${Math.round((next.getTime() - b.getTime()) / 864e5)} days`, hint: next.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) }]} />
      </> : <p className="muted">{dob ? 'The birth date must be before the other date.' : 'Pick a date of birth.'}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- financial
export function FinancialCalculator() {
  const [mode, setMode] = useState('compound');
  const [p, setP] = useState(10000), [r, setR] = useState(7), [y, setY] = useState(10), [m, setM] = useState(200), [n, setN] = useState(12);
  const [cost, setCost] = useState(1000), [gain, setGain] = useState(1300), [price, setPrice] = useState(100), [pct, setPct] = useState(10), [tax, setTax] = useState(8);
  const rate = r / 100;
  const comp = useMemo(() => { const rows: (string | number)[][] = []; let bal = p, put = p; const mr = rate / n; for (let i = 1; i <= Math.min(50, y); i++) { for (let k = 0; k < n; k++) { bal = bal * (1 + mr) + (m * 12) / n; } put += m * 12; rows.push([i, money(put), money(bal - put), money(bal)]); } return { rows, bal, put }; }, [p, rate, y, m, n]);
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'compound', label: 'Compound interest' }, { value: 'simple', label: 'Simple interest' }, { value: 'roi', label: 'Return on investment' }, { value: 'discount', label: 'Discount, tax and tip' }]} />
      {mode === 'compound' ? <>
        <Grid cols={3}><Num label="Starting amount" value={p} onChange={setP} /><Num label="Yearly rate" value={r} onChange={setR} suffix="%" /><Num label="Years" value={y} onChange={setY} max={50} /><Num label="Added every month" value={m} onChange={setM} /><Pick label="Compounded" value={String(n)} onChange={(v) => setN(Number(v))} options={[{ value: '1', label: 'Yearly' }, { value: '4', label: 'Quarterly' }, { value: '12', label: 'Monthly' }, { value: '365', label: 'Daily' }]} /></Grid>
        <Stats items={[{ label: 'Final balance', value: money(comp.bal) }, { label: 'You put in', value: money(comp.put) }, { label: 'Interest earned', value: money(comp.bal - comp.put) }]} />
        <Table head={['Year', 'Total put in', 'Interest', 'Balance']} rows={comp.rows} />
      </> : null}
      {mode === 'simple' ? <><Grid cols={3}><Num label="Amount" value={p} onChange={setP} /><Num label="Yearly rate" value={r} onChange={setR} suffix="%" /><Num label="Years" value={y} onChange={setY} /></Grid><Stats items={[{ label: 'Interest', value: money(p * rate * y) }, { label: 'Total', value: money(p + p * rate * y) }]} /></> : null}
      {mode === 'roi' ? <><Grid cols={2}><Num label="Amount invested" value={cost} onChange={setCost} /><Num label="Value now" value={gain} onChange={setGain} /><Num label="Years held" value={y} onChange={setY} /></Grid><Stats items={[{ label: 'Profit', value: money(gain - cost) }, { label: 'Return', value: `${fmt(((gain - cost) / cost) * 100, 2)}%` }, { label: 'Per year (compound)', value: `${fmt((Math.pow(gain / cost, 1 / Math.max(y, 0.0001)) - 1) * 100, 2)}%` }]} /></> : null}
      {mode === 'discount' ? <><Grid cols={3}><Num label="Price" value={price} onChange={setPrice} /><Num label="Discount" value={pct} onChange={setPct} suffix="%" /><Num label="Tax or tip" value={tax} onChange={setTax} suffix="%" /></Grid><Stats items={[{ label: 'After discount', value: money(price * (1 - pct / 100)), hint: `you save ${money(price * pct / 100)}` }, { label: 'Tax or tip', value: money((price * (1 - pct / 100) * tax) / 100) }, { label: 'Final price', value: money(price * (1 - pct / 100) * (1 + tax / 100)) }]} /></> : null}
    </div>
  );
}

export function LoanCalculator() {
  const [amt, setAmt] = useState(250000), [rate, setRate] = useState(6.5), [yrs, setYrs] = useState(25), [extra, setExtra] = useState(0), [all, setAll] = useState(false);
  const r = useMemo(() => {
    const n = Math.round(yrs * 12), i = rate / 1200;
    const pay = i ? (amt * i) / (1 - Math.pow(1 + i, -n)) : amt / n;
    const rows: (string | number)[][] = [];
    let bal = amt, tot = 0, k = 0;
    while (bal > 0.005 && k < 1200) { k++; const int = bal * i; let pr = pay + extra - int; if (pr > bal) pr = bal; bal -= pr; tot += int; rows.push([k, money(pr + int), money(pr), money(int), money(Math.max(0, bal))]); }
    return { pay, rows, interest: tot, months: k };
  }, [amt, rate, yrs, extra]);
  return (
    <div className="kit">
      <Grid cols={4}><Num label="Loan amount" value={amt} onChange={setAmt} /><Num label="Yearly rate" value={rate} onChange={setRate} suffix="%" /><Num label="Years" value={yrs} onChange={setYrs} /><Num label="Extra each month" value={extra} onChange={setExtra} /></Grid>
      <Stats items={[{ label: 'Monthly payment', value: money(r.pay) }, { label: 'Total interest', value: money(r.interest) }, { label: 'Total paid', value: money(amt + r.interest) }, { label: 'Paid off in', value: `${Math.floor(r.months / 12)}y ${r.months % 12}m` }]} />
      <Check label="Show every month" checked={all} onChange={setAll} />
      <Table head={['Month', 'Payment', 'Principal', 'Interest', 'Balance']} rows={all ? r.rows : r.rows.slice(0, 12)} />
    </div>
  );
}

// ---------------------------------------------------------------- math (safe expression parser, no eval)
function evaluate(src: string, deg: boolean): number {
  const t = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+|[-+*/^%(),!]/gi);
  if (!t) throw new Error('Type a calculation.');
  let i = 0;
  const rad = (x: number) => (deg ? (x * Math.PI) / 180 : x);
  const back = (x: number) => (deg ? (x * 180) / Math.PI : x);
  const F: Record<string, (x: number) => number> = { sin: (x) => Math.sin(rad(x)), cos: (x) => Math.cos(rad(x)), tan: (x) => Math.tan(rad(x)), asin: (x) => back(Math.asin(x)), acos: (x) => back(Math.acos(x)), atan: (x) => back(Math.atan(x)), sqrt: Math.sqrt, cbrt: Math.cbrt, ln: Math.log, log: Math.log10, log2: Math.log2, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, exp: Math.exp };
  const fact = (n: number) => { if (n < 0 || !Number.isInteger(n) || n > 170) throw new Error('Factorial needs a whole number from 0 to 170.'); let r = 1; for (let k = 2; k <= n; k++) r *= k; return r; };
  const peek = () => t[i];
  const expr = (): number => { let v = term(); while (peek() === '+' || peek() === '-') v = t[i++] === '+' ? v + term() : v - term(); return v; };
  const term = (): number => { let v = pow(); while (peek() === '*' || peek() === '/' || peek() === '%') { const o = t[i++]; const r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; };
  const pow = (): number => { const b = unary(); if (peek() === '^') { i++; return Math.pow(b, pow()); } return b; };
  const unary = (): number => { if (peek() === '-') { i++; return -unary(); } if (peek() === '+') { i++; return unary(); } return post(); };
  const post = (): number => { let v = atom(); while (peek() === '!') { i++; v = fact(v); } return v; };
  const atom = (): number => {
    const x = t[i++];
    if (x === undefined) throw new Error('The calculation ends too soon.');
    if (x === '(') { const v = expr(); if (t[i++] !== ')') throw new Error('A bracket is not closed.'); return v; }
    if (/^[\d.]/.test(x)) return Number(x);
    const l = x.toLowerCase();
    if (l === 'pi') return Math.PI;
    if (l === 'e') return Math.E;
    if (F[l]) { if (t[i++] !== '(') throw new Error(`${x} needs brackets, like ${x}(2).`); const v = expr(); if (t[i++] !== ')') throw new Error('A bracket is not closed.'); return F[l](v); }
    throw new Error(`I don't know “${x}”.`);
  };
  const v = expr();
  if (i < t.length) throw new Error(`Unexpected “${t[i]}”.`);
  return v;
}
export function MathCalculator() {
  const [ex, setEx] = useState('');
  const [deg, setDeg] = useState(true);
  const [hist, setHist] = useSaved<string[]>('math.history', []);
  const r = useMemo(() => { if (!ex.trim()) return { v: '', err: '' }; try { const v = evaluate(ex, deg); return { v: Number.isFinite(v) ? String(Number(v.toPrecision(14))) : 'undefined', err: '' }; } catch (e) { return { v: '', err: (e as Error).message }; } }, [ex, deg]);
  const keys = ['7', '8', '9', '÷', '(', '4', '5', '6', '×', ')', '1', '2', '3', '-', '^', '0', '.', '%', '+', '!', 'sin(', 'cos(', 'tan(', 'sqrt(', 'ln(', 'log(', 'π', 'e', 'abs(', 'exp('];
  const input = useRef<HTMLInputElement>(null);
  const commit = () => { if (r.v) setHist((h) => [`${ex} = ${r.v}`, ...h].slice(0, 12)); };
  return (
    <div className="kit">
      <Field label="Calculation"><input ref={input} className="kit-mono" style={{ fontSize: '1.3rem' }} value={ex} onChange={(e) => setEx(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && commit()} placeholder="e.g. 12.5% × (3 + 4)^2 / sqrt(9)" autoFocus /></Field>
      <div className="kit-box"><div className="kit-big">{r.v || '0'}</div>{r.err ? <span className="kit-warn">{r.err}</span> : null}</div>
      <div className="kit-row"><Check label="Angles in degrees" checked={deg} onChange={setDeg} /><span className="kit-grow" /><Button small kind="ghost" onClick={() => setEx((v) => v.slice(0, -1))}>Backspace</Button><Button small kind="ghost" onClick={() => setEx('')}>Clear</Button><Button small onClick={commit}>Save to history</Button></div>
      <div className="kit-keypad">{keys.map((k) => <button key={k} type="button" onClick={() => { setEx((v) => v + k); input.current?.focus(); }}>{k}</button>)}</div>
      {hist.length ? <div className="kit-box kit">{hist.map((h, i) => <Copyable key={i} value={h} />)}<Button small kind="ghost" onClick={() => setHist([])}>Clear history</Button></div> : null}
    </div>
  );
}

// ---------------------------------------------------------------- statistics
export function StatisticsCalculator() {
  const [t, setT] = useState('');
  const nums = useMemo(() => (t.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi) ?? []).map(Number), [t]);
  const s = useMemo(() => {
    if (!nums.length) return null;
    const a = [...nums].sort((x, y) => x - y), n = a.length, sum = a.reduce((x, y) => x + y, 0), mean = sum / n;
    const q = (p: number) => { const k = (n - 1) * p, f = Math.floor(k); return a[f] + (a[Math.min(n - 1, f + 1)] - a[f]) * (k - f); };
    const ss = a.reduce((x, y) => x + (y - mean) ** 2, 0);
    const freq = new Map<number, number>(); a.forEach((x) => freq.set(x, (freq.get(x) ?? 0) + 1));
    const mx = Math.max(...freq.values());
    return { n, sum, mean, med: q(0.5), q1: q(0.25), q3: q(0.75), min: a[0], max: a[n - 1], range: a[n - 1] - a[0], pvar: ss / n, svar: n > 1 ? ss / (n - 1) : NaN, mode: mx > 1 ? [...freq.entries()].filter(([, c]) => c === mx).map(([v]) => v).join(', ') : 'none' };
  }, [nums]);
  return (
    <div className="kit">
      <Field label="Numbers (separated by spaces, commas or new lines)"><textarea className="kit-mono" rows={5} value={t} onChange={(e) => setT(e.target.value)} placeholder="4, 8, 15, 16, 23, 42" /></Field>
      {s ? <Stats items={[{ label: 'Count', value: s.n }, { label: 'Sum', value: fmt(s.sum, 6) }, { label: 'Mean', value: fmt(s.mean, 6) }, { label: 'Median', value: fmt(s.med, 6) }, { label: 'Mode', value: s.mode }, { label: 'Min', value: fmt(s.min, 6) }, { label: 'Max', value: fmt(s.max, 6) }, { label: 'Range', value: fmt(s.range, 6) }, { label: 'Lower quartile', value: fmt(s.q1, 6) }, { label: 'Upper quartile', value: fmt(s.q3, 6) }, { label: 'Std deviation (sample)', value: fmt(Math.sqrt(s.svar), 6) }, { label: 'Std deviation (population)', value: fmt(Math.sqrt(s.pvar), 6) }, { label: 'Variance (sample)', value: fmt(s.svar, 6) }]} /> : <p className="muted">Type some numbers.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- health
export function HealthCalculator() {
  const [metric, setMetric] = useState(true);
  const [sex, setSex] = useState('m');
  const [age, setAge] = useState(30), [h, setH] = useState(175), [w, setW] = useState(70), [ft, setFt] = useState(5), [inch, setInch] = useState(9), [lb, setLb] = useState(154);
  const [act, setAct] = useState('1.55');
  const cm = metric ? h : (ft * 12 + inch) * 2.54, kg = metric ? w : lb * 0.45359237;
  const bmi = kg / (cm / 100) ** 2;
  const cat = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy weight' : bmi < 30 ? 'Overweight' : 'Obese';
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === 'm' ? 5 : -161);
  const lo = 18.5 * (cm / 100) ** 2, hi = 24.9 * (cm / 100) ** 2;
  const show = (x: number) => (metric ? `${fmt(x, 1)} kg` : `${fmt(x / 0.45359237, 0)} lb`);
  const ok = cm > 50 && kg > 10;
  return (
    <div className="kit">
      <Segmented value={metric ? 'm' : 'i'} onChange={(v) => setMetric(v === 'm')} options={[{ value: 'm', label: 'Metric (cm, kg)' }, { value: 'i', label: 'US (ft, lb)' }]} />
      <Grid cols={4}>
        <Pick label="Sex" value={sex} onChange={setSex} options={[{ value: 'm', label: 'Male' }, { value: 'f', label: 'Female' }]} />
        <Num label="Age" value={age} onChange={setAge} min={10} max={110} />
        {metric ? <><Num label="Height" value={h} onChange={setH} suffix="cm" /><Num label="Weight" value={w} onChange={setW} suffix="kg" /></> : <><Num label="Feet" value={ft} onChange={setFt} /><Num label="Inches" value={inch} onChange={setInch} /><Num label="Weight" value={lb} onChange={setLb} suffix="lb" /></>}
      </Grid>
      {ok ? <>
        <Stats items={[{ label: 'BMI', value: fmt(bmi, 1), hint: cat }, { label: 'Healthy weight range', value: `${show(lo)} to ${show(hi)}` }, { label: 'Resting calories (BMR)', value: `${fmt(bmr, 0)} kcal` }, { label: 'Water a day', value: `${fmt(kg * 0.033, 1)} L` }]} />
        <Pick label="How active are you?" value={act} onChange={setAct} options={[{ value: '1.2', label: 'Little or no exercise' }, { value: '1.375', label: 'Light (1–3 days a week)' }, { value: '1.55', label: 'Moderate (3–5 days a week)' }, { value: '1.725', label: 'Very active (6–7 days a week)' }, { value: '1.9', label: 'Extra active (physical job)' }]} />
        <Stats items={[{ label: 'Maintain weight', value: `${fmt(bmr * Number(act), 0)} kcal` }, { label: 'Lose about 0.5 kg a week', value: `${fmt(bmr * Number(act) - 500, 0)} kcal` }, { label: 'Gain about 0.5 kg a week', value: `${fmt(bmr * Number(act) + 500, 0)} kcal` }]} />
      </> : null}
      <p className="muted">General guidance only, not medical advice.</p>
    </div>
  );
}

// ---------------------------------------------------------------- roman numerals
const ROM: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function RomanNumerals() {
  const [v, setV] = useState('2026');
  const r = useMemo(() => {
    const s = v.trim().toUpperCase();
    if (/^\d+$/.test(s)) { let n = Number(s); if (n < 1 || n > 3999) return { out: 'Use a number from 1 to 3999.', ok: false }; let o = ''; for (const [x, l] of ROM) while (n >= x) { o += l; n -= x; } return { out: o, ok: true }; }
    if (/^[IVXLCDM]+$/.test(s)) { let n = 0, i = 0; for (const [x, l] of ROM) while (s.startsWith(l, i)) { n += x; i += l.length; } return i === s.length ? { out: String(n), ok: true } : { out: 'That is not a valid Roman numeral.', ok: false }; }
    return { out: '', ok: true };
  }, [v]);
  return (
    <div className="kit">
      <Field label="A number (1–3999) or a Roman numeral"><input className="kit-mono" style={{ fontSize: '1.3rem' }} value={v} onChange={(e) => setV(e.target.value)} /></Field>
      <div className="kit-box"><div className={`kit-big${r.ok ? '' : ' kit-warn'}`}>{r.out || '–'}</div></div>
      <Table head={['Symbol', 'Value']} rows={[['I', 1], ['V', 5], ['X', 10], ['L', 50], ['C', 100], ['D', 500], ['M', 1000]]} />
    </div>
  );
}

// ---------------------------------------------------------------- cooking
const VOL: U = { milliliter: 1, liter: 1000, teaspoon: 4.92892, tablespoon: 14.7868, 'fluid ounce': 29.5735, cup: 236.588, pint: 473.176, quart: 946.353, gallon: 3785.41 };
const WGT: U = { gram: 1, kilogram: 1000, ounce: 28.3495, pound: 453.592 };
const DENS: Record<string, number> = { 'Water or milk': 1, 'All-purpose flour': 0.53, Sugar: 0.85, 'Brown sugar': 0.93, 'Powdered sugar': 0.56, Butter: 0.96, Honey: 1.42, Rice: 0.78, Oats: 0.34, 'Cocoa powder': 0.46, Salt: 1.2, 'Vegetable oil': 0.92 };
export function CookingConverter() {
  const [val, setVal] = useState(1), [from, setFrom] = useState('cup'), [to, setTo] = useState('gram'), [ing, setIng] = useState('All-purpose flour');
  const all = { ...VOL, ...WGT };
  const ml = (u: string, v: number) => (VOL[u] ? v * VOL[u] : (v * WGT[u]) / DENS[ing]);
  const res = VOL[to] ? ml(from, val) / VOL[to] : ml(from, val) * DENS[ing] / WGT[to];
  const same = (VOL[from] && VOL[to]) || (WGT[from] && WGT[to]);
  const direct = same ? (VOL[from] ? (val * VOL[from]) / VOL[to] : (val * WGT[from]) / WGT[to]) : res;
  return (
    <div className="kit">
      <Grid cols={4}><Num label="Amount" value={val} onChange={setVal} /><Pick label="From" value={from} onChange={setFrom} options={Object.keys(all).map((u) => ({ value: u, label: u }))} /><Pick label="To" value={to} onChange={setTo} options={Object.keys(all).map((u) => ({ value: u, label: u }))} /><Pick label="Ingredient (for cups to grams)" value={ing} onChange={setIng} options={Object.keys(DENS).map((u) => ({ value: u, label: u }))} /></Grid>
      <div className="kit-box"><div className="kit-big">{fmt(direct, 3)} {to}</div></div>
      <Table head={['Oven', '°C', '°F', 'Gas mark']} rows={[['Very cool', 120, 250, '½'], ['Slow', 150, 300, 2], ['Moderate', 180, 350, 4], ['Hot', 200, 400, 6], ['Very hot', 230, 450, 8]]} />
    </div>
  );
}

// ---------------------------------------------------------------- home improvement
export function HomeImprovement() {
  const [mode, setMode] = useState('paint');
  const [L, setL] = useState(5), [Wd, setW] = useState(4), [H, setH] = useState(2.6), [doors, setDoors] = useState(2), [coats, setCoats] = useState(2), [cover, setCover] = useState(10);
  const [tw, setTw] = useState(30), [th, setTh] = useState(30), [waste, setWaste] = useState(10), [pack, setPack] = useState(1.44), [gap, setGap] = useState(0);
  const walls = 2 * (L + Wd) * H - doors * 1.9;
  const floor = L * Wd;
  const tileArea = ((tw + gap / 10) * (th + gap / 10)) / 10000;
  const tiles = Math.ceil((floor * (1 + waste / 100)) / tileArea);
  return (
    <div className="kit">
      <Segmented value={mode} onChange={setMode} options={[{ value: 'paint', label: 'Paint' }, { value: 'tile', label: 'Tiles' }, { value: 'floor', label: 'Flooring' }]} />
      <Grid cols={4}><Num label="Room length (m)" value={L} onChange={setL} /><Num label="Room width (m)" value={Wd} onChange={setW} />{mode === 'paint' ? <><Num label="Wall height (m)" value={H} onChange={setH} /><Num label="Doors and windows" value={doors} onChange={setDoors} hint="about 1.9 m² each" /></> : null}</Grid>
      {mode === 'paint' ? <><Grid cols={2}><Num label="Coats" value={coats} onChange={setCoats} min={1} max={5} step={1} /><Num label="Coverage (m² per liter)" value={cover} onChange={setCover} /></Grid><Stats items={[{ label: 'Wall area', value: `${fmt(walls, 1)} m²` }, { label: 'Paint needed', value: `${fmt((walls * coats) / cover, 1)} L`, hint: `${Math.ceil((walls * coats) / cover / 5)} × 5 L tins` }]} /></> : null}
      {mode === 'tile' ? <><Grid cols={4}><Num label="Tile width (cm)" value={tw} onChange={setTw} /><Num label="Tile length (cm)" value={th} onChange={setTh} /><Num label="Grout gap (mm)" value={gap} onChange={setGap} /><Num label="Waste" value={waste} onChange={setWaste} suffix="%" /></Grid><Stats items={[{ label: 'Floor area', value: `${fmt(floor, 1)} m²` }, { label: 'Tiles needed', value: tiles, hint: `including ${waste}% spare` }]} /></> : null}
      {mode === 'floor' ? <><Grid cols={2}><Num label="Waste" value={waste} onChange={setWaste} suffix="%" /><Num label="Pack covers (m²)" value={pack} onChange={setPack} /></Grid><Stats items={[{ label: 'Floor area', value: `${fmt(floor, 1)} m²` }, { label: 'To buy', value: `${fmt(floor * (1 + waste / 100), 1)} m²`, hint: `${Math.ceil((floor * (1 + waste / 100)) / pack)} packs` }]} /></> : null}
    </div>
  );
}

// ---------------------------------------------------------------- GPA
const GRADES: Record<string, number> = { 'A+': 4, A: 4, 'A-': 3.7, 'B+': 3.3, B: 3, 'B-': 2.7, 'C+': 2.3, C: 2, 'C-': 1.7, 'D+': 1.3, D: 1, F: 0 };
export function GpaCalculator() {
  const [rows, setRows] = useSaved('gpa.rows', [{ n: 'Course 1', g: 'A', c: 3 }, { n: 'Course 2', g: 'B+', c: 3 }, { n: 'Course 3', g: 'A-', c: 4 }]);
  const cred = rows.reduce((s, r) => s + (r.c || 0), 0);
  const pts = rows.reduce((s, r) => s + (GRADES[r.g] ?? 0) * (r.c || 0), 0);
  const set = (i: number, p: Partial<(typeof rows)[0]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div className="kit">
      {rows.map((r, i) => (
        <div key={i} className="kit-grid c4" style={{ gridTemplateColumns: '2fr 1fr 1fr auto', alignItems: 'end' }}>
          <Field label={i ? '' : 'Course'}><input value={r.n} onChange={(e) => set(i, { n: e.target.value })} /></Field>
          <Pick label={i ? '' : 'Grade'} value={r.g} onChange={(g) => set(i, { g })} options={Object.keys(GRADES).map((g) => ({ value: g, label: g }))} />
          <Num label={i ? '' : 'Credits'} value={r.c} onChange={(c) => set(i, { c })} min={0} step={0.5} />
          <Button small kind="ghost" icon="delete" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>{''}</Button>
        </div>
      ))}
      <Button kind="ghost" icon="add" onClick={() => setRows((r) => [...r, { n: `Course ${r.length + 1}`, g: 'A', c: 3 }])}>Add a course</Button>
      <Stats items={[{ label: 'GPA (4.0 scale)', value: cred ? fmt(pts / cred, 2) : '–' }, { label: 'Credits', value: fmt(cred, 1) }, { label: 'Quality points', value: fmt(pts, 1) }]} />
    </div>
  );
}

// ---------------------------------------------------------------- zakat
export function ZakatCalculator() {
  const [v, setV] = useSaved('zakat', { cash: 0, gold: 0, silver: 0, goldPrice: 70, silverPrice: 0.9, invest: 0, biz: 0, owed: 0, debts: 0, basis: 'silver' });
  const set = (k: keyof typeof v) => (n: number) => setV((p) => ({ ...p, [k]: Number.isNaN(n) ? 0 : n }));
  const assets = v.cash + v.gold * v.goldPrice + v.silver * v.silverPrice + v.invest + v.biz + v.owed;
  const net = Math.max(0, assets - v.debts);
  const nisab = v.basis === 'gold' ? 87.48 * v.goldPrice : 612.36 * v.silverPrice;
  const due = net >= nisab && nisab > 0 ? net * 0.025 : 0;
  return (
    <div className="kit">
      <Grid cols={3}>
        <Num label="Cash and bank savings" value={v.cash} onChange={set('cash')} /><Num label="Gold you own (grams)" value={v.gold} onChange={set('gold')} /><Num label="Silver you own (grams)" value={v.silver} onChange={set('silver')} />
        <Num label="Price of 1 g gold (your currency)" value={v.goldPrice} onChange={set('goldPrice')} /><Num label="Price of 1 g silver" value={v.silverPrice} onChange={set('silverPrice')} /><Num label="Shares and investments" value={v.invest} onChange={set('invest')} />
        <Num label="Business stock and goods for sale" value={v.biz} onChange={set('biz')} /><Num label="Money owed to you (likely to be paid)" value={v.owed} onChange={set('owed')} /><Num label="Debts and bills due now" value={v.debts} onChange={set('debts')} />
      </Grid>
      <Pick label="Nisab (minimum) based on" value={v.basis} onChange={(basis) => setV((p) => ({ ...p, basis }))} options={[{ value: 'silver', label: 'Silver, 612.36 g (lower, most commonly used)' }, { value: 'gold', label: 'Gold, 87.48 g' }]} />
      <Stats items={[{ label: 'Zakatable wealth', value: money(net) }, { label: 'Nisab', value: money(nisab) }, { label: 'Zakat due (2.5%)', value: money(due), hint: net >= nisab && nisab > 0 ? 'Your wealth is above the nisab' : 'Below the nisab: no zakat is due' }]} />
      <p className="muted">Zakat is due on wealth held for one lunar year. Check the current gold and silver prices, and ask a scholar if your case is complicated.</p>
    </div>
  );
}

// ---------------------------------------------------------------- currency (rates from a public service, cached for an hour)
export function CurrencyConverter() {
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [err, setErr] = useState('');
  const [when, setWhen] = useState('');
  const [amt, setAmt] = useState(100), [from, setFrom] = useState('USD'), [to, setTo] = useState('PKR');
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const c = JSON.parse(localStorage.getItem('doitall.rates') || 'null');
        if (c && Date.now() - c.t < 36e5) { setRates(c.r); setWhen(new Date(c.t).toLocaleString()); return; }
        const res = await fetch('https://open.er-api.com/v6/latest/USD');
        const j = await res.json();
        if (!live) return;
        if (j.result !== 'success') throw new Error('The rates service did not answer.');
        localStorage.setItem('doitall.rates', JSON.stringify({ t: Date.now(), r: j.rates }));
        setRates(j.rates); setWhen(new Date().toLocaleString());
      } catch {
        const c = JSON.parse(localStorage.getItem('doitall.rates') || 'null');
        if (c) { setRates(c.r); setWhen(new Date(c.t).toLocaleString() + ' (saved earlier)'); } else setErr('Could not load exchange rates. Check your connection.');
      }
    })();
    return () => { live = false; };
  }, []);
  const codes = rates ? Object.keys(rates).sort() : [];
  const res = rates ? (amt / rates[from]) * rates[to] : NaN;
  return (
    <div className="kit">
      {err ? <p className="kit-warn">{err}</p> : null}
      <Grid cols={3}><Num label="Amount" value={amt} onChange={setAmt} /><Pick label="From" value={from} onChange={setFrom} options={codes.map((c) => ({ value: c, label: c }))} /><Pick label="To" value={to} onChange={setTo} options={codes.map((c) => ({ value: c, label: c }))} /></Grid>
      <div className="kit-box"><div className="kit-big">{rates ? `${fmt(res, 4)} ${to}` : 'Loading rates…'}</div>{rates ? <span className="muted">1 {from} = {fmt(rates[to] / rates[from], 6)} {to}</span> : null} <Button small kind="ghost" icon="swap_horiz" onClick={() => { setFrom(to); setTo(from); }}>Swap</Button></div>
      <p className="muted">Rates from open.er-api.com{when ? `, updated ${when}` : ''}. For information only, not for trading.</p>
    </div>
  );
}

// ---------------------------------------------------------------- time zones
const ZONES = (() => { try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone'); } catch { return ['UTC', 'America/New_York', 'Europe/London', 'Asia/Karachi', 'Asia/Dubai', 'Asia/Tokyo', 'Australia/Sydney']; } })();
export function TimeZoneConverter() {
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [src, setSrc] = useState(local);
  const [at, setAt] = useState(() => { const d = new Date(); d.setSeconds(0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); });
  const [picked, setPicked] = useSaved<string[]>('tz.list', ['UTC', 'America/New_York', 'Europe/London', 'Asia/Karachi', 'Asia/Dubai', 'Asia/Tokyo']);
  const [add, setAdd] = useState('');
  // Turn "this wall-clock time in the source zone" into an instant.
  const instant = useMemo(() => {
    const [d, t] = at.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
    const guess = Date.UTC(y, mo - 1, da, h, mi);
    const off = (ms: number) => { const p = new Intl.DateTimeFormat('en-US', { timeZone: src, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms)); const g = (k: string) => Number(p.find((x) => x.type === k)?.value); return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - ms; };
    return guess - off(guess - off(guess));
  }, [at, src]);
  const show = (z: string) => ({ t: new Intl.DateTimeFormat([], { timeZone: z, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(instant)), o: new Intl.DateTimeFormat('en', { timeZone: z, timeZoneName: 'shortOffset' }).formatToParts(new Date(instant)).find((p) => p.type === 'timeZoneName')?.value ?? '' });
  return (
    <div className="kit">
      <Grid cols={2}><Field label="Date and time"><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field><Pick label="In this time zone" value={src} onChange={setSrc} options={ZONES.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))} /></Grid>
      <Table head={['Time zone', 'Local time', 'Offset', '']} rows={picked.map((z) => { const s = show(z); return [z.replace(/_/g, ' '), s.t, s.o, <Button key={z} small kind="ghost" onClick={() => setPicked((p) => p.filter((x) => x !== z))}>Remove</Button>]; })} />
      <div className="kit-row"><Pick label="Add a place" value={add || ZONES[0]} onChange={setAdd} options={ZONES.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))} /><Button kind="ghost" icon="add" onClick={() => setPicked((p) => (p.includes(add || ZONES[0]) ? p : [...p, add || ZONES[0]]))}>Add</Button></div>
    </div>
  );
}

// ---------------------------------------------------------------- pomodoro and countdown
function beep() { try { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 880; g.gain.setValueAtTime(0.2, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 1.2); o.start(); o.stop(c.currentTime + 1.2); } catch { /* no sound */ } }
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function PomodoroTimer() {
  const [cfg, setCfg] = useSaved('pomo', { work: 25, short: 5, long: 15, every: 4 });
  const [phase, setPhase] = useState<'work' | 'short' | 'long'>('work');
  const [left, setLeft] = useState(cfg.work * 60);
  const [run, setRun] = useState(false);
  const [done, setDone] = useState(0);
  const end = useRef(0);
  useTick(250, run);
  const dur = (p: typeof phase) => (p === 'work' ? cfg.work : p === 'short' ? cfg.short : cfg.long) * 60;
  const remain = run ? Math.max(0, (end.current - Date.now()) / 1000) : left;
  useEffect(() => {
    if (!run || remain > 0) return;
    beep();
    const nd = phase === 'work' ? done + 1 : done;
    if (phase === 'work') setDone(nd);
    const next = phase === 'work' ? (nd % cfg.every === 0 ? 'long' : 'short') : 'work';
    setPhase(next); setLeft(dur(next)); end.current = Date.now() + dur(next) * 1000;
  });
  useEffect(() => { document.title = run ? `${clock(remain)} ${phase === 'work' ? 'Focus' : 'Break'}` : 'Pomodoro timer - DoItAll'; return () => { document.title = 'DoItAll'; }; }, [Math.floor(remain), run, phase]);
  const toggle = () => { if (run) { setLeft(remain); setRun(false); } else { end.current = Date.now() + left * 1000; setRun(true); } };
  const reset = (p = phase) => { setRun(false); setPhase(p); setLeft(dur(p)); };
  return (
    <div className="kit">
      <div className="kit-seg-row">{(['work', 'short', 'long'] as const).map((p) => <Button key={p} small kind={phase === p ? 'primary' : 'ghost'} onClick={() => reset(p)}>{p === 'work' ? 'Focus' : p === 'short' ? 'Short break' : 'Long break'}</Button>)}</div>
      <div className="kit-box" style={{ textAlign: 'center' }}><div className="kit-big" style={{ fontSize: '5rem', fontVariantNumeric: 'tabular-nums' }}>{clock(remain)}</div><p className="muted">{done} focus session{done === 1 ? '' : 's'} done today</p><div className="kit-row" style={{ justifyContent: 'center' }}><Button icon={run ? 'pause' : 'play_arrow'} onClick={toggle}>{run ? 'Pause' : 'Start'}</Button><Button kind="ghost" icon="restart_alt" onClick={() => reset()}>Reset</Button></div></div>
      <Grid cols={4}><Num label="Focus (min)" value={cfg.work} onChange={(work) => setCfg({ ...cfg, work: work || 1 })} min={1} step={1} /><Num label="Short break" value={cfg.short} onChange={(short) => setCfg({ ...cfg, short: short || 1 })} min={1} step={1} /><Num label="Long break" value={cfg.long} onChange={(long) => setCfg({ ...cfg, long: long || 1 })} min={1} step={1} /><Num label="Long break after" value={cfg.every} onChange={(every) => setCfg({ ...cfg, every: every || 2 })} min={2} step={1} /></Grid>
      <p className="muted">Keep this tab open. A sound plays when a session ends.</p>
    </div>
  );
}

export function CountdownTimer() {
  const [mode, setMode] = useState('date');
  const [target, setTarget] = useSaved('count.target', '');
  const [mins, setMins] = useState(10);
  const [run, setRun] = useState(false);
  const end = useRef(0);
  useTick(250, true);
  const t = mode === 'date' ? new Date(target).getTime() : end.current;
  const left = Number.isFinite(t) && (mode === 'date' ? target : run) ? Math.max(0, t - Date.now()) : NaN;
  const finished = Number.isFinite(left) && left === 0;
  const fired = useRef(false);
  useEffect(() => { if (finished && !fired.current) { fired.current = true; beep(); } if (!finished) fired.current = false; });
  const s = left / 1000;
  return (
    <div className="kit">
      <Segmented value={mode} onChange={(v) => { setMode(v); setRun(false); }} options={[{ value: 'date', label: 'Until a date' }, { value: 'timer', label: 'Timer' }]} />
      {mode === 'date' ? <Field label="Date and time"><input type="datetime-local" value={target} onChange={(e) => setTarget(e.target.value)} /></Field> : <div className="kit-row"><Num label="Minutes" value={mins} onChange={setMins} min={0.1} /><Button icon="play_arrow" onClick={() => { end.current = Date.now() + mins * 60000; setRun(true); }}>Start</Button><Button kind="ghost" onClick={() => setRun(false)}>Stop</Button></div>}
      <div className="kit-box" style={{ textAlign: 'center' }}>
        {Number.isFinite(s) ? (finished ? <div className="kit-big">Time is up!</div> : <div className="kit-big" style={{ fontSize: '3rem', fontVariantNumeric: 'tabular-nums' }}>{s >= 86400 ? `${Math.floor(s / 86400)}d ` : ''}{String(Math.floor((s % 86400) / 3600)).padStart(2, '0')}:{String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:{String(Math.floor(s % 60)).padStart(2, '0')}</div>) : <p className="muted">Pick a date or start a timer.</p>}
      </div>
    </div>
  );
}
