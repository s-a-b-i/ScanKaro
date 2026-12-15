/**
 * Folders as a grid: three per row, each a glossy folder icon with its name and file count.
 * Used on Files (first two rows) and on All folders (every folder).
 */
import { useRouter } from 'expo-router';
import { Text, useWindowDimensions, View } from 'react-native';

import type { FolderItem } from '../types';
import { FolderIcon } from './FileIcons';
import { PressScale } from './motion';

const GAP = 10;
/** The screen's side margin (px-margin-mobile). */
const SIDE = 16;

export function FolderGrid({ folders, startIndex = 0 }: { folders: FolderItem[]; startIndex?: number }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const tileW = Math.floor((width - SIDE * 2 - GAP * 2) / 3);
  return (
    <View className="flex-row flex-wrap px-margin-mobile" style={{ gap: GAP }}>
      {folders.map((folder, i) => (
        <PressScale
          key={folder.id}
          onPress={() => router.push(`/folder/${folder.id}`)}
          accessibilityRole="button"
          accessibilityLabel={`${folder.title}, ${folder.count} file${folder.count === 1 ? '' : 's'}`}
          scale={0.95}
          wrapperStyle={{ width: tileW }}
          className="items-center px-1 pb-2"
        >
          <FolderIcon index={startIndex + i} size={64} />
          <Text className="mt-1.5 text-center font-inter-semibold text-[13.5px] text-on-surface" numberOfLines={1}>
            {folder.title}
          </Text>
          <Text className="font-inter text-[12px] text-on-surface-variant" numberOfLines={1}>
            {folder.count} file{folder.count === 1 ? '' : 's'}
          </Text>
        </PressScale>
      ))}
    </View>
  );
}
