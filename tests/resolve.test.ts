import { describe, expect, it } from "vitest";

import type { Catalog } from "../src/lib/catalog-types";
import { boolPref, isFeatureInstalled, lookupAction, resolveActions } from "../src/lib/resolve";

const catalog: Catalog = {
  appVersion: "1.0.0",
  sourceCommit: "abc1234",
  clearedValues: ["none"],
  features: [
    { id: "screenOCR", availabilityKey: "featureAvailable.screenOCR", installedByDefault: true },
    { id: "keepAwake", availabilityKey: "featureAvailable.keepAwake", installedByDefault: true },
    { id: "screenshot", availabilityKey: "featureAvailable.screenshot", installedByDefault: true },
    { id: "screenRecorder", availabilityKey: "featureAvailable.screenRecorder", installedByDefault: true },
    { id: "switcher", availabilityKey: "featureAvailable.switcher", installedByDefault: true },
    { id: "windowLayout", availabilityKey: "featureAvailable.windowLayout", installedByDefault: true },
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
    {
      id: "keepAwake",
      storageKey: "keepAwakeShortcut",
      defaultShortcut: "control+option+command:40",
      requiredEnableKeys: ["hotkeyEnabled"],
      features: ["keepAwake"],
      supportsClearing: true,
    },
    {
      id: "recentCaptures",
      storageKey: "recentCapturesShortcut",
      defaultShortcut: "control+option+command:4",
      requiredEnableKeys: [],
      features: ["screenshot", "screenRecorder"],
      supportsClearing: false,
    },
    {
      id: "switcher",
      storageKey: "switcherShortcut",
      defaultShortcut: "command:48",
      requiredEnableKeys: [],
      features: ["switcher"],
      supportsClearing: false,
    },
  ],
  windowActions: [
    { id: "leftHalf", storageKey: "windowLayoutShortcutLeft", defaultShortcut: "control+option:123" },
    { id: "topThird", storageKey: "windowLayoutShortcutTopThird", defaultShortcut: "none" },
  ],
  linkRows: [],
  windowGate: { feature: "windowLayout", enableKey: "windowLayoutShortcutsEnabled" },
  registeredBools: { hotkeyEnabled: true, screenOCRShortcutEnabled: false, windowLayoutShortcutsEnabled: false },
};

const byId = (prefs: Record<string, unknown>) =>
  Object.fromEntries(resolveActions(catalog, prefs).map((a) => [a.id, a]));

describe("boolPref", () => {
  it("prefers stored bools and numbers over registered defaults", () => {
    expect(boolPref(catalog, {}, "hotkeyEnabled")).toBe(true);
    expect(boolPref(catalog, { hotkeyEnabled: false }, "hotkeyEnabled")).toBe(false);
    expect(boolPref(catalog, { screenOCRShortcutEnabled: 1 }, "screenOCRShortcutEnabled")).toBe(true);
    expect(boolPref(catalog, {}, "neverRegistered")).toBe(false);
  });
});

describe("isFeatureInstalled", () => {
  it("uses the stored flag, then the shipped default", () => {
    expect(isFeatureInstalled(catalog, {}, "screenOCR")).toBe(true);
    expect(isFeatureInstalled(catalog, { "featureAvailable.screenOCR": 0 }, "screenOCR")).toBe(false);
    expect(isFeatureInstalled(catalog, { "featureAvailable.screenOCR": false }, "screenOCR")).toBe(false);
    expect(isFeatureInstalled(catalog, {}, "unknownFeature")).toBe(false);
  });
});

describe("resolveActions", () => {
  it("reports a shortcut that is switched off, with the switch to flip", () => {
    const ocr = byId({}).screenOCR;
    expect(ocr.status).toBe("shortcutOff");
    expect(ocr.offSwitches).toEqual(["screenOCRShortcutEnabled"]);
    expect(ocr.shortcut).toEqual({ keyCode: 17, modifiers: ["control", "option", "command"] });
  });

  it("is ready once every switch is on, using a stored shortcut over the default", () => {
    const ocr = byId({ screenOCRShortcutEnabled: true, screenOCRShortcut: "shift+command:1" }).screenOCR;
    expect(ocr.status).toBe("ready");
    expect(ocr.shortcut).toEqual({ keyCode: 1, modifiers: ["shift", "command"] });
  });

  it("falls back to the default when the stored value is unreadable", () => {
    expect(byId({ screenOCRShortcutEnabled: true, screenOCRShortcut: "garbage" }).screenOCR.shortcut?.keyCode).toBe(17);
  });

  it("honours a cleared shortcut only where Vorssaint allows clearing", () => {
    expect(byId({ keepAwakeShortcut: "none" }).keepAwake.status).toBe("unassigned");
    expect(byId({ screenOCRShortcutEnabled: true, screenOCRShortcut: "none" }).screenOCR.status).toBe("ready");
  });

  it("hides actions whose feature is uninstalled, and the switchers always", () => {
    const actions = byId({ "featureAvailable.keepAwake": false });
    expect(actions.keepAwake).toBeUndefined();
    expect(actions.switcher).toBeUndefined();
  });

  it("keeps a role while any of its features is installed", () => {
    expect(byId({ "featureAvailable.screenshot": false }).recentCaptures).toBeDefined();
    expect(
      byId({ "featureAvailable.screenshot": false, "featureAvailable.screenRecorder": false }).recentCaptures,
    ).toBeUndefined();
  });

  it("gates window actions on the layout feature and its shortcut switch", () => {
    expect(byId({})["window.leftHalf"].status).toBe("shortcutOff");
    const on = byId({ windowLayoutShortcutsEnabled: true });
    expect(on["window.leftHalf"].status).toBe("ready");
    expect(on["window.topThird"].status).toBe("unassigned");
    expect(
      byId({ windowLayoutShortcutsEnabled: true, windowLayoutShortcutTopThird: "control:5" })["window.topThird"].status,
    ).toBe("ready");
    expect(
      byId({ windowLayoutShortcutsEnabled: true, windowLayoutShortcutLeft: "none" })["window.leftHalf"].status,
    ).toBe("unassigned");
    expect(byId({ "featureAvailable.windowLayout": false })["window.leftHalf"]).toBeUndefined();
  });
});

describe("lookupAction", () => {
  it("finds live actions", () => {
    expect(lookupAction(catalog, {}, "keepAwake").kind).toBe("found");
  });

  it("tells an uninstalled feature apart from an unknown id", () => {
    expect(lookupAction(catalog, { "featureAvailable.keepAwake": false }, "keepAwake")).toEqual({
      kind: "featureOff",
      featureIds: ["keepAwake"],
    });
    expect(lookupAction(catalog, { "featureAvailable.windowLayout": false }, "window.leftHalf")).toEqual({
      kind: "featureOff",
      featureIds: ["windowLayout"],
    });
    expect(lookupAction(catalog, {}, "switcher").kind).toBe("unknown");
    expect(lookupAction(catalog, {}, "window.nope").kind).toBe("unknown");
    expect(lookupAction(catalog, {}, "nope").kind).toBe("unknown");
  });
});
