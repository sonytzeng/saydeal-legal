// 簡單簽署畫面：用戶親口定的流程，一個畫面只做一步，簡單、好看、大按鈕。
//
// 設計：用 SayDeal 原 Logo 的配色（深綠 #2a6a57、奶油 #f5f1e9、
// 珊瑚 #d88767、深墨綠 #1f3733），首頁放原 Logo（assets/images/icon.png，
// 與 product-logos/saydeal-logo-1024.png 同一份檔案）。合約內文用「紙」
// 排版呈現：標題置中、條號粗體，像正式契約書。
//
// 首頁大按鈕：「開始新合約」「我的存檔合約」「繼續上次沒簽完的」，
// 外加「上傳／拍照合約」：PDF／Word（.docx）／文字檔（.txt）上傳，
// Word 與文字檔抽出文字可直接修改；PDF 上傳時先擷取文字層，擷取到
// 就變成可編輯的合約內文（照範本路徑簽署，「打開合約 PDF」開的是依
// 目前文字產生的目前版本），擷取不到（掃描影像）才走原件檢視＋簽署
// 存證並在上傳當下告知；原件永遠不改寫，另存進紀錄當證據。
// 拍照／選照片合約：一次可選多張（紙本合約逐頁拍，選取順序即
// 頁序），全部照片存原件；每張自動以原生 Vision OCR 辨識，合併
// 成可編輯的合約內文（與 PDF 擷取成功走同一條文字路徑）。辨識
// 不足或不可用才走手動輸入（打字或 iPhone「原況文字」複製貼上），
// 並在上傳當下誠實告知，不假裝辨識成功。
//
// 流程一步一步來，畫面只顯示當前步驟：
//   第 1 步：第一方（訂閱者）簽名、打勾
//   第 2 步：把手機拿給另一方，另一方把合約滑到最底看完，才能打勾
//   第 3 步：大按鈕「開始簽名」→「開始錄影」，前鏡頭錄下另一方簽名，
//            簽完按「簽好了，停止錄影」一個按鈕完成
//   第 4 步：存檔，自動產生「簽好的合約 PDF」（內文＋雙方簽名），
//            簽好頁列出全部檔案：簽署 PDF、錄影、上傳原件，各自可打開預覽與分享。
//
// 2026-12-14 真機 bug 修復（第二方簽完，停止錄影／簽完名沒反應）：
//   1. CameraView 漏了 mode="video" 與 mute：App 設計是無聲錄影、
//      麥克風權限關閉，沒設這兩個 recordAsync 不會真的錄，
//      stopRecording 自然沒反應。舊畫面兩個錄影器都有設，簡單畫面漏了。
//   2. 按下停止零回饋：現在立刻顯示「正在存影片，請等一下…」，
//      12 秒沒存好會跳白話錯誤並可重錄，不再假裝沒事。
//   3. 簽名框在可捲動頁面裡，手指一拖整頁跟著捲：簽名時鎖住捲動。
//   4. 草稿存了 recording: true 時，繼續簽的「停止錄影」對著沒在錄的
//      相機按、永遠沒反應：草稿存取一律 recording: false（lib 層）。
// 沒有不能按的按鈕：按鈕只在可以做的時候出現，做不到顯示白話原因。
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { WebView } from 'react-native-webview';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { zipSync } from 'fflate';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { decodeBase64Bytes, encodeBase64Bytes, extractDocxText } from '@/lib/document-import.mjs';
import {
  PDF_EXTRACT_NATIVE_TIMEOUT_MS,
  PDF_EXTRACT_TIMEOUT_MS,
  assessPdfTextExtraction,
  classifyPdfExtractFailure,
  shouldFallbackToWebViewExtract,
} from '@/lib/pdf-text-extraction.mjs';
import {
  extractPdfTextNative,
  isNativePdfTextExtractorAvailable,
} from '@/lib/pdf-text-extractor';
import {
  MAX_CONTRACT_PHOTOS,
  PHOTO_OCR_TIMEOUT_MS,
  assessPhotoOcrResults,
  classifyPhotoOcrFailure,
  limitPickedPhotos,
} from '@/lib/photo-ocr.mjs';
import {
  isNativeImageTextRecognizerAvailable,
  recognizeImageTextNative,
} from '@/lib/image-text-recognizer';
import { PdfTextExtractor } from '@/components/PdfTextExtractor';
import {
  composeDualEvidenceVideoFile,
  composeEvidenceVideoFile,
  parseSignatureCanvasSize,
  startScreenRecordingFile,
  stopScreenRecordingFile,
} from '@/lib/evidence-composer';
import { evidenceVideoFitSize, evidenceVideoPanelSize } from '@/lib/evidence-layout.mjs';
import {
  createSignatureSvg,
  hasMeaningfulSignature,
  mapSignaturePointToViewBox,
  normalizeSignatureGeometry,
  type SignatureStroke,
} from '@/lib/evidence.mjs';
import {
  FIRST_PARTY_CHECKS,
  SECOND_PARTY_CHECKS,
  SIMPLE_RECORD_CATEGORIES,
  SIMPLE_FLOW_STEP_NUMBERS,
  SIMPLE_SIGNING_CAMERA_FACING,
  advanceSimpleFlow,
  beginSimpleRecording,
  cancelSimpleRecording,
  canLeaveFillStep,
  createSimpleFlow,
  filterSimpleRecordsByCategory,
  finishSimpleRecording,
  freezeSimpleContractVersion,
  fromSimpleFlowDraft,
  getSimpleContractType,
  listSimpleContractTypes,
  markSecondPartyReadContract,
  normalizeSimpleSavedRecord,
  partitionSimpleRecords,
  pickSimpleContractType,
  renameSimpleRecord,
  resetSimpleContractText,
  resolveSimpleRecordFiles,
  retreatSimpleFlow,
  saveSimpleFlow,
  setFirstPartySignature,
  setSecondPartySignature,
  setSimpleContractDate,
  setSimpleContractText,
  setSimpleFlowField,
  setSimpleFlowPdfUri,
  setSimpleRecordArchived,
  simpleDefaultRecordTitle,
  simpleDraftDeleteConfirmation,
  simpleRecordCategory,
  simpleRecordCategoryForTemplate,
  simpleRecordDisplayTitle,
  simpleRecordExportZipName,
  simpleTitleAfterCategoryChange,
  simpleSecondReadPresentation,
  simpleFlowMissingFields,
  simpleRecordFiles,
  startUploadedContract,
  toSimpleFlowDraft,
  toSimpleStoredRecord,
  toggleFirstPartyCheck,
  toggleSecondPartyCheck,
  type SimpleFlow,
  type SimpleSavedRecord,
  type SimpleSignature,
} from '@/lib/simple-signing-flow.mjs';
import {
  SIGNED_PDF_FOOTER_TEXT,
  categoryLabel as i18nCategoryLabel,
  checkLabel as i18nCheckLabel,
  checkSublabel as i18nCheckSublabel,
  contractTypeSubtitle as i18nTypeSubtitle,
  contractTypeTitle as i18nTypeTitle,
  deleteDraftMessage as i18nDeleteDraftMessage,
  deleteRecordMessage as i18nDeleteRecordMessage,
  listJoiner as i18nListJoiner,
  recordFilePageLabel as i18nRecordFilePageLabel,
  recordFileTexts as i18nRecordFileTexts,
  resolveUiLocale,
  stepName as i18nStepName,
  translate,
  type UiLocale,
} from '@/lib/i18n.mjs';
import {
  idNumberValidationMode,
  marketAdjustedFields,
  resolveMarket,
  type MarketId,
} from '@/lib/market-config.mjs';
import {
  OCR_DOCUMENT_LANGUAGES,
  resolveOcrLanguage,
  visionLanguagesFor,
  type OcrDocumentLanguageId,
} from '@/lib/ocr-language.mjs';
import {
  UNLOCK_STORAGE_KEY,
  applyValidationBuildUnlock,
  canCompleteSigning,
  canStartSigning,
  parseUnlockState,
  recordCompletedSigning,
  reduceUnlockEvent,
  serializeUnlockState,
  signingsRemaining,
  type UnlockEvent,
  type UnlockState,
} from '@/lib/unlock.mjs';
import { getStoreAdapter, type UnlockProductInfo } from '@/lib/iap-adapter';
import { resolveUserErrorMessage } from '@/lib/error-log';
import {
  createSavedRecordStorage,
  type SavedRecordIndexEntry,
} from '@/lib/saved-record-storage.mjs';
import { useScreenshotMode } from '../screenshot-mode/useScreenshotMode';

const DRAFTS_KEY = 'saydeal-simple-drafts';
// 本 App 的 bundle id（app.json 設定，build 時寫入）：驗證版解鎖
// （lib/unlock.mjs 的 applyValidationBuildUnlock）靠它判斷——
// 只有 com.saydeal.corevalidation.test 會被視為已解鎖，正式
// 上架版換 bundle id 後自動回到付費牆邏輯（Build 11，2026-12-28）。
const APP_BUNDLE_ID =
  Constants.expoConfig?.ios?.bundleIdentifier
  ?? Constants.expoConfig?.android?.package
  ?? null;
// 存檔紀錄儲存（2026-12-20 閃退嫌疑修復）：每筆紀錄獨立存、
// 清單只讀輕量索引，不再把全部紀錄包成一大包全量讀寫。
// 舊大包的一次性遷移與失敗退回都在 lib/saved-record-storage.mjs。
const savedStorage = createSavedRecordStorage(AsyncStorage);
// 使用者設定（build 9）：介面語言／市場／文件辨識語言的手動覆寫，
// null 表示跟裝置／市場預設。與草稿、存檔分開存。
const SETTINGS_KEY = 'saydeal-settings-v1';

type SayDealSettings = {
  uiLocaleOverride: UiLocale | null;
  marketOverride: MarketId | null;
  ocrLanguageOverride: OcrDocumentLanguageId | null;
};

const DEFAULT_SETTINGS: SayDealSettings = {
  uiLocaleOverride: null,
  marketOverride: null,
  ocrLanguageOverride: null,
};

// 裝置語系（Hermes 的 Intl）：只拿來推斷預設介面語言與市場，
// 不另外引入原生語系模組。
function deviceLocaleTag(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale ?? '';
  } catch {
    return '';
  }
}
// 正式 Logo（2026-12-16 Sony 指定）：深藍底＋攝影機對話框＋白紙綠筆
// 簽名，與 App 圖示、啟動畫面共用同一份 assets/images/icon.png。
const LOGO = require('../assets/images/icon.png');

const GREEN = '#2a6a57';
const GREEN_DARK = '#1f3733';
const CREAM = '#f5f1e9';
// 單一 accent 家族：深綠為主，TINT 是它的淺色調（橫幅、勾選底色共用）。
// 原珊瑚色按鈕已退場，全 App 不再多色並用（2026-12-16 視覺收斂）。
const TINT = '#e7f0e9';
const MUTED = '#5f7268';
const LINE = '#e3dccf';

type HomeScreen = 'home' | 'drafts' | 'saved' | 'archived' | 'flow' | 'view-saved' | 'settings';

async function readJsonList(key: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

// 把檔案複製到 App 文件夾長期保存（快取檔會被系統清掉，簽好的檔案不能消失）。
async function keepFile(uri: string, fileName: string): Promise<string> {
  const root = FileSystem.documentDirectory;
  if (!root) return uri;
  const directory = `${root}saydeal-simple/`;
  const info = await FileSystem.getInfoAsync(directory);
  if (!info.exists) await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const safeName = fileName.replace(/[^\w.\-]+/g, '_');
  const target = `${directory}${Date.now()}-${safeName}`;
  await FileSystem.copyAsync({ from: uri, to: target });
  return target;
}

// 立約日期顯示：繁中用中華民國○○年○月○日（與合約內文簽名欄一致）；
// 英文／日文介面用西元格式（合約本文是台灣文件、維持民國，不在此處）。
function rocDateLabel(value: string, locale: UiLocale = 'zh-TW'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) return value || '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (locale === 'en') return `${month}/${day}/${year}`;
  if (locale === 'ja') return `${year}年${month}月${day}日`;
  return `中華民國${year - 1911}年${month}月${day}日`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 合約內文轉 HTML 内文（標題＋內文段落），簽署版與目前版本共用。
function contractTextHtmlBody(flow: SimpleFlow, locale: UiLocale): { title: string; body: string } {
  const lines = (typeof flow.contractText === 'string' ? flow.contractText : '').split('\n');
  const title = escapeHtml(lines[0] ?? translate(locale, '契約書'));
  const body = lines.slice(1).map((line) => {
    const text = escapeHtml(line);
    if (!line.trim()) return '<div class="blank"></div>';
    if (/^第.+條【/.test(line)) return `<p class="article">${text}</p>`;
    return `<p>${text}</p>`;
  }).join('');
  return { title, body };
}

const CONTRACT_PDF_STYLE = `
  body { font-family: "PingFang TC", "Microsoft JhengHei", sans-serif; color: #1f3733;
         margin: 48px 56px; font-size: 15px; line-height: 1.9; }
  h1 { text-align: center; font-size: 26px; letter-spacing: 6px; margin-bottom: 32px; }
  p { margin: 0 0 6px; text-align: justify; }
  .article { font-weight: 700; color: #2a6a57; margin-top: 18px; }
  .blank { height: 10px; }
  .signatures { margin-top: 40px; border-top: 2px solid #2a6a57; padding-top: 20px;
                display: flex; gap: 32px; }
  .signature { flex: 1; }
  .signature-label { font-weight: 700; margin-bottom: 8px; }
  .signature svg { width: 100%; height: auto; border: 1px solid #e3dccf; border-radius: 8px; }
  .meta { margin-top: 28px; color: #5f7268; font-size: 12px; line-height: 1.7; }
`;

// 目前版本 PDF（未簽署）：上傳 PDF 擷取文字後，文字是唯一真相，
// 「合約 PDF」就是依目前文字產生的這份；編輯存檔後重新生成，
// 不等簽名結束。簽名完成時另產簽好的合約 PDF，兩份分清楚。
function contractPdfHtml(flow: SimpleFlow, locale: UiLocale): string {
  const { title, body } = contractTextHtmlBody(flow, locale);
  return `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8">
<style>${CONTRACT_PDF_STYLE}</style></head><body>
<h1>${title}</h1>
${body}
<p class="meta">${escapeHtml(translate(locale, 'SayDeal 合約目前版本 · 尚未簽署'))}<br>
${escapeHtml(translate(locale, '這份 PDF 依目前合約文字產生，文字修改存檔後會跟著更新；雙方簽名後會再產生簽好的合約 PDF。'))}${flow.uploadedFile ? `<br>${escapeHtml(translate(locale, '上傳原件：{name}（原件未改寫，與簽署紀錄一併保存）', { name: flow.uploadedFile.fileName }))}` : ''}</p>
</body></html>`;
}

// 簽好的合約 PDF：合約內文（標題置中、條號粗體）＋雙方簽名圖＋簽署資訊。
function signedPdfHtml(flow: SimpleFlow, savedAt: string, locale: UiLocale): string {
  const { title, body } = contractTextHtmlBody(flow, locale);
  const signature = (label: string, svg: string | undefined) => `
    <div class="signature">
      <p class="signature-label">${label}</p>
      ${svg ?? `<p>${escapeHtml(translate(locale, '（無簽名圖）'))}</p>`}
    </div>`;
  return `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8">
<style>${CONTRACT_PDF_STYLE}</style></head><body>
<h1>${title}</h1>
${body}
<div class="signatures">
  ${signature(escapeHtml(translate(locale, '第一方簽名')), flow.firstPartySignature?.svg)}
  ${signature(escapeHtml(translate(locale, '另一方簽名')), flow.secondPartySignature?.svg)}
</div>
<p class="meta">${escapeHtml(translate(locale, 'SayDeal 簽署紀錄 · 簽署時間：{time}', { time: savedAt }))}<br>
${escapeHtml(translate(locale, '簽名過程錄影另存於簽署紀錄中。'))}${flow.uploadedFile ? `<br>${escapeHtml(translate(locale, '上傳原件：{name}（原件未改寫，與本紀錄一併保存）', { name: flow.uploadedFile.fileName }))}` : ''}</p>
<p class="meta" style="text-align:center">${SIGNED_PDF_FOOTER_TEXT}</p>
</body></html>`;
}

// ---------- 共用小元件 ----------

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// 分類單選 chips（build 8）：存檔命名、改名彈窗、清單篩選共用。
// includeAll 時第一顆是「全部」（只給篩選用，不是分類值）。
function CategoryChips({
  value,
  onChange,
  includeAll = false,
  testIDPrefix,
  locale,
}: {
  value: string;
  onChange: (category: string) => void;
  includeAll?: boolean;
  testIDPrefix: string;
  locale: UiLocale;
}) {
  const options = includeAll ? ['全部', ...SIMPLE_RECORD_CATEGORIES] : [...SIMPLE_RECORD_CATEGORIES];
  return (
    <View style={styles.chipRow}>
      {options.map((category) => {
        const active = value === category;
        return (
          <Pressable
            accessibilityRole="button"
            key={category}
            onPress={() => onChange(category)}
            style={({ pressed }) => [
              styles.chip,
              active && styles.chipActive,
              pressed && styles.bigButtonPressed,
            ]}
            testID={`${testIDPrefix}-${category}`}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{i18nCategoryLabel(locale, category)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function BigButton({
  label,
  sublabel,
  onPress,
  testID,
  variant = 'primary',
  icon,
}: {
  label: string;
  sublabel?: string;
  onPress: () => void;
  testID?: string;
  variant?: 'primary' | 'secondary' | 'coral';
  icon?: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.bigButton,
        variant === 'secondary' && styles.bigButtonSecondary,
        variant === 'coral' && styles.bigButtonCoral,
        pressed && styles.bigButtonPressed,
      ]}
      testID={testID}
    >
      <View style={styles.bigButtonInner}>
        {!!icon && (
          <Ionicons
            name={icon}
            size={22}
            color={variant === 'secondary' ? GREEN : '#ffffff'}
          />
        )}
        <View style={styles.bigButtonTextWrap}>
          <Text style={[styles.bigButtonText, variant === 'secondary' && styles.bigButtonTextSecondary]}>
            {label}
          </Text>
          {!!sublabel && (
            <Text style={[styles.bigButtonSub, variant === 'secondary' && styles.bigButtonSubSecondary]}>
              {sublabel}
            </Text>
          )}
        </View>
      </View>
    </Pressable>
  );
}

// 首頁主行動卡：圖示＋標題＋副說明＋箭頭，層次明確的大卡片。
function HomeActionCard({
  icon,
  title,
  subtitle,
  onPress,
  testID,
  filled = false,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  onPress: () => void;
  testID: string;
  filled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionCard,
        filled && styles.actionCardFilled,
        pressed && styles.bigButtonPressed,
      ]}
      testID={testID}
    >
      <View style={[styles.actionIconWrap, filled && styles.actionIconWrapFilled]}>
        <Ionicons name={icon} size={26} color={filled ? '#ffffff' : GREEN} />
      </View>
      <View style={styles.actionTextWrap}>
        <Text style={[styles.actionTitle, filled && styles.actionTitleFilled]}>{title}</Text>
        <Text style={[styles.actionSub, filled && styles.actionSubFilled]}>{subtitle}</Text>
      </View>
      <Ionicons
        name="chevron-forward"
        size={22}
        color={filled ? 'rgba(255,255,255,0.75)' : MUTED}
      />
    </Pressable>
  );
}

// 首頁次要入口列：圖示＋文字＋箭頭的乾淨列表列。
function HomeListRow({
  icon,
  label,
  onPress,
  testID,
  last = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID: string;
  last?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.listRow,
        !last && styles.listRowDivider,
        pressed && styles.bigButtonPressed,
      ]}
      testID={testID}
    >
      <Ionicons name={icon} size={21} color={GREEN} />
      <Text style={styles.listRowLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={MUTED} />
    </Pressable>
  );
}

// 步驟進度：左邊步驟名、右邊第幾步，底下一條四段進度線，
// 隨時知道自己在哪一步（testID 與步數文字維持原樣）。
const TYPE_ICONS: Record<string, IconName> = {
  rental: 'home-outline',
  loan: 'cash-outline',
  sale: 'swap-horizontal-outline',
  other: 'document-text-outline',
};

function StepDots({ step, locale }: { step: number; locale: UiLocale }) {
  return (
    <View style={styles.stepHeader} testID="simple-step-dots">
      <View style={styles.stepHeaderRow}>
        <Text style={styles.stepName}>{i18nStepName(locale, step)}</Text>
        <Text style={styles.stepText} testID="simple-step-number">{translate(locale, '第 {step} 步／共 4 步', { step })}</Text>
      </View>
      <View style={styles.stepTrack}>
        {[1, 2, 3, 4].map((item) => (
          <View
            key={item}
            style={[styles.stepSegment, item <= step && styles.stepSegmentActive]}
          />
        ))}
      </View>
    </View>
  );
}

// 合約「紙」：像一份正式文件——文件小字、標題置中、雙線分隔、
// 條號層次、底部文件頁腳；紙面陰影與頁面暖底拉開層次。
function ContractPaper({ text, testID, locale }: { text: string; testID?: string; locale: UiLocale }) {
  // 外部資料（草稿／存檔紀錄）形狀壞掉時 text 可能不是字串：
  // 降級成空白紙面，不讓 .split 在 render 丟例外整頁跳錯誤頁
  // （2026-12-26 根治稽核）。
  const lines = (typeof text === 'string' ? text : '').split('\n');
  return (
    <View style={styles.paper} testID={testID}>
      <Text style={styles.paperEyebrow}>{translate(locale, '契 約 文 件')}</Text>
      <Text style={styles.paperTitle}>{lines[0] ?? ''}</Text>
      <View style={styles.paperRuleThick} />
      <View style={styles.paperRuleThin} />
      {lines.slice(1).map((line, index) => {
        if (!line.trim()) return <View key={index} style={styles.paperBlank} />;
        if (/^第.+條【/.test(line)) {
          return <Text key={index} style={styles.paperArticle}>{line}</Text>;
        }
        return <Text key={index} style={styles.paperLine}>{line}</Text>;
      })}
      <View style={styles.paperFooterRule} />
      <Text style={styles.paperFooter}>{translate(locale, 'SayDeal 簽署文件 · 簽名與錄影另存於簽署紀錄')}</Text>
    </View>
  );
}

function SignaturePad({
  label,
  confirmLabel,
  onSigned,
  onSigningChange,
  locale,
}: {
  label: string;
  confirmLabel?: string;
  onSigned: (signature: SimpleSignature) => void;
  onSigningChange?: (signing: boolean) => void;
  locale: UiLocale;
}) {
  const strokesRef = useRef<SignatureStroke[]>([]);
  const activeIndexRef = useRef<number | null>(null);
  const geometryRef = useRef<{ width: number; height: number } | null>(null);
  const sizeRef = useRef({ width: 320, height: 180 });
  const startedAtRef = useRef(Date.now());
  const [paths, setPaths] = useState<string[]>([]);
  const [hint, setHint] = useState('');

  const offset = () => Date.now() - startedAtRef.current;
  const closeStroke = useCallback(() => {
    const last = activeIndexRef.current;
    activeIndexRef.current = null;
    onSigningChange?.(false);
    if (last === null || !strokesRef.current[last]) return;
    strokesRef.current[last] = { ...strokesRef.current[last], endOffsetMs: offset() };
  }, [onSigningChange]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    // 簽名時不把手勢讓給外層捲動，整頁才不會跟著拖。
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      onSigningChange?.(true);
      const { locationX, locationY } = event.nativeEvent;
      const viewBox = geometryRef.current
        ?? normalizeSignatureGeometry(sizeRef.current.width, sizeRef.current.height);
      geometryRef.current = viewBox;
      const point = mapSignaturePointToViewBox(locationX, locationY, sizeRef.current, viewBox);
      if (!point) return;
      strokesRef.current = [...strokesRef.current, {
        path: `M ${point.x} ${point.y}`,
        startOffsetMs: offset(),
        endOffsetMs: offset(),
      }];
      activeIndexRef.current = strokesRef.current.length - 1;
      setPaths(strokesRef.current.map((stroke) => stroke.path));
    },
    onPanResponderMove: (event) => {
      const { locationX, locationY } = event.nativeEvent;
      const last = activeIndexRef.current;
      if (last === null || !strokesRef.current[last]) return;
      const point = mapSignaturePointToViewBox(
        locationX,
        locationY,
        sizeRef.current,
        geometryRef.current ?? normalizeSignatureGeometry(sizeRef.current.width, sizeRef.current.height),
      );
      if (!point) return;
      const updated = [...strokesRef.current];
      updated[last] = { ...updated[last], path: `${updated[last].path} L ${point.x} ${point.y}`, endOffsetMs: offset() };
      strokesRef.current = updated;
      setPaths(updated.map((stroke) => stroke.path));
    },
    onPanResponderRelease: () => closeStroke(),
    onPanResponderTerminate: () => closeStroke(),
  }), [closeStroke, onSigningChange]);

  const clear = () => {
    strokesRef.current = [];
    activeIndexRef.current = null;
    setPaths([]);
    setHint('');
  };

  const confirm = () => {
    const strokes = strokesRef.current;
    if (!hasMeaningfulSignature(strokes)) {
      setHint(translate(locale, '請在框裡把名字簽清楚一點，再按下面的按鈕。'));
      return;
    }
    setHint('');
    onSigned({
      svg: createSignatureSvg(strokes, sizeRef.current.width, sizeRef.current.height),
      strokes: [...strokes],
    });
  };

  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <View
        style={styles.pad}
        onLayout={(event) => {
          sizeRef.current = {
            width: event.nativeEvent.layout.width,
            height: event.nativeEvent.layout.height,
          };
        }}
        {...responder.panHandlers}
      >
        <Svg width="100%" height="100%" viewBox="0 0 320 180">
          {paths.map((path, index) => (
            <Path key={index} d={path} stroke={GREEN_DARK} strokeWidth={3.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </Svg>
        {paths.length === 0 && <Text style={styles.padHint}>{translate(locale, '在這裡用手指簽名')}</Text>}
        <View style={styles.padBaseline} />
      </View>
      {!!hint && <Text style={styles.errorText}>{hint}</Text>}
      <Pressable onPress={confirm} style={({ pressed }) => [styles.bigButton, styles.bigButtonCoral, pressed && styles.bigButtonPressed]} testID="simple-signature-done">
        <Text style={styles.bigButtonText}>{confirmLabel ?? translate(locale, '簽好了')}</Text>
      </Pressable>
      <Pressable onPress={clear} testID="simple-signature-clear">
        <Text style={styles.linkText}>{translate(locale, '清除重簽')}</Text>
      </Pressable>
    </View>
  );
}

function SavedVideoPlayer({ uri, fitHeight }: { uri: string; fitHeight?: number }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
  });
  // 面板比例跟著影片本身走（2026-12-16 晚改版）：固定高度面板＋
  // contain 會把直式影片縮成中間一條、左右大片深綠留白。改成從
  // player 的 videoTrack 讀實際尺寸，面板寬量父層、高度依比例算
  // （lib/evidence-layout），影片填滿面板寬度。新版左右並排影片與
  // 舊紀錄的上下版影片都依各自比例呈現；尺寸還沒讀到前先用
  // styles.video 的預設高度，track 就緒後自動調整。
  //
  // fitHeight（全屏預覽 Modal 專用，同日晚 Sony 回報修復）：只綁
  // 寬度的面板遇到舊上下版高比例影片，算出的高度會超過 Modal
  // 可用高度，播放器溢出容器、蓋住標題、下方透出後方頁面。給了
  // fitHeight 就改用 evidenceVideoFitSize：寬高同時設界，影片
  // 完整 aspect-fit 塞進框內（證據影片不裁切）、置中，剩餘空間
  // 由 Modal 不透明背景承接。沒給 fitHeight 的內嵌面板（紀錄
  // 詳情、完成頁）維持原本的比例面板行為不變。
  const { videoTrack } = useEvent(player, 'videoTrackChange', {
    videoTrack: player.videoTrack,
  });
  const [panelWidth, setPanelWidth] = useState(0);
  const trackSize = videoTrack
    ? { width: videoTrack.size.width, height: videoTrack.size.height }
    : null;
  const fit = fitHeight != null
    ? evidenceVideoFitSize(panelWidth, fitHeight, trackSize)
    : null;
  const panel = fitHeight == null
    ? evidenceVideoPanelSize(panelWidth, trackSize)
    : null;
  return (
    <View onLayout={(event) => setPanelWidth(event.nativeEvent.layout.width)}>
      <VideoView
        player={player}
        style={[
          styles.video,
          panel ? { height: panel.height } : null,
          fit ? { width: fit.width, height: fit.height, alignSelf: 'center' as const } : null,
        ]}
        nativeControls
        contentFit="contain"
      />
    </View>
  );
}

function SignatureImage({ svg }: { svg: string }) {
  // 簽名 svg 來自儲存資料時形狀可能壞掉：不是字串或不像 SVG
  // 就不渲染（該節留空），不讓 SvgXml 解析壞資料丟例外
  // （2026-12-26 根治稽核）。
  if (typeof svg !== 'string' || !svg.includes('<svg')) return null;
  return (
    <View style={styles.signatureBox}>
      <SvgXml xml={svg} width="100%" height="100%" />
    </View>
  );
}

// 簽好了，一眼看懂：狀態做成精緻的小徽章列——合約已簽好、雙方都簽了、
// 錄影有存好、PDF 有產生；缺的項目用低調的描邊徽章呈現。
function SavedChecklist({ record, locale }: { record: { videoUri: string | null; pdfUri?: string | null }; locale: UiLocale }) {
  const items: { ok: boolean; label: string }[] = [
    { ok: true, label: translate(locale, '合約已簽好') },
    { ok: true, label: translate(locale, '雙方都簽了') },
    { ok: !!record.videoUri, label: translate(locale, record.videoUri ? '錄影有存好' : '沒有錄影') },
    { ok: !!record.pdfUri, label: translate(locale, record.pdfUri ? '簽好的合約 PDF 已產生' : 'PDF 尚未產生') },
  ];
  return (
    <View style={styles.badgeRow}>
      {items.map((item) => (
        <View key={item.label} style={[styles.badge, !item.ok && styles.badgeMuted]}>
          <Ionicons
            name={item.ok ? 'checkmark-circle' : 'alert-circle-outline'}
            size={15}
            color={item.ok ? GREEN : MUTED}
          />
          <Text style={[styles.badgeText, !item.ok && styles.badgeTextMuted]}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}


// 勾選確認：大卡片、大圓圈，勾好變綠底白勾；全部勾完自動下一步，
// 不用再多按一個「下一步」按鈕（步驟簡化）。
function ConsentChecks({
  title,
  checks,
  values,
  testIdPrefix,
  onToggle,
  locale,
}: {
  title: string;
  checks: readonly Readonly<{ id: string; label: string }>[];
  values: readonly boolean[];
  testIdPrefix: string;
  onToggle: (index: number) => void;
  locale: UiLocale;
}) {
  // values 來自 flow 的勾選陣列：形狀壞掉（不是陣列）時當全部
  // 未勾，不讓 .filter 在 render 丟例外（2026-12-26 根治稽核）。
  const safeValues = Array.isArray(values) ? values : [];
  const doneCount = safeValues.filter(Boolean).length;
  return (
    <View style={styles.consentCard} testID={`${testIdPrefix}-card`}>
      <View style={styles.consentHeader}>
        <View style={styles.consentBadge}>
          <Text style={styles.consentBadgeText}>✓</Text>
        </View>
        <View style={styles.consentHeaderText}>
          <Text style={styles.consentTitle}>{title}</Text>
          <Text style={styles.microcopy}>{translate(locale, '已勾 {done}／{total}，全部勾完自動下一步', { done: doneCount, total: checks.length })}</Text>
        </View>
      </View>
      {checks.map((check, index) => {
        const active = safeValues[index];
        return (
          <Pressable
            key={check.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: active }}
            onPress={() => onToggle(index)}
            style={({ pressed }) => [
              styles.checkRow,
              active && styles.checkRowActive,
              pressed && styles.bigButtonPressed,
            ]}
            testID={`${testIdPrefix}-${check.id}`}
          >
            <View style={[styles.checkCircle, active && styles.checkCircleActive]}>
              <Text style={[styles.checkMark, active && styles.checkMarkActive]}>
                {active ? '✓' : ''}
              </Text>
            </View>
            <View style={styles.checkTextWrap}>
              <Text style={styles.checkLabel}>{i18nCheckLabel(locale, check.id) || check.label}</Text>
              {!!i18nCheckSublabel(locale, check.id) && (
                <Text style={styles.checkSub}>{i18nCheckSublabel(locale, check.id)}</Text>
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// 簽好後的檔案清單：主要入口（簽好的 PDF、簽名證據影片、上傳原件）
// 一眼可見；多張照片原件在 lib 已收成一個「上傳原件（共 N 張）」
// 入口，這裡點開後在卡片內展開逐頁列（每頁各自可打開／分享）；
// 原始錄影（臉部原片、螢幕錄影原片）收進預設摺疊的
// 「原始錄影檔案」區，展開後一樣可打開／分享，檔案照常保存。
export type SimplePreviewFile = { uri: string; label: string; kind: string };

function RecordFiles({
  record,
  onOpenFile,
  onShareFile,
  onExportRecord,
  locale,
}: {
  record: SimpleSavedRecord;
  onOpenFile: (file: SimplePreviewFile) => void;
  onShareFile: (uri: string, label: string) => void;
  onExportRecord: (record: SimpleSavedRecord) => void;
  locale: UiLocale;
}) {
  const [rawOpen, setRawOpen] = useState(false);
  const [originalsOpen, setOriginalsOpen] = useState(false);
  const files = simpleRecordFiles(record);
  const mainFiles = files.filter((file) => !file.raw);
  const rawFiles = files.filter((file) => file.raw);
  // 證據優先的呈現：證據影片用深色大卡排第一、簽好的 PDF 次之、原件在後
  //（只調顯示順序與卡片層次，檔案本身與 lib 的分類、raw 摺疊規則不動）。
  const FILE_ORDER: Record<string, number> = {
    'evidence-video': 0,
    'signed-pdf': 1,
    original: 2,
  };
  const orderedMainFiles = [...mainFiles].sort(
    (a, b) => (FILE_ORDER[a.id] ?? 3) - (FILE_ORDER[b.id] ?? 3),
  );
  const renderFile = (file: (typeof files)[number]) => {
    const featured = file.id === 'evidence-video';
    // 多張照片原件的群組入口：卡片本身只負責展開／收合，展開後
    // 逐頁各有自己的打開／分享（功能不減，只是收納）。群組卡不放
    // 「分享」鈕——它若只分享第一頁會誤導，分享一律逐頁進行。
    const pages = file.pages;
    const texts = i18nRecordFileTexts(locale, file);
    if (pages && pages.length > 1) {
      return (
        <View key={file.id} style={styles.fileCard}>
          <View style={styles.fileCardHeader}>
            <Ionicons name="document-attach-outline" size={20} color={GREEN} />
            <Text style={styles.fileLabel}>{texts.label}</Text>
          </View>
          {!!texts.detail && <Text style={styles.microcopy}>{texts.detail}</Text>}
          <BigButton
            label={originalsOpen ? translate(locale, '收合') : translate(locale, '打開')}
            onPress={() => setOriginalsOpen((current) => !current)}
            testID="simple-open-original"
            variant="secondary"
          />
          {originalsOpen && pages.map((page, index) => (
            <View key={page.id} style={styles.filePageRow}>
              <Text style={styles.fileLabel}>
                {i18nRecordFilePageLabel(locale, index, pages.length)}
              </Text>
              {!!page.detail && <Text style={styles.microcopy}>{page.detail}</Text>}
              <View style={styles.row}>
                <View style={styles.rowHalf}>
                  <BigButton
                    label={translate(locale, '打開')}
                    onPress={() => onOpenFile({
                      uri: page.uri,
                      label: i18nRecordFilePageLabel(locale, index, pages.length),
                      kind: page.kind,
                    })}
                    testID={`simple-open-${page.id}`}
                    variant="secondary"
                  />
                </View>
                <View style={styles.rowHalf}>
                  <BigButton
                    label={translate(locale, '分享')}
                    onPress={() => onShareFile(page.uri, i18nRecordFilePageLabel(locale, index, pages.length))}
                    testID={`simple-share-${page.id}`}
                    variant="secondary"
                  />
                </View>
              </View>
            </View>
          ))}
        </View>
      );
    }
    return (
      <View key={file.id} style={[styles.fileCard, featured && styles.fileCardFeatured]}>
        <View style={styles.fileCardHeader}>
          <Ionicons
            name={file.kind === 'video' ? 'videocam-outline' : file.kind === 'pdf' ? 'document-text-outline' : 'document-attach-outline'}
            size={20}
            color={featured ? '#ffffff' : GREEN}
          />
          <Text style={[styles.fileLabel, featured && styles.fileLabelFeatured]}>{texts.label}</Text>
        </View>
        {!!texts.detail && (
          <Text style={[styles.microcopy, featured && styles.fileDetailFeatured]}>{texts.detail}</Text>
        )}
        <View style={styles.row}>
          {file.previewable && (
            <View style={styles.rowHalf}>
              <BigButton
                label={translate(locale, '打開')}
                onPress={() => onOpenFile({ uri: file.uri, label: texts.label, kind: file.kind })}
                testID={`simple-open-${file.id}`}
                variant={featured ? 'secondary' : file.id === 'signed-pdf' ? 'primary' : 'secondary'}
              />
            </View>
          )}
          <View style={styles.rowHalf}>
            <BigButton
              label={translate(locale, '分享')}
              onPress={() => onShareFile(file.uri, texts.label)}
              testID={`simple-share-${file.id}`}
              variant="secondary"
            />
          </View>
        </View>
      </View>
    );
  };
  return (
    <View testID="simple-record-files">
      <Text style={styles.sectionTitle}>{translate(locale, '簽好的檔案')}</Text>
      {files.length === 0 && <Text style={styles.body}>{translate(locale, '目前沒有檔案。')}</Text>}
      {files.length > 0 && (
        <View style={styles.stack}>
          <BigButton
            label={translate(locale, '匯出全部檔案')}
            onPress={() => onExportRecord(record)}
            testID="simple-export-record"
          />
          <Text style={styles.microcopy}>
            {translate(locale, '把這筆紀錄的合約 PDF 和全部影片打包成一個 ZIP 檔，按一下就能存到「檔案」、Dropbox、Google Drive，或傳給對方留存。')}
          </Text>
        </View>
      )}
      {orderedMainFiles.map(renderFile)}
      {rawFiles.length > 0 && (
        <View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setRawOpen((current) => !current)}
            testID="simple-raw-files-toggle"
          >
            <Text style={styles.linkText}>
              {rawOpen ? translate(locale, '▾ 原始錄影檔案（收合）') : translate(locale, '▸ 原始錄影檔案（展開）')}
            </Text>
          </Pressable>
          {rawOpen && rawFiles.map(renderFile)}
        </View>
      )}
    </View>
  );
}

// App 內預覽：PDF 逐頁看、影片直接播、照片放大看，不用先分享出去。
function FilePreviewModal({
  file,
  onClose,
  onShareFile,
  locale,
}: {
  file: SimplePreviewFile | null;
  onClose: () => void;
  onShareFile: (uri: string, label: string) => void;
  locale: UiLocale;
}) {
  const insets = useSafeAreaInsets();
  // 預覽區的可用高度：量到後傳給影片播放器做有界 fit，舊上下版
  // 高比例影片才不會溢出 Modal（修復前播放器比畫面還高，蓋住
  // 標題、下方透出被變暗的後方頁面）。量到之前先不給界線，播放
  // 器用預設高度，量到後自動調整。
  const [previewBodyHeight, setPreviewBodyHeight] = useState(0);
  if (!file) return null;
  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent={false} visible>
      <View style={[styles.previewPage, { paddingTop: insets.top + 24 }]} testID="simple-file-preview">
        <Text style={styles.previewTitle}>{file.label}</Text>
        <View
          style={styles.previewBody}
          onLayout={(event) => setPreviewBodyHeight(event.nativeEvent.layout.height)}
        >
          {file.kind === 'video' && (
            <SavedVideoPlayer
              uri={file.uri}
              fitHeight={previewBodyHeight > 0 ? previewBodyHeight : undefined}
            />
          )}
          {file.kind === 'photo' && (
            <Image source={{ uri: file.uri }} style={styles.previewImage} resizeMode="contain" />
          )}
          {file.kind === 'pdf' && (
            <WebView
              allowFileAccess
              originWhitelist={['*']}
              source={{ uri: file.uri }}
              style={styles.previewWeb}
            />
          )}
        </View>
        <View style={styles.row}>
          <View style={styles.rowHalf}>
            <BigButton label={translate(locale, '分享')} onPress={() => onShareFile(file.uri, file.label)} testID="simple-preview-share" variant="secondary" />
          </View>
          <View style={styles.rowHalf}>
            <BigButton label={translate(locale, '關閉')} onPress={onClose} testID="simple-preview-close" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// 立約日期選擇器的單欄（年／月／日）：點選即選中，捲動列表。
function DateColumn({
  title,
  values,
  selected,
  format,
  onSelect,
}: {
  title: string;
  values: number[];
  selected: number;
  format: (value: number) => string;
  onSelect: (value: number) => void;
}) {
  return (
    <View style={styles.dateColumn}>
      <Text style={styles.dateColumnTitle}>{title}</Text>
      <ScrollView style={styles.dateColumnScroll} nestedScrollEnabled>
        {values.map((value) => {
          const active = value === selected;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              onPress={() => onSelect(value)}
              style={[styles.dateOption, active && styles.dateOptionActive]}
            >
              <Text style={[styles.dateOptionText, active && styles.dateOptionTextActive]}>
                {format(value)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export function SimpleSigningFlow() {
  // 畫面標題要避開狀態列：每個畫面的捲動內容上方都補 safe-area inset。
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<HomeScreen>('home');
  const [flow, setFlow] = useState<SimpleFlow>(() => createSimpleFlow());
  const [drafts, setDrafts] = useState<SimpleFlow[]>([]);
  // 清單狀態只放輕量索引條目（名稱／分類／時間／封存），
  // 完整紀錄（合約全文、筆跡、版本）打開一筆才讀一筆。
  const [saved, setSaved] = useState<readonly SavedRecordIndexEntry[]>([]);
  const [viewing, setViewing] = useState<SimpleSavedRecord | null>(null);
  const [previewFile, setPreviewFile] = useState<SimplePreviewFile | null>(null);
  const [message, setMessage] = useState('');
  const [editingText, setEditingText] = useState(false);
  const [padSigning, setPadSigning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  // 錄影階段：idle 還沒錄、recording 錄影中、stopping 正在存影片。
  // 按下停止立刻切 stopping 顯示回饋，不再按了像沒反應。
  const [recordPhase, setRecordPhase] = useState<'idle' | 'recording' | 'stopping'>('idle');
  const recordPhaseRef = useRef(recordPhase);
  recordPhaseRef.current = recordPhase;
  const discardRecordingRef = useRef(false);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  // 存檔完成後 done 頁要用 saveRecord 回傳的真實紀錄（證據影片、螢幕錄影
  // 都在裡面），不能再用 flow 現場拼一份（以前 compositeVideoUri 被寫死 null）。
  const [lastSavedRecord, setLastSavedRecord] = useState<SimpleSavedRecord | null>(null);
  // 雙錄：螢幕錄影（ReplayKit）停止後的結果與臉部錄影啟動時間（wall-clock
  // 毫秒），存檔時用來對齊合成；螢幕錄影失敗就留 null，退回筆跡回放合成。
  const screenRecordingRef = useRef<{
    outputUri: string; startEpochMs: number;
  } | null>(null);
  const faceStartEpochRef = useRef(0);
  // flow 的即時鏡像：非同步處理（上傳擷取、PDF 重新生成）要拿當下流程
  // 計算下一步，不能等 setState 的 updater 才知道結果。
  const flowRef = useRef(flow);
  flowRef.current = flow;
  // 目前版本 PDF 是依哪一份文字生成的（flow.id → contractText）：
  // 文字已改而 PDF 還沒跟上時，開啟 PDF 前先重新生成，永遠不開舊版。
  const previewTextRef = useRef(new Map<string, string>());
  // PDF 文字擷取：第一段走原生 PDFKit（pdfExtractNativeBusy），
  // 第二道才是背景 WebView 元件（掛載一份 job）。兩段結果都用
  // Promise 收回；逾時或擷取器錯誤都走 reject，呼叫端改走
  // 掃描型原件存證，不會卡住上傳。
  const [pdfExtractJob, setPdfExtractJob] = useState<{
    base64: string; version: string; mode: 'embedded' | 'full';
  } | null>(null);
  // 原生段（PDFKit）進行中：沒有 WebView job，但狀態卡與取消按鈕
  // 一樣要出現（至少顯示已等待秒數），使用者隨時能取消離開。
  const [pdfExtractNativeBusy, setPdfExtractNativeBusy] = useState(false);
  // 擷取進行中的即時狀態：逐頁進度（WebView 回報）與已等待秒數，
  // 讓等候畫面是活的，使用者隨時能按「取消擷取」離開，不被困住。
  const [pdfExtractProgress, setPdfExtractProgress] = useState<{ page: number; total: number } | null>(null);
  const [pdfExtractElapsed, setPdfExtractElapsed] = useState(0);
  const pdfExtractResolverRef = useRef<{
    resolve: (pages: string[]) => void; reject: (error: Error) => void;
  } | null>(null);
  const pdfExtractTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pdfExtractAttemptSeqRef = useRef(0);
  // 照片 OCR（原生 Vision，逐張辨識）：進行中狀態、逐張進度與已等待
  // 秒數比照 PDF 擷取的狀態卡；取消靠旗標在每張之間收尾，原生呼叫
  // 本身不能中途取消，晚到的結果以序號守門丟棄，不污染下一次上傳。
  const [photoOcrBusy, setPhotoOcrBusy] = useState(false);
  const [photoOcrProgress, setPhotoOcrProgress] = useState<{ page: number; total: number } | null>(null);
  const [photoOcrElapsed, setPhotoOcrElapsed] = useState(0);
  const photoOcrSeqRef = useRef(0);
  const photoOcrCancelledRef = useRef(false);
  useEffect(() => {
    if (!photoOcrBusy) return;
    setPhotoOcrElapsed(0);
    const timer = setInterval(() => setPhotoOcrElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [photoOcrBusy]);

  const cancelPhotoOcr = () => {
    photoOcrCancelledRef.current = true;
  };

  // 已等待秒數以「整段擷取工作」為單位（原生段＋WebView 段合計），
  // 不隨每一段嘗試歸零，使用者看到的才是他總共等了多久。
  const pdfExtractActive = pdfExtractJob !== null || pdfExtractNativeBusy;
  useEffect(() => {
    if (!pdfExtractActive) return;
    setPdfExtractElapsed(0);
    const timer = setInterval(() => setPdfExtractElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [pdfExtractActive]);
  // 立約日期選擇器（年/月/日三欄 Modal，無 datetimepicker 相依）。
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  // 刪除防呆：左滑按「刪除」只先記下目標並跳確認框，按下「確認刪除」
  // 才真的刪（存檔紀錄與草稿共用同一個確認框狀態）。
  const [deleteConfirm, setDeleteConfirm] = useState<{
    kind: 'record' | 'draft';
    id: string;
    heading: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
  } | null>(null);
  const [dateDraft, setDateDraft] = useState<{ year: number; month: number; day: number }>({
    year: 2026, month: 1, day: 1,
  });
  // 紀錄命名與分類（build 8）：存檔步的分類／名稱草稿（進到存檔步時
  // 依 flow 初始化一次）、清單分類篩選、改名彈窗的目標與草稿。
  const [saveCategory, setSaveCategory] = useState<string | null>(null);
  const [saveTitle, setSaveTitle] = useState('');
  const saveInitFlowRef = useRef<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('全部');
  const [renameTarget, setRenameTarget] = useState<SimpleSavedRecord | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [renameCategory, setRenameCategory] = useState('其他');

  // ---------- build 9：多語／市場／解鎖 ----------
  // 設定（語言、市場、文件語言的手動覆寫）存 AsyncStorage；沒覆寫
  // 時依裝置語系推斷。uiLocale／market／ocrLanguage 都是衍生值，
  // 畫面只讀衍生值，改設定只動 settings 一處。
  const [settings, setSettings] = useState<SayDealSettings>(DEFAULT_SETTINGS);
  const deviceTag = useMemo(deviceLocaleTag, []);
  const uiLocale = resolveUiLocale({ override: settings.uiLocaleOverride, deviceLocale: deviceTag });
  const market = resolveMarket({ override: settings.marketOverride, uiLocale, deviceLocale: deviceTag });
  const ocrLanguage = resolveOcrLanguage({ override: settings.ocrLanguageOverride, marketId: market });
  const idMode = idNumberValidationMode(market);
  const localeTag = uiLocale === 'zh-TW' ? 'zh-TW' : uiLocale === 'ja' ? 'ja-JP' : 'en-US';
  const tr = useCallback(
    (source: string, params?: Record<string, string | number>) => translate(uiLocale, source, params),
    [uiLocale],
  );
  const updateSettings = useCallback((next: SayDealSettings) => {
    setSettings(next);
    void AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }, []);
  useEffect(() => {
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(SETTINGS_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<SayDealSettings>;
        setSettings({
          uiLocaleOverride: parsed.uiLocaleOverride ?? null,
          marketOverride: parsed.marketOverride ?? null,
          ocrLanguageOverride: parsed.ocrLanguageOverride ?? null,
        });
      } catch {
        // 設定壞掉就用預設，不擋 App。
      }
    })();
  }, []);

  // 解鎖狀態（lib/unlock.mjs）：免費 3 次的帳本＋購買狀態機。
  // unlockRef 是非同步流程（購買、存檔記帳）讀寫的即時鏡像。
  const [unlockState, setUnlockState] = useState<UnlockState>(
    () => applyValidationBuildUnlock(parseUnlockState(null), APP_BUNDLE_ID),
  );
  const unlockRef = useRef(unlockState);
  const [unlockProduct, setUnlockProduct] = useState<UnlockProductInfo | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const dispatchUnlock = useCallback((event: UnlockEvent) => {
    const next = reduceUnlockEvent(unlockRef.current, event);
    unlockRef.current = next;
    setUnlockState(next);
    void AsyncStorage.setItem(UNLOCK_STORAGE_KEY, serializeUnlockState(next));
  }, []);
  useEffect(() => {
    void (async () => {
      const raw = await AsyncStorage.getItem(UNLOCK_STORAGE_KEY);
      const loaded = applyValidationBuildUnlock(parseUnlockState(raw), APP_BUNDLE_ID);
      unlockRef.current = loaded;
      setUnlockState(loaded);
      // 開機對帳（best-effort）：商店說買過就自動解鎖（換機／重裝
      // 恢復），順便把商店的在地化價格拿回來顯示；商店不可用就靜默。
      const adapter = getStoreAdapter();
      if (!adapter.isAvailable()) return;
      const owned = await adapter.ownsUnlock();
      if (owned) {
        dispatchUnlock({ type: 'entitlement-synced', owned: true, at: new Date().toISOString() });
      }
      const product = await adapter.fetchUnlockProduct();
      if (product) setUnlockProduct(product);
    })();
  }, [dispatchUnlock]);

  // 開始新簽署前的解鎖守門：第 4 次起先跳解鎖牆，不直接擋死。
  const ensureCanStartSigning = useCallback(() => {
    if (canStartSigning(unlockRef.current).allowed) return true;
    setPaywallOpen(true);
    return false;
  }, []);

  const unlockPriceLabel = unlockProduct?.displayPrice ?? 'NT$690';
  const buyUnlock = useCallback(async () => {
    const adapter = getStoreAdapter();
    if (!adapter.isAvailable()) {
      setMessage(tr('這台裝置目前無法購買（商店功能不可用）。'));
      return;
    }
    dispatchUnlock({ type: 'purchase-started' });
    const outcome = await adapter.purchaseUnlock();
    if (outcome.status === 'purchased') {
      dispatchUnlock({ type: 'purchase-succeeded', at: new Date().toISOString() });
      setPaywallOpen(false);
      setMessage('');
    } else if (outcome.status === 'cancelled') {
      dispatchUnlock({ type: 'purchase-cancelled' });
      setMessage(tr('購買已取消。'));
    } else if (outcome.status === 'unavailable') {
      dispatchUnlock({ type: 'purchase-failed' });
      setMessage(tr('這台裝置目前無法購買（商店功能不可用）。'));
    } else {
      dispatchUnlock({ type: 'purchase-failed' });
      setMessage(tr('購買沒有完成，請再試一次。'));
    }
  }, [dispatchUnlock, tr]);

  const restoreUnlock = useCallback(async () => {
    const adapter = getStoreAdapter();
    if (!adapter.isAvailable()) {
      setMessage(tr('這台裝置目前無法購買（商店功能不可用）。'));
      return;
    }
    dispatchUnlock({ type: 'restore-started' });
    const outcome = await adapter.restoreUnlock();
    if (outcome.status === 'restored') {
      dispatchUnlock({ type: 'restore-completed', found: true, at: new Date().toISOString() });
      setPaywallOpen(false);
      setMessage(tr('已恢復購買，完整版已解鎖。'));
    } else if (outcome.status === 'not-found') {
      dispatchUnlock({ type: 'restore-completed', found: false });
      setMessage(tr('找不到之前的購買紀錄。'));
    } else if (outcome.status === 'unavailable') {
      dispatchUnlock({ type: 'restore-failed' });
      setMessage(tr('這台裝置目前無法購買（商店功能不可用）。'));
    } else {
      dispatchUnlock({ type: 'restore-failed' });
      setMessage(tr('購買沒有完成，請再試一次。'));
    }
  }, [dispatchUnlock, tr]);

  // 進到存檔步：分類依範本帶入、名稱帶預設組成，讓使用者改或直接
  // 沿用。同一個 flow 只初始化一次（回上一步再回來不覆寫已打的字）。
  useEffect(() => {
    if (flow.step !== 'save') return;
    if (saveInitFlowRef.current === flow.id) return;
    saveInitFlowRef.current = flow.id;
    setSaveCategory(simpleRecordCategoryForTemplate(flow.templateId));
    setSaveTitle(simpleDefaultRecordTitle(flow));
  }, [flow]);

  // 另一方看合約：滑到最底的偵測。合約太短一頁看得完也算看完。
  const readViewportHeightRef = useRef(0);
  const readContentHeightRef = useRef(0);
  const maybeMarkRead = useCallback(() => {
    setFlow((current) => {
      if (current.secondPartyReadContract) return current;
      if (readContentHeightRef.current > 0
        && readViewportHeightRef.current > 0
        && readContentHeightRef.current <= readViewportHeightRef.current + 20) {
        return markSecondPartyReadContract(current);
      }
      return current;
    });
  }, []);
  const handleSecondReadScroll = useCallback((event: {
    nativeEvent: {
      layoutMeasurement: { height: number };
      contentOffset: { y: number };
      contentSize: { height: number };
    };
  }) => {
    const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
    readViewportHeightRef.current = layoutMeasurement.height;
    readContentHeightRef.current = contentSize.height;
    if (contentOffset.y + layoutMeasurement.height >= contentSize.height - 20) {
      setFlow((current) => (
        current.secondPartyReadContract ? current : markSecondPartyReadContract(current)
      ));
    }
  }, []);

  const loadLists = useCallback(async () => {
    const draftJsons = await readJsonList(DRAFTS_KEY);
    const parsedDrafts: SimpleFlow[] = [];
    for (const json of draftJsons) {
      try {
        parsedDrafts.push(fromSimpleFlowDraft(json));
      } catch {
        // 壞掉的草稿跳過，不擋住首頁。
      }
    }
    setDrafts(parsedDrafts);
    // 存檔清單只讀輕量索引（第一次會先把舊大包遷移成一筆一筆存，
    // 遷移失敗退回舊大包運作，紀錄不丟）。完整紀錄打開時才逐筆讀。
    try {
      const { entries } = await savedStorage.loadIndex();
      setSaved(entries);
    } catch {
      // 索引讀不到就保留目前清單，不擋首頁。
    }
  }, []);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  // 沒簽完的草稿自動存著（recording 一律不存，見 lib 說明）。
  useEffect(() => {
    if (!flow.templateId || flow.status !== 'draft') return;
    void (async () => {
      const current = await readJsonList(DRAFTS_KEY);
      const others = current.filter((json) => {
        try {
          return fromSimpleFlowDraft(json).id !== flow.id;
        } catch {
          return false;
        }
      });
      await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify([...others, toSimpleFlowDraft(flow)]));
    })();
  }, [flow]);

  // 離開畫面時停掉錄影與計時，不留背景錄影。
  useEffect(() => () => {
    if (stopTimeoutRef.current) clearTimeout(stopTimeoutRef.current);
    try {
      cameraRef.current?.stopRecording();
    } catch {
      // 相機可能已經停了。
    }
    void stopScreenRecordingFile();
  }, []);

  const openPreview = (file: SimplePreviewFile) => setPreviewFile(file);

  const goHome = () => {
    setMessage('');
    setScreen('home');
    void loadLists();
  };

  const startNew = () => {
    if (!ensureCanStartSigning()) return;
    setFlow(createSimpleFlow());
    setEditingText(false);
    setMessage('');
    setRecordPhase('idle');
    setScreen('flow');
  };

  const resumeDraft = (draft: SimpleFlow) => {
    setFlow(draft);
    setEditingText(false);
    setMessage('');
    setRecordPhase('idle');
    setScreen('flow');
  };

  const deleteDraft = async (id: string) => {
    const current = await readJsonList(DRAFTS_KEY);
    const kept = current.filter((json) => {
      try {
        return fromSimpleFlowDraft(json).id !== id;
      } catch {
        return false;
      }
    });
    await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(kept));
    await loadLists();
  };

  // 存檔紀錄的封存／還原／改名只讀寫目標那一筆＋輕量索引
  // （lib/saved-record-storage.mjs），不再全量讀寫全部紀錄。
  // 存的是相對路徑版紀錄，路徑不經解析、不會寫壞；
  // updater 回 null 表示把這一筆移除。
  const updateSavedRecord = async (
    id: string,
    updater: (record: SimpleSavedRecord) => SimpleSavedRecord | null,
  ) => {
    const entries = await savedStorage.updateRecord(id, updater);
    setSaved(entries);
  };

  const archiveRecord = (id: string) => {
    void updateSavedRecord(id, (record) => setSimpleRecordArchived(record, true))
      .catch(() => setMessage(tr('這份紀錄現在打不開，請再試一次。')));
  };

  const unarchiveRecord = (id: string) => {
    void updateSavedRecord(id, (record) => setSimpleRecordArchived(record, false))
      .catch(() => setMessage(tr('這份紀錄現在打不開，請再試一次。')));
  };

  // 打開一筆存檔：這時才讀那一筆完整紀錄。紀錄裡的檔案路徑存的是
  // 相對路徑（舊紀錄是含舊 container UUID 的絕對路徑），一律用現在的
  // documentDirectory 重新組裝才打得開。
  const openSavedRecord = async (entry: SavedRecordIndexEntry) => {
    try {
      const record = await savedStorage.loadRecord(entry.storageKey);
      if (!record) {
        setMessage(tr('這份紀錄現在打不開，請再試一次。'));
        return;
      }
      setViewing(normalizeSimpleSavedRecord(resolveSimpleRecordFiles(record, FileSystem.documentDirectory)));
      setMessage('');
      setScreen('view-saved');
    } catch {
      setMessage(tr('這份紀錄現在打不開，請再試一次。'));
    }
  };

  // Screenshot mode (only active with EXPO_PUBLIC_SCREENSHOT_MODE=1):
  // seeds sample records through the savedStorage instance above and routes
  // saydeal://shots/<scene> to this component's real screens. The hook is
  // inert when the env flag is absent, so production behaviour is unchanged.
  useScreenshotMode(savedStorage, {
    loadLists,
    updateSettings,
    showHome: () => {
      setPaywallOpen(false);
      setViewing(null);
      setMessage('');
      setScreen('home');
      void loadLists();
    },
    showSaved: () => {
      setPaywallOpen(false);
      setViewing(null);
      setMessage('');
      setScreen('saved');
      void loadLists();
    },
    openRecord: openSavedRecord,
    showForm: (nextFlow) => {
      setPaywallOpen(false);
      setViewing(null);
      setFlow(nextFlow);
      setEditingText(false);
      setMessage('');
      setRecordPhase('idle');
      setScreen('flow');
    },
    showPaywall: (nextUnlockState) => {
      unlockRef.current = nextUnlockState;
      setUnlockState(nextUnlockState);
      void AsyncStorage.setItem(
        UNLOCK_STORAGE_KEY,
        serializeUnlockState(nextUnlockState),
      );
      setViewing(null);
      setMessage('');
      setScreen('home');
      setPaywallOpen(true);
    },
    showError: (message) => setMessage(message),
  });

  // 重新命名／改分類（build 8）：打開詳情頁的編輯彈窗，存檔只動
  // AsyncStorage 裡那一筆的 title／category（走 updateSavedRecord
  // 同一個模式，存的是相對路徑版紀錄，路徑不經解析、不會寫壞），
  // 原件檔案與其他欄位一律不碰；畫面上的 viewing 同步換新。
  const openRename = (record: SimpleSavedRecord) => {
    setRenameTarget(record);
    setRenameTitle(simpleRecordDisplayTitle(record));
    setRenameCategory(simpleRecordCategory(record));
  };

  const confirmRename = async () => {
    const target = renameTarget;
    if (!target) return;
    const changes = { title: renameTitle, category: renameCategory };
    setRenameTarget(null);
    try {
      await updateSavedRecord(target.id, (record) => renameSimpleRecord(record, changes));
    } catch {
      setMessage(tr('這份紀錄現在打不開，請再試一次。'));
      return;
    }
    setViewing((current) => (current && current.id === target.id
      ? renameSimpleRecord(current, changes)
      : current));
    setMessage(tr('名稱和分類改好了。'));
  };

  // 確認刪除紀錄：先讀出完整紀錄拿到檔案清單，把紀錄本身從儲存
  // 移除（索引＋該筆），再刪它的檔案（簽署 PDF、證據影片、上傳
  // 原件與原始錄影）。儲存移除失敗就停手，檔案與紀錄都原樣保留
  // 可重試；單一檔案刪失敗不擋（例如檔案本來就不存在）。
  const deleteRecordNow = async (entry: SavedRecordIndexEntry) => {
    try {
      const records = await savedStorage.loadRecordsById(entry.id);
      const resolved = records.map((record) => (
        resolveSimpleRecordFiles(record, FileSystem.documentDirectory)
      ));
      const entries = await savedStorage.removeById(entry.id);
      setSaved(entries);
      for (const record of resolved) {
        for (const file of simpleRecordFiles(record)) {
          // 群組入口（多張照片原件）的每一頁都要刪：只刪入口的 uri
          // 會漏掉第 2 頁以後，檔案會殘留在裝置上。
          const uris = file.pages ? file.pages.map((page) => page.uri) : [file.uri];
          for (const uri of uris) {
            if (!uri) continue;
            try {
              await FileSystem.deleteAsync(uri, { idempotent: true });
            } catch {
              // 檔案不在了就算了，紀錄已經移除。
            }
          }
        }
      }
    } catch {
      setMessage(tr('這份紀錄現在打不開，請再試一次。'));
    }
  };

  const requestDeleteRecord = (entry: SavedRecordIndexEntry) => {
    setDeleteConfirm({
      kind: 'record',
      id: entry.id,
      heading: tr('確定要刪除這份合約？'),
      message: i18nDeleteRecordMessage(uiLocale, {
        title: entry.displayTitle,
        dateLabel: entry.savedAt ? rocDateLabel(entry.savedAt.slice(0, 10), uiLocale) : null,
      }),
      confirmLabel: tr('確認刪除'),
      cancelLabel: tr('先不要'),
    });
  };

  const requestDeleteDraft = (draft: SimpleFlow) => {
    const confirmation = simpleDraftDeleteConfirmation(draft);
    setDeleteConfirm({
      kind: 'draft',
      id: draft.id,
      heading: tr(confirmation.heading),
      message: i18nDeleteDraftMessage(uiLocale, {
        title: (draft.uploadedFile?.fileName
          ?? (draft.templateId ? i18nTypeSubtitle(uiLocale, draft.templateId) : ''))
          || tr('這份合約'),
      }),
      confirmLabel: tr(confirmation.confirmLabel),
      cancelLabel: tr(confirmation.cancelLabel),
    });
  };

  const confirmDelete = () => {
    const target = deleteConfirm;
    setDeleteConfirm(null);
    if (!target) return;
    if (target.kind === 'draft') {
      void deleteDraft(target.id);
      return;
    }
    const entry = saved.find((item) => item.id === target.id);
    if (entry) void deleteRecordNow(entry);
  };

  const advance = (updater: (current: SimpleFlow) => SimpleFlow) => {
    // 先在 setFlow 外把下一步算完，成功才 setFlow（2026-12-26 根治
    // 稽核）：React 的 state updater 例外不會在 setFlow 當下丟出，
    // 會被延後到 render 階段重丟、直達全域 ErrorBoundary，整頁跳
    // 錯誤頁——包在 setFlow 外面的 try/catch 攔不到。lib 的驗證
    // throw（還沒簽名、還沒勾完）本來就該變成畫面上的白話訊息，
    // 改成先算先攔，throw 就停在原步顯示訊息，絕不整頁崩。
    // 算的基準用 flowRef（advanceFromFill 既有慣例），與最後一次
    // render 的 flow 一致。
    let next: SimpleFlow;
    try {
      next = updater(flowRef.current);
    } catch (error) {
      setMessage(resolveUserErrorMessage('signing-advance', error, tr('這一步還不能走。')));
      return;
    }
    setFlow(next);
    setMessage('');
  };

  // 立約日期選擇器按「確定」：組回 YYYY-MM-DD 交給 lib 驗證與重建內文。
  const confirmContractDate = () => {
    const daysInMonth = new Date(dateDraft.year, dateDraft.month, 0).getDate();
    const day = Math.min(dateDraft.day, daysInMonth);
    const value = `${dateDraft.year}-${String(dateDraft.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    try {
      // 同 advance：先算完才 setFlow，updater 內的 throw 攔不到
      // （會變成 render 例外整頁跳錯誤頁，2026-12-26 根治稽核）。
      setFlow(setSimpleContractDate(flowRef.current, value));
      setMessage('');
    } catch (error) {
      setMessage(resolveUserErrorMessage('contract-date', error, tr('日期不對，請再選一次。')));
    }
    setDatePickerOpen(false);
  };

  // 勾選簡化：全部勾完自動下一步，不再多按「下一步」。
  const toggleFirstCheck = (index: number) => advance((current) => {
    const next = toggleFirstPartyCheck(current, index);
    return next.firstPartyChecks.every(Boolean) ? advanceSimpleFlow(next) : next;
  });
  const toggleSecondCheck = (index: number) => advance((current) => {
    const next = toggleSecondPartyCheck(current, index);
    return next.secondPartyChecks.every(Boolean) ? advanceSimpleFlow(next) : next;
  });

  // ---------- 上傳／拍照合約 ----------
  const beginUploadedFlow = (upload: Parameters<typeof startUploadedContract>[1]): SimpleFlow => {
    const next = startUploadedContract(
      flowRef.current.templateId ? createSimpleFlow() : flowRef.current,
      upload,
    );
    setFlow(next);
    // 一律先唯讀呈現，不自動跳編輯框與鍵盤；
    // 要改文字，使用者自己按「編輯合約文字」。
    setEditingText(false);
    setMessage('');
    setRecordPhase('idle');
    setScreen('flow');
    return next;
  };

  const beginUploaded = (upload: Parameters<typeof startUploadedContract>[1]) => {
    beginUploadedFlow(upload);
  };

  // ---------- PDF 文字擷取（背景 WebView，完成/失敗都收回 Promise） ----------
  const settlePdfExtract = (outcome: { pages?: string[]; error?: Error }) => {
    const resolver = pdfExtractResolverRef.current;
    pdfExtractResolverRef.current = null;
    if (pdfExtractTimeoutRef.current) {
      clearTimeout(pdfExtractTimeoutRef.current);
      pdfExtractTimeoutRef.current = null;
    }
    setPdfExtractJob(null);
    setPdfExtractNativeBusy(false);
    setPdfExtractProgress(null);
    if (!resolver) return;
    if (outcome.error) resolver.reject(outcome.error);
    else resolver.resolve(outcome.pages ?? []);
  };

  // 跑一段 WebView 擷取嘗試（現在只用 full 段當第二道）：掛上 job、
  // 設這一「段」自己的硬逾時，結果以 outcome 回傳（不 reject）。
  // 硬逾時在這一層（TSX）：時間到就強制結束這一段，不管 WebView
  // 卡在哪一步。
  const runPdfExtractAttempt = (
    base64: string,
    mode: 'embedded' | 'full',
  ): Promise<{ pages?: string[]; error?: Error }> => new Promise((resolve) => {
    pdfExtractResolverRef.current = {
      resolve: (pages) => resolve({ pages }),
      reject: (error) => resolve({ error }),
    };
    pdfExtractAttemptSeqRef.current += 1;
    setPdfExtractProgress(null);
    setPdfExtractJob({
      base64,
      version: `extract-${Date.now()}-${mode}-${pdfExtractAttemptSeqRef.current}`,
      mode,
    });
    pdfExtractTimeoutRef.current = setTimeout(() => {
      const error = new Error('PDF 文字擷取逾時。') as Error & { code?: string };
      error.code = 'timeout';
      settlePdfExtract({ error });
    }, PDF_EXTRACT_TIMEOUT_MS);
  });

  // 跑原生段擷取（PDFKit）：沒有 WebView job，靠 nativeBusy 讓狀態
  // 卡出現；硬逾時用原生段自己的預算（PDF_EXTRACT_NATIVE_TIMEOUT_MS）。
  // 原生 Promise 不能中途取消：逾時/取消先收尾後，晚到的原生結果
  // 靠 attempt 序號與 resolver 是否還在來丟棄，不會污染下一段或
  // 下一次上傳。
  const runNativePdfExtractAttempt = (
    uri: string,
  ): Promise<{ pages?: string[]; error?: Error }> => new Promise((resolve) => {
    pdfExtractResolverRef.current = {
      resolve: (pages) => resolve({ pages }),
      reject: (error) => resolve({ error }),
    };
    pdfExtractAttemptSeqRef.current += 1;
    const seq = pdfExtractAttemptSeqRef.current;
    setPdfExtractProgress(null);
    setPdfExtractNativeBusy(true);
    pdfExtractTimeoutRef.current = setTimeout(() => {
      const error = new Error('PDF 文字擷取逾時。') as Error & { code?: string };
      error.code = 'timeout';
      settlePdfExtract({ error });
    }, PDF_EXTRACT_NATIVE_TIMEOUT_MS);
    void extractPdfTextNative(uri).then((result) => {
      if (pdfExtractAttemptSeqRef.current !== seq || !pdfExtractResolverRef.current) return;
      if (result) {
        settlePdfExtract({ pages: result.pages });
      } else {
        const error = new Error('PDF 原生擷取不可用。') as Error & { code?: string };
        error.code = 'error';
        settlePdfExtract({ error });
      }
    });
  });

  // 擷取管線：先走 iOS 原生 PDFKit（行程內解析，真機已證明 WebView
  // 路徑不可靠），原生失敗或文字不足才退回 WebView full 段跑一次
  // 當第二道；分流判定用 lib 的 shouldFallbackToWebViewExtract
  // （使用者取消不退回）。WebView 段回來的 pages 直接交呼叫端
  // assess 定案 extracted/scanned，雙路徑都失敗才走原件存證。
  const extractPdfText = async (base64: string, nativeUri: string): Promise<string[]> => {
    if (nativeUri && isNativePdfTextExtractorAvailable()) {
      const nativeOutcome = await runNativePdfExtractAttempt(nativeUri);
      if (nativeOutcome.pages) {
        const { charCount } = assessPdfTextExtraction(nativeOutcome.pages);
        if (!shouldFallbackToWebViewExtract({ kind: 'pages', charCount })) {
          return nativeOutcome.pages;
        }
      } else {
        const failure = classifyPdfExtractFailure(nativeOutcome.error);
        if (!shouldFallbackToWebViewExtract({ kind: 'error', failure })) {
          throw nativeOutcome.error;
        }
      }
    }
    const outcome = await runPdfExtractAttempt(base64, 'full');
    if (outcome.pages) return outcome.pages;
    throw outcome.error;
  };

  // 使用者主動取消擷取：立刻結束目前這一段。取消不退回備援
  // （shouldFallbackToWebViewExtract 對 cancelled 回 false），
  // extractPdfText 會把取消錯誤往上丟，呼叫端改走原件存證路徑；
  // 原生段若還在跑，晚到的結果會被 attempt 序號守門丟棄。
  const cancelPdfExtract = () => {
    const error = new Error('已取消擷取。') as Error & { code?: string };
    error.code = 'cancelled';
    settlePdfExtract({ error });
  };

  // ---------- 目前版本 PDF：文字是唯一真相，PDF 隨文字重新生成 ----------
  const isExtractedPdfFlow = (target: SimpleFlow) => target.templateId === 'upload'
    && target.uploadedFile?.kind === 'pdf'
    && target.uploadedFile?.pdfText === 'extracted';
  // 照片 OCR 辨識成功的上傳流程與 PDF 擷取成功同級：內文就是合約
  // 全文，一樣要「目前版本 PDF」隨文字重新生成（打開合約 PDF、
  // 編輯完成、離開填寫步三處共用這個判定）。
  const isExtractedTextFlow = (target: SimpleFlow) => isExtractedPdfFlow(target)
    || (target.templateId === 'upload'
      && target.uploadedFile?.kind === 'photo'
      && target.uploadedFile?.photoText === 'extracted');

  // 依目前文字生成未簽署的「目前版本 PDF」並記回 flow.pdfUri。
  // 生成失敗回 null 不擋流程（開啟 PDF 時會再補生成一次）。
  const buildPreviewPdf = async (target: SimpleFlow): Promise<SimpleFlow | null> => {
    try {
      const printed = await Print.printToFileAsync({
        html: contractPdfHtml(target, uiLocale),
        width: 595,
        height: 842,
        base64: false,
      });
      const kept = await keepFile(printed.uri, `saydeal-${target.id}-current.pdf`);
      const previous = target.pdfUri;
      if (previous && previous !== kept) {
        try { await FileSystem.deleteAsync(previous, { idempotent: true }); } catch { /* 舊預覽清不掉無妨 */ }
      }
      previewTextRef.current.set(target.id, target.contractText);
      return setSimpleFlowPdfUri(target, kept);
    } catch {
      return null;
    }
  };

  // 開啟「合約 PDF（目前版本）」：手邊的 PDF 若不是依目前文字生成的
  // （編輯後還沒存檔、草稿重開、檔案遺失），先重新生成再開，
  // 使用者永遠不會看到舊版內容冒充目前版本。
  const openCurrentPdf = async () => {
    const current = flowRef.current;
    if (current.pdfUri && previewTextRef.current.get(current.id) === current.contractText) {
      const info = await FileSystem.getInfoAsync(current.pdfUri);
      if (info.exists) {
        openPreview({ uri: current.pdfUri, label: tr('合約 PDF（目前版本）'), kind: 'pdf' });
        return;
      }
    }
    const updated = await buildPreviewPdf(current);
    if (updated?.pdfUri) {
      setFlow(updated);
      openPreview({ uri: updated.pdfUri, label: tr('合約 PDF（目前版本）'), kind: 'pdf' });
    } else {
      setMessage(tr('合約 PDF 產生失敗，請再試一次。'));
    }
  };

  // 編輯內文按「完成」：凍結這一版文字存證，並立刻依目前文字重生
  // 目前版本 PDF——「打開合約 PDF」打開的就是剛改好的版本。
  const finishEditingText = async () => {
    const frozen = freezeSimpleContractVersion(flowRef.current);
    setFlow(frozen);
    Keyboard.dismiss();
    setEditingText(false);
    if (isExtractedTextFlow(frozen)) {
      const updated = await buildPreviewPdf(frozen);
      if (updated) setFlow(updated);
    }
  };

  // 填寫步「下一步」：advanceSimpleFlow 會凍結文字版本；若目前版本
  // PDF 還沒跟上這份文字，先補生成再往下走。
  const advanceFromFill = async () => {
    try {
      const next = advanceSimpleFlow(flowRef.current, { idNumberMode: idMode });
      setFlow(next);
      setMessage('');
      if (isExtractedTextFlow(next)
        && previewTextRef.current.get(next.id) !== next.contractText) {
        const updated = await buildPreviewPdf(next);
        if (updated) setFlow(updated);
      }
    } catch (error) {
      setMessage(resolveUserErrorMessage('fill-advance', error, tr('這一步還不能走。')));
    }
  };

  const uploadContract = async () => {
    if (uploading) return;
    if (!ensureCanStartSigning()) return;
    setUploading(true);
    setMessage('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'text/plain',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const name = asset.name ?? tr('上傳的合約');
      const extension = name.split('.').pop()?.toLowerCase() ?? '';
      if (!['pdf', 'docx', 'txt'].includes(extension)) {
        setMessage(tr('只支援 PDF、Word（.docx）和文字檔（.txt），請換一個檔案。'));
        return;
      }
      if (typeof asset.size === 'number' && asset.size > 10 * 1024 * 1024) {
        setMessage(tr('檔案太大了（超過 10 MB），請換小一點的檔案。'));
        return;
      }
      const keptUri = await keepFile(asset.uri, name);
      if (extension === 'pdf') {
        // 先擷取文字層：擷取到就走文字合約路徑（可編輯、照範本簽署），
        // 上傳當下就告訴使用者結果，不讓他走到內文步才發現是空的；
        // 擷取不到（掃描影像）或擷取失敗，改走原件檢視＋簽署存證。
        // 原件已由 keepFile 存好，永遠不改寫。
        setMessage(tr('正在擷取合約文字，請等一下…'));
        const base64 = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        let assessment: ReturnType<typeof assessPdfTextExtraction> | null = null;
        let extractFailure: ReturnType<typeof classifyPdfExtractFailure> | null = null;
        try {
          const pages = await extractPdfText(base64, keptUri);
          assessment = assessPdfTextExtraction(pages);
        } catch (error) {
          extractFailure = classifyPdfExtractFailure(error);
        }
        if (assessment?.status === 'extracted') {
          const started = beginUploadedFlow({
            fileName: name, kind: 'pdf', text: assessment.text, uri: keptUri, pdfTextStatus: 'extracted',
          });
          const withPdf = await buildPreviewPdf(started);
          if (withPdf) setFlow(withPdf);
          setMessage(tr('已擷取合約文字，可以編輯內容。按「完成」存檔後，合約 PDF 會照目前文字更新；上傳原件會另外保存、不會被改寫。'));
        } else {
          beginUploadedFlow({ fileName: name, kind: 'pdf', uri: keptUri, pdfTextStatus: 'scanned' });
          setMessage(extractFailure === 'timeout'
            ? tr('這份 PDF 擷取逾時，將以原件簽署存證：只能檢視原件並簽署，無法在 App 內編輯內容。')
            : extractFailure === 'cancelled'
              ? tr('已取消擷取，將以原件簽署存證：只能檢視原件並簽署，無法在 App 內編輯內容。')
              : extractFailure
                ? tr('這份 PDF 擷取不到文字，將以原件簽署存證：只能檢視原件並簽署，無法在 App 內編輯內容。')
                : tr('這份 PDF 是掃描影像，沒有文字層，無法在 App 內編輯內容，只能檢視原件並簽署存證。'));
        }
        return;
      }
      if (extension === 'txt') {
        const text = await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        beginUploaded({ fileName: name, kind: 'txt', text, uri: keptUri });
        return;
      }
      const base64 = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const extracted = extractDocxText(decodeBase64Bytes(base64), {
        mimeType: asset.mimeType ?? '',
      });
      beginUploaded({ fileName: name, kind: 'docx', text: extracted.content, uri: keptUri });
    } catch (error) {
      setMessage(resolveUserErrorMessage('upload-contract', error, tr('上傳失敗，請再試一次。如果一直失敗，請截圖傳給客服。')));
    } finally {
      setUploading(false);
    }
  };

  // 單張照片 OCR（原生 Vision）：硬逾時在這一層（PHOTO_OCR_TIMEOUT_MS），
  // 原生呼叫不能中途取消，逾時先以 reject 收尾，晚到的結果直接丟棄。
  // 模組缺席/原生失敗回 null → 以 error 收尾，呼叫端整份改走手動輸入。
  const runPhotoOcrAttempt = (uri: string): Promise<string> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error('照片文字辨識逾時。') as Error & { code?: string };
      error.code = 'timeout';
      reject(error);
    }, PHOTO_OCR_TIMEOUT_MS);
    void recognizeImageTextNative(uri, visionLanguagesFor(ocrLanguage)).then((text) => {
      clearTimeout(timer);
      if (text === null) {
        const error = new Error('照片文字辨識不可用。') as Error & { code?: string };
        error.code = 'error';
        reject(error);
      } else {
        resolve(text);
      }
    });
  });

  const photoContract = async (fromCamera: boolean) => {
    if (uploading) return;
    if (!ensureCanStartSigning()) return;
    setUploading(true);
    setMessage('');
    try {
      if (fromCamera) {
        const cameraPermission = await ImagePicker.requestCameraPermissionsAsync();
        if (!cameraPermission.granted) {
          setMessage(tr('沒有打開相機權限，就沒辦法拍照合約。請允許使用相機，再按一次。'));
          return;
        }
      }
      // 相簿一次可選多張：紙本合約常是很多頁逐頁拍，選取順序就是
      // 頁序（相機是現場拍一張，就是一頁）。上限 MAX_CONTRACT_PHOTOS，
      // 選圖器先擋、lib 再守，超過會在下面誠實告知只取前段。
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
        : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.85,
          allowsMultipleSelection: true,
          selectionLimit: MAX_CONTRACT_PHOTOS,
        });
      if (result.canceled || !result.assets?.length) return;
      const { photos: picked, overflow } = limitPickedPhotos(result.assets);
      if (picked.length === 0) return;
      // 全部照片先存原件（keepFile）：不管 OCR 結果如何，原件都進
      // 紀錄當證據，永遠不改寫。多張時檔名加上頁序，避免同名互蓋
      // （keepFile 另有時間戳前綴，這裡是第二重保險）。
      const keptPhotos: { fileName: string; uri: string }[] = [];
      for (let index = 0; index < picked.length; index += 1) {
        const asset = picked[index];
        const rawName = asset.fileName ?? `合約照片-${new Date().toISOString().slice(0, 10)}.jpg`;
        const named = rawName.endsWith('.jpg') || rawName.endsWith('.png') ? rawName : `${rawName}.jpg`;
        const keptName = picked.length > 1
          ? named.replace(/(\.[^.]+)$/, `-第${index + 1}張$1`)
          : named;
        const keptUri = await keepFile(asset.uri, keptName);
        keptPhotos.push({ fileName: rawName, uri: keptUri });
      }
      const firstName = keptPhotos[0].fileName;
      const overflowNote = overflow > 0
        ? tr('一次最多 {max} 張，這次只取了前 {max} 張。', { max: MAX_CONTRACT_PHOTOS })
        : '';
      const startManual = (reason: string) => {
        beginUploaded({
          fileName: firstName, kind: 'photo', uri: keptPhotos[0].uri, photos: keptPhotos, photoTextStatus: 'manual',
        });
        setMessage([overflowNote, reason].filter(Boolean).join(' '));
      };
      if (!isNativeImageTextRecognizerAvailable()) {
        startManual(tr('這台裝置目前不能自動辨識照片文字，照片原件已保存。請在下方把合約內容打出來，或用 iPhone 照片的「原況文字」長按複製後貼上。'));
        return;
      }
      // 逐張 OCR：進度（第 X／共 Y 張）與取消比照 PDF 擷取的狀態卡；
      // 取消在每張之間生效，整份改走手動輸入，原件照常保存。
      photoOcrSeqRef.current += 1;
      const seq = photoOcrSeqRef.current;
      photoOcrCancelledRef.current = false;
      setPhotoOcrBusy(true);
      setPhotoOcrProgress({ page: 0, total: keptPhotos.length });
      const pageTexts: string[] = [];
      let ocrFailure: ReturnType<typeof classifyPhotoOcrFailure> | null = null;
      try {
        for (let index = 0; index < keptPhotos.length; index += 1) {
          if (photoOcrCancelledRef.current || photoOcrSeqRef.current !== seq) {
            ocrFailure = 'cancelled';
            break;
          }
          setPhotoOcrProgress({ page: index + 1, total: keptPhotos.length });
          pageTexts.push(await runPhotoOcrAttempt(keptPhotos[index].uri));
        }
      } catch (error) {
        ocrFailure = classifyPhotoOcrFailure(error);
      } finally {
        if (photoOcrSeqRef.current === seq) {
          setPhotoOcrBusy(false);
          setPhotoOcrProgress(null);
        }
      }
      if (photoOcrCancelledRef.current) ocrFailure = 'cancelled';
      if (ocrFailure) {
        startManual(ocrFailure === 'timeout'
          ? tr('照片辨識逾時，照片原件已保存。請在下方把合約內容打出來，或用 iPhone 照片的「原況文字」長按複製後貼上。')
          : ocrFailure === 'cancelled'
            ? tr('已取消辨識，照片原件已保存。請在下方把合約內容打出來，或用 iPhone 照片的「原況文字」長按複製後貼上。')
            : tr('照片辨識沒有成功，照片原件已保存。請在下方把合約內容打出來，或用 iPhone 照片的「原況文字」長按複製後貼上。'));
        return;
      }
      const assessment = assessPhotoOcrResults(pageTexts);
      if (assessment.status === 'extracted') {
        const started = beginUploadedFlow({
          fileName: firstName,
          kind: 'photo',
          text: assessment.text,
          uri: keptPhotos[0].uri,
          photos: keptPhotos,
          photoTextStatus: 'extracted',
        });
        const withPdf = await buildPreviewPdf(started);
        if (withPdf) setFlow(withPdf);
        setMessage([
          overflowNote,
          tr('已自動辨識 {count} 張照片的文字成為合約內文，可以編輯內容。按「完成」存檔後，合約 PDF 會照目前文字更新；照片原件會另外保存、不會被改寫。', { count: keptPhotos.length }),
        ].filter(Boolean).join(' '));
      } else {
        startManual(tr('照片裡辨識到的文字太少，沒辦法當合約內文，照片原件已保存。請在下方把合約內容打出來，或用 iPhone 照片的「原況文字」長按複製後貼上，貼上後可以修改。'));
      }
    } catch (error) {
      setMessage(resolveUserErrorMessage('photo-contract', error, tr('拍照失敗，請再試一次。')));
    } finally {
      setUploading(false);
    }
  };

  // ---------- 分享檔案 ----------
  const shareFile = async (uri: string, label: string) => {
    try {
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        setMessage(tr('這台裝置現在不能分享。'));
        return;
      }
      await Sharing.shareAsync(uri, { dialogTitle: label });
    } catch {
      setMessage(tr('分享沒有成功，請再試一次。'));
    }
  };

  // ---------- 匯出整筆紀錄：全部檔案打包成一個 ZIP 再分享 ----------
  // 證據檔案不能只躺在 App 裡：打包成 ZIP 走系統分享，使用者可存到
  // 「檔案」、Dropbox、Google Drive 或直接傳給對方。影片已是壓縮格式，
  // ZIP 只打包不重壓（level 0），速度快、畫質不變。
  const exportRecordFiles = async (record: SimpleSavedRecord) => {
    try {
      const files = simpleRecordFiles(record);
      if (files.length === 0) {
        setMessage(tr('這筆紀錄沒有檔案可以匯出。'));
        return;
      }
      if (!FileSystem.cacheDirectory) {
        setMessage(tr('這台裝置現在不能匯出。'));
        return;
      }
      setMessage(tr('正在打包這筆紀錄的檔案，請等一下…'));
      const entries: Record<string, Uint8Array> = {};
      for (const file of files) {
        // 群組入口（多張照片原件）要逐頁打包：ZIP 保證含全部原件，
        // 不能只包入口 uri 指向的第一頁。
        const parts = file.pages ? file.pages : [file];
        for (const part of parts) {
          const base64 = await FileSystem.readAsStringAsync(part.uri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          const baseName = part.uri.split('/').pop() ?? part.id;
          entries[baseName] = decodeBase64Bytes(base64);
        }
      }
      const zipBytes = zipSync(entries, { level: 0 });
      // ZIP 檔名用紀錄名稱（build 8）：分享出去存檔時看得出是哪一份；
      // 名稱已在 lib 清過不合法字元，內容物與打包方式不變。
      const zipUri = `${FileSystem.cacheDirectory}${simpleRecordExportZipName(record)}`;
      await FileSystem.writeAsStringAsync(zipUri, encodeBase64Bytes(zipBytes), {
        encoding: FileSystem.EncodingType.Base64,
      });
      const available = await Sharing.isAvailableAsync();
      if (!available) {
        setMessage(tr('這台裝置現在不能分享。'));
        return;
      }
      setMessage('');
      await Sharing.shareAsync(zipUri, {
        dialogTitle: tr('匯出全部檔案'),
        mimeType: 'application/zip',
        UTI: 'public.zip-archive',
      });
    } catch {
      setMessage(tr('匯出沒有成功，請再試一次。'));
    }
  };

  const previewModal = (
    <FilePreviewModal
      file={previewFile}
      onClose={() => setPreviewFile(null)}
      onShareFile={(uri, label) => void shareFile(uri, label)}
      locale={uiLocale}
    />
  );

  // ---------- 存檔：先產生簽署 PDF、把錄影存進文件夾，再存紀錄 ----------
  const saveRecord = async () => {
    if (saving) return;
    // 完成守門（2026-12-20 F1 修復）：付費牆不能只擋「開始」。完成數
    // 未滿 3 時先開好的草稿，之後逐份 resumeDraft 完成會繞過開始守門，
    // 第 4 份起永遠不跳解鎖牆。這裡在記帳前對「尚未記帳的 id」補查：
    // 已達免費上限且未解鎖就擋下完成、導向付費牆；不存檔、不記帳，
    // 流程與草稿原地保留，解鎖後回到這一步再按一次存檔即可完成。
    // 已記帳 id 的續簽／重存由 canCompleteSigning 放行，不受影響；
    // 草稿的建立與編輯本來就不經過這裡，不擋。
    if (!canCompleteSigning(unlockRef.current, flow.id).allowed) {
      setPaywallOpen(true);
      return;
    }
    setSaving(true);
    setMessage(tr('正在存檔並產生 PDF，請等一下…'));
    try {
      let flowToSave = flow;
      if (flow.videoUri) {
        if (FileSystem.documentDirectory && flow.videoUri.startsWith(FileSystem.documentDirectory)) {
          // 錄完當下已存進文件夾（2026-12-25 起的新流程），直接用。
          flowToSave = flow;
        } else {
          // 舊草稿的錄影還留在快取區：存檔時補複製。複製失敗（檔案已被
          // 系統清掉）不再把英文原始錯誤丟給使用者——白話告知、擋下
          // 存檔、草稿保留，使用者回錄影步重錄即可。
          try {
            const keptVideo = await keepFile(flow.videoUri, `saydeal-${flow.id}-video.mov`);
            flowToSave = { ...flow, videoUri: keptVideo };
          } catch {
            setMessage(tr('錄影存檔失敗，請重錄。'));
            return;
          }
        }
      }
      // 螢幕錄影原片先存進文件夾（證據原片，與臉部原片同級保存）。
      // 錄完當下已 keepFile 的（路徑已在文件夾）直接用，不重複複製。
      let screenVideoUri: string | null = null;
      if (screenRecordingRef.current?.outputUri) {
        const screenUri = screenRecordingRef.current.outputUri;
        if (FileSystem.documentDirectory && screenUri.startsWith(FileSystem.documentDirectory)) {
          screenVideoUri = screenUri;
        } else {
          try {
            screenVideoUri = await keepFile(screenUri, `saydeal-${flow.id}-screen.mp4`);
          } catch {
            screenVideoUri = null;
          }
        }
      }
      // 合成證據影片：優先雙錄合成（左方螢幕實際下筆畫面＋右方臉部
      // 錄影，依兩邊啟動時間對齊）；螢幕錄影不在或雙錄合成失敗時，退回筆跡
      // 回放合成（上方臉部錄影＋下方第二方簽名筆跡依時間回放，簽名框在
      // 錄影開始時才掛載，筆跡 startOffsetMs 就是相對錄影起點的時間）。
      // 合成做不到（模組不在／失敗）不擋存檔，紀錄只留原始錄影。
      let compositeVideoUri: string | null = null;
      let compositeSource: 'screen' | 'replay' | null = null;
      if (flowToSave.videoUri && FileSystem.cacheDirectory) {
        if (screenVideoUri && screenRecordingRef.current) {
          try {
            const dual = await composeDualEvidenceVideoFile({
              faceVideoUri: flowToSave.videoUri,
              screenVideoUri,
              faceStartEpochMs: faceStartEpochRef.current,
              screenStartEpochMs: screenRecordingRef.current.startEpochMs,
              outputUri: `${FileSystem.cacheDirectory}saydeal-${flow.id}-evidence.mov`,
            });
            if (dual) {
              compositeVideoUri = await keepFile(dual.outputUri, `saydeal-${flow.id}-evidence.mov`);
              compositeSource = 'screen';
            }
          } catch {
            compositeVideoUri = null;
            compositeSource = null;
          }
        }
        if (!compositeVideoUri && flow.secondPartySignature) {
          try {
            const canvas = parseSignatureCanvasSize(flow.secondPartySignature.svg);
            const composed = await composeEvidenceVideoFile({
              videoUri: flowToSave.videoUri,
              strokes: flow.secondPartySignature.strokes,
              canvasWidth: canvas.width,
              canvasHeight: canvas.height,
              outputUri: `${FileSystem.cacheDirectory}saydeal-${flow.id}-evidence.mov`,
            });
            if (composed) {
              compositeVideoUri = await keepFile(composed.outputUri, `saydeal-${flow.id}-evidence.mov`);
              compositeSource = 'replay';
            }
          } catch {
            compositeVideoUri = null;
            compositeSource = null;
          }
        }
      }
      const savedAt = new Date().toISOString();
      let pdfUri: string | null = null;
      try {
        const pdf = await Print.printToFileAsync({
          html: signedPdfHtml(flowToSave, new Date(savedAt).toLocaleString(localeTag), uiLocale),
          width: 595,
          height: 842,
          base64: false,
        });
        pdfUri = await keepFile(pdf.uri, `saydeal-${flow.id}-signed.pdf`);
      } catch {
        // PDF 產生失敗不擋存檔：紀錄與錄影先存，畫面誠實顯示 PDF 未產生。
        pdfUri = null;
      }
      // flow.pdfUri 在擷取文字的上傳流程裡放的是未簽署的「目前版本
      // PDF」，不能被 saveSimpleFlow 當成簽署產出回填：紀錄的 pdfUri
      // 只認這裡剛產生的簽好 PDF，沒產生成功就是 null，畫面誠實顯示。
      const { flow: savedFlow, record } = saveSimpleFlow(
        { ...flowToSave, pdfUri: null },
        {
          pdfUri, compositeVideoUri, screenVideoUri, compositeSource,
          title: saveTitle, category: saveCategory,
        },
      );
      // 存進 AsyncStorage 的紀錄改存相對路徑：絕對路徑含 container
      // UUID，重裝 App 就失效（舊紀錄影片「不見」就是這樣來的）。
      // 畫面上的 record 保留當下可用的絕對路徑即可。
      const storedRecord = toSimpleStoredRecord(record);
      // 只寫這一筆＋輕量索引，不再讀寫全部紀錄的大包。
      // 寫失敗會 throw 到下方 catch 顯示錯誤，且不記解鎖次數。
      const entries = await savedStorage.saveRecord(storedRecord);
      // 完成簽署記帳（build 9）：以紀錄 id 入帳，刪除／封存不退次數。
      // 記帳緊接在儲存層寫入成功之後（2026-12-20 F2 修復）：舊順序把
      // 草稿移除夾在存檔與記帳之間，該寫入一旦 throw，外層 catch 會
      // 誤報存檔失敗（紀錄其實已存好），且這次完成永遠漏記。記帳先行
      // 之後，尾段任何失敗都不影響已成功的存檔與入帳。
      const counted = recordCompletedSigning(unlockRef.current, record.id);
      unlockRef.current = counted;
      setUnlockState(counted);
      await AsyncStorage.setItem(UNLOCK_STORAGE_KEY, serializeUnlockState(counted));
      // 移除這份草稿改為 best-effort：存檔與記帳都已完成，這一步失敗
      // 只會讓草稿殘留在清單裡（使用者可手動刪除），包 try/catch 靜默
      // 略過，不得回頭把已成功的存檔誤報成失敗。
      try {
        const draftJsons = await readJsonList(DRAFTS_KEY);
        const kept = draftJsons.filter((json) => {
          try {
            return fromSimpleFlowDraft(json).id !== flow.id;
          } catch {
            return false;
          }
        });
        await AsyncStorage.setItem(DRAFTS_KEY, JSON.stringify(kept));
      } catch {
        // 草稿移除失敗不影響存檔與記帳，略過。
      }
      setFlow(savedFlow);
      setLastSavedRecord(record);
      setSaved(entries);
      setMessage(pdfUri ? '' : tr('合約與錄影已存好，但 PDF 沒有產生成功。'));
    } catch (error) {
      setMessage(resolveUserErrorMessage('save-record', error, tr('存檔沒有成功，請再試一次。如果一直失敗，請截圖傳給客服。')));
    } finally {
      setSaving(false);
    }
  };

  // ---------- 錄影 ----------
  const startRecording = async () => {
    if (recordPhaseRef.current !== 'idle') return;
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        setCameraError(tr('沒有打開相機，就沒辦法錄下簽名過程。請允許使用相機，再按一次。'));
        return;
      }
    }
    const camera = cameraRef.current;
    if (!camera || !cameraReady) {
      setCameraError(tr('相機還沒準備好，請等畫面出現再按「開始錄影」。'));
      return;
    }
    // 先算完才往下：beginSimpleRecording 的 throw 若進 setFlow 的
    // updater，會被 React 延後成 render 例外整頁跳錯誤頁
    // （2026-12-26 根治稽核）；算不過就停在原步顯示白話原因，
    // 不開錄影狀態、不啟動相機。
    let recordingFlow: SimpleFlow;
    try {
      recordingFlow = beginSimpleRecording(flowRef.current);
    } catch {
      setCameraError(tr('請先到「開始簽名」那一步。'));
      return;
    }
    setCameraError('');
    setMessage('');
    discardRecordingRef.current = false;
    setRecordPhase('recording');
    setFlow(recordingFlow);
    // 雙錄啟動順序（2026-12-20 修復，手機實測 A1 定因）：先開相機錄臉，
    // 再啟動螢幕錄影。舊順序先 await 螢幕錄影——ReplayKit 首次啟動會跳
    // 系統同意提示、App 短暫離開前景，相機工作階段被打斷，緊接著的
    // recordAsync 直接丟例外，跳「錄影失敗了，請重新錄一次。」。
    // recordAsync 的 promise 要等停止錄影才 resolve，所以先呼叫啟動、
    // 把 promise 留住，螢幕錄影啟動完再 await 它。螢幕錄影啟動失敗／
    // 被拒不擋錄影，存檔時退回筆跡回放合成。
    screenRecordingRef.current = null;
    faceStartEpochRef.current = Date.now();
    const videoPromise = camera.recordAsync({ maxDuration: 300 });
    // 先掛空 handler：等螢幕錄影啟動期間相機若先失敗，不要被 runtime
    // 當成 unhandled rejection；真正的錯誤由下方 await 的 catch 處理，
    // catch 會把 recordPhase 與 flow.recording 清回未錄影，可直接重試。
    videoPromise.catch(() => {});
    if (FileSystem.cacheDirectory) {
      const started = await startScreenRecordingFile(
        `${FileSystem.cacheDirectory}saydeal-${flow.id}-screen.mp4`,
      );
      if (started) {
        screenRecordingRef.current = {
          outputUri: started.outputUri, startEpochMs: started.startEpochMs,
        };
      }
    }
    try {
      const result = await videoPromise;
      const stoppedScreen = await stopScreenRecordingFile();
      if (stopTimeoutRef.current) clearTimeout(stopTimeoutRef.current);
      setRecordPhase('idle');
      if (discardRecordingRef.current) {
        discardRecordingRef.current = false;
        screenRecordingRef.current = null;
        setFlow((current) => cancelSimpleRecording(current));
        setMessage(tr('錄影已取消，可以重新錄一次。'));
        return;
      }
      if (stoppedScreen) {
        // 螢幕錄影原片也先存進文件夾（2026-12-25）：原生模組把檔案寫進
        // 快取區，同場次拖久了同樣可能被清。先 keepFile 換成正式路徑，
        // 存檔時直接用（見 saveRecord 的 documentDirectory 判斷）。
        // 這支是加分證據：複製失敗不擋流程，保留快取原路徑，
        // 存檔時會再試一次，再失敗就退回筆跡回放合成。
        let screenUri = stoppedScreen.outputUri;
        try {
          screenUri = await keepFile(stoppedScreen.outputUri, `saydeal-${flow.id}-screen.mp4`);
        } catch {
          // 保留快取原路徑，存檔時再試。
        }
        screenRecordingRef.current = {
          outputUri: screenUri, startEpochMs: stoppedScreen.startEpochMs,
        };
      }
      if (result?.uri) {
        // 錄完當下就存進文件夾（2026-12-25 修復）：recordAsync 的原檔
        // 落在快取區（Library/Caches/Camera），iOS 隨時會清。舊做法把
        // 快取路徑直接存進 flow／草稿，拖到存檔才複製——草稿放久一點
        // 檔案就被清掉，存檔時 copyAsync 丟「is not readable」，還把
        // 英文原始錯誤整串顯示給使用者（build 8 真機實證）。改成錄完
        // 立刻 keepFile，flow 只留正式路徑；複製失敗就當這次錄影失敗，
        // 白話提示重錄、流程不往下走，不讓死路徑進草稿。
        try {
          const keptUri = await keepFile(result.uri, `saydeal-${flow.id}-video.mov`);
          setFlow((current) => finishSimpleRecording(current, keptUri));
          setMessage('');
        } catch {
          setFlow((current) => cancelSimpleRecording(current));
          setCameraError(tr('錄影存檔失敗，請重錄。'));
        }
      } else {
        setFlow((current) => cancelSimpleRecording(current));
        setCameraError(tr('沒有錄到影片，請重新錄一次。'));
      }
    } catch {
      await stopScreenRecordingFile();
      screenRecordingRef.current = null;
      if (stopTimeoutRef.current) clearTimeout(stopTimeoutRef.current);
      setRecordPhase('idle');
      setFlow((current) => cancelSimpleRecording(current));
      setCameraError(tr('錄影失敗了，請重新錄一次。'));
    }
  };

  const stopRecording = (discard: boolean) => {
    if (recordPhaseRef.current !== 'recording') return;
    discardRecordingRef.current = discard;
    // 立刻給回饋：畫面切「正在存影片」，使用者知道按鈕有反應。
    setRecordPhase('stopping');
    setMessage(discard ? tr('正在取消錄影…') : tr('正在存影片，請等一下…'));
    try {
      cameraRef.current?.stopRecording();
    } catch {
      // 錄影可能已經停了，下面逾時處理會接手。
    }
    if (stopTimeoutRef.current) clearTimeout(stopTimeoutRef.current);
    stopTimeoutRef.current = setTimeout(() => {
      if (recordPhaseRef.current !== 'stopping') return;
      setRecordPhase('idle');
      setFlow((current) => cancelSimpleRecording(current));
      setCameraError(tr('影片存太久了，已先停止。請重新錄一次，簽名不用重簽。'));
      setMessage('');
    }, 12000);
  };

  const stepNumber = flow.step in SIMPLE_FLOW_STEP_NUMBERS
    ? SIMPLE_FLOW_STEP_NUMBERS[flow.step as keyof typeof SIMPLE_FLOW_STEP_NUMBERS]
    : null;
  const isUpload = flow.templateId === 'upload';
  const isPdfUpload = isUpload && flow.uploadedFile?.kind === 'pdf';
  // 擷取到文字的上傳 PDF：內文就是合約全文，照範本路徑編輯與簽署。
  const pdfTextExtracted = isPdfUpload && flow.uploadedFile?.pdfText === 'extracted';
  // 掃描型 PDF（含沒有 pdfText 欄位的舊草稿）：沒有文字可編輯，
  // 內文步改顯示誠實說明，不給編輯入口、不用佔位文字冒充合約內容。
  const isScannedPdf = isPdfUpload && !pdfTextExtracted;
  const isPhotoUpload = isUpload && flow.uploadedFile?.kind === 'photo';
  // 照片 OCR 辨識成功：與 PDF 擷取成功同級——內文就是合約全文、
  // 可編輯、有依文字產生的「目前版本 PDF」。
  const photoTextExtracted = isPhotoUpload && flow.uploadedFile?.photoText === 'extracted';
  const textExtracted = pdfTextExtracted || photoTextExtracted;
  // 這份上傳合約的全部照片原件：新流程有 photos（頁序）；舊草稿
  // 只有 uri 一張，補成單張清單，顯示與預覽邏輯共用一份。
  const uploadedPhotos = flow.uploadedFile?.kind === 'photo'
    ? (Array.isArray(flow.uploadedFile.photos) && flow.uploadedFile.photos.length > 0
      ? flow.uploadedFile.photos
      : flow.uploadedFile.uri
        ? [{ fileName: flow.uploadedFile.fileName, uri: flow.uploadedFile.uri }]
        : [])
    : [];
  // 看合約步驟呈現的單一決定點（lib）：另一方看的永遠是定稿文字；
  // 照片原件不進這一步（只留在填寫步的原件卡與紀錄詳情）。
  const secondReadPresentation = simpleSecondReadPresentation(flow);

  // 擷取進行中的狀態卡：WebView 段顯示活進度（第 X／共 Y 頁，逐頁
  // 回報），原生段至少顯示已等待秒數，並提供「取消擷取」——使用者
  // 永遠有出口，不會被困在一句靜態的「請等一下」。首頁與選類型步
  // 的上傳入口共用同一張卡。
  const pdfExtractStatusCard = pdfExtractJob || pdfExtractNativeBusy ? (
    <View style={styles.fileCard} testID="simple-extract-status">
      <Text style={styles.body}>
        {pdfExtractProgress && pdfExtractProgress.total > 0
          ? tr('正在擷取合約文字…第 {page}／共 {total} 頁（已等 {sec} 秒）', { page: pdfExtractProgress.page, total: pdfExtractProgress.total, sec: pdfExtractElapsed })
          : tr('正在擷取合約文字…（已等 {sec} 秒）', { sec: pdfExtractElapsed })}
      </Text>
      <BigButton
        label={tr('取消擷取')}
        sublabel={tr('改以原件簽署存證')}
        onPress={cancelPdfExtract}
        testID="simple-extract-cancel"
        variant="secondary"
      />
    </View>
  ) : null;

  // 照片 OCR 進行中的狀態卡：逐張進度（第 X／共 Y 張）與已等待秒數，
  // 並提供「取消辨識」——取消後整份改走手動輸入，照片原件照常保存。
  // 首頁與選類型步的上傳入口共用同一張卡（與 PDF 擷取狀態卡同慣例）。
  const photoOcrStatusCard = photoOcrBusy ? (
    <View style={styles.fileCard} testID="simple-photo-ocr-status">
      <Text style={styles.body}>
        {photoOcrProgress && photoOcrProgress.total > 0
          ? tr('正在辨識合約文字…第 {page}／共 {total} 張（已等 {sec} 秒）', { page: photoOcrProgress.page, total: photoOcrProgress.total, sec: photoOcrElapsed })
          : tr('正在辨識合約文字…（已等 {sec} 秒）', { sec: photoOcrElapsed })}
      </Text>
      <BigButton
        label={tr('取消辨識')}
        sublabel={tr('改成自己輸入合約內容')}
        onPress={cancelPhotoOcr}
        testID="simple-photo-ocr-cancel"
        variant="secondary"
      />
    </View>
  ) : null;

  // 存檔紀錄分流：主列表與首頁計數只算未封存，封存的進封存區。
  const savedPartition = useMemo(() => partitionSimpleRecords(saved), [saved]);
  const activeSaved = savedPartition.active;
  const archivedSaved = savedPartition.archived;
  // 分類篩選後的顯示清單（build 8）：只影響顯示順序與可見性，
  // 資料本身、計數與封存分流都不受影響。
  const visibleActiveSaved = useMemo(
    () => filterSimpleRecordsByCategory(activeSaved, categoryFilter),
    [activeSaved, categoryFilter],
  );
  const visibleArchivedSaved = useMemo(
    () => filterSimpleRecordsByCategory(archivedSaved, categoryFilter),
    [archivedSaved, categoryFilter],
  );

  // 解鎖牆（build 9）：免費 3 次用完、開始新簽署時跳出。買斷一次
  // 永久解鎖（價格以商店在地化字串為準，拿不到時顯示定價 NT$690）。
  const paywallModal = (
    <Modal
      animationType="fade"
      onRequestClose={() => setPaywallOpen(false)}
      transparent
      visible={paywallOpen}
    >
      <View style={styles.dateModalBackdrop}>
        <View style={styles.dateModalCard} testID="simple-paywall">
          <Text style={styles.previewTitle}>{tr('解鎖 SayDeal 完整版')}</Text>
          <Text style={styles.body}>{tr('免費簽署已用完。買斷一次，之後簽幾份都不再收費，也沒有訂閱。')}</Text>
          {!!message && <Text style={styles.errorText}>{message}</Text>}
          <BigButton
            label={`${tr('購買完整版')}（${unlockPriceLabel}）`}
            onPress={() => void buyUnlock()}
            testID="simple-paywall-buy"
          />
          <BigButton
            label={tr('恢復購買')}
            onPress={() => void restoreUnlock()}
            testID="simple-paywall-restore"
            variant="secondary"
          />
          <BigButton
            label={tr('先不要')}
            onPress={() => setPaywallOpen(false)}
            testID="simple-paywall-close"
            variant="secondary"
          />
        </View>
      </View>
    </Modal>
  );

  // 設定畫面（build 9）：介面語言、文件辨識語言、市場、完整版狀態。
  // 選項 chips 用既有 chip 樣式；語言／文件語言的選項標籤用該語言
  // 自己的寫法（endonym），不隨介面語言變，使用者才認得出來。
  const settingChips = (
    options: { id: string | null; label: string }[],
    current: string | null,
    onPick: (id: string | null) => void,
    testIDPrefix: string,
  ) => (
    <View style={styles.chipRow}>
      {options.map((option) => {
        const active = current === option.id;
        return (
          <Pressable
            key={option.id ?? 'auto'}
            accessibilityRole="button"
            onPress={() => onPick(option.id)}
            style={({ pressed }) => [
              styles.chip,
              active && styles.chipActive,
              pressed && styles.bigButtonPressed,
            ]}
            testID={`${testIDPrefix}-${option.id ?? 'auto'}`}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  // 刪除確認框（紀錄／草稿共用）：標題與內文由 lib 產生，寫明刪的是
  // 哪一份；紅色「確認刪除」按下去才真的刪，按「先不要」什麼都不動。
  const deleteConfirmModal = (
    <Modal
      animationType="fade"
      onRequestClose={() => setDeleteConfirm(null)}
      transparent
      visible={deleteConfirm !== null}
    >
      <View style={styles.dateModalBackdrop}>
        <View style={styles.dateModalCard} testID="simple-delete-confirm">
          <Text style={styles.previewTitle}>{deleteConfirm?.heading ?? ''}</Text>
          <Text style={styles.body}>{deleteConfirm?.message ?? ''}</Text>
          <View style={styles.row}>
            <View style={styles.rowHalf}>
              <BigButton
                label={deleteConfirm?.cancelLabel ?? tr('先不要')}
                onPress={() => setDeleteConfirm(null)}
                testID="simple-delete-cancel"
                variant="secondary"
              />
            </View>
            <View style={styles.rowHalf}>
              <Pressable
                accessibilityRole="button"
                onPress={confirmDelete}
                style={({ pressed }) => [
                  styles.bigButton,
                  styles.bigButtonDanger,
                  pressed && styles.bigButtonPressed,
                ]}
                testID="simple-delete-confirm-button"
              >
                <Text style={styles.bigButtonText}>{deleteConfirm?.confirmLabel ?? tr('確認刪除')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );

  // 改名／改分類彈窗（build 8）：分類 chips＋名稱欄同一個彈窗。
  // 改分類時若名稱還是預設組成就跟著換，自訂過的名稱不動
  // （連動規則在 lib 的 simpleTitleAfterCategoryChange）。
  const renameModal = (
    <Modal
      animationType="fade"
      onRequestClose={() => setRenameTarget(null)}
      transparent
      visible={renameTarget !== null}
    >
      <View style={styles.dateModalBackdrop}>
        <View style={styles.dateModalCard} testID="simple-rename-modal">
          <Text style={styles.previewTitle}>{tr('重新命名')}</Text>
          <Text style={styles.label}>{tr('分類')}</Text>
          <CategoryChips
            locale={uiLocale}
            value={renameCategory}
            onChange={(category) => {
              setRenameCategory(category);
              setRenameTitle((current) => simpleTitleAfterCategoryChange(current, renameTarget, category));
            }}
            testIDPrefix="simple-rename-category"
          />
          <Text style={styles.label}>{tr('名稱')}</Text>
          <TextInput
            accessibilityLabel={tr('紀錄名稱')}
            onChangeText={setRenameTitle}
            style={styles.input}
            testID="simple-rename-title"
            value={renameTitle}
          />
          <View style={styles.row}>
            <View style={styles.rowHalf}>
              <BigButton
                label={tr('先不要')}
                onPress={() => setRenameTarget(null)}
                testID="simple-rename-cancel"
                variant="secondary"
              />
            </View>
            <View style={styles.rowHalf}>
              <BigButton
                label={tr('存好')}
                onPress={() => void confirmRename()}
                testID="simple-rename-confirm"
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );

  // 左滑動作列（紀錄與草稿共用外觀）：卡片往左滑後出現在右側，
  // 封存是灰綠、刪除是紅色，按下去才觸發（刪除也只先跳確認框）。
  const swipeActions = (actions: {
    label: string; onPress: () => void; testID: string; danger?: boolean;
  }[]) => (
    <View style={styles.swipeActions}>
      {actions.map((action) => (
        <Pressable
          key={action.label}
          accessibilityRole="button"
          onPress={action.onPress}
          style={({ pressed }) => [
            styles.swipeAction,
            action.danger ? styles.swipeActionDelete : styles.swipeActionArchive,
            pressed && styles.bigButtonPressed,
          ]}
          testID={action.testID}
        >
          <Text style={styles.swipeActionText}>{action.label}</Text>
        </Pressable>
      ))}
    </View>
  );

  // ---------- 首頁 ----------
  if (screen === 'home') {
    return (
      <View style={styles.page} testID="simple-home">
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}>
          <View style={styles.brand}>
            <View style={styles.logoSeal}>
              <Image source={LOGO} style={styles.logo} testID="simple-logo" />
            </View>
            <Text style={styles.brandName}>SayDeal</Text>
            <Text style={styles.brandTagline}>{tr('說好，就成交。')}</Text>
            <View style={styles.brandRule} />
          </View>
          <HomeActionCard
            icon="create-outline"
            title={tr('開始新合約')}
            subtitle={tr('選範本、填內容，雙方現場簽名錄影')}
            onPress={startNew}
            testID="simple-new-contract"
            filled
          />
          <HomeActionCard
            icon="folder-open-outline"
            title={activeSaved.length > 0 ? tr('我的存檔合約（{count} 份）', { count: activeSaved.length }) : tr('我的存檔合約')}
            subtitle={tr('簽好的合約、PDF 與證據影片都在這裡')}
            onPress={() => setScreen('saved')}
            testID="simple-view-saved"
          />
          <View style={styles.listCard}>
            <HomeListRow
              icon="cloud-upload-outline"
              label={tr('上傳合約')}
              onPress={() => void uploadContract()}
              testID="simple-upload-contract"
            />
            <HomeListRow
              icon="camera-outline"
              label={tr('拍攝合約')}
              onPress={() => void photoContract(true)}
              testID="simple-photo-contract"
            />
            <HomeListRow
              icon="image-outline"
              label={tr('選合約照片')}
              onPress={() => void photoContract(false)}
              testID="simple-photo-library"
            />
            <HomeListRow
              icon="time-outline"
              label={drafts.length > 0 ? tr('繼續上次沒簽完的（{count} 份）', { count: drafts.length }) : tr('繼續上次沒簽完的')}
              onPress={() => setScreen('drafts')}
              testID="simple-resume-draft"
            />
            <HomeListRow
              icon="settings-outline"
              label={tr('設定')}
              onPress={() => { setMessage(''); setScreen('settings'); }}
              testID="simple-open-settings"
              last
            />
          </View>
          {uploading && <Text style={styles.body}>{tr('正在讀取檔案，請等一下…')}</Text>}
          {pdfExtractStatusCard}
            {photoOcrStatusCard}
          {photoOcrStatusCard}
          {!!message && <Text style={styles.errorText}>{message}</Text>}
        </ScrollView>
        {paywallModal}
      </View>
    );
  }

  // ---------- 設定 ----------
  if (screen === 'settings') {
    const remaining = signingsRemaining(unlockState);
    return (
      <View style={styles.page} testID="simple-settings">
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}>
          <Text style={styles.title}>{tr('設定')}</Text>
          <Text style={styles.label}>{tr('介面語言')}</Text>
          {settingChips(
            [
              { id: null, label: tr('自動（跟裝置）') },
              { id: 'zh-TW', label: '繁體中文' },
              { id: 'en', label: 'English' },
              { id: 'ja', label: '日本語' },
            ],
            settings.uiLocaleOverride,
            (id) => updateSettings({ ...settings, uiLocaleOverride: id as UiLocale | null }),
            'simple-settings-locale',
          )}
          <Text style={styles.label}>{tr('文件辨識語言')}</Text>
          <Text style={styles.microcopy}>{tr('辨識合約照片時，用文件的語言來辨識，跟介面語言分開設定。')}</Text>
          {settingChips(
            OCR_DOCUMENT_LANGUAGES.map((entry) => ({ id: entry.id as string | null, label: entry.label })),
            ocrLanguage,
            (id) => updateSettings({ ...settings, ocrLanguageOverride: id as OcrDocumentLanguageId | null }),
            'simple-settings-ocr',
          )}
          <Text style={styles.label}>{tr('市場（身分證欄位）')}</Text>
          <Text style={styles.microcopy}>{tr('台灣合約需要身分證字號並驗證檢查碼；日本不蒐集個人編號，身分證欄位不顯示；其他市場為選填、不驗證格式。')}</Text>
          {settingChips(
            [
              { id: 'TW', label: tr('台灣') },
              { id: 'JP', label: tr('日本') },
              { id: 'GLOBAL', label: tr('全球／其他') },
            ],
            market,
            (id) => updateSettings({ ...settings, marketOverride: id as MarketId | null }),
            'simple-settings-market',
          )}
          <Text style={styles.label}>{tr('完整版')}</Text>
          {unlockState.unlocked ? (
            <Text style={styles.body}>{tr('已解鎖（完整版）')}</Text>
          ) : (
            <View style={styles.stack}>
              <Text style={styles.body}>
                {remaining !== null && remaining > 0
                  ? tr('免費簽署還剩 {count} 次', { count: remaining })
                  : tr('免費簽署已用完')}
              </Text>
              <BigButton
                label={`${tr('購買完整版')}（${unlockPriceLabel}）`}
                onPress={() => void buyUnlock()}
                testID="simple-settings-buy"
              />
              <BigButton
                label={tr('恢復購買')}
                onPress={() => void restoreUnlock()}
                testID="simple-settings-restore"
                variant="secondary"
              />
            </View>
          )}
          {!!message && <Text style={styles.errorText}>{message}</Text>}
          <BigButton label={tr('回首頁')} onPress={goHome} testID="simple-settings-back" variant="secondary" />
        </ScrollView>
      </View>
    );
  }

  // ---------- 繼續上次沒簽完的 ----------
  if (screen === 'drafts') {
    return (
      <View style={styles.page} testID="simple-drafts">
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}>
          <Text style={styles.title}>{tr('沒簽完的合約')}</Text>
          {drafts.length === 0 && <Text style={styles.body}>{tr('目前沒有沒簽完的合約。')}</Text>}
          {drafts.length > 0 && (
            <Text style={styles.microcopy}>{tr('不要的合約往左滑可以刪除（會先跳出確認，不會按了就刪）。')}</Text>
          )}
          {drafts.map((draft) => (
            <Swipeable
              key={draft.id}
              friction={2}
              overshootRight={false}
              renderRightActions={() => swipeActions([
                {
                  label: tr('刪除'),
                  danger: true,
                  testID: `simple-draft-delete-${draft.id}`,
                  onPress: () => requestDeleteDraft(draft),
                },
              ])}
              rightThreshold={40}
            >
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  {(draft.uploadedFile?.fileName
                    ?? (draft.templateId ? i18nTypeSubtitle(uiLocale, draft.templateId) : ''))
                    || tr('合約')}
                </Text>
                <Text style={styles.microcopy}>{(typeof draft.contractText === 'string' ? draft.contractText : '').split('\n')[0] ?? ''}</Text>
                <BigButton label={tr('繼續簽這一份')} onPress={() => resumeDraft(draft)} testID={`simple-resume-${draft.id}`} />
              </View>
            </Swipeable>
          ))}
          <BigButton label={tr('回首頁')} onPress={goHome} testID="simple-back-home" variant="secondary" />
        </ScrollView>
        {deleteConfirmModal}
      </View>
    );
  }

  // ---------- 看已簽好的 ----------
  if (screen === 'saved') {
    return (
      <View style={styles.page} testID="simple-saved-list">
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}>
          <Text style={styles.title}>{tr('我的存檔合約')}</Text>
          {!!message && <Text style={styles.errorText}>{message}</Text>}
          {activeSaved.length === 0 && <Text style={styles.body}>{tr('還沒有存檔。簽好一份，按「存檔」就會出現在這裡。')}</Text>}
          {activeSaved.length > 0 && (
            <Text style={styles.microcopy}>{tr('往左滑可以封存或刪除（刪除會先跳出確認，不會按了就刪）。')}</Text>
          )}
          {activeSaved.length > 0 && (
            <CategoryChips
              includeAll
              locale={uiLocale}
              value={categoryFilter}
              onChange={setCategoryFilter}
              testIDPrefix="simple-filter-category"
            />
          )}
          {activeSaved.length > 0 && visibleActiveSaved.length === 0 && (
            <Text style={styles.body}>{tr('這個分類目前沒有合約。')}</Text>
          )}
          {visibleActiveSaved.map((entry) => (
            <Swipeable
              key={entry.storageKey}
              friction={2}
              overshootRight={false}
              renderRightActions={() => swipeActions([
                {
                  label: tr('封存'),
                  testID: `simple-archive-${entry.id}`,
                  onPress: () => archiveRecord(entry.id),
                },
                {
                  label: tr('刪除'),
                  danger: true,
                  testID: `simple-delete-${entry.id}`,
                  onPress: () => requestDeleteRecord(entry),
                },
              ])}
              rightThreshold={40}
            >
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{entry.displayTitle}</Text>
                <Text style={styles.microcopy}>
                  {i18nCategoryLabel(uiLocale, entry.category)}
                  {entry.savedAt ? ` · ${new Date(entry.savedAt).toLocaleString(localeTag)}` : ''}
                  {entry.hasPdf ? tr(' · 有 PDF') : ''}{entry.hasVideo ? tr(' · 有錄影') : ''}
                </Text>
                <BigButton
                  label={tr('打開看')}
                  onPress={() => { void openSavedRecord(entry); }}
                  testID={`simple-view-${entry.id}`}
                />
              </View>
            </Swipeable>
          ))}
          {archivedSaved.length > 0 && (
            <BigButton
              label={tr('封存區（{count} 份）', { count: archivedSaved.length })}
              onPress={() => setScreen('archived')}
              testID="simple-open-archived"
              variant="secondary"
            />
          )}
          <BigButton label={tr('回首頁')} onPress={goHome} testID="simple-back-home" variant="secondary" />
        </ScrollView>
        {deleteConfirmModal}
      </View>
    );
  }

  // ---------- 封存區 ----------
  if (screen === 'archived') {
    return (
      <View style={styles.page} testID="simple-archived-list">
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}>
          <Text style={styles.title}>{tr('封存區')}</Text>
          {!!message && <Text style={styles.errorText}>{message}</Text>}
          <Text style={styles.microcopy}>{tr('封存的合約不會出現在主列表，檔案都還在；往左滑可以還原或刪除（刪除會先跳出確認）。')}</Text>
          {archivedSaved.length === 0 && <Text style={styles.body}>{tr('目前沒有封存的合約。')}</Text>}
          {archivedSaved.length > 0 && (
            <CategoryChips
              includeAll
              locale={uiLocale}
              value={categoryFilter}
              onChange={setCategoryFilter}
              testIDPrefix="simple-filter-category-archived"
            />
          )}
          {archivedSaved.length > 0 && visibleArchivedSaved.length === 0 && (
            <Text style={styles.body}>{tr('這個分類目前沒有封存的合約。')}</Text>
          )}
          {visibleArchivedSaved.map((entry) => (
            <Swipeable
              key={entry.storageKey}
              friction={2}
              overshootRight={false}
              renderRightActions={() => swipeActions([
                {
                  label: tr('還原'),
                  testID: `simple-unarchive-${entry.id}`,
                  onPress: () => unarchiveRecord(entry.id),
                },
                {
                  label: tr('刪除'),
                  danger: true,
                  testID: `simple-archived-delete-${entry.id}`,
                  onPress: () => requestDeleteRecord(entry),
                },
              ])}
              rightThreshold={40}
            >
              <View style={styles.card}>
                <Text style={styles.cardTitle}>{entry.displayTitle}</Text>
                <Text style={styles.microcopy}>
                  {i18nCategoryLabel(uiLocale, entry.category)}
                  {entry.savedAt ? ` · ${new Date(entry.savedAt).toLocaleString(localeTag)}` : ''}
                  {entry.hasPdf ? tr(' · 有 PDF') : ''}{entry.hasVideo ? tr(' · 有錄影') : ''}
                </Text>
                <BigButton
                  label={tr('打開看')}
                  onPress={() => { void openSavedRecord(entry); }}
                  testID={`simple-view-archived-${entry.id}`}
                />
              </View>
            </Swipeable>
          ))}
          <BigButton label={tr('回我的存檔合約')} onPress={() => setScreen('saved')} testID="simple-archived-back" variant="secondary" />
        </ScrollView>
        {deleteConfirmModal}
      </View>
    );
  }

  // ---------- 打開一份已簽好的來看 ----------
  if (screen === 'view-saved' && viewing) {
    return (
      <View style={styles.page} testID="simple-view-saved">
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}>
          <Text style={styles.title}>{tr('簽好了')}</Text>
          <Text style={styles.sectionTitle}>{simpleRecordDisplayTitle(viewing)}</Text>
          <Text style={styles.microcopy}>{tr('分類：{category}', { category: i18nCategoryLabel(uiLocale, simpleRecordCategory(viewing)) })}</Text>
          <View testID="simple-saved-checklist">
            <SavedChecklist record={viewing} locale={uiLocale} />
          </View>
          <RecordFiles record={viewing} onOpenFile={openPreview} onShareFile={(uri, label) => void shareFile(uri, label)} onExportRecord={(rec) => void exportRecordFiles(rec)} locale={uiLocale} />
          <Text style={styles.sectionTitle}>{tr('合約內容')}</Text>
          <ContractPaper text={viewing.contractText} locale={uiLocale} />
          <Text style={styles.sectionTitle}>{tr('第一方簽名')}</Text>
          {viewing.firstPartySignature && <SignatureImage svg={viewing.firstPartySignature.svg} />}
          <Text style={styles.sectionTitle}>{tr('另一方簽名')}</Text>
          {viewing.secondPartySignature && <SignatureImage svg={viewing.secondPartySignature.svg} />}
          {/* 有合成證據影片時，原始錄影已收在檔案區的摺疊區，這裡不再重複內嵌；
              沒有合成片時才直接顯示原始錄影，避免唯一的影片證據沒入口。 */}
          {!viewing.compositeVideoUri && (
            <>
              <Text style={styles.sectionTitle}>{tr('簽名過程錄影')}</Text>
              {viewing.videoUri
                ? <SavedVideoPlayer uri={viewing.videoUri} />
                : <Text style={styles.body}>{tr('沒有錄影。')}</Text>}
            </>
          )}
          {!!message && <Text style={styles.errorText}>{message}</Text>}
          <BigButton
            label={tr('重新命名／改分類')}
            onPress={() => openRename(viewing)}
            testID="simple-rename-open"
            variant="secondary"
          />
          <BigButton label={tr('回我的存檔合約')} onPress={() => setScreen('saved')} variant="secondary" />
        </ScrollView>
        {previewModal}
        {renameModal}
      </View>
    );
  }

  // ---------- 流程：一次只顯示當前步驟 ----------
  const type = getSimpleContractType(flow.templateId ?? '');
  // done 頁用存檔時回傳的真實紀錄（有證據影片與螢幕錄影）；還沒存過
  // （例如直接進到 done 的例外路徑）才用 flow 現場拼一份。
  const doneRecord: SimpleSavedRecord = lastSavedRecord ?? {
    id: flow.id,
    templateId: flow.templateId,
    title: simpleDefaultRecordTitle(flow),
    category: simpleRecordCategoryForTemplate(flow.templateId),
    fields: flow.fields,
    contractText: flow.contractText,
    version: flow.version,
    versions: flow.versions,
    firstPartySignature: flow.firstPartySignature,
    secondPartySignature: flow.secondPartySignature,
    secondPartyChecks: flow.secondPartyChecks,
    videoUri: flow.videoUri,
    compositeVideoUri: null,
    screenVideoUri: null,
    compositeSource: null,
    contractDate: flow.contractDate,
    uploadedFile: flow.uploadedFile,
    pdfUri: flow.pdfUri,
    savedAt: flow.savedAt ?? new Date().toISOString(),
  };

  // 上一步：簽署開始前的步驟都可退回修改（retreat 規則在 lib 層，
  // 退回時該清的簽名與勾選會清掉）；record/save/done 不給返回。
  const backButton = (
    <BigButton
      label={tr('上一步')}
      onPress={() => advance((current) => retreatSimpleFlow(current))}
      testID="simple-back-step"
      variant="secondary"
    />
  );

  return (
    <View style={styles.page} testID="simple-flow">
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!padSigning}
      >
        {!!stepNumber && <StepDots step={stepNumber} locale={uiLocale} />}

        {flow.step === 'type' && (
          <View style={styles.stack}>
            <Text style={styles.title}>{tr('這次是哪一種合約？')}</Text>
            <View style={styles.typeGrid}>
              {listSimpleContractTypes().map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => advance(() => pickSimpleContractType(flow, item.id))}
                  style={({ pressed }) => [styles.typeCard, pressed && styles.bigButtonPressed]}
                  testID={`simple-type-${item.id}`}
                >
                  <View style={styles.typeCardIcon}>
                    <Ionicons name={TYPE_ICONS[item.id] ?? 'document-text-outline'} size={22} color={GREEN} />
                  </View>
                  <Text style={styles.typeCardTitle}>{i18nTypeTitle(uiLocale, item.id) || item.title}</Text>
                  <Text style={styles.typeCardSub}>{i18nTypeSubtitle(uiLocale, item.id) || item.subtitle}</Text>
                </Pressable>
              ))}
            </View>
            <BigButton
              label={tr('上傳我的合約')}
              sublabel={tr('PDF、Word、文字檔，上傳後可修改')}
              onPress={() => void uploadContract()}
              testID="simple-upload-in-type"
              variant="secondary"
            />
            <View style={styles.row}>
              <View style={styles.rowHalf}>
                <BigButton label={tr('拍照合約')} onPress={() => void photoContract(true)} testID="simple-photo-in-type" variant="secondary" />
              </View>
              <View style={styles.rowHalf}>
                <BigButton label={tr('選合約照片')} onPress={() => void photoContract(false)} testID="simple-photo-library-in-type" variant="secondary" />
              </View>
            </View>
            {uploading && <Text style={styles.body}>{tr('正在讀取檔案，請等一下…')}</Text>}
            {pdfExtractStatusCard}
            {!!message && <Text style={styles.errorText}>{message}</Text>}
          </View>
        )}

        {flow.step === 'fill' && type && (
          <View style={styles.stack}>
            <Text style={styles.title}>{isUpload ? tr('上傳的合約') : (i18nTypeSubtitle(uiLocale, type.id) || type.subtitle)}</Text>
            <Text style={styles.subtitle}>
              {isUpload
                ? flow.uploadedFile?.kind === 'pdf'
                  ? pdfTextExtracted
                    ? tr('PDF 文字已擷取成合約內文，這是目前版本，可以編輯內容。')
                    : tr('以下就是你上傳的合約原件。')
                  : flow.uploadedFile?.kind === 'photo' && photoTextExtracted
                    ? tr('照片文字已自動辨識成合約內文，這是目前版本，可以編輯內容。')
                    : tr('確認內容，要改文字按「編輯合約文字」。')
                : tr('填一填，合約內文會自動帶進去。')}
            </Text>
            {flow.uploadedFile && (
              <View style={styles.fileCard}>
                <Text style={styles.fileLabel}>{flow.uploadedFile.fileName}</Text>
                <Text style={styles.microcopy}>
                  {flow.uploadedFile.kind === 'pdf' && (pdfTextExtracted
                    ? tr('已擷取 PDF 文字成為合約內文（目前版本），可以編輯；按「完成」存檔後，「打開合約 PDF」會照目前文字更新。上傳原件另外保存、不會被改寫。')
                    : tr('原件不會被改寫，簽名與錄影會另存成簽署紀錄。'))}
                  {flow.uploadedFile.kind === 'docx' && tr('Word 文字已抽出，可直接修改；原件一併保存。')}
                  {flow.uploadedFile.kind === 'txt' && tr('文字檔內容可直接修改；原件一併保存。')}
                  {flow.uploadedFile.kind === 'photo' && (photoTextExtracted
                    ? tr('已自動辨識照片文字成為合約內文（目前版本），可以編輯；按「完成」存檔後，「打開合約 PDF」會照目前文字更新。照片原件（共 {count} 張）另外保存、不會被改寫。', { count: uploadedPhotos.length })
                    : tr('照片原件一併保存（共 {count} 張）；自動辨識的文字不足，請在下方把合約內容打好或貼上，可修改。用 iPhone 照片「原況文字」長按文字即可複製。', { count: uploadedPhotos.length }))}
                </Text>
                {flow.uploadedFile.kind === 'photo' && uploadedPhotos.map((photo, index) => (
                  photo.uri ? (
                    <Pressable
                      key={`${photo.uri}-${index}`}
                      accessibilityRole="button"
                      onPress={() => openPreview({
                        uri: photo.uri ?? '',
                        label: uploadedPhotos.length > 1
                          ? tr('合約照片（第 {n} 張，共 {total} 張）', { n: index + 1, total: uploadedPhotos.length })
                          : (photo.fileName ?? tr('合約照片')),
                        kind: 'photo',
                      })}
                    >
                      <Image source={{ uri: photo.uri }} style={styles.photoPreview} resizeMode="contain" />
                    </Pressable>
                  ) : null
                ))}
                {!!flow.uploadedFile.uri && (
                  <View style={styles.row}>
                    {textExtracted && (
                      <View style={styles.rowHalf}>
                        <BigButton
                          label={tr('打開合約 PDF')}
                          sublabel={tr('目前版本')}
                          onPress={() => void openCurrentPdf()}
                          testID="simple-open-current-pdf"
                          variant="secondary"
                        />
                      </View>
                    )}
                    {(flow.uploadedFile.kind === 'pdf' || flow.uploadedFile.kind === 'photo') && (
                      <View style={styles.rowHalf}>
                        <BigButton
                          label={flow.uploadedFile.kind === 'pdf'
                            ? pdfTextExtracted ? tr('打開上傳原件') : tr('打開合約 PDF')
                            : tr('打開原件')}
                          onPress={() => openPreview({
                            uri: flow.uploadedFile?.uri ?? '',
                            label: flow.uploadedFile?.fileName ?? tr('合約原件'),
                            kind: flow.uploadedFile?.kind ?? 'pdf',
                          })}
                          testID="simple-open-original"
                          variant="secondary"
                        />
                      </View>
                    )}
                    {!textExtracted && (
                      <View style={styles.rowHalf}>
                        <BigButton
                          label={tr('分享原件')}
                          onPress={() => void shareFile(flow.uploadedFile?.uri ?? '', flow.uploadedFile?.fileName ?? tr('合約原件'))}
                          testID="simple-share-original"
                          variant="secondary"
                        />
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
            {marketAdjustedFields(type.fields, market).map((field) => (
              <View key={field.id}>
                <Text style={styles.label}>
                  {tr(field.label)}
                  {field.required && <Text style={styles.requiredMark}> {tr('＊必填')}</Text>}
                </Text>
                <TextInput
                  accessibilityLabel={tr(field.label)}
                  autoCapitalize={field.kind === 'idNumber' ? 'characters' : undefined}
                  autoCorrect={field.kind === 'idNumber' || field.kind === 'phone' ? false : undefined}
                  keyboardType={field.kind === 'money'
                    ? 'numeric'
                    : field.kind === 'phone'
                      ? 'phone-pad'
                      : 'default'}
                  maxLength={field.kind === 'idNumber' && idMode === 'taiwan' ? 10 : undefined}
                  multiline={field.id === 'purpose'}
                  onChangeText={(value) => {
                    try {
                      // 同 advance：先算完才 setFlow。欄位驗證的 throw
                      // 若進 updater，會被 React 延後成 render 例外、
                      // 整頁跳錯誤頁（2026-12-26 根治稽核）。
                      setFlow(setSimpleFlowField(flowRef.current, field.id, value));
                      setMessage('');
                    } catch (error) {
                      setMessage(resolveUserErrorMessage('field-input', error, tr('這個欄位填錯了。')));
                    }
                  }}
                  onSubmitEditing={() => Keyboard.dismiss()}
                  placeholder={field.placeholder ? tr(field.placeholder) : undefined}
                  placeholderTextColor="#9db3a8"
                  returnKeyType="done"
                  style={[styles.input, field.id === 'purpose' && styles.inputMultiline]}
                  testID={`simple-field-${field.id}`}
                  value={flow.fields[field.id] ?? ''}
                />
              </View>
            ))}
            {!isUpload && (
              <View>
                <Text style={styles.label}>{tr('立約日期')}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const [y, m, d] = (flow.contractDate || '').split('-').map(Number);
                    setDateDraft({ year: y || 2026, month: m || 1, day: d || 1 });
                    setDatePickerOpen(true);
                  }}
                  style={styles.input}
                  testID="simple-contract-date"
                >
                  <Text style={styles.dateValue}>{rocDateLabel(flow.contractDate, uiLocale)}</Text>
                </Pressable>
                <Text style={styles.microcopy}>{tr('自動帶今天的日期，點一下就能改。')}</Text>
              </View>
            )}
            {isScannedPdf ? (
              <View style={styles.fileCard} testID="simple-scanned-notice">
                <Text style={styles.fileLabel}>{tr('這份 PDF 沒有文字層')}</Text>
                <Text style={styles.microcopy}>
                  {tr('這份 PDF 是掃描影像，沒有文字層，無法在 App 內編輯內容，只能檢視原件並簽署存證。請按「打開合約 PDF」逐頁看完原件，再進行下一步。')}
                </Text>
              </View>
            ) : (
              <>
                <Text style={styles.label}>{tr('合約內文')}</Text>
                {editingText ? (
                  <TextInput
                    accessibilityLabel={tr('合約內文')}
                    multiline
                    onChangeText={(value) => setFlow((current) => setSimpleContractText(current, value))}
                    style={styles.contractInput}
                    testID="simple-contract-editor"
                    textAlignVertical="top"
                    value={flow.contractText}
                  />
                ) : (
                  <ContractPaper text={flow.contractText} testID="simple-contract-preview" locale={uiLocale} />
                )}
                {editingText ? (
                  <View style={styles.stack}>
                    <BigButton
                      label={tr('完成')}
                      onPress={() => void finishEditingText()}
                      testID="simple-edit-done"
                    />
                    {!isUpload && (
                      <Pressable
                        onPress={() => {
                          setFlow((current) => freezeSimpleContractVersion(resetSimpleContractText(current)));
                          Keyboard.dismiss();
                          setEditingText(false);
                        }}
                        testID="simple-restore-auto-text"
                      >
                        <Text style={styles.linkText}>{tr('恢復自動帶入（不要手改的文字）')}</Text>
                      </Pressable>
                    )}
                  </View>
                ) : (
                  <BigButton
                    label={tr('編輯合約文字')}
                    onPress={() => setEditingText(true)}
                    testID="simple-toggle-edit-text"
                    variant="secondary"
                  />
                )}
              </>
            )}
            {!!message && <Text style={styles.errorText}>{message}</Text>}
            {!canLeaveFillStep(flow, { idNumberMode: idMode }) && (
              <Text style={styles.body}>
                {tr('還沒填完：{list}', {
                  list: simpleFlowMissingFields(flow, { idNumberMode: idMode })
                    .map((name) => (name.endsWith('（格式不正確）')
                      ? `${tr(name.slice(0, -'（格式不正確）'.length))}${tr('（格式不正確）')}`
                      : tr(name)))
                    .join(i18nListJoiner(uiLocale)),
                })}
              </Text>
            )}
          </View>
        )}

        {flow.step === 'first-sign' && (
          <View style={styles.stack}>
            <Text style={styles.title}>{tr('第一方簽名')}</Text>
            <Text style={styles.subtitle}>{tr('訂閱者（第一方）請先在下面簽名，簽好再打勾。')}</Text>
            {!flow.firstPartySignature ? (
              <SignaturePad
                label={tr('第一方簽名')}
                locale={uiLocale}
                onSigned={(signature) => {
                  try {
                    // 先算完才 setFlow（updater 例外會變 render 例外，
                    // 2026-12-26 根治稽核）。
                    setFlow(setFirstPartySignature(flowRef.current, signature));
                    setMessage('');
                  } catch (error) {
                    setMessage(resolveUserErrorMessage('first-signature', error, tr('請先在簽名框裡簽名。')));
                  }
                }}
                onSigningChange={setPadSigning}
              />
            ) : (
              <View style={styles.stack}>
                <Text style={styles.signedBanner}>{tr('✓ 第一方已簽好')}</Text>
                <SignatureImage svg={flow.firstPartySignature.svg} />
                <ConsentChecks
                  title={tr('簽名前確認')}
                  checks={FIRST_PARTY_CHECKS}
                  values={flow.firstPartyChecks}
                  testIdPrefix="simple-first-check"
                  onToggle={toggleFirstCheck}
                  locale={uiLocale}
                />
              </View>
            )}
            {!!message && <Text style={styles.errorText}>{message}</Text>}
          </View>
        )}

        {flow.step === 'second-read' && (
          <View style={styles.stack}>
            <Text style={styles.title}>{tr('另一方看合約')}</Text>
            <Text style={styles.subtitle}>
              {tr('請把手機拿給另一方。另一方把合約滑到最底看完，才能打勾。')}
            </Text>
            {secondReadPresentation.pdfAction && (
              <BigButton
                label={tr('打開合約 PDF 逐頁看')}
                onPress={() => {
                  // 擷取到文字的：另一方要看的是目前版本（就是他要同意的
                  // 文字）；掃描型的沒有文字版，只能看原件。
                  if (secondReadPresentation.pdfAction === 'current-pdf') {
                    void openCurrentPdf();
                    return;
                  }
                  openPreview({
                    uri: flow.uploadedFile?.uri ?? '',
                    label: flow.uploadedFile?.fileName ?? tr('合約 PDF'),
                    kind: 'pdf',
                  });
                }}
                testID="simple-open-pdf-read"
                variant="coral"
              />
            )}
            {/* 照片合約在這一步只呈現定稿文字（下方 ContractPaper）：
                照片原件不 inline 排進本文——另一方要看的是改完的合約，
                原件只在紀錄詳情的「上傳原件」入口開啟（lib 的
                simpleSecondReadPresentation 釘住這個決定）。 */}
            <ScrollView
              nestedScrollEnabled
              onContentSizeChange={(_width, height) => {
                readContentHeightRef.current = height;
                maybeMarkRead();
              }}
              onLayout={(event) => {
                readViewportHeightRef.current = event.nativeEvent.layout.height;
                maybeMarkRead();
              }}
              onScroll={handleSecondReadScroll}
              scrollEventThrottle={16}
              style={styles.contractScroll}
              testID="simple-second-read-scroll"
            >
              <ContractPaper text={secondReadPresentation.text} locale={uiLocale} />
            </ScrollView>
            {!flow.secondPartyReadContract && (
              <Text style={styles.body} testID="simple-read-hint">
                {tr('還沒看到最下面：請繼續往下滑，滑到底才能打勾。')}
              </Text>
            )}
            {flow.secondPartyReadContract && (
              <View style={styles.stack}>
                <Text style={styles.signedBanner}>{tr('✓ 已經看到最下面了，現在可以打勾。')}</Text>
                <ConsentChecks
                  title={tr('簽名前確認')}
                  checks={SECOND_PARTY_CHECKS}
                  values={flow.secondPartyChecks}
                  testIdPrefix="simple-check"
                  onToggle={toggleSecondCheck}
                  locale={uiLocale}
                />
              </View>
            )}
            {!!message && <Text style={styles.errorText}>{message}</Text>}
          </View>
        )}

        {flow.step === 'start-sign' && (
          <View style={styles.stack}>
            <Text style={styles.title}>{tr('開始簽名')}</Text>
            <Text style={styles.subtitle}>
              {tr('按下面這個大按鈕，攝影機會打開，錄下另一方簽名的過程。第一方請在旁邊看著。')}
            </Text>
            {!!message && <Text style={styles.errorText}>{message}</Text>}
          </View>
        )}

        {flow.step === 'record' && (
          <View style={styles.stack}>
            <Text style={styles.title}>{tr('錄下簽名過程')}</Text>
            <Text style={styles.subtitle}>
              {recordPhase === 'recording'
                ? tr('錄影中：小窗要看到臉，在下面簽名。')
                : recordPhase === 'stopping'
                  ? tr('正在存影片，請等一下…')
                  : tr('按「開始錄影」後，另一方在鏡頭前面簽名。')}
            </Text>
            <View style={styles.recordArea}>
            <View
              style={[styles.cameraWrap, recordPhase === 'recording' && styles.cameraWrapPip]}
              testID="simple-camera-preview"
            >
              {permission?.granted ? (
                <CameraView
                  ref={cameraRef}
                  facing={SIMPLE_SIGNING_CAMERA_FACING}
                  mode="video"
                  mute
                  onCameraReady={() => setCameraReady(true)}
                  onMountError={() => setCameraError(tr('相機打不開，請關掉其他使用相機的 App 再試。'))}
                  style={styles.camera}
                />
              ) : (
                <Text style={styles.body}>{tr('需要打開相機，才能錄下簽名過程。')}</Text>
              )}
              {recordPhase === 'recording' && (
                <View style={[styles.recordBadge, styles.recordBadgePip]} testID="simple-recording-badge">
                  <View style={styles.recordDot} />
                  <Text style={styles.recordBadgeText}>{tr('錄影中')}</Text>
                </View>
              )}
            </View>
            {recordPhase === 'idle' && !flow.videoUri && (
              cameraReady || !permission?.granted ? (
                <BigButton
                  label={tr('開始錄影')}
                  onPress={() => void startRecording()}
                  testID="simple-start-recording"
                  variant="coral"
                />
              ) : (
                <Text style={styles.body}>{tr('相機準備中，畫面出現後就能開始錄影…')}</Text>
              )
            )}
            {recordPhase === 'recording' && !flow.secondPartySignature && (
              <View style={[styles.stack, styles.padWithCamera]}>
                <SignaturePad
                  label={tr('另一方簽名（錄影中）')}
                  confirmLabel={tr('簽好了，停止錄影')}
                  locale={uiLocale}
                  onSigned={(signature) => {
                    try {
                      // 先算完才 setFlow（updater 例外會變 render 例外，
                      // 2026-12-26 根治稽核）；簽名沒收成功就不停錄影，
                      // 讓使用者留在原步重簽，不往下走。
                      setFlow(setSecondPartySignature(flowRef.current, signature));
                    } catch (error) {
                      setMessage(resolveUserErrorMessage('second-signature', error, tr('請先在簽名框裡簽名。')));
                      return;
                    }
                    stopRecording(false);
                  }}
                  onSigningChange={setPadSigning}
                />
                <Pressable onPress={() => stopRecording(true)} testID="simple-cancel-recording">
                  <Text style={styles.linkText}>{tr('取消錄影，重新來')}</Text>
                </Pressable>
              </View>
            )}
            {recordPhase === 'recording' && !!flow.secondPartySignature && (
              <View style={styles.stack}>
                <Text style={styles.signedBanner}>{tr('✓ 另一方已簽好')}</Text>
                <SignatureImage svg={flow.secondPartySignature.svg} />
                <BigButton
                  label={tr('停止錄影')}
                  onPress={() => stopRecording(false)}
                  testID="simple-stop-recording"
                  variant="coral"
                />
                <Pressable onPress={() => stopRecording(true)} testID="simple-cancel-recording">
                  <Text style={styles.linkText}>{tr('取消錄影，重新來')}</Text>
                </Pressable>
              </View>
            )}
            {recordPhase === 'stopping' && (
              <Text style={styles.savingText} testID="simple-stopping">{tr('正在存影片，請等一下…')}</Text>
            )}
            </View>
            {!!cameraError && <Text style={styles.errorText}>{cameraError}</Text>}
            {!!message && <Text style={styles.body}>{message}</Text>}
          </View>
        )}

        {flow.step === 'save' && (
          <View style={styles.stack}>
            <Text style={styles.title}>{tr('存檔')}</Text>
            <Text style={styles.subtitle}>{tr('簽名和錄影都好了，按下面存起來，會自動產生簽好的合約 PDF。')}</Text>
            <Text style={styles.sectionTitle}>{tr('幫這份合約取個名字')}</Text>
            <Text style={styles.label}>{tr('分類')}</Text>
            <CategoryChips
              locale={uiLocale}
              value={saveCategory ?? simpleRecordCategoryForTemplate(flow.templateId)}
              onChange={(category) => {
                setSaveCategory(category);
                setSaveTitle((current) => simpleTitleAfterCategoryChange(current, flow, category));
              }}
              testIDPrefix="simple-save-category"
            />
            <Text style={styles.label}>{tr('名稱')}</Text>
            <TextInput
              accessibilityLabel={tr('紀錄名稱')}
              onChangeText={setSaveTitle}
              placeholder={tr('例如：租賃合約 · 陳小華')}
              style={styles.input}
              testID="simple-save-title"
              value={saveTitle}
            />
            <Text style={styles.microcopy}>{tr('先幫你帶好一個名稱，可以直接用，也可以改成你習慣的寫法；之後在存檔裡也能再改。')}</Text>
            <SavedChecklist record={{ videoUri: flow.videoUri, pdfUri: flow.pdfUri }} locale={uiLocale} />
            <ContractPaper text={flow.contractText} locale={uiLocale} />
            <Text style={styles.sectionTitle}>{tr('第一方簽名')}</Text>
            {flow.firstPartySignature && <SignatureImage svg={flow.firstPartySignature.svg} />}
            <Text style={styles.sectionTitle}>{tr('另一方簽名')}</Text>
            {flow.secondPartySignature && <SignatureImage svg={flow.secondPartySignature.svg} />}
            <Text style={styles.body}>{tr('簽名過程錄影：')}{flow.videoUri ? tr('已錄好') : tr('還沒有')}</Text>
            {!!message && <Text style={styles.body}>{message}</Text>}
            {saving ? (
              <Text style={styles.savingText}>{tr('正在存檔並產生 PDF，請等一下…')}</Text>
            ) : (
              <BigButton label={tr('存檔')} onPress={() => void saveRecord()} testID="simple-save-record" />
            )}
          </View>
        )}

        {flow.step === 'done' && (
          <View style={styles.stack} testID="simple-done">
            <Text style={styles.title}>{tr('簽好了！')}</Text>
            <View testID="simple-done-checklist">
              <SavedChecklist record={doneRecord} locale={uiLocale} />
            </View>
            <RecordFiles record={doneRecord} onOpenFile={openPreview} onShareFile={(uri, label) => void shareFile(uri, label)} onExportRecord={(rec) => void exportRecordFiles(rec)} locale={uiLocale} />
            <Text style={styles.sectionTitle}>{tr('合約內容')}</Text>
            <ContractPaper text={flow.contractText} locale={uiLocale} />
            <Text style={styles.sectionTitle}>{tr('第一方簽名')}</Text>
            {flow.firstPartySignature && <SignatureImage svg={flow.firstPartySignature.svg} />}
            <Text style={styles.sectionTitle}>{tr('另一方簽名')}</Text>
            {flow.secondPartySignature && <SignatureImage svg={flow.secondPartySignature.svg} />}
            {/* 同 view-saved：有合成證據影片時不在下方重複內嵌原始錄影。 */}
            {!doneRecord.compositeVideoUri && (
              <>
                <Text style={styles.sectionTitle}>{tr('簽名過程錄影')}</Text>
                {flow.videoUri
                  ? <SavedVideoPlayer uri={flow.videoUri} />
                  : <Text style={styles.body}>{tr('沒有錄影。')}</Text>}
              </>
            )}
            {!!message && <Text style={styles.body}>{message}</Text>}
            <BigButton
              label={tr('看全部存檔合約')}
              onPress={() => { void loadLists(); setScreen('saved'); }}
              testID="simple-done-saved-list"
            />
            <BigButton label={tr('回首頁')} onPress={goHome} testID="simple-done-home" variant="secondary" />
          </View>
        )}

        {flow.step !== 'type' && flow.step !== 'done' && (
          <Pressable onPress={goHome} testID="simple-back-home-flow">
            <Text style={styles.linkText}>{tr('回首頁（這份會先存成草稿）')}</Text>
          </Pressable>
        )}
      </ScrollView>
      {(flow.step === 'fill' || flow.step === 'first-sign' || flow.step === 'second-read' || flow.step === 'start-sign') && (
        <View style={[styles.ctaBar, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <View style={styles.ctaBack}>{backButton}</View>
          {flow.step === 'fill' && (
            <View style={styles.ctaMain}>
              <BigButton
                label={tr('下一步：第一方簽名')}
                onPress={() => void advanceFromFill()}
                testID="simple-fill-next"
              />
            </View>
          )}
          {flow.step === 'start-sign' && (
            <View style={styles.ctaMain}>
              <BigButton
                label={tr('開始簽名')}
                sublabel={tr('前鏡頭錄影，另一方在鏡頭前簽')}
                onPress={() => advance((current) => advanceSimpleFlow(current))}
                testID="simple-start-signing"
                variant="coral"
              />
            </View>
          )}
          {flow.step !== 'fill' && flow.step !== 'start-sign' && <View style={styles.ctaMain} />}
        </View>
      )}
      <Modal
        animationType="slide"
        onRequestClose={() => setDatePickerOpen(false)}
        transparent
        visible={datePickerOpen}
      >
        <View style={styles.dateModalBackdrop}>
          <View style={styles.dateModalCard} testID="simple-date-picker">
            <Text style={styles.previewTitle}>{tr('選立約日期')}</Text>
            <View style={styles.row}>
              <DateColumn
                title={uiLocale === 'zh-TW' ? tr('年（民國）') : tr('年')}
                values={Array.from({ length: 16 }, (_, i) => 2020 + i)}
                selected={dateDraft.year}
                format={(value) => (uiLocale === 'zh-TW'
                  ? `${value - 1911} 年`
                  : uiLocale === 'ja' ? `${value}年` : `${value}`)}
                onSelect={(value) => setDateDraft((current) => ({ ...current, year: value }))}
              />
              <DateColumn
                title={tr('月')}
                values={Array.from({ length: 12 }, (_, i) => i + 1)}
                selected={dateDraft.month}
                format={(value) => (uiLocale === 'zh-TW' ? `${value} 月` : uiLocale === 'ja' ? `${value}月` : `${value}`)}
                onSelect={(value) => setDateDraft((current) => ({ ...current, month: value }))}
              />
              <DateColumn
                title={tr('日')}
                values={Array.from(
                  { length: new Date(dateDraft.year, dateDraft.month, 0).getDate() },
                  (_, i) => i + 1,
                )}
                selected={Math.min(
                  dateDraft.day, new Date(dateDraft.year, dateDraft.month, 0).getDate())}
                format={(value) => (uiLocale === 'zh-TW' ? `${value} 日` : uiLocale === 'ja' ? `${value}日` : `${value}`)}
                onSelect={(value) => setDateDraft((current) => ({ ...current, day: value }))}
              />
            </View>
            <View style={styles.row}>
              <View style={styles.rowHalf}>
                <BigButton label={tr('取消')} onPress={() => setDatePickerOpen(false)} testID="simple-date-cancel" variant="secondary" />
              </View>
              <View style={styles.rowHalf}>
                <BigButton label={tr('確定')} onPress={confirmContractDate} testID="simple-date-confirm" />
              </View>
            </View>
          </View>
        </View>
      </Modal>
      {previewModal}
      {paywallModal}
      {pdfExtractJob && (
        <PdfTextExtractor
          pdfBase64={pdfExtractJob.base64}
          documentVersion={pdfExtractJob.version}
          assetMode={pdfExtractJob.mode}
          onText={(pages) => settlePdfExtract({ pages })}
          onError={(message) => settlePdfExtract({ error: new Error(message) })}
          onProgress={(pageNumber, numPages) => setPdfExtractProgress({ page: pageNumber, total: numPages })}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: CREAM },
  content: { padding: 24, gap: 20, paddingBottom: 64 },
  stack: { gap: 16 },
  brand: { alignItems: 'center', gap: 12, paddingTop: 16, paddingBottom: 8 },
  // 新 Logo 本身就是滿版深藍底的方形磚，不再墊白色印章底座：
  // 直接以圓角方形磚呈現，只留柔影讓它浮在奶油底上。
  logoSeal: {
    borderRadius: 26,
    shadowColor: GREEN_DARK, shadowOpacity: 0.16, shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  logo: { width: 96, height: 96, borderRadius: 26 },
  brandName: { fontSize: 30, fontWeight: '800', color: GREEN_DARK, letterSpacing: 2 },
  brandTagline: { fontSize: 16, color: MUTED, letterSpacing: 3 },
  brandRule: { width: 44, height: 2, borderRadius: 1, backgroundColor: GREEN, marginTop: 6, opacity: 0.55 },
  title: { fontSize: 29, fontWeight: '800', color: GREEN_DARK, letterSpacing: 0.3 },
  subtitle: { fontSize: 16, color: MUTED, lineHeight: 25 },
  sectionTitle: { fontSize: 18, fontWeight: '700', color: GREEN_DARK, marginTop: 16, letterSpacing: 0.5 },
  body: { fontSize: 16, color: GREEN_DARK, lineHeight: 26 },
  label: { fontSize: 16, fontWeight: '700', color: GREEN_DARK },
  requiredMark: { fontSize: 14, fontWeight: '700', color: '#b00020' },
  microcopy: { fontSize: 13, color: MUTED, lineHeight: 20 },
  errorText: { fontSize: 15, color: '#b00020', lineHeight: 23 },
  linkText: { fontSize: 15, color: GREEN, fontWeight: '600', textAlign: 'center', paddingVertical: 12 },
  savingText: { fontSize: 17, fontWeight: '700', color: GREEN, textAlign: 'center', paddingVertical: 14 },
  signedBanner: {
    fontSize: 16, fontWeight: '700', color: GREEN_DARK, backgroundColor: TINT,
    borderRadius: 12, padding: 14, overflow: 'hidden',
  },
  bigButton: {
    backgroundColor: GREEN,
    borderRadius: 16,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 13,
    shadowColor: GREEN_DARK,
    shadowOpacity: 0.10,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  bigButtonInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  bigButtonTextWrap: { alignItems: 'center' },
  bigButtonSecondary: {
    backgroundColor: '#fff',
    borderColor: LINE,
    borderWidth: 1,
    shadowOpacity: 0.05,
  },
  // 主要行動（開始簽名、開始錄影、簽好了）：用最深的中性深綠，
  // 與一般綠按鈕拉開層次，全 App 仍是單一色系。
  bigButtonCoral: { backgroundColor: GREEN_DARK },
  // 刪除確認框的確認鍵：全 App 唯一的紅色按鈕，只出現在刪除確認框裡。
  bigButtonDanger: { backgroundColor: '#b00020' },
  bigButtonPressed: { opacity: 0.82 },
  bigButtonText: { color: '#fff', fontSize: 19, fontWeight: '700', textAlign: 'center', letterSpacing: 0.5 },
  bigButtonTextSecondary: { color: GREEN_DARK },
  bigButtonSub: { color: '#dcebe2', fontSize: 13, marginTop: 3, textAlign: 'center' },
  bigButtonSubSecondary: { color: MUTED },
  actionCard: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1, borderRadius: 18,
    paddingHorizontal: 20, paddingVertical: 20,
    shadowColor: GREEN_DARK, shadowOpacity: 0.06, shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  actionCardFilled: { backgroundColor: GREEN, borderColor: GREEN },
  actionIconWrap: {
    width: 52, height: 52, borderRadius: 16, backgroundColor: TINT,
    alignItems: 'center', justifyContent: 'center',
  },
  actionIconWrapFilled: { backgroundColor: 'rgba(255,255,255,0.18)' },
  actionTextWrap: { flex: 1, gap: 3 },
  actionTitle: { fontSize: 20, fontWeight: '800', color: GREEN_DARK, letterSpacing: 0.3 },
  actionTitleFilled: { color: '#ffffff' },
  actionSub: { fontSize: 13, color: MUTED, lineHeight: 19 },
  actionSubFilled: { color: 'rgba(255,255,255,0.82)' },
  listCard: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1, borderRadius: 18,
    paddingHorizontal: 18,
    shadowColor: GREEN_DARK, shadowOpacity: 0.05, shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 }, elevation: 1,
  },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 17 },
  listRowDivider: { borderBottomColor: LINE, borderBottomWidth: 1 },
  listRowLabel: { flex: 1, fontSize: 16, fontWeight: '600', color: GREEN_DARK },
  row: { flexDirection: 'row', gap: 12 },
  rowHalf: { flex: 1 },
  card: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1,
    borderRadius: 16, padding: 20, gap: 12,
    shadowColor: GREEN_DARK, shadowOpacity: 0.05, shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 }, elevation: 1,
  },
  cardTitle: { fontSize: 18, fontWeight: '700', color: GREEN_DARK },
  // 左滑動作列：貼在卡片右側、與卡片同高，圓角跟卡片一致。
  swipeActions: {
    flex: 1, flexDirection: 'row', alignItems: 'stretch', marginLeft: 10,
    borderRadius: 16, overflow: 'hidden',
  },
  swipeAction: { width: 78, alignItems: 'center', justifyContent: 'center' },
  swipeActionArchive: { backgroundColor: MUTED },
  swipeActionDelete: { backgroundColor: '#b00020' },
  swipeActionText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  typeCard: {
    flexBasis: '47%', flexGrow: 1, backgroundColor: '#fff', borderColor: LINE,
    borderWidth: 1, borderRadius: 16, padding: 20, gap: 6, minHeight: 118,
    justifyContent: 'center',
    shadowColor: GREEN_DARK, shadowOpacity: 0.05, shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 }, elevation: 1,
  },
  typeCardIcon: {
    width: 40, height: 40, borderRadius: 12, backgroundColor: TINT,
    alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  typeCardTitle: { fontSize: 22, fontWeight: '800', color: GREEN_DARK },
  typeCardSub: { fontSize: 14, color: MUTED, lineHeight: 20 },
  stepHeader: { gap: 10, marginBottom: 2 },
  stepHeaderRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  stepName: { fontSize: 15, fontWeight: '700', color: GREEN_DARK, letterSpacing: 1 },
  stepTrack: { flexDirection: 'row', gap: 6 },
  stepSegment: { flex: 1, height: 4, borderRadius: 2, backgroundColor: LINE },
  stepSegmentActive: { backgroundColor: GREEN },
  stepText: { fontSize: 13, fontWeight: '700', color: MUTED, letterSpacing: 0.5 },
  input: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1, borderRadius: 14,
    fontSize: 16, paddingHorizontal: 16, paddingVertical: 13, color: GREEN_DARK,
    minHeight: 54,
  },
  inputMultiline: { minHeight: 84, textAlignVertical: 'top' },
  paper: {
    backgroundColor: '#fff', borderColor: '#ddd5c3', borderWidth: 1, borderRadius: 10,
    paddingHorizontal: 26, paddingVertical: 30, gap: 4,
    shadowColor: GREEN_DARK, shadowOpacity: 0.12, shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 }, elevation: 3,
  },
  paperEyebrow: {
    fontSize: 11, color: MUTED, textAlign: 'center', letterSpacing: 4, marginBottom: 10,
  },
  paperTitle: {
    fontSize: 24, fontWeight: '800', color: GREEN_DARK, textAlign: 'center',
    letterSpacing: 4, marginBottom: 16,
  },
  paperRuleThick: { height: 2.5, backgroundColor: GREEN_DARK, marginBottom: 3 },
  paperRuleThin: { height: 1, backgroundColor: GREEN_DARK, marginBottom: 18, opacity: 0.6 },
  paperArticle: { fontSize: 16, fontWeight: '800', color: GREEN_DARK, lineHeight: 26, marginTop: 18 },
  paperLine: { fontSize: 15, lineHeight: 27, color: '#33463f' },
  paperBlank: { height: 8 },
  paperFooterRule: { height: 1, backgroundColor: LINE, marginTop: 22, marginBottom: 10 },
  paperFooter: { fontSize: 11, color: MUTED, textAlign: 'center', letterSpacing: 1.5 },
  contractScroll: {
    height: 380, borderColor: LINE, borderWidth: 1, borderRadius: 12,
    backgroundColor: '#efe9dc', padding: 6,
  },
  contractInput: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1, borderRadius: 12,
    fontSize: 15, lineHeight: 27, minHeight: 380, padding: 18, color: GREEN_DARK,
    textAlignVertical: 'top',
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: TINT, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7,
  },
  badgeMuted: { backgroundColor: 'transparent', borderColor: LINE, borderWidth: 1 },
  badgeText: { fontSize: 13, fontWeight: '700', color: GREEN_DARK },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1, borderRadius: 999,
    paddingHorizontal: 14, paddingVertical: 9,
  },
  chipActive: { backgroundColor: GREEN, borderColor: GREEN },
  chipText: { fontSize: 15, fontWeight: '700', color: GREEN_DARK },
  chipTextActive: { color: '#fff' },
  badgeTextMuted: { color: MUTED, fontWeight: '600' },
  fileCard: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1,
    borderRadius: 16, padding: 20, gap: 10,
    shadowColor: GREEN_DARK, shadowOpacity: 0.05, shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 }, elevation: 1,
  },
  fileCardFeatured: {
    backgroundColor: GREEN_DARK, borderColor: GREEN_DARK, paddingVertical: 24,
    shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 3,
  },
  fileCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  filePageRow: { borderTopColor: LINE, borderTopWidth: 1, paddingTop: 12, gap: 8 },
  fileLabel: { fontSize: 17, fontWeight: '700', color: GREEN_DARK },
  fileLabelFeatured: { color: '#ffffff', fontSize: 19, fontWeight: '800' },
  fileDetailFeatured: { color: 'rgba(255,255,255,0.75)' },
  photoPreview: { width: '100%', height: 320, borderRadius: 16, backgroundColor: '#fff' },
  pad: {
    height: 190, borderColor: '#d9d2c5', borderWidth: 1, borderRadius: 10,
    backgroundColor: '#fffdf8', marginTop: 8, overflow: 'hidden',
  },
  padHint: {
    position: 'absolute', right: 16, bottom: 44, color: MUTED,
    fontSize: 12, letterSpacing: 2,
  },
  padBaseline: {
    position: 'absolute', left: 24, right: 24, bottom: 34, height: 1,
    backgroundColor: '#d9d2c5',
  },
  signatureBox: {
    height: 130, backgroundColor: '#fffdf8', borderColor: '#d9d2c5', borderWidth: 1,
    borderStyle: 'dashed', borderRadius: 10, padding: 8,
  },
  consentCard: {
    backgroundColor: '#fff', borderColor: LINE, borderWidth: 1,
    borderRadius: 16, padding: 20, gap: 12,
    shadowColor: GREEN_DARK, shadowOpacity: 0.08, shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 }, elevation: 2,
  },
  consentHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 2 },
  consentBadge: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: GREEN,
    alignItems: 'center', justifyContent: 'center',
  },
  consentBadgeText: { color: '#fff', fontSize: 22, fontWeight: '800' },
  consentHeaderText: { flex: 1, gap: 2 },
  consentTitle: { fontSize: 19, fontWeight: '800', color: GREEN_DARK },
  checkRow: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#fff',
    borderColor: LINE, borderWidth: 1, borderRadius: 16, minHeight: 74,
    paddingHorizontal: 16, paddingVertical: 14,
  },
  checkRowActive: { borderColor: GREEN, backgroundColor: TINT },
  checkCircle: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#b9cdc1',
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
  },
  checkCircleActive: { backgroundColor: GREEN, borderColor: GREEN },
  checkMark: { fontSize: 24, fontWeight: '800', color: 'transparent' },
  checkMarkActive: { color: '#fff' },
  checkTextWrap: { flex: 1, gap: 3 },
  checkLabel: { fontSize: 17, fontWeight: '700', color: GREEN_DARK, lineHeight: 25 },
  checkSub: { fontSize: 13, color: MUTED, lineHeight: 19 },
  recordArea: { position: 'relative', gap: 16 },
  cameraWrap: { borderRadius: 16, overflow: 'hidden', backgroundColor: GREEN_DARK, height: 240 },
  // 錄影時前鏡頭縮成小窗，貼在簽名框右邊：簽名的人同時看得到自己的臉和手。
  // 同一個 CameraView 只改樣式、不重新掛載，錄影不會中斷。
  cameraWrapPip: {
    position: 'absolute', right: 0, top: 36, width: 104, height: 150, zIndex: 5,
    borderWidth: 3, borderColor: '#fff', borderRadius: 16,
  },
  padWithCamera: { paddingRight: 118 },
  camera: { width: '100%', flex: 1 },
  recordBadge: {
    position: 'absolute', top: 14, left: 14, flexDirection: 'row', alignItems: 'center',
    gap: 8, backgroundColor: 'rgba(31,55,51,0.82)', borderRadius: 999,
    paddingHorizontal: 14, paddingVertical: 7,
  },
  recordDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#e5484d' },
  recordBadgeText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  recordBadgePip: { top: 8, left: 8, paddingHorizontal: 9, paddingVertical: 4 },
  video: { width: '100%', height: 240, borderRadius: 16, backgroundColor: GREEN_DARK },
  previewPage: { flex: 1, backgroundColor: CREAM, padding: 24, paddingTop: 56, gap: 16 },
  previewTitle: { fontSize: 23, fontWeight: '800', color: GREEN_DARK },
  previewBody: { flex: 1, justifyContent: 'center' },
  previewWeb: { flex: 1, borderRadius: 20, backgroundColor: '#fff' },
  previewImage: { width: '100%', height: '100%' },
  dateValue: { fontSize: 16, color: GREEN_DARK },
  dateModalBackdrop: {
    flex: 1, backgroundColor: 'rgba(31,55,51,0.45)',
    justifyContent: 'center', padding: 24,
  },
  dateModalCard: {
    backgroundColor: '#fff', borderRadius: 20, padding: 24, gap: 16,
  },
  dateColumn: { flex: 1, gap: 8 },
  dateColumnTitle: { fontSize: 16, fontWeight: '800', color: GREEN, textAlign: 'center' },
  dateColumnScroll: { height: 220 },
  dateOption: {
    paddingVertical: 10, borderRadius: 12, alignItems: 'center',
  },
  dateOptionActive: { backgroundColor: GREEN },
  dateOptionText: { fontSize: 18, color: GREEN_DARK },
  dateOptionTextActive: { color: '#fff', fontWeight: '800' },
  ctaBar: {
    flexDirection: 'row', gap: 12, alignItems: 'stretch',
    backgroundColor: '#fbf8f1', borderTopColor: LINE, borderTopWidth: 1,
    paddingHorizontal: 20, paddingTop: 12,
    shadowColor: GREEN_DARK, shadowOpacity: 0.06, shadowRadius: 10,
    shadowOffset: { width: 0, height: -3 }, elevation: 6,
  },
  ctaBack: { flex: 1 },
  ctaMain: { flex: 2 },
});
