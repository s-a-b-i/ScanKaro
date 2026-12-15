// "Page" tab: tools that work on the tab you are looking at.
import { $, h, icon, toast, copy, downloadBlob, safeName, activeTab, inPage, fmtBytes } from './dom.js';
import { zip } from './zip.js';

const TILES = [
  { id: 'images', icon: 'image', label: 'Images', note: 'Save every picture' },
  { id: 'media', icon: 'smart_display', label: 'Video & audio', note: 'Find and save media' },
  { id: 'shot', icon: 'screenshot_monitor', label: 'Screenshot', note: 'Visible or full page' },
  { id: 'text', icon: 'article', label: 'Page text', note: 'Copy or save as .txt' },
  { id: 'links', icon: 'link', label: 'Links', note: 'List, filter, export' },
  { id: 'colors', icon: 'palette', label: 'Colors', note: 'Palette and picker' },
  { id: 'pdf', icon: 'picture_as_pdf', label: 'Save as PDF', note: 'Print the page' },
  { id: 'offline', icon: 'download_for_offline', label: 'Save page', note: 'One file, works offline' },
];

export async function renderPage(root, openWorkbench) {
  const { tab, ok } = await activeTab();
  root.replaceChildren();
  if (!ok) {
    root.append(h('div.empty', {}, icon('web_asset_off'), h('p', { text: 'Open a normal web page, then click DoItAll again.' }), h('small', { text: 'The browser does not let extensions work on its own pages or on the extension store.' })));
    return;
  }
  let host = '';
  try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch {}
  const home = h('div.pg');
  const view = h('div.pg-view', { hidden: true });
  root.append(home, view);

  home.append(
    h('div.site', {}, tab.favIconUrl ? h('img', { src: tab.favIconUrl, width: 18, height: 18, alt: '' }) : icon('public'), h('span', { text: tab.title || host })),
    h('div.tiles', {}, TILES.map((t) => h('button.tile', { type: 'button', onclick: () => open(t.id) }, icon(t.icon), h('strong', { text: t.label }), h('small', { text: t.note })))),
  );

  const back = () => { view.hidden = true; home.hidden = false; view.replaceChildren(); };
  async function open(id) {
    home.hidden = true; view.hidden = false;
    const t = TILES.find((x) => x.id === id);
    const body = h('div.pg-body');
    view.replaceChildren(h('div.pg-top', {}, h('button.icon', { type: 'button', onclick: back, 'aria-label': 'Back', title: 'Back' }, icon('arrow_back')), h('strong', { text: t.label })), body);
    try { await VIEWS[id](body, tab, host, openWorkbench); } catch (e) { body.replaceChildren(h('p.err', { text: `Could not do that on this page. ${e?.message || ''}` })); }
  }
}

// ---------------------------------------------------------------- images
function collectImages() {
  const out = new Map();
  const add = (raw, w, h, kind) => {
    if (!raw) return;
    let url;
    try { url = new URL(raw, location.href).href; } catch { return; }
    if (!/^(https?:|data:image)/.test(url)) return;
    if (!out.has(url)) out.set(url, { url, w: w || 0, h: h || 0, kind });
  };
  for (const i of document.images) add(i.currentSrc || i.src, i.naturalWidth, i.naturalHeight, 'img');
  for (const s of document.querySelectorAll('picture source[srcset], img[srcset]')) {
    const last = s.getAttribute('srcset').split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean).pop();
    add(last, 0, 0, 'srcset');
  }
  for (const v of document.querySelectorAll('video[poster]')) add(v.poster, 0, 0, 'poster');
  for (const m of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"],link[rel~="icon"],link[rel="apple-touch-icon"]')) add(m.content || m.href, 0, 0, 'meta');
  let n = 0;
  for (const el of document.querySelectorAll('*')) {
    if (++n > 6000) break;
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none') for (const m of bg.matchAll(/url\(["']?([^"')]+)["']?\)/g)) add(m[1], 0, 0, 'bg');
  }
  return [...out.values()];
}

const extOf = (url, type) => {
  const m = /\.(jpe?g|png|gif|webp|avif|svg|bmp|ico)(?:$|[?#])/i.exec(url.split('?')[0] + '?');
  if (m) return m[1].toLowerCase().replace('jpeg', 'jpg');
  if (type && /image\/(\w+)/.test(type)) return RegExp.$1.replace('jpeg', 'jpg');
  return 'jpg';
};
const nameOf = (url, i, type) => {
  let base = 'image';
  if (!url.startsWith('data:')) try { base = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'image').replace(/\.[a-z0-9]{2,5}$/i, ''); } catch {}
  return `${String(i + 1).padStart(3, '0')}-${safeName(base, 'image').slice(0, 60)}.${extOf(url, type)}`;
};

async function imagesView(body, tab, host) {
  body.append(h('p.muted', { text: 'Looking for pictures on this page…' }));
  const found = await inPage(tab.id, collectImages);
  const items = (found || []).map((x) => ({ ...x, on: true })).sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));
  body.replaceChildren();
  if (!items.length) return body.append(h('p.empty-line', { text: 'No images found on this page.' }));

  let minSide = 100;
  const grid = h('div.igrid');
  const count = h('span.muted');
  const sizeSel = h('select', { 'aria-label': 'Minimum size', onchange: (e) => { minSide = Number(e.target.value); draw(); } },
    [['0', 'Any size'], ['100', '100 px +'], ['300', '300 px +'], ['600', '600 px +']].map(([v, l]) => h('option', { value: v, text: l, selected: v === '100' })));
  const shown = () => items.filter((i) => !minSide || Math.max(i.w, i.h) >= minSide || (!i.w && !i.h && minSide <= 100));
  const sel = () => shown().filter((i) => i.on);

  const status = h('span.muted');
  const btnDl = h('button.btn', { type: 'button', onclick: download }, icon('download'), 'Download');
  const btnZip = h('button.btn.alt', { type: 'button', onclick: toZip }, icon('folder_zip'), 'ZIP');

  function draw() {
    grid.replaceChildren(...shown().map((i) => {
      const img = h('img', { src: i.url, loading: 'lazy', alt: '', referrerPolicy: 'no-referrer' });
      img.addEventListener('load', () => { if (!i.w) { i.w = img.naturalWidth; i.h = img.naturalHeight; } label.textContent = i.w ? `${i.w}×${i.h}` : ''; if (minSide) { count.textContent = ''; } });
      img.addEventListener('error', () => cell.classList.add('bad'));
      const label = h('span.dim', { text: i.w ? `${i.w}×${i.h}` : '' });
      const cb = h('input', { type: 'checkbox', checked: i.on, 'aria-label': 'Select', onchange: (e) => { i.on = e.target.checked; sync(); } });
      const cell = h('label.icell', { title: i.url }, img, cb, label);
      return cell;
    }));
    sync();
  }
  function sync() {
    const s = sel();
    count.textContent = `${s.length} of ${shown().length} selected`;
    btnDl.disabled = btnZip.disabled = !s.length;
  }

  async function download() {
    const s = sel().filter((i) => !i.url.startsWith('blob:'));
    let n = 0;
    for (const [k, i] of s.entries()) {
      try { await chrome.downloads.download({ url: i.url, filename: `DoItAll/${safeName(host)}/${nameOf(i.url, k)}`, conflictAction: 'uniquify' }); n++; } catch {}
      status.textContent = `Saving ${n} of ${s.length}…`;
    }
    status.textContent = '';
    toast(`${n} image${n === 1 ? '' : 's'} saved to Downloads/DoItAll/${host}`);
  }

  async function toZip() {
    const s = sel();
    // Reading the files into one ZIP needs permission to fetch from the sites that host them.
    const origins = ['https://*/*', 'http://*/*'];
    if (!(await chrome.permissions.contains({ origins }))) {
      toast('Allow access to fetch the images, then press ZIP again');
      await chrome.permissions.request({ origins });
      return;
    }
    const files = [];
    for (const [k, i] of s.entries()) {
      status.textContent = `Fetching ${k + 1} of ${s.length}…`;
      try {
        const res = await fetch(i.url);
        if (!res.ok) continue;
        const blob = await res.blob();
        files.push({ name: nameOf(i.url, k, blob.type), data: new Uint8Array(await blob.arrayBuffer()) });
      } catch {}
    }
    status.textContent = '';
    if (!files.length) return toast('None of the images could be fetched');
    await downloadBlob(zip(files), `DoItAll/${safeName(host)}-images.zip`);
    toast(`ZIP with ${files.length} images saved`);
  }

  body.append(
    h('div.bar', {}, sizeSel, h('button.link', { type: 'button', onclick: () => { shown().forEach((i) => (i.on = true)); draw(); } }, 'All'), h('button.link', { type: 'button', onclick: () => { shown().forEach((i) => (i.on = false)); draw(); } }, 'None'), h('span.grow'), count),
    grid,
    h('div.bar.foot', {}, btnDl, btnZip, h('button.link', { type: 'button', onclick: () => copy(sel().map((i) => i.url).join('\n'), 'Links copied') }, 'Copy links'), h('span.grow'), status),
  );
  draw();
}

// ---------------------------------------------------------------- video and audio
function collectMedia() {
  const out = new Map();
  const add = (raw, kind, extra = {}) => {
    if (!raw) return;
    let url;
    try { url = new URL(raw, location.href).href; } catch { return; }
    if (!out.has(url)) out.set(url, { url, kind, ...extra });
  };
  for (const v of document.querySelectorAll('video')) {
    add(v.currentSrc || v.src, 'video', { duration: v.duration || 0, w: v.videoWidth, h: v.videoHeight });
    for (const s of v.querySelectorAll('source')) add(s.src, 'video');
  }
  for (const a of document.querySelectorAll('audio')) {
    add(a.currentSrc || a.src, 'audio', { duration: a.duration || 0 });
    for (const s of a.querySelectorAll('source')) add(s.src, 'audio');
  }
  for (const a of document.querySelectorAll('a[href]')) {
    if (/\.(mp4|webm|mkv|mov|m4v|mp3|m4a|aac|wav|ogg|opus|flac)(\?|#|$)/i.test(a.href)) add(a.href, /\.(mp3|m4a|aac|wav|ogg|opus|flac)(\?|#|$)/i.test(a.href) ? 'audio' : 'video');
  }
  for (const m of document.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:audio"]')) add(m.content, m.getAttribute('property').includes('audio') ? 'audio' : 'video');
  return [...out.values()];
}

const SITES = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|vimeo\.com|dailymotion\.com|reddit\.com|soundcloud\.com|twitch\.tv|pinterest\.[a-z.]+|linkedin\.com|bilibili\.com)$/i;

async function mediaView(body, tab, host, openWorkbench) {
  const items = (await inPage(tab.id, collectMedia)) || [];
  body.replaceChildren();
  let hostname = '';
  try { hostname = new URL(tab.url).hostname; } catch {}
  if (SITES.test(hostname))
    body.append(h('div.hero', {}, icon('download'), h('div', {}, h('strong', { text: 'Save this page’s video or audio' }), h('small', { text: `${host} · pick quality, or audio only` })), h('button.btn', { type: 'button', onclick: () => openWorkbench(`/tool/videoDownloader?url=${encodeURIComponent(tab.url)}`) }, 'Open')));
  const direct = items.filter((i) => /^https?:/.test(i.url));
  const other = items.filter((i) => !/^https?:/.test(i.url));
  if (!direct.length && !other.length && !SITES.test(hostname)) body.append(h('p.empty-line', { text: 'No video or audio found on this page.' }));
  const row = (i) => {
    const streamy = /\.m3u8|\.mpd/i.test(i.url);
    const name = decodeURIComponent((i.url.split('?')[0].split('/').pop() || i.kind)).slice(0, 60) || i.kind;
    return h('div.mrow', {}, icon(i.kind === 'audio' ? 'music_note' : 'movie'), h('div.mtext', {}, h('strong', { text: name }), h('small', { text: [i.kind, i.w ? `${i.w}×${i.h}` : '', i.duration ? `${Math.round(i.duration)} s` : '', streamy ? 'stream' : ''].filter(Boolean).join(' · ') })),
      streamy
        ? h('button.btn.alt', { type: 'button', onclick: () => openWorkbench(`/tool/videoDownloader?url=${encodeURIComponent(i.url)}`) }, 'Save')
        : h('button.btn', { type: 'button', onclick: () => chrome.downloads.download({ url: i.url, filename: `DoItAll/${safeName(host)}/${safeName(name)}`, conflictAction: 'uniquify' }).then(() => toast('Saving…')).catch(() => toast('The site does not allow saving this file')) }, 'Save'),
      h('button.icon', { type: 'button', title: 'Copy link', 'aria-label': 'Copy link', onclick: () => copy(i.url, 'Link copied') }, icon('content_copy')));
  };
  if (direct.length) body.append(h('div.list', {}, direct.map(row)));
  if (other.length) body.append(h('p.muted', { text: `${other.length} more play from a protected stream on this page. Use the button above when the site is supported.` }));
}

// ---------------------------------------------------------------- screenshot
async function shotView(body, tab) {
  const status = h('p.muted');
  const out = h('div.shot');
  const doVisible = async () => {
    status.textContent = 'Capturing…';
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    status.textContent = '';
    const blob = await (await fetch(url)).blob();
    out.replaceChildren(
      h('img', { src: url, alt: 'Screenshot' }),
      h('div.bar', {}, h('button.btn', { type: 'button', onclick: () => downloadBlob(blob, `DoItAll/screenshot-${stamp()}.png`).then(() => toast('Saved')) }, icon('download'), 'Save PNG'),
        h('button.btn.alt', { type: 'button', onclick: () => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(() => toast('Copied'), () => toast('Could not copy')) }, icon('content_copy'), 'Copy')),
    );
  };
  const progress = (m) => { if (m?.type === 'fullshot-progress') status.textContent = `Capturing… ${m.done} of ${m.total}`; };
  chrome.runtime.onMessage.addListener(progress);
  const doFull = async () => {
    status.textContent = 'Capturing… keep this window open';
    out.replaceChildren();
    const res = await chrome.runtime.sendMessage({ type: 'fullshot', tabId: tab.id, windowId: tab.windowId, host: new URL(tab.url).hostname });
    status.textContent = '';
    if (res?.ok) out.replaceChildren(h('p.okline', {}, icon('check_circle'), `Saved to Downloads/DoItAll${res.scaled ? ' (very long pages are shrunk to fit)' : ''}`));
    else out.replaceChildren(h('p.err', { text: res?.error || 'The page could not be captured.' }));
  };
  body.append(
    h('div.two', {}, h('button.btn.big', { type: 'button', onclick: () => doVisible().catch((e) => (status.textContent = e.message)) }, icon('crop_free'), 'Visible area'), h('button.btn.big.alt', { type: 'button', onclick: () => doFull().catch((e) => (status.textContent = e.message)) }, icon('vertical_align_center'), 'Full page')),
    status, out,
  );
}
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');

// ---------------------------------------------------------------- text
function pageText(selectionOnly) {
  const sel = String(getSelection() || '').trim();
  if (selectionOnly) return { text: sel, hasSel: !!sel };
  const root = document.querySelector('article, main, [role="main"]') || document.body;
  return { text: (root.innerText || '').replace(/\n{3,}/g, '\n\n').trim(), hasSel: !!sel };
}
async function textView(body, tab, host) {
  const first = await inPage(tab.id, pageText, [false]);
  let selOnly = false;
  const area = h('textarea', { readOnly: true, 'aria-label': 'Page text' });
  const stats = h('span.muted');
  const fill = (t) => { area.value = t; const words = t.trim() ? t.trim().split(/\s+/).length : 0; stats.textContent = `${words.toLocaleString()} words · ${t.length.toLocaleString()} characters · ${Math.max(1, Math.round(words / 220))} min read`; };
  fill(first?.text || '');
  const toggle = h('label.chk', {}, h('input', { type: 'checkbox', disabled: !first?.hasSel, onchange: async (e) => { selOnly = e.target.checked; fill((await inPage(tab.id, pageText, [selOnly]))?.text || ''); } }), 'Selected text only');
  body.append(h('div.bar', {}, toggle, h('span.grow'), stats), area,
    h('div.bar.foot', {}, h('button.btn', { type: 'button', onclick: () => copy(area.value, 'Text copied') }, icon('content_copy'), 'Copy'),
      h('button.btn.alt', { type: 'button', onclick: () => downloadBlob(new Blob([area.value], { type: 'text/plain' }), `DoItAll/${safeName(tab.title || host)}.txt`).then(() => toast('Saved')) }, icon('download'), 'Save .txt')));
}

// ---------------------------------------------------------------- links
function collectLinks() {
  const seen = new Set();
  const out = [];
  for (const a of document.querySelectorAll('a[href]')) {
    let url;
    try { url = new URL(a.href); } catch { continue; }
    if (!/^(https?:|mailto:|tel:)/.test(url.protocol) || seen.has(url.href)) continue;
    seen.add(url.href);
    out.push({ url: url.href, text: (a.innerText || a.title || a.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 90), external: url.hostname !== location.hostname && /^https?:/.test(url.protocol) });
  }
  return out;
}
async function linksView(body, tab, host) {
  const links = (await inPage(tab.id, collectLinks)) || [];
  let q = '';
  let kind = 'all';
  const list = h('div.list.tall');
  const count = h('span.muted');
  const filtered = () => links.filter((l) => (kind === 'all' || (kind === 'ext') === l.external) && (!q || `${l.text} ${l.url}`.toLowerCase().includes(q)));
  const draw = () => {
    const f = filtered();
    count.textContent = `${f.length} of ${links.length}`;
    list.replaceChildren(...f.slice(0, 400).map((l) => h('a.lrow', { href: l.url, target: '_blank', rel: 'noreferrer' }, h('strong', { text: l.text || l.url }), h('small', { text: l.url }))));
    if (!f.length) list.append(h('p.empty-line', { text: 'No links match.' }));
  };
  body.append(
    h('div.bar', {}, h('input.grow', { type: 'search', placeholder: 'Filter links', oninput: (e) => { q = e.target.value.toLowerCase(); draw(); } }),
      h('select', { onchange: (e) => { kind = e.target.value; draw(); } }, [['all', 'All'], ['int', 'This site'], ['ext', 'Other sites']].map(([v, l]) => h('option', { value: v, text: l })))),
    list,
    h('div.bar.foot', {}, h('button.btn', { type: 'button', onclick: () => copy(filtered().map((l) => l.url).join('\n'), 'Links copied') }, icon('content_copy'), 'Copy'),
      h('button.btn.alt', { type: 'button', onclick: () => downloadBlob(new Blob(['text,url\n' + filtered().map((l) => `"${l.text.replace(/"/g, '""')}","${l.url}"`).join('\n')], { type: 'text/csv' }), `DoItAll/${safeName(host)}-links.csv`).then(() => toast('Saved')) }, icon('download'), 'CSV'), h('span.grow'), count),
  );
  draw();
}

// ---------------------------------------------------------------- colors
function pageColors() {
  const count = new Map();
  const hex = (c) => {
    const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?\)/.exec(c);
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
    return '#' + [m[1], m[2], m[3]].map((x) => Math.round(Number(x)).toString(16).padStart(2, '0')).join('');
  };
  let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (++n > 4000) break;
    const s = getComputedStyle(el);
    if (s.display === 'none') continue;
    for (const c of [s.color, s.backgroundColor, s.borderTopColor]) {
      const x = hex(c);
      if (x) count.set(x, (count.get(x) || 0) + 1);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([c]) => c);
}
async function colorsView(body, tab) {
  const colors = (await inPage(tab.id, pageColors)) || [];
  const picked = h('div.swatches');
  const swatch = (c) => h('button.sw', { type: 'button', style: `background:${c}`, title: `${c} (click to copy)`, onclick: () => copy(c, `${c} copied`) }, h('span', { text: c }));
  const pick = h('button.btn', { type: 'button', disabled: !('EyeDropper' in window), onclick: async () => { try { const r = await new EyeDropper().open(); picked.prepend(swatch(r.sRGBHex)); copy(r.sRGBHex, `${r.sRGBHex} copied`); } catch {} } }, icon('colorize'), 'Pick from screen');
  body.append(h('div.bar', {}, pick, h('span.muted', { text: 'Click a color to copy it' })), picked, h('p.muted', { text: 'Colors this page uses most' }), h('div.swatches', {}, colors.map(swatch)));
  if (!colors.length) body.append(h('p.empty-line', { text: 'No colors found.' }));
}

// ---------------------------------------------------------------- print and offline copy
async function pdfView(body, tab) {
  body.append(h('p', { text: 'Opens the browser’s print window. Choose “Save as PDF” as the printer.' }),
    h('button.btn.big', { type: 'button', onclick: async () => { await inPage(tab.id, () => setTimeout(() => window.print(), 50)); window.close(); } }, icon('print'), 'Print or save as PDF'));
}
async function offlineView(body, tab, host) {
  body.append(h('p', { text: 'Saves the whole page as one .mhtml file you can open later without internet.' }),
    h('button.btn.big', { type: 'button', onclick: async () => {
      try {
        const blob = await new Promise((res, rej) => chrome.pageCapture.saveAsMHTML({ tabId: tab.id }, (b) => (b ? res(b) : rej(new Error(chrome.runtime.lastError?.message || 'Failed')))));
        await downloadBlob(blob, `DoItAll/${safeName(tab.title || host)}.mhtml`);
        toast(`Saved (${fmtBytes(blob.size)})`);
      } catch (e) { toast(e.message); }
    } }, icon('download_for_offline'), 'Save this page'));
}

const VIEWS = { images: imagesView, media: mediaView, shot: shotView, text: textView, links: linksView, colors: colorsView, pdf: pdfView, offline: offlineView };
