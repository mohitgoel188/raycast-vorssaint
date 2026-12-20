/**
 * Pure parsers for the command-line tools the native commands read:
 * lsof, ps, top, vm_stat, df, pmset, System Events listings, brew and mas.
 * Each takes the tool's text output and never throws on odd lines.
 */

// ── Ports (lsof -nP -iTCP -sTCP:LISTEN -FpcLn) ──────────────────────────────

export interface ListeningPort {
  pid: number;
  command: string;
  user: string;
  address: string;
  port: number;
}

/** "*:8000", "127.0.0.1:5432", "[::1]:6379" → host and port. */
export function splitAddress(name: string): { address: string; port: number } | null {
  const m = /^(.*):(\d+)$/.exec(name.replace(/ \(LISTEN\)$/, ""));
  if (!m) return null;
  return { address: m[1] || "*", port: Number(m[2]) };
}

export function parseLsofListen(output: string): ListeningPort[] {
  const ports = new Map<string, ListeningPort>();
  let pid = 0;
  let command = "";
  let user = "";
  for (const line of output.split("\n")) {
    const tag = line[0];
    const value = line.slice(1);
    if (tag === "p") {
      pid = Number(value);
      command = "";
      user = "";
    } else if (tag === "c") command = value;
    else if (tag === "L") user = value;
    else if (tag === "n" && pid) {
      const addr = splitAddress(value);
      if (!addr) continue;
      const key = `${pid}:${addr.port}`;
      const existing = ports.get(key);
      // One process often listens on both IPv4 and IPv6: show the port once.
      if (!existing) ports.set(key, { pid, command, user, ...addr });
      else if (existing.address !== addr.address) existing.address = `${existing.address}, ${addr.address}`;
    }
  }
  return [...ports.values()].sort((a, b) => a.port - b.port || a.pid - b.pid);
}

// ── Processes (ps -Aceo pid=,pcpu=,rss=,comm= -r) ───────────────────────────

export interface ProcessSample {
  pid: number;
  cpu: number;
  rssKB: number;
  command: string;
}

export function parsePs(output: string): ProcessSample[] {
  const rows: ProcessSample[] = [];
  for (const line of output.split("\n")) {
    const m = /^\s*(\d+)\s+([\d.]+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (m) rows.push({ pid: Number(m[1]), cpu: Number(m[2]), rssKB: Number(m[3]), command: m[4] });
  }
  return rows;
}

// ── CPU (top -l 2 -n 0) ─────────────────────────────────────────────────────

export interface CpuUsage {
  user: number;
  sys: number;
  idle: number;
}

/** The last "CPU usage:" line; top's first sample is since boot, so the second is the live one. */
export function parseTopCpu(output: string): CpuUsage | null {
  const lines = output.split("\n").filter((l) => l.startsWith("CPU usage:"));
  const m = /([\d.]+)% user, ([\d.]+)% sys, ([\d.]+)% idle/.exec(lines.at(-1) ?? "");
  return m ? { user: Number(m[1]), sys: Number(m[2]), idle: Number(m[3]) } : null;
}

// ── Memory (vm_stat) ────────────────────────────────────────────────────────

export interface MemoryUsage {
  usedBytes: number;
  compressedBytes: number;
  wiredBytes: number;
  cachedBytes: number;
}

/** Used ≈ app (active) + wired + compressed, close to Activity Monitor's "Memory Used". */
export function parseVmStat(output: string): MemoryUsage | null {
  const pageSize = Number(/page size of (\d+) bytes/.exec(output)?.[1] ?? 0);
  if (!pageSize) return null;
  const pages = (label: string) => Number(new RegExp(`${label}:\\s+(\\d+)`).exec(output)?.[1] ?? 0) * pageSize;
  const wired = pages("Pages wired down");
  const compressed = pages("Pages occupied by compressor");
  const active = pages("Pages active");
  const cached = pages("Pages inactive") + pages("Pages purgeable") + pages("File-backed pages");
  return {
    usedBytes: active + wired + compressed,
    compressedBytes: compressed,
    wiredBytes: wired,
    cachedBytes: cached,
  };
}

// ── Disk (df -k /) ──────────────────────────────────────────────────────────

export interface DiskUsage {
  totalKB: number;
  usedKB: number;
  availableKB: number;
}

export function parseDf(output: string): DiskUsage | null {
  const row = output.split("\n")[1]?.trim().split(/\s+/);
  if (!row || row.length < 4) return null;
  const [totalKB, usedKB, availableKB] = row.slice(1, 4).map(Number);
  return [totalKB, usedKB, availableKB].every(Number.isFinite) ? { totalKB, usedKB, availableKB } : null;
}

// ── Battery (pmset -g batt) ─────────────────────────────────────────────────

export interface BatteryState {
  percent: number;
  state: string;
  remaining: string | null;
  source: string;
}

export function parsePmsetBatt(output: string): BatteryState | null {
  const m = /(\d+)%;\s*([^;]+);\s*([^\s]+)?/.exec(output);
  if (!m) return null;
  const source = /drawing from '([^']+)'/.exec(output)?.[1] ?? "";
  const remaining = m[3] && /^\d+:\d+$/.test(m[3]) ? m[3] : null;
  return { percent: Number(m[1]), state: m[2].trim(), remaining, source };
}

// ── Running apps (System Events, tab separated) ────────────────────────────

export interface RunningApp {
  name: string;
  bundleId: string | null;
  path: string | null;
  frontmost: boolean;
}

export function parseRunningApps(output: string): RunningApp[] {
  return output
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cols) => cols.length >= 4 && cols[0])
    .map(([name, bundleId, path, frontmost]) => ({
      name,
      bundleId: bundleId && bundleId !== "missing value" ? bundleId : null,
      path: path && path !== "missing value" ? path.replace(/\/$/, "") : null,
      frontmost: frontmost === "true",
    }));
}

// ── Homebrew (brew outdated --json=v2, brew info --json=v2 --installed) ────

export interface BrewOutdated {
  name: string;
  cask: boolean;
  installed: string;
  current: string;
}

export function parseBrewOutdated(json: string): BrewOutdated[] {
  const data = JSON.parse(json) as {
    formulae?: { name: string; installed_versions?: string[]; current_version: string }[];
    casks?: { name: string; installed_versions?: string[] | string; current_version: string }[];
  };
  const first = (v: string[] | string | undefined) => (Array.isArray(v) ? (v.at(-1) ?? "?") : (v ?? "?"));
  return [
    ...(data.formulae ?? []).map((f) => ({
      name: f.name,
      cask: false,
      installed: first(f.installed_versions),
      current: f.current_version,
    })),
    ...(data.casks ?? []).map((c) => ({
      name: c.name,
      cask: true,
      installed: first(c.installed_versions),
      current: c.current_version,
    })),
  ];
}

export interface BrewPackage {
  name: string;
  cask: boolean;
  description: string;
  version: string;
  outdated: boolean;
  /** For casks: the .app bundles the cask installs. */
  apps: string[];
}

export function parseBrewInstalled(json: string): BrewPackage[] {
  const data = JSON.parse(json) as {
    formulae?: {
      name: string;
      desc?: string;
      outdated?: boolean;
      installed?: { version: string; installed_on_request?: boolean }[];
    }[];
    casks?: {
      token: string;
      desc?: string;
      installed?: string | null;
      outdated?: boolean;
      artifacts?: unknown[];
    }[];
  };
  const formulae = (data.formulae ?? []).map((f) => ({
    name: f.name,
    cask: false,
    description: f.desc ?? "",
    version: f.installed?.at(-1)?.version ?? "?",
    outdated: Boolean(f.outdated),
    apps: [],
  }));
  const casks = (data.casks ?? []).map((c) => ({
    name: c.token,
    cask: true,
    description: c.desc ?? "",
    version: c.installed ?? "?",
    outdated: Boolean(c.outdated),
    apps: (c.artifacts ?? []).flatMap((a) => {
      const app = (a as { app?: unknown[] } | null)?.app;
      return Array.isArray(app) ? app.filter((x): x is string => typeof x === "string") : [];
    }),
  }));
  return [...formulae, ...casks].sort((a, b) => a.name.localeCompare(b.name));
}

/** `brew search` text: "==> Formulae" and "==> Casks" headings, one name per line. */
export function parseBrewSearch(output: string): { name: string; cask: boolean }[] {
  const results: { name: string; cask: boolean }[] = [];
  let cask: boolean | null = null;
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    if (line === "==> Formulae") cask = false;
    else if (line === "==> Casks") cask = true;
    else if (line && cask !== null && !line.startsWith("==>")) {
      for (const name of line.split(/\s+/)) results.push({ name: name.replace(/ ✔$/, ""), cask });
    }
  }
  return results;
}

// ── Mac App Store (mas outdated) ────────────────────────────────────────────

export interface MasOutdated {
  id: string;
  name: string;
  installed: string;
  current: string;
}

export function parseMasOutdated(output: string): MasOutdated[] {
  const rows: MasOutdated[] = [];
  for (const line of output.split("\n")) {
    const m = /^\s*(\d+)\s+(.+?)\s+\((.+?)\s+->\s+(.+?)\)\s*$/.exec(line);
    if (m) rows.push({ id: m[1], name: m[2], installed: m[3], current: m[4] });
  }
  return rows;
}
