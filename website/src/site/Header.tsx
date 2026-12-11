import { useEffect, useRef, useState } from 'react';
import { APP, SECTIONS, toolsIn } from '../data';
import { useRoute } from '../lib/router';
import { useTheme } from '../lib/theme';
import { Icon } from '../lib/ui';
import { NAV, SECTION_INFO } from './meta';
import { CatIcon } from './shared';

export default function Header() {
  const route = useRoute();
  const [, theme, setTheme] = useTheme();
  const [mega, setMega] = useState(false);
  const [mobile, setMobile] = useState(false);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    setMega(false);
    setMobile(false);
  }, [route.path]);
  useEffect(() => {
    if (!mega) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setMega(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMega(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [mega]);

  const current = route.parts[0] === 'tools' ? route.parts[1] : null;

  return (
    <header className="hdr" ref={box}>
      <div className="wrap hdr-row">
        <a href="#/" className="logo">
          <img src="icon.png" alt="" />
          DoItAll
        </a>
        <nav className="nav" aria-label="Main">
          <button className={mega ? 'on' : ''} onClick={() => setMega((m) => !m)} aria-expanded={mega}>
            All tools <Icon name={mega ? 'expand_less' : 'expand_more'} />
          </button>
          {NAV.map((n) => (
            <a key={n.section} href={`#/tools/${n.section}`} className={current === n.section ? 'on' : ''}>
              {n.label}
            </a>
          ))}
          <a href="#/files" className={route.parts[0] === 'files' ? 'on' : ''}>
            My files
          </a>
        </nav>
        <div className="hdr-end">
          <button className="hbtn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>
            <Icon name={theme === 'dark' ? 'light_mode' : 'dark_mode'} />
          </button>
          <a className="get-app" href={APP.playStoreUrl} target="_blank" rel="noreferrer">
            <Icon name="android" />
            <span className="t">Download app</span>
          </a>
          <button className="hbtn menu-btn" onClick={() => setMobile((m) => !m)} aria-label="Menu" aria-expanded={mobile}>
            <Icon name={mobile ? 'close' : 'menu'} />
          </button>
        </div>
      </div>

      {mega ? (
        <div className="mega">
          <div className="wrap">
            <div className="mega-grid">
              {SECTIONS.map((s) => (
                <div key={s.key}>
                  <h4>
                    <CatIcon section={s.key} />
                    <a href={`#/tools/${s.key}`}>{SECTION_INFO[s.key].name}</a>
                  </h4>
                  <ul>
                    {toolsIn(s.key)
                      .slice(0, 8)
                      .map((t) => (
                        <li key={t.key}>
                          <a href={`#/tool/${t.key}`}>{t.label}</a>
                        </li>
                      ))}
                    {toolsIn(s.key).length > 8 ? (
                      <li>
                        <a href={`#/tools/${s.key}`} style={{ color: 'var(--primary)', fontWeight: 700 }}>
                          All {toolsIn(s.key).length} tools
                        </a>
                      </li>
                    ) : null}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mega-foot">
              <span className="muted">Free to use. No sign-up. Files never leave your device.</span>
              <a href="#/tools">Browse every tool</a>
            </div>
          </div>
        </div>
      ) : null}

      {mobile ? (
        <div className="mobile-nav">
          <div className="wrap">
            {SECTIONS.map((s) => (
              <details key={s.key}>
                <summary>
                  {SECTION_INFO[s.key].name} <Icon name="expand_more" />
                </summary>
                <ul>
                  {toolsIn(s.key).map((t) => (
                    <li key={t.key}>
                      <a href={`#/tool/${t.key}`}>{t.label}</a>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
            <a href="#/tools">All tools</a>
            <a href="#/files">My files</a>
            <a href={APP.playStoreUrl} target="_blank" rel="noreferrer">
              Download the Android app
            </a>
          </div>
        </div>
      ) : null}
    </header>
  );
}
