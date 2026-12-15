// The extension's full page: no marketing, no footer, no links out. Tabs by category, the tools of the open tab
// as a grid, and the chosen tool right under the tabs.
import { useMemo, useState } from 'react';
import { POPULAR, SECTIONS, toolByKey, TOOLS, type Section } from '../data';

const toolsIn = (s: Section) => TOOLS.filter((t) => t.section === s);
import { useRoute } from '../lib/router';
import { useTheme } from '../lib/theme';
import { Icon, ToastHost } from '../lib/ui';
import ToolPage from './ToolPage';
import '../ui.css';
import './workbench.css';

const LABEL: Partial<Record<Section | 'Popular', string>> = { Popular: 'Popular', Image: 'Photos', Music: 'Audio', Document: 'Documents', Web: 'Social & SEO', Fun: 'Fun' };
const ORDER: (Section | 'Popular')[] = ['Popular', 'PDF', 'Scan', 'Document', 'Image', 'Video', 'Music', 'Text', 'Developer', 'Calculators', 'Web', 'Fun', 'Utilities'];
// A light tint of the category colour behind a solid glyph (no gloss).
const tint = (c?: string) => (c ? { background: `color-mix(in srgb, ${c} 16%, #fff)`, color: c } : undefined);
const popularTools = () => POPULAR.map((k) => toolByKey(k)).filter((t): t is (typeof TOOLS)[number] => !!t);

export default function Workbench() {
  useTheme();
  const { parts } = useRoute();
  const [query, setQuery] = useState('');

  const tool = parts[0] === 'tool' ? toolByKey(parts[1]) : undefined;
  const tab: Section | 'Popular' = tool ? tool.section : ORDER.includes(parts[1] as Section) ? (parts[1] as Section) : 'Popular';
  const section = SECTIONS.find((s) => s.key === tab);

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return TOOLS.filter((t) => words.every((w) => `${t.label} ${t.desc} ${t.section}`.toLowerCase().includes(w)));
  }, [query]);

  const grid = (list: typeof TOOLS) => (
    <div className="wb-grid">
      {list.map((t) => (
        <a key={t.key} className="wb-card" href={`#/tool/${t.key}`} onClick={() => setQuery('')}>
          <span className="wb-ic" style={tint(SECTIONS.find((s) => s.key === t.section)?.color)}>
            <Icon name={t.icon} />
          </span>
          <span className="wb-ct">
            <strong>
              {t.label}
              {t.isNew ? <em>New</em> : null}
            </strong>
            <small>{t.desc}</small>
          </span>
        </a>
      ))}
    </div>
  );

  return (
    <div className="app wb">
      <header className="wb-bar">
        <a className="wb-logo" href="#/tools/Popular">
          <img src="icon.png" alt="" />
          DoItAll
        </a>
        <nav className="wb-tabs" role="tablist" aria-label="Categories">
          {ORDER.map((s) => (
            <a key={s} role="tab" aria-selected={tab === s && !found} className={tab === s && !found ? 'on' : ''} href={`#/tools/${s}`} onClick={() => setQuery('')}>
              {LABEL[s] ?? s}
            </a>
          ))}
        </nav>
        <div className="wb-end">
          <label className="wb-search">
            <Icon name="search" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tools" aria-label="Search tools" />
          </label>
        </div>
      </header>

      <main className="wb-body">
        {found ? (
          found.length ? grid(found) : <p className="wb-empty">No tool matches “{query}”.</p>
        ) : tool ? (
          <>
            <div className="wb-head">
              <span className="wb-ic big" style={tint(section?.color)}>
                <Icon name={tool.icon} />
              </span>
              <div>
                <h1>{tool.label}</h1>
                <p>{tool.desc}</p>
              </div>
              <a className="wb-back" href={`#/tools/${tool.section}`}>
                All {LABEL[tool.section] ?? tool.section} tools
              </a>
            </div>
            <ToolPage toolKey={tool.key} bare />
            <div className="wb-strip" aria-label="Other tools in this tab">
              {toolsIn(tool.section)
                .filter((t) => t.key !== tool.key)
                .map((t) => (
                  <a key={t.key} href={`#/tool/${t.key}`}>
                    <Icon name={t.icon} />
                    {t.label}
                  </a>
                ))}
            </div>
          </>
        ) : (
          grid(tab === 'Popular' ? popularTools() : toolsIn(tab))
        )}
      </main>
      <ToastHost />
    </div>
  );
}
