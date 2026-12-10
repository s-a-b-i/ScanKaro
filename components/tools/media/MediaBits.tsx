/**
 * Small shared pieces of the video and audio tools: the picked-file card, the details list,
 * trim controls (range bar + "set at playhead" buttons) and the "not on this phone" notice.
 */
import { Pressable, Text, View } from 'react-native';

import { Icon } from '../../Icon';
import { formatSize } from '../../../utils/toolFiles';
import { formatMs, infoRows, PickedMedia } from '../../../utils/videoTools';
import { IconName } from '../ToolKit';
import { RangeBar } from './RangeBar';

export function FileCard({ file, icon, onChange, onRemove, onUp, onDown }: {
  file: PickedMedia;
  icon: IconName;
  onChange?: () => void;
  onRemove?: () => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const parts = [file.info.durationMs ? formatMs(file.info.durationMs) : null, file.size ? formatSize(file.size) : null].filter(Boolean);
  return (
    <View className="mt-2 flex-row items-center rounded-2xl bg-surface-container py-2.5 pl-4 pr-2">
      <Icon name={icon} size={20} className="text-on-surface-variant" />
      <View className="ml-3 flex-1">
        <Text className="font-inter-semibold text-[14.5px] text-on-surface" numberOfLines={1}>
          {file.name}
        </Text>
        {parts.length ? <Text className="font-inter text-[12.5px] text-on-surface-variant">{parts.join(' · ')}</Text> : null}
      </View>
      {onUp ? <RoundIcon icon="arrow-upward" label={`Move ${file.name} up`} onPress={onUp} /> : null}
      {onDown ? <RoundIcon icon="arrow-downward" label={`Move ${file.name} down`} onPress={onDown} /> : null}
      {onRemove ? <RoundIcon icon="close" label={`Remove ${file.name}`} onPress={onRemove} /> : null}
      {onChange ? (
        <Pressable onPress={onChange} accessibilityRole="button" className="h-10 justify-center rounded-full px-3 active:bg-surface-container-high">
          <Text className="font-inter-semibold text-[14px] text-primary">Change</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function RoundIcon({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-container-high">
      <Icon name={icon} size={18} className="text-on-surface" />
    </Pressable>
  );
}

export function InfoList({ file }: { file: PickedMedia }) {
  const rows = infoRows(file);
  return (
    <View className="mt-2 rounded-2xl bg-surface-container px-4 py-2">
      {rows.map((r, i) => (
        <View key={r.label} className={`flex-row py-2.5 ${i ? 'border-t border-outline-variant/40' : ''}`}>
          <Text className="w-32 font-inter text-[14px] text-on-surface-variant">{r.label}</Text>
          <Text selectable className="flex-1 text-right font-inter-semibold text-[14px] text-on-surface">
            {r.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Range bar plus "start here / end here" buttons that use the preview's playhead. */
export function TrimControls({
  durationMs,
  startMs,
  endMs,
  onChange,
  playheadMs,
  onSeek,
  mode = 'keep',
  maxSpanMs,
}: {
  durationMs: number;
  startMs: number;
  endMs: number;
  onChange: (s: number, e: number) => void;
  playheadMs: number;
  onSeek: (ms: number) => void;
  mode?: 'keep' | 'remove';
  maxSpanMs?: number;
}) {
  const setStart = () => {
    const s = Math.min(playheadMs, endMs - 300);
    let e = endMs;
    if (maxSpanMs && e - s > maxSpanMs) e = s + maxSpanMs;
    onChange(Math.max(0, s), Math.min(durationMs, e));
  };
  const setEnd = () => {
    const e = Math.max(playheadMs, startMs + 300);
    let s = startMs;
    if (maxSpanMs && e - s > maxSpanMs) s = e - maxSpanMs;
    onChange(Math.max(0, s), Math.min(durationMs, e));
  };
  return (
    <View>
      <RangeBar
        durationMs={durationMs}
        startMs={startMs}
        endMs={endMs}
        onChange={onChange}
        onSeek={onSeek}
        playheadMs={playheadMs}
        mode={mode}
        maxSpanMs={maxSpanMs}
      />
      <Text className="mt-2 text-center font-inter text-[13px] text-on-surface-variant">Playhead {formatMs(playheadMs, true)}</Text>
      <View className="mt-2 flex-row gap-2">
        <SmallButton icon="first-page" label="Start here" onPress={setStart} />
        <SmallButton icon="last-page" label="End here" onPress={setEnd} />
      </View>
    </View>
  );
}

export function SmallButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-full border border-outline-variant active:bg-surface-container"
    >
      <Icon name={icon} size={18} className="text-on-surface" />
      <Text className="font-inter-semibold text-[14px] text-on-surface">{label}</Text>
    </Pressable>
  );
}

export function Notes({ notes }: { notes?: string[] }) {
  if (!notes?.length) return null;
  return (
    <View className="mt-3 rounded-2xl bg-surface-container px-4 py-3">
      {notes.map((n) => (
        <View key={n} className="flex-row py-0.5">
          <Icon name="info-outline" size={16} className="text-on-surface-variant" />
          <Text className="ml-2 flex-1 font-inter text-[13px] leading-[18px] text-on-surface-variant">{n}</Text>
        </View>
      ))}
    </View>
  );
}

export function Unavailable({ reason }: { reason: string }) {
  return (
    <View className="mt-6 rounded-2xl bg-surface-container px-4 py-4">
      <Text className="font-inter-semibold text-[15px] text-on-surface">Not available here</Text>
      <Text className="mt-1 font-inter text-[14px] leading-[20px] text-on-surface-variant">{reason}</Text>
    </View>
  );
}
