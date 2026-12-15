/**
 * The native page finder (modules/live-page-detector) and its two on-device corner models -
 * the kind of trained detectors CamScanner and Google's document scanner use to find a page on
 * difficult backgrounds (white paper on a light surface, a dark card on a dark desk, shadows,
 * soft focus), where edge rules alone struggle. The finder fuses them with its own edge search,
 * so the outline sits on the page's real edge.
 *
 * Models (DocAligner, Apache-2.0, DocsaidLab): a fast point model (0.3 MB, ~40 ms on a Nokia
 * C31) that runs on nearly every frame, and a precise heatmap model (4.8 MB, ~0.4 s) that runs
 * a few times a second. Both run fully on the phone with ONNX Runtime (MIT), on native threads:
 * no network, no per-scan cost. See assets/models/README.txt.
 *
 * One finder is shared by the live camera and photo detection (one copy of the models in
 * memory). If the models can't load, the finder keeps working with the edge search alone.
 */
import { Asset } from 'expo-asset';
import { createPageDetector, type PageDetector } from 'react-native-page-detector';

/** The native finder, or null where the build lacks it (web, older builds). */
export const pageDetector: PageDetector | null = createPageDetector();

let loading: Promise<boolean> | null = null;

/** Path of a bundled model, copied to a plain file first (expo-asset) so native code can open it. */
async function modelPath(module: number): Promise<string> {
  const asset = Asset.fromModule(module);
  await asset.downloadAsync();
  return (asset.localUri ?? asset.uri).replace(/^file:\/\//, '');
}

/** Loads the corner models into the finder once (later calls share it). Resolves to false if they can't load. */
export function loadPageModels(): Promise<boolean> {
  if (!loading) {
    loading = (async () => {
      if (!pageDetector) return false;
      const [point, heat] = await Promise.all([
        modelPath(require('../assets/models/doc-corners-fast.onnx')).catch(() => ''),
        modelPath(require('../assets/models/doc-corners.onnx')).catch(() => ''),
      ]);
      return await pageDetector.loadModels(point, heat);
    })().catch((err: unknown) => {
      console.warn('Page-corner models unavailable; using the edge search only.', err);
      return false;
    });
  }
  return loading;
}
