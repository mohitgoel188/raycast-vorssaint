/**
 * Vorssaint's shortcut storage format and how to replay one as a keystroke.
 *
 * Vorssaint stores a shortcut as "control+option+command:17": modifier tokens
 * joined by "+", a colon, then the Carbon virtual key code in decimal.
 */
import { CARBON_KEY_CODES } from "./carbon-key-codes";

export const MODIFIERS = ["control", "option", "shift", "command"] as const;
export type Modifier = (typeof MODIFIERS)[number];

export interface Shortcut {
  keyCode: number;
  modifiers: Modifier[];
}

const MODIFIER_GLYPH: Record<Modifier, string> = { control: "⌃", option: "⌥", shift: "⇧", command: "⌘" };

/** Function keys may fire without a modifier; every other key needs one, as in Vorssaint. */
const FUNCTION_KEY_CODES = new Set(
  Object.entries(CARBON_KEY_CODES)
    .filter(([name]) => /^kVK_F\d+$/.test(name))
    .map(([, code]) => code),
);

const KEY_LABEL: Record<number, string> = buildKeyLabels();

function buildKeyLabels(): Record<number, string> {
  const named: Record<string, string> = {
    kVK_Return: "↩",
    kVK_Tab: "⇥",
    kVK_Space: "Space",
    kVK_Delete: "⌫",
    kVK_ForwardDelete: "⌦",
    kVK_Escape: "⎋",
    kVK_LeftArrow: "←",
    kVK_RightArrow: "→",
    kVK_UpArrow: "↑",
    kVK_DownArrow: "↓",
    kVK_Home: "↖",
    kVK_End: "↘",
    kVK_PageUp: "⇞",
    kVK_PageDown: "⇟",
    kVK_ANSI_Equal: "=",
    kVK_ANSI_Minus: "-",
    kVK_ANSI_RightBracket: "]",
    kVK_ANSI_LeftBracket: "[",
    kVK_ANSI_Quote: "'",
    kVK_ANSI_Semicolon: ";",
    kVK_ANSI_Backslash: "\\",
    kVK_ANSI_Comma: ",",
    kVK_ANSI_Slash: "/",
    kVK_ANSI_Period: ".",
    kVK_ANSI_Grave: "`",
  };
  const labels: Record<number, string> = {};
  for (const [name, code] of Object.entries(CARBON_KEY_CODES)) {
    labels[code] = named[name] ?? name.replace(/^kVK_(ANSI_)?/, "");
  }
  return labels;
}

/** Parses a stored shortcut; null for "none", junk, or a key Vorssaint would refuse. */
export function parseShortcut(value: unknown, clearedValues: readonly string[] = ["none"]): Shortcut | null {
  if (typeof value !== "string" || clearedValues.includes(value)) return null;
  const match = /^([a-z+]*):(\d{1,5})$/.exec(value);
  if (!match) return null;
  const keyCode = Number(match[2]);
  if (keyCode > 0xffff) return null;
  const tokens = match[1] ? match[1].split("+") : [];
  if (!tokens.every((t): t is Modifier => (MODIFIERS as readonly string[]).includes(t))) return null;
  const modifiers = MODIFIERS.filter((m) => tokens.includes(m));
  if (modifiers.length === 0 && !FUNCTION_KEY_CODES.has(keyCode)) return null;
  return { keyCode, modifiers };
}

/** "⌃⌥⌘T", in the order macOS menus use. */
export function formatShortcut(shortcut: Shortcut): string {
  const mods = shortcut.modifiers.map((m) => MODIFIER_GLYPH[m]).join("");
  return mods + (KEY_LABEL[shortcut.keyCode] ?? `key ${shortcut.keyCode}`);
}

/**
 * AppleScript that types the shortcut through System Events. Only validated
 * integers and whitelisted modifier names reach the script text.
 */
export function keystrokeScript(shortcut: Shortcut): string {
  if (!Number.isInteger(shortcut.keyCode) || shortcut.keyCode < 0 || shortcut.keyCode > 0xffff) {
    throw new Error(`Invalid key code ${shortcut.keyCode}`);
  }
  const using = shortcut.modifiers.filter((m) => (MODIFIERS as readonly string[]).includes(m)).map((m) => `${m} down`);
  const clause = using.length ? ` using {${using.join(", ")}}` : "";
  return `tell application "System Events" to key code ${shortcut.keyCode}${clause}`;
}
