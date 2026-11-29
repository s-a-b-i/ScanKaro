/**
 * "Recent" for Home and Search: saved documents and unsaved scans (drafts) in one list,
 * newest first. Drafts are re-read whenever the screen comes back into view, so leaving a
 * scan shows it here at once.
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert } from 'react-native';

import { draftTitle } from '../components/DraftListItem';
import { useApp } from '../context/AppProvider';
import { useScan } from '../context/ScanProvider';
import type { DocumentItem } from '../types';
import { discardDraft, listDrafts, ScanDraft } from '../utils/scanDraft';

export type RecentItem =
  | { kind: 'doc'; key: string; at: number; doc: DocumentItem }
  | { kind: 'draft'; key: string; at: number; draft: ScanDraft };

export function useRecentItems(limit = 8) {
  const { documents } = useApp();
  const [drafts, setDrafts] = useState<ScanDraft[]>([]);
  const refreshDrafts = useCallback(() => setDrafts(listDrafts()), []);
  useFocusEffect(refreshDrafts);

  const items = useMemo<RecentItem[]>(() => {
    const all: RecentItem[] = [
      ...drafts.map((d) => ({ kind: 'draft' as const, key: `draft-${d.id}`, at: d.savedAt ?? 0, draft: d })),
      ...documents.map((doc) => ({ kind: 'doc' as const, key: `doc-${doc.id}`, at: Date.parse(doc.date) || 0, doc })),
    ];
    return all.sort((a, b) => b.at - a.at).slice(0, limit);
  }, [documents, drafts, limit]);

  return { items, refreshDrafts, total: documents.length + drafts.length };
}

/** Continue or discard an unsaved scan (shared by every list that shows drafts). */
export function useDraftActions(onChanged: () => void) {
  const router = useRouter();
  const { reset, restoreDraft, draftId: activeDraftId } = useScan();

  const continueDraft = useCallback(
    (draft: ScanDraft) => {
      restoreDraft(draft);
      // Imported photos keep their detected frame until cropped: go back to Crop for those.
      const uncropped = draft.pages.some((uri) => draft.pageCorners?.[uri]);
      router.push(uncropped ? '/crop' : '/enhance');
    },
    [restoreDraft, router],
  );

  const confirmDiscard = useCallback(
    (draft: ScanDraft) => {
      const n = draft.pages.length;
      Alert.alert(`Discard "${draftTitle(draft)}"?`, `Its ${n} unsaved page${n === 1 ? '' : 's'} will be deleted.`, [
        { text: 'Keep draft', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            // Still loaded as the current scan: drop it, or its next change would re-save it.
            if (activeDraftId === draft.id) reset();
            discardDraft(draft.id);
            onChanged();
          },
        },
      ]);
    },
    [activeDraftId, onChanged, reset],
  );

  return { continueDraft, confirmDiscard };
}
