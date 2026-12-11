// Business card text -> contact fields, and the .vcf file.
import type { Line } from './ocr';

export type Contact = {
  name: string;
  title: string;
  company: string;
  phones: string;
  email: string;
  website: string;
  address: string;
};

const TITLE_WORDS =
  /\b(manager|director|engineer|ceo|cto|cfo|coo|founder|co-founder|officer|developer|designer|consultant|sales|head|lead|president|vice|specialist|executive|analyst|partner|owner|architect|advisor|adviser|accountant|lawyer|advocate|doctor|dr\.|professor|teacher|agent|representative|coordinator|assistant|supervisor|marketing|chairman|proprietor|administrator|technician|intern|associate|principal)\b/i;
const COMPANY_WORDS =
  /\b(ltd|limited|inc|llc|llp|pvt|private|plc|gmbh|corp|corporation|company|co\.|group|solutions|technologies|technology|tech|studio|studios|enterprises|industries|traders|associates|systems|services|agency|bank|international|consulting|labs|global|foundation|university|college|school|hospital|clinic)\b/i;
const ADDRESS_WORDS =
  /\b(street|st\.|road|rd\.?|avenue|ave\.?|lane|block|floor|suite|plaza|building|bldg|tower|sector|phase|city|town|p\.?o\.? box|box|district|near|opp|main|boulevard|blvd|drive|dr|highway|colony|market|area|nagar|house|office|zip|province|state)\b/i;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const WEB = /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|pk|in|uk|us|de|fr|es|tr|id|ae|sa|info|biz|dev|app|ai|me|edu|gov)(?:\.[a-z]{2})?(?:\/\S*)?)\b/i;
const PHONE = /(\+?\d[\d\s().-]{6,}\d)/g;

export function parseCard(text: string, lines: Line[] = []): Contact {
  const raw = (lines.length ? lines.map((l) => l.text) : text.split('\n')).map((l) => l.trim()).filter(Boolean);
  const heights = new Map<string, number>(lines.map((l) => [l.text.trim(), l.h]));
  const used = new Set<number>();
  const c: Contact = { name: '', title: '', company: '', phones: '', email: '', website: '', address: '' };

  const phones: string[] = [];
  raw.forEach((l, i) => {
    const em = l.match(EMAIL);
    if (em && !c.email) {
      c.email = em[0];
      used.add(i);
    }
    const noEmail = l.replace(EMAIL, ' ');
    const web = noEmail.match(WEB);
    if (web && !c.website && !/@/.test(web[0])) {
      c.website = web[1];
      used.add(i);
    }
    const ph = noEmail.match(PHONE);
    if (ph) {
      for (const p of ph) {
        const digits = p.replace(/\D/g, '');
        if (digits.length >= 7 && digits.length <= 15) phones.push(p.trim());
      }
      const rest = noEmail.replace(PHONE, '').replace(/\b(tel|phone|ph|cell|mobile|mob|fax|whatsapp|office|t|m|p|f)\b[.:]?/gi, '').replace(/[|:,/]/g, '').trim();
      if (ph.length && rest.length < 4) used.add(i);
    }
  });
  c.phones = [...new Set(phones)].join('\n');

  const free = () => raw.map((l, i) => ({ l, i })).filter((x) => !used.has(x.i));

  const titleLine = free().find((x) => TITLE_WORDS.test(x.l) && x.l.length < 60);
  if (titleLine) {
    c.title = titleLine.l;
    used.add(titleLine.i);
  }
  const companyLine = free().find((x) => COMPANY_WORDS.test(x.l));
  if (companyLine) {
    c.company = companyLine.l;
    used.add(companyLine.i);
  }
  const addr = free().filter((x) => ADDRESS_WORDS.test(x.l) || (/\d/.test(x.l) && /,/.test(x.l)));
  if (addr.length) {
    c.address = addr.map((x) => x.l).join(', ');
    addr.forEach((x) => used.add(x.i));
  }
  // name: a short line of letters only, preferring the tallest text
  const nameish = free()
    .filter((x) => /^[\p{L} .'-]{3,40}$/u.test(x.l) && x.l.split(/\s+/).length <= 4 && x.l.split(/\s+/).length >= 1)
    .sort((a, b) => (heights.get(b.l) ?? 0) - (heights.get(a.l) ?? 0) || a.i - b.i);
  if (nameish.length) {
    c.name = nameish[0].l;
    used.add(nameish[0].i);
  }
  if (!c.company) {
    const left = free().filter((x) => /^[\p{L}\d &.'-]{2,50}$/u.test(x.l));
    if (left.length) {
      c.company = left[0].l;
      used.add(left[0].i);
    }
  }
  if (!c.title && titleLine == null) {
    const left = free().find((x) => /^[\p{L} &.,'-]{3,50}$/u.test(x.l));
    if (left && c.name) {
      c.title = left.l;
      used.add(left.i);
    }
  }
  return c;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

export function makeVcf(c: Contact): string {
  const parts = c.name.trim().split(/\s+/);
  const last = parts.length > 1 ? parts[parts.length - 1] : '';
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0] ?? '';
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${esc(last)};${esc(first)};;;`, `FN:${esc(c.name.trim() || c.company.trim() || 'Contact')}`];
  if (c.company.trim()) lines.push(`ORG:${esc(c.company.trim())}`);
  if (c.title.trim()) lines.push(`TITLE:${esc(c.title.trim())}`);
  c.phones
    .split(/\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .forEach((p, i) => lines.push(`TEL;TYPE=${i === 0 ? 'CELL' : 'WORK'}:${p.replace(/[^\d+]/g, '')}`));
  if (c.email.trim()) lines.push(`EMAIL;TYPE=WORK:${c.email.trim()}`);
  if (c.website.trim()) lines.push(`URL:${/^https?:/i.test(c.website) ? c.website.trim() : `https://${c.website.trim()}`}`);
  if (c.address.trim()) lines.push(`ADR;TYPE=WORK:;;${esc(c.address.trim())};;;;`);
  lines.push('END:VCARD');
  return lines.join('\r\n') + '\r\n';
}
