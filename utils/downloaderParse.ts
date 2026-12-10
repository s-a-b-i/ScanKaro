/**
 * Pure parts of the downloader (no app imports, so they can be tested in plain Node): link
 * clean-up, the video-site list, and reading the media a web page publishes.
 */
/**
 * Link parsing. Not the global URL class: React Native's version adds a trailing slash to
 * "https://site/a.mp4" and resolves relative links wrongly, which broke downloads.
 */
export type ParsedUrl = { scheme: string; host: string; path: string; query: string; hash: string };

export function parseUrl(url: string): ParsedUrl | null {
  const m = url.match(/^([a-zA-Z][a-zA-Z\d+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/);
  if (!m) return null;
  const authority = m[2].replace(/^[^@]*@/, '');
  return { scheme: m[1].toLowerCase(), host: authority.replace(/:\d+$/, '').toLowerCase(), path: m[3] || '/', query: m[4] ?? '', hash: m[5] ?? '' };
}

function removeDots(path: string): string {
  const out: string[] = [];
  for (const seg of path.split('/')) {
    if (seg === '..') {
      if (out.length > 1) out.pop();
    } else if (seg !== '.') out.push(seg);
  }
  const joined = out.join('/');
  return /\/\.{1,2}$/.test(path) ? `${joined}/` : joined;
}

/** `ref` resolved against `base` (RFC 3986, the common cases). */
export function resolveUrl(ref: string, base: string): string | null {
  const r = ref.trim();
  if (!r || /^(data|javascript|mailto|blob):/i.test(r)) return null;
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(r)) return r;
  const b = base.match(/^([a-zA-Z][a-zA-Z\d+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?/);
  if (!b) return null;
  const [, scheme, authority, basePath, baseQuery = ''] = b;
  if (r.startsWith('//')) return `${scheme}${r}`;
  if (r.startsWith('#')) return `${scheme}//${authority}${basePath || '/'}${baseQuery}${r}`;
  if (r.startsWith('?')) return `${scheme}//${authority}${basePath || '/'}${r}`;
  const [refPath, rest = ''] = (() => {
    const i = r.search(/[?#]/);
    return i < 0 ? [r, ''] : [r.slice(0, i), r.slice(i)];
  })();
  const path = refPath.startsWith('/') ? refPath : `${(basePath || '/').replace(/[^/]*$/, '')}${refPath}`;
  return `${scheme}//${authority}${removeDots(path)}${rest}`;
}

export type Platform = { name: string; hosts: RegExp };

/**
 * Video and social sites whose posts are read with yt-dlp (modules/video-fetch) rather than as
 * plain files or page tags. Also matched against their media servers.
 */
export const VIDEO_SITES: Platform[] = [
  { name: 'Instagram', hosts: /(^|\.)(instagram\.com|instagr\.am|cdninstagram\.com)$/ },
  { name: 'Facebook', hosts: /(^|\.)(facebook\.com|fb\.com|fb\.watch|fbcdn\.net|messenger\.com)$/ },
  { name: 'TikTok', hosts: /(^|\.)(tiktok\.com|tiktokv\.com|tiktokcdn\.com|tiktokcdn-us\.com|byteoversea\.com)$/ },
  { name: 'YouTube', hosts: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|googlevideo\.com|ytimg\.com)$/ },
  { name: 'X (Twitter)', hosts: /(^|\.)(x\.com|twitter\.com|t\.co|twimg\.com)$/ },
  { name: 'Pinterest', hosts: /(^|\.)(pinterest\.[a-z.]+|pin\.it|pinimg\.com)$/ },
  { name: 'Reddit', hosts: /(^|\.)(reddit\.com|redd\.it|redditmedia\.com|redditstatic\.com)$/ },
  { name: 'LinkedIn', hosts: /(^|\.)(linkedin\.com|lnkd\.in|licdn\.com)$/ },
  { name: 'Snapchat', hosts: /(^|\.)(snapchat\.com|snap\.com|sc-cdn\.net)$/ },
  { name: 'Threads', hosts: /(^|\.)(threads\.net|threads\.com)$/ },
  { name: 'Vimeo', hosts: /(^|\.)(vimeo\.com|vimeocdn\.com)$/ },
  { name: 'Dailymotion', hosts: /(^|\.)(dailymotion\.com|dai\.ly)$/ },
  { name: 'Twitch', hosts: /(^|\.)(twitch\.tv)$/ },
  { name: 'SoundCloud', hosts: /(^|\.)(soundcloud\.com)$/ },
  { name: 'Tumblr', hosts: /(^|\.)(tumblr\.com)$/ },
  { name: 'Bilibili', hosts: /(^|\.)(bilibili\.com|bilibili\.tv|b23\.tv)$/ },
  { name: 'VK', hosts: /(^|\.)(vk\.com|vkvideo\.ru)$/ },
  { name: 'Rumble', hosts: /(^|\.)(rumble\.com)$/ },
  { name: 'Likee', hosts: /(^|\.)(likee\.video|like\.video)$/ },
  { name: 'Kwai', hosts: /(^|\.)(kwai\.com|kw\.ai)$/ },
  { name: 'Bandcamp', hosts: /(^|\.)(bandcamp\.com)$/ },
  { name: 'Streamable', hosts: /(^|\.)(streamable\.com)$/ },
  { name: 'Mixcloud', hosts: /(^|\.)(mixcloud\.com)$/ },
  { name: 'Audiomack', hosts: /(^|\.)(audiomack\.com)$/ },
  { name: 'Imgur', hosts: /(^|\.)(imgur\.com)$/ },
  { name: '9GAG', hosts: /(^|\.)(9gag\.com)$/ },
  { name: 'Kick', hosts: /(^|\.)(kick\.com)$/ },
  { name: 'Odysee', hosts: /(^|\.)(odysee\.com)$/ },
  { name: 'BitChute', hosts: /(^|\.)(bitchute\.com)$/ },
  { name: 'TED', hosts: /(^|\.)(ted\.com)$/ },
  { name: 'Snack Video', hosts: /(^|\.)(snackvideo\.com|snackvideo\.in)$/ },
  { name: 'ShareChat', hosts: /(^|\.)(sharechat\.com)$/ },
  { name: 'Moj', hosts: /(^|\.)(mojapp\.in)$/ },
  { name: 'Triller', hosts: /(^|\.)(triller\.co)$/ },
  { name: 'Douyin', hosts: /(^|\.)(douyin\.com|iesdouyin\.com)$/ },
  { name: 'Weibo', hosts: /(^|\.)(weibo\.com|weibo\.cn)$/ },
  { name: 'Bluesky', hosts: /(^|\.)(bsky\.app)$/ },
  { name: 'Telegram', hosts: /(^|\.)(t\.me|telegram\.me)$/ },
  { name: 'Flickr', hosts: /(^|\.)(flickr\.com|flic\.kr)$/ },
  { name: 'Dailymotion', hosts: /(^|\.)(dmcdn\.net)$/ },
];

/** The video-site list under its old name (it used to mean "refused"). */
export const RESTRICTED_PLATFORMS = VIDEO_SITES;

export function normalizeUrl(input: string): string {
  let s = input.trim();
  // A shared text often has words around the link.
  const m = s.match(/https?:\/\/[^\s"'<>]+/i);
  if (m) s = m[0];
  else if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)) s = `https://${s}`;
  const u = parseUrl(s);
  if (!u || (u.scheme !== 'http' && u.scheme !== 'https') || !u.host) throw new Error('Paste a web link that starts with http:// or https://.');
  return s;
}

/** The video site a link belongs to (by its host), or null. */
export function videoSite(url: string): string | null {
  const host = parseUrl(url)?.host ?? '';
  if (!host) return null;
  return VIDEO_SITES.find((p) => p.hosts.test(host))?.name ?? null;
}

export const restrictedPlatform = videoSite;

export function decodeHtml(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x2F;/gi, '/')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function metaTags(html: string): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const value = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];
    if (key && value) out.push({ key, value: decodeHtml(value) });
  }
  return out;
}

/** Media a page publishes for sharing, in page order (videos first). */
export function mediaFromPage(html: string, pageUrl: string): { title?: string; found: { url: string; mime?: string; width?: number; height?: number; poster?: string }[] } {
  const abs = (u: string) => {
    return resolveUrl(decodeHtml(u), pageUrl);
  };
  const tags = metaTags(html);
  const title = tags.find((t) => t.key === 'og:title' || t.key === 'twitter:title')?.value ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
  const image = tags.find((t) => t.key === 'og:image' || t.key === 'og:image:secure_url' || t.key === 'twitter:image')?.value;
  const poster = image ? (abs(image) ?? undefined) : undefined;
  const found: { url: string; mime?: string; width?: number; height?: number; poster?: string }[] = [];
  // og:video groups: og:video[:url|:secure_url] followed by its :type / :width / :height.
  let cur: { url: string; mime?: string; width?: number; height?: number; poster?: string } | null = null;
  for (const t of tags) {
    if (t.key === 'og:video' || t.key === 'og:video:url' || t.key === 'og:video:secure_url' || t.key === 'twitter:player:stream') {
      const u = abs(t.value);
      if (u && (!cur || cur.url !== u)) {
        cur = { url: u, poster };
        found.push(cur);
      }
    } else if (cur && t.key === 'og:video:type') cur.mime = t.value.toLowerCase();
    else if (cur && t.key === 'og:video:width') cur.width = Number(t.value) || undefined;
    else if (cur && t.key === 'og:video:height') cur.height = Number(t.value) || undefined;
  }
  for (const m of html.matchAll(/<(video|source|audio)\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const u = abs(m[2]);
    if (u && !u.startsWith('blob:')) found.push({ url: u, mime: m[0].match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase(), poster });
  }
  // Images the page shares (og:image may repeat for multi-image posts).
  for (const t of tags) {
    if (t.key === 'og:image' || t.key === 'og:image:secure_url' || t.key === 'og:image:url' || t.key === 'twitter:image') {
      const u = abs(t.value);
      if (u) found.push({ url: u });
    }
  }
  const seen = new Set<string>();
  return { title, found: found.filter((f) => !seen.has(f.url) && seen.add(f.url)) };
}

