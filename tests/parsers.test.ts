import { describe, expect, it } from "vitest";

import { formatBytes, formatKB, percent } from "../src/lib/format";
import {
  parseBrewInstalled,
  parseBrewOutdated,
  parseBrewSearch,
  parseDf,
  parseLsofListen,
  parseMasOutdated,
  parsePmsetBatt,
  parsePs,
  parseRunningApps,
  parseTopCpu,
  parseVmStat,
  splitAddress,
} from "../src/lib/parsers";

describe("lsof", () => {
  it("splits IPv4, IPv6 and wildcard addresses", () => {
    expect(splitAddress("*:8000")).toEqual({ address: "*", port: 8000 });
    expect(splitAddress("127.0.0.1:5432")).toEqual({ address: "127.0.0.1", port: 5432 });
    expect(splitAddress("[::1]:6379")).toEqual({ address: "[::1]", port: 6379 });
    expect(splitAddress(":9")).toEqual({ address: "*", port: 9 });
    expect(splitAddress("nonsense")).toBeNull();
  });

  it("groups by process, merges IPv4/IPv6 duplicates and sorts by port", () => {
    const out = [
      "p501",
      "cpython3.12",
      "Lme",
      "f5",
      "n*:8000",
      "f6",
      "n[::1]:8000",
      "p77",
      "credis-server",
      "Lme",
      "f7",
      "n127.0.0.1:6379",
      "f8",
      "nbogus",
      "",
    ].join("\n");
    expect(parseLsofListen(out)).toEqual([
      { pid: 77, command: "redis-server", user: "me", address: "127.0.0.1", port: 6379 },
      { pid: 501, command: "python3.12", user: "me", address: "*, [::1]", port: 8000 },
    ]);
    expect(parseLsofListen("n*:1\n")).toEqual([]);
  });
});

describe("process and system samples", () => {
  it("parses ps rows with spaces in command names", () => {
    expect(parsePs("  123  45.6  20480 Google Chrome Helper\n bad line\n 9 0.0 16 launchd\n")).toEqual([
      { pid: 123, cpu: 45.6, rssKB: 20480, command: "Google Chrome Helper" },
      { pid: 9, cpu: 0, rssKB: 16, command: "launchd" },
    ]);
  });

  it("takes top's second CPU sample", () => {
    const out = "CPU usage: 50.0% user, 10.0% sys, 40.0% idle\nx\nCPU usage: 5.12% user, 8.33% sys, 86.54% idle\n";
    expect(parseTopCpu(out)).toEqual({ user: 5.12, sys: 8.33, idle: 86.54 });
    expect(parseTopCpu("nothing")).toBeNull();
  });

  it("computes used memory from vm_stat pages", () => {
    const out = [
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
      "Pages free:                               1000.",
      "Pages active:                             100.",
      "Pages inactive:                           50.",
      "Pages wired down:                         20.",
      "Pages purgeable:                          5.",
      "File-backed pages:                        7.",
      "Pages occupied by compressor:             10.",
    ].join("\n");
    expect(parseVmStat(out)).toEqual({
      usedBytes: 130 * 16384,
      compressedBytes: 10 * 16384,
      wiredBytes: 20 * 16384,
      cachedBytes: 62 * 16384,
    });
    expect(parseVmStat("")).toBeNull();
  });

  it("parses df and pmset", () => {
    expect(parseDf("Filesystem 1024-blocks Used Available Capacity\n/dev/disk3s5 100 40 60 40% /")).toEqual({
      totalKB: 100,
      usedKB: 40,
      availableKB: 60,
    });
    expect(parseDf("header only")).toBeNull();
    expect(parseDf("h\n/dev/x a b c")).toBeNull();
    expect(
      parsePmsetBatt(
        "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t85%; discharging; 4:12 remaining present: true",
      ),
    ).toEqual({ percent: 85, state: "discharging", remaining: "4:12", source: "Battery Power" });
    expect(
      parsePmsetBatt("Now drawing from 'AC Power'\n -InternalBattery-0\t100%; charged; 0:00 remaining")?.remaining,
    ).toBe("0:00");
    expect(parsePmsetBatt("-InternalBattery-0\t40%; charging; (no estimate)")).toEqual({
      percent: 40,
      state: "charging",
      remaining: null,
      source: "",
    });
    expect(parsePmsetBatt("Now drawing from 'AC Power'")).toBeNull();
  });

  it("parses System Events app listings", () => {
    const out =
      "Safari\tcom.apple.Safari\t/Applications/Safari.app/\ttrue\nOdd\tmissing value\tmissing value\tfalse\n\nbroken";
    expect(parseRunningApps(out)).toEqual([
      { name: "Safari", bundleId: "com.apple.Safari", path: "/Applications/Safari.app", frontmost: true },
      { name: "Odd", bundleId: null, path: null, frontmost: false },
    ]);
  });
});

describe("homebrew and mas", () => {
  it("parses brew outdated for formulae and casks", () => {
    const json = JSON.stringify({
      formulae: [{ name: "git", installed_versions: ["2.40", "2.41"], current_version: "2.42" }],
      casks: [
        { name: "zed", installed_versions: "0.1", current_version: "0.2" },
        { name: "odd", current_version: "1" },
      ],
    });
    expect(parseBrewOutdated(json)).toEqual([
      { name: "git", cask: false, installed: "2.41", current: "2.42" },
      { name: "zed", cask: true, installed: "0.1", current: "0.2" },
      { name: "odd", cask: true, installed: "?", current: "1" },
    ]);
    expect(parseBrewOutdated("{}")).toEqual([]);
  });

  it("parses installed packages and the apps casks install", () => {
    const json = JSON.stringify({
      formulae: [
        { name: "uv", desc: "Python tool", outdated: true, installed: [{ version: "0.9" }] },
        { name: "bare" },
      ],
      casks: [
        {
          token: "zed",
          desc: "Editor",
          installed: "1.0",
          artifacts: [{ app: ["Zed.app"] }, { binary: ["zed"] }, null],
        },
        { token: "font-x" },
      ],
    });
    expect(parseBrewInstalled(json)).toEqual([
      { name: "bare", cask: false, description: "", version: "?", outdated: false, apps: [] },
      { name: "font-x", cask: true, description: "", version: "?", outdated: false, apps: [] },
      { name: "uv", cask: false, description: "Python tool", version: "0.9", outdated: true, apps: [] },
      { name: "zed", cask: true, description: "Editor", version: "1.0", outdated: false, apps: ["Zed.app"] },
    ]);
  });

  it("parses brew search sections", () => {
    expect(parseBrewSearch("==> Formulae\nzed-cli\nzeek\n\n==> Casks\nzed\nzed@preview\n")).toEqual([
      { name: "zed-cli", cask: false },
      { name: "zeek", cask: false },
      { name: "zed", cask: true },
      { name: "zed@preview", cask: true },
    ]);
    expect(parseBrewSearch("Warning: noise\n")).toEqual([]);
  });

  it("parses mas outdated", () => {
    expect(parseMasOutdated("497799835 Xcode (15.0 -> 15.1)\n409183694  Keynote  (13.1 -> 14.0)\nnoise")).toEqual([
      { id: "497799835", name: "Xcode", installed: "15.0", current: "15.1" },
      { id: "409183694", name: "Keynote", installed: "13.1", current: "14.0" },
    ]);
  });
});

describe("format", () => {
  it("formats sizes and percentages", () => {
    expect(formatKB(512)).toBe("512 KB");
    expect(formatKB(2048)).toBe("2.0 MB");
    expect(formatKB(3 * 1024 * 1024)).toBe("3.00 GB");
    expect(formatKB(null)).toBe("?");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(percent(1, 4)).toBe("25%");
    expect(percent(1, 0)).toBe("?");
  });
});
