import { describe, expect, it } from "vitest";

import { parseLinkRows } from "../scripts/catalog-parser";
import type { Catalog } from "../src/lib/catalog-types";
import {
  coveredRowIds,
  declaresScheme,
  extraRowPresentation,
  isOfferedRow,
  linkUrl,
  splitActionArgument,
} from "../src/lib/links";
import { linksUsable, lookupAction, resolveActions } from "../src/lib/resolve";

const SWIFT = `
enum CommandBarCatalog {
    static func actionEntries() -> [CommandBarEntry] {
        var entries: [CommandBarEntry] = []
        if AppFeature.screenOCR.isAvailable {
            entries.append(CommandBarEntry(
                id: "action.screenOCR", // a comment with id: "fake.id"
                run: { _ in }))
            entries.append(CommandBarEntry(id: "action.screenQR", run: { _ in }))
        }
        if AppFeature.keepAwake.isAvailable {
            let durations: [(String, String, Int)] = [
                ("action.keepAwake.15", s.minutes15, 15),
                ("action.keepAwake.60", s.hour1, 60),
            ]
        }
        if AppFeature.mixer.isAvailable {
            entries.append(CommandBarEntry(
            id: "action.volume",
            numericRange: 0...100,
            run: { _ in }))
        }
        if AppFeature.brightness.isAvailable {
            entries.append(CommandBarEntry(id: "action.brightness", numericRange: enabled ? 5...95 : nil))
        }
        if AppFeature.windowLayout.isAvailable {
            for action in WindowLayoutAction.allCases {
                entries.append(CommandBarEntry(id: "action.layout.\\(action.rawValue)"))
            }
        }
        entries.append(CommandBarEntry(id: "action.wifi"))
        entries.append(CommandBarEntry(id: "action.soundOutput.\\(device.uid)"))
        return AppFeature.allCases.flatMap { feature -> [CommandBarEntry] in
            guard feature.isAvailable else { return [] }
            if feature == .scrollInverter {
                return [entry(id: "toggle.scrollInverter.vertical")]
            }
            return []
        }
    }
}
`;

describe("parseLinkRows", () => {
  const rows = Object.fromEntries(parseLinkRows(SWIFT, ["leftHalf", "maximize"]).map((r) => [r.id, r]));

  it("gates each row on the innermost feature check, in both gate shapes", () => {
    expect(rows["action.screenOCR"].features).toEqual(["screenOCR"]);
    expect(rows["action.screenQR"].features).toEqual(["screenOCR"]);
    expect(rows["action.keepAwake.60"].features).toEqual(["keepAwake"]);
    expect(rows["toggle.scrollInverter.vertical"].features).toEqual(["scrollInverter"]);
    expect(rows["action.wifi"].features).toEqual([]);
  });

  it("reads number ranges, including conditional ones", () => {
    expect(rows["action.volume"].numericRange).toEqual([0, 100]);
    expect(rows["action.brightness"].numericRange).toEqual([5, 95]);
    expect(rows["action.screenOCR"].numericRange).toBeNull();
  });

  it("expands the layout template, skips other interpolations and ignores comments", () => {
    expect(rows["action.layout.leftHalf"].features).toEqual(["windowLayout"]);
    expect(rows["action.layout.maximize"]).toBeDefined();
    expect(Object.keys(rows).some((id) => id.includes("\\\\("))).toBe(false);
    expect(rows["fake.id"]).toBeUndefined();
  });
});

describe("link helpers", () => {
  it("builds links, clamping v into the row's range", () => {
    expect(linkUrl("action.screenOCR")).toBe("vorssaint://run/action.screenOCR");
    expect(linkUrl("action.volume", 40, [0, 100])).toBe("vorssaint://run/action.volume?v=40");
    expect(linkUrl("action.volume", 140, [0, 100])).toBe("vorssaint://run/action.volume?v=100");
    expect(linkUrl("action.volume", -3, [0, 100])).toBe("vorssaint://run/action.volume?v=0");
    expect(linkUrl("action.volume", 33.6)).toBe("vorssaint://run/action.volume?v=34");
    expect(linkUrl("action.volume", Number.NaN, [0, 100])).toBe("vorssaint://run/action.volume");
  });

  it("refuses ids that could smuggle path or query syntax", () => {
    for (const bad of ["../x", "a/b", "a?v=1", "", ".hidden", "a b"]) expect(() => linkUrl(bad)).toThrow();
  });

  it("splits a Raycast argument into id and number", () => {
    expect(splitActionArgument(" action.volume?v=40 ")).toEqual({ id: "action.volume", value: 40 });
    expect(splitActionArgument("action.volume?x=1&v=-5")).toEqual({ id: "action.volume", value: -5 });
    expect(splitActionArgument("screenOCR")).toEqual({ id: "screenOCR" });
    expect(splitActionArgument("action.volume?v=abc")).toEqual({ id: "action.volume" });
  });

  it("detects the scheme in CFBundleURLTypes JSON", () => {
    expect(declaresScheme('[{"CFBundleURLSchemes":["vorssaint-new-file"]},{"CFBundleURLSchemes":["vorssaint"]}]')).toBe(
      true,
    );
    expect(declaresScheme('[{"CFBundleURLSchemes":["vorssaint-new-file"]}]')).toBe(false);
    expect(declaresScheme("not json")).toBe(false);
    expect(declaresScheme("{}")).toBe(false);
  });

  it("offers only plain action and toggle rows", () => {
    expect(isOfferedRow("action.darkMode")).toBe(true);
    expect(isOfferedRow("toggle.scrollInverter.vertical")).toBe(true);
    expect(isOfferedRow("action.restartApp")).toBe(false);
    expect(isOfferedRow("selection.copy")).toBe(false);
    expect(isOfferedRow("action.soundOutput.ABC")).toBe(false);
    expect(extraRowPresentation("action.keepAwake.60")?.title).toBe("Keep Awake for 1 Hour");
    expect(extraRowPresentation("action.screenOCR")).toBeNull();
  });
});

const catalog: Catalog = {
  appVersion: "1",
  sourceCommit: "x",
  clearedValues: ["none"],
  features: [
    { id: "screenOCR", availabilityKey: "featureAvailable.screenOCR", installedByDefault: true },
    { id: "keepAwake", availabilityKey: "featureAvailable.keepAwake", installedByDefault: true },
    { id: "mixer", availabilityKey: "featureAvailable.mixer", installedByDefault: true },
    { id: "windowLayout", availabilityKey: "featureAvailable.windowLayout", installedByDefault: true },
    { id: "commandBar", availabilityKey: "featureAvailable.commandBar", installedByDefault: true },
  ],
  roles: [
    {
      id: "screenOCR",
      storageKey: "screenOCRShortcut",
      defaultShortcut: "control+option+command:17",
      requiredEnableKeys: ["screenOCRShortcutEnabled"],
      features: ["screenOCR"],
      supportsClearing: false,
    },
  ],
  windowActions: [{ id: "topThird", storageKey: "windowLayoutShortcutTopThird", defaultShortcut: "none" }],
  linkRows: [
    { id: "action.screenOCR", features: ["screenOCR"], numericRange: null },
    { id: "action.layout.topThird", features: ["windowLayout"], numericRange: null },
    { id: "action.keepAwake.60", features: ["keepAwake"], numericRange: null },
    { id: "action.volume", features: ["mixer"], numericRange: [0, 100] },
    { id: "action.restartApp", features: [], numericRange: null },
  ],
  windowGate: { feature: "windowLayout", enableKey: "windowLayoutShortcutsEnabled" },
  registeredBools: { screenOCRShortcutEnabled: false, windowLayoutShortcutsEnabled: false },
};
const byId = (prefs: Record<string, unknown>, links: boolean) =>
  Object.fromEntries(resolveActions(catalog, prefs, links).map((a) => [a.id, a]));

describe("resolving with links", () => {
  it("needs both the scheme and the Command Bar installed", () => {
    expect(linksUsable(catalog, {}, true)).toBe(true);
    expect(linksUsable(catalog, {}, false)).toBe(false);
    expect(linksUsable(catalog, { "featureAvailable.commandBar": false }, true)).toBe(false);
  });

  it("makes a switched-off or unassigned shortcut ready through its link", () => {
    const keys = byId({}, false);
    expect(keys.screenOCR.status).toBe("shortcutOff");
    expect(keys.screenOCR.transport).toBe("keys");
    expect(keys.screenOCR.linkId).toBe("action.screenOCR");
    expect(keys["window.topThird"].status).toBe("shortcutOff");

    const linked = byId({}, true);
    expect(linked.screenOCR).toMatchObject({ status: "ready", transport: "link", offSwitches: [] });
    expect(linked["window.topThird"]).toMatchObject({
      status: "ready",
      transport: "link",
      linkId: "action.layout.topThird",
    });
  });

  it("adds link-only rows with their ranges, and never excluded or uninstalled ones", () => {
    expect(byId({}, false)["action.keepAwake.60"]).toBeUndefined();
    const linked = byId({ "featureAvailable.keepAwake": false }, true);
    expect(linked["action.volume"]).toMatchObject({ kind: "link", numericRange: [0, 100], group: "Sound" });
    expect(linked["action.keepAwake.60"]).toBeUndefined();
    expect(linked["action.restartApp"]).toBeUndefined();
    expect(coveredRowIds(catalog).has("action.layout.topThird")).toBe(true);
  });

  it("explains why a link-only id cannot run", () => {
    expect(lookupAction(catalog, {}, "action.keepAwake.60", false)).toEqual({ kind: "needsLinks" });
    expect(lookupAction(catalog, { "featureAvailable.keepAwake": false }, "action.keepAwake.60", true)).toEqual({
      kind: "featureOff",
      featureIds: ["keepAwake"],
    });
    expect(lookupAction(catalog, {}, "action.keepAwake.60", true).kind).toBe("found");
    expect(lookupAction(catalog, {}, "action.restartApp", true).kind).toBe("unknown");
  });
});
