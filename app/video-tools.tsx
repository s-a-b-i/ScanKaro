/**
 * Video tools, one screen per `tool` param: to audio, compress, trim, cut, GIF, rotate, join,
 * speed, resolution, extract audio, thumbnail and details. Everything runs on the phone
 * (modules/media-tools: Media3 Transformer on Android). Pick a video, preview it, set the
 * options, process with progress and Cancel, then preview the result and keep / share / save it.
 */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Text, View } from 'react-native';

import { AudioStage, useClipAudio } from '../components/tools/media/AudioStage';
import { FileCard, InfoList, Notes, TrimControls, Unavailable } from '../components/tools/media/MediaBits';
import { useMediaJob } from '../components/tools/media/useMediaJob';
import { useClipPlayer, VideoStage } from '../components/tools/media/VideoStage';
import { ActionButton, guard, IconName, ResultActions, ResultFile, Section, Segmented, ToolIntro, ToolShell } from '../components/tools/ToolKit';
import { formatSize, mimeOf, sizeOf } from '../utils/toolFiles';
import {
  bitrateFor,
  displaySize,
  estimateBytes,
  formatMs,
  GIF_LIMITS,
  media,
  MediaResult,
  mediaToolsAvailable,
  mediaToolsMissingReason,
  outputFor,
  PickedMedia,
  pickMediaFiles,
  pickVideosFromGallery,
  resolutionChoices,
  scaledSize,
} from '../utils/videoTools';

type ToolKey =
  | 'toAudio'
  | 'compress'
  | 'trim'
  | 'cut'
  | 'gif'
  | 'rotate'
  | 'merge'
  | 'speed'
  | 'resolution'
  | 'extractAudio'
  | 'thumbnail'
  | 'metadata';

const TOOLS: Record<ToolKey, { title: string; icon: IconName; heading: string; text: string; action: string }> = {
  toAudio: {
    title: 'Video to audio (M4A)',
    icon: 'audiotrack',
    heading: 'Keep just the sound',
    text: 'Saves the sound of a video as an M4A (AAC) audio file that plays everywhere.',
    action: 'Convert to M4A',
  },
  extractAudio: {
    title: 'Extract audio',
    icon: 'music-video',
    heading: 'Extract the audio track',
    text: 'Pulls the sound track out of a video as an M4A (AAC) file.',
    action: 'Extract audio',
  },
  compress: {
    title: 'Compress video',
    icon: 'compress',
    heading: 'Make a video smaller',
    text: 'Re-encodes the video at a lower bit rate (and size, if you like) so it is easier to send.',
    action: 'Compress',
  },
  trim: {
    title: 'Trim video',
    icon: 'content-cut',
    heading: 'Keep the part you want',
    text: 'Drag the handles, or play and set the start and end at the playhead.',
    action: 'Trim',
  },
  cut: {
    title: 'Cut out a part',
    icon: 'content-cut',
    heading: 'Remove a section',
    text: 'Mark the part to remove; the pieces before and after it are joined.',
    action: 'Cut it out',
  },
  gif: {
    title: 'Video to GIF',
    icon: 'gif',
    heading: 'Make an animated GIF',
    text: `Turns up to ${GIF_LIMITS.maxMs / 1000} seconds of a video into a looping GIF (up to ${GIF_LIMITS.maxSide} px, ${GIF_LIMITS.maxFps} frames a second).`,
    action: 'Make GIF',
  },
  rotate: {
    title: 'Rotate video',
    icon: 'rotate-right',
    heading: 'Turn a video',
    text: 'Fixes sideways or upside-down videos.',
    action: 'Rotate',
  },
  merge: {
    title: 'Join videos',
    icon: 'video-library',
    heading: 'Join videos into one',
    text: 'Plays your clips one after another in a single video. Clips of a different shape get black bars.',
    action: 'Join',
  },
  speed: {
    title: 'Change speed',
    icon: 'speed',
    heading: 'Speed up or slow down',
    text: 'From a quarter speed to four times faster. The sound keeps its normal pitch.',
    action: 'Change speed',
  },
  resolution: {
    title: 'Change resolution',
    icon: 'aspect-ratio',
    heading: 'Resize a video',
    text: 'Makes the picture smaller (for example 720p), keeping its shape.',
    action: 'Resize',
  },
  thumbnail: {
    title: 'Video thumbnail',
    icon: 'photo',
    heading: 'Save a frame as a photo',
    text: 'Play or scrub to the moment you want and save that frame as a JPEG.',
    action: 'Save frame',
  },
  metadata: {
    title: 'Video details',
    icon: 'info-outline',
    heading: 'See what is in a video',
    text: 'Resolution, length, frame rate, codecs, bit rate, size and when it was recorded.',
    action: '',
  },
};

const SPEEDS = [0.25, 0.5, 0.75, 1.25, 1.5, 2, 3, 4];

type Result = { files: ResultFile[]; kind: 'video' | 'audio' | 'image'; notes?: string[]; before?: number; width?: number; height?: number };

export default function VideoToolsScreen() {
  const params = useLocalSearchParams<{ tool?: string }>();
  const tool: ToolKey = (params.tool && params.tool in TOOLS ? params.tool : 'trim') as ToolKey;
  const meta = TOOLS[tool];
  const multiple = tool === 'merge';

  const [files, setFiles] = useState<PickedMedia[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [quality, setQuality] = useState<'high' | 'medium' | 'small'>('medium');
  const [height, setHeight] = useState(0);
  const [rotate, setRotate] = useState(90);
  const [speed, setSpeed] = useState(2);
  const [gifFps, setGifFps] = useState(10);
  const [gifWidth, setGifWidth] = useState(320);
  const [thumbSize, setThumbSize] = useState(0);
  const job = useMediaJob();

  const src = files[0] ?? null;
  const source = useClipPlayer(result ? null : src?.uri ?? null);
  const resultVideo = useClipPlayer(result?.kind === 'video' ? result.files[0].uri : null);
  const resultAudio = useClipAudio(result?.kind === 'audio' ? result.files[0].uri : null);

  const durationMs = src?.info.durationMs || Math.round((source.player.duration || 0) * 1000);
  const shape = src ? displaySize(src.info) : null;
  const aspect = shape ? shape.width / shape.height : null;
  const heights = useMemo(() => (src ? resolutionChoices(src.info) : []), [src]);

  // Stop the work if the screen closes mid-way.
  const { cancel } = job;
  useEffect(() => () => cancel(), [cancel]);

  // Fresh ranges and options for each new video.
  useEffect(() => {
    if (!src) return;
    const d = src.info.durationMs ?? 0;
    if (tool === 'gif') setRange({ start: 0, end: Math.min(d, 5000) });
    else if (tool === 'cut') setRange({ start: Math.round(d * 0.4), end: Math.round(d * 0.6) });
    else setRange({ start: 0, end: d });
    if (tool === 'resolution') setHeight(resolutionChoices(src.info)[0] ?? 0);
    else setHeight(0);
  }, [src, tool]);

  const pick = (from: 'gallery' | 'files', add = false) =>
    guard(async () => {
      job.setBusy({ message: 'Opening…' });
      try {
        const picked = from === 'gallery' ? await pickVideosFromGallery(multiple) : await pickMediaFiles('video', multiple);
        if (!picked?.length) return;
        setResult(null);
        setFiles((prev) => (add ? [...prev, ...picked] : picked));
      } finally {
        job.setBusy(null);
      }
    }, 'Could not open the video');

  const reset = () => {
    setResult(null);
    setFiles([]);
  };

  const finish = (r: MediaResult | null, name: string, kind: Result['kind'], extra?: Partial<Result>) => {
    if (!r) return;
    setResult({
      files: [{ uri: r.uri, name, mimeType: mimeOf(name), size: r.size || sizeOf(r.uri) }],
      kind,
      notes: r.notes,
      width: r.width,
      height: r.height,
      ...extra,
    });
  };

  const process = () =>
    guard(async () => {
      if (!src) return;
      source.pause();
      const input = src.uri;
      switch (tool) {
        case 'toAudio':
        case 'extractAudio': {
          if (!src.info.hasAudio) throw new Error('This video has no sound.');
          const out = outputFor(src.name, 'audio', 'm4a');
          const r = await job.run('Extracting the sound…', (jobId) => media.transform({ jobId, input, output: out.uri, audioOnly: true }));
          return finish(r, out.name, 'audio');
        }
        case 'compress': {
          const size = scaledSize(src.info, height);
          const bitrate = bitrateFor(size.width, size.height, src.info.frameRate ?? 30, quality);
          const out = outputFor(src.name, 'compressed', 'mp4');
          const r = await job.run('Compressing…', (jobId) =>
            media.transform({ jobId, input, output: out.uri, videoBitrate: bitrate, targetHeight: height || undefined }),
          );
          return finish(r, out.name, 'video', { before: src.size });
        }
        case 'trim': {
          const out = outputFor(src.name, 'trimmed', 'mp4');
          const r = await job.run('Trimming…', (jobId) =>
            media.transform({ jobId, input, output: out.uri, startMs: range.start, endMs: range.end }),
          );
          return finish(r, out.name, 'video');
        }
        case 'cut': {
          const keep = [
            { startMs: 0, endMs: range.start },
            { startMs: range.end, endMs: durationMs },
          ].filter((k) => k.endMs - k.startMs >= 100);
          if (!keep.length) throw new Error('That would remove the whole video. Mark a smaller part.');
          const out = outputFor(src.name, 'cut', 'mp4');
          const r = await job.run('Cutting…', (jobId) => media.cut({ jobId, input, output: out.uri, keepRanges: keep }));
          return finish(r, out.name, 'video');
        }
        case 'gif': {
          const out = outputFor(src.name, 'GIF', 'gif');
          const r = await job.run('Making the GIF…', (jobId) =>
            media.toGif({ jobId, input, output: out.uri, startMs: range.start, endMs: range.end, fps: gifFps, width: gifWidth }),
          );
          return finish(r, out.name, 'image');
        }
        case 'rotate': {
          const out = outputFor(src.name, 'rotated', 'mp4');
          const r = await job.run('Rotating…', (jobId) => media.transform({ jobId, input, output: out.uri, rotateDegrees: rotate }));
          return finish(r, out.name, 'video');
        }
        case 'merge': {
          if (files.length < 2) throw new Error('Add at least two videos to join.');
          const out = outputFor(src.name, 'joined', 'mp4');
          const r = await job.run(`Joining ${files.length} videos…`, (jobId) =>
            media.merge({ jobId, inputs: files.map((f) => f.uri), output: out.uri }),
          );
          return finish(r, out.name, 'video');
        }
        case 'speed': {
          const out = outputFor(src.name, `${speed}x`, 'mp4');
          const r = await job.run('Changing speed…', (jobId) => media.transform({ jobId, input, output: out.uri, speed }));
          return finish(r, out.name, 'video');
        }
        case 'resolution': {
          if (!height) throw new Error('This video is already very small.');
          const out = outputFor(src.name, `${height}p`, 'mp4');
          const r = await job.run('Resizing…', (jobId) => media.transform({ jobId, input, output: out.uri, targetHeight: height }));
          return finish(r, out.name, 'video', { before: src.size });
        }
        case 'thumbnail': {
          const at = source.timeMs;
          const out = outputFor(src.name, `frame ${formatMs(at).replace(/:/g, '.')}`, 'jpg');
          const r = await job.run('Saving the frame…', (jobId) =>
            media.thumbnail({ jobId, input, output: out.uri, timeMs: at, maxSize: thumbSize || undefined }),
          );
          return finish(r, out.name, 'image');
        }
        case 'metadata':
          return;
      }
    }, 'Could not finish');

  const move = (i: number, d: -1 | 1) =>
    setFiles((prev) => {
      const next = [...prev];
      const j = i + d;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  // ---- Views ------------------------------------------------------------------------------

  if (!mediaToolsAvailable) {
    return (
      <ToolShell title={meta.title}>
        <ToolIntro icon={meta.icon} title={meta.heading} text={meta.text} />
        <Unavailable reason={mediaToolsMissingReason} />
      </ToolShell>
    );
  }

  if (!src) {
    return (
      <ToolShell title={meta.title} busy={job.busy}>
        <ToolIntro icon={meta.icon} title={meta.heading} text={meta.text}>
          <ActionButton icon="video-library" label={multiple ? 'Choose videos' : 'Choose a video'} onPress={() => void pick('gallery')} />
          <ActionButton kind="secondary" icon="folder-open" label="Pick from files" onPress={() => void pick('files')} />
        </ToolIntro>
      </ToolShell>
    );
  }

  if (result) {
    const r = result.files[0];
    return (
      <ToolShell title={meta.title} subtitle="Done">
        {result.kind === 'video' ? <VideoStage player={resultVideo.player} aspect={result.width && result.height ? result.width / result.height : aspect} /> : null}
        {result.kind === 'audio' ? (
          <AudioStage player={resultAudio.player} timeMs={resultAudio.timeMs} durationMs={resultAudio.durationMs} playing={resultAudio.playing} title={r.name} />
        ) : null}
        {result.kind === 'image' ? (
          <View className="mt-2 items-center overflow-hidden rounded-2xl bg-surface-container">
            <Image
              source={{ uri: r.uri }}
              style={{ width: '100%', aspectRatio: result.width && result.height ? result.width / result.height : aspect ?? 1 }}
              resizeMode="contain"
              accessibilityLabel={r.name}
            />
          </View>
        ) : null}
        <Notes notes={result.notes} />
        <ResultActions files={result.files} before={result.before} origin={`video-${tool}`} onDone={reset} />
      </ToolShell>
    );
  }

  const needsRange = tool === 'trim' || tool === 'cut' || tool === 'gif';
  const footer =
    tool === 'metadata' ? null : (
      <ActionButton
        icon={meta.icon}
        label={meta.action}
        onPress={() => void process()}
        disabled={
          (needsRange && !durationMs) ||
          (tool === 'merge' && files.length < 2) ||
          ((tool === 'toAudio' || tool === 'extractAudio') && !src.info.hasAudio) ||
          (tool === 'resolution' && !height)
        }
      />
    );

  return (
    <ToolShell title={meta.title} busy={job.busy} footer={footer}>
      {tool !== 'merge' ? <VideoStage player={source.player} aspect={aspect} /> : null}

      {tool === 'merge' ? (
        <Section title={`${files.length} video${files.length === 1 ? '' : 's'}, in this order`} hint="The first video sets the size of the joined video.">
          {files.map((f, i) => (
            <FileCard
              key={`${f.uri}-${i}`}
              file={f}
              icon="movie"
              onUp={i > 0 ? () => move(i, -1) : undefined}
              onDown={i < files.length - 1 ? () => move(i, 1) : undefined}
              onRemove={() => setFiles((prev) => prev.filter((_, k) => k !== i))}
            />
          ))}
          <View className="mt-3 flex-row gap-3">
            <ActionButton flex kind="secondary" icon="add" label="Add videos" onPress={() => void pick('gallery', true)} />
            <ActionButton flex kind="secondary" icon="folder-open" label="From files" onPress={() => void pick('files', true)} />
          </View>
        </Section>
      ) : (
        <FileCard file={src} icon="movie" onChange={() => void pick('gallery')} />
      )}

      {tool === 'metadata' ? (
        <Section title="Details">
          <InfoList file={src} />
        </Section>
      ) : null}

      {(tool === 'toAudio' || tool === 'extractAudio') && (
        <Section
          title="Output"
          hint={
            src.info.hasAudio
              ? 'M4A (AAC). MP3 is not offered: Android has no built-in MP3 encoder, and M4A plays on all phones and computers.'
              : undefined
          }
        >
          {src.info.hasAudio ? (
            <Text className="font-inter text-[15px] text-on-surface">Audio, {formatMs(src.info.durationMs ?? 0)} long</Text>
          ) : (
            <Text className="font-inter text-[15px] text-[#D93025]">This video has no sound to extract.</Text>
          )}
        </Section>
      )}

      {needsRange && durationMs > 0 ? (
        <Section
          title={tool === 'cut' ? 'Part to remove' : tool === 'gif' ? `Part to animate (up to ${GIF_LIMITS.maxMs / 1000} s)` : 'Part to keep'}
          hint={tool === 'cut' ? 'The red part is taken out; the rest is joined.' : undefined}
        >
          <TrimControls
            durationMs={durationMs}
            startMs={range.start}
            endMs={range.end}
            onChange={(start, end) => setRange({ start, end })}
            playheadMs={source.timeMs}
            onSeek={source.seek}
            mode={tool === 'cut' ? 'remove' : 'keep'}
            maxSpanMs={tool === 'gif' ? GIF_LIMITS.maxMs : undefined}
          />
        </Section>
      ) : null}

      {tool === 'gif' ? (
        <>
          <Section title="Frames per second" hint="More frames look smoother but make a bigger file.">
            <Segmented options={[5, 10, 15].map((v) => ({ value: v, label: `${v} fps` }))} value={gifFps} onChange={setGifFps} />
          </Section>
          <Section title="Size (longest side)">
            <Segmented options={[240, 320, 480].map((v) => ({ value: v, label: `${v} px` }))} value={gifWidth} onChange={setGifWidth} />
          </Section>
        </>
      ) : null}

      {tool === 'compress' ? (
        <>
          <Section title="Quality">
            <Segmented
              options={[
                { value: 'high', label: 'High' },
                { value: 'medium', label: 'Medium' },
                { value: 'small', label: 'Smallest' },
              ]}
              value={quality}
              onChange={setQuality}
            />
          </Section>
          <Section title="Resolution">
            <Segmented options={[{ value: 0, label: 'Same' }, ...heights.slice(0, 4).map((h) => ({ value: h, label: `${h}p` }))]} value={height} onChange={setHeight} />
          </Section>
          {(() => {
            const size = scaledSize(src.info, height);
            const est = estimateBytes(bitrateFor(size.width, size.height, src.info.frameRate ?? 30, quality), durationMs, src.info.hasAudio);
            return est > 0 ? (
              <Text className="mt-3 font-inter text-[13.5px] text-on-surface-variant">
                About {formatSize(est)}
                {src.size ? ` (now ${formatSize(src.size)})` : ''}, {size.width} × {size.height}
              </Text>
            ) : null;
          })()}
        </>
      ) : null}

      {tool === 'rotate' ? (
        <Section title="Turn">
          <Segmented
            options={[
              { value: 90, label: '90° right' },
              { value: 180, label: '180°' },
              { value: 270, label: '90° left' },
            ]}
            value={rotate}
            onChange={setRotate}
          />
        </Section>
      ) : null}

      {tool === 'speed' ? (
        <Section title="Speed" hint={`${formatMs(durationMs)} becomes ${formatMs(durationMs / speed)}. The sound keeps its pitch.`}>
          <Segmented options={SPEEDS.map((v) => ({ value: v, label: `${v}×` }))} value={speed} onChange={setSpeed} />
        </Section>
      ) : null}

      {tool === 'resolution' ? (
        <Section
          title="New size"
          hint={shape ? `Now ${shape.width} × ${shape.height}. Only smaller sizes are offered; making a video bigger does not add detail.` : undefined}
        >
          {heights.length ? (
            <>
              <Segmented options={heights.map((h) => ({ value: h, label: `${h}p` }))} value={height} onChange={setHeight} />
              {height ? (
                <Text className="mt-3 font-inter text-[13.5px] text-on-surface-variant">
                  {scaledSize(src.info, height).width} × {scaledSize(src.info, height).height}
                </Text>
              ) : null}
            </>
          ) : (
            <Text className="font-inter text-[15px] text-on-surface">This video is already very small.</Text>
          )}
        </Section>
      ) : null}

      {tool === 'thumbnail' ? (
        <>
          <Section title="Frame" hint="Play or scrub the video above to the moment you want.">
            <Text className="font-inter-semibold text-[15px] text-on-surface">At {formatMs(source.timeMs, true)}</Text>
          </Section>
          <Section title="Size">
            <Segmented
              options={[
                { value: 0, label: 'Full size' },
                { value: 1280, label: '1280 px' },
                { value: 640, label: '640 px' },
              ]}
              value={thumbSize}
              onChange={setThumbSize}
            />
          </Section>
        </>
      ) : null}
    </ToolShell>
  );
}
