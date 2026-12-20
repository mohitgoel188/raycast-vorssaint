/** Plain-language summary of what an uninstall removes. Pure, for the confirmation dialog. */
import { formatKB } from "../format";
import type { LeftoverKind } from "./match";

const KIND_NOUN: Record<LeftoverKind, [string, string]> = {
  support: ["support folder", "support folders"],
  caches: ["cache", "caches"],
  preferences: ["preference file", "preference files"],
  logs: ["log", "logs"],
  state: ["saved state", "saved states"],
  containers: ["container", "containers"],
  other: ["helper or plug-in", "helpers and plug-ins"],
};

const KIND_ORDER: LeftoverKind[] = ["support", "containers", "caches", "preferences", "state", "logs", "other"];

export interface SummaryInput {
  appName: string;
  includesApp: boolean;
  leftovers: { kind: LeftoverKind; sizeKB: number | null }[];
}

/** "MacTap and 3 leftovers (1 preference file, 2 caches), 12.3 MB of leftovers" */
export function uninstallSummary({ appName, includesApp, leftovers }: SummaryInput): string {
  const counts = new Map<LeftoverKind, number>();
  for (const l of leftovers) counts.set(l.kind, (counts.get(l.kind) ?? 0) + 1);
  const parts = KIND_ORDER.filter((k) => counts.has(k)).map((k) => {
    const n = counts.get(k) ?? 0;
    return `${n} ${KIND_NOUN[k][n === 1 ? 0 : 1]}`;
  });
  const totalKB = leftovers.reduce((sum, l) => sum + (l.sizeKB ?? 0), 0);
  const n = leftovers.length;
  const what =
    n === 0 ? "no leftovers" : `${n} leftover${n === 1 ? "" : "s"} (${parts.join(", ")}), ${formatKB(totalKB)}`;
  return includesApp ? `${appName} and ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
}
