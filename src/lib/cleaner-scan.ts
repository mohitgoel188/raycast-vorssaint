/** Finds what the Cleaner offers on disk; the policy decisions live in cleaner-policy. */
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  DEVELOPER_JUNK_PATHS,
  isExcludedCacheEntry,
  isForgotten,
  looksLikeScreenshot,
  precheckCacheEntry,
  precheckDeveloperPath,
} from "./cleaner-policy";
import { run } from "./exec";

export type CleanerCategory = "caches" | "logs" | "developer" | "screenshots";

export interface CleanerItem {
  path: string;
  category: CleanerCategory;
  sizeKB: number;
  prechecked: boolean;
}

const DU_CONCURRENCY = 12;

async function duKB(path: string): Promise<number> {
  try {
    return Number.parseInt(await run("/usr/bin/du", ["-sk", path], { timeoutMs: 60_000 }), 10) || 0;
  } catch {
    return 0;
  }
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

async function entries(dir: string): Promise<string[]> {
  return readdir(dir).catch(() => [] as string[]);
}

async function isRunning(name: string): Promise<boolean> {
  return run("/usr/bin/pgrep", ["-x", name])
    .then(() => true)
    .catch(() => false);
}

async function screenshotFolder(home: string): Promise<string> {
  try {
    const location = (await run("/usr/bin/defaults", ["read", "com.apple.screencapture", "location"])).trim();
    return location.replace(/^~/, home) || join(home, "Desktop");
  } catch {
    return join(home, "Desktop");
  }
}

/** `shotsDir` defaults to macOS's screenshot location; tests pass their own. */
export async function scanCleaner(home = homedir(), now = Date.now(), shotsDir?: string): Promise<CleanerItem[]> {
  const candidates: Omit<CleanerItem, "sizeKB">[] = [];

  const caches = join(home, "Library/Caches");
  for (const name of await entries(caches)) {
    if (!isExcludedCacheEntry(name)) {
      candidates.push({ path: join(caches, name), category: "caches", prechecked: precheckCacheEntry(name) });
    }
  }

  const logs = join(home, "Library/Logs");
  for (const name of await entries(logs)) {
    if (!isExcludedCacheEntry(name)) candidates.push({ path: join(logs, name), category: "logs", prechecked: true });
  }

  const xcodeRunning = await isRunning("Xcode");
  for (const rel of DEVELOPER_JUNK_PATHS) {
    const path = join(home, rel);
    if (await stat(path).catch(() => null)) {
      candidates.push({ path, category: "developer", prechecked: precheckDeveloperPath(rel, xcodeRunning) });
    }
  }

  const shots = shotsDir ?? (await screenshotFolder(home));
  for (const name of await entries(shots)) {
    if (!looksLikeScreenshot(name)) continue;
    const info = await stat(join(shots, name)).catch(() => null);
    if (info?.isFile() && isForgotten(info.mtimeMs, now)) {
      candidates.push({ path: join(shots, name), category: "screenshots", prechecked: false });
    }
  }

  const sized = await mapLimited(candidates, DU_CONCURRENCY, async (c) => ({ ...c, sizeKB: await duKB(c.path) }));
  // Empty folders are noise; the biggest wins first within each category.
  return sized.filter((i) => i.sizeKB > 0).sort((a, b) => b.sizeKB - a.sizeKB);
}
