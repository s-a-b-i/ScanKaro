/**
 * The many-images tools that only re-encode or reshape: format converters, compress,
 * optimise, resize and rotate/flip. Pick → options → process (with progress and Cancel) →
 * results with Share / Keep / Gallery / Folder.
 */
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { ActionButton, IconName, ResultActions, Section, Segmented, Stepper, Field, ToolIntro, ToolShell, guard } from '../ToolKit';
import { Accept, ImageStrip, PickButtons, fitIn, useBatch, useBoxSize } from './common';
import {
  compressImage,
  encodeImage,
  FORMAT_LABEL,
  ImageResult,
  imageSize,
  InImage,
  OPTIMIZE,
  optimizeImage,
  OutFormat,
  resizeImage,
  resizeTarget,
  transformImage,
  Turn,
} from '../../../utils/imageTools';
import { formatSize } from '../../../utils/toolFiles';
import { Icon } from '../../Icon';

export type BatchKey = 'toJpg' | 'toPng' | 'toWebp' | 'pngToJpg' | 'jpgToPng' | 'compress' | 'optimize' | 'resize' | 'rotate';

const CONVERT: Partial<Record<BatchKey, { fmt: OutFormat; accept: Accept }>> = {
  toJpg: { fmt: 'jpeg', accept: 'any' },
  toPng: { fmt: 'png', accept: 'any' },
  toWebp: { fmt: 'webp', accept: 'any' },
  pngToJpg: { fmt: 'jpeg', accept: 'png' },
  jpgToPng: { fmt: 'png', accept: 'jpeg' },
};

const MAX_SIDES: { value: number; label: string }[] = [
  { value: 0, label: 'Original' },
  { value: 3840, label: '3840 px' },
  { value: 2560, label: '2560 px' },
  { value: 1920, label: '1920 px' },
  { value: 1280, label: '1280 px' },
];

export function BatchTool({ tool, title, icon, introTitle, intro }: { tool: BatchKey; title: string; icon: IconName; introTitle: string; intro: string }) {
  const convert = CONVERT[tool];
  const accept: Accept = convert?.accept ?? 'any';
  const { busy, run } = useBatch();
  const [images, setImages] = useState<InImage[]>([]);
  const [results, setResults] = useState<ImageResult[] | null>(null);
  const [stopped, setStopped] = useState(false);
  // Options
  const [quality, setQuality] = useState(tool === 'compress' ? 70 : 90);
  const [maxSide, setMaxSide] = useState(0);
  const [resizeMode, setResizeMode] = useState<'pct' | 'size'>('pct');
  const [pct, setPct] = useState(50);
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [lock, setLock] = useState(true);
  const [turn, setTurn] = useState<Turn>({ rotation: 0, flipH: false, flipV: false });
  const [firstSize, setFirstSize] = useState<{ width: number; height: number } | null>(null);

  const first = images[0];
  useEffect(() => {
    setFirstSize(null);
    if (!first) return;
    if (first.width && first.height) setFirstSize({ width: first.width, height: first.height });
    imageSize(first.uri)
      .then(setFirstSize)
      .catch(() => undefined);
  }, [first]);

  const add = (more: InImage[]) => {
    setImages((cur) => [...cur, ...more]);
    setResults(null);
  };
  const reset = () => {
    setImages([]);
    setResults(null);
    setTurn({ rotation: 0, flipH: false, flipV: false });
  };

  const outFmt = convert?.fmt;
  const lossy = outFmt === 'jpeg' || outFmt === 'webp';

  const process = (img: InImage): Promise<ImageResult> => {
    if (convert) return encodeImage(img, convert.fmt, lossy ? quality / 100 : 1, 'converted', null);
    if (tool === 'compress') return compressImage(img, quality / 100, maxSide || null);
    if (tool === 'optimize') return optimizeImage(img);
    if (tool === 'rotate') return transformImage(img, turn);
    // resize
    return (async () => {
      const src = await imageSize(img.uri);
      const w = parseInt(width, 10) || 0;
      const h = parseInt(height, 10) || 0;
      const target =
        resizeMode === 'pct'
          ? resizeTarget(src, { pct })
          : lock
            ? resizeTarget(src, w ? { width: w } : { height: h })
            : resizeTarget(src, { width: w || src.width, height: h || src.height });
      if (target.width > 12000 || target.height > 12000) throw new Error('That is too large; keep each side under 12000 px.');
      return resizeImage(img, target.width, target.height);
    })();
  };

  const canRun = (() => {
    if (!images.length) return false;
    if (tool === 'resize' && resizeMode === 'size') return (parseInt(width, 10) || 0) > 0 || (parseInt(height, 10) || 0) > 0;
    if (tool === 'rotate') return turn.rotation !== 0 || turn.flipH || turn.flipV;
    return true;
  })();

  const start = () =>
    void guard(async () => {
      const verb = tool === 'compress' ? 'Compressing' : tool === 'optimize' ? 'Optimising' : tool === 'resize' ? 'Resizing' : tool === 'rotate' ? 'Rotating' : 'Converting';
      const out = await run(images, verb, (img) => process(img));
      if (!out.results.length) return;
      setStopped(out.stopped);
      setResults(out.results);
    });

  const beforeBytes = useMemo(() => {
    if (!results) return 0;
    return images.slice(0, results.length).reduce((s, i) => s + (i.size || 0), 0);
  }, [images, results]);
  const notes = useMemo(() => [...new Set((results ?? []).map((r) => r.note).filter(Boolean))] as string[], [results]);

  // Width/height fields that keep the first image's aspect when locked.
  const setW = (t: string) => {
    setWidth(t);
    const n = parseInt(t, 10);
    if (lock && firstSize && n > 0) setHeight(String(Math.round((firstSize.height * n) / firstSize.width)));
  };
  const setH = (t: string) => {
    setHeight(t);
    const n = parseInt(t, 10);
    if (lock && firstSize && n > 0) setWidth(String(Math.round((firstSize.width * n) / firstSize.height)));
  };

  if (!images.length) {
    return (
      <ToolShell title={title} busy={busy}>
        <ToolIntro icon={icon} title={introTitle} text={intro}>
          <PickButtons multiple accept={accept} onPicked={add} />
        </ToolIntro>
      </ToolShell>
    );
  }

  return (
    <ToolShell
      title={title}
      subtitle={`${images.length} image${images.length === 1 ? '' : 's'}`}
      busy={busy}
      footer={results ? undefined : <ActionButton icon="play-arrow" label={actionLabel(tool, outFmt, images.length)} onPress={start} disabled={!canRun} />}
    >
      <View className="mt-2">
        <ImageStrip
          images={images}
          onRemove={(i) => {
            setImages((cur) => cur.filter((_, k) => k !== i));
            setResults(null);
          }}
        />
        {!results ? (
          <View className="mt-3">
            <PickButtons compact multiple accept={accept} onPicked={add} />
          </View>
        ) : null}
      </View>

      {results ? (
        <>
          {stopped ? <Note text={`Stopped: ${results.length} of ${images.length} done.`} /> : null}
          {notes.map((n) => (
            <Note key={n} text={n} />
          ))}
          {results.length === 1 ? (
            <Image source={{ uri: results[0].uri }} style={{ width: '100%', height: 220, marginTop: 16, borderRadius: 16 }} resizeMode="contain" accessibilityLabel="Result preview" />
          ) : null}
          <ResultActions files={results} before={['compress', 'optimize'].includes(tool) || convert ? beforeBytes : undefined} origin={tool} onDone={reset} />
        </>
      ) : (
        <>
          {convert ? (
            <>
              <Section
                title="Output"
                hint={
                  convert.fmt === 'jpeg'
                    ? 'JPG has no transparency: see-through areas become white.'
                    : convert.fmt === 'png'
                      ? 'PNG is lossless: files are larger, quality is kept exactly.'
                      : 'WebP keeps transparency and is usually smaller than JPG.'
                }
              >
                <Text className="font-inter-semibold text-[16px] text-on-surface">{FORMAT_LABEL[convert.fmt]}</Text>
              </Section>
              {lossy ? (
                <Section title="Quality">
                  <Stepper label="Quality" value={quality} onChange={setQuality} min={10} max={100} step={5} format={(v) => `${v}%`} />
                </Section>
              ) : null}
            </>
          ) : null}

          {tool === 'compress' ? (
            <>
              <Section title="Quality" hint="Lower is smaller. 60–80% looks the same to most eyes.">
                <Stepper label="Quality" value={quality} onChange={setQuality} min={10} max={95} step={5} format={(v) => `${v}%`} />
              </Section>
              <Section title="Longest side" hint="PNGs become JPG (or WebP when they have transparency), since PNG has no quality setting.">
                <Segmented options={MAX_SIDES} value={maxSide} onChange={setMaxSide} />
              </Section>
            </>
          ) : null}

          {tool === 'optimize' ? (
            <Section title="What it does">
              <Text className="font-inter text-[14.5px] leading-[21px] text-on-surface">
                {`• Longest side at most ${OPTIMIZE.maxSide} px\n• JPG at ${Math.round(OPTIMIZE.quality * 100)}% quality, or WebP when the image has transparency\n• If a file would not get smaller, it is kept as it was`}
              </Text>
              <Text className="mt-2 font-inter text-[13px] text-on-surface-variant">
                {`Selected: ${formatSize(images.reduce((s, i) => s + (i.size || 0), 0))}`}
              </Text>
            </Section>
          ) : null}

          {tool === 'resize' ? (
            <>
              <Section title="Resize by">
                <Segmented
                  options={[
                    { value: 'pct', label: 'Percentage' },
                    { value: 'size', label: 'Width × height' },
                  ]}
                  value={resizeMode}
                  onChange={setResizeMode}
                />
              </Section>
              {resizeMode === 'pct' ? (
                <Section title="Scale" hint={firstSize ? `First image: ${firstSize.width} × ${firstSize.height} → ${Math.round((firstSize.width * pct) / 100)} × ${Math.round((firstSize.height * pct) / 100)} px` : undefined}>
                  <Stepper label="Size" value={pct} onChange={setPct} min={5} max={400} step={5} format={(v) => `${v}%`} />
                </Section>
              ) : (
                <Section
                  title="Size in pixels"
                  hint={
                    lock
                      ? images.length > 1
                        ? 'Each image keeps its own shape: the width (or height) you enter is used, the other side follows.'
                        : 'The other side follows to keep the shape.'
                      : 'Exact size: the image is stretched if the shape differs.'
                  }
                >
                  <View className="gap-2.5">
                    <Field label="Width" value={width} onChange={setW} numeric suffix="px" placeholder={firstSize ? String(firstSize.width) : ''} />
                    <Field label="Height" value={height} onChange={setH} numeric suffix="px" placeholder={firstSize ? String(firstSize.height) : ''} />
                    <Segmented
                      options={[
                        { value: 'lock', label: 'Keep aspect' },
                        { value: 'free', label: 'Free' },
                      ]}
                      value={lock ? 'lock' : 'free'}
                      onChange={(v) => setLock(v === 'lock')}
                    />
                  </View>
                </Section>
              )}
            </>
          ) : null}

          {tool === 'rotate' ? <RotateOptions image={first} size={firstSize} turn={turn} onChange={setTurn} multi={images.length > 1} /> : null}
        </>
      )}
    </ToolShell>
  );
}

function actionLabel(tool: BatchKey, fmt: OutFormat | undefined, n: number) {
  const s = n > 1 ? ` ${n} images` : '';
  if (fmt) return `Convert${s} to ${FORMAT_LABEL[fmt]}`;
  if (tool === 'compress') return `Compress${s}`;
  if (tool === 'optimize') return `Optimise${s}`;
  if (tool === 'resize') return `Resize${s}`;
  return `Apply${s}`;
}

function Note({ text }: { text: string }) {
  return (
    <View className="mt-4 flex-row items-center rounded-2xl bg-surface-container px-4 py-3">
      <Icon name="info-outline" size={18} className="text-on-surface-variant" />
      <Text className="ml-2 flex-1 font-inter text-[13.5px] text-on-surface">{text}</Text>
    </View>
  );
}

function RotateOptions({
  image,
  size,
  turn,
  onChange,
  multi,
}: {
  image: InImage;
  size: { width: number; height: number } | null;
  turn: Turn;
  onChange: (t: Turn) => void;
  multi: boolean;
}) {
  const { size: box, onLayout } = useBoxSize();
  const odd = turn.rotation % 180 !== 0;
  const aspect = size ? size.width / size.height : 1;
  const shown = box ? fitIn(box, odd ? 1 / aspect : aspect) : null;
  const rotate = (by: number) => onChange({ ...turn, rotation: (((turn.rotation + by) % 360) + 360) % 360 as Turn['rotation'] });

  const buttons: { icon: IconName; label: string; onPress: () => void; active?: boolean }[] = [
    { icon: 'rotate-left', label: 'Rotate left', onPress: () => rotate(-90) },
    { icon: 'rotate-right', label: 'Rotate right', onPress: () => rotate(90) },
    { icon: 'flip', label: 'Flip horizontal', onPress: () => onChange({ ...turn, flipH: !turn.flipH }), active: turn.flipH },
    { icon: 'flip', label: 'Flip vertical', onPress: () => onChange({ ...turn, flipV: !turn.flipV }), active: turn.flipV },
  ];

  return (
    <View className="mt-5">
      <View onLayout={onLayout} className="h-72 items-center justify-center overflow-hidden rounded-2xl bg-surface-container">
        {shown ? (
          <Image
            source={{ uri: image.uri }}
            accessibilityLabel="Preview"
            resizeMode="stretch"
            style={{
              width: odd ? shown.height : shown.width,
              height: odd ? shown.width : shown.height,
              transform: [{ scaleX: turn.flipH ? -1 : 1 }, { scaleY: turn.flipV ? -1 : 1 }, { rotate: `${turn.rotation}deg` }],
            }}
          />
        ) : null}
      </View>
      {multi ? <Text className="mt-2 font-inter text-[12.5px] text-on-surface-variant">The same turn is applied to every image. Preview shows the first.</Text> : null}
      <View className="mt-4 flex-row justify-between">
        {buttons.map((b) => (
          <Pressable
            key={b.label}
            onPress={b.onPress}
            accessibilityRole="button"
            accessibilityLabel={b.label}
            accessibilityState={b.active != null ? { selected: b.active } : undefined}
            className={`h-16 w-[23%] items-center justify-center rounded-2xl ${b.active ? 'bg-primary' : 'bg-surface-container'}`}
          >
            <View style={b.label === 'Flip vertical' ? { transform: [{ rotate: '90deg' }] } : undefined}>
              <Icon name={b.icon} size={22} className={b.active ? 'text-on-primary' : 'text-on-surface'} />
            </View>
            <Text className={`mt-1 font-inter text-[11px] ${b.active ? 'text-on-primary' : 'text-on-surface-variant'}`} numberOfLines={1}>
              {b.label.replace('Rotate ', '').replace('Flip horizontal', 'Flip ↔').replace('Flip vertical', 'Flip ↕')}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text className="mt-3 text-center font-inter text-[13px] text-on-surface-variant">
        {turn.rotation ? `Rotated ${turn.rotation}°` : 'Not rotated'}
        {turn.flipH ? ' · flipped ↔' : ''}
        {turn.flipV ? ' · flipped ↕' : ''}
      </Text>
    </View>
  );
}
