// Tiny helpers shared by the popup files.
export const $ = (sel, root = document) => root.querySelector(sel);

/** h('div.class', { onclick }, child, 'text') */
export function h(spec, props = {}, ...kids) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'text') el.textContent = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

/** Material Symbols icon (the glyph box is clipped, so a missing font never shows the word). */
export const icon = (name) => h('span.ms', { text: name });

export function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

export const copy = async (text, note = 'Copied') => {
  try {
    await navigator.clipboard.writeText(text);
    toast(note);
  } catch {
    toast('Could not copy');
  }
};

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  return chrome.downloads.download({ url, filename, conflictAction: 'uniquify' }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 60000));
}

export const safeName = (s, fallback = 'file') =>
  (s || fallback).replace(/[\\/:*?"<>|\u0000-\u001f#%]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100) || fallback;

/** The page tab the popup was opened on, or an explanation if the browser doesn't let us in. */
export async function activeTab() {
  // ?tab=<id> lets the popup be opened in a tab for testing.
  const forced = new URLSearchParams(location.search).get('tab');
  const [tab] = forced ? [await chrome.tabs.get(Number(forced))] : await chrome.tabs.query({ active: true, currentWindow: true });
  const ok = tab?.url && /^(https?|file|ftp):/.test(tab.url) && !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/.test(tab.url);
  return { tab, ok };
}

/** Run a function inside the page; returns its result. */
export async function inPage(tabId, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return res?.result;
}

export const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
