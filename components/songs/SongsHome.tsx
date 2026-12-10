/**
 * The Songs screen before a search, in the style of music apps: a banner of this week's top
 * songs (swipe, or it moves on by itself), chart rows for Pakistan, India and the world, and
 * colourful mood / genre tiles. Tapping anything searches for it.
 */
import { useEffect, useRef, useState } from 'react';
import { Image, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { appleChart, ChartSong, globalChart } from '../../utils/songCharts';
import { Icon } from '../Icon';
import { Skeleton } from '../Loaders';

type Source = 'catalog' | 'youtube';
type Pick = (query: string, source?: Source) => void;

/** Mood and genre tiles: name, colour, icon, what to search, and where. */
const BROWSE: { title: string; color: string; icon: React.ComponentProps<typeof Icon>['name']; q: string; source?: Source }[] = [
  { title: 'Bollywood', color: '#e8115b', icon: 'movie', q: 'bollywood hits' },
  { title: 'Punjabi', color: '#f59b23', icon: 'graphic-eq', q: 'punjabi songs' },
  { title: 'Pakistani Pop', color: '#1e3264', icon: 'mic', q: 'pakistani songs' },
  { title: 'Coke Studio', color: '#b02897', icon: 'speaker', q: 'coke studio', source: 'youtube' },
  { title: 'Naats', color: '#148a08', icon: 'mosque', q: 'naat sharif', source: 'youtube' },
  { title: 'Qawwali', color: '#8d67ab', icon: 'queue-music', q: 'qawwali', source: 'youtube' },
  { title: 'Romantic', color: '#dc148c', icon: 'favorite', q: 'romantic songs' },
  { title: 'Sad Songs', color: '#477d95', icon: 'water-drop', q: 'sad songs' },
  { title: 'Lo-fi', color: '#7358ff', icon: 'nightlight', q: 'lofi songs', source: 'youtube' },
  { title: 'Party', color: '#e13300', icon: 'celebration', q: 'party songs' },
  { title: 'English Pop', color: '#0d73ec', icon: 'star', q: 'pop hits' },
  { title: 'Workout', color: '#777777', icon: 'fitness-center', q: 'workout music' },
];

export function SongsHome({ onPick }: { onPick: Pick }) {
  const { width } = useWindowDimensions();
  // null while loading (skeletons show); [] when a chart could not be loaded (row hidden).
  const [pk, setPk] = useState<ChartSong[] | null>(null);
  const [india, setIndia] = useState<ChartSong[] | null>(null);
  const [world, setWorld] = useState<ChartSong[] | null>(null);

  useEffect(() => {
    void appleChart('pk', 20).then(setPk);
    void appleChart('in', 20).then(setIndia);
    void globalChart(20).then(setWorld);
  }, []);

  const bannerSource = pk?.length ? pk : (world ?? []);
  const pick = (s: ChartSong) => onPick(`${s.title} ${s.artist}`);
  const tileW = (width - 40 - 10) / 2;

  return (
    <View>
      <Banner songs={bannerSource.slice(0, 5)} place={pk?.length ? 'Pakistan' : 'the world'} width={width - 40} onPick={pick} />

      <ChartRow title="Top songs in Pakistan" songs={pk} onPick={pick} />
      <ChartRow title="Top songs in India" songs={india} onPick={pick} />
      <ChartRow title="Global top 20" songs={world} onPick={pick} />

      <Text accessibilityRole="header" className="mb-3 mt-6 font-inter-bold text-[19px] text-on-surface">
        Browse all
      </Text>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        {BROWSE.map((b) => (
          <Pressable
            key={b.title}
            onPress={() => onPick(b.q, b.source)}
            accessibilityRole="button"
            accessibilityLabel={b.title}
            className="overflow-hidden rounded-xl active:opacity-85"
            style={{ width: tileW, height: 96, backgroundColor: b.color }}
          >
            <Text className="ml-3 mt-3 font-inter-bold text-[16px] text-[#ffffff]" numberOfLines={2} style={{ maxWidth: tileW - 50 }}>
              {b.title}
            </Text>
            {/* The tilted icon in the corner, as on music apps' browse tiles. */}
            <View
              className="absolute items-center justify-center rounded-lg"
              style={{ right: -10, bottom: -8, width: 64, height: 64, backgroundColor: 'rgba(255,255,255,0.18)', transform: [{ rotate: '25deg' }] }}
            >
              <Icon name={b.icon} size={36} dim={false} color="#ffffff" />
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** This week's top songs as wide picture banners that page sideways by themselves. */
function Banner({ songs, place, width, onPick }: { songs: ChartSong[]; place: string; width: number; onPick: (s: ChartSong) => void }) {
  const ref = useRef<ScrollView>(null);
  const [page, setPage] = useState(0);
  const touched = useRef(false);

  useEffect(() => {
    if (songs.length < 2) return;
    const t = setInterval(() => {
      if (touched.current) return;
      setPage((p) => {
        const next = (p + 1) % songs.length;
        ref.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(t);
  }, [songs.length, width]);

  if (!songs.length) {
    return <Skeleton width={width} height={190} radius={24} style={{ marginTop: 8 }} />;
  }

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / width));

  return (
    <View className="mt-2">
      <ScrollView
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScroll}
        onScrollBeginDrag={() => (touched.current = true)}
        style={{ width, borderRadius: 24 }}
      >
        {songs.map((s, i) => (
          <Pressable key={s.id} onPress={() => onPick(s)} accessibilityRole="button" accessibilityLabel={`Number ${i + 1}: ${s.title} by ${s.artist}`} style={{ width, height: 190 }}>
            {s.artwork ? <Image source={{ uri: s.artwork }} style={{ position: 'absolute', width, height: 190 }} resizeMode="cover" blurRadius={18} /> : null}
            <View style={{ position: 'absolute', width, height: 190, backgroundColor: 'rgba(0,0,0,0.55)' }} />
            <View className="flex-1 flex-row items-center p-4">
              {s.artwork ? <Image source={{ uri: s.artwork }} style={{ width: 132, height: 132, borderRadius: 14 }} /> : null}
              <View className="ml-4 flex-1">
                <Text className="font-inter-semibold text-[12px] uppercase tracking-[0.6px]" style={{ color: 'rgba(255,255,255,0.8)' }}>
                  #{i + 1} in {place} this week
                </Text>
                <Text className="mt-1 font-inter-bold text-[20px] leading-[25px] text-[#ffffff]" numberOfLines={2}>
                  {s.title}
                </Text>
                <Text className="mt-0.5 font-inter text-[14px]" style={{ color: 'rgba(255,255,255,0.85)' }} numberOfLines={1}>
                  {s.artist}
                </Text>
                <View className="mt-3 h-9 flex-row items-center self-start rounded-full bg-[#ffffff] px-4">
                  <Icon name="play-arrow" size={18} dim={false} color="#111111" />
                  <Text className="ml-1 font-inter-semibold text-[13.5px] text-[#111111]">Listen & save</Text>
                </View>
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>
      <View className="mt-2.5 flex-row justify-center" style={{ gap: 6 }}>
        {songs.map((s, i) => (
          <View key={s.id} className="h-1.5 rounded-full" style={{ width: i === page ? 18 : 6, backgroundColor: i === page ? '#16a34a' : '#cbd5e1' }} />
        ))}
      </View>
    </View>
  );
}

/** A titled row of album covers that scrolls sideways. */
function ChartRow({ title, songs, onPick }: { title: string; songs: ChartSong[] | null; onPick: (s: ChartSong) => void }) {
  if (songs && !songs.length) return null;
  if (!songs) {
    return (
      <View className="mt-6">
        <Skeleton width={180} height={18} />
        <View className="mt-3 flex-row" style={{ gap: 12 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ width: 132, gap: 8 }}>
              <Skeleton width={132} height={132} radius={12} />
              <Skeleton width={100} height={12} />
              <Skeleton width={70} height={10} />
            </View>
          ))}
        </View>
      </View>
    );
  }
  return (
    <View className="mt-6">
      <Text accessibilityRole="header" className="mb-3 font-inter-bold text-[19px] text-on-surface">
        {title}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-5" contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
        {songs.map((s, i) => (
          <Pressable key={s.id} onPress={() => onPick(s)} accessibilityRole="button" accessibilityLabel={`${s.title} by ${s.artist}`} style={{ width: 132 }} className="active:opacity-80">
            <View className="overflow-hidden rounded-xl bg-surface-container" style={{ width: 132, height: 132 }}>
              {s.artwork ? <Image source={{ uri: s.artwork }} style={{ width: 132, height: 132 }} resizeMode="cover" /> : null}
              <View className="absolute left-1.5 top-1.5 rounded-md px-1.5 py-0.5" style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}>
                <Text className="font-inter-bold text-[11px] text-[#ffffff]">{i + 1}</Text>
              </View>
            </View>
            <Text className="mt-2 font-inter-semibold text-[13.5px] text-on-surface" numberOfLines={1}>
              {s.title}
            </Text>
            <Text className="font-inter text-[12px] text-on-surface-variant" numberOfLines={1}>
              {s.artist}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
