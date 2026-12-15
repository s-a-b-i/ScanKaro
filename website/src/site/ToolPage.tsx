import { Component, Suspense, useEffect, type ReactNode } from 'react';
import { sectionOf, toolByKey, toolsIn } from '../data';
import { TOOL_COMPONENTS } from '../tools/registry';
import { Icon } from '../lib/ui';
import { BrandLoader, ToolSkeleton } from '../lib/loaders';
import { SECTION_INFO } from './meta';
import { ToolGrid } from './shared';

class Boundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (this.state.error)
      return (
        <div className="note error">
          <Icon name="error" />
          <span>
            Something went wrong in this tool: {this.state.error.message}.{' '}
            <a href="#" style={{ textDecoration: 'underline' }} onClick={(e) => (e.preventDefault(), location.reload())}>
              Reload the page
            </a>
          </span>
        </div>
      );
    return this.props.children;
  }
}

/** bare: just the tool, no page heading or related tools (the extension's workbench supplies its own). */
export default function ToolPage({ toolKey, bare = false }: { toolKey: string; bare?: boolean }) {
  const tool = toolByKey(toolKey);
  useEffect(() => {
    document.title = tool ? `${tool.label} - DoItAll` : 'DoItAll';
    return () => {
      document.title = 'DoItAll';
    };
  }, [tool]);

  if (!tool)
    return (
      <div className="band">
        <div className="wrap page-hd center">
          <h1 className="page-title">That tool doesn’t exist</h1>
          <p>
            <a href="#/tools" style={{ color: 'var(--primary)', fontWeight: 700 }}>
              See all tools
            </a>
          </p>
        </div>
      </div>
    );

  const Comp = TOOL_COMPONENTS[toolKey];
  const section = sectionOf(tool.section)!;
  const info = SECTION_INFO[section.key];
  const related = toolsIn(tool.section).filter((t) => t.key !== tool.key).slice(0, 8);

  const workspace = (
    <div className="workspace-card">
      {Comp ? (
        <Boundary resetKey={toolKey}>
          <Suspense
            fallback={
              <div style={{ position: 'relative' }}>
                <ToolSkeleton />
                <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                  <BrandLoader size={44} label="Loading the tool…" />
                </div>
              </div>
            }
          >
            <Comp key={toolKey} tool={tool} />
          </Suspense>
        </Boundary>
      ) : (
        <div className="note">
          <Icon name="construction" /> This tool isn’t available yet.
        </div>
      )}
    </div>
  );
  if (bare) return workspace;

  return (
    <>
      <div className="band">
        <div className="wrap page-hd center">
          <div className="crumbs">
            <a href="#/">Home</a> <span>/</span> <a href={`#/tools/${section.key}`}>{info.name}</a> <span>/</span> {tool.label}
          </div>
          <span className="tool-mark" style={{ color: section.color }}>
            <Icon name={tool.icon} />
          </span>
          <h1 className="page-title">{tool.label}</h1>
          <p>{tool.desc}. Free, and your files stay on your device.</p>
        </div>
      </div>
      <div className="wrap workspace">
        <div className="workspace-card">
          {Comp ? (
            <Boundary resetKey={toolKey}>
              <Suspense
                fallback={
                  <div style={{ position: 'relative' }}>
                    <ToolSkeleton />
                    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                      <BrandLoader size={44} label="Loading the tool…" />
                    </div>
                  </div>
                }
              >
                <Comp key={toolKey} tool={tool} />
              </Suspense>
            </Boundary>
          ) : (
            <div className="note">
              <Icon name="construction" /> This tool isn’t available yet.
            </div>
          )}
        </div>
      </div>
      {related.length ? (
        <section className="related">
          <div className="wrap">
            <div className="sec-head" style={{ marginBottom: 20 }}>
              <h2 style={{ margin: 0 }}>Related tools</h2>
              <a href={`#/tools/${section.key}`} style={{ color: 'var(--primary)', fontWeight: 700 }}>
                See all
              </a>
            </div>
            <ToolGrid tools={related} />
          </div>
        </section>
      ) : null}
    </>
  );
}
