import { useEffect, useMemo, useRef, useState } from 'react';
import { APP, FAQ, SECTIONS, TOOLS, toolByKey, toolsIn, type Tool } from '../data';
import { go } from '../lib/router';
import { resolvedTheme } from '../lib/theme';
import { Icon } from '../lib/ui';
import { POPULAR_TABS, SECTION_INFO } from './meta';
import { CatIcon, ToolGrid } from './shared';
import HeroDrop from './HeroDrop';

/** Tool search with suggestions; Enter opens the highlighted tool. */
export function Finder({ placeholder = 'Search 87 tools, like “merge PDF” or “video to MP3”' }: { placeholder?: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return TOOLS.map((t) => {
      const hay = `${t.label} ${t.desc} ${SECTION_INFO[t.section].name}`.toLowerCase();
      const all = words.every((w) => hay.includes(w));
      return { t, score: all ? (t.label.toLowerCase().includes(words[0]) ? 2 : 1) : 0 };
    })
      .filter((x) => x.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((x) => x.t);
  }, [q]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const choose = (t: Tool) => {
    setOpen(false);
    setQ('');
    input.current?.blur();
    go(`/tool/${t.key}`);
  };

  const openFirst = () => {
    const t = hits[sel] ?? hits[0];
    if (t) choose(t);
    else if (q.trim()) go('/tools');
  };

  return (
    <div className="finder">
      <div className="finder-box">
        <Icon name="search" />
        <input
          ref={input}
          className="bare"
          type="text"
          placeholder={placeholder.replace('87', String(TOOLS.length))}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={(e) => {
            // Close only when focus leaves the search box. A press on a suggestion keeps focus (see onMouseDown below),
            // so the list stays mounted until the click lands; a fixed delay dropped slow clicks and taps.
            if (!e.currentTarget.closest('.finder')?.contains(e.relatedTarget as Node | null)) setOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setSel((s) => Math.min(s + 1, hits.length - 1));
            else if (e.key === 'ArrowUp') setSel((s) => Math.max(s - 1, 0));
            else if (e.key === 'Enter') openFirst();
          }}
          aria-label="Search tools"
        />
        <button className="btn btn-primary" onClick={openFirst}>
          Search
        </button>
      </div>
      {open && q.trim() ? (
        <div className="finder-list" role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {hits.length ? (
            hits.map((t, i) => (
              <a
                key={t.key}
                href={`#/tool/${t.key}`}
                className={i === sel ? 'on' : ''}
                onMouseEnter={() => setSel(i)}
                onClick={(e) => {
                  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return; // let new-tab clicks through
                  e.preventDefault();
                  choose(t);
                }}
              >
                <Icon name={t.icon} /> {t.label}
                <small>{SECTION_INFO[t.section].name}</small>
              </a>
            ))
          ) : (
            <p className="muted" style={{ padding: '10px 12px' }}>
              No tool matches “{q}”. Try a simpler word, like “pdf” or “photo”.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

const pick = (keys: string[]) => keys.map(toolByKey).filter(Boolean) as Tool[];

export default function Home() {
  const [tab, setTab] = useState(POPULAR_TABS[0].key);
  const theme = resolvedTheme();
  const tabTools = pick(POPULAR_TABS.find((t) => t.key === tab)!.tools);

  return (
    <>
      <section className="band">
        <div className="wrap hero">
          <div className="hero-copy">
            <h1>Every file tool you need, in one place</h1>
            <p className="hero-sub">
              Edit and convert PDFs, scan documents, fix photos, trim videos and save audio. It all runs in your browser, so your files stay on your
              device.
            </p>
            <Finder />
            <nav className="catlinks" aria-label="Categories">
              {SECTIONS.map((s) => (
                <a key={s.key} href={`#/tools/${s.key}`}>
                  <CatIcon section={s.key} />
                  {SECTION_INFO[s.key].name}
                </a>
              ))}
            </nav>
          </div>
          <HeroDrop />
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          <div className="sec-head">
            <h2>Popular tools</h2>
            <a className="btn" href="#/tools">
              All {TOOLS.length} tools
            </a>
          </div>
          <div className="tabs" role="tablist">
            {POPULAR_TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
          <ToolGrid tools={tabTools} />
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <h2>Browse by category</h2>
              <p>Open a category to see every tool in it.</p>
            </div>
          </div>
          <div className="cats">
            {SECTIONS.map((s) => {
              const info = SECTION_INFO[s.key];
              return (
                <div key={s.key} className="cat">
                  <h3>
                    <CatIcon section={s.key} />
                    <a href={`#/tools/${s.key}`}>{info.name}</a>
                  </h3>
                  <small>{toolsIn(s.key).length} tools</small>
                  <ul>
                    {pick(info.featured).map((t) => (
                      <li key={t.key}>
                        <a href={`#/tool/${t.key}`}>{t.label}</a>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="wrap app-row">
          <div>
            <h2>DoItAll for Android</h2>
            <p>The app scans with your camera and finds the page as you aim. It works offline and keeps your documents in folders.</p>
            <a className="btn btn-primary" href={APP.playStoreUrl} target="_blank" rel="noreferrer">
              <Icon name="android" /> Get it on Google Play
            </a>
          </div>
          <div className="app-shots">
            <div className="phone">
              <img src={`shots/${theme}-home.jpg`} alt="DoItAll app home screen" loading="lazy" />
            </div>
            <div className="phone second">
              <img src={`shots/${theme}-tools.jpg`} alt="DoItAll app tools screen" loading="lazy" />
            </div>
          </div>
        </div>
      </section>

      <section className="sec" id="faq">
        <div className="wrap faq-grid">
          <div className="sec-head" style={{ display: 'block' }}>
            <h2>Questions</h2>
            <p>Each tool also explains itself as you use it.</p>
          </div>
          <div className="faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>
                  {f.q}
                  <Icon name="expand_more" />
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
