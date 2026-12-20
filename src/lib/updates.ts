/**
 * App Updates, like Vorssaint's: Homebrew, the Mac App Store (when `mas` is
 * installed) and Sparkle feeds of apps neither of those manages.
 */
import { getApplications } from "@raycast/api";

import { newerItem, parseAppcast } from "./appcast";
import { brewInstalled, brewOutdated } from "./brew";
import { findExecutable, run } from "./exec";
import { parseMasOutdated } from "./parsers";

export type UpdateSource = "brew" | "mas" | "sparkle";

export interface AppUpdate {
  key: string;
  source: UpdateSource;
  name: string;
  installed: string;
  available: string;
  /** brew: formula or cask; mas: App Store id; sparkle: app path. */
  ref: string;
  cask?: boolean;
  appPath?: string;
  downloadUrl?: string | null;
  releaseNotesUrl?: string | null;
}

export interface UpdateScan {
  updates: AppUpdate[];
  /** Sources that failed, with the reason, so the list never silently shrinks. */
  problems: string[];
}

const FEED_TIMEOUT_MS = 8000;
const FEED_CONCURRENCY = 8;

async function plist(path: string, key: string): Promise<string | null> {
  try {
    return (await run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", path])).trim() || null;
  } catch {
    return null;
  }
}

async function macOSVersion(): Promise<string> {
  return (await run("/usr/bin/sw_vers", ["-productVersion"])).trim();
}

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { "User-Agent": "Sparkle" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function sparkleUpdates(skipAppNames: Set<string>): Promise<AppUpdate[]> {
  const os = await macOSVersion();
  const apps = (await getApplications()).filter(
    (a) => a.path.startsWith("/Applications/") && !skipAppNames.has(a.path.split("/").pop() ?? ""),
  );
  const results: AppUpdate[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: FEED_CONCURRENCY }, async () => {
      while (next < apps.length) {
        const app = apps[next++];
        const info = `${app.path}/Contents/Info.plist`;
        const feed = await plist(info, "SUFeedURL");
        if (!feed || !/^https:\/\//.test(feed)) continue; // plain-http feeds are not trusted
        try {
          const [shortVersion, bundleVersion, xml] = await Promise.all([
            plist(info, "CFBundleShortVersionString"),
            plist(info, "CFBundleVersion"),
            fetchText(feed),
          ]);
          const item = newerItem(parseAppcast(xml), { shortVersion, bundleVersion }, os);
          if (item) {
            results.push({
              key: `sparkle:${app.path}`,
              source: "sparkle",
              name: app.name,
              installed: shortVersion ?? bundleVersion ?? "?",
              available: item.shortVersion ?? item.version ?? "?",
              ref: app.path,
              appPath: app.path,
              downloadUrl: item.downloadUrl,
              releaseNotesUrl: item.releaseNotesUrl,
            });
          }
        } catch {
          // An unreachable or malformed feed is the vendor's problem, not an update.
        }
      }
    }),
  );
  return results;
}

export async function scanUpdates(): Promise<UpdateScan> {
  const problems: string[] = [];
  const updates: AppUpdate[] = [];

  const caskApps = new Set<string>();
  try {
    const [installed, outdated] = await Promise.all([brewInstalled(), brewOutdated()]);
    for (const p of installed) for (const app of p.apps) caskApps.add(app);
    for (const o of outdated) {
      updates.push({
        key: `brew:${o.cask ? "cask" : "formula"}:${o.name}`,
        source: "brew",
        name: o.name,
        installed: o.installed,
        available: o.current,
        ref: o.name,
        cask: o.cask,
      });
    }
  } catch (error) {
    problems.push(`Homebrew: ${(error as Error).message.split("\n")[0]}`);
  }

  const mas = findExecutable("mas");
  if (mas) {
    try {
      for (const m of parseMasOutdated(await run(mas, ["outdated"]))) {
        updates.push({
          key: `mas:${m.id}`,
          source: "mas",
          name: m.name,
          installed: m.installed,
          available: m.current,
          ref: m.id,
        });
      }
    } catch (error) {
      problems.push(`App Store: ${(error as Error).message.split("\n")[0]}`);
    }
  }

  try {
    updates.push(...(await sparkleUpdates(caskApps)));
  } catch (error) {
    problems.push(`Update feeds: ${(error as Error).message.split("\n")[0]}`);
  }

  updates.sort((a, b) => a.name.localeCompare(b.name));
  return { updates, problems };
}

export async function masUpgrade(id: string): Promise<void> {
  const mas = findExecutable("mas");
  if (!mas || !/^\d+$/.test(id)) throw new Error("mas is not installed");
  await run(mas, ["upgrade", id], { timeoutMs: 30 * 60_000 });
}
