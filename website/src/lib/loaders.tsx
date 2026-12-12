// The same loaders as the Android app (components/Loaders.tsx):
//  - BrandLoader: the logo's four tiles light up one after another, clockwise (waits of a second or more)
//  - Skeleton / SkeletonRows: soft shimmering blocks where content is about to appear
import type { CSSProperties } from 'react';

export function BrandLoader({ size = 44, label }: { size?: number; label?: string }) {
  return (
    <span className="brand-loader-wrap" role="progressbar" aria-label={label ?? 'Loading'}>
      <span className="brand-loader" style={{ width: size, height: size, gap: size * 0.12 }}>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={`t${i}`} />
        ))}
      </span>
      {label ? <span className="brand-loader-label">{label}</span> : null}
    </span>
  );
}

/** A full-width centred loader, for a page or tool that is still loading. */
export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="page-loader">
      <BrandLoader size={46} label={label} />
    </div>
  );
}

export function Skeleton({ w = '100%', h = 14, r = 8, style }: { w?: number | string; h?: number | string; r?: number; style?: CSSProperties }) {
  return <span className="skeleton" style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

/** Placeholder list rows: a square picture and two lines of text. */
export function SkeletonRows({ count = 5, thumb = 52 }: { count?: number; thumb?: number }) {
  return (
    <div className="skeleton-rows" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-row">
          <Skeleton w={thumb} h={thumb} r={10} />
          <div className="skeleton-lines">
            <Skeleton w={`${70 - (i % 3) * 12}%`} h={13} />
            <Skeleton w={`${45 - (i % 2) * 10}%`} h={11} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Placeholder for a tool: a heading line and an upload box. */
export function ToolSkeleton() {
  return (
    <div className="tool-skeleton" aria-label="Loading the tool">
      <Skeleton h={210} r={14} />
      <div style={{ display: 'flex', gap: 12, marginTop: 18 }}>
        <Skeleton w={140} h={42} r={10} />
        <Skeleton w={120} h={42} r={10} />
      </div>
    </div>
  );
}
