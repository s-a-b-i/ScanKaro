// DoItAll popup: search every tool, jump to a category, reopen recent tools, or send a link / song search to the full page.
const SECTION_LABEL = { PDF: 'PDF', Scan: 'Scan', Document: 'Documents', Image: 'Photos', Video: 'Video', Music: 'Audio', Utilities: 'Utilities' };
const ORDER = ['PDF', 'Scan', 'Document', 'Image', 'Video', 'Music', 'Utilities'];
const $ = (id) => document.getElementById(id);
const q = $('q');
const list = $('list');
const tabs = $('tabs');

let tools = [];
let recent = [];
let tab = 'All';
let shown = [];
let selected = 0;

const openHash = (hash) => chrome.runtime.sendMessage({ type: 'open', hash }).then(() => window.close());
const isLink = (s) => /^https?:\/\/\S+$/i.test(s.trim());

async function remember(key) {
  recent = [key, ...recent.filter((k) => k !== key)].slice(0, 6);
  await chrome.storage.local.set({ recent });
}
const openTool = async (key) => {
  await remember(key);
  openHash(`/tool/${key}`);
};

const score = (t, words) => {
  const hay = `${t.label} ${t.desc} ${t.section} ${t.key}`.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (!hay.includes(w)) return 0;
    s += t.label.toLowerCase().includes(w) ? 3 : 1;
  }
  return s;
};

function row(icon, title, sub, onClick, isNew = false) {
  const b = document.createElement('button');
  b.className = 'row';
  b.type = 'button';
  const i = document.createElement('span');
  i.className = 'ms';
  i.textContent = icon;
  const t = document.createElement('span');
  t.className = 'row-text';
  const s1 = document.createElement('strong');
  s1.textContent = title;
  if (isNew) {
    const n = document.createElement('span');
    n.className = 'new';
    n.textContent = 'New';
    s1.append(n);
  }
  const s2 = document.createElement('small');
  s2.textContent = sub;
  t.append(s1, s2);
  b.append(i, t);
  b.addEventListener('click', onClick);
  return b;
}
const group = (name) => Object.assign(document.createElement('div'), { className: 'group', textContent: name });

function render() {
  const text = q.value.trim();
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  list.replaceChildren();
  shown = [];
  const add = (el, run) => {
    shown.push({ el, run });
    list.append(el);
  };

  if (text) {
    if (isLink(text)) add(row('download', 'Save this link', 'Video or audio, any quality', () => openHash(`/tool/videoDownloader?url=${encodeURIComponent(text)}`)), () => openHash(`/tool/videoDownloader?url=${encodeURIComponent(text)}`));
    else {
      add(row('music_note', `Find songs for “${text}”`, 'Search, see the artwork, play and save as MP3', () => openHash(`/tool/findSongs?q=${encodeURIComponent(text)}`)), () => openHash(`/tool/findSongs?q=${encodeURIComponent(text)}`));
      add(row('smart_display', `Watch videos for “${text}”`, 'Search and watch in a proper player', () => openHash(`/tool/watchVideos?q=${encodeURIComponent(text)}`)), () => openHash(`/tool/watchVideos?q=${encodeURIComponent(text)}`));
    }
    const hits = tools.map((t) => ({ t, s: score(t, words) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 30);
    if (hits.length) list.append(group('Tools'));
    for (const { t } of hits) add(row(t.icon, t.label, t.desc, () => openTool(t.key), t.isNew), () => openTool(t.key));
    if (!shown.length) list.append(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'Nothing matches. Try other words.' }));
  } else {
    const inTab = (t) => tab === 'All' || t.section === tab;
    if (tab === 'All' && recent.length) {
      list.append(group('Recent'));
      for (const k of recent) {
        const t = tools.find((x) => x.key === k);
        if (t) add(row(t.icon, t.label, t.desc, () => openTool(t.key), t.isNew), () => openTool(t.key));
      }
    }
    for (const sec of ORDER) {
      const items = tools.filter((t) => t.section === sec && inTab(t));
      if (!items.length) continue;
      if (tab === 'All') list.append(group(SECTION_LABEL[sec]));
      for (const t of items) add(row(t.icon, t.label, t.desc, () => openTool(t.key), t.isNew), () => openTool(t.key));
    }
  }
  selected = 0;
  mark();
}

function mark() {
  shown.forEach((s, i) => s.el.classList.toggle('sel', i === selected));
  shown[selected]?.el.scrollIntoView({ block: 'nearest' });
}

function buildTabs() {
  const names = ['All', ...ORDER.filter((s) => tools.some((t) => t.section === s))];
  tabs.replaceChildren(
    ...names.map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tab' + (n === tab ? ' on' : '');
      b.textContent = n === 'All' ? 'All' : SECTION_LABEL[n];
      b.addEventListener('click', () => {
        tab = n;
        q.value = '';
        buildTabs();
        render();
      });
      return b;
    }),
  );
}

q.addEventListener('input', render);
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') (e.preventDefault(), (selected = Math.min(shown.length - 1, selected + 1)), mark());
  else if (e.key === 'ArrowUp') (e.preventDefault(), (selected = Math.max(0, selected - 1)), mark());
  else if (e.key === 'Enter') shown[selected]?.run();
});
$('full').addEventListener('click', () => openHash('/'));
$('all').addEventListener('click', (e) => (e.preventDefault(), openHash('/tools')));
$('files').addEventListener('click', (e) => (e.preventDefault(), openHash('/files')));
$('site').addEventListener('click', (e) => (e.preventDefault(), chrome.tabs.create({ url: 'https://doitall-nine.vercel.app/' }).then(() => window.close())));
$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage().then(() => window.close()));

(async () => {
  [tools, { recent = [] }] = await Promise.all([fetch('../tools.json').then((r) => r.json()), chrome.storage.local.get('recent')]);
  buildTabs();
  render();
})();
