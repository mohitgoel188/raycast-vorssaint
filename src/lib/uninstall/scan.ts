/**
 * Reads an app's identity from its bundle and finds its leftovers on disk.
 * Commands run through execFile with argument arrays, never a shell.
 */
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";

import { parse as parsePlist } from "plist";

import {
  bundleProcessPattern,
  matchesLeftover,
  parsePids,
  SHARED_FOLDERS,
  SYSTEM_FOLDERS,
  USER_FOLDERS,
  type AppIdentity,
  type LeftoverKind,
  type SearchFolder,
} from "./match";

const run = promisify(execFile);

export interface Leftover {
  path: string;
  kind: LeftoverKind;
  /** Kilobytes, or null when `du` could not read it. */
  sizeKB: number | null;
}

export interface ScanResult {
  leftovers: Leftover[];
  /** Folders that exist but could not be listed (usually needs Full Disk Access). */
  unreadable: string[];
}

/** Embedded helpers whose ids also own leftovers (login items, privileged helpers, XPC services). */
const HELPER_DIRS = ["Contents/Library/LoginItems", "Contents/Library/LaunchServices", "Contents/Helpers"];

async function plistValue(path: string, key: string): Promise<string | null> {
  try {
    const { stdout } = await run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", path]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function bundleIdOf(appPath: string): Promise<string | null> {
  return plistValue(join(appPath, "Contents/Info.plist"), "CFBundleIdentifier");
}

async function helperBundleIds(appPath: string): Promise<string[]> {
  const ids: string[] = [];
  for (const dir of HELPER_DIRS) {
    const entries = await readdir(join(appPath, dir)).catch(() => [] as string[]);
    for (const entry of entries) {
      if (entry.endsWith(".app") || entry.endsWith(".xpc")) {
        const id = await bundleIdOf(join(appPath, dir, entry));
        if (id) ids.push(id);
      } else if (/^[\w-]+(\.[\w-]+)+$/.test(entry)) {
        ids.push(entry); // privileged helper tools are named by their bundle id
      }
    }
  }
  return ids;
}

async function appGroups(appPath: string): Promise<string[]> {
  try {
    const { stdout } = await run("/usr/bin/codesign", ["-d", "--entitlements", ":-", appPath]);
    const parsed = parsePlist(stdout) as Record<string, unknown>;
    const groups = parsed["com.apple.security.application-groups"];
    return Array.isArray(groups) ? groups.filter((g): g is string => typeof g === "string") : [];
  } catch {
    return []; // unsigned or damaged bundle: no group containers are claimed
  }
}

export async function readIdentity(appPath: string, name: string): Promise<AppIdentity> {
  const main = await bundleIdOf(appPath);
  const [helpers, groups] = await Promise.all([helperBundleIds(appPath), appGroups(appPath)]);
  return {
    name: name || basename(appPath, ".app"),
    bundleIds: [...new Set([...(main ? [main] : []), ...helpers])],
    appGroups: groups,
  };
}

function searchPlan(home = homedir()): { root: string; folder: SearchFolder }[] {
  const userLib = join(home, "Library");
  return [
    ...[...SHARED_FOLDERS, ...USER_FOLDERS].map((folder) => ({ root: userLib, folder })),
    ...[...SHARED_FOLDERS, ...SYSTEM_FOLDERS].map((folder) => ({ root: "/Library", folder })),
  ];
}

async function sizeKB(path: string): Promise<number | null> {
  try {
    const { stdout } = await run("/usr/bin/du", ["-sk", path]);
    return Number.parseInt(stdout, 10);
  } catch {
    return null;
  }
}

export async function scanLeftovers(identity: AppIdentity, home = homedir()): Promise<ScanResult> {
  const unreadable: string[] = [];
  const matches: { path: string; kind: LeftoverKind }[] = [];
  await Promise.all(
    searchPlan(home).map(async ({ root, folder }) => {
      const dir = join(root, folder.relative);
      let entries: string[];
      try {
        entries = await readdir(dir);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EPERM" || code === "EACCES") unreadable.push(dir);
        return;
      }
      for (const entry of entries) {
        if (matchesLeftover(entry, folder, identity)) matches.push({ path: join(dir, entry), kind: folder.kind });
      }
    }),
  );
  const leftovers = await Promise.all(matches.map(async (m) => ({ ...m, sizeKB: await sizeKB(m.path) })));
  leftovers.sort((a, b) => a.path.localeCompare(b.path));
  return { leftovers, unreadable: unreadable.sort() };
}

/** PIDs of every process running from inside the app bundle. */
export async function appProcessIds(appPath: string): Promise<number[]> {
  try {
    return parsePids((await run("/usr/bin/pgrep", ["-f", bundleProcessPattern(appPath)])).stdout);
  } catch {
    return []; // pgrep exits 1 when nothing matches
  }
}

export async function isAppRunning(appPath: string): Promise<boolean> {
  return (await appProcessIds(appPath)).length > 0;
}

async function waitUntilGone(appPath: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isAppRunning(appPath))) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return !(await isAppRunning(appPath));
}

/**
 * Asks the app to quit, as ⌘Q would, so it can save its state. Returns true
 * once nothing from the bundle is running. An app showing a "save changes?"
 * dialog, or a menu bar app ignoring the request, makes this return false.
 */
export async function quitApp(appPath: string, bundleId: string | null, timeoutMs = 5000): Promise<boolean> {
  if (bundleId) {
    await run("/usr/bin/osascript", [
      "-e",
      "on run argv",
      "-e",
      "tell application id (item 1 of argv) to quit",
      "-e",
      "end run",
      bundleId,
    ]).catch(() => undefined); // a hung app may not answer the Apple event at all
  } else {
    for (const pid of await appProcessIds(appPath)) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // already gone
      }
    }
  }
  return waitUntilGone(appPath, timeoutMs);
}

/** SIGKILL for every process from the bundle; unsaved work in the app is lost. */
export async function forceQuitApp(appPath: string, timeoutMs = 3000): Promise<boolean> {
  for (const pid of await appProcessIds(appPath)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone, or not ours to kill (another user's process)
    }
  }
  return waitUntilGone(appPath, timeoutMs);
}
