// Translation: the browser's built-in Translator when it has the language pair, else MyMemory.

export const TARGET_LANGS = [
  { iso: 'ur', label: 'Urdu' },
  { iso: 'en', label: 'English' },
  { iso: 'hi', label: 'Hindi' },
  { iso: 'ar', label: 'Arabic' },
  { iso: 'fa', label: 'Persian' },
  { iso: 'zh', label: 'Chinese' },
  { iso: 'es', label: 'Spanish' },
  { iso: 'fr', label: 'French' },
  { iso: 'de', label: 'German' },
  { iso: 'tr', label: 'Turkish' },
  { iso: 'id', label: 'Indonesian' },
];

type TranslatorLike = { translate(text: string): Promise<string>; destroy?: () => void };
type TranslatorStatic = {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
  create(o: { sourceLanguage: string; targetLanguage: string; monitor?: (m: EventTarget) => void }): Promise<TranslatorLike>;
};

function builtIn(): TranslatorStatic | null {
  return 'Translator' in self ? ((self as unknown as { Translator: TranslatorStatic }).Translator ?? null) : null;
}

/** Splits text into pieces of at most `max` characters, at paragraph, sentence or word ends. */
export function chunkText(text: string, max = 450): string[] {
  const out: string[] = [];
  const push = (s: string) => {
    if (s.length <= max) {
      out.push(s);
      return;
    }
    const sentences = s.match(/[^.!?。؟۔]+[.!?。؟۔]*\s*/g) ?? [s];
    let cur = '';
    for (const sen of sentences) {
      if ((cur + sen).length <= max) {
        cur += sen;
        continue;
      }
      if (cur) out.push(cur.trim());
      cur = '';
      if (sen.length <= max) cur = sen;
      else {
        for (const word of sen.split(/(\s+)/)) {
          if ((cur + word).length > max) {
            if (cur.trim()) out.push(cur.trim());
            cur = word.length > max ? '' : word;
            if (word.length > max) for (let i = 0; i < word.length; i += max) out.push(word.slice(i, i + max));
          } else cur += word;
        }
      }
    }
    if (cur.trim()) out.push(cur.trim());
  };
  for (const para of text.split(/\n{2,}/)) {
    const p = para.replace(/\s*\n\s*/g, ' ').trim();
    if (p) push(p);
    out.push('\n\n');
  }
  while (out.length && out[out.length - 1] === '\n\n') out.pop();
  return out;
}

async function myMemory(q: string, from: string, to: string): Promise<string> {
  const pair = (iso: string) => (iso === 'zh' ? 'zh-CN' : iso);
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${pair(from)}|${pair(to)}`;
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error('Could not reach the translation service. Check your connection.');
  }
  if (!res.ok) throw new Error(`The translation service answered ${res.status}. Try again later.`);
  const j = (await res.json()) as { responseData?: { translatedText?: string }; responseStatus?: number | string; responseDetails?: string };
  if (Number(j.responseStatus) !== 200) throw new Error(j.responseDetails || 'The translation service could not translate this.');
  const t = j.responseData?.translatedText ?? '';
  const el = document.createElement('textarea');
  el.innerHTML = t; // decode HTML entities
  return el.value;
}

/** Whether the built-in translator can do this pair (without sending text anywhere). */
export async function canTranslateOnDevice(from: string, to: string): Promise<boolean> {
  const T = builtIn();
  if (!T) return false;
  try {
    const a = await T.availability({ sourceLanguage: from, targetLanguage: to });
    return a !== 'unavailable' && a !== 'no';
  } catch {
    return false;
  }
}

export async function translateText(
  text: string,
  from: string,
  to: string,
  onProgress?: (frac: number) => void,
): Promise<{ text: string; online: boolean }> {
  if (from === to) return { text, online: false };
  const T = builtIn();
  if (T && (await canTranslateOnDevice(from, to))) {
    try {
      const tr = await T.create({ sourceLanguage: from, targetLanguage: to });
      const parts = text.split(/\n{2,}/);
      const out: string[] = [];
      for (const [i, p] of parts.entries()) {
        out.push(p.trim() ? await tr.translate(p) : '');
        onProgress?.((i + 1) / parts.length);
      }
      tr.destroy?.();
      return { text: out.join('\n\n'), online: false };
    } catch (e) {
      console.warn('Built-in translator failed, using the online service', e);
    }
  }
  const chunks = chunkText(text, 450);
  let out = '';
  for (const [i, c] of chunks.entries()) {
    if (c === '\n\n') out = out.trimEnd() + '\n\n';
    else out += (out && !out.endsWith('\n') ? ' ' : '') + (await myMemory(c, from, to));
    onProgress?.((i + 1) / chunks.length);
  }
  return { text: out.trim(), online: true };
}
