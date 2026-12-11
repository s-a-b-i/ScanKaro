import type { MediaInfo } from './engine';

/** H.264 settings that play everywhere. */
export function x264(crf: number, preset: 'ultrafast' | 'veryfast' | 'faster' = 'veryfast'): string[] {
  return ['-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
}

/** Copy the sound when MP4 can hold it as is, otherwise make AAC. */
export function audioArgs(info: MediaInfo): string[] {
  if (!info.audio) return ['-an'];
  if (info.audio.codec === 'aac' || info.audio.codec === 'mp3') return ['-c:a', 'copy'];
  return ['-c:a', 'aac', '-b:a', '128k'];
}

/** Size that brings the short side down to `short` px, kept even. null when it is already that small. */
export function evenSize(w: number, h: number, short: number): [number, number] | null {
  if (!w || !h) return null;
  const s = Math.min(w, h);
  if (s <= short) return null;
  const f = short / s;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return [even(w * f), even(h * f)];
}
