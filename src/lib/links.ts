/**
 * `vorssaint://run/<row id>` links (vorssaint/vorssaint-utils PR #3807).
 *
 * Builds that register the scheme run a Command Bar row by its stable id,
 * through the same path as the row's own shortcut, with no key combination
 * needed. Links need the Command Bar installed in the Features hub; its
 * window and shortcut can stay off. Pure: no system access here.
 */
import type { Catalog, CatalogLinkRow } from "./catalog-types";
import type { Group } from "./presentation";

export const LINK_SCHEME = "vorssaint";

/** The shortcut roles that have a Command Bar row of their own. */
export const ROLE_ROWS: Readonly<Record<string, string>> = {
  keepAwake: "action.keepAwake",
  shelf: "action.shelf",
  clipboard: "action.clipboardWindow",
  pastePlain: "action.pastePlain",
  colorPicker: "action.colorPicker",
  screenOCR: "action.screenOCR",
  screenQR: "action.screenQR",
  micMute: "action.micMute",
  quitAll: "action.quitAllApps",
  quitAllExceptFront: "action.quitAllExceptFront",
  quickLauncher: "action.quickLauncher",
  screenshot: "action.screenshot",
  screenshotScrolling: "action.scrollingScreenshot",
  recentCaptures: "action.recentCaptures",
  cameraPreview: "action.cameraPreview",
  scratchpad: "action.scratchpad",
  snippetLibrary: "action.snippetLibrary",
  screenRecorder: "action.screenRecorder",
};

export const LAYOUT_ROW_PREFIX = "action.layout.";

/** Rows never offered: they need typed context, reach outside the app or restart it. */
const EXCLUDED_ROWS = new Set([
  "action.feedback.bug",
  "action.feedback.feature",
  "action.restartApp",
  "action.openSettings",
  "action.openURL",
]);

/** Rows that only links reach, with how they read in Raycast. */
const EXTRA_ROWS: Readonly<Record<string, { title: string; group: Group }>> = {
  "action.keepAwake.15": { title: "Keep Awake for 15 Minutes", group: "Energy & Display" },
  "action.keepAwake.30": { title: "Keep Awake for 30 Minutes", group: "Energy & Display" },
  "action.keepAwake.60": { title: "Keep Awake for 1 Hour", group: "Energy & Display" },
  "action.keepAwake.120": { title: "Keep Awake for 2 Hours", group: "Energy & Display" },
  "action.keepAwake.240": { title: "Keep Awake for 4 Hours", group: "Energy & Display" },
  "action.keepAwake.480": { title: "Keep Awake for 8 Hours", group: "Energy & Display" },
  "action.brightness": { title: "Set Display Brightness", group: "Energy & Display" },
  "action.displayOff": { title: "Turn Display Off", group: "Energy & Display" },
  "action.screenSaver": { title: "Start Screen Saver", group: "Energy & Display" },
  "action.lockScreen": { title: "Lock Screen", group: "Energy & Display" },
  "action.volume": { title: "Set Volume", group: "Sound" },
  "action.soundMute": { title: "Toggle Sound Mute", group: "Sound" },
  "action.darkMode": { title: "Toggle Dark Mode", group: "Tools" },
  "action.hiddenFiles": { title: "Toggle Hidden Files", group: "Tools" },
  "action.desktopIcons": { title: "Toggle Desktop Icons", group: "Tools" },
  "action.ejectDisks": { title: "Eject All Disks", group: "Tools" },
  "action.emptyTrash": { title: "Empty Trash", group: "Tools" },
  "action.wifi": { title: "Toggle Wi-Fi", group: "Tools" },
  "action.cleaningMode": { title: "Cleaning Mode", group: "Tools" },
  "action.appUpdates": { title: "Open App Updates in Vorssaint", group: "Tools" },
  "action.cleaner": { title: "Open Cleaner in Vorssaint", group: "Tools" },
  "action.uninstaller": { title: "Open Uninstaller in Vorssaint", group: "Tools" },
  "action.cleanURL": { title: "Clean Copied Link", group: "Clipboard & Text" },
  "action.clipboardClearRecent": { title: "Clear Recent Clipboard Items", group: "Clipboard & Text" },
  "toggle.scrollInverter.vertical": { title: "Toggle Vertical Scroll Inversion", group: "Tools" },
  "toggle.scrollInverter.horizontal": { title: "Toggle Horizontal Scroll Inversion", group: "Tools" },
  "toggle.mouseButtonShortcuts": { title: "Toggle Mouse Button Shortcuts", group: "Tools" },
  "toggle.mouseButtonShortcuts.spacesGesture": { title: "Toggle Spaces Mouse Gesture", group: "Tools" },
};

/** Rows that are reachable at all: plain actions and toggles, minus the excluded ones. */
export function isOfferedRow(id: string): boolean {
  return /^(action|toggle)\./.test(id) && !EXCLUDED_ROWS.has(id) && !id.startsWith("action.soundOutput.");
}

export function extraRowPresentation(id: string): { title: string; group: Group } | null {
  return EXTRA_ROWS[id] ?? null;
}

/** Ids of rows a role or window action already covers, so they are not offered twice. */
export function coveredRowIds(catalog: Catalog): Set<string> {
  return new Set([...Object.values(ROLE_ROWS), ...catalog.windowActions.map((w) => LAYOUT_ROW_PREFIX + w.id)]);
}

export function findRow(catalog: Catalog, id: string): CatalogLinkRow | undefined {
  return catalog.linkRows.find((r) => r.id === id);
}

const ROW_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * The link for a row; `value` is clamped into the row's range like Vorssaint
 * does. Throws on an id that could smuggle path or query syntax.
 */
export function linkUrl(id: string, value?: number, range?: [number, number] | null): string {
  if (!ROW_ID.test(id)) throw new Error(`Refusing unexpected Vorssaint row id: ${id}`);
  const base = `${LINK_SCHEME}://run/${id}`;
  if (value === undefined || !Number.isFinite(value)) return base;
  const [lo, hi] = range ?? [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  return `${base}?v=${Math.min(hi, Math.max(lo, Math.round(value)))}`;
}

/** "action.volume?v=40" (a Raycast argument) → id and optional number. */
export function splitActionArgument(raw: string): { id: string; value?: number } {
  const [id, query = ""] = raw.trim().split("?", 2);
  const v = /(?:^|&)v=(-?\d+)(?:&|$)/.exec(query)?.[1];
  return v === undefined ? { id } : { id, value: Number(v) };
}

/** Whether an Info.plist's CFBundleURLTypes (as JSON) declares the vorssaint scheme. */
export function declaresScheme(urlTypesJson: string): boolean {
  try {
    const types = JSON.parse(urlTypesJson) as { CFBundleURLSchemes?: unknown }[];
    return (
      Array.isArray(types) &&
      types.some((t) => Array.isArray(t?.CFBundleURLSchemes) && t.CFBundleURLSchemes.includes(LINK_SCHEME))
    );
  } catch {
    return false;
  }
}
