import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ComponentProps, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmbientWash } from '../../components/AmbientWash';

import { CloudWisps, DocScanArt, ScanLogo } from '../../components/ScanArt';
import { Enter, PressScale } from '../../components/motion';
import { DocumentListItem } from '../../components/DocumentListItem';
import { DraftListItem, draftTitle } from '../../components/DraftListItem';
import { MenuSheet } from '../../components/MenuSheet';
import { useDraftActions, useRecentItems } from '../../hooks/useRecentItems';
import type { DocumentItem } from '../../types';
import { Icon } from '../../components/Icon';
import { shadows, useTabBarInset } from '../../components/ui';
import { useApp } from '../../context/AppProvider';
import { useDeleteWithUndo } from '../../hooks/useDeleteWithUndo';
import { accent } from '../../constants/brand';
import { useTheme } from '../../constants/theme';
import { useStartScan } from '../../hooks/useStartScan';
import type { ScanDraft } from '../../utils/scanDraft';

/** Drafts shown before "Show all". */
const DRAFTS_PREVIEW = 3;

type Shortcut = {
  key: string;
  title: string;
  icon: ComponentProps<typeof Icon>['name'];
  /** One line under the name (shown on the featured tile). */
  hint: string;
  onPress: () => void;
};

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useTabBarInset();
  const { folders, toggleFavorite } = useApp();
  const startScan = useStartScan();
  const { isDark } = useTheme();
  const a = accent(isDark);
  const [heroSize, setHeroSize] = useState({ w: 0, h: 0 });

  const deleteWithUndo = useDeleteWithUndo();
  // Recent = saved documents and unsaved scans together, newest first.
  const { items: recent, refreshDrafts, total } = useRecentItems(8);
  const { continueDraft, confirmDiscard } = useDraftActions(refreshDrafts);
  const [menuDraft, setMenuDraft] = useState<ScanDraft | null>(null);

  const shortcuts: Shortcut[] = [
    { key: 'id', title: 'ID card', hint: 'Both sides, one page', icon: 'badge', onPress: () => startScan({ mode: 'id' }) },
    { key: 'qr', title: 'QR scan', hint: 'Links, Wi-Fi, contacts', icon: 'qr-code-scanner', onPress: () => startScan({ mode: 'qr' }) },
    { key: 'translate', title: 'Translate', hint: 'Photo to any language', icon: 'translate', onPress: () => router.push('/translate') },
    { key: 'locker', title: 'Locker', hint: 'Private, PIN protected', icon: 'lock', onPress: () => router.push('/locker') },
  ];

  const [featured, ...rest] = shortcuts;

  const hour = new Date().getHours();
  const greeting = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening';

  const showHelp = () =>
    Alert.alert(
      'How to scan',
      [
        '1. Tap Scan to open the camera, or Import to pick a photo.',
        '2. Adjust the corners if needed, then tap Next.',
        '3. Pick a filter or adjust the lighting, then save.',
      ].join('\n'),
    );

  const renderDoc = (doc: DocumentItem) => (
    <DocumentListItem
      key={doc.id}
      document={doc}
      onPress={() => router.push(`/document/${doc.id}`)}
      onToggleFavorite={() => toggleFavorite(doc.id)}
      onDelete={() => void deleteWithUndo([doc.id])}
    />
  );


  return (
    <View className="flex-1 bg-background">
      <AmbientWash />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: bottomInset, paddingHorizontal: 20 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <Enter index={0}>
        <View className="flex-row items-center">
          {/* App mark: the blue scanner logo on a white tile with a fine sky edge. */}
          <View
            className="mr-3 h-12 w-12 items-center justify-center rounded-2xl bg-surface-container-lowest"
            style={[shadows.soft, { borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E3EEF8' }]}
          >
            <ScanLogo size={30} />
          </View>
          <View className="flex-1">
            <Text className="font-inter-medium text-[14px] text-on-surface-variant">{greeting}</Text>
            <Text className="font-inter-bold text-[22px] leading-[28px] tracking-[-0.5px] text-on-surface" numberOfLines={1}>
              ScanKaro
            </Text>
          </View>
          <Pressable
            onPress={showHelp}
            accessibilityLabel="How to scan"
            className="mr-2 h-11 w-11 items-center justify-center rounded-full bg-surface-container-lowest active:opacity-70"
            style={shadows.soft}
          >
            <Icon name="help-outline" size={22} className="text-primary" />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/settings')}
            accessibilityLabel="Settings"
            className="h-11 w-11 items-center justify-center rounded-full bg-surface-container-lowest active:opacity-70"
            style={shadows.soft}
          >
            <Icon name="settings" size={21} className="text-primary" />
          </Pressable>
        </View>
        </Enter>

        {/* Search: opens the Search screen (this app's files and the phone's) */}
        <Enter index={1}>
        <Pressable
          onPress={() => router.push('/search')}
          accessibilityRole="search"
          accessibilityLabel="Search documents"
          className="mt-5 h-[52px] flex-row items-center rounded-full bg-surface-container-lowest px-5 active:opacity-80"
          style={shadows.soft}
        >
          <Icon name="search" size={22} className="text-primary" />
          <Text className="ml-2.5 flex-1 font-inter text-[16px] text-on-surface-variant" numberOfLines={1}>
            Search documents and text
          </Text>
        </Pressable>
        </Enter>

        <>
            {/* Hero: one Scan Now action. Frosted card with a sky glow; the scan screen
                itself offers camera or gallery import. */}
            <Enter index={2}>
            <PressScale
              onPress={() => startScan()}
              accessibilityRole="button"
              accessibilityLabel="Scan a document"
              scale={0.98}
              wrapperStyle={{ marginTop: 20 }}
              style={[styles.heroShadow, { shadowColor: a.glow, backgroundColor: a.hero[1], borderRadius: 28 }]}
            >
              {/* Azure Silk: satin cerulean with cloud wisps and a white pill. */}
              <View
                className="overflow-hidden rounded-[28px]"
                style={{ borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)' }}
                onLayout={(e) => setHeroSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
              >
                <LinearGradient
                  colors={a.hero}
                  locations={[0, 0.38, 1]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                {heroSize.w > 0 ? <CloudWisps width={heroSize.w} height={heroSize.h} /> : null}
                {/* Satin sheen along the top edge. */}
                <LinearGradient
                  colors={['rgba(255,255,255,0.22)', 'rgba(255,255,255,0)']}
                  locations={[0, 0.5]}
                  style={StyleSheet.absoluteFill}
                />
                <View className="flex-row items-center py-5 pl-5 pr-2">
                  <View className="flex-1 pr-1">
                    <Text className="font-inter-bold text-[22px] leading-[27px] tracking-[-0.5px] text-[#ffffff]">
                      Scan a Document
                    </Text>
                    <Text className="mt-1 font-inter text-[14px] leading-[20px]" style={{ color: 'rgba(255,255,255,0.86)' }}>
                      Use your camera or import a photo
                    </Text>
                    <View className="mt-4 h-[46px] flex-row items-center gap-2 self-start rounded-full bg-[#ffffff] px-5" style={styles.scanNowShadow}>
                      <Text className="font-inter-semibold text-[15px] text-primary">Scan Now</Text>
                      <Icon name="arrow-forward" size={18} dim={false} className="text-primary" />
                    </View>
                  </View>
                  <DocScanArt width={128} onBlue />
                </View>
              </View>
            </PressScale>
            </Enter>

            {/* Quick tools (bento) */}
            <Enter index={3}>
            <View className="mb-2 mt-7 flex-row items-center justify-between">
              <Text accessibilityRole="header" className="font-inter-bold text-[18px] text-on-surface">
                Quick tools
              </Text>
              <Pressable onPress={() => router.push('/(tabs)/tools')} hitSlop={8} className="h-11 flex-row items-center gap-0.5">
                <Text className="font-inter-semibold text-[15px] text-primary">All tools</Text>
                <Icon name="chevron-right" size={20} className="text-primary" />
              </Pressable>
            </View>
            {/* Bento: the featured tool as a tall satin card, the rest as white tiles. */}
            <View className="flex-row gap-2.5" style={{ height: BENTO_ROW * 2 + 10 }}>
              <PressScale
                onPress={featured.onPress}
                accessibilityRole="button"
                accessibilityLabel={`${featured.title}. ${featured.hint}`}
                scale={0.97}
                wrapperStyle={{ flex: 1 }}
                style={[styles.bentoFeatured, { shadowColor: a.glow, backgroundColor: a.hero[1] }]}
              >
                <LinearGradient
                  colors={a.hero}
                  locations={[0, 0.4, 1]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[StyleSheet.absoluteFill, { borderRadius: 22 }]}
                />
                <LinearGradient
                  colors={['rgba(255,255,255,0.2)', 'rgba(255,255,255,0)']}
                  locations={[0, 0.5]}
                  style={[StyleSheet.absoluteFill, { borderRadius: 22 }]}
                />
                <View className="flex-1 justify-between p-4">
                  <Icon name={featured.icon} size={28} className="text-[#ffffff]" />
                  <View>
                    <Text className="font-inter-bold text-[17px] text-[#ffffff]">{featured.title}</Text>
                    <Text className="mt-0.5 font-inter text-[12.5px] leading-[17px]" style={{ color: 'rgba(255,255,255,0.86)' }}>
                      {featured.hint}
                    </Text>
                  </View>
                </View>
              </PressScale>
              <View className="gap-2.5" style={{ flex: 1.3 }}>
                <View className="flex-1 flex-row gap-2.5">
                  {[rest[0], rest[1]].map((sc) => (
                    <PressScale
                      key={sc.key}
                      onPress={sc.onPress}
                      accessibilityRole="button"
                      accessibilityLabel={sc.title}
                      scale={0.95}
                      wrapperStyle={{ flex: 1 }}
                      className="flex-1 justify-between rounded-[20px] bg-surface-container-lowest p-3"
                      style={shadows.soft}
                    >
                      <Icon name={sc.icon} size={23} className="text-primary" />
                      <Text className="font-inter-semibold text-[13px] text-on-surface" numberOfLines={1}>
                        {sc.title}
                      </Text>
                    </PressScale>
                  ))}
                </View>
                <PressScale
                  onPress={rest[2].onPress}
                  accessibilityRole="button"
                  accessibilityLabel={rest[2].title}
                  scale={0.97}
                  wrapperStyle={{ flex: 1 }}
                  className="flex-1 flex-row items-center gap-3 rounded-[20px] bg-surface-container-lowest px-3.5"
                  style={shadows.soft}
                >
                  <Icon name={rest[2].icon} size={23} className="text-primary" />
                  <View className="min-w-0 flex-1">
                    <Text className="font-inter-semibold text-[13px] text-on-surface" numberOfLines={1}>
                      {rest[2].title}
                    </Text>
                    <Text className="font-inter text-[11.5px] text-on-surface-variant" numberOfLines={1}>
                      {rest[2].hint}
                    </Text>
                  </View>
                </PressScale>
              </View>
            </View>
            </Enter>

            {/* Recent (content layer: solid) */}
            <Enter index={4}>
            <View className="mb-2 mt-7 flex-row items-center justify-between">
              <Text accessibilityRole="header" className="font-inter-bold text-[18px] text-on-surface">
                Recent
              </Text>
              {total > 0 ? (
                <Pressable onPress={() => router.push('/(tabs)/folders')} hitSlop={8} className="h-11 flex-row items-center gap-0.5">
                  <Text className="font-inter-semibold text-[15px] text-primary">See all</Text>
                  <Icon name="chevron-right" size={20} className="text-primary" />
                </Pressable>
              ) : null}
            </View>
            {recent.length === 0 ? (
              <View className="flex-row items-center gap-4 rounded-[24px] bg-surface-container-lowest p-4" style={shadows.soft}>
                <View className="h-12 w-12 items-center justify-center rounded-2xl bg-primary-container">
                  <Icon name="description" size={24} className="text-primary" />
                </View>
                <View className="flex-1">
                  <Text className="font-inter-semibold text-[16px] text-on-surface">No documents yet</Text>
                  <Text className="mt-0.5 font-inter text-[13px] leading-[18px] text-on-surface-variant">
                    Your scans and imports will appear here.
                  </Text>
                </View>
              </View>
            ) : (
              recent.map((item) =>
                item.kind === 'doc' ? (
                  renderDoc(item.doc)
                ) : (
                  <DraftListItem
                    key={item.key}
                    draft={item.draft}
                    onContinue={() => continueDraft(item.draft)}
                    onMenu={() => setMenuDraft(item.draft)}
                  />
                ),
              )
            )}
            </Enter>

            {folders.length > 0 ? (
              <>
                <Text accessibilityRole="header" className="mb-3 mt-7 font-inter-bold text-[18px] text-on-surface">
                  Folders
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="-mx-5"
                  contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
                >
                  {folders.map((folder) => (
                    <Pressable
                      key={folder.id}
                      onPress={() => router.push(`/folder/${folder.id}`)}
                      className="h-11 flex-row items-center gap-2 rounded-full bg-surface-container-lowest px-4 active:opacity-70"
                    >
                      <Icon name="folder" size={18} className="text-primary" />
                      <Text className="font-inter-semibold text-[14px] text-on-surface">{folder.title}</Text>
                      <Text className="font-inter text-[13px] text-on-surface-variant">{folder.count}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            ) : null}
        </>
      </ScrollView>

      <MenuSheet
        visible={!!menuDraft}
        title={menuDraft ? draftTitle(menuDraft) : ''}
        subtitle={menuDraft ? `Draft, ${menuDraft.pages.length} page${menuDraft.pages.length === 1 ? '' : 's'}, not saved yet` : undefined}
        onClose={() => setMenuDraft(null)}
        actions={
          menuDraft
            ? [
                { label: 'Continue editing', icon: 'edit', onPress: () => continueDraft(menuDraft) },
                { label: 'Discard draft', icon: 'delete-outline', destructive: true, onPress: () => confirmDiscard(menuDraft) },
              ]
            : []
        }
      />
    </View>
  );
}

/** Height of one bento row (the featured tile spans two). */
const BENTO_ROW = 78;

const styles = StyleSheet.create({
  bentoFeatured: {
    flex: 1,
    borderRadius: 22,
    overflow: 'hidden',
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 5,
  },
  heroShadow: {
    shadowOpacity: 0.34,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  scanNowShadow: {
    shadowColor: '#0A3256',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
});
