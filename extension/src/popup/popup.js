// DoItAll popup: two tabs. "This page" works on the open tab, "Tools" opens any tool in the workbench.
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

// ---------------------------------------------------------------- shell
async function show(tab) {
  current = tab;
  document.querySelectorAll('.tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  chrome.storage.local.set({ tab });
  if (tab === 'page') await renderPage(panel);
  else renderTools();
}

document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
$('#bench').addEventListener('click', () => openWorkbench('/tools/PDF'));
$('#settings').addEventListener('click', () => chrome.runtime.openOptionsPage().then(() => window.close()));

(async () => {
  tools = await fetch('../tools.json').then((r) => r.json());
  const { tab } = await chrome.storage.local.get('tab');
  show(tab || 'page');
})();
