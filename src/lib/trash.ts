import { osascript } from "./exec";

/**
 * Moves paths to the Trash through Finder, so Finder's Put Back works and
 * Finder asks for an administrator password for root-owned items. Paths go
 * in as argv, never into the script source.
 */
export async function moveToTrash(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  await osascript(
    [
      "on run argv",
      "set targets to {}",
      "repeat with p in argv",
      "set end of targets to (POSIX file (contents of p))",
      "end repeat",
      'tell application "Finder" to delete targets',
      "end run",
    ],
    paths,
  );
}
