// Download, share and preview helpers.

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function share(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch {
      return false;
    }
  }
  download(blob, name);
  return false;
}

/** Change a file name's extension: withExt('scan.png', 'pdf') -> 'scan.pdf'. */
export function withExt(name: string, ext: string): string {
  const base = name.replace(/\.[^./\\]+$/, '');
  return `${base}.${ext.replace(/^\./, '')}`;
}

export function baseName(name: string): string {
  return name.replace(/\.[^./\\]+$/, '');
}

/** "Scan 12 Dec 2026 14.05" style default names. */
export function stampName(prefix: string, ext: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${ext}`;
}
