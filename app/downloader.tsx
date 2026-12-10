/**
 * Video downloader: paste (or share in) a link from YouTube, Instagram, TikTok, Facebook, X and
 * other sites, or a direct file link. The video shows with its picture, length and qualities
 * (Video / Audio), downloads with progress on the page, then plays, shares or saves to the
 * gallery. Recent downloads are listed below. (utils/downloader.ts, utils/videoSites.ts)
 */
import FontAwesome6 from '@expo/vector-icons/FontAwesome6';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Pressable, Text, TextInput, View } from 'react-native';

import { Skeleton, Spinner as ActivityIndicator } from '../components/Loaders';

import { tint } from '../components/CircleTool';
import { Icon } from '../components/Icon';
import { MenuSheet } from '../components/MenuSheet';
import { useToast } from '../components/Toast';
import { ActionButton, guard, ResultActions, ToolShell } from '../components/tools/ToolKit';
import { useTheme } from '../constants/theme';
import {
  addHistory,
  clearHistory,
  downloadHistory,
  downloadItem,
  HistoryEntry,
  inspectLink,
  Inspection,
  MediaItem,
  removeHistory,
} from '../utils/downloader';
import { normalizeUrl } from '../utils/downloaderParse';
import { openKeptFile } from '../utils/openKept';
import { deleteKept, formatDuration, formatSize, KeptFile, kindOf, shareFile } from '../utils/toolFiles';
import { downloadVideo, engineVersion, musicService, refreshEngine, VideoOption, videoFetchAvailable } from '../utils/videoSites';

const BLUE = '#2563eb';

/** The platforms shown under the link box (brand icon, colour). */
const PLATFORMS: { name: string; icon: string; color: string }[] = [
  { name: 'YouTube', icon: 'youtube', color: '#ff0000' },
  { name: 'Instagram', icon: 'instagram', color: '#e1306c' },
  { name: 'TikTok', icon: 'tiktok', color: '#111111' },
  { name: 'Facebook', icon: 'facebook', color: '#1877f2' },
  { name: 'X', icon: 'x-twitter', color: '#111111' },
  { name: 'Snapchat', icon: 'snapchat', color: '#e6c200' },
  { name: 'Pinterest', icon: 'pinterest', color: '#e60023' },
  { name: 'Vimeo', icon: 'vimeo-v', color: '#1ab7ea' },
  { name: 'Reddit', icon: 'reddit-alien', color: '#ff4500' },
  { name: 'Twitch', icon: 'twitch', color: '#9146ff' },
  { name: 'SoundCloud', icon: 'soundcloud', color: '#ff5500' },
  { name: 'Dailymotion', icon: 'dailymotion', color: '#0a0a0a' },
];

const BRAND_BY_SITE: Record<string, { icon: string; color: string }> = Object.fromEntries(
  PLATFORMS.map((p) => [p.name.toLowerCase(), { icon: p.icon, color: p.color }]),
);
function brandFor(site: string) {
  const s = site.toLowerCase();
  return BRAND_BY_SITE[s] ?? (s.includes('twitter') ? BRAND_BY_SITE.x : undefined);
}

type Progress = { title: string; thumb?: string; fraction: number | null; stage: string; cancel: () => void };

function KindIcon({ mime, size = 22 }: { mime: string; size?: number }) {
  const kind = kindOf(mime);
  const name = kind === 'video' ? 'movie' : kind === 'audio' ? 'music-note' : kind === 'image' ? 'image' : mime === 'application/pdf' ? 'picture-as-pdf' : 'insert-drive-file';
  return <Icon name={name} size={size} className="text-on-surface-variant" />;
}

export default function DownloaderScreen() {
  const router = useRouter();
  const toast = useToast();
  const { isDark } = useTheme();
  const params = useLocalSearchParams<{ url?: string; auto?: string }>();
  const [link, setLink] = useState(params.url ?? '');
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<Inspection | null>(null);
  const [kindTab, setKindTab] = useState<'video' | 'audio'>('video');
  const [quality, setQuality] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<Progress | null>(null);
  const [done, setDone] = useState<KeptFile[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [menu, setMenu] = useState<HistoryEntry | null>(null);
  const [engine, setEngine] = useState<string | null>(null);
  const cancelledRef = useRef(false);

  const refresh = useCallback(() => void downloadHistory().then(setHistory), []);
  useEffect(refresh, [refresh]);
  // Keep yt-dlp current in the background (sites change often).
  useEffect(() => {
    void refreshEngine();
  }, []);

  const find = (text = link) =>
    guard(async () => {
      if (!text.trim() || looking) return;
      const asUrl = (() => {
        try {
          return normalizeUrl(text);
        } catch {
          return '';
        }
      })();
      // Spotify, Apple Music…: protected songs, found by name on the Songs screen.
      if (asUrl && musicService(asUrl) && videoFetchAvailable) {
        router.push({ pathname: '/songs', params: { q: asUrl } });
        return;
      }
      setFound(null);
      setDone([]);
      setLooking(true);
      try {
        const r = await inspectLink(text);
        setFound(r);
        if (r.type === 'video') {
          const video = r.found.options.filter((o) => o.kind === 'video');
          const first = video.find((o) => o.key.startsWith('v') && Number(o.key.slice(1)) <= 720) ?? video[0] ?? r.found.options[0];
          setKindTab(video.length ? 'video' : 'audio');
          setQuality(first?.key ?? null);
        }
        if (r.type === 'media') {
          const firstVideo = r.items.find((i) => kindOf(i.mimeType) === 'video');
          setPicked(new Set(firstVideo ? [firstVideo.url] : r.items.filter((i) => kindOf(i.mimeType) !== 'video').map((i) => i.url)));
        }
      } finally {
        setLooking(false);
      }
    }, 'Could not use that link');

  // Shared to the app or opened with a link: look it up at once.
  useEffect(() => {
    if (params.url && params.auto) {
      setLink(params.url);
      void find(params.url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.url, params.auto]);

  const paste = async () => {
    const text = (await Clipboard.getStringAsync()).trim();
    if (!text) return toast.show('Copy a link first, then tap Paste');
    setLink(text);
    void find(text);
  };

  const downloadQuality = () =>
    guard(async () => {
      if (found?.type !== 'video') return;
      const v = found.found;
      const option = v.options.find((o) => o.key === quality);
      if (!option) return;
      const job = downloadVideo(
        v,
        option,
        (fraction, stage) => setProgress((p) => (p ? { ...p, fraction, stage } : p)),
        (kept) =>
          addHistory({ id: kept.id, url: v.url, pageUrl: v.url, name: kept.name, mimeType: kept.mimeType, size: kept.size, fileUri: kept.uri, at: Date.now(), thumb: v.thumbnail }),
      );
      setProgress({ title: v.title, thumb: v.thumbnail, fraction: null, stage: 'starting', cancel: job.cancel });
      try {
        const kept = await job.promise;
        setDone([kept]);
        toast.show('Saved to My files');
      } catch (e) {
        if (!(e instanceof Error && e.message === 'cancelled')) throw e;
      } finally {
        setProgress(null);
        refresh();
      }
    }, 'Download failed');

  const downloadFiles = () =>
    guard(async () => {
      if (found?.type !== 'media') return;
      const items = found.items.filter((i) => picked.has(i.url));
      if (!items.length) return;
      cancelledRef.current = false;
      const saved: KeptFile[] = [];
      try {
        for (let n = 0; n < items.length; n++) {
          if (cancelledRef.current) break;
          const title = items.length > 1 ? `File ${n + 1} of ${items.length}` : items[n].name;
          const job = downloadItem(items[n], found.pageUrl, (f) => setProgress((p) => (p ? { ...p, fraction: f, stage: 'downloading' } : p)));
          setProgress({
            title,
            thumb: items[n].thumbnail,
            fraction: 0,
            stage: 'downloading',
            cancel: () => {
              cancelledRef.current = true;
              void job.cancel();
            },
          });
          saved.push(await job.promise);
        }
      } catch (e) {
        if (!(e instanceof Error && e.message === 'cancelled')) throw e;
      } finally {
        setProgress(null);
        refresh();
      }
      if (saved.length) {
        setDone(saved);
        toast.show(saved.length === 1 ? 'Saved to My files' : `${saved.length} files saved`);
      }
    }, 'Download failed');

  const toggleItem = (item: MediaItem) => {
    const next = new Set(picked);
    if (kindOf(item.mimeType) === 'video' && found?.type === 'media') {
      for (const i of found.items) if (kindOf(i.mimeType) === 'video' && i.url !== item.url) next.delete(i.url);
    }
    if (next.has(item.url)) next.delete(item.url);
    else next.add(item.url);
    setPicked(next);
  };

  const removeEntry = (e: HistoryEntry) =>
    Alert.alert('Delete download?', `${e.name} will be removed from this phone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void guard(async () => {
            await deleteKept([e.id]);
            await removeHistory([e.id]);
            refresh();
          }),
      },
    ]);

  const checkEngine = () =>
    guard(async () => {
      toast.show('Checking for updates…');
      const r = await refreshEngine(true);
      setEngine(await engineVersion().catch(() => null));
      toast.show(r === 'updated' ? 'Downloader updated' : r === 'failed' ? 'Could not check now. Try again later.' : 'Downloader is up to date');
    });

  const startOver = () => {
    setDone([]);
    setFound(null);
    setLink('');
  };

  const restricted = found?.type === 'restricted' ? found.platform : null;
  const video = found?.type === 'video' ? found.found : null;
  const options = video ? video.options.filter((o) => o.kind === kindTab) : [];
  const chosen = video?.options.find((o) => o.key === quality);

  return (
    <ToolShell title="Video downloader">
      {/* Link box */}
      <View className="mt-2 rounded-3xl border border-outline-variant/50 bg-surface-container-lowest p-3" style={{ elevation: isDark ? 0 : 2 }}>
        <View className="flex-row items-center rounded-2xl bg-surface-container pl-3.5 pr-1.5">
          <Icon name="link" size={20} className="text-on-surface-variant" />
          <TextInput
            value={link}
            onChangeText={setLink}
            placeholder="Paste video link here"
            placeholderTextColor="#8e8e93"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={() => void find()}
            accessibilityLabel="Video link"
            className="h-[52px] flex-1 px-2.5 font-inter text-[15px] text-on-surface"
          />
          {link ? (
            <Pressable onPress={startOver} accessibilityLabel="Clear link" hitSlop={6} className="h-10 w-10 items-center justify-center">
              <Icon name="close" size={18} className="text-on-surface-variant" />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => void paste()}
              accessibilityRole="button"
              className="h-10 flex-row items-center rounded-xl px-3.5 active:opacity-70"
              style={{ backgroundColor: tint(BLUE, 0.12) }}
            >
              <Icon name="content-paste" size={16} dim={false} color={BLUE} />
              <Text className="ml-1.5 font-inter-semibold text-[14px]" style={{ color: BLUE }}>
                Paste
              </Text>
            </Pressable>
          )}
        </View>
        <View className="mt-3">
          <ActionButton label={looking ? 'Finding video…' : 'Download'} icon="download" onPress={() => void find()} disabled={!link.trim() || looking} />
        </View>
      </View>

      {/* Looking up */}
      {looking ? (
        <View className="mt-4 overflow-hidden rounded-3xl border border-outline-variant/50 bg-surface-container-lowest">
          <Skeleton height={undefined} radius={0} style={{ aspectRatio: 16 / 9 }} />
          <View className="p-4" style={{ gap: 10 }}>
            <Skeleton width="85%" height={16} />
            <Skeleton width="40%" height={12} />
            <View className="mt-2 flex-row items-center">
              <ActivityIndicator size={16} />
              <Text className="ml-2 font-inter text-[12.5px] text-on-surface-variant">Finding the video… the first time can take up to half a minute.</Text>
            </View>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} width="48.5%" height={52} radius={16} />
              ))}
            </View>
          </View>
        </View>
      ) : null}

      {/* Downloading */}
      {progress ? (
        <View className="mt-4 rounded-2xl bg-surface-container-low p-3">
          <View className="flex-row items-center">
            <View className="h-14 w-20 items-center justify-center overflow-hidden rounded-xl bg-surface-container">
              {progress.thumb ? <Image source={{ uri: progress.thumb }} style={{ width: 80, height: 56 }} resizeMode="cover" /> : <Icon name="movie" size={22} className="text-on-surface-variant" />}
            </View>
            <View className="ml-3 flex-1">
              <Text className="font-inter-semibold text-[14.5px] text-on-surface" numberOfLines={1}>
                {progress.title}
              </Text>
              <Text className="mt-0.5 font-inter text-[12.5px] text-on-surface-variant">
                {progress.stage === 'merging'
                  ? 'Joining video and sound…'
                  : progress.stage === 'converting'
                    ? 'Making the audio file…'
                    : progress.fraction != null
                      ? `Downloading ${Math.round(progress.fraction * 100)}%`
                      : 'Preparing…'}
              </Text>
            </View>
            {progress.stage === 'downloading' || progress.stage === 'starting' ? (
              <Pressable onPress={progress.cancel} accessibilityRole="button" accessibilityLabel="Cancel download" hitSlop={6} className="h-10 w-10 items-center justify-center rounded-full bg-surface-container">
                <Icon name="close" size={18} className="text-on-surface" />
              </Pressable>
            ) : null}
          </View>
          <View className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-container-high">
            {progress.fraction != null && progress.stage === 'downloading' ? (
              <View className="h-full rounded-full" style={{ width: `${Math.max(3, Math.round(progress.fraction * 100))}%`, backgroundColor: BLUE }} />
            ) : (
              <View className="h-full w-1/3 rounded-full" style={{ backgroundColor: tint(BLUE, 0.6) }} />
            )}
          </View>
        </View>
      ) : null}

      {/* Needs the Android app (iOS) */}
      {restricted ? (
        <View className="mt-4 rounded-2xl bg-surface-container-low p-4">
          <Text className="font-inter-semibold text-[15px] text-on-surface">{restricted} links need the Android app</Text>
          <Text className="mt-1 font-inter text-[13.5px] leading-[19px] text-on-surface-variant">Here, paste a direct link to the file instead.</Text>
        </View>
      ) : null}

      {/* A video: picture, details, qualities */}
      {video && !done.length && !progress ? (
        <View className="mt-4 overflow-hidden rounded-3xl border border-outline-variant/50 bg-surface-container-lowest">
          <View style={{ aspectRatio: 16 / 9 }} className="bg-surface-container">
            {video.thumbnail ? <Image source={{ uri: video.thumbnail }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
            {video.duration > 0 ? (
              <View className="absolute bottom-2 right-2 rounded-md px-1.5 py-0.5" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
                <Text className="font-inter-semibold text-[12px] text-[#ffffff]">{formatDuration(video.duration)}</Text>
              </View>
            ) : null}
            <SiteBadge site={video.site} />
          </View>
          <View className="p-4">
            <Text className="font-inter-semibold text-[16px] leading-[21px] text-on-surface" numberOfLines={2}>
              {video.title}
            </Text>
            {video.uploader ? (
              <Text className="mt-1 font-inter text-[13px] text-on-surface-variant" numberOfLines={1}>
                {video.uploader}
              </Text>
            ) : null}

            {/* Video / Audio */}
            <View className="mt-4 flex-row rounded-full bg-surface-container p-1">
              {(['video', 'audio'] as const).map((k) => {
                const on = kindTab === k;
                const has = video.options.some((o) => o.kind === k);
                return (
                  <Pressable
                    key={k}
                    disabled={!has}
                    onPress={() => {
                      setKindTab(k);
                      setQuality(video.options.find((o) => o.kind === k)?.key ?? null);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on, disabled: !has }}
                    className={`h-9 flex-1 flex-row items-center justify-center rounded-full ${on ? 'bg-surface-container-lowest' : ''}`}
                    style={[on ? { elevation: 1 } : null, !has ? { opacity: 0.4 } : null]}
                  >
                    <Icon name={k === 'video' ? 'movie' : 'music-note'} size={16} className={on ? 'text-on-surface' : 'text-on-surface-variant'} />
                    <Text className={`ml-1.5 font-inter-semibold text-[13.5px] ${on ? 'text-on-surface' : 'text-on-surface-variant'}`}>
                      {k === 'video' ? 'Video' : 'Audio'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Qualities: two per row */}
            <View className="mt-3 flex-row flex-wrap" style={{ gap: 8 }}>
              {options.map((o: VideoOption) => {
                const on = quality === o.key;
                return (
                  <Pressable
                    key={o.key}
                    onPress={() => setQuality(o.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${o.label}${o.size ? `, about ${formatSize(o.size)}` : ''}`}
                    className="rounded-2xl px-3 py-2.5"
                    style={{
                      width: '48.5%',
                      borderWidth: 1.5,
                      borderColor: on ? BLUE : 'transparent',
                      backgroundColor: on ? tint(BLUE, 0.08) : isDark ? 'rgba(255,255,255,0.05)' : '#f3f5f8',
                    }}
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="font-inter-bold text-[15px] text-on-surface">{o.label.replace(/^Audio \((.+)\)$/, '$1')}</Text>
                      {on ? <Icon name="check-circle" size={18} dim={false} color={BLUE} filled /> : null}
                    </View>
                    <Text className="mt-0.5 font-inter text-[12px] text-on-surface-variant" numberOfLines={1}>
                      {o.size ? `~${formatSize(o.size)}` : o.detail}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View className="mt-4">
              <ActionButton
                label={chosen ? `Download ${chosen.label.replace(/^Audio \((.+)\)$/, '$1')}${chosen.size ? ` · ${formatSize(chosen.size)}` : ''}` : 'Download'}
                icon="download"
                onPress={() => void downloadQuality()}
                disabled={!chosen}
              />
            </View>
          </View>
        </View>
      ) : null}

      {/* Files found on a page or at a direct link */}
      {found?.type === 'media' && !done.length && !progress ? (
        <View className="mt-4 rounded-3xl border border-outline-variant/50 bg-surface-container-lowest p-3">
          <Text className="mb-2 px-1 font-inter-semibold text-[14px] text-on-surface-variant">
            {found.title ? `Found on “${found.title}”` : 'Found'}
          </Text>
          <View className="gap-2">
            {found.items.map((item) => {
              const on = picked.has(item.url);
              return (
                <Pressable
                  key={item.url}
                  onPress={() => toggleItem(item)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  className="flex-row items-center rounded-2xl p-2.5"
                  style={{ backgroundColor: on ? tint(BLUE, 0.08) : isDark ? 'rgba(255,255,255,0.05)' : '#f3f5f8' }}
                >
                  <View className="h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-surface-container-high">
                    {item.thumbnail ? <Image source={{ uri: item.thumbnail }} style={{ width: 56, height: 56 }} resizeMode="cover" /> : <KindIcon mime={item.mimeType} />}
                  </View>
                  <View className="ml-3 flex-1">
                    <Text className="font-inter-semibold text-[14.5px] text-on-surface" numberOfLines={1}>
                      {item.label}
                    </Text>
                    <Text className="mt-0.5 font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
                      {item.size ? formatSize(item.size) : 'Size unknown'} · {item.name}
                    </Text>
                  </View>
                  <Icon name={on ? 'check-circle' : 'radio-button-unchecked'} size={22} filled={on} dim={false} color={on ? BLUE : '#94a3b8'} />
                </Pressable>
              );
            })}
          </View>
          <View className="mt-3">
            <ActionButton label={picked.size > 1 ? `Download ${picked.size} files` : 'Download'} icon="download" onPress={() => void downloadFiles()} disabled={!picked.size} />
          </View>
        </View>
      ) : null}

      {/* Done */}
      {done.length ? (
        <View className="mt-4 rounded-3xl border border-outline-variant/50 bg-surface-container-lowest p-4">
          <View className="flex-row items-center">
            <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: tint('#16a34a', 0.14) }}>
              <Icon name="check" size={24} dim={false} color="#16a34a" />
            </View>
            <View className="ml-3 flex-1">
              <Text className="font-inter-semibold text-[16px] text-on-surface">Download complete</Text>
              <Text className="font-inter text-[12.5px] text-on-surface-variant" numberOfLines={1}>
                {done.length === 1 ? `${done[0].name} · ${formatSize(done[0].size)}` : `${done.length} files`}
              </Text>
            </View>
          </View>
          {done.length === 1 && ['video', 'audio', 'image', 'document'].includes(done[0].kind) ? (
            <View className="mt-4">
              <ActionButton icon={done[0].kind === 'video' || done[0].kind === 'audio' ? 'play-arrow' : 'visibility'} label={done[0].kind === 'video' || done[0].kind === 'audio' ? 'Play' : 'Open'} onPress={() => openKeptFile(router, done[0])} />
            </View>
          ) : null}
          <ResultActions alreadyKept files={done.map((f) => ({ uri: f.uri, name: f.name, mimeType: f.mimeType, size: f.size }))} onDone={startOver} />
        </View>
      ) : null}

      {/* Before anything is found: platforms, how-to and Songs */}
      {!found && !looking && !progress && !done.length ? (
        <>
          <Text className="mb-3 mt-6 font-inter-bold text-[16px] text-on-surface">Works with</Text>
          <View className="flex-row flex-wrap" style={{ rowGap: 12 }}>
            {PLATFORMS.map((p) => (
              <View key={p.name} className="items-center" style={{ width: '25%' }} accessible accessibilityLabel={p.name}>
                <View className="h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: tint(p.color === '#111111' || p.color === '#0a0a0a' ? '#334155' : p.color, 0.1) }}>
                  <FontAwesome6 name={p.icon} size={21} color={isDark && (p.color === '#111111' || p.color === '#0a0a0a') ? '#e2e8f0' : p.color} brand />
                </View>
                <Text className="mt-1.5 font-inter text-[11.5px] text-on-surface-variant" numberOfLines={1}>
                  {p.name}
                </Text>
              </View>
            ))}
          </View>
          <Text className="mt-2 text-center font-inter text-[12.5px] text-on-surface-variant">…and over 1,000 more sites</Text>

          <View className="mt-5 rounded-2xl bg-surface-container-low p-4">
            <Text className="font-inter-semibold text-[15px] text-on-surface">How to download</Text>
            {[
              'In YouTube, Instagram, TikTok or any app, tap Share on the video.',
              'Choose OmniKit, or tap Copy link and paste it here.',
              'Pick the quality and tap Download.',
            ].map((t, i) => (
              <View key={t} className="mt-2.5 flex-row">
                <View className="h-6 w-6 items-center justify-center rounded-full" style={{ backgroundColor: tint(BLUE, 0.12) }}>
                  <Text className="font-inter-bold text-[12px]" style={{ color: BLUE }}>
                    {i + 1}
                  </Text>
                </View>
                <Text className="ml-2.5 flex-1 font-inter text-[13.5px] leading-[19px] text-on-surface-variant">{t}</Text>
              </View>
            ))}
          </View>

          {videoFetchAvailable ? (
            <Pressable onPress={() => router.push('/songs')} accessibilityRole="button" className="mt-3 flex-row items-center rounded-2xl bg-surface-container-low px-4 py-3 active:opacity-80">
              <View className="h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: tint('#16a34a', 0.12) }}>
                <Icon name="library-music" size={20} dim={false} color="#16a34a" />
              </View>
              <View className="ml-3 flex-1">
                <Text className="font-inter-semibold text-[15px] text-on-surface">Looking for a song?</Text>
                <Text className="font-inter text-[13px] text-on-surface-variant">Search by name and save it as MP3</Text>
              </View>
              <Icon name="chevron-right" size={22} className="text-on-surface-variant" />
            </Pressable>
          ) : null}
        </>
      ) : null}

      {/* Recent downloads */}
      {history.length ? (
        <View className="mt-7">
          <View className="mb-2 flex-row items-center justify-between">
            <Text className="font-inter-bold text-[16px] text-on-surface">Recent downloads</Text>
            <Pressable
              onPress={() =>
                Alert.alert('Clear the list?', 'Downloaded files stay in My files.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Clear', style: 'destructive', onPress: () => void clearHistory().then(refresh) },
                ])
              }
              hitSlop={8}
              className="h-10 justify-center"
            >
              <Text className="font-inter-semibold text-[14px] text-primary">Clear</Text>
            </Pressable>
          </View>
          {history.slice(0, 20).map((e) => (
            <Pressable
              key={e.id}
              onPress={() => openKeptFile(router, { uri: e.fileUri, name: e.name, mimeType: e.mimeType })}
              onLongPress={() => setMenu(e)}
              accessibilityRole="button"
              accessibilityHint="Opens it. Long-press for more."
              className="mb-1.5 flex-row items-center rounded-2xl py-1.5 active:bg-surface-container"
            >
              <View className="h-12 w-[72px] items-center justify-center overflow-hidden rounded-xl bg-surface-container">
                {e.thumb ? <Image source={{ uri: e.thumb }} style={{ width: 72, height: 48 }} resizeMode="cover" /> : <KindIcon mime={e.mimeType} size={20} />}
              </View>
              <View className="ml-3 flex-1">
                <Text className="font-inter-medium text-[14px] text-on-surface" numberOfLines={1}>
                  {e.name.replace(/\.[a-z0-9]{2,4}$/i, '')}
                </Text>
                <Text className="font-inter text-[12px] text-on-surface-variant" numberOfLines={1}>
                  {kindOf(e.mimeType) === 'audio' ? 'Audio' : kindOf(e.mimeType) === 'video' ? 'Video' : 'File'} · {formatSize(e.size)} · {new Date(e.at).toLocaleDateString()}
                </Text>
              </View>
              <Pressable onPress={() => setMenu(e)} accessibilityLabel={`More for ${e.name}`} hitSlop={6} className="h-10 w-10 items-center justify-center">
                <Icon name="more-vert" size={20} className="text-on-surface-variant" />
              </Pressable>
            </Pressable>
          ))}
        </View>
      ) : null}

      <Text className="mb-6 mt-6 font-inter text-[12px] leading-[17px] text-on-surface-variant">
        Public posts only: private, login-only and protected (DRM) videos can’t be saved. Only download what you have the right to keep.
      </Text>
      {videoFetchAvailable ? (
        <Pressable onPress={() => void checkEngine()} accessibilityRole="button" className="-mt-3 mb-6 h-10 flex-row items-center gap-1.5 self-start">
          <Icon name="system-update" size={17} className="text-primary" />
          <Text className="font-inter-semibold text-[13.5px] text-primary">Check for updates{engine ? ` (version ${engine})` : ''}</Text>
        </Pressable>
      ) : null}

      <MenuSheet
        visible={!!menu}
        title={menu?.name ?? ''}
        subtitle={menu ? `${formatSize(menu.size)} · ${new Date(menu.at).toLocaleString()}` : undefined}
        onClose={() => setMenu(null)}
        actions={
          menu
            ? [
                { label: 'Open', icon: 'play-arrow', onPress: () => openKeptFile(router, { uri: menu.fileUri, name: menu.name, mimeType: menu.mimeType }) },
                { label: 'Share', icon: 'share', onPress: () => void guard(() => shareFile(menu.fileUri, menu.name, menu.mimeType)) },
                {
                  label: 'Download again',
                  icon: 'refresh',
                  onPress: () => {
                    setLink(menu.pageUrl);
                    void find(menu.pageUrl);
                  },
                },
                { label: 'Delete', icon: 'delete-outline', destructive: true, onPress: () => removeEntry(menu) },
              ]
            : []
        }
      />
    </ToolShell>
  );
}

/** The site's logo in the corner of the video picture. */
function SiteBadge({ site }: { site: string }) {
  const b = brandFor(site);
  return (
    <View className="absolute left-2 top-2 flex-row items-center rounded-full px-2.5 py-1" style={{ backgroundColor: 'rgba(255,255,255,0.92)' }}>
      {b ? <FontAwesome6 name={b.icon} size={12} color={b.color} brand /> : <Icon name="public" size={13} dim={false} color="#334155" />}
      <Text className="ml-1.5 font-inter-semibold text-[11.5px] text-[#0f172a]">{site}</Text>
    </View>
  );
}
