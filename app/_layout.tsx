import '../global.css';

import { Buffer } from 'buffer';

import {
  InterTight_400Regular,
  InterTight_500Medium,
  InterTight_600SemiBold,
  InterTight_700Bold,
  InterTight_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/inter-tight';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display';
import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AppProvider } from '../context/AppProvider';
import { DialogHost } from '../components/DialogHost';
import { AppLockGate } from '../components/lock/AppLockGate';
import { ReminderSync } from '../components/ReminderSync';
import { ShareLinkHandler } from '../components/ShareLinkHandler';
import { ToastProvider } from '../components/Toast';
import { ThemeProvider } from '../constants/theme';
import { ScanProvider } from '../context/ScanProvider';
import { emptyOldTrash } from '../services/local/library';
import { loadPageModels } from '../utils/pageModels';
import { clearTempFiles } from '../utils/tempFiles';
import { hasSeenOnboarding, markOnboardingSeen } from '../utils/onboarding';
import { WelcomeTour } from './onboarding';

if (typeof global.Buffer === 'undefined') {
  global.Buffer = Buffer;
}

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded] = useFonts({
    InterTight_400Regular,
    InterTight_500Medium,
    InterTight_600SemiBold,
    InterTight_700Bold,
    InterTight_800ExtraBold,
    PlayfairDisplay_700Bold,
    BarlowCondensed_600SemiBold,
  });

  // No scan can be in progress at launch: drop leftover working files from earlier sessions.
  useEffect(() => {
    // Page images of unsaved scans (drafts on Home) are kept; see utils/tempFiles.ts.
    clearTempFiles();
    emptyOldTrash();
    // The page-corner models take a few seconds to load on a slow phone: loaded now, in the
    // background, so the camera finds pages at full strength from its first frame.
    const t = setTimeout(() => void loadPageModels(), 1500);
    return () => clearTimeout(t);
  }, []);

  // First launch: the welcome tour shows over Home (no navigation at start-up: a redirect
  // there made the first tap that navigates do nothing).
  const [needsTour, setNeedsTour] = useState<boolean | null>(null);
  useEffect(() => {
    void hasSeenOnboarding().then((seen) => setNeedsTour(!seen));
  }, []);
  const finishTour = useCallback(() => {
    setNeedsTour(false);
    void markOnboardingSeen();
  }, []);

  const ready = loaded && needsTour !== null;
  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync();
    }
  }, [ready]);

  if (!ready) {
    return <View className="flex-1 bg-background" />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProvider>
        <ThemeProvider>
        <AppLockGate>
        <ScanProvider>
        <ToastProvider>
        <ReminderSync />
        <ShareLinkHandler />
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: 'transparent' } }}>
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'none' }} />
        {/* Opened from the tab bar's reveal circle (same dark colour), so a fade hands off seamlessly. */}
        <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'fade', contentStyle: { backgroundColor: '#05090D' } }} />
        <Stack.Screen name="crop" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="fingers" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="capture-page" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="page-viewer" options={{ animation: 'fade' }} />
        <Stack.Screen name="enhance" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="ocr" />
        <Stack.Screen name="pdf-tools" />
        <Stack.Screen name="search" options={{ animation: 'fade' }} />
        <Stack.Screen name="pdf-viewer" />
        <Stack.Screen name="file-viewer" />
        <Stack.Screen name="qr" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="qr-create" />
        <Stack.Screen name="qr-history" />
        <Stack.Screen name="card" />
        <Stack.Screen name="trash" />
        <Stack.Screen name="duplicates" />
        <Stack.Screen name="id-photo" />
        <Stack.Screen name="restore-photo" />
        <Stack.Screen name="translate" />
        <Stack.Screen name="locker" />
        <Stack.Screen name="passport-camera" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="card-maker" />
        <Stack.Screen name="card-details" />
        <Stack.Screen name="document/[id]" />
        <Stack.Screen name="folder/[id]" />
        <Stack.Screen name="all-folders" />
        <Stack.Screen name="manage-pages/[id]" />
        <Stack.Screen name="annotate/[id]" options={{ presentation: 'fullScreenModal' }} />
        </Stack>
        {needsTour ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
            <WelcomeTour onFinish={finishTour} />
          </View>
        ) : null}
        </ToastProvider>
        </ScanProvider>
        </AppLockGate>
        <DialogHost />
        </ThemeProvider>
      </AppProvider>
    </GestureHandlerRootView>
  );
}
