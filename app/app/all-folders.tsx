/** Every folder, three per row (Files shows the first two rows and links here). */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmbientWash } from '../components/AmbientWash';
import { CreateFolderSheet } from '../components/CreateFolderSheet';
import { FolderGrid } from '../components/FolderGrid';
import { Icon } from '../components/Icon';
import { ScreenHeader } from '../components/ScreenHeader';
import { useApp } from '../context/AppProvider';
import { goBackOr } from '../utils/navigation';

export default function AllFoldersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { folders, createFolder } = useApp();
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const handleCreate = async (name: string) => {
    setCreating(true);
    try {
      await createFolder(name);
      setShowCreate(false);
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Could not create folder');
    } finally {
      setCreating(false);
    }
  };

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <AmbientWash />
      <ScreenHeader
        title="All folders"
        onBack={() => goBackOr(router, '/(tabs)/folders')}
        right={
          <Pressable
            onPress={() => setShowCreate(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="New folder"
            className="h-9 flex-row items-center gap-1 rounded-full bg-primary-container px-3 active:opacity-70"
          >
            <Icon name="add" size={18} dim={false} className="text-primary" />
            <Text className="font-inter-semibold text-[13.5px] text-primary">New</Text>
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingTop: 12, paddingBottom: insets.bottom + 32 }} showsVerticalScrollIndicator={false}>
        <Text className="mb-4 px-margin-mobile font-inter-medium text-[13.5px] text-on-surface-variant">
          {folders.length} folder{folders.length === 1 ? '' : 's'}
        </Text>
        {folders.length === 0 ? (
          <Text className="px-margin-mobile font-inter text-[14px] text-on-surface-variant">No folders yet. Tap New to make one.</Text>
        ) : (
          <FolderGrid folders={folders} />
        )}
      </ScrollView>
      <CreateFolderSheet visible={showCreate} loading={creating} onClose={() => setShowCreate(false)} onCreate={handleCreate} />
    </View>
  );
}
