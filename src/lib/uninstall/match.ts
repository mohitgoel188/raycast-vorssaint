/**
 * Which Library entries belong to an app. Pure: no file system access.
 *
 * A conservative port of Vorssaint's UninstallerSupport (commit a22446a):
 * the same folders, suffixes and protected identifiers, but name matches
 * are exact and no vendor sub-folders are walked. Missing a leftover is
 * acceptable; claiming another app's data is not.
 */

export type LeftoverKind = "support" | "caches" | "preferences" | "logs" | "state" | "containers" | "other";

export interface SearchFolder {
  /** Path relative to a Library root, e.g. "Application Support". */
  relative: string;
  kind: LeftoverKind;
  /** Whether an entry may match by the app's display name, not just its identifiers. */
  allowsNameMatches: boolean;
  /** Group Containers match only the app's signed app-group entitlements. */
  groupsOnly?: boolean;
  /** Preferences/ByHost entries are "<bundle id>.<host uuid>.plist". */
  byHost?: boolean;
}

export interface AppIdentity {
  name: string;
  /** Main bundle id first, then embedded helpers' ids. */
  bundleIds: string[];
  /** com.apple.security.application-groups from the code signature. */
  appGroups: string[];
}

const f = (
  relative: string,
  kind: LeftoverKind,
  allowsNameMatches = true,
  extra: Partial<SearchFolder> = {},
): SearchFolder => ({ relative, kind, allowsNameMatches, ...extra });

/** Searched under both ~/Library and /Library. */
export const SHARED_FOLDERS: SearchFolder[] = [
  f("Application Support", "support"),
  f("Caches", "caches"),
  f("Preferences", "preferences"),
  f("Logs", "logs"),
  f("LaunchAgents", "other", false),
  f("PrivilegedHelperTools", "other", false),
  f("Internet Plug-Ins", "other"),
  f("PreferencePanes", "other"),
  f("QuickLook", "other"),
  f("Services", "other"),
];

/** Searched only under ~/Library. */
export const USER_FOLDERS: SearchFolder[] = [
  f("Preferences/ByHost", "preferences", false, { byHost: true }),
  f("Saved Application State", "state"),
  f("HTTPStorages", "caches"),
  f("WebKit", "caches"),
  f("Cookies", "caches"),
  f("Containers", "containers", false),
  f("Group Containers", "containers", false, { groupsOnly: true }),
  f("Application Scripts", "containers", false),
];

/** Searched only under /Library. */
export const SYSTEM_FOLDERS: SearchFolder[] = [f("LaunchDaemons", "other", false)];

const LEFTOVER_SUFFIXES = [
  ".plist",
  ".savedState",
  ".binarycookies",
  ".prefPane",
  ".qlgenerator",
  ".plugin",
  ".webplugin",
  ".service",
  ".bundle",
  ".app",
  ".lockfile",
];

const SHARED_INFRASTRUCTURE_PREFIXES = [
  "com.google.keystone",
  "com.microsoft.autoupdate",
  "org.sparkle-project",
  "com.github.electron",
  "com.segment",
  "io.sentry",
  "com.crashlytics",
];

/** Apple's, Vorssaint's and shared updater/crash identifiers are never removed. */
export function isProtectedBundleId(id: string): boolean {
  const lowered = id.toLowerCase();
  const wrapped = `.${lowered}.`;
  if ([".com.apple.", ".com.vorssaint.", ".developer.apple.", ".is.workflow."].some((p) => wrapped.includes(p))) {
    return true;
  }
  if (lowered === "com.apple" || lowered.startsWith("vorss.")) return true;
  return SHARED_INFRASTRUCTURE_PREFIXES.some((p) => lowered === p || lowered.startsWith(`${p}.`));
}

export function stripLeftoverSuffix(name: string): string {
  const lowered = name.toLowerCase();
  const suffix = LEFTOVER_SUFFIXES.find((s) => lowered.endsWith(s.toLowerCase()));
  return suffix ? name.slice(0, -suffix.length) : name;
}

/** "Visual Studio Code 2.app" → "Visual Studio Code"; version and channel suffixes go. */
export function appBaseName(name: string): string {
  return name
    .replace(/\.app$/i, "")
    .replace(/\s+(?:\d+(?:\.\d+)*|nightly|beta|alpha|dev|canary|preview|insider|stable)\s*$/i, "")
    .trim();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idMatches(entry: string, id: string): boolean {
  const e = entry.toLowerCase();
  const i = id.toLowerCase();
  return e === i || e.startsWith(`${i}.`);
}

/** Whether `entryName`, found directly inside `folder`, belongs to the app. */
export function matchesLeftover(entryName: string, folder: SearchFolder, identity: AppIdentity): boolean {
  if (folder.groupsOnly) {
    return identity.appGroups.some((g) => g.toLowerCase() === entryName.toLowerCase());
  }
  const ids = identity.bundleIds.filter((id) => !isProtectedBundleId(id));
  if (folder.byHost) {
    if (!entryName.toLowerCase().endsWith(".plist")) return false;
    const stem = entryName.slice(0, -".plist".length);
    const dot = stem.lastIndexOf(".");
    return (
      dot > 0 &&
      UUID.test(stem.slice(dot + 1)) &&
      ids.some((id) => stem.slice(0, dot).toLowerCase() === id.toLowerCase())
    );
  }
  const stem = stripLeftoverSuffix(entryName);
  if (isProtectedBundleId(stem)) return false;
  if (ids.some((id) => idMatches(stem, id))) return true;
  if (!folder.allowsNameMatches) return false;
  const base = appBaseName(identity.name);
  return base.length >= 3 && stem.toLowerCase() === base.toLowerCase();
}

/** Apps macOS ships or protects; Vorssaint refuses these too. */
export function isSystemApp(appPath: string, bundleId: string | null): boolean {
  if (appPath.startsWith("/System/")) return true;
  return bundleId !== null && isProtectedBundleId(bundleId);
}

/**
 * pgrep -f pattern for every process running from inside an app bundle:
 * its executables (main app, helpers, login items, XPC services) and
 * scripts it runs through an interpreter ("/usr/bin/perl <bundle>/…"). The
 * bundle path must start a command-line word, and is regex-escaped so app
 * names like "C++ Studio" or "Foo (Beta)" are literal.
 */
export function bundleProcessPattern(appPath: string): string {
  const escaped = appPath.replace(/\/+$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `(^| )${escaped}/Contents/`;
}

/** PIDs from pgrep output, ignoring blank or junk lines and the caller's own process. */
export function parsePids(output: string, selfPid = process.pid): number[] {
  return output
    .split("\n")
    .map((l) => Number.parseInt(l.trim(), 10))
    .filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== selfPid);
}
