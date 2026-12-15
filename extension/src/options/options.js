// Lets the site call another download service. The extension's pages and the full page share localStorage.
const KEY = 'doitall.downloaderUrl';
const url = document.getElementById('url');
const msg = document.getElementById('msg');
url.value = localStorage.getItem(KEY) || '';
const say = (t) => (msg.textContent = t);

document.getElementById('save').addEventListener('click', async () => {
  const raw = url.value.trim().replace(/\/+$/, '');
  if (!raw) return reset();
  let u;
  try {
    u = new URL(raw);
  } catch {
    return say('That is not a valid address.');
  }
  if (!/^https?:$/.test(u.protocol)) return say('Use an http or https address.');
  // The extension may only call servers it has been given access to.
  const ok = await chrome.permissions.request({ origins: [`${u.origin}/*`] });
  if (!ok) return say('Access to that address was not allowed.');
  localStorage.setItem(KEY, u.origin);
  url.value = u.origin;
  say('Saved. Reload any open DoItAll page.');
});

function reset() {
  localStorage.removeItem(KEY);
  url.value = '';
  say('Using the default service. Reload any open DoItAll page.');
}
document.getElementById('reset').addEventListener('click', reset);
