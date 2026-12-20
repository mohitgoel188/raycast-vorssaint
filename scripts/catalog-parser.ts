/**
 * Pure parsers that turn Vorssaint's Swift source into the extension catalog.
 *
 * The parsers fail loudly on anything they do not recognise. A silent miss
 * would ship a catalog that quietly drops or mis-gates an action, which is
 * worse than a generator that refuses to run.
 */
import type {
  Catalog,
  CatalogFeature,
  CatalogLinkRow,
  CatalogRole,
  CatalogWindowAction,
} from "../src/lib/catalog-types.ts";

import { CARBON_KEY_CODES } from "../src/lib/carbon-key-codes.ts";

export interface CatalogSources {
  defaults: string;
  globalShortcut: string;
  featureCatalog: string;
  windowLayout: string;
  infoPlist: string;
  /** CommandBarCatalog.swift: the rows vorssaint:// links run. Optional for older sources. */
  commandBarCatalog?: string;
  sourceCommit: string;
}

const MODIFIER_ORDER = ["control", "option", "shift", "command"] as const;

/** The two switches Vorssaint checks before any window-layout shortcut fires. */
const WINDOW_GATE = { feature: "windowLayout", enableKeyName: "windowLayoutShortcutsEnabled" } as const;

type Scalar = boolean | number | string;

/** Text between `open` and the brace that closes the block it opens. */
export function blockAfter(src: string, open: string, from = 0): string {
  const start = src.indexOf(open, from);
  if (start < 0) throw new Error(`Not found in source: ${open}`);
  const braceAt = src.indexOf("{", start + open.length - 1);
  let depth = 0;
  for (let i = braceAt; i < src.length; i++) {
    if (src[i] === "{") depth++;
    if (src[i] === "}" && --depth === 0) return src.slice(braceAt + 1, i);
  }
  throw new Error(`Unbalanced braces after: ${open}`);
}

/**
 * The `case .a, .b: return X` arms of the first `switch self` inside the
 * block that `signature` opens. Each listed case maps to X's source text.
 */
export function switchArms(src: string, signature: string, from = 0): Map<string, string> {
  const body = blockAfter(blockAfter(src, signature, from), "switch self {");
  const arms = new Map<string, string>();
  const arm = /case\s+((?:\.\w+\s*,\s*)*\.\w+)\s*:\s*return\s+([\s\S]*?)(?=\n\s*case\s|\n\s*default\s*:|$)/g;
  for (const match of body.matchAll(arm)) {
    const expr = match[2].trim();
    for (const name of match[1].split(",")) arms.set(name.trim().slice(1), expr);
  }
  if (arms.size === 0) throw new Error(`No switch arms parsed for: ${signature}`);
  return arms;
}

/** `static let name = "value"` constants of `enum DefaultsKey`. */
export function parseDefaultsKeys(defaultsSrc: string): Map<string, string> {
  const body = blockAfter(defaultsSrc, "enum DefaultsKey {");
  const keys = new Map<string, string>();
  for (const m of body.matchAll(/static let (\w+)\s*=\s*"([^"]*)"/g)) keys.set(m[1], m[2]);
  if (!/func featureAvailable\(_ id: String\) -> String \{ "featureAvailable\.\\\(id\)" \}/.test(body)) {
    throw new Error("DefaultsKey.featureAvailable(_:) changed shape; update availabilityKey.");
  }
  return keys;
}

/** `static let fooDefault = GlobalShortcut(keyCode: Int64(kVK_X), modifiers: [...])` as storage values. */
export function parseShortcutDefaults(globalShortcutSrc: string): Map<string, string> {
  const shortcuts = new Map<string, string>();
  const decl =
    /static let (\w+)\s*=\s*GlobalShortcut\(\s*keyCode:\s*Int64\((kVK_\w+)\),\s*modifiers:\s*\[([^\]]*)\]\s*\)/g;
  for (const m of globalShortcutSrc.matchAll(decl)) {
    shortcuts.set(m[1], toStorageValue(m[2], m[3]));
  }
  return shortcuts;
}

export function toStorageValue(keyConstant: string, modifierList: string): string {
  const code = CARBON_KEY_CODES[keyConstant];
  if (code === undefined) throw new Error(`Unknown Carbon key constant ${keyConstant}; add it to carbon-key-codes.ts.`);
  const present = new Set(
    modifierList
      .split(",")
      .map((s) => s.trim().replace(/^\./, ""))
      .filter(Boolean),
  );
  for (const name of present) {
    if (!(MODIFIER_ORDER as readonly string[]).includes(name)) throw new Error(`Unknown modifier .${name}`);
  }
  return `${MODIFIER_ORDER.filter((m) => present.has(m)).join("+")}:${code}`;
}

/** Values of `registeredDefaults` that the gates and shortcuts need, keyed by stored key. */
export function parseRegisteredDefaults(
  defaultsSrc: string,
  keys: Map<string, string>,
  shortcutDefaults: Map<string, string>,
  clearedValue: string,
): Map<string, Scalar> {
  const start = defaultsSrc.indexOf("static let registeredDefaults: [String: Any] = [");
  if (start < 0) throw new Error("registeredDefaults not found");
  const end = defaultsSrc.indexOf("\n    ]", start);
  const body = defaultsSrc.slice(start, end);
  const out = new Map<string, Scalar>();
  for (const m of body.matchAll(/DefaultsKey\.(\w+):\s*([^\n]+?),?\s*$/gm)) {
    const stored = keys.get(m[1]);
    const value = evalScalar(m[2].trim().replace(/,$/, ""), shortcutDefaults, clearedValue);
    if (stored !== undefined && value !== undefined) out.set(stored, value);
  }
  return out;
}

function evalScalar(expr: string, shortcutDefaults: Map<string, string>, clearedValue: string): Scalar | undefined {
  if (expr === "true" || expr === "false") return expr === "true";
  if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
  const str = /^"([^"]*)"$/.exec(expr);
  if (str) return str[1];
  const shortcut = /^GlobalShortcut\.(\w+)\.storageValue$/.exec(expr);
  if (shortcut) {
    const value = shortcutDefaults.get(shortcut[1]);
    if (!value) throw new Error(`registeredDefaults references unknown GlobalShortcut.${shortcut[1]}`);
    return value;
  }
  if (expr === "WindowLayoutAction.clearedShortcutStorageValue") return clearedValue;
  return undefined;
}

export function parseClearedValue(src: string, owner: string): string {
  const block = blockAfter(src, owner);
  const m = /static let clearedShortcutStorageValue\s*=\s*"([^"]*)"/.exec(block);
  if (!m) throw new Error(`clearedShortcutStorageValue not found in ${owner}`);
  return m[1];
}

/** Identifiers listed in `enum AppFeature`'s case declarations. */
export function parseFeatureIds(featureSrc: string): string[] {
  const body = blockAfter(featureSrc, "enum AppFeature: String, CaseIterable {");
  const head = body.split(/\n\s*(?:var|static|init|func|private)\b/)[0].replace(/\/\/[^\n]*/g, "");
  const ids = head
    .replace(/\bcase\b/g, ",")
    .split(/[\s,]+/)
    .filter(Boolean);
  for (const id of ids) if (!/^\w+$/.test(id)) throw new Error(`Unexpected AppFeature token: ${id}`);
  return ids;
}

function key(keys: Map<string, string>, name: string): string {
  const value = keys.get(name);
  if (value === undefined) throw new Error(`DefaultsKey.${name} not found`);
  return value;
}

function parseRoles(
  src: string,
  keys: Map<string, string>,
  shortcutDefaults: Map<string, string>,
  registered: Map<string, Scalar>,
  featureIds: Set<string>,
): CatalogRole[] {
  const enumBody = blockAfter(src, "enum GlobalShortcutRole: CaseIterable, Identifiable {");
  const ids = [...enumBody.split("var id")[0].matchAll(/^\s*case (\w+)\s*$/gm)].map((m) => m[1]);
  const from = src.indexOf("enum GlobalShortcutRole");
  const storage = switchArms(src, "var storageKey: String {", from);
  const defaults = switchArms(src, "var defaultShortcut: GlobalShortcut {", from);
  const enable = switchArms(src, "var requiredEnableKeys: [String] {", from);
  const feature = switchArms(src, "var feature: AppFeature {", from);
  const availability = switchArms(src, "var availabilityFeatures: [AppFeature] {", from);
  const clearable = /var supportsClearing: Bool \{ ([^}]+) \}/.exec(enumBody)?.[1] ?? "";

  return ids.map((id) => {
    const need = (map: Map<string, string>, what: string) => {
      const expr = map.get(id);
      if (expr === undefined) throw new Error(`GlobalShortcutRole.${id} has no ${what} arm`);
      return expr;
    };
    const storageKey = key(keys, need(storage, "storageKey").replace(/^DefaultsKey\./, ""));
    const defaultName = need(defaults, "defaultShortcut").replace(/^\./, "");
    const roleDefault = shortcutDefaults.get(defaultName);
    if (!roleDefault) throw new Error(`GlobalShortcut.${defaultName} (for ${id}) not parsed`);
    const registeredValue = registered.get(storageKey);
    const enableKeys = [...need(enable, "requiredEnableKeys").matchAll(/DefaultsKey\.(\w+)/g)].map((m) =>
      key(keys, m[1]),
    );
    const own = need(feature, "feature").replace(/^\./, "");
    const extra = availability.get(id);
    const features = extra ? [...extra.matchAll(/\.(\w+)/g)].map((m) => m[1]) : [own];
    for (const f of features) if (!featureIds.has(f)) throw new Error(`Role ${id} names unknown feature ${f}`);
    return {
      id,
      storageKey,
      defaultShortcut: typeof registeredValue === "string" ? registeredValue : roleDefault,
      requiredEnableKeys: enableKeys,
      features,
      supportsClearing: new RegExp(`\\.${id}\\b`).test(clearable),
    };
  });
}

function parseWindowActions(
  src: string,
  keys: Map<string, string>,
  registered: Map<string, Scalar>,
): CatalogWindowAction[] {
  const arms = switchArms(src, "var shortcutKey: String {");
  return [...arms].map(([id, expr]) => {
    const storageKey = key(keys, expr.replace(/^DefaultsKey\./, ""));
    const value = registered.get(storageKey);
    return { id, storageKey, defaultShortcut: typeof value === "string" ? value : null };
  });
}

function parseFeatures(src: string, ids: string[]): CatalogFeature[] {
  const installed = switchArms(src, "var installedByDefault: Bool {");
  return ids.map((id) => {
    const expr = installed.get(id);
    if (expr !== "true" && expr !== "false") throw new Error(`AppFeature.${id} has no installedByDefault arm`);
    return { id, availabilityKey: `featureAvailable.${id}`, installedByDefault: expr === "true" };
  });
}

export function parseAppVersion(infoPlist: string): string {
  const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(infoPlist);
  if (!m) throw new Error("CFBundleShortVersionString not found in Info.plist");
  return m[1];
}

/** Row-id templates expanded from a parsed enum; any other interpolated id is skipped. */
const LAYOUT_TEMPLATE = "action.layout.\\(action.rawValue)";

/**
 * Command Bar rows a `vorssaint://run/<id>` link can run, each with the
 * feature check that wraps it. A brace-depth stack tracks the innermost
 * `if AppFeature.X.isAvailable {` around every `id:`; rows outside any such
 * check get no features (they follow only the Command Bar's own switch).
 */
export function parseLinkRows(src: string, windowActionIds: string[]): CatalogLinkRow[] {
  const rows = new Map<string, CatalogLinkRow>();
  const gates: { feature: string; depth: number }[] = [];
  let depth = 0;
  let last: CatalogLinkRow | null = null;
  const add = (id: string) => {
    const features = gates.length ? [gates[gates.length - 1].feature] : [];
    const row = rows.get(id) ?? { id, features, numericRange: null };
    rows.set(id, row);
    last = row;
  };
  for (const line of src.split("\n")) {
    const code = line.replace(/\/\/.*$/, "");
    // Two gate shapes: `if AppFeature.x.isAvailable {` and, inside a loop
    // already guarded by `feature.isAvailable`, `if feature == .x {`.
    const gate =
      /\bif\s+AppFeature\.(\w+)\.isAvailable\b[^{]*\{/.exec(code) ?? /\bif\s+feature\s*==\s*\.(\w+)\s*\{/.exec(code);
    for (const m of code.matchAll(/\bid:\s*"([^"]+)"/g)) {
      if (m[1] === LAYOUT_TEMPLATE) windowActionIds.forEach((w) => add(`action.layout.${w}`));
      else if (!m[1].includes("\\(")) add(m[1]);
    }
    for (const m of code.matchAll(/\(\s*"((?:action|toggle)\.[\w.]+)"\s*,/g)) add(m[1]);
    const range = /numericRange:\s*(?:[\w.]+\s*\?\s*)?(\d+)\.\.\.(\d+)/.exec(code);
    if (range && last) (last as CatalogLinkRow).numericRange = [Number(range[1]), Number(range[2])];
    for (const ch of code) {
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        while (gates.length && gates[gates.length - 1].depth > depth) gates.pop();
      }
    }
    if (gate) gates.push({ feature: gate[1], depth });
  }
  return [...rows.values()];
}

export function buildCatalog(s: CatalogSources): Catalog {
  const keys = parseDefaultsKeys(s.defaults);
  const shortcutDefaults = parseShortcutDefaults(s.globalShortcut);
  const roleCleared = parseClearedValue(s.globalShortcut, "enum GlobalShortcutRole");
  const windowCleared = parseClearedValue(s.windowLayout, "enum WindowLayoutAction");
  const registered = parseRegisteredDefaults(s.defaults, keys, shortcutDefaults, windowCleared);
  const featureIds = parseFeatureIds(s.featureCatalog);
  const roles = parseRoles(s.globalShortcut, keys, shortcutDefaults, registered, new Set(featureIds));
  const windowActions = parseWindowActions(s.windowLayout, keys, registered);
  const windowEnableKey = key(keys, WINDOW_GATE.enableKeyName);

  // Only the bool switches a gate reads are shipped; the rest of the
  // registered defaults are irrelevant to the extension.
  const gateKeys = new Set([...roles.flatMap((r) => r.requiredEnableKeys), windowEnableKey]);
  const registeredBools: Record<string, boolean> = {};
  for (const k of [...gateKeys].sort()) {
    const v = registered.get(k);
    registeredBools[k] = v === true;
  }

  return {
    appVersion: parseAppVersion(s.infoPlist),
    sourceCommit: s.sourceCommit,
    clearedValues: [...new Set([roleCleared, windowCleared])],
    features: parseFeatures(s.featureCatalog, featureIds),
    roles,
    windowActions,
    linkRows: s.commandBarCatalog
      ? parseLinkRows(
          s.commandBarCatalog,
          windowActions.map((w) => w.id),
        )
      : [],
    windowGate: { feature: WINDOW_GATE.feature, enableKey: windowEnableKey },
    registeredBools,
  };
}
