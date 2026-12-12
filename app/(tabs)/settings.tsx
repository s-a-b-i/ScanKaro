import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Image, Linking, Pressable, ScrollView, Text, View } from 'react-native';

import { Spinner as ActivityIndicator } from '../../components/Loaders';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FrostBackdrop } from '../../components/FrostBackdrop';
import { GlassBackground } from '../../components/Glass';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/Toast';
import { SettingDivider, SettingIcon, SettingRow } from '../../components/settings/SettingRow';
import { SectionHeader, SettingsGroup } from '../../components/settings/SettingsUI';
import { Card, EmptyState, LargeHeader, useTabBarInset } from '../../components/ui';
import { appConfig } from '../../constants/config';
import { useApp } from '../../context/AppProvider';
import { libraryBytes } from '../../services/local/library';
import { MOCK_SETTINGS } from '../../services/mock/data';
import { clearTempFiles, formatBytes, tempBytes } from '../../utils/tempFiles';
import { useAppLock } from '../../components/lock/AppLockGate';
import { resolveAppearance } from '../../constants/theme';
import * as DocumentPicker from 'expo-document-picker';
import { LoadingOverlay } from '../../components/LoadingOverlay';
import { createBackup, openBackup, OpenedBackup, shareBackup } from '../../utils/backup';
import { RestoreSheet } from '../../components/RestoreSheet';
import { SetPinSheet } from '../../components/lock/SetPinSheet';
import {
  biometricsAvailable,
  disableLock,
  isBiometricEnabled,
  isLockEnabled,
  setBiometricEnabled,
} from '../../services/appLock';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const bottomInset = useTabBarInset();
  const {
    settings,
    loading,
    updateSettings,
    refreshDocuments,
    refreshFolders,
    documents,
  } = useApp();
  const prefs = settings ?? MOCK_SETTINGS;

  const [storage, setStorage] = useState<{ library: number; temp: number } | null>(null);
  const { refreshLock } = useAppLock();
  const [lockOn, setLockOn] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  // enable: choose PIN · disable: confirm PIN · change-verify: confirm, then choose a new one.
  const [pinFlow, setPinFlow] = useState<null | 'enable' | 'disable' | 'change-verify' | 'change-create'>(null);

  const refreshSecurity = useCallback(async () => {
    setLockOn(await isLockEnabled());
    setBioOn(await isBiometricEnabled());
    setBioAvailable(await biometricsAvailable());
    await refreshLock();
  }, [refreshLock]);

  const onPinFlowDone = async () => {
    const flow = pinFlow;
    if (flow === 'change-verify') {
      setPinFlow('change-create');
      return;
    }
    setPinFlow(null);
    if (flow === 'disable') await disableLock();
    await refreshSecurity();
    if (flow === 'enable') Alert.alert('App lock is on', 'You will be asked for your PIN when opening DoItAll.');
    if (flow === 'change-create') Alert.alert('PIN changed');
  };

  const refreshStorage = useCallback(async () => {
    setStorage({ library: await libraryBytes(), temp: tempBytes() });
  }, []);

  // Recalculate whenever the tab is shown (scans may have been saved meanwhile).
  useFocusEffect(
    useCallback(() => {
      void refreshStorage();
      void refreshSecurity();
    }, [refreshStorage, refreshSecurity]),
  );

  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [openedBackup, setOpenedBackup] = useState<OpenedBackup | null>(null);

  const handleBackup = async () => {
    setBackupBusy('Preparing backup…');
    try {
      const file = await createBackup((done, total) =>
        setBackupBusy(`Backing up… ${Math.round((done / total) * 100)}%`),
      );
      setBackupBusy(null);
      await shareBackup(file);
    } catch (error) {
      setBackupBusy(null);
      Alert.alert('Backup failed', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const handleRestore = async () => {
    // Pick first: Android will not open the file picker while a modal is showing.
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets[0]) return;
    setBackupBusy('Checking backup…');
    try {
      // Unpack and check every file first; the user then picks what to restore.
      const backup = await openBackup(
        picked.assets[0].uri,
        documents.map((d) => d.id),
      );
      setBackupBusy(null);
      setOpenedBackup(backup);
    } catch (error) {
      setBackupBusy(null);
      Alert.alert('Restore failed', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const closeBackup = () => {
    openedBackup?.close();
    setOpenedBackup(null);
  };

  const restoreChosen = async (ids: string[]) => {
    const backup = openedBackup;
    if (!backup) return;
    setOpenedBackup(null);
    setBackupBusy('Restoring…');
    try {
      const { added } = await backup.restore(ids);
      await Promise.all([refreshDocuments(), refreshFolders()]);
      void refreshStorage();
      setBackupBusy(null);
      toast.show(`Restored ${added} document${added === 1 ? '' : 's'}`);
    } catch (error) {
      setBackupBusy(null);
      Alert.alert('Restore failed', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      backup.close();
    }
  };

  const handleClearTemp = () => {
    Alert.alert('Clear temporary files?', 'Saved documents are not affected.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        onPress: () => {
          const freed = clearTempFiles();
          void refreshStorage();
          toast.show(`Freed ${formatBytes(freed)}`);
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color="#8e8e93" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-background">
      <FrostBackdrop />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: bottomInset }}
        showsVerticalScrollIndicator={false}
      >
        <LargeHeader title="Settings" />

        <View>
          <SectionHeader title="Preferences" />
          <SettingsGroup>
            <View className="px-4 py-3.5">
              <View className="mb-3 flex-row items-center gap-3">
                <SettingIcon icon="contrast" color="indigo" />
                <Text className="font-inter-semibold text-[15.5px] text-on-surface">Appearance</Text>
              </View>
              <View className="flex-row overflow-hidden rounded-full p-1" accessibilityRole="radiogroup">
                <GlassBackground radius={24} noBlur />
                {(
                  [
                    ['system', 'Automatic'],
                    ['light', 'Light'],
                    ['dark', 'Dark'],
                  ] as const
                ).map(([value, label]) => {
                  const active = resolveAppearance(prefs) === value;
                  return (
                    <Pressable
                      key={value}
                      onPress={() => updateSettings({ appearance: value })}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      className={`h-11 flex-1 items-center justify-center rounded-full ${active ? 'bg-primary' : ''}`}
                    >
                      <Text
                        className={`text-[15px] ${active ? 'font-inter-semibold text-on-primary' : 'font-inter-medium text-on-surface-variant'}`}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text className="mt-2 font-inter text-[13px] text-on-surface-variant">
                Automatic follows your phone's light or dark setting.
              </Text>
            </View>
          </SettingsGroup>
        </View>

        <View className="mt-7">
          <SectionHeader title="Security" />
          <SettingsGroup>
            <SettingRow
              icon="lock"
              color="green"
              label="App lock"
              subtitle="Ask for a PIN when opening DoItAll"
              showChevron={false}
              toggle={{ value: lockOn, onChange: (v) => setPinFlow(v ? 'enable' : 'disable') }}
            />
            {lockOn && bioAvailable ? (
              <>
                <SettingDivider />
                <SettingRow
                  icon="fingerprint"
                  color="teal"
                  label="Unlock with fingerprint"
                  showChevron={false}
                  toggle={{
                    value: bioOn,
                    onChange: async (v) => {
                      await setBiometricEnabled(v);
                      await refreshSecurity();
                    },
                  }}
                />
              </>
            ) : null}
            {lockOn ? (
              <>
                <SettingDivider />
                <SettingRow
                  icon="pin"
                  color="gray"
                  label="Change PIN"
                  onPress={() => setPinFlow('change-verify')}
                />
              </>
            ) : null}
          </SettingsGroup>
        </View>

        <View className="mt-7">
          <SectionHeader title="Backup" />
          <SettingsGroup>
            <SettingRow
              icon="cloud-upload"
              color="blue"
              label="Back up library"
              subtitle="Save all documents as one .zip (Drive, Files…)"
              onPress={() => void handleBackup()}
            />
            <SettingDivider />
            <SettingRow
              icon="cloud-download"
              color="indigo"
              label="Restore from backup"
              subtitle="Check a DoItAll .zip and pick what to restore"
              onPress={() => void handleRestore()}
            />
          </SettingsGroup>
        </View>

        <View className="mt-7">
          <SectionHeader title="Storage" />
          <SettingsGroup>
            <SettingRow
              icon="folder"
              color="teal"
              label="Documents"
              subtitle={appConfig.cloud.enabled ? 'Stored in your DoItAll cloud' : 'Saved on this device'}
              value={storage ? formatBytes(storage.library) : '…'}
              showChevron={false}
            />
            <SettingDivider />
            <SettingRow
              icon="delete-outline"
              color="red"
              label="Recently deleted"
              subtitle="Restore documents deleted in the last 30 days"
              onPress={() => router.push('/trash')}
            />
            <SettingDivider />
            <SettingRow
              icon="content-copy"
              color="pink"
              label="Find duplicates"
              subtitle="Documents that look the same"
              onPress={() => router.push('/duplicates')}
            />
            <SettingDivider />
            <SettingRow
              icon="cleaning-services"
              color="orange"
              label="Temporary files"
              subtitle="Leftovers from scanning and PDF tools"
              value={storage ? formatBytes(storage.temp) : '…'}
              onPress={handleClearTemp}
            />
          </SettingsGroup>
        </View>

        <View className="mt-6">
          <SectionHeader title="Help" />
          <SettingsGroup>
            <SettingRow
              icon="auto-awesome"
              color="blue"
              label="Welcome tour"
              subtitle="See what DoItAll can do"
              onPress={() => router.push({ pathname: '/onboarding', params: { preview: '1' } })}
            />
            <SettingDivider />
            <SettingRow
              icon="privacy-tip"
              color="gray"
              label="Privacy policy"
              subtitle="How DoItAll handles your data"
              onPress={() => void Linking.openURL(appConfig.app.privacyPolicyUrl)}
            />
          </SettingsGroup>
        </View>

        <Text className="mt-6 text-center font-inter text-label-md text-on-surface-variant">
          DoItAll v{appConfig.app.version}
          {appConfig.cloud.enabled ? ' · Cloud storage' : ' · Saved on this device'}
        </Text>
      </ScrollView>

      <LoadingOverlay visible={!!backupBusy} message={backupBusy ?? ''} />
      <RestoreSheet backup={openedBackup} onCancel={closeBackup} onRestore={(ids) => void restoreChosen(ids)} />

      <SetPinSheet
        visible={pinFlow !== null}
        mode={pinFlow === 'disable' || pinFlow === 'change-verify' ? 'verify' : 'create'}
        onDone={() => void onPinFlowDone()}
        onCancel={() => setPinFlow(null)}
      />
    </View>
  );
}
