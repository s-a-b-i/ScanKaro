// QR history (localStorage) and reading what a scanned code means.

export type QrEntry = { text: string; format: string; time: number };
const KEY = 'doitall.qrHistory';

export function loadHistory(): QrEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((e) => e && typeof e.text === 'string') : [];
  } catch {
    return [];
  }
}

function saveHistory(list: QrEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 300)));
  } catch {
    /* storage full or blocked */
  }
}

export function addHistory(e: QrEntry) {
  const list = loadHistory();
  if (list[0]?.text === e.text && e.time - list[0].time < 5000) return;
  saveHistory([e, ...list]);
}

export function removeHistory(time: number) {
  saveHistory(loadHistory().filter((e) => e.time !== time));
}

export function clearHistory() {
  saveHistory([]);
}

export type QrKind = 'url' | 'wifi' | 'phone' | 'email' | 'sms' | 'contact' | 'geo' | 'text';

export type QrInfo = {
  kind: QrKind;
  title: string;
  icon: string;
  fields: { label: string; value: string }[];
  action?: { label: string; href: string };
};

/** Splits "A:1;B:2;;" keeping escaped \; inside values. */
function fieldsOf(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  let key = '';
  let val = '';
  let inKey = true;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && i + 1 < body.length) {
      (inKey ? (key += body[++i]) : (val += body[++i]));
      continue;
    }
    if (inKey && ch === ':') inKey = false;
    else if (!inKey && ch === ';') {
      if (key) out[key.toUpperCase()] = out[key.toUpperCase()] ? `${out[key.toUpperCase()]}, ${val}` : val;
      key = '';
      val = '';
      inKey = true;
    } else if (inKey) key += ch;
    else val += ch;
  }
  if (key && !inKey) out[key.toUpperCase()] = val;
  return out;
}

export function parseQr(text: string): QrInfo {
  const t = text.trim();
  if (/^https?:\/\//i.test(t) || /^www\.[^\s]+\.[a-z]{2,}/i.test(t)) {
    const href = /^www\./i.test(t) ? `https://${t}` : t;
    return { kind: 'url', title: 'Link', icon: 'link', fields: [{ label: 'Link', value: t }], action: { label: 'Open link', href } };
  }
  if (/^WIFI:/i.test(t)) {
    const f = fieldsOf(t.slice(5));
    const fields = [{ label: 'Network', value: f.S ?? '' }];
    if (f.P) fields.push({ label: 'Password', value: f.P });
    fields.push({ label: 'Security', value: f.T && f.T !== 'nopass' ? f.T : 'None' });
    if (/^true$/i.test(f.H ?? '')) fields.push({ label: 'Hidden', value: 'Yes' });
    return { kind: 'wifi', title: 'Wi-Fi', icon: 'wifi', fields };
  }
  if (/^tel:/i.test(t)) {
    const n = t.slice(4);
    return { kind: 'phone', title: 'Phone number', icon: 'call', fields: [{ label: 'Number', value: n }], action: { label: 'Call', href: `tel:${n}` } };
  }
  if (/^(smsto|sms):/i.test(t)) {
    const [, num = '', msg = ''] = t.match(/^(?:smsto|sms):([^:?]*)[:?]?(?:body=)?(.*)$/i) ?? [];
    return {
      kind: 'sms',
      title: 'Text message',
      icon: 'sms',
      fields: [
        { label: 'To', value: num },
        { label: 'Message', value: decodeURIComponent(msg.replace(/\+/g, ' ')) },
      ].filter((f) => f.value),
      action: { label: 'Send text', href: `sms:${num}${msg ? `?body=${encodeURIComponent(msg)}` : ''}` },
    };
  }
  if (/^mailto:/i.test(t)) {
    const [addr, q = ''] = t.slice(7).split('?');
    const params = new URLSearchParams(q);
    const fields = [{ label: 'To', value: decodeURIComponent(addr) }];
    if (params.get('subject')) fields.push({ label: 'Subject', value: params.get('subject')! });
    if (params.get('body')) fields.push({ label: 'Message', value: params.get('body')! });
    return { kind: 'email', title: 'Email', icon: 'mail', fields, action: { label: 'Write email', href: t } };
  }
  if (/^MATMSG:/i.test(t)) {
    const f = fieldsOf(t.slice(7));
    const href = `mailto:${f.TO ?? ''}?subject=${encodeURIComponent(f.SUB ?? '')}&body=${encodeURIComponent(f.BODY ?? '')}`;
    return {
      kind: 'email',
      title: 'Email',
      icon: 'mail',
      fields: [
        { label: 'To', value: f.TO ?? '' },
        { label: 'Subject', value: f.SUB ?? '' },
        { label: 'Message', value: f.BODY ?? '' },
      ].filter((x) => x.value),
      action: { label: 'Write email', href },
    };
  }
  if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(t))
    return { kind: 'email', title: 'Email', icon: 'mail', fields: [{ label: 'Address', value: t }], action: { label: 'Write email', href: `mailto:${t}` } };
  if (/^BEGIN:VCARD/i.test(t)) {
    const fields: { label: string; value: string }[] = [];
    const lines = t.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const names: Record<string, string> = { FN: 'Name', ORG: 'Company', TITLE: 'Title', TEL: 'Phone', EMAIL: 'Email', URL: 'Website', ADR: 'Address', NOTE: 'Note' };
    let hasFn = false;
    for (const line of lines) {
      const m = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/i);
      if (!m) continue;
      const key = m[1].toUpperCase();
      let v = m[2].replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
      if (key === 'FN') hasFn = true;
      if (key === 'N' && !hasFn) {
        const [last, first] = v.split(';');
        fields.unshift({ label: 'Name', value: [first, last].filter(Boolean).join(' ') });
        continue;
      }
      if (key === 'ADR' || key === 'ORG') v = v.split(';').filter(Boolean).join(', ');
      if (names[key] && v.trim()) fields.push({ label: names[key], value: v.trim() });
    }
    return { kind: 'contact', title: 'Contact', icon: 'contact_page', fields };
  }
  if (/^MECARD:/i.test(t)) {
    const f = fieldsOf(t.slice(7));
    const fields = [
      { label: 'Name', value: (f.N ?? '').split(',').reverse().join(' ').trim() },
      { label: 'Company', value: f.ORG ?? '' },
      { label: 'Phone', value: f.TEL ?? '' },
      { label: 'Email', value: f.EMAIL ?? '' },
      { label: 'Website', value: f.URL ?? '' },
      { label: 'Address', value: f.ADR ?? '' },
    ].filter((x) => x.value);
    return { kind: 'contact', title: 'Contact', icon: 'contact_page', fields };
  }
  if (/^geo:/i.test(t)) {
    const [lat, lng] = t.slice(4).split(/[,?]/);
    return {
      kind: 'geo',
      title: 'Location',
      icon: 'location_on',
      fields: [{ label: 'Place', value: `${lat}, ${lng}` }],
      action: { label: 'Open map', href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}` },
    };
  }
  if (/^\+?[\d\s()-]{6,}$/.test(t))
    return { kind: 'phone', title: 'Phone number', icon: 'call', fields: [{ label: 'Number', value: t }], action: { label: 'Call', href: `tel:${t.replace(/[^\d+]/g, '')}` } };
  return { kind: 'text', title: 'Text', icon: 'notes', fields: [{ label: 'Text', value: t }] };
}

export function vcardFile(info: QrInfo, text: string) {
  return info.kind === 'contact' && /^BEGIN:VCARD/i.test(text.trim()) ? new Blob([text], { type: 'text/vcard' }) : null;
}
