import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  blockAfter,
  buildCatalog,
  parseAppVersion,
  parseClearedValue,
  parseDefaultsKeys,
  parseFeatureIds,
  parseRegisteredDefaults,
  parseShortcutDefaults,
  switchArms,
  toStorageValue,
} from "../scripts/catalog-parser";
import type { Catalog } from "../src/lib/catalog-types";
import { parseShortcut } from "../src/lib/shortcut";

const DEFAULTS_SWIFT = `
enum DefaultsKey {
    static let hotkeyEnabled = "hotkeyEnabled"
    static let keepAwakeShortcut = "keepAwakeShortcut"
    static let ocrOn = "screenOCRShortcutEnabled"
    static let screenOCRShortcut = "screenOCRShortcut"
    static let windowLayoutShortcutsEnabled = "windowLayoutShortcutsEnabled"
    static let windowLayoutShortcutLeft = "windowLayoutShortcutLeft"
    static let windowLayoutShortcutTopThird = "windowLayoutShortcutTopThird"
    static func featureAvailable(_ id: String) -> String { "featureAvailable.\\(id)" }
}
enum Defaults {
    static let registeredDefaults: [String: Any] = [
        DefaultsKey.hotkeyEnabled: true,
        DefaultsKey.ocrOn: false,
        DefaultsKey.keepAwakeShortcut: "control+option+command:40",
        DefaultsKey.windowLayoutShortcutLeft: GlobalShortcut.windowLayoutLeftDefault.storageValue,
        DefaultsKey.windowLayoutShortcutTopThird: WindowLayoutAction.clearedShortcutStorageValue,
        DefaultsKey.batteryLimit: 10,
        DefaultsKey.somethingComplex: SomeEnum.value.rawValue,
    ]
}
`;

const SHORTCUT_SWIFT = `
struct GlobalShortcut {
    static let keepAwakeDefault = GlobalShortcut(keyCode: Int64(kVK_ANSI_K),
                                                 modifiers: [.control, .option, .command])
    static let screenOCRDefault = GlobalShortcut(keyCode: Int64(kVK_ANSI_T),
                                                 modifiers: [.command, .control, .option])
    static let windowLayoutLeftDefault = GlobalShortcut(keyCode: Int64(kVK_LeftArrow),
                                                        modifiers: [.control, .option])
}
enum GlobalShortcutRole: CaseIterable, Identifiable {
    case keepAwake
    case screenOCR

    var id: String { storageKey }

    var storageKey: String {
        switch self {
        case .keepAwake: return DefaultsKey.keepAwakeShortcut
        case .screenOCR: return DefaultsKey.screenOCRShortcut
        }
    }

    var defaultShortcut: GlobalShortcut {
        switch self {
        case .keepAwake: return .keepAwakeDefault
        case .screenOCR: return .screenOCRDefault
        }
    }

    static let clearedShortcutStorageValue = "none"

    var supportsClearing: Bool { self == .keepAwake }

    var requiredEnableKeys: [String] {
        switch self {
        case .keepAwake: return [DefaultsKey.hotkeyEnabled]
        case .screenOCR: return [DefaultsKey.ocrOn]
        }
    }

    var feature: AppFeature {
        switch self {
        case .keepAwake: return .keepAwake
        case .screenOCR: return .screenOCR
        }
    }

    var availabilityFeatures: [AppFeature] {
        switch self {
        case .screenOCR: return [.screenOCR, .screenshot]
        default: return [feature]
        }
    }
}
`;

const FEATURE_SWIFT = `
enum AppFeature: String, CaseIterable {
    // Energy
    case keepAwake, windowLayout
    // Tools
    case screenOCR,
         screenshot
    var availabilityKey: String { DefaultsKey.featureAvailable(rawValue) }
    var installedByDefault: Bool {
        switch self {
        case .keepAwake, .windowLayout,
             .screenOCR:
            return true
        case .screenshot:
            return false
        }
    }
}
`;

const WINDOW_SWIFT = `
enum WindowLayoutAction: CaseIterable {
    case leftHalf, topThird
    static let clearedShortcutStorageValue = "none"
    var shortcutKey: String {
        switch self {
        case .leftHalf: return DefaultsKey.windowLayoutShortcutLeft
        case .topThird: return DefaultsKey.windowLayoutShortcutTopThird
        }
    }
}
`;

const PLIST = "<key>CFBundleShortVersionString</key>\n\t<string>9.8.7</string>";

const sources = {
  defaults: DEFAULTS_SWIFT,
  globalShortcut: SHORTCUT_SWIFT,
  featureCatalog: FEATURE_SWIFT,
  windowLayout: WINDOW_SWIFT,
  infoPlist: PLIST,
  sourceCommit: "deadbee",
};

describe("low-level parsers", () => {
  it("extracts balanced blocks and fails on missing or unbalanced ones", () => {
    expect(blockAfter("a { b { c } d } e", "a {")).toBe(" b { c } d ");
    expect(() => blockAfter("x", "a {")).toThrow(/Not found/);
    expect(() => blockAfter("a { b", "a {")).toThrow(/Unbalanced/);
  });

  it("maps multi-case switch arms", () => {
    const arms = switchArms(
      "var f: X {\n switch self {\n case .a, .b:\n return 1\n case .c: return 2\n }\n}",
      "var f: X {",
    );
    expect([...arms]).toEqual([
      ["a", "1"],
      ["b", "1"],
      ["c", "2"],
    ]);
    expect(() => switchArms("var f: X { switch self { } }", "var f: X {")).toThrow(/No switch arms/);
  });

  it("reads DefaultsKey constants and insists on the featureAvailable shape", () => {
    expect(parseDefaultsKeys(DEFAULTS_SWIFT).get("ocrOn")).toBe("screenOCRShortcutEnabled");
    expect(() => parseDefaultsKeys('enum DefaultsKey { static let a = "a" }')).toThrow(/featureAvailable/);
  });

  it("converts shortcut declarations to storage values in Vorssaint's order", () => {
    const defaults = parseShortcutDefaults(SHORTCUT_SWIFT);
    expect(defaults.get("screenOCRDefault")).toBe("control+option+command:17");
    expect(defaults.get("windowLayoutLeftDefault")).toBe("control+option:123");
    expect(toStorageValue("kVK_F2", "")).toBe(":120");
    expect(() => toStorageValue("kVK_Mystery", ".command")).toThrow(/Unknown Carbon/);
    expect(() => toStorageValue("kVK_ANSI_A", ".hyper")).toThrow(/Unknown modifier/);
  });

  it("evaluates registered defaults it understands and skips the rest", () => {
    const keys = parseDefaultsKeys(DEFAULTS_SWIFT);
    const registered = parseRegisteredDefaults(DEFAULTS_SWIFT, keys, parseShortcutDefaults(SHORTCUT_SWIFT), "none");
    expect(Object.fromEntries(registered)).toEqual({
      hotkeyEnabled: true,
      screenOCRShortcutEnabled: false,
      keepAwakeShortcut: "control+option+command:40",
      windowLayoutShortcutLeft: "control+option:123",
      windowLayoutShortcutTopThird: "none",
    });
    expect(() =>
      parseRegisteredDefaults(
        "static let registeredDefaults: [String: Any] = [\n DefaultsKey.hotkeyEnabled: GlobalShortcut.missing.storageValue,\n    ]",
        keys,
        new Map(),
        "none",
      ),
    ).toThrow(/unknown GlobalShortcut/);
    expect(() => parseRegisteredDefaults("", keys, new Map(), "none")).toThrow(/registeredDefaults/);
  });

  it("reads feature ids across lines and comments", () => {
    expect(parseFeatureIds(FEATURE_SWIFT)).toEqual(["keepAwake", "windowLayout", "screenOCR", "screenshot"]);
  });

  it("reads cleared values and the app version", () => {
    expect(parseClearedValue(WINDOW_SWIFT, "enum WindowLayoutAction")).toBe("none");
    expect(() => parseClearedValue("enum X { }", "enum X")).toThrow(/clearedShortcutStorageValue/);
    expect(parseAppVersion(PLIST)).toBe("9.8.7");
    expect(() => parseAppVersion("")).toThrow(/CFBundleShortVersionString/);
  });
});

describe("buildCatalog", () => {
  const catalog = buildCatalog(sources);

  it("builds roles with registered shortcuts, gates and availability", () => {
    expect(catalog.appVersion).toBe("9.8.7");
    expect(catalog.roles).toEqual([
      {
        id: "keepAwake",
        storageKey: "keepAwakeShortcut",
        defaultShortcut: "control+option+command:40",
        requiredEnableKeys: ["hotkeyEnabled"],
        features: ["keepAwake"],
        supportsClearing: true,
      },
      {
        id: "screenOCR",
        storageKey: "screenOCRShortcut",
        defaultShortcut: "control+option+command:17",
        requiredEnableKeys: ["screenOCRShortcutEnabled"],
        features: ["screenOCR", "screenshot"],
        supportsClearing: false,
      },
    ]);
  });

  it("builds window actions, features and gate defaults", () => {
    expect(catalog.windowActions).toEqual([
      { id: "leftHalf", storageKey: "windowLayoutShortcutLeft", defaultShortcut: "control+option:123" },
      { id: "topThird", storageKey: "windowLayoutShortcutTopThird", defaultShortcut: "none" },
    ]);
    expect(catalog.features.find((f) => f.id === "screenshot")).toEqual({
      id: "screenshot",
      availabilityKey: "featureAvailable.screenshot",
      installedByDefault: false,
    });
    expect(catalog.registeredBools).toEqual({
      hotkeyEnabled: true,
      screenOCRShortcutEnabled: false,
      windowLayoutShortcutsEnabled: false,
    });
  });

  it("fails loudly when a role misses an arm or names an unknown feature", () => {
    const missingArm = SHORTCUT_SWIFT.replace("case .screenOCR: return .screenOCRDefault", "");
    expect(() => buildCatalog({ ...sources, globalShortcut: missingArm })).toThrow(/no defaultShortcut arm/);
    const badFeature = SHORTCUT_SWIFT.replace("[.screenOCR, .screenshot]", "[.ghost]");
    expect(() => buildCatalog({ ...sources, globalShortcut: badFeature })).toThrow(/unknown feature ghost/);
    const badKey = SHORTCUT_SWIFT.replace("DefaultsKey.ocrOn]", "DefaultsKey.missing]");
    expect(() => buildCatalog({ ...sources, globalShortcut: badKey })).toThrow(/DefaultsKey.missing/);
  });
});

describe("checked-in catalog", () => {
  const catalog = JSON.parse(readFileSync(join(__dirname, "../src/generated/catalog.json"), "utf8")) as Catalog;
  const featureIds = new Set(catalog.features.map((f) => f.id));

  it("has parseable defaults, known features and a default for every gate", () => {
    for (const role of catalog.roles) {
      expect(parseShortcut(role.defaultShortcut, catalog.clearedValues), role.id).not.toBeNull();
      for (const f of role.features) expect(featureIds.has(f), `${role.id} → ${f}`).toBe(true);
      for (const k of role.requiredEnableKeys) expect(k in catalog.registeredBools, k).toBe(true);
    }
    expect(featureIds.has(catalog.windowGate.feature)).toBe(true);
    expect(catalog.windowGate.enableKey in catalog.registeredBools).toBe(true);
  });
});

// Full parse of a real checkout: VORSSAINT_SRC=/path/to/vorssaint-utils npm test
const realSource = process.env.VORSSAINT_SRC ?? join(__dirname, "../.cache/vorssaint-utils");
describe.skipIf(!existsSync(join(realSource, "Sources/Vorssaint")))("real Vorssaint source", () => {
  it("parses every shortcut role in the source", () => {
    const read = (rel: string) => readFileSync(join(realSource, rel), "utf8");
    const swift = read("Sources/Vorssaint/Core/GlobalShortcut.swift");
    const catalog = buildCatalog({
      defaults: read("Sources/Vorssaint/Core/Defaults.swift"),
      globalShortcut: swift,
      featureCatalog: read("Sources/Vorssaint/Core/FeatureCatalog.swift"),
      windowLayout: read("Sources/Vorssaint/Services/WindowLayout/WindowLayoutSupport.swift"),
      infoPlist: read("Resources/Info.plist"),
      sourceCommit: "test",
    });
    const roleCases = blockAfter(swift, "enum GlobalShortcutRole: CaseIterable, Identifiable {")
      .split("var id")[0]
      .match(/^\s*case \w+\s*$/gm);
    expect(catalog.roles).toHaveLength(roleCases?.length ?? -1);
    expect(catalog.windowActions.length).toBeGreaterThan(10);
  });
});
