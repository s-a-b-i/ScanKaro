import { Component, Suspense, useEffect, type ReactNode } from 'react';
import { sectionOf, toolByKey, toolsIn } from '../data';
import { TOOL_COMPONENTS } from '../tools/registry';
import { Icon } from '../lib/ui';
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

export default function ToolPage({ toolKey }: { toolKey: string }) {
  const tool = toolByKey(toolKey);
  useEffect(() => {
    document.title = tool ? `${tool.label} · free online · DoItAll` : 'DoItAll';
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

  return (
    <>
      <div className="band">
        <div className="wrap page-hd center" style={{ paddingBottom: 64 }}>
          <div className="crumbs">
            <a href="#/">Home</a> <Icon name="chevron_right" /> <a href={`#/tools/${section.key}`}>{info.name}</a> <Icon name="chevron_right" /> {tool.label}
          </div>
          <span className="tool-mark" style={{ background: section.color }}>
            <Icon name={tool.icon} />
          </span>
          <h1 className="page-title">{tool.label}</h1>
          <p>{tool.desc}. Free, in your browser, and your files are never uploaded.</p>
        </div>
      </div>
      <div className="wrap workspace">
        <div className="workspace-card">
          {Comp ? (
            <Boundary resetKey={toolKey}>
              <Suspense
                fallback={
                  <div className="busy">
                    <span className="spinner" /> Loading the tool…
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
      <section className="howto">
        <div className="wrap">
          <h2>How to use {tool.label}</h2>
          <div className="steps">
            <div className="step">
              <h3>Add your file</h3>
              <p>Drop it on the box above, choose it from your device, or pick one from My files.</p>
            </div>
            <div className="step">
              <h3>Adjust the options</h3>
              <p>Set what you need. The tool shows a preview, so you can check before you save.</p>
            </div>
            <div className="step">
              <h3>Download</h3>
              <p>Save or share the result. A copy is kept in My files to open in another tool.</p>
            </div>
          </div>
        </div>
      </section>
      {related.length ? (
        <section className="related">
          <div className="wrap">
            <div className="sec-head" style={{ marginBottom: 20 }}>
              <h2 style={{ margin: 0 }}>Related tools</h2>
              <a href={`#/tools/${section.key}`} style={{ color: 'var(--primary)', fontWeight: 700 }}>
                See all <Icon name="arrow_forward" />
              </a>
            </div>
            <ToolGrid tools={related} />
          </div>
        </section>
      ) : null}
    </>
  );
}
