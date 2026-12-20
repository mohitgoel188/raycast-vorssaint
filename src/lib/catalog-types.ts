/** Shape of src/generated/catalog.json, written by scripts/generate-catalog.ts. */

export interface CatalogFeature {
  /** AppFeature raw value, e.g. "screenshot". */
  id: string;
  /** Preference key that says whether the feature is installed in Vorssaint's Features hub. */
  availabilityKey: string;
  installedByDefault: boolean;
}

export interface CatalogRole {
  /** GlobalShortcutRole case, e.g. "screenOCR". */
  id: string;
  /** Preference key holding the assigned shortcut ("control+option+command:17"). */
  storageKey: string;
  /** Shortcut used when nothing is stored. */
  defaultShortcut: string;
  /** Bool preferences that must all be true for Vorssaint to register the shortcut. */
  requiredEnableKeys: string[];
  /** The role is live while any of these features is installed. */
  features: string[];
  /** Whether a stored "none" takes the shortcut off. */
  supportsClearing: boolean;
}

export interface CatalogWindowAction {
  /** WindowLayoutAction case, e.g. "leftHalf". */
  id: string;
  storageKey: string;
  /** Null for actions Vorssaint ships without a shortcut. */
  defaultShortcut: string | null;
}

export interface CatalogLinkRow {
  /** Stable Command Bar row id, run by vorssaint://run/<id>. */
  id: string;
  /** The row exists only while one of these features is installed; empty = always. */
  features: string[];
  /** Inclusive range of the `v` number the row takes, if any. */
  numericRange: [number, number] | null;
}

export interface Catalog {
  appVersion: string;
  sourceCommit: string;
  /** Stored values that mean "no shortcut assigned". */
  clearedValues: string[];
  features: CatalogFeature[];
  roles: CatalogRole[];
  windowActions: CatalogWindowAction[];
  /** Command Bar rows reachable by vorssaint:// links (Vorssaint builds that register the scheme). */
  linkRows: CatalogLinkRow[];
  windowGate: { feature: string; enableKey: string };
  /** Registered default of every gate switch, for when nothing is stored. */
  registeredBools: Record<string, boolean>;
}
