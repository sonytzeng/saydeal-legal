// Screenshot mode is compiled in only as an opt-in behaviour switch.
//
// Expo/Metro replaces EXPO_PUBLIC_* values while bundling. Production builds
// do not set EXPO_PUBLIC_SCREENSHOT_MODE, so SCREENSHOT_MODE_ENABLED is false
// and the hook in useScreenshotMode.ts returns without seeding data or
// listening for screenshot deep links.

export const SCREENSHOT_MODE_ENABLED =
  typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_SCREENSHOT_MODE === '1';

export const SCREENSHOT_DEEP_LINK_PREFIX = 'saydeal://shots/';

export const SCREENSHOT_SCENES = Object.freeze([
  'home',
  'saved',
  'detail',
  'form',
  'paywall',
]);

const SCENE_ALIASES = Object.freeze({
  library: 'saved',
  contracts: 'saved',
  records: 'saved',
});

// Accepts the canonical saydeal://shots/<scene> form. In a custom-scheme URL
// `shots` is the host and <scene> is the path; the regex intentionally also
// accepts saydeal:///shots/<scene> while developing/debugging.
export function parseScreenshotScene(url) {
  if (typeof url !== 'string' || !url) return null;
  const match = url.match(/shots\/([a-z-]+)/i);
  if (!match) return null;
  const requested = match[1].toLowerCase();
  const scene = SCENE_ALIASES[requested] ?? requested;
  return SCREENSHOT_SCENES.includes(scene) ? scene : null;
}

export function screenshotDeepLink(scene) {
  return `${SCREENSHOT_DEEP_LINK_PREFIX}${scene}`;
}
