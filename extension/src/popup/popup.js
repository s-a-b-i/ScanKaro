// DoItAll popup: three tabs. "This page" works on the open tab, "Tools" opens any tool in the workbench, "Find" searches songs and videos.
import { $, h, icon } from './dom.js';
import { renderPage } from './page.js';

const panel = $('#panel');
const SECTIONS = [['PDF', 'PDF'], ['Scan', 'Scan'], ['Document', 'Documents'], ['Image', 'Photos'], ['Video', 'Video'], ['Music', 'Audio'], ['Utilities', 'Utilities']];

/** Open a place in the workbench (the extension's own full page) and close the popup. */
const openWorkbench = (hash) => chrome.runtime.sendMessage({ type: 'open', hash }).then(() => window.close());
const openTool = (key) => openWorkbench(`/tool/${key}`);

let tools = [];
let current = 'page';
let section = 'PDF';

// ---------------------------------------------------------------- Tools tab
function renderTools() {
  panel.replaceChildren();
  const grid = h('div.tgrid');
  const pills = h('div.pills');
  const input = h('input', { type: 'search', placeholder: `Search ${tools.length} tools`, 'aria-label': 'Search tools', autofocus: true });
  const tile = (t) => h('button.tool', { type: 'button', title: t.desc, onclick: () => openTool(t.key) }, icon(t.icon), h('span', {}, t.label, t.isNew ? h('em', { text: 'New' }) : null));
  const draw = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    pills.hidden = words.length > 0;
    const list = words.length ? tools.filter((t) => words.every((w) => `${t.label} ${t.desc} ${t.section}`.toLowerCase().includes(w))) : tools.filter((t) => t.section === section);
    grid.replaceChildren(...list.map(tile));
    if (!list.length) grid.append(h('p.empty-line', { text: 'No tool matches.' }));
    pills.replaceChildren(...SECTIONS.filter(([k]) => tools.some((t) => t.section === k)).map(([k, label]) => h('button.pill' + (k === section ? '.on' : ''), { type: 'button', onclick: () => { section = k; draw(); } }, label)));
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') grid.querySelector('.tool')?.click(); });
  panel.append(h('label.search', {}, icon('search'), input), pills, grid);
  draw();
  input.focus();
}

// ---------------------------------------------------------------- Find tab
function renderFind() {
  panel.replaceChildren();
  let mode = 'songs';
  const MODES = { songs: ['Songs', 'Search any song or artist, see the artwork, play it and save as MP3', ['Arijit Singh', 'Atif Aslam', 'Coke Studio', 'Lofi beats']], videos: ['Videos', 'Search and watch in a proper player, then save it', ['Cricket highlights', 'Cooking recipes', 'Documentary']], link: ['Save a link', 'Paste a YouTube, Instagram, TikTok, Facebook, X or Vimeo link', []] };
  const input = h('input', { type: 'search', 'aria-label': 'Search' });
  const help = h('p.find-help');
  const chips = h('div.chips');
  const go = (text = input.value) => {
    const q = text.trim();
    if (!q) return;
    const enc = encodeURIComponent(q);
    if (mode === 'link' || /^https?:\/\//i.test(q)) return openWorkbench(`/tool/videoDownloader?url=${enc}`);
    return openWorkbench(`/tool/${mode === 'songs' ? 'findSongs' : 'watchVideos'}?q=${enc}`);
  };
  const seg = h('div.seg');
  const draw = () => {
    seg.replaceChildren(...Object.entries(MODES).map(([k, [label]]) => h('button' + (k === mode ? '.on' : ''), { type: 'button', onclick: () => { mode = k; draw(); input.focus(); } }, label)));
    input.placeholder = mode === 'link' ? 'https://…' : mode === 'songs' ? 'Song or artist' : 'What do you want to watch?';
    help.textContent = MODES[mode][1];
    chips.replaceChildren(...MODES[mode][2].map((c) => h('button.chip', { type: 'button', onclick: () => go(c) }, c)));
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  panel.append(seg, h('label.search', {}, icon('search'), input), h('button.btn.big', { type: 'button', style: 'margin-top:10px', onclick: () => go() }, mode === 'link' ? 'Check link' : 'Search'), help, chips);
  draw();
  input.focus();
}

// ---------------------------------------------------------------- shell
async function show(tab) {
  current = tab;
  document.querySelectorAll('.tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  chrome.storage.local.set({ tab });
  if (tab === 'page') await renderPage(panel, openWorkbench);
  else if (tab === 'tools') renderTools();
  else renderFind();
}

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
$('#bench').addEventListener('click', () => openWorkbench('/tools/PDF'));
$('#settings').addEventListener('click', () => chrome.runtime.openOptionsPage().then(() => window.close()));

(async () => {
  tools = await fetch('../tools.json').then((r) => r.json());
  const { tab } = await chrome.storage.local.get('tab');
  show(tab || 'page');
})();
