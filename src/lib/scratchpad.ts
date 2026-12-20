/**
 * Read-only access to Vorssaint's Scratchpad.
 *
 * Vorssaint keeps the open document in memory and autosaves it, so a write
 * from here would be overwritten. Writing waits for an upstream URL action.
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const SCRATCHPAD_PATH = join(homedir(), "Library/Application Support/com.vorssaint.utils/Scratchpad.json");

export interface ScratchPad {
  id: string;
  name: string;
  text: string;
}

export interface ScratchpadDocument {
  pads: ScratchPad[];
  selectedID: string | null;
}

/** Validates the JSON shape; unknown fields are ignored, malformed pads dropped. */
export function parseScratchpad(raw: string): ScratchpadDocument {
  const data: unknown = JSON.parse(raw);
  if (typeof data !== "object" || data === null || !Array.isArray((data as { pads?: unknown }).pads)) {
    throw new Error("Scratchpad.json has no pads array");
  }
  const doc = data as { pads: unknown[]; selectedID?: unknown };
  const pads = doc.pads.filter(
    (p): p is ScratchPad =>
      typeof p === "object" &&
      p !== null &&
      typeof (p as ScratchPad).id === "string" &&
      typeof (p as ScratchPad).name === "string" &&
      typeof (p as ScratchPad).text === "string",
  );
  return { pads, selectedID: typeof doc.selectedID === "string" ? doc.selectedID : null };
}

export async function readScratchpad(path = SCRATCHPAD_PATH): Promise<ScratchpadDocument> {
  try {
    return parseScratchpad(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { pads: [], selectedID: null };
    throw error;
  }
}
