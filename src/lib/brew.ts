import { findExecutable, run } from "./exec";
import { parseBrewInstalled, parseBrewOutdated, parseBrewSearch, type BrewOutdated, type BrewPackage } from "./parsers";

/** Long enough for a large cask download; brew prints progress, not results. */
const BREW_ACTION_TIMEOUT_MS = 30 * 60_000;

export function brewPath(): string {
  const brew = findExecutable("brew");
  if (!brew) throw new Error("Homebrew is not installed (no brew in /opt/homebrew/bin or /usr/local/bin)");
  return brew;
}

/** Package names come from brew's own output or the search field; refuse anything that could be a flag. */
function safeName(name: string): string {
  if (!/^[\w@+.\-/]+$/.test(name) || name.startsWith("-")) throw new Error(`Refusing unexpected package name: ${name}`);
  return name;
}

export async function brewInstalled(): Promise<BrewPackage[]> {
  return parseBrewInstalled(await run(brewPath(), ["info", "--json=v2", "--installed"], { timeoutMs: 120_000 }));
}

export async function brewOutdated(): Promise<BrewOutdated[]> {
  return parseBrewOutdated(await run(brewPath(), ["outdated", "--json=v2"], { timeoutMs: 120_000 }));
}

export async function brewSearch(query: string): Promise<{ name: string; cask: boolean }[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  // brew search exits 1 when nothing matches.
  const out = await run(brewPath(), ["search", "--", q]).catch((e: { code?: number; stdout?: string }) =>
    e.code === 1 ? "" : Promise.reject(e),
  );
  return parseBrewSearch(out);
}

export type BrewVerb = "install" | "uninstall" | "upgrade";

export async function brewDo(verb: BrewVerb, name: string, cask: boolean): Promise<void> {
  await run(brewPath(), [verb, ...(cask ? ["--cask"] : ["--formula"]), safeName(name)], {
    timeoutMs: BREW_ACTION_TIMEOUT_MS,
  });
}
