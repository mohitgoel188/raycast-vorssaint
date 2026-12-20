/**
 * Sparkle appcasts: the update feeds most direct-download Mac apps publish
 * (Info.plist SUFeedURL). Pure parsing and version comparison.
 */

export interface AppcastItem {
  /** sparkle:shortVersionString, the marketing version ("2.4.1"). */
  shortVersion: string | null;
  /** sparkle:version, compared against CFBundleVersion. */
  version: string | null;
  downloadUrl: string | null;
  releaseNotesUrl: string | null;
  minimumSystemVersion: string | null;
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`${name.replace(":", "\\:")}\\s*=\\s*"([^"]*)"`).exec(tag);
  return m ? m[1] : null;
}

function element(xml: string, name: string): string | null {
  const m = new RegExp(`<${name}[^>]*>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${name}>`).exec(xml);
  return m ? m[1].trim() : null;
}

export function parseAppcast(xml: string): AppcastItem[] {
  const items: AppcastItem[] = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const item = m[0];
    const enclosure = /<enclosure\b[^>]*>/.exec(item)?.[0] ?? "";
    items.push({
      shortVersion: element(item, "sparkle:shortVersionString") ?? attr(enclosure, "sparkle:shortVersionString"),
      version: element(item, "sparkle:version") ?? attr(enclosure, "sparkle:version"),
      downloadUrl: attr(enclosure, "url"),
      releaseNotesUrl: element(item, "sparkle:releaseNotesLink") ?? element(item, "link"),
      minimumSystemVersion: element(item, "sparkle:minimumSystemVersion"),
    });
  }
  return items.filter((i) => i.version || i.shortVersion);
}

/** Numeric, dot-separated comparison; non-numeric runs compare as text ("1.2b3" < "1.2"). */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) =>
    v
      .trim()
      .split(/[.\-+ ]/)
      .filter(Boolean);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "0";
    const y = pb[i] ?? "0";
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx < ny ? -1 : 1;
    } else if (x !== y) {
      // A pre-release tag sorts before the plain release.
      if (Number.isNaN(nx) !== Number.isNaN(ny)) return Number.isNaN(nx) ? -1 : 1;
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

export interface InstalledVersion {
  shortVersion: string | null;
  bundleVersion: string | null;
}

/**
 * The newest item that is newer than what is installed, or null. Like
 * Sparkle, sparkle:version is compared with CFBundleVersion when both exist.
 */
export function newerItem(items: AppcastItem[], installed: InstalledVersion, macOSVersion: string): AppcastItem | null {
  const eligible = items.filter(
    (i) => !i.minimumSystemVersion || compareVersions(macOSVersion, i.minimumSystemVersion) >= 0,
  );
  const key = (i: AppcastItem) => i.version ?? i.shortVersion ?? "0";
  const newest = eligible.sort((a, b) => compareVersions(key(b), key(a)))[0];
  if (!newest) return null;
  if (newest.version && installed.bundleVersion) {
    return compareVersions(newest.version, installed.bundleVersion) > 0 ? newest : null;
  }
  const candidate = newest.shortVersion ?? newest.version;
  const current = installed.shortVersion ?? installed.bundleVersion;
  return candidate && current && compareVersions(candidate, current) > 0 ? newest : null;
}
