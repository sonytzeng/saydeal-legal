export const SCREENSHOT_MODE_ENABLED: boolean;
export const SCREENSHOT_DEEP_LINK_PREFIX: string;
export const SCREENSHOT_SCENES: readonly ['home', 'saved', 'detail', 'form', 'paywall'];

export type ScreenshotScene = (typeof SCREENSHOT_SCENES)[number];

export function parseScreenshotScene(url: string | null | undefined): ScreenshotScene | null;
export function screenshotDeepLink(scene: ScreenshotScene): string;
