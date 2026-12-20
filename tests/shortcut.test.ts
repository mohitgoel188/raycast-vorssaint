import { describe, expect, it } from "vitest";

import { formatShortcut, keystrokeScript, parseShortcut } from "../src/lib/shortcut";

describe("parseShortcut", () => {
  it("parses Vorssaint's storage format and normalises modifier order", () => {
    expect(parseShortcut("command+control+option:17")).toEqual({
      keyCode: 17,
      modifiers: ["control", "option", "command"],
    });
  });

  it("accepts a bare function key but not a bare letter", () => {
    expect(parseShortcut(":120")).toEqual({ keyCode: 120, modifiers: [] });
    expect(parseShortcut(":17")).toBeNull();
  });

  it.each([["none"], [""], ["control:"], ["hyper+command:1"], ["control:999999"], [42], [undefined], [null]])(
    "rejects %p",
    (value) => {
      expect(parseShortcut(value)).toBeNull();
    },
  );

  it("treats any listed cleared value as unassigned", () => {
    expect(parseShortcut("off", ["off"])).toBeNull();
  });
});

describe("formatShortcut", () => {
  it("renders glyphs in menu order", () => {
    expect(formatShortcut({ keyCode: 17, modifiers: ["control", "option", "command"] })).toBe("⌃⌥⌘T");
    expect(formatShortcut({ keyCode: 123, modifiers: ["control", "option"] })).toBe("⌃⌥←");
    expect(formatShortcut({ keyCode: 120, modifiers: [] })).toBe("F2");
    expect(formatShortcut({ keyCode: 0x50, modifiers: ["shift"] })).toBe("⇧key 80");
  });
});

describe("keystrokeScript", () => {
  it("types the key with every modifier held", () => {
    expect(keystrokeScript({ keyCode: 40, modifiers: ["control", "option", "command"] })).toBe(
      'tell application "System Events" to key code 40 using {control down, option down, command down}',
    );
  });

  it("omits the using clause without modifiers", () => {
    expect(keystrokeScript({ keyCode: 120, modifiers: [] })).toBe('tell application "System Events" to key code 120');
  });

  it("refuses key codes that could not come from a parsed shortcut", () => {
    expect(() => keystrokeScript({ keyCode: -1, modifiers: [] })).toThrow();
    expect(() => keystrokeScript({ keyCode: 1.5, modifiers: [] })).toThrow();
  });

  it("drops modifier names outside the whitelist", () => {
    const script = keystrokeScript({ keyCode: 1, modifiers: ["command", "evil" as never] });
    expect(script).toBe('tell application "System Events" to key code 1 using {command down}');
  });
});
