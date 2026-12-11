// Lays HTML out on A4 pages offscreen (print-like CSS), splits tables and lists across pages,
// then captures each page with html2canvas.

const PAGE = { w: 794, h: 1123 }; // A4 at 96 dpi

const CSS = `
.skp-host{position:fixed;left:-20000px;top:0;z-index:-1;pointer-events:none}
.skp-page{background:#fff;color:#111;box-sizing:border-box;overflow:hidden;font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;line-height:1.38;margin-bottom:20px}
.skp-body{overflow:hidden;display:flow-root}
.skp-page h1{font-size:20pt;margin:4pt 0 8pt;line-height:1.2}
.skp-page h2{font-size:16pt;margin:4pt 0 6pt;line-height:1.2}
.skp-page h3{font-size:13pt;margin:4pt 0 6pt}
.skp-page h4,.skp-page h5,.skp-page h6{font-size:11.5pt;margin:4pt 0 4pt}
.skp-page p{margin:0 0 7pt}
.skp-page ul,.skp-page ol{margin:0 0 7pt;padding-left:24pt}
.skp-page li{margin:0 0 2pt}
.skp-page table{border-collapse:collapse;margin:0 0 8pt}
.skp-page td,.skp-page th{border:1px solid #9a9a9a;padding:3pt 5pt;vertical-align:top}
.skp-page img{max-width:100%;height:auto}
.skp-page a{color:#1a56c4}
.skp-page .skp-sheet{font-size:12pt;margin:0 0 6pt;color:#333}
.skp-page table.skp-xl{table-layout:fixed}
.skp-page table.skp-xl td{border:1px solid #d0d0d0;padding:1.5pt 3pt;overflow:hidden;white-space:nowrap;text-overflow:clip;vertical-align:bottom}
`;

type Opts = { landscape?: boolean; margin?: number; onPage?: (done: number, total: number) => void };

function splitList(el: HTMLElement, body: HTMLElement, fits: () => boolean): number {
  const tag = el.tagName;
  if (tag === 'TABLE') {
    const rows = Array.from(el.querySelectorAll<HTMLElement>(':scope > tbody > tr, :scope > tr'));
    if (rows.length < 2) return 0;
    const shell = el.cloneNode(false) as HTMLElement;
    const colgroup = el.querySelector(':scope > colgroup');
    if (colgroup) shell.appendChild(colgroup.cloneNode(true));
    const thead = el.querySelector(':scope > thead');
    if (thead) shell.appendChild(thead.cloneNode(true));
    const tb = document.createElement('tbody');
    shell.appendChild(tb);
    body.appendChild(shell);
    let moved = 0;
    for (const r of rows) {
      const parent = r.parentNode!;
      const next = r.nextSibling;
      tb.appendChild(r);
      if (!fits()) {
        parent.insertBefore(r, next);
        break;
      }
      moved++;
    }
    if (!moved) body.removeChild(shell);
    return moved;
  }
  if (tag === 'UL' || tag === 'OL') {
    const items = Array.from(el.children) as HTMLElement[];
    if (items.length < 2) return 0;
    const shell = el.cloneNode(false) as HTMLElement;
    body.appendChild(shell);
    let moved = 0;
    for (const li of items) {
      shell.appendChild(li);
      if (!fits()) {
        el.insertBefore(li, el.firstChild);
        break;
      }
      moved++;
    }
    if (!moved) body.removeChild(shell);
    else if (tag === 'OL') el.setAttribute('start', String(Number(el.getAttribute('start') ?? 1) + moved));
    return moved;
  }
  return 0;
}

/** Lays out the HTML on pages and returns one canvas per page (scale 2). */
export async function htmlToPageCanvases(html: string, o: Opts = {}): Promise<HTMLCanvasElement[]> {
  const W = o.landscape ? PAGE.h : PAGE.w;
  const H = o.landscape ? PAGE.w : PAGE.h;
  const M = o.margin ?? 64;
  const host = document.createElement('div');
  host.className = 'skp-host';
  const style = document.createElement('style');
  style.textContent = CSS;
  host.appendChild(style);
  document.body.appendChild(host);
  try {
    // load content once to let images decode
    const staging = document.createElement('div');
    staging.className = 'skp-page';
    staging.style.width = `${W}px`;
    staging.style.padding = `${M}px`;
    staging.innerHTML = html;
    host.appendChild(staging);
    const imgs = Array.from(staging.querySelectorAll('img'));
    imgs.forEach((img) => (img.style.maxHeight = `${H - 2 * M - 10}px`));
    await Promise.all(imgs.map((i) => i.decode().catch(() => undefined)));
    const blocks: HTMLElement[] = [];
    for (const n of Array.from(staging.childNodes)) {
      if (n instanceof HTMLElement) blocks.push(n);
      else if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
        const p = document.createElement('p');
        p.textContent = n.textContent;
        blocks.push(p);
      }
    }
    staging.remove();

    const pages: HTMLElement[] = [];
    let body!: HTMLElement;
    const newPage = () => {
      const page = document.createElement('div');
      page.className = 'skp-page';
      page.style.width = `${W}px`;
      page.style.height = `${H}px`;
      page.style.padding = `${M}px`;
      body = document.createElement('div');
      body.className = 'skp-body';
      body.style.height = `${H - 2 * M}px`;
      page.appendChild(body);
      host.appendChild(page);
      pages.push(page);
    };
    const fits = () => body.scrollHeight <= body.clientHeight + 1;
    const breakPage = (queue: HTMLElement[]) => {
      // keep a heading with the text after it
      const last = body.lastElementChild as HTMLElement | null;
      if (last && /^H[1-6]$/.test(last.tagName) && body.childElementCount > 1) {
        body.removeChild(last);
        queue.unshift(last);
      }
      newPage();
    };
    newPage();
    const queue = [...blocks];
    let guard = 0;
    while (queue.length && guard++ < 100000) {
      const el = queue.shift()!;
      body.appendChild(el);
      if (fits()) continue;
      body.removeChild(el);
      const moved = splitList(el, body, fits);
      const remaining = el.tagName === 'TABLE' ? el.querySelectorAll(':scope > tbody > tr, :scope > tr').length : el.children.length;
      if (moved && remaining) {
        newPage();
        queue.unshift(el);
        continue;
      }
      if (moved && !remaining) continue;
      if (!body.childElementCount) {
        body.appendChild(el); // taller than a page on its own: it gets cut at the page end
        continue;
      }
      queue.unshift(el);
      breakPage(queue);
    }
    // drop a trailing empty page
    if (pages.length > 1 && !pages[pages.length - 1].querySelector('.skp-body')!.childElementCount) pages.pop()!.remove();

    const html2canvas = (await import('html2canvas')).default;
    const out: HTMLCanvasElement[] = [];
    for (const [i, page] of pages.entries()) {
      const c = await html2canvas(page, { scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true, width: W, height: H });
      out.push(c);
      o.onPage?.(i + 1, pages.length);
    }
    return out;
  } finally {
    host.remove();
  }
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

export const A4_PT: [number, number] = [595.28, 841.89];
