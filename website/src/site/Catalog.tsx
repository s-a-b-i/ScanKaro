import { SCAN_MODES, SECTIONS, TOOLS, sectionOf, toolsIn, type Section } from '../data';
import { Icon } from '../lib/ui';
import { Finder } from './Home';
import { SECTION_INFO } from './meta';
import { CatIcon, ToolGrid } from './shared';

/** #/tools (every category) or #/tools/<Section>. */
export default function Catalog({ section }: { section?: string }) {
  const s = section ? sectionOf(section) : undefined;
  if (section && !s)
    return (
      <div className="band">
        <div className="wrap page-hd center">
          <h1 className="page-title">No such category</h1>
          <p>
            <a href="#/tools" style={{ color: 'var(--primary)', fontWeight: 700 }}>
              See all tools
            </a>
          </p>
        </div>
      </div>
    );
  const key = s?.key as Section | undefined;
  const info = key ? SECTION_INFO[key] : null;

  return (
    <>
      <div className="band">
        <div className="wrap page-hd center">
          <div className="crumbs">
            <a href="#/">Home</a> <Icon name="chevron_right" /> <a href="#/tools">All tools</a>
            {info ? (
              <>
                <Icon name="chevron_right" /> {info.name}
              </>
            ) : null}
          </div>
          {key ? (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
              <CatIcon section={key} size={58} />
            </div>
          ) : null}
          <h1 className="page-title">{info ? info.name : `All ${TOOLS.length} tools`}</h1>
          <p>{info ? info.blurb : 'Every tool for documents, photos, video and audio. Search, or pick a category.'}</p>
          {!key ? (
            <div style={{ marginTop: 26 }}>
              <Finder />
            </div>
          ) : null}
        </div>
      </div>
      <div className="wrap" style={{ padding: '36px 0 84px' }}>
        <div className="tabs">
          <a href="#/tools" className={!key ? 'on' : ''}>
            All <em>{TOOLS.length}</em>
          </a>
          {SECTIONS.map((x) => (
            <a key={x.key} href={`#/tools/${x.key}`} className={key === x.key ? 'on' : ''}>
              {SECTION_INFO[x.key].name} <em>{toolsIn(x.key).length}</em>
            </a>
          ))}
        </div>

        {key === 'Scan' ? (
          <div className="modes">
            {SCAN_MODES.map((m) => (
              <figure key={m.title}>
                <img src={m.img} alt="" loading="lazy" />
                <figcaption>{m.title}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}

        {key ? (
          <ToolGrid tools={toolsIn(key)} />
        ) : (
          SECTIONS.map((x) => (
            <section key={x.key} style={{ marginTop: 40 }}>
              <div className="sec-head" style={{ marginBottom: 18 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <CatIcon section={x.key} />
                  <h2 style={{ fontSize: '1.5rem' }}>{SECTION_INFO[x.key].name}</h2>
                </div>
                <a href={`#/tools/${x.key}`} style={{ color: 'var(--primary)', fontWeight: 700 }}>
                  Open category <Icon name="arrow_forward" />
                </a>
              </div>
              <ToolGrid tools={toolsIn(x.key)} />
            </section>
          ))
        )}
      </div>
    </>
  );
}
