/**
 * "Share → OmniKit" from YouTube, Instagram, TikTok, a browser…: a shared link opens the
 * video downloader (or Songs, for Spotify / Apple Music links) and looks it up right away.
 */
import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { addShareListener, takeSharedText } from '../modules/video-fetch';
import { musicService } from '../utils/videoSites';

function linkIn(text: string): string | null {
  return text.match(/https?:\/\/[^\s"'<>]+/i)?.[0] ?? null;
}

export function ShareLinkHandler() {
  const router = useRouter();
  useEffect(() => {
    const open = (text: string) => {
      const url = linkIn(text);
      if (!url) return;
      if (musicService(url)) router.push({ pathname: '/songs', params: { q: url } });
      else router.push({ pathname: '/downloader', params: { url, auto: '1' } });
    };
    // Opened by a share: wait for the first screen (and the lock screen) to settle.
    const first = takeSharedText();
    const t = first ? setTimeout(() => open(first), 900) : undefined;
    const sub = addShareListener(({ text }) => open(text));
    return () => {
      if (t) clearTimeout(t);
      sub.remove();
    };
  }, [router]);
  return null;
}
