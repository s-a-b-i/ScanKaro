/**
 * Background remover: the phone finds the subject (ML Kit subject segmentation), and the
 * image is cut out at full size onto transparency, white or any colour.
 */
import { Canvas, Picture, SkImage, createPicture } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { ActionButton, IconName, ResultActions, Section, Segmented, ToolIntro, ToolShell, guard } from '../ToolKit';
import { BeforeAfter, ColorChoice, PickButtons, fitIn, useBatch, useBoxSize } from './common';
import {
  bgRemovalAvailable,
  CutOut,
  cutOutSubject,
  drawChecker,
  drawCutOut,
  ImageResult,
  InImage,
  previewCutOut,
  renderCutOut,
} from '../../../utils/imageTools';

type BgKind = 'transparent' | 'white' | 'color';

export function BgRemoveTool({ title, icon, introTitle, intro }: { title: string; icon: IconName; introTitle: string; intro: string }) {
  const { busy, run } = useBatch();
  const [image, setImage] = useState<InImage | null>(null);
  const [cut, setCut] = useState<CutOut | null>(null);
  const [preview, setPreview] = useState<{ image: SkImage; mask: SkImage } | null>(null);
  const [bgKind, setBgKind] = useState<BgKind>('transparent');
  const [color, setColor] = useState('#1E88E5');
  const [before, setBefore] = useState(false);
  const [result, setResult] = useState<ImageResult | null>(null);
  const { size: box, onLayout } = useBoxSize();

  const bg = bgKind === 'transparent' ? null : bgKind === 'white' ? '#FFFFFF' : color;

  const start = (img: InImage) =>
    void guard(async () => {
      setImage(img);
      setResult(null);
      const out = await run([img], 'Finding the subject', (i) => cutOutSubject(i.uri));
      const c = out.results[0];
      if (!c) return;
      setCut(c);
      setPreview(previewCutOut(c));
      setBefore(false);
    }, 'Could not remove the background');

  const save = () =>
    void guard(async () => {
      if (!cut || !image) return;
      const out = await run([image], 'Saving', async (img) => renderCutOut(cut, img.name, bg));
      if (out.results[0]) setResult(out.results[0]);
    });

  const shown = box && preview ? fitIn(box, preview.image.width() / preview.image.height()) : null;
  const picture = useMemo(() => {
    if (!shown || !preview) return null;
    return createPicture(
      (canvas) => {
        if (!bg) drawChecker(canvas, shown.width, shown.height, 12);
        drawCutOut(canvas, preview, shown.width, shown.height, bg);
      },
      { width: shown.width, height: shown.height },
    );
  }, [shown?.width, shown?.height, preview, bg]); // eslint-disable-line react-hooks/exhaustive-deps

  const restart = () => {
    setImage(null);
    setCut(null);
    setPreview(null);
    setResult(null);
  };

  if (!image || !cut) {
    return (
      <ToolShell title={title} busy={busy}>
        <ToolIntro icon={icon} title={introTitle} text={bgRemovalAvailable ? intro : 'Background removal needs the latest version of the app. Update OmniKit and try again.'}>
          {bgRemovalAvailable ? <PickButtons multiple={false} onPicked={(imgs) => start(imgs[0])} /> : null}
        </ToolIntro>
      </ToolShell>
    );
  }

  return (
    <ToolShell title={title} busy={busy} footer={result ? undefined : <ActionButton icon="check" label="Save image" onPress={save} />}>
      <View onLayout={onLayout} className="mt-2 h-80 items-center justify-center overflow-hidden rounded-2xl bg-surface-container">
        {before ? (
          <Image source={{ uri: image.uri }} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityLabel="Original image" />
        ) : shown && picture ? (
          <Canvas style={{ width: shown.width, height: shown.height }} accessibilityLabel="Image without background">
            <Picture picture={picture} />
          </Canvas>
        ) : null}
      </View>
      <BeforeAfter before={before} onChange={setBefore} />
      {cut.scaledDown ? <Text className="text-center font-inter text-[12.5px] text-on-surface-variant">Large image: saved at 4096 px on the long side.</Text> : null}
      {result ? (
        <ResultActions files={[result]} origin="bgRemove" onDone={restart} />
      ) : (
        <>
          <Section title="Background" hint={bgKind === 'transparent' ? 'Saved as PNG to keep the transparency.' : 'Saved as JPG.'}>
            <Segmented
              options={[
                { value: 'transparent', label: 'Transparent' },
                { value: 'white', label: 'White' },
                { value: 'color', label: 'Colour' },
              ]}
              value={bgKind}
              onChange={setBgKind}
            />
          </Section>
          {bgKind === 'color' ? (
            <Section title="Colour">
              <ColorChoice value={color} onChange={setColor} />
            </Section>
          ) : null}
        </>
      )}
      {result ? <ActionButton kind="secondary" icon="palette" label="Change background" onPress={() => setResult(null)} /> : null}
    </ToolShell>
  );
}
