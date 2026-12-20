import { run } from "./exec";
import {
  parseDf,
  parsePmsetBatt,
  parsePs,
  parseTopCpu,
  parseVmStat,
  type BatteryState,
  type CpuUsage,
  type DiskUsage,
  type MemoryUsage,
  type ProcessSample,
} from "./parsers";

export interface Snapshot {
  cpu: CpuUsage | null;
  memory: (MemoryUsage & { totalBytes: number }) | null;
  disk: DiskUsage | null;
  battery: BatteryState | null;
  topProcesses: ProcessSample[];
}

const quiet = (p: Promise<string>) => p.catch(() => "");

/** One sample of every metric; a tool that fails leaves its metric null rather than failing the rest. */
export async function takeSnapshot(processCount = 8): Promise<Snapshot> {
  const [top, vm, mem, df, batt, ps] = await Promise.all([
    quiet(run("/usr/bin/top", ["-l", "2", "-n", "0", "-s", "1"], { timeoutMs: 10_000 })),
    quiet(run("/usr/bin/vm_stat", [])),
    quiet(run("/usr/sbin/sysctl", ["-n", "hw.memsize"])),
    quiet(run("/bin/df", ["-k", "/System/Volumes/Data"])),
    quiet(run("/usr/bin/pmset", ["-g", "batt"])),
    quiet(run("/bin/ps", ["-Aceo", "pid=,pcpu=,rss=,comm=", "-r"])),
  ]);
  const memory = parseVmStat(vm);
  const totalBytes = Number(mem.trim());
  return {
    cpu: parseTopCpu(top),
    memory: memory && totalBytes > 0 ? { ...memory, totalBytes } : null,
    disk: parseDf(df),
    battery: parsePmsetBatt(batt),
    topProcesses: parsePs(ps).slice(0, processCount),
  };
}
