import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { featureTitle, humanize, roleGroup, roleTitle, windowActionTitle } from "../src/lib/presentation";
import { parseScratchpad, readScratchpad } from "../src/lib/scratchpad";

describe("presentation", () => {
  it("humanizes camelCase ids and keeps acronyms together", () => {
    expect(humanize("screenshotFullScreen")).toBe("Screenshot Full Screen");
    expect(humanize("monitorCPU")).toBe("Monitor CPU");
    expect(humanize("screenOCRTool")).toBe("Screen OCR Tool");
    expect(humanize("notchLyrics")).toBe("Dynamic Island Lyrics");
  });

  it("uses curated titles and groups, falling back to humanized ids", () => {
    expect(roleTitle("screenOCR")).toBe("Copy Text from Screen");
    expect(roleGroup("screenOCR")).toBe("Capture");
    expect(roleTitle("futureRole")).toBe("Future Role");
    expect(roleGroup("futureRole")).toBe("Tools");
    expect(windowActionTitle("leftHalf")).toBe("Window: Left Half");
    expect(featureTitle("notch")).toBe("Dynamic Island");
    expect(featureTitle("dockPreview")).toBe("Dock Preview");
  });
});

describe("scratchpad", () => {
  it("keeps well-formed pads and the selected id", () => {
    const doc = parseScratchpad(
      JSON.stringify({
        pads: [{ id: "a", name: "Notes", text: "hi" }, { id: "b", name: 3 }, null],
        selectedID: "a",
      }),
    );
    expect(doc).toEqual({ pads: [{ id: "a", name: "Notes", text: "hi" }], selectedID: "a" });
  });

  it("rejects a file without pads", () => {
    expect(() => parseScratchpad("{}")).toThrow(/pads/);
    expect(() => parseScratchpad("[]")).toThrow(/pads/);
  });

  it("treats a missing file as an empty Scratchpad and reads a real one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vorssaint-test-"));
    expect(await readScratchpad(join(dir, "missing.json"))).toEqual({ pads: [], selectedID: null });
    const file = join(dir, "Scratchpad.json");
    await writeFile(file, JSON.stringify({ pads: [{ id: "x", name: "N", text: "t" }], selectedID: 7 }));
    expect(await readScratchpad(file)).toEqual({ pads: [{ id: "x", name: "N", text: "t" }], selectedID: null });
    await expect(readScratchpad(dir)).rejects.toThrow();
  });
});
