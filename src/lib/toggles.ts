/**
 * Vorssaint's Quick Toggles (QuickTogglesService), done with public macOS
 * tools. Keyboard backlight is left out: it needs a private framework.
 */
import { LocalStorage } from "@raycast/api";

import { osascript, run } from "./exec";

export type ToggleId =
  | "darkMode"
  | "hiddenFiles"
  | "desktopIcons"
  | "micMute"
  | "emptyTrash"
  | "ejectDisks"
  | "lockScreen"
  | "displayOff"
  | "screenSaver";

export interface ToggleDef {
  id: ToggleId;
  title: string;
  /** Vorssaint feature the toggle belongs to. */
  feature: string;
  /** Whether running it changes something the person may want to confirm first. */
  confirm?: string;
  /** Current on/off state, when macOS exposes one. */
  read?: () => Promise<boolean>;
  apply: () => Promise<string>;
}

const MIC_LEVEL_KEY = "micLevelBeforeMute";

async function finderBool(key: string, fallback: boolean): Promise<boolean> {
  try {
    const out = (await run("/usr/bin/defaults", ["read", "com.apple.finder", key])).trim().toLowerCase();
    return out === "1" || out === "true" || out === "yes";
  } catch {
    return fallback; // never set: macOS default
  }
}

async function setFinderBool(key: string, value: boolean): Promise<void> {
  await run("/usr/bin/defaults", ["write", "com.apple.finder", key, "-bool", value ? "true" : "false"]);
  await run("/usr/bin/killall", ["Finder"]).catch(() => undefined);
}

async function inputVolume(): Promise<number> {
  return Number(await osascript(["input volume of (get volume settings)"]));
}

export const TOGGLES: ToggleDef[] = [
  {
    id: "darkMode",
    title: "Dark Mode",
    feature: "quickToggles",
    read: async () =>
      (await osascript(['tell application "System Events" to tell appearance preferences to get dark mode'])) ===
      "true",
    apply: async () => {
      await osascript([
        'tell application "System Events" to tell appearance preferences to set dark mode to not dark mode',
      ]);
      return "Appearance switched";
    },
  },
  {
    id: "hiddenFiles",
    title: "Show Hidden Files",
    feature: "quickToggles",
    read: () => finderBool("AppleShowAllFiles", false),
    apply: async () => {
      const next = !(await finderBool("AppleShowAllFiles", false));
      await setFinderBool("AppleShowAllFiles", next);
      return next ? "Hidden files shown" : "Hidden files hidden";
    },
  },
  {
    id: "desktopIcons",
    title: "Show Desktop Icons",
    feature: "quickToggles",
    read: () => finderBool("CreateDesktop", true),
    apply: async () => {
      const next = !(await finderBool("CreateDesktop", true));
      await setFinderBool("CreateDesktop", next);
      return next ? "Desktop icons shown" : "Desktop icons hidden";
    },
  },
  {
    id: "micMute",
    title: "Microphone Muted",
    feature: "micMute",
    read: async () => (await inputVolume()) === 0,
    apply: async () => {
      const level = await inputVolume();
      if (level > 0) {
        await LocalStorage.setItem(MIC_LEVEL_KEY, level);
        await osascript(["set volume input volume 0"]);
        return "🎙 Microphone muted";
      }
      const saved = Number((await LocalStorage.getItem<number>(MIC_LEVEL_KEY)) ?? 75);
      const restore = Number.isFinite(saved) && saved > 0 && saved <= 100 ? Math.round(saved) : 75;
      await osascript([`set volume input volume ${restore}`]);
      return `🎙 Microphone on (${restore}%)`;
    },
  },
  {
    id: "emptyTrash",
    title: "Empty Trash",
    feature: "quickToggles",
    confirm: "Everything in the Trash is deleted for good.",
    apply: async () => {
      await osascript(['tell application "Finder" to empty trash']);
      return "Trash emptied";
    },
  },
  {
    id: "ejectDisks",
    title: "Eject All Disks",
    feature: "quickToggles",
    apply: async () => {
      const count = Number(
        await osascript([
          'tell application "Finder"',
          "set ds to every disk whose ejectable is true",
          "set n to count of ds",
          "if n > 0 then eject ds",
          "return n",
          "end tell",
        ]),
      );
      return count ? `Ejected ${count} disk(s)` : "No disks to eject";
    },
  },
  {
    id: "lockScreen",
    title: "Lock Screen",
    feature: "quickToggles",
    apply: async () => {
      await osascript(['tell application "System Events" to keystroke "q" using {control down, command down}']);
      return "Locked";
    },
  },
  {
    id: "displayOff",
    title: "Turn Display Off",
    feature: "quickToggles",
    apply: async () => {
      await run("/usr/bin/pmset", ["displaysleepnow"]);
      return "Display off";
    },
  },
  {
    id: "screenSaver",
    title: "Start Screen Saver",
    feature: "quickToggles",
    apply: async () => {
      await run("/usr/bin/open", ["-a", "ScreenSaverEngine"]);
      return "Screen saver started";
    },
  },
];
