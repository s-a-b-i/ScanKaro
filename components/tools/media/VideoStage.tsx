/**
 * Video preview for the video tools: an expo-video player with native controls, plus a hook that
 * reports the playhead (ms) so tools can set trim points "at the playhead".
 */
import { useEvent } from 'expo';
import { useVideoPlayer, VideoPlayer, VideoView } from 'expo-video';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

export function useClipPlayer(uri: string | null) {
  const player = useVideoPlayer(uri ? { uri } : null, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
  });
  const [timeMs, setTimeMs] = useState(0);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  useEffect(() => {
    setTimeMs(0);
    const sub = player.addListener('timeUpdate', (e) => setTimeMs(Math.round(e.currentTime * 1000)));
    return () => sub.remove();
  }, [player]);

  const seek = (ms: number) => {
    try {
      player.currentTime = Math.max(0, ms) / 1000;
      setTimeMs(Math.max(0, Math.round(ms)));
    } catch {
      // Not loaded yet.
    }
  };
  const pause = () => {
    try {
      player.pause();
    } catch {
      // Released.
    }
  };
  return { player, timeMs, playing: isPlaying, seek, pause };
}

/** The picture, fitted to the video's shape (taller videos are capped so options stay in view). */
export function VideoStage({ player, aspect }: { player: VideoPlayer; aspect?: number | null }) {
  const ratio = aspect && Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  return (
    <View className="mt-2 items-center overflow-hidden rounded-2xl bg-black">
      <VideoView
        player={player}
        style={{ width: '100%', aspectRatio: Math.max(ratio, 0.75) }}
        contentFit="contain"
        nativeControls
        allowsPictureInPicture={false}
      />
    </View>
  );
}
