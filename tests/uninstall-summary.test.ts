import { describe, expect, it } from "vitest";

import { uninstallSummary } from "../src/lib/uninstall/summary";

describe("uninstallSummary", () => {
  it("names the app, counts leftovers by kind in a fixed order and totals their size", () => {
    expect(
      uninstallSummary({
        appName: "MacTap",
        includesApp: true,
        leftovers: [
          { kind: "caches", sizeKB: 2048 },
          { kind: "preferences", sizeKB: 4 },
          { kind: "caches", sizeKB: 1024 },
          { kind: "support", sizeKB: null },
        ],
      }),
    ).toBe("MacTap and 4 leftovers (1 support folder, 2 caches, 1 preference file), 3.0 MB");
  });

  it("uses the singular for one leftover", () => {
    expect(
      uninstallSummary({ appName: "MacTap", includesApp: true, leftovers: [{ kind: "preferences", sizeKB: 4 }] }),
    ).toBe("MacTap and 1 leftover (1 preference file), 4 KB");
  });

  it("says so when an app left nothing behind", () => {
    expect(uninstallSummary({ appName: "Tiny", includesApp: true, leftovers: [] })).toBe("Tiny and no leftovers");
  });

  it("describes leftovers alone when the app itself is kept", () => {
    expect(
      uninstallSummary({
        appName: "MacTap",
        includesApp: false,
        leftovers: [
          { kind: "logs", sizeKB: 10 },
          { kind: "other", sizeKB: 10 },
          { kind: "other", sizeKB: 10 },
          { kind: "state", sizeKB: 10 },
          { kind: "containers", sizeKB: 10 },
        ],
      }),
    ).toBe("5 leftovers (1 container, 1 saved state, 1 log, 2 helpers and plug-ins), 50 KB");
  });
});
