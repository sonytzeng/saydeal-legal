// Seed data for App Store screenshots.
//
// The records are not hand-written JSON snapshots. Each completed record is
// produced by the app's own simple-signing-flow state machine
// (pick template -> fill fields -> signatures/checks -> recording -> save),
// then converted with toSimpleStoredRecord and written through the exact
// SavedRecordStorage instance used by SimpleSigningFlow. This keeps the
// record shape, versions, categories, file-path convention, index entries,
// hashes and unlock ledger aligned with production data.
//
// The sample people and Taiwan ID numbers are illustrative screenshot data.
// The IDs pass the app's own checksum validation so the completed flows can
// pass the same gates as user-entered contracts.

import { createSignatureSvg } from '../lib/evidence.mjs';
import {
  advanceSimpleFlow,
  createSimpleFlow,
  finishSimpleRecording,
  markSecondPartyReadContract,
  pickSimpleContractType,
  saveSimpleFlow,
  setFirstPartySignature,
  setSecondPartySignature,
  setSimpleContractDate,
  setSimpleFlowField,
  toSimpleStoredRecord,
  toggleFirstPartyCheck,
  toggleSecondPartyCheck,
} from '../lib/simple-signing-flow.mjs';
import {
  UNLOCK_STORAGE_KEY,
  createUnlockState,
  recordCompletedSigning,
  serializeUnlockState,
} from '../lib/unlock.mjs';
import {
  SCREENSHOT_EVIDENCE_MP4_BASE64,
  SCREENSHOT_SIGNED_PDF_BASE64,
} from './media-assets.mjs';

export const SCREENSHOT_SETTINGS_KEY = 'saydeal-settings-v1';
export const SCREENSHOT_DRAFTS_KEY = 'saydeal-simple-drafts';
export const SCREENSHOT_SEED_VERSION_KEY = 'saydeal-screenshot-mode-v1';

export const SCREENSHOT_DETAIL_RECORD_ID = 'screenshot-rental-001';
export const SCREENSHOT_RECORD_IDS = Object.freeze([
  SCREENSHOT_DETAIL_RECORD_ID,
  'screenshot-loan-001',
  'screenshot-sale-001',
]);

// Deterministic, store-listing-friendly UI state. This uses the app's own
// settings storage shape; it does not add a screenshot-only locale system.
export const SCREENSHOT_SETTINGS = Object.freeze({
  uiLocaleOverride: 'en',
  marketOverride: 'TW',
  ocrLanguageOverride: 'en',
});

function signatureFromPaths(paths, startOffsetMs = 0) {
  const strokes = paths.map((path, index) => Object.freeze({
    path,
    startOffsetMs: startOffsetMs + index * 240,
    endOffsetMs: startOffsetMs + index * 240 + 180,
  }));
  return Object.freeze({
    strokes: Object.freeze(strokes),
    svg: createSignatureSvg(strokes, 320, 180),
  });
}

const FIRST_SIGNATURE = signatureFromPaths([
  'M 22 118 L 52 54 L 76 118 L 104 62 L 132 118',
  'M 142 88 L 218 88',
  'M 226 58 L 254 116 L 282 58 L 304 116',
], 0);

const SECOND_SIGNATURE = signatureFromPaths([
  'M 28 62 L 86 62 L 58 118 L 112 118',
  'M 126 54 L 154 118 L 184 54 L 210 118',
  'M 224 86 C 248 44, 286 52, 300 88',
], 900);

const RENTAL_FIELDS = Object.freeze({
  landlord: 'Daniel Wu',
  landlordIdNumber: 'A123456789',
  landlordPhone: '0912-345-678',
  landlordAddress: '12F, No. 100, Songren Road, Xinyi District, Taipei City',
  tenant: 'Emily Lin',
  tenantIdNumber: 'A223456781',
  tenantPhone: '0933-123-456',
  tenantAddress: "No. 18, Lane 25, Yongkang Street, Da'an District, Taipei City",
  address: 'Apartment 8B, No. 100, Songren Road, Xinyi District, Taipei City',
  monthlyRent: '32000',
  deposit: '64000',
  startDate: '2027-01-05',
  endDate: '2027-12-31',
});

const RECORD_SPECS = Object.freeze([
  Object.freeze({
    id: 'screenshot-sale-001',
    templateId: 'sale',
    contractDate: '2026-12-21',
    savedAt: '2026-12-21T03:18:00.000Z',
    title: 'Sales Agreement · Kevin Huang',
    category: '買賣合約',
    fields: Object.freeze({
      seller: 'Grace Liu',
      sellerIdNumber: 'B123456780',
      sellerPhone: '0922-456-789',
      sellerAddress: 'No. 88, Zhongshan North Road, Zhongshan District, Taipei City',
      buyer: 'Kevin Huang',
      buyerIdNumber: 'F123456784',
      buyerPhone: '0955-234-567',
      buyerAddress: 'No. 6, Aly. 12, Minsheng East Road, Songshan District, Taipei City',
      item: 'Yamaha U1 upright piano, serial J2846150',
      price: '88000',
      payDate: '2026-12-21',
      deliverDate: '2026-12-24',
    }),
  }),
  Object.freeze({
    id: 'screenshot-loan-001',
    templateId: 'loan',
    contractDate: '2026-12-28',
    savedAt: '2026-12-28T06:42:00.000Z',
    title: 'Loan Agreement · Sophia Wang',
    category: '借貸合約',
    fields: Object.freeze({
      lender: 'Michael Chen',
      lenderIdNumber: 'B123456780',
      lenderPhone: '0910-222-333',
      lenderAddress: 'No. 200, Roosevelt Road, Zhongzheng District, Taipei City',
      borrower: 'Sophia Wang',
      borrowerIdNumber: 'F123456784',
      borrowerPhone: '0966-777-888',
      borrowerAddress: 'No. 45, Guangfu South Road, Xinyi District, Taipei City',
      amount: '250000',
      interest: '0',
      loanDate: '2026-12-28',
      repayDate: '2027-06-28',
    }),
  }),
  Object.freeze({
    id: SCREENSHOT_DETAIL_RECORD_ID,
    templateId: 'rental',
    contractDate: '2026-12-30',
    savedAt: '2026-12-30T02:24:00.000Z',
    title: 'Rental Agreement · Emily Lin',
    category: '租賃合約',
    fields: RENTAL_FIELDS,
  }),
]);

function fillFlow(flow, fields) {
  let next = flow;
  for (const [fieldId, value] of Object.entries(fields)) {
    next = setSimpleFlowField(next, fieldId, value);
  }
  return next;
}

function buildCompletedRecord(spec, media) {
  let flow = createSimpleFlow(spec.id);
  flow = setSimpleContractDate(flow, spec.contractDate);
  flow = pickSimpleContractType(flow, spec.templateId);
  flow = fillFlow(flow, spec.fields);

  flow = advanceSimpleFlow(flow);
  flow = setFirstPartySignature(flow, FIRST_SIGNATURE);
  flow = toggleFirstPartyCheck(flow, 0);
  flow = toggleFirstPartyCheck(flow, 1);
  flow = advanceSimpleFlow(flow);

  flow = markSecondPartyReadContract(flow);
  flow = toggleSecondPartyCheck(flow, 0);
  flow = toggleSecondPartyCheck(flow, 1);
  flow = toggleSecondPartyCheck(flow, 2);
  flow = setSecondPartySignature(flow, SECOND_SIGNATURE);
  flow = advanceSimpleFlow(flow);
  flow = advanceSimpleFlow(flow);
  flow = finishSimpleRecording(flow, media.videoUri);

  const { record } = saveSimpleFlow(flow, {
    pdfUri: media.pdfUri,
    title: spec.title,
    category: spec.category,
  });

  // saveSimpleFlow stamps the current time. Screenshot fixtures need stable
  // dates in the list/detail UI, so only savedAt is made deterministic here;
  // every other field remains exactly what the production save path made.
  return Object.freeze({
    ...toSimpleStoredRecord(record),
    savedAt: spec.savedAt,
  });
}

export function buildScreenshotFormFlow() {
  let flow = createSimpleFlow('screenshot-form-rental');
  flow = setSimpleContractDate(flow, '2026-12-30');
  flow = pickSimpleContractType(flow, 'rental');
  flow = fillFlow(flow, RENTAL_FIELDS);
  return flow;
}

async function ensureScreenshotMedia(fileSystem, documentDirectory) {
  const root = documentDirectory.endsWith('/')
    ? documentDirectory
    : `${documentDirectory}/`;
  const folder = `${root}saydeal-simple/`;
  const info = await fileSystem.getInfoAsync(folder);
  if (!info.exists) {
    await fileSystem.makeDirectoryAsync(folder, { intermediates: true });
  }
  const encoding = fileSystem.EncodingType?.Base64 ?? 'base64';
  const videoUri = `${folder}saydeal-screenshot-evidence.mp4`;
  const pdfUri = `${folder}saydeal-screenshot-signed.pdf`;
  await fileSystem.writeAsStringAsync(videoUri, SCREENSHOT_EVIDENCE_MP4_BASE64, { encoding });
  await fileSystem.writeAsStringAsync(pdfUri, SCREENSHOT_SIGNED_PDF_BASE64, { encoding });
  return Object.freeze({ videoUri, pdfUri });
}

// Dependencies are injected by SimpleSigningFlow so this function uses the
// component's existing AsyncStorage adapter and SavedRecordStorage instance,
// rather than opening a second storage stack with different migration state.
export async function seedScreenshotData({
  asyncStorage,
  savedStorage,
  fileSystem,
  documentDirectory,
}) {
  if (!asyncStorage || !savedStorage || !fileSystem || !documentDirectory) {
    throw new Error('Screenshot seed dependencies are incomplete.');
  }

  const media = await ensureScreenshotMedia(fileSystem, documentDirectory);
  const records = RECORD_SPECS.map((spec) => buildCompletedRecord(spec, media));

  const before = await savedStorage.loadIndex();
  const existingIds = new Set(before.entries.map((entry) => entry.id));
  // RECORD_SPECS is oldest -> newest. saveRecord prepends, so the final
  // production index order is rental, loan, sale (newest first).
  for (const record of records) {
    if (!existingIds.has(record.id)) {
      await savedStorage.saveRecord(record);
    }
  }

  const { entries } = await savedStorage.loadIndex();
  const detailEntry = entries.find((entry) => entry.id === SCREENSHOT_DETAIL_RECORD_ID);
  if (!detailEntry) {
    throw new Error('Screenshot detail record was not indexed.');
  }

  let unlockState = createUnlockState();
  for (const id of SCREENSHOT_RECORD_IDS) {
    unlockState = recordCompletedSigning(unlockState, id);
  }

  await asyncStorage.setItem(
    SCREENSHOT_SETTINGS_KEY,
    JSON.stringify(SCREENSHOT_SETTINGS),
  );
  await asyncStorage.setItem(SCREENSHOT_DRAFTS_KEY, '[]');
  await asyncStorage.setItem(UNLOCK_STORAGE_KEY, serializeUnlockState(unlockState));
  await asyncStorage.setItem(
    SCREENSHOT_SEED_VERSION_KEY,
    JSON.stringify({ version: 1, recordIds: SCREENSHOT_RECORD_IDS }),
  );

  return Object.freeze({
    entries: Object.freeze([...entries]),
    detailEntry,
    formFlow: buildScreenshotFormFlow(),
    unlockState,
    media,
  });
}
