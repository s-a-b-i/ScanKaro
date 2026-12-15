import type { Router } from 'expo-router';

/** Opens a file in the file viewer (PDF, Office, text, images; anything else can open in another app). */
export function openKeptFile(router: Router, f: { uri: string; name: string; mimeType: string; id?: string }) {
  router.push({ pathname: '/file-viewer', params: { uri: f.uri, name: f.name, mime: f.mimeType, keptId: f.id ?? '' } });
}
