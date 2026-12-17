/**
 * Statistics metrics and read-fact counting. Breaks if expected minutes stop following the reader's
 * own case mix (or stop falling back for thin strata), the interruption cost lets heavy cases pass for
 * interruptions, second looks miss or double-count a kind, factor rows lose their reference or order,
 * the pace band stops being cumulative, the kept-draft count stops respecting word order, or finding
 * levels count normal paragraphs, other sections or one level twice, the 90th percentile by region
 * stops covering nine reads in ten, cases per active hour mix the period with its history, or a case
 * set aside for other cases or over a break is missed or counted twice.
 */
import { findingLevelCount, keptWordCount } from "@/server/stats/document";
import {
  casesPerActiveHour,
  expectedModel,
  factorDeltas,
  paceCurves,
  quantile,
  secondLooks,
  setAside,
  sittings,
  speedByRegion,
  stratumOf,
  weekStart,
  type ReadRow,
} from "@/server/stats/metrics";

const MINUTE = 60_000;

const read = (overrides: Partial<ReadRow> = {}): ReadRow => ({
  caseId: null,
  openedAt: new Date("2026-12-01T09:00:00Z"),
  signedAt: new Date("2026-12-01T09:10:00Z"),
  localDate: "2026-12-01",
  localHour: 9,
  minutesIntoBout: 0,
  boutId: "b",
  activeMs: 6 * MINUTE,
  wallMs: 7 * MINUTE,
  intervalCount: 1,
  priorsCount: 0,
  ageBand: "40-59",
  region: "lumbar",
  reopenedDuringHold: false,
  lateralityFlags: 0,
  validationFailures: 0,
  conflicts: 0,
  aiSuggestionsAccepted: 0,
  prefillWordCount: 0,
  prefillKeptWords: 0,
  findingLevels: 0,
  priorsViewed: 0,
  ...overrides,
});

const many = (count: number, overrides: Partial<ReadRow>) =>
  Array.from({ length: count }, () => read(overrides));

describe("percentiles", () => {
  it("interpolates between neighbours and answers 0 for nothing", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10, 0], 0.25)).toBe(2.5);
    expect(quantile([], 0.5)).toBe(0);
  });

  it("starts ISO weeks on Monday", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-14");
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekStart("2026-12-20")).toBe("2026-12-14");
  });
});

describe("expected minutes", () => {
  it("takes the stratum median and falls back to region and priors when the stratum is thin", () => {
    const history = [
      ...many(30, { activeMs: 6 * MINUTE }),
      ...many(5, { activeMs: 20 * MINUTE, ageBand: "75+" }),
    ];
    const expected = expectedModel(history, 30);
    expect(expected(read())).toBe(6 * MINUTE);
    // The 75+ stratum has 5 reads: the lumbar, 0-priors median of all 35 is used.
    expect(expected(read({ ageBand: "75+" }))).toBe(6 * MINUTE);
    expect(expected(read({ region: "cervical" }))).toBeNull();
  });
});

describe("sittings", () => {
  it("measures the interruption cost inside each stratum, so heavy cases are not counted as interruptions", () => {
    const reads = [
      ...many(10, { activeMs: 5 * MINUTE }),
      ...many(10, {
        activeMs: 7 * MINUTE,
        intervalCount: 2,
        wallMs: 15 * MINUTE,
      }),
      // Heavy cases read mostly interrupted: raw medians would blame the interruptions.
      ...many(2, { region: "cervical", activeMs: 20 * MINUTE }),
      ...many(10, {
        region: "cervical",
        activeMs: 21 * MINUTE,
        intervalCount: 3,
        wallMs: 30 * MINUTE,
      }),
    ];
    const result = sittings(reads, stratumOf);
    expect(result.oneSitting).toBe(12);
    expect(result.costMs).toBeCloseTo(1.5 * MINUTE);
    expect(result.interrupted.medianMs).toBeGreaterThan(
      result.one.medianMs + 1.5 * MINUTE,
    );
  });
});

describe("second looks", () => {
  it("counts a read once in the share and once per kind", () => {
    const result = secondLooks(
      [
        read({ reopenedDuringHold: true, lateralityFlags: 2 }),
        read({ validationFailures: 1 }),
        read(),
        read({ localDate: "2026-12-08", conflicts: 1 }),
      ],
      "week",
    );
    expect(result.flagged).toBe(3);
    expect(result.steps).toEqual([
      { key: "2026-11-30", reads: 3, flagged: 2 },
      { key: "2026-12-07", reads: 1, flagged: 1 },
    ]);
    expect(result.kinds.map((kind) => kind.count)).toEqual([1, 1, 1, 1]);
  });
});

describe("what adds minutes", () => {
  it("compares each level with its reference and sorts by the difference", () => {
    const rows = factorDeltas([
      ...many(3, { activeMs: 6 * MINUTE }),
      ...many(3, { priorsCount: 3, activeMs: 9 * MINUTE }),
      ...many(3, { findingLevels: 5, activeMs: 8 * MINUTE }),
    ]);
    expect(rows[0]).toMatchObject({ factor: "priors", level: "3+" });
    const findings = rows.find((row) => row.factor === "findings");
    expect(findings).toMatchObject({ level: "4+", reads: 3 });
    expect(rows.some((row) => row.factor === "region")).toBe(false);
  });
});

describe("pace", () => {
  it("draws cumulative bands from the baseline days and today's own steps", () => {
    const clocked = (date: string, minute: number) => ({
      read: read({ localDate: date }),
      openedMinute: minute - 5,
      signedMinute: minute,
    });
    const curves = paceCurves(
      [clocked("2026-12-03", 500)],
      [
        clocked("2026-12-01", 490),
        clocked("2026-12-01", 520),
        clocked("2026-12-02", 530),
      ],
      30,
      [480, 540],
    );
    expect(curves.days).toBe(2);
    expect(curves.usual.map((step) => step.median)).toEqual([0, 0.5, 1.5]);
    expect(curves.today).toEqual([{ minute: 500, cases: 1 }]);
    expect(curves.at(510).today.cases).toBe(1);
  });
});

describe("read-fact counting", () => {
  const rules = {
    section: "Findings",
    levelPattern: "\\b([CTLS][0-9]{1,2})\\s*[-–]\\s*([CTLS][0-9]{1,2})\\b",
    normalPattern: "\\b(normal|preserved)\\b",
  };
  const paragraph = (text: string) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const heading = (text: string) => ({
    type: "heading",
    content: [{ type: "text", text }],
  });

  it("counts distinct levels with a finding in the findings section only", () => {
    const document = {
      type: "doc",
      content: [
        heading("History"),
        paragraph("Pain at L4-L5."),
        heading("Findings"),
        paragraph("L4-L5: protrusion. L5–S1 bulge."),
        paragraph("L4–L5: annular fissure."),
        paragraph("L3-L4: normal disc height."),
        heading("Conclusion"),
        paragraph("L2-L3 stenosis."),
      ],
    };
    expect(findingLevelCount(document, rules)).toBe(2);
    expect(findingLevelCount(null, rules)).toBe(0);
  });

  it("keeps draft words only in their order", () => {
    expect(keptWordCount(["a", "b", "c", "d"], ["a", "x", "c", "d"])).toBe(3);
    expect(keptWordCount(["a", "b"], ["b", "a"])).toBe(1);
    expect(keptWordCount([], ["a"])).toBe(0);
  });
});

describe("minutes per case by region", () => {
  it("reports the 90th percentile next to the median, per region in name order", () => {
    const lumbar = Array.from({ length: 10 }, (_, index) =>
      read({ region: "lumbar", activeMs: (index + 1) * MINUTE }),
    );
    const rows = speedByRegion([
      ...lumbar,
      ...many(4, { region: "cervical", activeMs: 9 * MINUTE }),
    ]);
    expect(rows.map((row) => row.region)).toEqual(["cervical", "lumbar"]);
    expect(rows[1]).toMatchObject({ reads: 10, medianMs: 5.5 * MINUTE });
    expect(rows[1].p90Ms).toBeCloseTo(9.1 * MINUTE);
    expect(rows[0].p90Ms).toBe(9 * MINUTE);
  });
});

describe("cases per active hour", () => {
  it("keeps the period, its history and each step apart", () => {
    const period = [
      read({ localDate: "2026-12-14", activeMs: 10 * MINUTE }),
      read({ localDate: "2026-12-15", activeMs: 20 * MINUTE }),
      read({ localDate: "2026-12-21", activeMs: 30 * MINUTE }),
    ];
    const result = casesPerActiveHour(
      period,
      many(2, { localDate: "2026-11-02", activeMs: 6 * MINUTE }),
      "week",
    );
    expect(result).toMatchObject({ reads: 3, activeMs: 60 * MINUTE });
    expect(result.usual).toEqual({ reads: 2, activeMs: 12 * MINUTE });
    expect(result.steps).toEqual([
      { key: "2026-12-14", reads: 2, activeMs: 30 * MINUTE },
      { key: "2026-12-21", reads: 1, activeMs: 30 * MINUTE },
    ]);
  });
});

describe("cases set aside", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 9, minute));

  it("counts a case left for other cases once, and one left over a break only when away long enough", () => {
    const aside = read({
      openedAt: at(0),
      signedAt: at(30),
      activeMs: 8 * MINUTE,
      wallMs: 30 * MINUTE,
    });
    const between = [
      read({ openedAt: at(1), signedAt: at(10), wallMs: 9 * MINUTE }),
      read({ openedAt: at(11), signedAt: at(20), wallMs: 9 * MINUTE }),
    ];
    const overBreak = read({
      openedAt: at(31),
      signedAt: at(59),
      activeMs: 8 * MINUTE,
      wallMs: 28 * MINUTE,
    });
    const shortPause = read({
      openedAt: at(60),
      signedAt: at(75),
      activeMs: 8 * MINUTE,
      wallMs: 15 * MINUTE,
    });
    const result = setAside(
      [aside, ...between, overBreak, shortPause],
      15 * MINUTE,
    );
    expect(result).toEqual({
      reads: 5,
      setAside: 2,
      forOtherCases: 1,
      overBreak: 1,
      medianAwayMs: 21 * MINUTE,
    });
  });

  it("does not count a read signed at the very moment another one was opened", () => {
    const first = read({ openedAt: at(0), signedAt: at(10) });
    const next = read({ openedAt: at(10), signedAt: at(20) });
    expect(setAside([first, next], 15 * MINUTE).setAside).toBe(0);
  });
});
