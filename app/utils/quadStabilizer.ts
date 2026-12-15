/**
 * Keeps the live page outline steady without making it slow.
 *
 * 1. Camera motion vs. a wrong edge: when the phone moves, all four corners shift together
 *    (shown at once). When only some corners jump - the shape changed, usually because one
 *    frame locked onto a wrong edge - the change is shown only if the next detection agrees.
 *    At ~20 detections a second that costs one frame, and single-frame flickers never show.
 * 2. One Euro filter per coordinate (Casiez et al., the standard for pointer/tracking jitter):
 *    strong smoothing while the phone is nearly still (no shimmer), almost none while it
 *    moves fast (no lag).
 */
type Pt = { x: number; y: number };

/** Smoothing when still (Hz): lower = steadier. */
const MIN_CUTOFF = 1.2;
/** How quickly smoothing relaxes with speed (per px/s). */
const BETA = 0.008;
/** Cutoff for the speed estimate itself (Hz). */
const D_CUTOFF = 1.0;

class OneEuro {
  private x: number | null = null;
  private dx = 0;

  filter(value: number, dt: number): number {
    if (this.x === null || dt <= 0) {
      this.x = value;
      this.dx = 0;
      return value;
    }
    const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(D_CUTOFF) * (rawDx - this.dx);
    const cutoff = MIN_CUTOFF + BETA * Math.abs(this.dx);
    this.x += alpha(cutoff) * (value - this.x);
    return this.x;
  }
}

export class QuadStabilizer {
  private filters: OneEuro[] = [];
  private lastRaw: Pt[] | null = null;
  private pending: Pt[] | null = null;
  /** Detections held back in a row (waiting for agreement). */
  private held = 0;
  private lastTime = 0;

  constructor(private readonly viewWidth: number) {}

  reset() {
    this.filters = [];
    this.lastRaw = null;
    this.pending = null;
    this.held = 0;
    this.lastTime = 0;
  }

  /** Feeds one detection (screen points TL, TR, BR, BL). Returns the outline to show, or null to keep the current one. */
  push(raw: Pt[], now: number): Pt[] | null {
    const W = this.viewWidth;
    const last = this.lastRaw;
    if (last) {
      // Shared movement (camera motion) vs. what each corner does on its own (shape change).
      let mx = 0;
      let my = 0;
      for (let i = 0; i < 4; i++) {
        mx += (raw[i].x - last[i].x) / 4;
        my += (raw[i].y - last[i].y) / 4;
      }
      let shape = 0;
      for (let i = 0; i < 4; i++) shape = Math.max(shape, Math.hypot(raw[i].x - last[i].x - mx, raw[i].y - last[i].y - my));
      if (shape > Math.max(8, W * 0.05)) {
        const pend = this.pending;
        const agrees = pend && Math.max(...raw.map((p, i) => Math.hypot(p.x - pend[i].x, p.y - pend[i].y))) < W * 0.04;
        // Never wait long: if detections keep disagreeing (fast move, blur), take the newest
        // after a few frames rather than leaving a stale outline on screen.
        if (!agrees && this.held < 3) {
          this.pending = raw;
          this.held++;
          return null;
        }
        // Confirmed new shape (different page, or the phone turned): jump to it, no lag.
        this.filters = [];
      }
    }
    this.pending = null;
    this.held = 0;
    this.lastRaw = raw;
    const dt = this.lastTime ? Math.min(0.5, (now - this.lastTime) / 1000) : 0;
    this.lastTime = now;
    if (this.filters.length !== 8) this.filters = Array.from({ length: 8 }, () => new OneEuro());
    return raw.map((p, i) => ({ x: this.filters[i * 2].filter(p.x, dt), y: this.filters[i * 2 + 1].filter(p.y, dt) }));
  }
}
