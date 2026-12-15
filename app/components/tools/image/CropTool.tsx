/**
 * Crop: drag the frame's corners and edges (or the frame itself) on a preview, pick a shape,
 * then the crop is cut from the original pixels.
 */
import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { ActionButton, IconName, ResultActions, Section, Segmented, ToolIntro, ToolShell, guard } from '../ToolKit';
import { PickButtons, fitIn, useBatch, useBoxSize } from './common';
import { cropImage, ImageResult, imageSize, InImage } from '../../../utils/imageTools';

type Rect = { x: number; y: number; w: number; h: number };
type Handle = 'tl' | 'tr' | 'bl' | 'br' | 't' | 'b' | 'l' | 'r' | 'move';

const RATIOS: { value: string; label: string; ratio: number | null }[] = [
  { value: 'free', label: 'Free', ratio: null },
  { value: '1:1', label: '1:1', ratio: 1 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
  { value: '3:4', label: '3:4', ratio: 3 / 4 },
];

const MIN = 32;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Largest centred box of `ratio` (w/h) inside W x H; the whole area when free. */
export function initialRect(W: number, H: number, ratio: number | null): Rect {
  if (!ratio) return { x: 0, y: 0, w: W, h: H };
  let w = W;
  let h = w / ratio;
  if (h > H) {
    h = H;
    w = h * ratio;
  }
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** The frame after dragging `kind` by (dx, dy) from `s`, inside W x H, keeping `ratio` if set. */
export function dragRect(kind: Handle, s: Rect, dx: number, dy: number, W: number, H: number, ratio: number | null): Rect {
  if (kind === 'move') return { ...s, x: clamp(s.x + dx, 0, W - s.w), y: clamp(s.y + dy, 0, H - s.h) };
  let l = s.x;
  let t = s.y;
  let r = s.x + s.w;
  let b = s.y + s.h;
  const L = kind === 'tl' || kind === 'bl' || kind === 'l';
  const R = kind === 'tr' || kind === 'br' || kind === 'r';
  const T = kind === 'tl' || kind === 'tr' || kind === 't';
  const B = kind === 'bl' || kind === 'br' || kind === 'b';
  if (L) l = clamp(l + dx, 0, r - MIN);
  if (R) r = clamp(r + dx, l + MIN, W);
  if (T) t = clamp(t + dy, 0, b - MIN);
  if (B) b = clamp(b + dy, t + MIN, H);
  if (ratio && (L || R) && (T || B)) {
    // Corner with a fixed shape: the opposite corner stays put.
    const ax = L ? s.x + s.w : s.x;
    const ay = T ? s.y + s.h : s.y;
    const availW = L ? ax : W - ax;
    const availH = T ? ay : H - ay;
    // Follow whichever way the finger moved more.
    let w = Math.abs(dx) >= Math.abs(dy) * ratio ? r - l : (b - t) * ratio;
    let h = w / ratio;
    if (h > availH) {
      h = availH;
      w = h * ratio;
    }
    if (w > availW) {
      w = availW;
      h = w / ratio;
    }
    if (w < MIN) {
      w = MIN;
      h = w / ratio;
    }
    l = L ? ax - w : ax;
    r = l + w;
    t = T ? ay - h : ay;
    b = t + h;
  }
  return { x: l, y: t, w: r - l, h: b - t };
}

export function CropTool({ title, icon, introTitle, intro }: { title: string; icon: IconName; introTitle: string; intro: string }) {
  const { busy, run } = useBatch();
  const [image, setImage] = useState<InImage | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number } | null>(null);
  const [result, setResult] = useState<ImageResult | null>(null);
  const [ratioKey, setRatioKey] = useState('free');
  const [rect, setRect] = useState<Rect | null>(null);
  const { size: box, onLayout } = useBoxSize();

  useEffect(() => {
    setDims(null);
    setRect(null);
    if (!image) return;
    imageSize(image.uri)
      .then(setDims)
      .catch(() => setDims(image.width && image.height ? { width: image.width, height: image.height } : null));
  }, [image]);

  const shown = box && dims ? fitIn({ width: box.width - 24, height: box.height - 24 }, dims.width / dims.height) : null;
  const ratio = RATIOS.find((r) => r.value === ratioKey)?.ratio ?? null;

  // Reset the frame when the preview size or the shape changes.
  useEffect(() => {
    if (shown) setRect(initialRect(shown.width, shown.height, ratio));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown?.width, shown?.height, ratio]);

  const crop = () =>
    void guard(async () => {
      if (!image || !dims || !rect || !shown) return;
      const s = dims.width / shown.width;
      const x = clamp(Math.round(rect.x * s), 0, dims.width - 1);
      const y = clamp(Math.round(rect.y * s), 0, dims.height - 1);
      const width = clamp(Math.round(rect.w * s), 1, dims.width - x);
      const height = clamp(Math.round(rect.h * s), 1, dims.height - y);
      const out = await run([image], 'Cropping', (img) => cropImage(img, { x, y, width, height }));
      if (out.results[0]) setResult(out.results[0]);
    });

  if (!image) {
    return (
      <ToolShell title={title} busy={busy}>
        <ToolIntro icon={icon} title={introTitle} text={intro}>
          <PickButtons multiple={false} onPicked={(imgs) => setImage(imgs[0])} />
        </ToolIntro>
      </ToolShell>
    );
  }

  if (result) {
    return (
      <ToolShell title={title} busy={busy}>
        <Image source={{ uri: result.uri }} style={{ width: '100%', height: 300, marginTop: 8, borderRadius: 16 }} resizeMode="contain" accessibilityLabel="Cropped image" />
        <ResultActions
          files={[result]}
          origin="crop"
          onDone={() => {
            setResult(null);
            setImage(null);
          }}
        />
        <ActionButton kind="secondary" icon="crop" label="Crop again" onPress={() => setResult(null)} />
      </ToolShell>
    );
  }

  const realW = rect && shown && dims ? Math.round((rect.w * dims.width) / shown.width) : 0;
  const realH = rect && shown && dims ? Math.round((rect.h * dims.height) / shown.height) : 0;

  return (
    <ToolShell title={title} busy={busy} scroll={false} footer={<ActionButton icon="crop" label="Crop" onPress={crop} disabled={!rect} />}>
      <View className="flex-1 px-5">
        <View onLayout={onLayout} className="flex-1 items-center justify-center overflow-hidden rounded-2xl bg-surface-container">
          {shown && rect ? (
            <View style={{ width: shown.width, height: shown.height }}>
              <Image source={{ uri: image.uri }} style={{ width: shown.width, height: shown.height }} resizeMode="stretch" accessibilityLabel="Image to crop" />
              <CropFrame rect={rect} W={shown.width} H={shown.height} ratio={ratio} onChange={setRect} />
            </View>
          ) : null}
        </View>
        <Text className="mt-2 text-center font-inter text-[13px] text-on-surface-variant" accessibilityLiveRegion="polite">
          {realW && realH ? `${realW} × ${realH} px` : ' '}
        </Text>
        <Section title="Shape">
          <Segmented options={RATIOS.map(({ value, label }) => ({ value, label }))} value={ratioKey} onChange={setRatioKey} />
        </Section>
      </View>
    </ToolShell>
  );
}

const HANDLE = 44;

function CropFrame({ rect, W, H, ratio, onChange }: { rect: Rect; W: number; H: number; ratio: number | null; onChange: (r: Rect) => void }) {
  const start = useRef(rect);
  const latest = useRef(rect);
  latest.current = rect;

  const pan = (kind: Handle) =>
    Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .onStart(() => {
        start.current = latest.current;
      })
      .onUpdate((e) => onChange(dragRect(kind, start.current, e.translationX, e.translationY, W, H, ratio)));

  const { x, y, w, h } = rect;
  const shade = 'rgba(0,0,0,0.5)';
  const handles: { kind: Handle; cx: number; cy: number; label: string }[] = [
    { kind: 'tl', cx: x, cy: y, label: 'Top-left corner' },
    { kind: 'tr', cx: x + w, cy: y, label: 'Top-right corner' },
    { kind: 'bl', cx: x, cy: y + h, label: 'Bottom-left corner' },
    { kind: 'br', cx: x + w, cy: y + h, label: 'Bottom-right corner' },
    ...(ratio
      ? []
      : ([
          { kind: 't', cx: x + w / 2, cy: y, label: 'Top edge' },
          { kind: 'b', cx: x + w / 2, cy: y + h, label: 'Bottom edge' },
          { kind: 'l', cx: x, cy: y + h / 2, label: 'Left edge' },
          { kind: 'r', cx: x + w, cy: y + h / 2, label: 'Right edge' },
        ] as const)),
  ];

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: W, height: y, backgroundColor: shade }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: y + h, width: W, height: H - y - h, backgroundColor: shade }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: y, width: x, height: h, backgroundColor: shade }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: x + w, top: y, width: W - x - w, height: h, backgroundColor: shade }} />
      <GestureDetector gesture={pan('move')}>
        <View
          accessibilityLabel="Crop frame, drag to move"
          style={{ position: 'absolute', left: x, top: y, width: w, height: h, borderWidth: 2, borderColor: '#ffffff' }}
        >
          {[1, 2].map((i) => (
            <View key={`v${i}`} pointerEvents="none" style={{ position: 'absolute', left: (w * i) / 3 - 2, top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.45)' }} />
          ))}
          {[1, 2].map((i) => (
            <View key={`h${i}`} pointerEvents="none" style={{ position: 'absolute', top: (h * i) / 3 - 2, left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.45)' }} />
          ))}
        </View>
      </GestureDetector>
      {handles.map((hd) => {
        const corner = hd.kind.length === 2;
        return (
          <GestureDetector key={hd.kind} gesture={pan(hd.kind)}>
            <View
              accessibilityLabel={hd.label}
              style={{ position: 'absolute', left: hd.cx - HANDLE / 2, top: hd.cy - HANDLE / 2, width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' }}
            >
              <View
                style={{
                  width: corner ? 18 : hd.kind === 't' || hd.kind === 'b' ? 26 : 6,
                  height: corner ? 18 : hd.kind === 'l' || hd.kind === 'r' ? 26 : 6,
                  borderRadius: corner ? 9 : 3,
                  backgroundColor: '#ffffff',
                  borderWidth: corner ? 2 : 0,
                  borderColor: '#1F84CB',
                }}
              />
            </View>
          </GestureDetector>
        );
      })}
    </View>
  );
}
