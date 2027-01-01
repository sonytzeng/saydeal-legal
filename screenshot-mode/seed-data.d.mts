import type { SavedRecordStorage } from '../lib/saved-record-storage.d.mts';
import type {
  SavedRecordIndexEntry,
  SimpleFlow,
} from '../lib/simple-signing-flow.d.mts';
import type { UnlockState } from '../lib/unlock.d.mts';

export const SCREENSHOT_SETTINGS_KEY: string;
export const SCREENSHOT_DRAFTS_KEY: string;
export const SCREENSHOT_SEED_VERSION_KEY: string;
export const SCREENSHOT_DETAIL_RECORD_ID: string;
export const SCREENSHOT_RECORD_IDS: readonly string[];

export interface ScreenshotSettings {
  uiLocaleOverride: 'en';
  marketOverride: 'TW';
  ocrLanguageOverride: 'en';
}

export const SCREENSHOT_SETTINGS: ScreenshotSettings;

export interface ScreenshotAsyncStorage {
  setItem(key: string, value: string): Promise<unknown>;
}

export interface ScreenshotFileSystem {
  EncodingType?: { Base64?: string };
  getInfoAsync(path: string): Promise<{ exists: boolean }>;
  makeDirectoryAsync(path: string, options?: { intermediates?: boolean }): Promise<unknown>;
  writeAsStringAsync(
    path: string,
    contents: string,
    options?: { encoding?: string },
  ): Promise<unknown>;
}

export interface ScreenshotSeedDependencies {
  asyncStorage: ScreenshotAsyncStorage;
  savedStorage: SavedRecordStorage;
  fileSystem: ScreenshotFileSystem;
  documentDirectory: string;
}

export interface ScreenshotSeedResult {
  entries: readonly SavedRecordIndexEntry[];
  detailEntry: SavedRecordIndexEntry;
  formFlow: SimpleFlow;
  unlockState: UnlockState;
  media: Readonly<{ videoUri: string; pdfUri: string }>;
}

export function buildScreenshotFormFlow(): SimpleFlow;
export function seedScreenshotData(
  dependencies: ScreenshotSeedDependencies,
): Promise<ScreenshotSeedResult>;
