import type { HybridObject } from 'react-native-nitro-modules';

/**
 * Native page finder (C++): two on-device corner models (ONNX Runtime) fused with an edge
 * search, for live camera frames and for photos. The corner models run on their own native
 * threads; `detectFrame` is synchronous and light, so it can run inside a VisionCamera frame
 * worklet on the camera thread.
 *
 * Results are `[w, h]` (size of the small copy the search ran on) when no page is found, else
 * `[w, h, x0, y0, x1, y1, x2, y2, x3, y3, score, source]` with corners TL, TR, BR, BL normalized
 * 0..1 over the frame or photo; `source` is 0 = found on the edges, 1 = only by following
 * `previous`, 2 = the corner model's outline.
 */
export interface PageDetector extends HybridObject<{ ios: 'c++'; android: 'c++' }> {
  /**
   * Loads the corner models from plain files (either path may be empty). Resolves to true when
   * at least one loaded; without models the edge search works alone.
   */
  loadModels(pointPath: string, heatPath: string): Promise<boolean>;

  /** Whether a corner model is loaded. */
  isReady(): boolean;

  /**
   * Finds the page in a camera frame (YUV 4:2:0). For interleaved chroma pass the UV plane as
   * `u` and as `v` with the V offset already applied (slice one byte). Without chroma planes
   * pass empty buffers and 0 for `uvWidth` / `uvHeight`.
   * @param profile 0 page, 1 card, 2 receipt, 3 board, 4 book
   * @param previous last frame's corners (8 normalized numbers) or [] - keeps the same page steady
   */
  detectFrame(
    y: ArrayBuffer,
    u: ArrayBuffer,
    v: ArrayBuffer,
    width: number,
    height: number,
    yStride: number,
    uvStride: number,
    uvWidth: number,
    uvHeight: number,
    profile: number,
    previous: number[],
  ): number[];

  /**
   * Finds the page in a photo given as packed RGBA pixels (`rowStride` bytes per row), with the
   * thorough search and both models; runs off the JS thread.
   */
  detectPhoto(rgba: ArrayBuffer, width: number, height: number, rowStride: number, profile: number, previous: number[]): Promise<number[]>;
}
