import { useEffect, useMemo, useRef, useState } from 'react';
import { APP, FAQ, SECTIONS, TOOLS, toolByKey, toolsIn, type Tool } from '../data';
import { go } from '../lib/router';
import { resolvedTheme } from '../lib/theme';
import { Icon } from '../lib/ui';
import { POPULAR_TABS, SECTION_INFO } from './meta';
import { CatIcon, ToolGrid } from './shared';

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

  const openFirst = () => {
    const t = hits[sel] ?? hits[0];
    if (t) go(`/tool/${t.key}`);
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
          onBlur={() => setTimeout(() => setOpen(false), 150)}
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
        <div className="finder-list" role="listbox">
          {hits.length ? (
            hits.map((t, i) => (
              <a key={t.key} href={`#/tool/${t.key}`} className={i === sel ? 'on' : ''} onMouseEnter={() => setSel(i)}>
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
          <span className="badge">
            <b>{TOOLS.length}</b> free tools · nothing to install
          </span>
          <h1>
            Do anything with your files, <span>right in your browser</span>
          </h1>
          <p className="hero-sub">
            Merge and edit PDFs, scan documents, fix photos, trim videos and convert audio. No sign-up, no watermarks, and your files are never uploaded.
          </p>
          <Finder />
          <div className="quickcats">
            {SECTIONS.map((s) => (
              <a key={s.key} href={`#/tools/${s.key}`}>
                <CatIcon section={s.key} />
                {SECTION_INFO[s.key].name}
              </a>
            ))}
          </div>
          <div className="stats">
            <div className="stat">
              <strong>{TOOLS.length}</strong>
              <span>tools in one place</span>
            </div>
            <div className="stat">
              <strong>0 uploads</strong>
              <span>files stay on your device</span>
            </div>
            <div className="stat">
              <strong>Free</strong>
              <span>no account, no trial</span>
            </div>
            <div className="stat">
              <strong>Any device</strong>
              <span>computer, tablet or phone</span>
            </div>
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <span className="eyebrow">Popular tools</span>
              <h2>Start with what people use most</h2>
            </div>
            <a className="btn btn-line" href="#/tools">
              See all {TOOLS.length} tools <Icon name="arrow_forward" />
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

      <section className="sec alt">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <span className="eyebrow">Browse by category</span>
              <h2>Eight toolboxes, one website</h2>
              <p>Pick a category to see every tool in it, or jump straight to a favourite.</p>
            </div>
          </div>
          <div className="cats">
            {SECTIONS.map((s) => {
              const info = SECTION_INFO[s.key];
              return (
                <div key={s.key} className="cat">
                  <div className="cat-top">
                    <CatIcon section={s.key} />
                    <div>
                      <h3>{info.name}</h3>
                      <small>{toolsIn(s.key).length} tools</small>
                    </div>
                  </div>
                  <ul>
                    {pick(info.featured).map((t) => (
                      <li key={t.key}>
                        <a href={`#/tool/${t.key}`}>
                          {t.label} <Icon name="arrow_forward" />
                        </a>
                      </li>
                    ))}
                  </ul>
                  <a className="cat-all" href={`#/tools/${s.key}`}>
                    View all {toolsIn(s.key).length} <Icon name="chevron_right" />
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <span className="eyebrow">Why DoItAll</span>
              <h2>Built to be quick, private and free</h2>
            </div>
          </div>
          <div className="feats">
            <div className="feat">
              <span className="ticon">
                <Icon name="lock" />
              </span>
              <h3>Your files stay with you</h3>
              <p>Files are processed by your browser on your own device and are never uploaded to a server.</p>
            </div>
            <div className="feat">
              <span className="ticon">
                <Icon name="bolt" />
              </span>
              <h3>No waiting in line</h3>
              <p>There is no upload and no queue. Most PDF and photo jobs finish in a second or two.</p>
            </div>
            <div className="feat">
              <span className="ticon">
                <Icon name="money_off" />
              </span>
              <h3>Free, with no catch</h3>
              <p>No account, no trial that runs out, no watermark on what you make, and no daily limits.</p>
            </div>
            <div className="feat">
              <span className="ticon">
                <Icon name="devices" />
              </span>
              <h3>Works on anything</h3>
              <p>Use it on a laptop, a tablet or a phone, in any modern browser. Nothing to install.</p>
            </div>
            <div className="feat">
              <span className="ticon">
                <Icon name="folder_open" />
              </span>
              <h3>Results kept for you</h3>
              <p>Everything you make is saved in My files in this browser, ready to download or open in the next tool.</p>
            </div>
            <div className="feat">
              <span className="ticon">
                <Icon name="layers" />
              </span>
              <h3>One place for everything</h3>
              <p>PDFs, scans, photos, video, audio and QR codes. Stop hopping between a dozen different sites.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="sec alt">
        <div className="wrap">
          <div className="sec-head">
            <div>
              <span className="eyebrow">How it works</span>
              <h2>Three steps, every time</h2>
            </div>
          </div>
          <div className="steps">
            <div className="step">
              <h3>Choose your file</h3>
              <p>Drop it on the page or pick it from your device. You can also reuse anything in My files.</p>
            </div>
            <div className="step">
              <h3>Set the options</h3>
              <p>Choose pages, quality, size or language. The preview updates so you see the result first.</p>
            </div>
            <div className="step">
              <h3>Download the result</h3>
              <p>Save it, share it, or send it straight to another tool. A copy stays in My files.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="sec">
        <div className="wrap">
          <div className="appband">
            <div>
              <h2>Take DoItAll with you</h2>
              <p>The Android app adds a live scanner that finds the page as you aim, works without internet, and keeps your documents in folders.</p>
              <ul>
                <li>
                  <Icon name="check" /> Live page detection and auto crop
                </li>
                <li>
                  <Icon name="check" /> Works offline
                </li>
                <li>
                  <Icon name="check" /> Folders, search and favourites
                </li>
              </ul>
              <a className="btn btn-white" href={APP.playStoreUrl} target="_blank" rel="noreferrer">
                <Icon name="android" /> Get it on Google Play
              </a>
            </div>
            <div className="phones">
              <div className="phone">
                <img src={`shots/${theme}-home.jpg`} alt="DoItAll app home screen" loading="lazy" />
              </div>
              <div className="phone second">
                <img src={`shots/${theme}-tools.jpg`} alt="DoItAll app tools screen" loading="lazy" />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="sec alt" id="faq">
        <div className="wrap faq-grid">
          <div className="sec-head" style={{ display: 'block' }}>
            <span className="eyebrow">FAQ</span>
            <h2>Common questions</h2>
            <p>Each tool also explains itself as you use it.</p>
          </div>
          <div className="faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>
                  {f.q}
                  <Icon name="add" />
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
