/**
 * @jest-environment node
 *
 * Voice under real speech, without the network: phrases that correct themselves, numbers said in
 * words, recognition slips, control phrases wrapped in fillers, yes/no answers to a confirmation,
 * the series-order and sort phrases, the undo plan, and that the local route decides well within the 150 ms budget. Each
 * runs on a screen captured from the live app (`eval/fixtures`). Breaks when a corrected phrase
 * runs its first reading, a spoken number or slip stops reaching its command, "never mind" or
 * "undo that" said with a filler stops being a control phrase, a confirmation stops taking yes or
 * no, undo stops putting the noted state back, or the local route takes a third of that budget.
 */
import { matchChoice } from "@/modules/voice/grammar";
import { parseSpokenNumber, selfCorrections } from "@/modules/voice/matcher";
import { routeUtterance, type VoiceRoute } from "@/modules/voice/route";
import { planUndo, type UndoPoint } from "@/modules/voice/undo";
import {
  CORPUS,
  fixtureOf,
  sourcesOf,
} from "@/modules/voice/test/eval/evaluate";
import { changeEntry, moveEntry } from "@/modules/settings/seriesOrder";

/**
 * @param text - The phrase.
 * @param screen - A captured screen.
 * @returns Where the phrase goes in command mode.
 */
const route = (text: string, screen = "case"): VoiceRoute =>
  routeUtterance({
    text,
    mode: "command",
    question: null,
    sources: sourcesOf(fixtureOf(screen)),
    textBefore: "",
    quoteExists: () => false,
  });

/**
 * @param text - The phrase.
 * @param screen - A captured screen.
 * @returns The steps the local route made of it, as `[commandId, args]`.
 */
const steps = (text: string, screen = "case") => {
  const routed = route(text, screen);
  return routed.kind === "steps" && !routed.rest
    ? routed.steps.map((step) => [step.commandId, step.args ?? {}])
    : routed.kind;
};

describe("voice robustness", () => {
  it("reads a phrase that corrects itself as corrected", () => {
    expect(steps("open case five, no, six", "nocase")).toEqual([
      ["worklist.openAt", { position: 6 }],
    ]);
    expect(steps("go to slice 12 sorry 14")).toEqual([
      ["viewer.goToSlice", { slice: 14 }],
    ]);
    expect(steps("show the axial T2, I mean sagittal T1")).toEqual([
      ["viewer.showSeries", { plane: "sagittal", weighting: "T1" }],
    ]);
    expect(selfCorrections("open the next case")).toEqual([]);
  });

  it("understands numbers said in words", () => {
    expect(parseSpokenNumber("one hundred twenty")).toBe(120);
    expect(parseSpokenNumber("twenty five")).toBe(25);
    expect(steps("go to slice fifteen")).toEqual([
      ["viewer.goToSlice", { slice: 15 }],
    ]);
    // Past the last image of the series shown (17 on this screen) is no slice to go to.
    expect(steps("go to slice twenty five")).toBe("plan");
  });

  it("fixes recognition slips and homophones", () => {
    expect(steps("sine the report")).toEqual([["report.sign", {}]]);
    expect(steps("show the saggital tea one")).toEqual([
      ["viewer.showSeries", { plane: "sagittal", weighting: "T1" }],
    ]);
  });

  it("takes control phrases said with fillers", () => {
    expect(route("okay never mind").kind).toBe("cancel");
    expect(route("forget it").kind).toBe("cancel");
    expect(route("please undo that").kind).toBe("undo");
    expect(route("take that back").kind).toBe("undo");
  });

  it("answers a confirmation with yes or no", () => {
    const labels = ["Yes, sign the report", "No, leave it"];
    expect(matchChoice("yeah", labels, true)).toBe(0);
    expect(matchChoice("go ahead", labels, true)).toBe(0);
    expect(matchChoice("no thanks", labels, true)).toBe(1);
    expect(matchChoice("yeah", labels)).toBe(-1);
  });

  it("sorts by age or date in the direction said", () => {
    expect(steps("oldest patients first", "nocase")).toEqual([
      ["worklist.sortBy", { column: "ageYears", order: "desc" }],
    ]);
    expect(steps("newest studies first", "nocase")).toEqual([
      ["worklist.sortBy", { column: "studyDate", order: "desc" }],
    ]);
  });

  it("edits the series order by place", () => {
    expect(steps("move the top series down one", "settingsViewer")).toEqual([
      [
        "settings.seriesOrder.move",
        { position: 1, direction: "down", places: 1 },
      ],
    ]);
    expect(
      steps("change the first plane to coronal", "settingsViewer"),
    ).toEqual([
      ["settings.seriesOrder.change", { position: 1, plane: "coronal" }],
    ]);
    const order = [
      { plane: "sagittal", weighting: "T1" },
      { plane: "sagittal", weighting: "T2" },
      { plane: "axial", weighting: "T2" },
    ];
    expect(moveEntry(order, 1, 1)).toEqual([order[1], order[0], order[2]]);
    expect(moveEntry(order, -1, 5)).toBe("orderLimit");
    expect(moveEntry(order, 9, 1)).toBe("noSuchEntry");
    expect(changeEntry(order, 1, { weighting: "T2" })).toBe("pairTaken");
    expect(changeEntry(order, 3, { plane: "coronal" })).toEqual([
      order[0],
      order[1],
      { plane: "coronal", weighting: "T2" },
    ]);
  });

  it("plans the undo of a phrase from its note and its steps", () => {
    const before: UndoPoint = {
      screen: "workspace",
      syncOpen: false,
      closed: ["voice"],
      openCaseId: "case-1",
      theme: "graphite",
      worklist: {
        tab: "today",
        query: "",
        sort: { key: "studyDate", direction: "asc" },
      },
      preferences: { display: { bionicReading: false, textSize: "medium" } },
    };
    const now: UndoPoint = {
      ...before,
      screen: "settings",
      closed: [],
      theme: "milk",
      worklist: { ...before.worklist, query: "smith" },
      preferences: { display: { bionicReading: true, textSize: "medium" } },
    };
    const plan = planUndo(before, now, [
      { commandId: "dock.maximize", args: { pane: "viewer" }, status: "done" },
      { commandId: "viewer.goToSlice", args: { slice: 4 }, status: "done" },
      { commandId: "settings.display", args: null, status: "done" },
      { commandId: "report.sign", args: null, status: "cancelled" },
    ]);
    expect(plan.left).toEqual(["viewer.goToSlice"]);
    expect(plan.steps).toEqual([
      { commandId: "dock.restoreAll" },
      { commandId: "settings.close" },
      { commandId: "dock.close", args: { pane: "voice" } },
      { commandId: "worklist.clearSearch" },
      {
        commandId: "settings.set",
        args: { preference: "display.bionicReading", value: false },
      },
      { commandId: "profile.setTheme", args: { theme: "graphite" } },
    ]);
  });

  it("decides locally well within the 150 ms a first step may take", () => {
    const times: number[] = [];
    // A first pass compiles the phrases, as the first phrase after the page loads does.
    for (const item of CORPUS.slice(0, 20))
      routeUtterance({
        text: item.say,
        mode: "command",
        question: null,
        sources: sourcesOf(fixtureOf(item.screen)),
        textBefore: "",
        quoteExists: () => false,
      });
    for (const item of CORPUS) {
      const sources = sourcesOf(fixtureOf(item.screen));
      const start = performance.now();
      routeUtterance({
        text: item.say,
        mode: "command",
        question: null,
        sources,
        textBefore: "",
        quoteExists: () => false,
      });
      times.push(performance.now() - start);
    }
    times.sort((left, right) => left - right);
    // The median: a loaded test machine stretches the slowest phrases, not the typical one.
    const median = times[Math.floor(times.length / 2)];
    expect(median).toBeLessThan(50);
  });
});
