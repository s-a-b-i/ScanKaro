/** Watermark: text on one or many images, in a corner, centred or tiled across; full size output. */
import { SkCanvas } from '@shopify/react-native-skia';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ActionButton, Field, IconName, ResultActions, Section, Stepper, ToolIntro, ToolShell, guard } from '../ToolKit';
import { ColorChoice, ImageStrip, PickButtons, useBatch } from './common';
import { OverlayPreview, usePreview } from './OverlayPreview';
import { drawWatermark, GridPos, ImageResult, InImage, renderOverlay, WatermarkOpts } from '../../../utils/imageTools';

const GRID: GridPos[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
const GRID_LABEL: Record<GridPos, string> = {
  tl: 'Top left',
  tc: 'Top centre',
  tr: 'Top right',
  ml: 'Middle left',
  mc: 'Centre',
  mr: 'Middle right',
  bl: 'Bottom left',
  bc: 'Bottom centre',
  br: 'Bottom right',
};

export function WatermarkTool({ title, icon, introTitle, intro }: { title: string; icon: IconName; introTitle: string; intro: string }) {
  const { busy, run } = useBatch();
  const [images, setImages] = useState<InImage[]>([]);
  const [results, setResults] = useState<ImageResult[] | null>(null);
  const [stopped, setStopped] = useState(false);
  const [opts, setOpts] = useState<WatermarkOpts>({ text: `© ${new Date().getFullYear()}`, sizePct: 6, opacity: 0.5, color: '#FFFFFF', position: 'br' });
  const { preview, error } = usePreview(images[0]?.uri);
  const set = (patch: Partial<WatermarkOpts>) => setOpts((o) => ({ ...o, ...patch }));

  const draw = useCallback((canvas: SkCanvas, w: number, h: number) => drawWatermark(canvas, w, h, opts), [opts]);

  const apply = () =>
    void guard(async () => {
      const o = opts;
      const out = await run(images, 'Watermarking', (img) => renderOverlay(img, 'watermarked', (c, w, h) => drawWatermark(c, w, h, o)));
      if (!out.results.length) return;
      setStopped(out.stopped);
      setResults(out.results);
    });

  if (!images.length) {
    return (
      <ToolShell title={title} busy={busy}>
        <ToolIntro icon={icon} title={introTitle} text={intro}>
          <PickButtons multiple onPicked={setImages} />
        </ToolIntro>
      </ToolShell>
    );
  }

  return (
    <ToolShell
      title={title}
      subtitle={`${images.length} image${images.length === 1 ? '' : 's'}`}
      busy={busy}
      footer={results ? undefined : <ActionButton icon="branding-watermark" label={images.length > 1 ? `Watermark ${images.length} images` : 'Add watermark'} onPress={apply} disabled={!opts.text.trim()} />}
    >
      <View className="mt-2">
        <OverlayPreview preview={preview} error={error} draw={draw} />
        {images.length > 1 ? <Text className="mt-2 font-inter text-[12.5px] text-on-surface-variant">Preview shows the first image; size is relative, so it looks the same on every image.</Text> : null}
      </View>
      {results ? (
        <>
          {stopped ? <Text className="mt-4 font-inter text-[13.5px] text-on-surface">{`Stopped: ${results.length} of ${images.length} done.`}</Text> : null}
          {results[0]?.note ? <Text className="mt-4 font-inter text-[13.5px] text-on-surface-variant">{results[0].note}</Text> : null}
          <ResultActions
            files={results}
            origin="watermark"
            onDone={() => {
              setResults(null);
              setImages([]);
            }}
          />
        </>
      ) : (
        <>
          <View className="mt-4">
            <ImageStrip images={images} onRemove={(i) => setImages((cur) => cur.filter((_, k) => k !== i))} />
          </View>
          <Section title="Text">
            <Field label="Text" value={opts.text} onChange={(text) => set({ text })} placeholder="Your name or ©" />
          </Section>
          <Section title="Look">
            <View className="gap-2.5">
              <Stepper label="Size" value={opts.sizePct} onChange={(sizePct) => set({ sizePct })} min={2} max={20} step={1} format={(v) => `${v}%`} />
              <Stepper label="Opacity" value={Math.round(opts.opacity * 100)} onChange={(v) => set({ opacity: v / 100 })} min={10} max={100} step={10} format={(v) => `${v}%`} />
            </View>
          </Section>
          <Section title="Colour">
            <ColorChoice value={opts.color} onChange={(color) => set({ color })} />
          </Section>
          <Section title="Position">
            <View className="flex-row items-start gap-4">
              <View className="w-[150px] flex-row flex-wrap gap-1.5" accessibilityRole="radiogroup">
                {GRID.map((p) => {
                  const active = opts.position === p;
                  return (
                    <Pressable
                      key={p}
                      onPress={() => set({ position: p })}
                      accessibilityRole="radio"
                      accessibilityLabel={GRID_LABEL[p]}
                      accessibilityState={{ checked: active }}
                      className={`h-11 w-11 items-center justify-center rounded-xl ${active ? 'bg-primary' : 'bg-surface-container'}`}
                    >
                      <View className={`h-2.5 w-2.5 rounded-full ${active ? 'bg-on-primary' : 'bg-on-surface-variant'}`} />
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                onPress={() => set({ position: 'tile' })}
                accessibilityRole="radio"
                accessibilityState={{ checked: opts.position === 'tile' }}
                className={`h-[144px] flex-1 items-center justify-center rounded-2xl px-3 ${opts.position === 'tile' ? 'bg-primary' : 'bg-surface-container'}`}
              >
                <Text className={`text-center font-inter-semibold text-[15px] ${opts.position === 'tile' ? 'text-on-primary' : 'text-on-surface'}`}>Tiled diagonal</Text>
                <Text className={`mt-1 text-center font-inter text-[12px] ${opts.position === 'tile' ? 'text-on-primary' : 'text-on-surface-variant'}`}>Repeats across the whole image</Text>
              </Pressable>
            </View>
          </Section>
        </>
      )}
    </ToolShell>
  );
}
