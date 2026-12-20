/**
 * Everything that touches the Mac: Vorssaint's preferences, its process,
 * its keep-awake assertion and its installed version.
 *
 * Commands run through execFile with fixed argument arrays, never a shell.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { parse as parsePlist } from "plist";

import { declaresScheme, LINK_SCHEME } from "./links";
import type { Prefs } from "./resolve";

const run = promisify(execFile);

export const BUNDLE_ID = "com.vorssaint.utils";
const APP_PATH = "/Applications/Vorssaint.app";
const KEEP_AWAKE_ASSERTION = "Vorssaint: keep the Mac awake";
const QUIT_TIMEOUT_MS = 6000;

/** Vorssaint's preference domain as a plain object ({} when it has never run). */
export async function readPrefs(): Promise<Prefs> {
  try {
    const { stdout } = await run("/usr/bin/defaults", ["export", BUNDLE_ID, "-"], { maxBuffer: 64 * 1024 * 1024 });
    const parsed: unknown = parsePlist(stdout);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Prefs) : {};
  } catch (error) {
    throw new Error(`Could not read Vorssaint's preferences: ${(error as Error).message}`);
  }
}

export async function isRunning(): Promise<boolean> {
  try {
    await run("/usr/bin/pgrep", ["-x", "Vorssaint"]);
    return true;
  } catch {
    return false;
  }
}

export async function installedVersion(): Promise<string | null> {
  try {
    const { stdout } = await run("/usr/bin/defaults", [
      "read",
      `${APP_PATH}/Contents/Info`,
      "CFBundleShortVersionString",
    ]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Launches Vorssaint, or brings up its settings when it is already running. */
export async function openVorssaint(): Promise<void> {
  await run("/usr/bin/open", ["-b", BUNDLE_ID]);
}

/** True while Vorssaint holds its keep-awake power assertion. */
export async function isKeepAwakeActive(): Promise<boolean> {
  const { stdout } = await run("/usr/bin/pmset", ["-g", "assertions"]);
  return stdout.includes(KEEP_AWAKE_ASSERTION);
}

async function quitVorssaint(): Promise<void> {
  if (!(await isRunning())) return;
  await run("/usr/bin/osascript", ["-e", `tell application id "${BUNDLE_ID}" to quit`]);
  const deadline = Date.now() + QUIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!(await isRunning())) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Vorssaint did not quit within 6 seconds; nothing was changed.");
}

/**
 * Vorssaint reads these switches at launch and does not watch for outside
 * changes, so it is quit, the values written, and the app started again.
 */
export async function setBoolsAndRelaunch(values: Readonly<Record<string, boolean>>): Promise<void> {
  const entries = Object.entries(values);
  for (const [key] of entries) {
    if (!/^[\w.]+$/.test(key)) throw new Error(`Refusing to write unexpected preference key: ${key}`);
  }
  const wasRunning = await isRunning();
  await quitVorssaint();
  for (const [key, value] of entries) {
    await run("/usr/bin/defaults", ["write", BUNDLE_ID, key, "-bool", value ? "true" : "false"]);
  }
  if (wasRunning || entries.length > 0) await openVorssaint();
}

/** Whether the installed Vorssaint registers the vorssaint:// scheme (PR #3807 and later). */
export async function vorssaintDeclaresScheme(): Promise<boolean> {
  try {
    const { stdout } = await run("/usr/bin/plutil", [
      "-extract",
      "CFBundleURLTypes",
      "json",
      "-o",
      "-",
      `${APP_PATH}/Contents/Info.plist`,
    ]);
    return declaresScheme(stdout);
  } catch {
    return false;
  }
}

/** Opens a vorssaint:// link without bringing Vorssaint forward; rows that show UI activate it themselves. */
export async function openLink(url: string): Promise<void> {
  if (!url.startsWith(`${LINK_SCHEME}://run/`)) throw new Error(`Refusing to open ${url}`);
  await run("/usr/bin/open", ["-g", url]);
}
