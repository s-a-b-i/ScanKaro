/**
 * Enhance: the app's photo restore (levels, colour, sharpening) or one of the scan filters,
 * applied to the full image; compare before and after.
 */
import { useState } from 'react';
import { Image, View } from 'react-native';

import { ActionButton, IconName, ResultActions, Section, Segmented, ToolIntro, ToolShell, guard } from '../ToolKit';
import { BeforeAfter, PickButtons, useBatch } from './common';
import { ENHANCE_MODES, EnhanceMode, enhanceImage, ImageResult, InImage } from '../../../utils/imageTools';

export function EnhanceTool({ title, icon, introTitle, intro }: { title: string; icon: IconName; introTitle: string; intro: string }) {
  const { busy, run } = useBatch();
  const [image, setImage] = useState<InImage | null>(null);
  const [mode, setMode] = useState<EnhanceMode>('photo');
  const [result, setResult] = useState<(ImageResult & { mode: EnhanceMode }) | null>(null);
  const [before, setBefore] = useState(false);

  const enhance = () =>
    void guard(async () => {
      if (!image) return;
      const out = await run([image], 'Enhancing', (img) => enhanceImage(img, mode));
      const r = out.results[0];
      if (r) {
        setResult({ ...r, mode });
        setBefore(false);
      }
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

  const stale = !result || result.mode !== mode;
  return (
    <ToolShell title={title} busy={busy} footer={stale ? <ActionButton icon="auto-fix-high" label={result ? 'Apply this look' : 'Enhance'} onPress={enhance} /> : undefined}>
      <View className="mt-2 h-80 items-center justify-center overflow-hidden rounded-2xl bg-surface-container">
        <Image
          source={{ uri: result && !before ? result.uri : image.uri }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="contain"
          accessibilityLabel={result && !before ? 'Enhanced image' : 'Original image'}
        />
      </View>
      {result ? <BeforeAfter before={before} onChange={setBefore} /> : null}
      <Section title="Look" hint={mode === 'photo' ? 'Fixes faded, yellowed or dull colours and sharpens a little.' : 'Scan filters: best for pages, receipts and whiteboards.'}>
        <Segmented options={ENHANCE_MODES} value={mode} onChange={setMode} />
      </Section>
      {result && !stale ? (
        <ResultActions
          files={[result]}
          origin="enhance"
          onDone={() => {
            setResult(null);
            setImage(null);
          }}
        />
      ) : null}
    </ToolShell>
  );
}
