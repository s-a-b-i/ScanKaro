/**
 * Audio tools, one screen per `tool` param: trim, speed, join, extract (sound from a video) and
 * details. Runs on the phone (modules/media-tools). Results are M4A (AAC): Android has no
 * built-in MP3 encoder, so MP3 is never offered as an output.
 */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { AudioStage, useClipAudio } from '../components/tools/media/AudioStage';
import { FileCard, InfoList, Notes, TrimControls, Unavailable } from '../components/tools/media/MediaBits';
import { useMediaJob } from '../components/tools/media/useMediaJob';
import { ActionButton, guard, IconName, ResultActions, ResultFile, Section, Segmented, ToolIntro, ToolShell } from '../components/tools/ToolKit';
import { mimeOf, sizeOf } from '../utils/toolFiles';
import {
  formatMs,
  media,
  MediaResult,
  mediaToolsAvailable,
  mediaToolsMissingReason,
  outputFor,
  PickedMedia,
  pickMediaFiles,
  pickVideosFromGallery,
} from '../utils/videoTools';

type ToolKey = 'trim' | 'speed' | 'merge' | 'extract' | 'metadata';

const TOOLS: Record<ToolKey, { title: string; icon: IconName; heading: string; text: string; action: string }> = {
  trim: {
    title: 'Trim audio',
    icon: 'content-cut',
    heading: 'Keep the part you want',
    text: 'Drag the handles, or play and set the start and end where you are listening.',
    action: 'Trim',
  },
  speed: {
    title: 'Audio speed',
    icon: 'speed',
    heading: 'Speed up or slow down',
    text: 'From a quarter speed to four times faster, keeping the normal pitch of voices and music.',
    action: 'Change speed',
  },
  merge: {
    title: 'Join audio',
    icon: 'queue-music',
    heading: 'Join audio files',
    text: 'Plays your files one after another in a single audio file.',
    action: 'Join',
  },
  extract: {
    title: 'Audio from video',
    icon: 'music-video',
    heading: 'Take the sound from a video',
    text: 'Saves the sound of a video as an M4A (AAC) audio file.',
    action: 'Extract audio',
  },
  metadata: {
    title: 'Audio details',
    icon: 'info-outline',
    heading: 'See what is in an audio file',
    text: 'Length, codec, bit rate, sample rate, channels, and the title and artist tags.',
    action: '',
  },
};

const SPEEDS = [0.25, 0.5, 0.75, 1.25, 1.5, 2, 3, 4];
const M4A_HINT = 'Saved as M4A (AAC). MP3 is not offered: Android has no built-in MP3 encoder, and M4A plays everywhere.';

export default function AudioToolsScreen() {
  const params = useLocalSearchParams<{ tool?: string }>();
  const tool: ToolKey = (params.tool && params.tool in TOOLS ? params.tool : 'trim') as ToolKey;
  const meta = TOOLS[tool];
  const multiple = tool === 'merge';

  const [files, setFiles] = useState<PickedMedia[]>([]);
  const [result, setResult] = useState<{ file: ResultFile; notes?: string[] } | null>(null);
  const [range, setRange] = useState({ start: 0, end: 0 });
  const [speed, setSpeed] = useState(1.5);
  const job = useMediaJob();

  const src = files[0] ?? null;
  // The source only plays for audio files (extract starts from a video).
  const source = useClipAudio(!result && src && tool !== 'extract' ? src.uri : null);
  const out = useClipAudio(result ? result.file.uri : null);
  const durationMs = src?.info.durationMs || source.durationMs;

  const { cancel } = job;
  useEffect(() => () => cancel(), [cancel]);

  useEffect(() => {
    if (src) setRange({ start: 0, end: src.info.durationMs ?? 0 });
  }, [src]);
  // Some files only report their length once loaded.
  useEffect(() => {
    if (src && !src.info.durationMs && source.durationMs > 0) setRange((r) => (r.end ? r : { start: 0, end: source.durationMs }));
  }, [src, source.durationMs]);

  const pick = (from: 'gallery' | 'files', add = false) =>
    guard(async () => {
      job.setBusy({ message: 'Opening…' });
      try {
        const picked =
          tool === 'extract'
            ? from === 'gallery'
              ? await pickVideosFromGallery(false)
              : await pickMediaFiles('video', false)
            : await pickMediaFiles('audio', multiple);
        if (!picked?.length) return;
        setResult(null);
        setFiles((prev) => (add ? [...prev, ...picked] : picked));
      } finally {
        job.setBusy(null);
      }
    }, 'Could not open the file');

  const finish = (r: MediaResult | null, name: string) => {
    if (!r) return;
    setResult({ file: { uri: r.uri, name, mimeType: mimeOf(name), size: r.size || sizeOf(r.uri) }, notes: r.notes });
  };

  const process = () =>
    guard(async () => {
      if (!src) return;
      source.pause();
      const input = src.uri;
      switch (tool) {
        case 'trim': {
          const o = outputFor(src.name, 'trimmed', 'm4a');
          return finish(
            await job.run('Trimming…', (jobId) => media.transform({ jobId, input, output: o.uri, audioOnly: true, startMs: range.start, endMs: range.end })),
            o.name,
          );
        }
        case 'speed': {
          const o = outputFor(src.name, `${speed}x`, 'm4a');
          return finish(await job.run('Changing speed…', (jobId) => media.transform({ jobId, input, output: o.uri, audioOnly: true, speed })), o.name);
        }
        case 'merge': {
          if (files.length < 2) throw new Error('Add at least two audio files to join.');
          const o = outputFor(src.name, 'joined', 'm4a');
          return finish(
            await job.run(`Joining ${files.length} files…`, (jobId) => media.merge({ jobId, inputs: files.map((f) => f.uri), output: o.uri, audioOnly: true })),
            o.name,
          );
        }
        case 'extract': {
          if (!src.info.hasAudio) throw new Error('This video has no sound.');
          const o = outputFor(src.name, 'audio', 'm4a');
          return finish(await job.run('Extracting the sound…', (jobId) => media.transform({ jobId, input, output: o.uri, audioOnly: true })), o.name);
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
          {tool === 'extract' ? (
            <>
              <ActionButton icon="video-library" label="Choose a video" onPress={() => void pick('gallery')} />
              <ActionButton kind="secondary" icon="folder-open" label="Pick from files" onPress={() => void pick('files')} />
            </>
          ) : (
            <ActionButton icon="library-music" label={multiple ? 'Choose audio files' : 'Choose an audio file'} onPress={() => void pick('files')} />
          )}
        </ToolIntro>
      </ToolShell>
    );
  }

  if (result) {
    return (
      <ToolShell title={meta.title} subtitle="Done">
        <AudioStage player={out.player} timeMs={out.timeMs} durationMs={out.durationMs} playing={out.playing} title={result.file.name} />
        <Notes notes={result.notes} />
        <ResultActions
          files={[result.file]}
          origin={`audio-${tool}`}
          onDone={() => {
            setResult(null);
            setFiles([]);
          }}
        />
      </ToolShell>
    );
  }

  const footer =
    tool === 'metadata' ? null : (
      <ActionButton
        icon={meta.icon}
        label={meta.action}
        onPress={() => void process()}
        disabled={(tool === 'merge' && files.length < 2) || (tool === 'trim' && !durationMs) || (tool === 'extract' && !src.info.hasAudio)}
      />
    );

  return (
    <ToolShell title={meta.title} busy={job.busy} footer={footer}>
      {tool !== 'merge' && tool !== 'extract' ? (
        <AudioStage player={source.player} timeMs={source.timeMs} durationMs={durationMs} playing={source.playing} title={src.name} />
      ) : null}

      {tool === 'merge' ? (
        <Section title={`${files.length} file${files.length === 1 ? '' : 's'}, in this order`} hint={M4A_HINT}>
          {files.map((f, i) => (
            <FileCard
              key={`${f.uri}-${i}`}
              file={f}
              icon="audiotrack"
              onUp={i > 0 ? () => move(i, -1) : undefined}
              onDown={i < files.length - 1 ? () => move(i, 1) : undefined}
              onRemove={() => setFiles((prev) => prev.filter((_, k) => k !== i))}
            />
          ))}
          <View className="mt-3">
            <ActionButton kind="secondary" icon="add" label="Add audio files" onPress={() => void pick('files', true)} />
          </View>
        </Section>
      ) : tool === 'extract' ? (
        <FileCard file={src} icon="movie" onChange={() => void pick('gallery')} />
      ) : null}

      {tool === 'metadata' ? (
        <Section title="Details">
          <InfoList file={src} />
        </Section>
      ) : null}

      {tool === 'trim' && durationMs > 0 ? (
        <Section title="Part to keep" hint={M4A_HINT}>
          <TrimControls
            durationMs={durationMs}
            startMs={range.start}
            endMs={range.end || durationMs}
            onChange={(start, end) => setRange({ start, end })}
            playheadMs={source.timeMs}
            onSeek={source.seek}
          />
        </Section>
      ) : null}

      {tool === 'speed' ? (
        <Section title="Speed" hint={`${formatMs(durationMs)} becomes ${formatMs(durationMs / speed)}. ${M4A_HINT}`}>
          <Segmented options={SPEEDS.map((v) => ({ value: v, label: `${v}×` }))} value={speed} onChange={setSpeed} />
        </Section>
      ) : null}

      {tool === 'extract' ? (
        <Section title="Output" hint={src.info.hasAudio ? M4A_HINT : undefined}>
          {src.info.hasAudio ? (
            <Text className="font-inter text-[15px] text-on-surface">Audio, {formatMs(src.info.durationMs ?? 0)} long</Text>
          ) : (
            <Text className="font-inter text-[15px] text-[#D93025]">This video has no sound to extract.</Text>
          )}
        </Section>
      ) : null}

      {tool !== 'merge' && tool !== 'extract' ? (
        <View className="mt-4">
          <ActionButton kind="secondary" icon="swap-horiz" label="Choose another file" onPress={() => void pick('files')} />
        </View>
      ) : null}
    </ToolShell>
  );
}
