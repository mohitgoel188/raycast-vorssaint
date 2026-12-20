/**
 * What the Cleaner offers and what starts checked. Ported from Vorssaint's
 * CleanerPolicy (commit a22446a): an item is pre-checked only when the
 * evidence is strong and rebuilding it is cheap; guesses start unchecked.
 */

/** Caches never listed: Vorssaint's own and entries known to break things when removed. */
const HIDDEN_CACHE_PREFIXES = [
  "com.vorssaint",
  "cloudkit",
  "com.apple.bird",
  "com.apple.coreaudio",
  "com.apple.audio.",
  "coreaudiod",
  "com.apple.systempreferences",
  "com.apple.controlcenter",
  "com.apple.finder",
  "com.apple.dock",
  "com.apple.fontregistry",
  "com.apple.ats",
  "com.apple.akd",
  "com.apple.authkit",
  "com.paceap.",
  "com.native-instruments",
  "com.fabfilter",
  "com.spotify.client",
];

/** Third-party caches holding paid-for downloads: shown, never pre-checked. */
const SENSITIVE_CACHE_PREFIXES = ["ms-playwright"];

/** Plain-named caches known to be pure download or build junk. */
const SAFE_PLAIN_NAME_CACHES = new Set([
  "homebrew",
  "pip",
  "node-gyp",
  "yarn",
  "npm",
  "google",
  "electron",
  "cypress",
  "typescript",
  "puppeteer",
]);

/** Paths under the home folder. */
const DEVICE_SUPPORT_PATHS = [
  "Library/Developer/Xcode/iOS DeviceSupport",
  "Library/Developer/Xcode/watchOS DeviceSupport",
  "Library/Developer/Xcode/tvOS DeviceSupport",
];
export const DERIVED_DATA_PATH = "Library/Developer/Xcode/DerivedData";
export const DEVELOPER_JUNK_PATHS = [
  DERIVED_DATA_PATH,
  "Library/Developer/Xcode/DocumentationCache",
  "Library/Developer/CoreSimulator/Caches",
  ...DEVICE_SUPPORT_PATHS,
];

export const DEFAULT_SCREENSHOT_AGE_DAYS = 30;

/** At least two dot-separated identifier components ("com.example.app"). */
export function looksLikeBundleId(name: string): boolean {
  const parts = name.split(".");
  return parts.length >= 2 && parts.every((p) => /^[A-Za-z0-9-]+$/.test(p));
}

export function isExcludedCacheEntry(name: string): boolean {
  const lowered = name.toLowerCase();
  if (lowered.endsWith(".localized")) return true;
  return HIDDEN_CACHE_PREFIXES.some((p) => lowered.startsWith(p));
}

export function precheckCacheEntry(name: string): boolean {
  if (isExcludedCacheEntry(name)) return false;
  const lowered = name.toLowerCase();
  if (SENSITIVE_CACHE_PREFIXES.some((p) => lowered.startsWith(p))) return false;
  if (looksLikeBundleId(name)) return !lowered.startsWith("com.apple.");
  return SAFE_PLAIN_NAME_CACHES.has(lowered);
}

/** Device symbols need the physical device to rebuild; DerivedData is unsafe mid-build. */
export function precheckDeveloperPath(relativePath: string, xcodeRunning: boolean): boolean {
  if (DEVICE_SUPPORT_PATHS.includes(relativePath)) return false;
  return relativePath !== DERIVED_DATA_PATH || !xcodeRunning;
}

/** macOS's own screenshot and recording names, in the locales it ships most often. */
export function looksLikeScreenshot(fileName: string): boolean {
  return /^(Screenshot|Screen Shot|Screen Recording|Bildschirmfoto|Capture d’écran|Captura de pantalla)\b.*\.(png|jpe?g|heic|tiff?|mov|mp4)$/i.test(
    fileName,
  );
}

export function isForgotten(modifiedMs: number, nowMs: number, ageDays = DEFAULT_SCREENSHOT_AGE_DAYS): boolean {
  return ageDays > 0 && nowMs - modifiedMs >= ageDays * 86_400_000;
}
