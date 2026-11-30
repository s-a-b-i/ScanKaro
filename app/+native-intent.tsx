/**
 * Links the system hands to the app. A file opened from another app ("Open with
 * ScanKaro", a file manager, a download, an email attachment) arrives as a content:// or
 * file:// link; it goes to the file viewer. Everything else (scankaro:// links) is unchanged.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  if (/^(content|file):\/\//i.test(path)) return `/file-viewer?uri=${encodeURIComponent(path)}`;
  return path;
}
