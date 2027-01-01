import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';

import type { SavedRecordStorage } from '../lib/saved-record-storage.d.mts';
import type {
  SavedRecordIndexEntry,
  SimpleFlow,
} from '../lib/simple-signing-flow.d.mts';
import type { UnlockState } from '../lib/unlock.d.mts';
import {
  SCREENSHOT_MODE_ENABLED,
  parseScreenshotScene,
  type ScreenshotScene,
} from './config.mjs';
import {
  SCREENSHOT_SETTINGS,
  seedScreenshotData,
  type ScreenshotSeedResult,
  type ScreenshotSettings,
} from './seed-data.mjs';

export interface ScreenshotModeActions {
  loadLists: () => Promise<void>;
  updateSettings: (settings: ScreenshotSettings) => void;
  showHome: () => void;
  showSaved: () => void;
  openRecord: (entry: SavedRecordIndexEntry) => Promise<void>;
  showForm: (flow: SimpleFlow) => void;
  showPaywall: (state: UnlockState) => void;
  showError: (message: string) => void;
}

// Screenshot-mode controller for SimpleSigningFlow.
//
// The hook is always called by the component so React hook order is stable,
// but both effects and the Linking subscription are gated by
// SCREENSHOT_MODE_ENABLED. With EXPO_PUBLIC_SCREENSHOT_MODE unset (all normal
// and production builds), it performs no storage writes, no seeding, no
// deep-link handling and no navigation.
export function useScreenshotMode(
  savedStorage: SavedRecordStorage,
  actions: ScreenshotModeActions,
): void {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const seedPromiseRef = useRef<Promise<ScreenshotSeedResult> | null>(null);
  const queuedSceneRef = useRef<ScreenshotScene | null>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    if (!SCREENSHOT_MODE_ENABLED) return;

    let cancelled = false;

    const applyScene = async (scene: ScreenshotScene): Promise<void> => {
      if (!readyRef.current) {
        queuedSceneRef.current = scene;
        return;
      }
      const seed = seedPromiseRef.current ? await seedPromiseRef.current : null;
      if (!seed || cancelled) return;
      const currentActions = actionsRef.current;
      try {
        if (scene === 'home') {
          currentActions.showHome();
        } else if (scene === 'saved') {
          currentActions.showSaved();
        } else if (scene === 'detail') {
          await currentActions.openRecord(seed.detailEntry);
        } else if (scene === 'form') {
          currentActions.showForm(seed.formFlow);
        } else if (scene === 'paywall') {
          // seed.unlockState is the production unlock ledger after exactly
          // three completed signings and unlocked=false. The component action
          // installs that state and opens the real paywall Modal. This is
          // necessary because the screenshot copy keeps the validation
          // bundle id, whose production helper would otherwise force the
          // state to unlocked before the normal gate could open the Modal.
          currentActions.showPaywall(seed.unlockState);
        }
      } catch {
        currentActions.showError('Screenshot scene could not be opened.');
      }
    };

    const subscription = Linking.addEventListener('url', ({ url }) => {
      const scene = parseScreenshotScene(url);
      if (scene) void applyScene(scene);
    });

    void (async () => {
      try {
        if (!seedPromiseRef.current) {
          seedPromiseRef.current = seedScreenshotData({
            asyncStorage: AsyncStorage,
            savedStorage,
            fileSystem: FileSystem,
            documentDirectory: FileSystem.documentDirectory ?? '',
          });
        }
        const seed = await seedPromiseRef.current;
        if (cancelled) return;
        actionsRef.current.updateSettings(SCREENSHOT_SETTINGS);
        await actionsRef.current.loadLists();
        if (cancelled) return;
        readyRef.current = true;

        const initialScene = parseScreenshotScene(await Linking.getInitialURL());
        const scene = queuedSceneRef.current ?? initialScene ?? 'home';
        queuedSceneRef.current = null;
        await applyScene(scene);
      } catch {
        if (!cancelled) {
          actionsRef.current.showError('Screenshot data could not be prepared.');
        }
      }
    })();

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [savedStorage]);
}
