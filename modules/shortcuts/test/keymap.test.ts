/**
 * The keymap and chords: defaults with overrides, conflicts, chord and leader resolution, and
 * reading key events. Breaks if an override stops taking effect, if a pane chord fires outside
 * its pane, or if a clash goes unreported.
 */
import { COMMANDS } from "@/modules/command/catalog";
import {
  chordFromEvent,
  chordKeys,
  codeLabel,
} from "@/modules/shortcuts/chord";
import {
  buildKeymap,
  findConflicts,
  isReservedChord,
  resolveChord,
  resolveLeader,
} from "@/modules/shortcuts/keymap";
import { parseOverrides } from "@/modules/shortcuts/sagas";

const event = (
  code: string,
  mods: Partial<
    Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>
  > = {},
) => ({
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("chords", () => {
  it("reads ⌘ as Mod on macOS and Ctrl as Mod elsewhere", () => {
    expect(chordFromEvent(event("KeyK", { metaKey: true }), true)).toBe(
      "Mod+KeyK",
    );
    expect(chordFromEvent(event("KeyK", { ctrlKey: true }), false)).toBe(
      "Mod+KeyK",
    );
    expect(
      chordFromEvent(event("KeyK", { ctrlKey: true, shiftKey: true }), true),
    ).toBe("Ctrl+Shift+KeyK");
  });

  it("is no chord for a lone modifier", () => {
    expect(
      chordFromEvent(event("ShiftLeft", { shiftKey: true }), true),
    ).toBeNull();
  });

  it("draws key caps per platform", () => {
    expect(chordKeys("Mod+Shift+KeyK", true)).toEqual(["⌘", "⇧", "K"]);
    expect(chordKeys("Mod+Digit1", false)).toEqual(["Ctrl", "1"]);
    expect(codeLabel("ArrowDown")).toBe("↓");
  });

  it("keeps the browser's own chords out of reach", () => {
    expect(isReservedChord("Mod+KeyW", true)).toBe(true);
    expect(isReservedChord("Space", true)).toBe(true);
    expect(isReservedChord("Alt+Space", true)).toBe(false);
    expect(isReservedChord("Mod+Alt+KeyR", false)).toBe(true);
    expect(isReservedChord("Mod+Alt+KeyR", true)).toBe(false);
  });
});

describe("keymap", () => {
  it("applies an override over the default and marks it modified", () => {
    const keymap = buildKeymap(COMMANDS, {
      "commands.palette": { chord: "Mod+KeyP" },
    });
    expect(keymap.find((b) => b.command === "commands.palette")).toMatchObject({
      chord: "Mod+KeyP",
      modified: true,
    });
  });

  it("finds the command of a leader sequence by area and letter", () => {
    const keymap = buildKeymap(COMMANDS, {});
    expect(resolveLeader(keymap, COMMANDS, "D", "L")).toBe("dock.resetLayout");
    expect(resolveLeader(keymap, COMMANDS, "D", "Z")).toBeNull();
    expect(resolveLeader(keymap, COMMANDS, "X", "L")).toBeNull();
  });

  it("reports two commands on one chord as a conflict, on both sides", () => {
    const keymap = buildKeymap(COMMANDS, {
      "dock.resetLayout": { chord: "Mod+KeyK" },
    });
    const conflicts = findConflicts(keymap, COMMANDS);
    expect(conflicts.get("commands.palette")).toContain("dock.resetLayout");
    expect(conflicts.get("dock.resetLayout")).toContain("commands.palette");
  });

  it("resolves a chord to its command", () => {
    const keymap = buildKeymap(COMMANDS, {});
    expect(resolveChord(keymap, COMMANDS, "Mod+KeyK", "report")).toBe(
      "commands.palette",
    );
    expect(resolveChord(keymap, COMMANDS, "Mod+KeyJ", "report")).toBeNull();
  });

  it("keeps only well-formed stored overrides", () => {
    expect(
      parseOverrides({
        a: { chord: "Mod+KeyA", leader: "lowercase" },
        b: 3,
        c: { leader: null },
      }),
    ).toEqual({ a: { chord: "Mod+KeyA" }, c: { leader: null } });
  });
});
