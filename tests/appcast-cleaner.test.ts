import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { compareVersions, newerItem, parseAppcast } from "../src/lib/appcast";
import {
  DERIVED_DATA_PATH,
  isExcludedCacheEntry,
  isForgotten,
  looksLikeBundleId,
  looksLikeScreenshot,
  precheckCacheEntry,
  precheckDeveloperPath,
} from "../src/lib/cleaner-policy";
import { scanCleaner } from "../src/lib/cleaner-scan";

const APPCAST = `<?xml version="1.0"?>
<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
<channel>
  <item>
    <title>2.1</title>
    <sparkle:releaseNotesLink>https://example.com/notes/2.1</sparkle:releaseNotesLink>
    <sparkle:minimumSystemVersion>14.0</sparkle:minimumSystemVersion>
    <enclosure url="https://example.com/App-2.1.zip" sparkle:version="210" sparkle:shortVersionString="2.1" />
  </item>
  <item>
    <sparkle:version>300</sparkle:version>
    <sparkle:shortVersionString><![CDATA[3.0]]></sparkle:shortVersionString>
    <sparkle:minimumSystemVersion>99.0</sparkle:minimumSystemVersion>
    <enclosure url="https://example.com/App-3.0.zip" />
  </item>
  <item><title>junk</title></item>
</channel></rss>`;

describe("appcast", () => {
  const items = parseAppcast(APPCAST);

  it("reads versions from elements or enclosure attributes and drops version-less items", () => {
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      shortVersion: "2.1",
      version: "210",
      downloadUrl: "https://example.com/App-2.1.zip",
      releaseNotesUrl: "https://example.com/notes/2.1",
      minimumSystemVersion: "14.0",
    });
    expect(items[1].shortVersion).toBe("3.0");
  });

  it("compares versions numerically with pre-releases first", () => {
    expect(compareVersions("1.10", "1.9")).toBe(1);
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
    expect(compareVersions("1.2b", "1.2")).toBe(-1);
    expect(compareVersions("1.2", "1.2b")).toBe(1);
    expect(compareVersions("1.2a", "1.2b")).toBe(-1);
    expect(compareVersions("2.0-rc1", "2.0-rc2")).toBe(-1);
  });

  it("offers the newest item this macOS can run, by bundle version when both exist", () => {
    expect(newerItem(items, { shortVersion: "2.0", bundleVersion: "200" }, "15.2")?.version).toBe("210");
    expect(newerItem(items, { shortVersion: "2.1", bundleVersion: "210" }, "15.2")).toBeNull();
    expect(newerItem(items, { shortVersion: "2.0", bundleVersion: "200" }, "13.0")).toBeNull();
    expect(newerItem(items, { shortVersion: "2.0", bundleVersion: null }, "15.2")?.shortVersion).toBe("2.1");
    expect(newerItem([], { shortVersion: "1", bundleVersion: "1" }, "15.2")).toBeNull();
    const shortOnly = [
      { shortVersion: "5", version: null, downloadUrl: null, releaseNotesUrl: null, minimumSystemVersion: null },
    ];
    expect(newerItem(shortOnly, { shortVersion: null, bundleVersion: null }, "15.2")).toBeNull();
  });
});

describe("cleaner policy", () => {
  it("recognises bundle-id-shaped names", () => {
    expect(looksLikeBundleId("com.example.app")).toBe(true);
    expect(looksLikeBundleId("Google")).toBe(false);
    expect(looksLikeBundleId("a..b")).toBe(false);
  });

  it("hides caches known to break things and pre-checks only cheap ones", () => {
    expect(isExcludedCacheEntry("com.vorssaint.utils")).toBe(true);
    expect(isExcludedCacheEntry("com.spotify.client")).toBe(true);
    expect(isExcludedCacheEntry("Foo.localized")).toBe(true);
    expect(isExcludedCacheEntry("com.example.app")).toBe(false);
    expect(precheckCacheEntry("com.example.app")).toBe(true);
    expect(precheckCacheEntry("com.apple.Safari")).toBe(false);
    expect(precheckCacheEntry("ms-playwright")).toBe(false);
    expect(precheckCacheEntry("Homebrew")).toBe(true);
    expect(precheckCacheEntry("SomeVendor")).toBe(false);
    expect(precheckCacheEntry("com.vorssaint.utils")).toBe(false);
  });

  it("never pre-checks device symbols, nor DerivedData while Xcode runs", () => {
    expect(precheckDeveloperPath("Library/Developer/Xcode/iOS DeviceSupport", false)).toBe(false);
    expect(precheckDeveloperPath(DERIVED_DATA_PATH, true)).toBe(false);
    expect(precheckDeveloperPath(DERIVED_DATA_PATH, false)).toBe(true);
    expect(precheckDeveloperPath("Library/Developer/CoreSimulator/Caches", true)).toBe(true);
  });

  it("spots old macOS screenshots only", () => {
    expect(looksLikeScreenshot("Screenshot 2026-01-02 at 10.00.00.png")).toBe(true);
    expect(looksLikeScreenshot("Screen Recording 2026-01-02.mov")).toBe(true);
    expect(looksLikeScreenshot("holiday.png")).toBe(false);
    expect(isForgotten(0, 31 * 86_400_000)).toBe(true);
    expect(isForgotten(0, 29 * 86_400_000)).toBe(false);
    expect(isForgotten(0, 99 * 86_400_000, 0)).toBe(false);
  });

  it("scans a fake home with the policy applied", async () => {
    const home = await mkdtemp(join(tmpdir(), "vorssaint-cleaner-"));
    const put = async (rel: string) => {
      await mkdir(join(home, rel, ".."), { recursive: true });
      await writeFile(join(home, rel), "x".repeat(5000));
    };
    await put("Library/Caches/com.example.app/blob");
    await put("Library/Caches/com.vorssaint.utils/blob");
    await put("Library/Logs/Example/log.txt");
    await put("Library/Developer/Xcode/DerivedData/Proj/x");
    await put("Desktop/Screenshot 2020-01-01 at 1.00.00.png");
    await put("Desktop/Screenshot new.png");
    await utimes(
      join(home, "Desktop/Screenshot 2020-01-01 at 1.00.00.png"),
      new Date(2020, 0, 1),
      new Date(2020, 0, 1),
    );
    const items = await scanCleaner(home, Date.now(), join(home, "Desktop"));
    const summary = items.map((i) => [i.path.slice(home.length + 1), i.category, i.prechecked]).sort();
    expect(summary).toEqual([
      ["Desktop/Screenshot 2020-01-01 at 1.00.00.png", "screenshots", false],
      ["Library/Caches/com.example.app", "caches", true],
      ["Library/Developer/Xcode/DerivedData", "developer", expect.any(Boolean)],
      ["Library/Logs/Example", "logs", true],
    ]);
  });
});
