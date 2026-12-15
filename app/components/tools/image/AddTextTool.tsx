/** Add text: type, then drag it (or tap a spot) on the image; drawn at full size. */
import { PaintStyle, SkCanvas, Skia } from '@shopify/react-native-skia';
import { useCallback, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';

import { ActionButton, Field, IconName, ResultActions, Section, Segmented, Stepper, ToolIntro, ToolShell, guard } from '../ToolKit';
import { ColorChoice, PickButtons, useBatch } from './common';
import { OverlayPreview, usePreview } from './OverlayPreview';
import { drawTextBlock, ImageResult, InImage, renderOverlay, textBox, TextOpts } from '../../../utils/imageTools';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function AddTextTool({ title, icon, introTitle, intro }: { title: string; icon: IconName; introTitle: string; intro: string }) {
  const { busy, run } = useBatch();
  const [image, setImage] = useState<InImage | null>(null);
  const [result, setResult] = useState<ImageResult | null>(null);
  const [opts, setOpts] = useState<TextOpts>({ text: 'Your text', sizePct: 8, color: '#FFFFFF', bold: true, pill: true, x: 0.5, y: 0.5 });
  const { preview, error } = usePreview(image?.uri);
  const set = (patch: Partial<TextOpts>) => setOpts((o) => ({ ...o, ...patch }));
  const start = useRef({ x: 0.5, y: 0.5 });
  const latest = useRef(opts);
  latest.current = opts;

  const draw = useCallback(
    (canvas: SkCanvas, w: number, h: number) => {
      drawTextBlock(canvas, w, h, opts);
      if (!opts.text.trim()) return;
      // Dashed frame in the preview only: shows the text can be moved.
      const b = textBox(w, h, opts);
      const frame = Skia.Paint();
      frame.setStyle(PaintStyle.Stroke);
      frame.setStrokeWidth(Math.max(1.5, Math.min(w, h) / 300));
      frame.setColor(Skia.Color('rgba(31,132,203,0.9)'));
      frame.setPathEffect(Skia.PathEffect.MakeDash([b.size * 0.3, b.size * 0.2], 0));
      const pad = b.pad + b.size * 0.25;
      canvas.drawRect(Skia.XYWHRect(b.x - pad, b.y - pad, b.tw + pad * 2, b.th + pad * 2), frame);
    },
    [opts],
  );

  const save = () =>
    void guard(async () => {
      if (!image) return;
      const o = opts;
      const out = await run([image], 'Saving', (img) => renderOverlay(img, 'text', (c, w, h) => drawTextBlock(c, w, h, o)));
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
        <Image source={{ uri: result.uri }} style={{ width: '100%', height: 300, marginTop: 8, borderRadius: 16 }} resizeMode="contain" accessibilityLabel="Image with text" />
        <ResultActions
          files={[result]}
          origin="addText"
          onDone={() => {
            setResult(null);
            setImage(null);
          }}
        />
        <ActionButton kind="secondary" icon="edit" label="Keep editing" onPress={() => setResult(null)} />
      </ToolShell>
    );
  }

  return (
    <ToolShell title={title} busy={busy} scroll={false} footer={<ActionButton icon="check" label="Save image" onPress={save} disabled={!opts.text.trim()} />}>
      <View className="px-5" style={{ flex: 1.1 }}>
        <OverlayPreview preview={preview} error={error} draw={draw} className="flex-1">
          {(shown) => {
            const pan = Gesture.Pan()
              .runOnJS(true)
              .onStart(() => {
                start.current = { x: latest.current.x, y: latest.current.y };
              })
              .onUpdate((e) => set({ x: clamp01(start.current.x + e.translationX / shown.width), y: clamp01(start.current.y + e.translationY / shown.height) }));
            const tap = Gesture.Tap()
              .runOnJS(true)
              .onEnd((e) => set({ x: clamp01(e.x / shown.width), y: clamp01(e.y / shown.height) }));
            return (
              <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
                <View style={{ flex: 1 }} accessibilityLabel="Image. Drag to move the text, or tap where it should go." />
              </GestureDetector>
            );
          }}
        </OverlayPreview>
        <Text className="mt-1.5 text-center font-inter text-[12.5px] text-on-surface-variant">Drag the text, or tap where it should go.</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }} keyboardShouldPersistTaps="handled">
        <Section title="Text">
          <Field label="Text" value={opts.text} onChange={(text) => set({ text })} placeholder="Type here" />
        </Section>
        <Section title="Style">
          <View className="gap-2.5">
            <Stepper label="Size" value={opts.sizePct} onChange={(sizePct) => set({ sizePct })} min={2} max={30} step={1} format={(v) => `${v}%`} />
            <Segmented
              options={[
                { value: 'bold', label: 'Bold' },
                { value: 'regular', label: 'Regular' },
              ]}
              value={opts.bold ? 'bold' : 'regular'}
              onChange={(v) => set({ bold: v === 'bold' })}
            />
            <Segmented
              options={[
                { value: 'pill', label: 'Background pill' },
                { value: 'none', label: 'No background' },
              ]}
              value={opts.pill ? 'pill' : 'none'}
              onChange={(v) => set({ pill: v === 'pill' })}
            />
          </View>
        </Section>
        <Section title="Colour">
          <ColorChoice value={opts.color} onChange={(color) => set({ color })} />
        </Section>
      </ScrollView>
    </ToolShell>
  );
}
