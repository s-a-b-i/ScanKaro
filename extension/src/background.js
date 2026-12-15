// DoItAll extension service worker: opens the full page, builds the right-click menu, answers the address bar.
const APP = chrome.runtime.getURL('app/index.html');

/** Open a tool in the full page; reuse a DoItAll tab that is already open. */
async function openApp(hash = '/') {
  const url = `${APP}#${hash.startsWith('/') ? hash : '/' + hash}`;
  const tabs = await chrome.tabs.query({ url: `${APP}*` });
  if (tabs[0]) {
    await chrome.tabs.update(tabs[0].id, { url, active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

async function loadTools() {
  const res = await fetch(chrome.runtime.getURL('tools.json'));
  return res.json();
}

const score = (t, words) => {
  const hay = `${t.label} ${t.desc} ${t.section} ${t.key}`.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (!hay.includes(w)) return 0;
    s += t.label.toLowerCase().includes(w) ? 3 : 1;
  }
  return s;
};

// ---------------------------------------------------------------- install, menus
chrome.runtime.onInstalled.addListener(async (details) => {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'open-full', title: 'Open DoItAll full page', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'open-tools', title: 'All tools', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'open-files', title: 'My files', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'dl-link', title: 'Save video or audio with DoItAll', contexts: ['link', 'video', 'audio'] });
  chrome.contextMenus.create({ id: 'dl-page', title: 'Save this page’s video or audio with DoItAll', contexts: ['page'], documentUrlPatterns: ['https://*/*', 'http://*/*'] });
  chrome.contextMenus.create({ id: 'songs', title: 'Find songs for “%s”', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'videos', title: 'Watch videos for “%s”', contexts: ['selection'] });
  if (details.reason === 'install') await openApp('/');
});

chrome.contextMenus.onClicked.addListener((info) => {
  const enc = encodeURIComponent;
  switch (info.menuItemId) {
    case 'open-full':
      return openApp('/');
    case 'open-tools':
      return openApp('/tools');
    case 'open-files':
      return openApp('/files');
    case 'dl-link':
      return openApp(`/tool/videoDownloader?url=${enc(info.linkUrl || info.srcUrl || info.pageUrl || '')}`);
    case 'dl-page':
      return openApp(`/tool/videoDownloader?url=${enc(info.pageUrl || '')}`);
    case 'songs':
      return openApp(`/tool/findSongs?q=${enc(info.selectionText || '')}`);
    case 'videos':
      return openApp(`/tool/watchVideos?q=${enc(info.selectionText || '')}`);
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'open-full-page') void openApp('/');
});

// Messages from the popup and options page.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'open') {
    void openApp(msg.hash || '/').then(() => reply({ ok: true }));
    return true;
  }
  return false;
});

// ---------------------------------------------------------------- address bar: type "doitall merge pdf"
chrome.omnibox.setDefaultSuggestion({ description: 'Type a tool name, like <match>merge pdf</match>, or <match>songs tum hi ho</match>' });

chrome.omnibox.onInputChanged.addListener(async (text, suggest) => {
  const q = text.trim().toLowerCase();
  const tools = await loadTools();
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const out = [];
  const songs = /^(songs?|play)\s+(.+)/.exec(q);
  const videos = /^(videos?|watch)\s+(.+)/.exec(q);
  if (songs) out.push({ content: `songs:${songs[2]}`, description: `Find songs for <match>${esc(songs[2])}</match>` });
  if (videos) out.push({ content: `videos:${videos[2]}`, description: `Watch videos for <match>${esc(videos[2])}</match>` });
  if (/^https?:\/\//.test(q)) out.push({ content: `link:${text.trim()}`, description: 'Save this link as video or audio' });
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length) {
    tools
      .map((t) => ({ t, s: score(t, words) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .forEach(({ t }) => out.push({ content: `tool:${t.key}`, description: `${esc(t.label)} <dim>${esc(t.desc)}</dim>` }));
  }
  suggest(out);
});

chrome.omnibox.onInputEntered.addListener(async (text) => {
  const enc = encodeURIComponent;
  if (text.startsWith('tool:')) return openApp(`/tool/${text.slice(5)}`);
  if (text.startsWith('songs:')) return openApp(`/tool/findSongs?q=${enc(text.slice(6))}`);
  if (text.startsWith('videos:')) return openApp(`/tool/watchVideos?q=${enc(text.slice(7))}`);
  if (text.startsWith('link:')) return openApp(`/tool/videoDownloader?url=${enc(text.slice(5))}`);
  // Free text: open the best matching tool, or the tools page.
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tools = await loadTools();
  const best = words.length ? tools.map((t) => ({ t, s: score(t, words) })).sort((a, b) => b.s - a.s)[0] : null;
  return best && best.s > 0 ? openApp(`/tool/${best.t.key}`) : openApp('/tools');
});
