// Audio details: length, format, codec, bitrate, sample rate, channels, size and tags.
import { useEffect, useState } from 'react';
import type { ToolProps } from '../types';
import { Busy, Panel } from '../../lib/ui';
import { formatSize } from '../../lib/store';
import { ffJob, type MediaInfo } from './engine';
import { FileHead, PickOne, StartAgain, fmtTime, useEngineTask, useObjectUrl, useOneFile } from './common';

const TAG_NAMES: Record<string, string> = {
  title: 'Title',
  artist: 'Artist',
  album: 'Album',
  album_artist: 'Album artist',
  date: 'Year',
  genre: 'Genre',
  track: 'Track',
  disc: 'Disc',
  composer: 'Composer',
  comment: 'Comment',
  encoder: 'Encoder',
  copyright: 'Copyright',
  publisher: 'Publisher',
};

const FORMAT_NAMES: Record<string, string> = {
  mp3: 'MP3',
  'mov,mp4,m4a,3gp,3g2,mj2': 'MPEG-4 (M4A / MP4)',
  wav: 'WAV',
  ogg: 'Ogg',
  flac: 'FLAC',
  aac: 'AAC (ADTS)',
  'matroska,webm': 'WebM / Matroska',
  amr: 'AMR',
  aiff: 'AIFF',
};

export default function AudioDetails(_: ToolProps) {
  const [file, setFile] = useOneFile();
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const task = useEngineTask();
  const url = useObjectUrl(file?.blob);

  useEffect(() => {
    setInfo(null);
    if (!file) return;
    void task.run(async () => {
      const i = await ffJob(task, [file], (ctx) => ctx.probe(ctx.ins[0]), 'Reading the details…');
      if (!i.audio && !i.video) throw new Error('This does not look like an audio file.');
      setInfo(i);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  if (!file) return <PickOne accept="audio/*,video/*" onPick={setFile} label="Choose an audio file" />;

  const rows: [string, string][] = [];
  if (info) {
    rows.push(['Length', Number.isFinite(info.duration) ? fmtTime(info.duration) : 'Unknown']);
    rows.push(['Format', FORMAT_NAMES[info.format] ?? info.format.toUpperCase()]);
    if (info.audio) {
      rows.push(['Codec', info.audio.codec.toUpperCase()]);
      const br = info.audio.bitrate ?? info.bitrate;
      if (br) rows.push(['Bitrate', `${br} kbps`]);
      if (info.audio.sampleRate) rows.push(['Sample rate', `${(info.audio.sampleRate / 1000).toFixed(info.audio.sampleRate % 1000 ? 1 : 0)} kHz`]);
      if (info.audio.channels) rows.push(['Channels', info.audio.channels === 'stereo' ? 'Stereo (2)' : info.audio.channels === 'mono' ? 'Mono (1)' : info.audio.channels]);
    } else rows.push(['Sound', 'None']);
    if (info.video) rows.push(['Video', `${info.video.codec.toUpperCase()}, ${info.video.width}×${info.video.height}`]);
    rows.push(['Size', formatSize(file.blob.size)]);
  }
  const tags = info
    ? Object.entries(info.tags)
        .filter(([k, v]) => v && !/^(major_brand|minor_version|compatible_brands|creation_time|handler_name|vendor_id|iTun)/i.test(k))
        .map(([k, v]) => [TAG_NAMES[k.toLowerCase()] ?? k, v] as [string, string])
    : [];

  return (
    <div className="m-stack">
      <Panel>
        <FileHead file={file} icon="music_note" />
        {url ? <audio className="m-audio" src={url} controls /> : null}
      </Panel>
      <Busy task={task} />
      {info ? (
        <>
          <Panel title="Details">
            <dl className="m-dl">
              {rows.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel title="Tags">
            {tags.length ? (
              <dl className="m-dl">
                {tags.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="muted">No title, artist or album tags in this file.</p>
            )}
          </Panel>
        </>
      ) : null}
      <StartAgain
        onClick={() => {
          setFile(null);
          task.setError(null);
        }}
      />
    </div>
  );
}
