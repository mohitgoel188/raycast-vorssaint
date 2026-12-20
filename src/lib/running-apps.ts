import { osascript } from "./exec";
import { parseRunningApps, type RunningApp } from "./parsers";

/** Apps the quit actions never touch, as in Vorssaint: Finder, the launcher and Vorssaint itself. */
export const NEVER_QUIT = new Set([
  "com.apple.finder",
  "com.raycast.macos",
  "com.vorssaint.utils",
  "com.apple.loginwindow",
]);

export async function listRunningApps(): Promise<RunningApp[]> {
  const output = await osascript([
    'tell application "System Events"',
    'set out to ""',
    "repeat with p in (every application process whose background only is false)",
    "set appPath to missing value",
    "try",
    "set appPath to POSIX path of (application file of p as alias)",
    "end try",
    "set out to out & (name of p) & tab & (bundle identifier of p) & tab & appPath & tab & (frontmost of p) & linefeed",
    "end repeat",
    "end tell",
    "return out",
  ]);
  return parseRunningApps(output).sort((a, b) => a.name.localeCompare(b.name));
}

export function canQuit(app: RunningApp): boolean {
  return app.bundleId !== null && !NEVER_QUIT.has(app.bundleId);
}

export async function quitApp(bundleId: string): Promise<void> {
  await osascript(["on run argv", "tell application id (item 1 of argv) to quit", "end run"], [bundleId]);
}

/** Quits each app in turn; returns the names that refused (unsaved work, a dialog, …). */
export async function quitApps(apps: RunningApp[]): Promise<string[]> {
  const failed: string[] = [];
  for (const app of apps) {
    if (!canQuit(app) || !app.bundleId) continue;
    await quitApp(app.bundleId).catch(() => failed.push(app.name));
  }
  return failed;
}
