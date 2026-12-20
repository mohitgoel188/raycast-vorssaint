/**
 * Decides, from the catalog and Vorssaint's current preferences, which
 * actions exist right now and whether each can be fired.
 *
 * This mirrors Vorssaint's own gating (GlobalShortcutRole.assignedShortcut,
 * requiredEnableKeys, AppFeature.isAvailable) so Raycast shows exactly what
 * Vorssaint would answer to.
 */
import type { Catalog, CatalogRole, CatalogWindowAction } from "./catalog-types";
import { HIDDEN_ROLES, roleGroup, roleTitle, windowActionTitle, type Group } from "./presentation";
import { parseShortcut, type Shortcut } from "./shortcut";

export type Prefs = Readonly<Record<string, unknown>>;

/**
 * ready: Vorssaint has the shortcut registered.
 * shortcutOff: the feature is installed but a switch keeps the shortcut off.
 * unassigned: the feature is on but no key combination is set.
 */
export type ActionStatus = "ready" | "shortcutOff" | "unassigned";

export interface ResolvedAction {
  /** Stable id for deeplinks: the role id, or "window.<action>". */
  id: string;
  kind: "role" | "window";
  title: string;
  group: Group;
  shortcut: Shortcut | null;
  status: ActionStatus;
  /** Bool preferences that are currently off and keep the shortcut dead. */
  offSwitches: string[];
}

export const WINDOW_PREFIX = "window.";

export function boolPref(catalog: Catalog, prefs: Prefs, key: string): boolean {
  const value = prefs[key];
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  return catalog.registeredBools[key] ?? false;
}

export function isFeatureInstalled(catalog: Catalog, prefs: Prefs, featureId: string): boolean {
  const feature = catalog.features.find((f) => f.id === featureId);
  if (!feature) return false;
  const value = prefs[feature.availabilityKey];
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  return feature.installedByDefault;
}

function status(shortcut: Shortcut | null, offSwitches: string[]): ActionStatus {
  if (offSwitches.length > 0) return "shortcutOff";
  return shortcut ? "ready" : "unassigned";
}

function resolveRole(catalog: Catalog, prefs: Prefs, role: CatalogRole): ResolvedAction | null {
  if (HIDDEN_ROLES.has(role.id)) return null;
  if (!role.features.some((f) => isFeatureInstalled(catalog, prefs, f))) return null;
  const stored = prefs[role.storageKey];
  const cleared = role.supportsClearing && typeof stored === "string" && catalog.clearedValues.includes(stored);
  // Like Vorssaint: an unreadable stored value falls back to the default.
  const shortcut = cleared
    ? null
    : (parseShortcut(stored, catalog.clearedValues) ?? parseShortcut(role.defaultShortcut, catalog.clearedValues));
  const offSwitches = role.requiredEnableKeys.filter((k) => !boolPref(catalog, prefs, k));
  return {
    id: role.id,
    kind: "role",
    title: roleTitle(role.id),
    group: roleGroup(role.id),
    shortcut,
    status: status(shortcut, offSwitches),
    offSwitches,
  };
}

function resolveWindow(catalog: Catalog, prefs: Prefs, action: CatalogWindowAction): ResolvedAction {
  const stored = prefs[action.storageKey];
  // Window actions store "none" when cleared, so a stored value wins outright.
  const shortcut =
    stored !== undefined
      ? parseShortcut(stored, catalog.clearedValues)
      : parseShortcut(action.defaultShortcut, catalog.clearedValues);
  const enableKey = catalog.windowGate.enableKey;
  const offSwitches = boolPref(catalog, prefs, enableKey) ? [] : [enableKey];
  return {
    id: WINDOW_PREFIX + action.id,
    kind: "window",
    title: windowActionTitle(action.id),
    group: "Windows",
    shortcut,
    status: status(shortcut, offSwitches),
    offSwitches,
  };
}

/** Every action whose feature is installed in Vorssaint, in catalog order. */
export function resolveActions(catalog: Catalog, prefs: Prefs): ResolvedAction[] {
  const roles = catalog.roles.map((r) => resolveRole(catalog, prefs, r)).filter((a): a is ResolvedAction => a !== null);
  const windows = isFeatureInstalled(catalog, prefs, catalog.windowGate.feature)
    ? catalog.windowActions.map((w) => resolveWindow(catalog, prefs, w))
    : [];
  return [...roles, ...windows];
}

export type Lookup =
  { kind: "found"; action: ResolvedAction } | { kind: "featureOff"; featureIds: string[] } | { kind: "unknown" };

/** Finds an action by id, telling a missing feature apart from a bad id. */
export function lookupAction(catalog: Catalog, prefs: Prefs, id: string): Lookup {
  const action = resolveActions(catalog, prefs).find((a) => a.id === id);
  if (action) return { kind: "found", action };
  const role = catalog.roles.find((r) => r.id === id && !HIDDEN_ROLES.has(r.id));
  if (role) return { kind: "featureOff", featureIds: role.features };
  if (id.startsWith(WINDOW_PREFIX) && catalog.windowActions.some((w) => WINDOW_PREFIX + w.id === id)) {
    return { kind: "featureOff", featureIds: [catalog.windowGate.feature] };
  }
  return { kind: "unknown" };
}
