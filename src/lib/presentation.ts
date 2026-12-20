/**
 * How catalog entries read in Raycast: titles, groups and which ones to hide.
 * Kept apart from the generated catalog, which only knows Vorssaint's own ids.
 */

export type Group = "Capture" | "Windows" | "Clipboard & Text" | "Tools" | "Sound" | "Energy & Display";

export const GROUP_ORDER: Group[] = ["Capture", "Windows", "Tools", "Clipboard & Text", "Energy & Display", "Sound"];

/**
 * Roles that make no sense fired from Raycast: the switchers act while their
 * modifier is held down, and Finder rename needs Finder focused with a selection.
 */
export const HIDDEN_ROLES = new Set(["switcher", "switcherWindow", "switcherAllWindows", "finderRename"]);

interface RolePresentation {
  title: string;
  group: Group;
}

const ROLES: Record<string, RolePresentation> = {
  keepAwake: { title: "Toggle Keep Awake", group: "Energy & Display" },
  shelf: { title: "Open Shelf", group: "Clipboard & Text" },
  clipboard: { title: "Clipboard History", group: "Clipboard & Text" },
  soundOutputSwitcher: { title: "Switch Sound Output", group: "Sound" },
  pastePlain: { title: "Paste as Plain Text", group: "Clipboard & Text" },
  colorPicker: { title: "Pick Color", group: "Capture" },
  screenOCR: { title: "Copy Text from Screen", group: "Capture" },
  screenQR: { title: "Scan QR Code", group: "Capture" },
  micMute: { title: "Toggle Mic Mute", group: "Sound" },
  quitAll: { title: "Quit All Apps", group: "Tools" },
  quitAllExceptFront: { title: "Quit All Other Apps", group: "Tools" },
  quickLauncher: { title: "Quick Panel", group: "Tools" },
  screenshot: { title: "Capture Screen", group: "Capture" },
  screenshotScrolling: { title: "Scrolling Screenshot", group: "Capture" },
  screenshotFullScreen: { title: "Full Screen Screenshot", group: "Capture" },
  screenshotLastCapture: { title: "Edit Last Capture", group: "Capture" },
  screenshotUpload: { title: "Share Link to Last Capture", group: "Capture" },
  recentCaptures: { title: "Recent Captures", group: "Capture" },
  screenshotClipboard: { title: "Edit Clipboard Image", group: "Capture" },
  cameraPreview: { title: "Camera Preview", group: "Tools" },
  radialMenu: { title: "Radial Menu", group: "Tools" },
  scratchpad: { title: "Open Scratchpad", group: "Tools" },
  snippetLibrary: { title: "Snippet Library", group: "Clipboard & Text" },
  commandBar: { title: "Command Bar", group: "Tools" },
  commandBarEmoji: { title: "Emoji Picker", group: "Tools" },
  screenRecorder: { title: "Record Screen", group: "Capture" },
  displayBrightnessDecrease: { title: "Display Brightness Down", group: "Energy & Display" },
  displayBrightnessIncrease: { title: "Display Brightness Up", group: "Energy & Display" },
  keyboardBrightnessDecrease: { title: "Keyboard Brightness Down", group: "Energy & Display" },
  keyboardBrightnessIncrease: { title: "Keyboard Brightness Up", group: "Energy & Display" },
  pointerNextDisplay: { title: "Move Pointer to Next Display", group: "Windows" },
  notch: { title: "Toggle Dynamic Island", group: "Tools" },
};

const FEATURE_TITLES: Record<string, string> = {
  notch: "Dynamic Island",
  screenOCR: "Copy Text from Screen",
  urlCleaner: "Clean URL",
  killProcess: "Kill Process",
  monitorCPU: "Monitor: CPU",
  monitorGPU: "Monitor: GPU",
  monitorMemory: "Monitor: Memory",
  monitorNetwork: "Monitor: Network",
  monitorDisk: "Monitor: Disk",
  monitorPower: "Monitor: Power",
  quickLauncher: "Quick Panel",
  mixer: "Volume Mixer",
};

/** "screenshotFullScreen" → "Screenshot Full Screen"; runs of capitals stay together ("OCR"). */
export function humanize(id: string): string {
  const words = id
    .replace(/^notch(?=[A-Z])/, "Dynamic Island ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function roleTitle(id: string): string {
  return ROLES[id]?.title ?? humanize(id);
}

export function roleGroup(id: string): Group {
  return ROLES[id]?.group ?? "Tools";
}

export function windowActionTitle(id: string): string {
  return `Window: ${humanize(id)}`;
}

export function featureTitle(id: string): string {
  return FEATURE_TITLES[id] ?? humanize(id);
}
