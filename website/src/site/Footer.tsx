import { APP, toolsIn, type Section } from '../data';
import { Icon } from '../lib/ui';
import { SECTION_INFO } from './meta';

const COLS: Section[][] = [['PDF'], ['Scan', 'Utilities'], ['Document', 'Download'], ['Image'], ['Video', 'Music']];

export default function Footer() {
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="ftr-top">
          <div className="ftr-brand">
            <a href="#/" className="logo">
              <img src="icon.png" alt="" />
              DoItAll
            </a>
            <p>Free online tools for PDFs, scans, photos, video and audio. Everything runs in your browser, so your files stay on your device.</p>
            <a className="btn btn-white" href={APP.playStoreUrl} target="_blank" rel="noreferrer">
              <Icon name="android" /> Get the Android app
            </a>
          </div>
          {COLS.map((col, i) => (
            <div key={i}>
              {col.map((s) => (
                <div key={s}>
                  <h4>
                    <a href={`#/tools/${s}`}>{SECTION_INFO[s].name}</a>
                  </h4>
                  <ul>
                    {toolsIn(s)
                      .slice(0, s === 'PDF' || s === 'Image' ? 14 : 7)
                      .map((t) => (
                        <li key={t.key}>
                          <a href={`#/tool/${t.key}`}>{t.label}</a>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="ftr-bottom">
          <span>© {new Date().getFullYear()} DoItAll. Version {APP.version}.</span>
          <span style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
            <a href="#/tools">All tools</a>
            <a href="#/files">My files</a>
            <a href={APP.playStoreUrl} target="_blank" rel="noreferrer">
              Android app
            </a>
            <a href={APP.privacyPolicyUrl} target="_blank" rel="noreferrer">
              Privacy policy
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
