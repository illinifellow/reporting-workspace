/**
 * @file Per-field merge of a synced key changed on two computers: changes to different options both
 * survive, a new option merges with no wiring, removals merge, and only an option changed on both
 * computers is decided by time (a tie goes to the server), naming the losing side so the caller keeps
 * it in the history. A broken rule would silently drop a setting the reader changed.
 */
import { mergeFields, sameValue } from "@/modules/statesync/merge";

const EARLY = 1_000;
const LATE = 2_000;

describe("mergeFields", () => {
  /** Two computers changing two different options must both keep their change. */
  it("keeps changes to different options from both sides", () => {
    const base = { display: { textSize: "medium", theme: "dark" } };
    const ours = { display: { textSize: "large", theme: "dark" } };
    const theirs = { display: { textSize: "medium", theme: "light" } };
    const merge = mergeFields(base, ours, theirs, LATE, EARLY);
    expect(merge.value).toEqual({
      display: { textSize: "large", theme: "light" },
    });
    expect(merge.collisions).toEqual([]);
    expect(merge.ourLoss || merge.theirLoss).toBe(false);
  });

  /** A setting added later (a per-pane theme) must merge without wiring of its own. */
  it("merges options added on either side", () => {
    const base = { display: { textSize: "medium" } };
    const ours = { display: { textSize: "large" } };
    const theirs = {
      display: { textSize: "medium" },
      panes: { report: { theme: "light" } },
    };
    expect(mergeFields(base, ours, theirs, LATE, EARLY).value).toEqual({
      display: { textSize: "large" },
      panes: { report: { theme: "light" } },
    });
  });

  /** A removal on one side is a change like any other. */
  it("keeps a removal made on one side", () => {
    const base = { overrides: { save: "Mod+S", sign: "Mod+Enter" } };
    const ours = { overrides: { save: "Mod+S" } };
    const theirs = base;
    expect(mergeFields(base, ours, theirs, LATE, EARLY).value).toEqual({
      overrides: { save: "Mod+S" },
    });
  });

  /** The same option changed on both computers: the later change wins and the loser is named. */
  it("takes the later side for an option changed on both", () => {
    const base = { display: { textSize: "medium" } };
    const ours = { display: { textSize: "large" } };
    const theirs = { display: { textSize: "small" } };
    const oursLater = mergeFields(base, ours, theirs, LATE, EARLY);
    expect(oursLater.value).toEqual(ours);
    expect(oursLater).toMatchObject({
      collisions: ["display.textSize"],
      theirLoss: true,
      ourLoss: false,
    });
    const theirsLater = mergeFields(base, ours, theirs, EARLY, LATE);
    expect(theirsLater.value).toEqual(theirs);
    expect(theirsLater).toMatchObject({ ourLoss: true, theirLoss: false });
  });

  /** Every computer must settle a tie the same way, so the server's side wins it. */
  it("gives a tie to the server", () => {
    expect(mergeFields(1, 2, 3, LATE, LATE).value).toBe(3);
  });

  /** Without a known base every differing option is a collision, decided by time. */
  it("decides by time when the base is unknown", () => {
    const merge = mergeFields(
      undefined,
      { a: 1, b: 1 },
      { a: 2, b: 1 },
      LATE,
      EARLY,
    );
    expect(merge.value).toEqual({ a: 1, b: 1 });
    expect(merge.collisions).toEqual(["a"]);
  });

  /** Arrays are one option: merging them item by item would make lists nobody chose. */
  it("treats arrays as one option", () => {
    const merge = mergeFields([1, 2], [1, 2, 3], [2], EARLY, LATE);
    expect(merge.value).toEqual([2]);
    expect(merge.ourLoss).toBe(true);
  });
});

describe("sameValue", () => {
  /** Key order must not count as a change, or every write would look like a conflict. */
  it("ignores key order and compares nested data", () => {
    expect(
      sameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }),
    ).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameValue([1], [1, 2])).toBe(false);
  });
});
