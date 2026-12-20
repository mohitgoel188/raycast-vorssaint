/**
 * One way to run a program: execFile with an argument array (never a shell),
 * a generous output buffer and a PATH that includes Homebrew, which Raycast's
 * own environment lacks.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const EXTRA_PATH = ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin"];

export interface RunOptions {
  timeoutMs?: number;
}

export async function run(file: string, args: string[], options: RunOptions = {}): Promise<string> {
  const { stdout } = await execFileAsync(file, args, {
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs ?? 120_000,
    env: { ...process.env, PATH: [...EXTRA_PATH, process.env.PATH ?? "/usr/bin:/bin"].join(":") },
  });
  return stdout;
}

/** Runs an AppleScript given as lines, passing `args` as its argv (never spliced into the source). */
export async function osascript(lines: string[], args: string[] = []): Promise<string> {
  return (await run("/usr/bin/osascript", [...lines.flatMap((l) => ["-e", l]), ...args])).trim();
}

/** First existing path among the usual Homebrew locations. */
export function findExecutable(name: string): string | null {
  for (const dir of EXTRA_PATH) {
    const path = `${dir}/${name}`;
    if (existsSync(path)) return path;
  }
  return null;
}
