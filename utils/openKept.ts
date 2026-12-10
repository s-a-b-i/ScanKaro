import type { Router } from 'expo-router';

import { kindOf } from './toolFiles';

/** Opens a file in the right viewer: the media player for video and audio, the file viewer otherwise. */
export function openKeptFile(router: Router, f: { uri: string; name: string; mimeType: string }) {
  const kind = kindOf(f.mimeType);
  if (kind === 'video' || kind === 'audio') router.push({ pathname: '/media-player', params: { uri: f.uri, kind, title: f.name.replace(/\.[a-z0-9]{2,4}$/i, '') } });
  else router.push({ pathname: '/file-viewer', params: { uri: f.uri, name: f.name, mime: f.mimeType } });
}
