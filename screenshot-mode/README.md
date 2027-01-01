# SayDeal Screenshot Mode

Purpose: produce App Store screenshots from the app's **real** React Native
screens in an iOS Simulator, without asking Sony to tap through the app on a
phone.

Enable it only in a disposable copy of the project:

```sh
EXPO_PUBLIC_SCREENSHOT_MODE=1
```

When that environment variable is not exactly `1`, the hook performs no
seeding, writes no screenshot settings, does not subscribe to screenshot deep
links, and does not navigate. Normal and production behaviour is unchanged.

## Files

| File | Role |
|---|---|
| `config.mjs` / `config.d.mts` | Env gate, scene list, `saydeal://shots/<scene>` parser. |
| `seed-data.mjs` / `seed-data.d.mts` | Builds and stores the sample records through the app's own signing-flow and saved-record storage APIs. |
| `media-assets.mjs` / `media-assets.d.mts` | Base64 sample evidence MP4 and signed-contract PDF written into the app's own `saydeal-simple/` Documents folder during seeding. |
| `useScreenshotMode.ts` | React hook: seeds once, reads the initial URL, listens for deep links, and routes scenes to `SimpleSigningFlow`'s real screens. |
| `patches/SimpleSigningFlow.screenshot-mode.patch` | The only required change to an existing source file: one import plus one hook call (two hunks). |
| `modified-files/components/SimpleSigningFlow.tsx` | The same component after the patch, supplied as a reference and as a fallback if the target copy is identical to this mirror. Prefer the patch when the Mac workcopy differs. |

## Integration into a copied project

Do this only in the screenshot copy, never in the submission workcopy:

1. Copy this `screenshot-mode/` folder to the project root, preserving paths.
2. Apply the component patch from the project root:

   ```sh
   patch -p1 < screenshot-mode/patches/SimpleSigningFlow.screenshot-mode.patch
   ```

   If the patch rejects, stop. Compare against
   `modified-files/components/SimpleSigningFlow.tsx`; do not force it.
3. In the **copy only**, register the `saydeal` URL scheme. The current app
   config uses `saydeal-native-test`, so the Mac script changes the copy's
   `app.json` scheme to `saydeal` and adds `saydeal` to the existing iOS
   `Info.plist` `CFBundleURLSchemes` (the native project already exists, so
   changing `app.json` alone is not sufficient).
4. Build the copy for Simulator with `EXPO_PUBLIC_SCREENSHOT_MODE=1` in the
   environment and in the copy's `.env.local` (the Mac script sets both).

## How the seed data is made

`seedScreenshotData` receives the exact `savedStorage` instance created by
`SimpleSigningFlow` (`createSavedRecordStorage(AsyncStorage)`). For each of
three records it runs the production state machine in
`lib/simple-signing-flow.mjs`:

- `createSimpleFlow` → `pickSimpleContractType`
- `setSimpleFlowField` for every template field
- first-party signature + both first-party checks
- second-party read + all three checks + second-party signature
- `finishSimpleRecording` → `saveSimpleFlow`
- `toSimpleStoredRecord` → `savedStorage.saveRecord`

So records use the real v2 index/record storage keys, real categories,
versions, hashes and relative file paths. Only `savedAt` is pinned after
`saveSimpleFlow` so screenshot dates are deterministic. The sample people
are fictional; the Taiwan ID numbers pass the app's own checksum validation
(the flow requires valid IDs for the Taiwan market).

Seeded records (newest first in the app's real saved list):

1. `screenshot-rental-001` — Rental Agreement · Emily Lin (detail target;
   has the sample PDF and evidence video files)
2. `screenshot-loan-001` — Loan Agreement · Sophia Wang
3. `screenshot-sale-001` — Sales Agreement · Kevin Huang

The hook also writes the app's real settings key with English UI / Taiwan
market / English OCR overrides, clears the drafts key, and writes a real
unlock ledger (`lib/unlock.mjs` serialization) containing the three seeded
completed signings.

Media honesty: the MP4 is a silent two-second solid-colour clip and the PDF
is a one-page sample document. They exist so the detail screen can resolve
and present the same file slots a real record has. They are **not** a face
recording and are never presented as one.

## Scenes

| Deep link | Real screen reached | Notes |
|---|---|---|
| `saydeal://shots/home` | `SimpleSigningFlow` screen `home` | The production home screen does not render the contract list inline; it shows the brand, “Start a new contract”, and “My saved contracts (3)”. Use the `saved` shot for the list itself. |
| `saydeal://shots/saved` | screen `saved` | The real saved-records list with the three seeded records. (`library` and `contracts` are accepted aliases.) |
| `saydeal://shots/detail` | screen `view-saved` via the production `openSavedRecord(entry)` path | Loads the full rental record from storage, resolves its files against the current Documents directory, and renders the real checklist, files section, contract paper and both signatures. |
| `saydeal://shots/form` | screen `flow`, step `fill` | A real rental flow object built with `pickSimpleContractType` + `setSimpleFlowField`, rendered by the production form UI. |
| `saydeal://shots/paywall` | The production paywall `Modal` (`testID="simple-paywall"`) over the home screen | See the trigger note below. |

### Paywall trigger note

The screenshot copy keeps bundle id `com.saydeal.corevalidation.test`.
Production code (`applyValidationBuildUnlock` in `lib/unlock.mjs`) forces
that bundle id to “unlocked”, so the normal “start a 4th signing” gate can
never open the paywall in this build. The harness therefore installs the
real, locked unlock ledger (three completed signings, `unlocked: false`)
and calls the component's own `setPaywallOpen(true)`. The rendered Modal,
copy, price label logic and buttons are the production ones; only the
trigger is direct. In the Simulator there is no StoreKit product, so the
Modal shows the component's built-in fallback price label `NT$690` rather
than a store-localized price.

## Not faked / needs a real device

- **Face / recording step**: the Simulator has no camera. The harness does
  not fabricate a face-video frame. If App Review screenshots must show the
  live recording step, capture that one on a real iPhone.
- **Paywall localized price**: the Simulator shot shows the fallback
  `NT$690` label. A shot showing the actual App Store price (e.g. US$19.99)
  needs a real device / StoreKit configuration.
- Contract body text stays in Traditional Chinese in every locale — that is
  the app's real behaviour (Taiwan contract templates); only the UI chrome
  switches to English.

## Verification done in the VM (not on a Mac)

- `node --check` passes for `config.mjs`, `media-assets.mjs`, `seed-data.mjs`.
- A Node harness ran `seedScreenshotData` against an in-memory
  AsyncStorage adapter: it produced exactly the three index entries in
  rental/loan/sale order, the detail record loads back through
  `savedStorage.loadRecord` with both signatures (3 strokes each), relative
  `saydeal-simple/…` video/PDF paths, and a second seed run stayed at three
  records (idempotent).
- TypeScript `transpileModule` reported 0 syntax diagnostics for
  `useScreenshotMode.ts` and for the modified `SimpleSigningFlow.tsx`.
- The patch dry-runs cleanly against a pristine copy of the mirror's
  `components/SimpleSigningFlow.tsx`.
- `app.json` in the mirror was not modified.

Nothing here was run on Sony's Mac or in a Simulator; the Mac command script
is the first place the full build + screenshot run happens.
