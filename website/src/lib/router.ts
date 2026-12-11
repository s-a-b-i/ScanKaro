// Hash routes, so the built site works on any static host without server rewrites.
//   #/                 home              #/tools            all tools
//   #/tools/<Section>  one category      #/tool/<key>?file=<id>,<id>   a tool, optionally with saved files
//   #/files            My files
import { useEffect, useState } from 'react';

export type Route = { path: string; parts: string[]; query: URLSearchParams };

function parse(): Route {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs) };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      const next = parse();
      setRoute((prev) => {
        if (prev.path !== next.path) window.scrollTo(0, 0);
        return next;
      });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function go(path: string) {
  location.hash = path.startsWith('#') ? path : `#${path}`;
}

/** Open a tool, optionally with files from My files already loaded into it. */
export function openTool(key: string, fileIds: string[] = []) {
  go(`/tool/${key}${fileIds.length ? `?file=${fileIds.join(',')}` : ''}`);
}

export function back() {
  if (history.length > 1) history.back();
  else go('/');
}
