/**
 * Decides, from the catalog and Vorssaint's current preferences, which
 * actions exist right now and how each can be fired.
 *
 * Two ways to reach Vorssaint:
 * - keys: type the global shortcut it registered (every version);
 * - link: open vorssaint://run/<row id> (builds with PR #3807, while the
 *   Command Bar is installed). A link needs no shortcut, so it wins.
 *
 * Gating mirrors Vorssaint's own (GlobalShortcutRole.assignedShortcut,
 * requiredEnableKeys, AppFeature.isAvailable, the Command Bar row checks),
 * so Raycast shows exactly what Vorssaint would answer to.
 */
import type { Catalog, CatalogLinkRow, CatalogRole, CatalogWindowAction } from "./catalog-types";
import { coveredRowIds, extraRowPresentation, findRow, isOfferedRow, LAYOUT_ROW_PREFIX, ROLE_ROWS } from "./links";
import { HIDDEN_ROLES, roleGroup, roleTitle, windowActionTitle, type Group } from "./presentation";
import { parseShortcut, type Shortcut } from "./shortcut";

export type Prefs = Readonly<Record<string, unknown>>;

/**
 * ready: Vorssaint will answer, by link or by its registered shortcut.
 * shortcutOff: the feature is installed but a switch keeps the shortcut off.
 * unassigned: the feature is on but no key combination is set.
 */
export type ActionStatus = "ready" | "shortcutOff" | "unassigned";

export interface ResolvedAction {
  /** Stable id for deeplinks: the role id, "window.<action>", or a Command Bar row id. */
  id: string;
  kind: "role" | "window" | "link";
  title: string;
  group: Group;
  shortcut: Shortcut | null;
  status: ActionStatus;
  /** How a ready action is fired. */
  transport: "keys" | "link";
  /** Command Bar row a link runs, when the action has one. */
  linkId: string | null;
  /** The `v` range of rows that take a number. */
  numericRange: [number, number] | null;
  /** Bool preferences that are currently off and keep the shortcut dead. */
  offSwitches: string[];
}

export const WINDOW_PREFIX = "window.";
export const COMMAND_BAR_FEATURE = "commandBar";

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

/** Links run only when the app declares the scheme and the Command Bar is installed (PR #3807's rule). */
export function linksUsable(catalog: Catalog, prefs: Prefs, schemeDeclared: boolean): boolean {
  return schemeDeclared && isFeatureInstalled(catalog, prefs, COMMAND_BAR_FEATURE);
}

function rowAvailable(catalog: Catalog, prefs: Prefs, row: CatalogLinkRow | undefined): row is CatalogLinkRow {
  return (
    row !== undefined && (row.features.length === 0 || row.features.some((f) => isFeatureInstalled(catalog, prefs, f)))
  );
}

function keyStatus(shortcut: Shortcut | null, offSwitches: string[]): ActionStatus {
  if (offSwitches.length > 0) return "shortcutOff";
  return shortcut ? "ready" : "unassigned";
}

/** Upgrades a keystroke action to a link when its row is reachable. */
function withLink(
  catalog: Catalog,
  prefs: Prefs,
  links: boolean,
  action: Omit<ResolvedAction, "transport" | "linkId" | "numericRange">,
  rowId: string | undefined,
): ResolvedAction {
  const row = rowId ? findRow(catalog, rowId) : undefined;
  if (links && rowAvailable(catalog, prefs, row)) {
    return {
      ...action,
      status: "ready",
      transport: "link",
      linkId: row.id,
      numericRange: row.numericRange,
      offSwitches: [],
    };
  }
  return { ...action, transport: "keys", linkId: row?.id ?? null, numericRange: row?.numericRange ?? null };
}

function resolveRole(catalog: Catalog, prefs: Prefs, links: boolean, role: CatalogRole): ResolvedAction | null {
  if (HIDDEN_ROLES.has(role.id)) return null;
  if (!role.features.some((f) => isFeatureInstalled(catalog, prefs, f))) return null;
  const stored = prefs[role.storageKey];
  const cleared = role.supportsClearing && typeof stored === "string" && catalog.clearedValues.includes(stored);
  // Like Vorssaint: an unreadable stored value falls back to the default.
  const shortcut = cleared
    ? null
    : (parseShortcut(stored, catalog.clearedValues) ?? parseShortcut(role.defaultShortcut, catalog.clearedValues));
  const offSwitches = role.requiredEnableKeys.filter((k) => !boolPref(catalog, prefs, k));
  return withLink(
    catalog,
    prefs,
    links,
    {
      id: role.id,
      kind: "role",
      title: roleTitle(role.id),
      group: roleGroup(role.id),
      shortcut,
      status: keyStatus(shortcut, offSwitches),
      offSwitches,
    },
    ROLE_ROWS[role.id],
  );
}

function resolveWindow(catalog: Catalog, prefs: Prefs, links: boolean, action: CatalogWindowAction): ResolvedAction {
  const stored = prefs[action.storageKey];
  // Window actions store "none" when cleared, so a stored value wins outright.
  const shortcut =
    stored !== undefined
      ? parseShortcut(stored, catalog.clearedValues)
      : parseShortcut(action.defaultShortcut, catalog.clearedValues);
  const enableKey = catalog.windowGate.enableKey;
  const offSwitches = boolPref(catalog, prefs, enableKey) ? [] : [enableKey];
  return withLink(
    catalog,
    prefs,
    links,
    {
      id: WINDOW_PREFIX + action.id,
      kind: "window",
      title: windowActionTitle(action.id),
      group: "Windows",
      shortcut,
      status: keyStatus(shortcut, offSwitches),
      offSwitches,
    },
    LAYOUT_ROW_PREFIX + action.id,
  );
}

function resolveExtraRows(catalog: Catalog, prefs: Prefs): ResolvedAction[] {
  const covered = coveredRowIds(catalog);
  return catalog.linkRows.flatMap((row) => {
    const look = extraRowPresentation(row.id);
    if (covered.has(row.id) || !isOfferedRow(row.id) || !look || !rowAvailable(catalog, prefs, row)) return [];
    return [
      {
        id: row.id,
        kind: "link" as const,
        title: look.title,
        group: look.group,
        shortcut: null,
        status: "ready" as const,
        transport: "link" as const,
        linkId: row.id,
        numericRange: row.numericRange,
        offSwitches: [],
      },
    ];
  });
}

/**
 * Every action whose feature is installed in Vorssaint, in catalog order.
 * `links` says whether vorssaint:// links can be used (see linksUsable).
 */
export function resolveActions(catalog: Catalog, prefs: Prefs, links = false): ResolvedAction[] {
  const roles = catalog.roles
    .map((r) => resolveRole(catalog, prefs, links, r))
    .filter((a): a is ResolvedAction => a !== null);
  const windows = isFeatureInstalled(catalog, prefs, catalog.windowGate.feature)
    ? catalog.windowActions.map((w) => resolveWindow(catalog, prefs, links, w))
    : [];
  return [...roles, ...windows, ...(links ? resolveExtraRows(catalog, prefs) : [])];
}

export type Lookup =
  | { kind: "found"; action: ResolvedAction }
  | { kind: "featureOff"; featureIds: string[] }
  | { kind: "needsLinks" }
  | { kind: "unknown" };

/** Finds an action by id, telling a missing feature or missing link support apart from a bad id. */
export function lookupAction(catalog: Catalog, prefs: Prefs, id: string, links = false): Lookup {
  const action = resolveActions(catalog, prefs, links).find((a) => a.id === id);
  if (action) return { kind: "found", action };
  const role = catalog.roles.find((r) => r.id === id && !HIDDEN_ROLES.has(r.id));
  if (role) return { kind: "featureOff", featureIds: role.features };
  if (id.startsWith(WINDOW_PREFIX) && catalog.windowActions.some((w) => WINDOW_PREFIX + w.id === id)) {
    return { kind: "featureOff", featureIds: [catalog.windowGate.feature] };
  }
  const row = findRow(catalog, id);
  if (row && isOfferedRow(id) && extraRowPresentation(id)) {
    if (!links) return { kind: "needsLinks" };
    return { kind: "featureOff", featureIds: row.features };
  }
  return { kind: "unknown" };
}
