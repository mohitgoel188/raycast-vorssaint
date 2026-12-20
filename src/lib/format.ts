/** Human sizes from kilobytes or bytes, as Finder shows them (base 1024). */
export function formatKB(kb: number | null): string {
  if (kb === null || !Number.isFinite(kb)) return "?";
  if (kb < 1024) return `${Math.round(kb)} KB`;
  if (kb < 1024 * 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${(kb / 1024 / 1024).toFixed(2)} GB`;
}

export function formatBytes(bytes: number): string {
  return formatKB(bytes / 1024);
}

export function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "?";
}
