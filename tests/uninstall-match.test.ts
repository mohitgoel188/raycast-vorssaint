import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  appBaseName,
  isProtectedBundleId,
  isSystemApp,
  matchesLeftover,
  SHARED_FOLDERS,
  stripLeftoverSuffix,
  USER_FOLDERS,
  type AppIdentity,
  type SearchFolder,
} from "../src/lib/uninstall/match";
import { scanLeftovers } from "../src/lib/uninstall/scan";

const folder = (relative: string): SearchFolder => {
  const found = [...SHARED_FOLDERS, ...USER_FOLDERS].find((x) => x.relative === relative);
  if (!found) throw new Error(relative);
  return found;
};

const joplin: AppIdentity = {
  name: "Joplin",
  bundleIds: ["net.cozic.joplin-desktop", "net.cozic.joplin-desktop.helper"],
  appGroups: ["A9BXAFS6CT.net.cozic.joplin"],
};

describe("protection", () => {
  it("never claims Apple, Vorssaint or shared updater identifiers", () => {
    expect(isProtectedBundleId("com.apple.Safari")).toBe(true);
    expect(isProtectedBundleId("com.vorssaint.utils")).toBe(true);
    expect(isProtectedBundleId("vorss.helper")).toBe(true);
    expect(isProtectedBundleId("com.apple")).toBe(true);
    expect(isProtectedBundleId("org.sparkle-project.Sparkle")).toBe(true);
    expect(isProtectedBundleId("com.segmentfault.app")).toBe(false);
    expect(isProtectedBundleId("net.cozic.joplin-desktop")).toBe(false);
  });

  it("treats /System apps and Apple-signed ids as system apps", () => {
    expect(isSystemApp("/System/Applications/Mail.app", null)).toBe(true);
    expect(isSystemApp("/Applications/Safari.app", "com.apple.Safari")).toBe(true);
    expect(isSystemApp("/Applications/Joplin.app", "net.cozic.joplin-desktop")).toBe(false);
    expect(isSystemApp("/Applications/Unknown.app", null)).toBe(false);
  });
});

describe("names", () => {
  it("strips leftover suffixes and version or channel suffixes", () => {
    expect(stripLeftoverSuffix("net.cozic.joplin-desktop.plist")).toBe("net.cozic.joplin-desktop");
    expect(stripLeftoverSuffix("x.savedState")).toBe("x");
    expect(stripLeftoverSuffix("Joplin")).toBe("Joplin");
    expect(appBaseName("Visual Studio Code 2.app")).toBe("Visual Studio Code");
    expect(appBaseName("Firefox Nightly")).toBe("Firefox");
  });
});

describe("matchesLeftover", () => {
  it("matches bundle ids, their sub-identifiers and suffixed files", () => {
    expect(matchesLeftover("net.cozic.joplin-desktop", folder("Caches"), joplin)).toBe(true);
    expect(matchesLeftover("net.cozic.joplin-desktop.plist", folder("Preferences"), joplin)).toBe(true);
    expect(matchesLeftover("net.cozic.joplin-desktop.ShipIt", folder("Caches"), joplin)).toBe(true);
    expect(matchesLeftover("net.cozic.joplin-desktop.helper.plist", folder("LaunchAgents"), joplin)).toBe(true);
    expect(matchesLeftover("net.cozic.joplin-desktopx", folder("Caches"), joplin)).toBe(false);
  });

  it("matches the display name only where Vorssaint allows name matches, and exactly", () => {
    expect(matchesLeftover("Joplin", folder("Application Support"), joplin)).toBe(true);
    expect(matchesLeftover("joplin", folder("Logs"), joplin)).toBe(true);
    expect(matchesLeftover("Joplin", folder("LaunchAgents"), joplin)).toBe(false);
    expect(matchesLeftover("Joplin Web Clipper", folder("Application Support"), joplin)).toBe(false);
    expect(matchesLeftover("Zd", folder("Application Support"), { ...joplin, name: "Zd" })).toBe(false);
  });

  it("matches Group Containers only by signed app group", () => {
    expect(matchesLeftover("A9BXAFS6CT.net.cozic.joplin", folder("Group Containers"), joplin)).toBe(true);
    expect(matchesLeftover("net.cozic.joplin-desktop", folder("Group Containers"), joplin)).toBe(false);
  });

  it("matches ByHost preferences only with a host UUID", () => {
    const byHost = folder("Preferences/ByHost");
    expect(matchesLeftover("net.cozic.joplin-desktop.0A1B2C3D-0000-1111-2222-333344445555.plist", byHost, joplin)).toBe(
      true,
    );
    expect(matchesLeftover("net.cozic.joplin-desktop.notauuid.plist", byHost, joplin)).toBe(false);
    expect(matchesLeftover("net.cozic.joplin-desktop.txt", byHost, joplin)).toBe(false);
  });

  it("refuses protected entries even when an app lists a protected id", () => {
    const sneaky: AppIdentity = { name: "Sneaky", bundleIds: ["com.apple.Safari"], appGroups: [] };
    expect(matchesLeftover("com.apple.Safari.plist", folder("Preferences"), sneaky)).toBe(false);
    expect(
      matchesLeftover("org.sparkle-project.Sparkle", folder("Caches"), {
        ...joplin,
        name: "org.sparkle-project.Sparkle",
      }),
    ).toBe(false);
  });
});

describe("scanLeftovers", () => {
  it("finds matches in a fake home Library and skips the rest", async () => {
    const home = await mkdtemp(join(tmpdir(), "vorssaint-uninstall-"));
    const lib = join(home, "Library");
    await mkdir(join(lib, "Caches/net.cozic.joplin-desktop"), { recursive: true });
    await mkdir(join(lib, "Application Support/Joplin"), { recursive: true });
    await mkdir(join(lib, "Application Support/Other"), { recursive: true });
    await mkdir(join(lib, "Preferences"), { recursive: true });
    await writeFile(join(lib, "Preferences/net.cozic.joplin-desktop.plist"), "x");
    await writeFile(join(lib, "Preferences/com.apple.finder.plist"), "x");
    const result = await scanLeftovers(joplin, home);
    const mine = result.leftovers
      .filter((l) => l.path.startsWith(home))
      .map((l) => [l.path.slice(lib.length + 1), l.kind]);
    expect(mine).toEqual([
      ["Application Support/Joplin", "support"],
      ["Caches/net.cozic.joplin-desktop", "caches"],
      ["Preferences/net.cozic.joplin-desktop.plist", "preferences"],
    ]);
    expect(result.leftovers.every((l) => l.sizeKB === null || l.sizeKB >= 0)).toBe(true);
  });
});

describe("bundle processes", () => {
  it("matches only processes inside the bundle, with the path taken literally", async () => {
    const { bundleProcessPattern } = await import("../src/lib/uninstall/match");
    const pattern = new RegExp(bundleProcessPattern("/Applications/C++ Studio (Beta).app/"));
    expect(pattern.test("/Applications/C++ Studio (Beta).app/Contents/MacOS/Studio")).toBe(true);
    expect(
      pattern.test("/Applications/C++ Studio (Beta).app/Contents/Library/LoginItems/Helper.app/Contents/MacOS/Helper"),
    ).toBe(true);
    expect(pattern.test("/Applications/CXX Studio (Beta).app/Contents/MacOS/Studio")).toBe(false);
    expect(pattern.test("/usr/bin/perl /Applications/C++ Studio (Beta).app/Contents/Resources/x.pl")).toBe(true);
    expect(pattern.test("/opt/Other/Applications/C++ Studio (Beta).app/Contents/MacOS/x")).toBe(false);
    expect(
      new RegExp(bundleProcessPattern("/Applications/MacTap.app")).test(
        "/Applications/MacTap.app/Contents/MacOS/MacTap",
      ),
    ).toBe(true);
  });

  it("parses pgrep output and never returns launchd or the caller", async () => {
    const { parsePids } = await import("../src/lib/uninstall/match");
    expect(parsePids("123\n 456 \n\njunk\n1\n789\n", 789)).toEqual([123, 456]);
    expect(parsePids("")).toEqual([]);
  });
});
