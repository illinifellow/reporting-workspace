/**
 * Stats transforms: the data the charts draw. Breaks if the calendar puts a day under the wrong
 * weekday or month, the colour steps stop growing with the value, the day's stretches land at the
 * wrong clock time, the pace line stops being a cumulative step from the frame start to now, the
 * thin-bin and rate rules move, cases per active hour stop dividing by hours, a date series lands at the wrong x, or a sub-screen asks for other
 * answers than it draws.
 */
import type { StatsPace } from "@/modules/stats/services";
import rawStrings from "@/modules/stats/strings.yaml";
import {
  addDays,
  buildCalendar,
  casesPerHour,
  compare,
  dateTicks,
  dateX,
  dayFrame,
  daySegments,
  formatDuration,
  formatMinutes,
  hourColumns,
  hourTicks,
  isoWeekday,
  isThin,
  localMinutes,
  median,
  minuteTicks,
  niceTicks,
  paceSteps,
  percent,
  perHundred,
  rateAllowed,
  restSummary,
  sectionRequests,
  spreadLabels,
  stepOf,
  tickLabel,
  weekStartOf,
} from "@/modules/stats/transforms";

/** Month names of the English copy. */
const MONTHS: string[] = (rawStrings as { en: { months: string[] } }).en.months;

/**
 * A day roll-up.
 *
 * @param date - Local date.
 * @param casesSigned - Cases.
 * @returns The roll-up.
 */
const day = (date: string, casesSigned: number) => ({
  date,
  casesSigned,
  activeMs: casesSigned * 480_000,
});

describe("dates and numbers", () => {
  it("knows weekdays and shifts dates across months", () => {
    expect(isoWeekday("2026-12-14")).toBe(1);
    expect(isoWeekday("2026-12-20")).toBe(7);
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("prints durations as hours and minutes and minutes per case with one decimal", () => {
    expect(formatDuration(4 * 3_600_000 + 50 * 60_000)).toBe("4 h 50 m");
    expect(formatDuration(35 * 60_000)).toBe("35 m");
    expect(formatDuration(-5)).toBe("0 m");
    expect(formatMinutes(504_000)).toBe("8.4");
  });

  it("covers the maximum with round ticks from zero", () => {
    expect(niceTicks(41)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(10.9)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(14.2)).toEqual([0, 5, 10, 15]);
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(0.3)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(niceTicks(2, 4, true)).toEqual([0, 1, 2]);
    expect(tickLabel(0.1 + 0.2)).toBe("0.3");
    const ticks = niceTicks(207);
    expect(ticks[0]).toBe(0);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(207);
  });

  it("grows the colour step with the value and keeps zero empty", () => {
    expect(stepOf(0, 1, 40)).toBe(0);
    expect(stepOf(1, 1, 40)).toBe(1);
    expect(stepOf(40, 1, 40)).toBe(4);
    const steps = [5, 15, 25, 35].map((value) => stepOf(value, 1, 40));
    expect([...steps].sort()).toEqual(steps);
    expect(stepOf(7, 7, 7)).toBe(4);
  });

  it("takes the median of odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe("calendar", () => {
  const window = { from: "2026-11-25", to: "2026-12-16" };
  const calendar = buildCalendar(
    [day("2026-11-25", 10), day("2026-12-01", 40), day("2026-12-16", 20)],
    window,
    MONTHS,
  );

  it("lays weeks out Monday first and leaves days outside the window empty", () => {
    expect(calendar.columns[0][0]).toBeNull();
    expect(calendar.columns[0][2]?.date).toBe("2026-11-25");
    calendar.columns.flat().forEach((cell) => {
      if (cell)
        expect(cell.date >= window.from && cell.date <= window.to).toBe(true);
    });
    const last = calendar.columns[calendar.columns.length - 1];
    expect(last[2]?.date).toBe("2026-12-16");
    expect(last[3]).toBeNull();
  });

  it("marks today, colours worked days by cases and leaves idle days empty", () => {
    const cells = calendar.columns.flat().filter((cell) => cell !== null);
    expect(cells.find((cell) => cell.today)?.date).toBe("2026-12-16");
    expect(cells.find((cell) => cell.date === "2026-12-01")?.step).toBe(4);
    expect(cells.find((cell) => cell.date === "2026-11-26")?.step).toBe(0);
  });

  it("names each month start, and the first partial month only when there is room", () => {
    expect(calendar.months.map((month) => month.label)).toEqual(["Dec"]);
    const longer = buildCalendar(
      [],
      { from: "2026-11-04", to: "2026-12-16" },
      MONTHS,
    );
    expect(longer.months).toEqual([
      { column: 0, label: "Nov" },
      { column: 4, label: "Dec" },
    ]);
  });
});

describe("time ticks", () => {
  it("ticks month starts over half a year and Mondays over a month", () => {
    const long = Array.from({ length: 180 }, (_, index) =>
      addDays("2026-06-19", index),
    );
    expect(dateTicks(long, MONTHS, 12).map((tick) => tick.label)).toEqual([
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
    const short = Array.from({ length: 21 }, (_, index) =>
      addDays("2026-11-26", index),
    );
    const labels = dateTicks(short, MONTHS, 12).map((tick) => tick.label);
    expect(labels).toEqual(["26 Nov", "30 Nov", "7 Dec", "14 Dec"]);
    const mondays = Array.from({ length: 5 }, (_, index) =>
      addDays("2026-11-16", index * 7),
    );
    expect(dateTicks(mondays, MONTHS, 12)).toHaveLength(5);
  });

  it("thins ticks to what fits", () => {
    const long = Array.from({ length: 180 }, (_, index) =>
      addDays("2026-06-19", index),
    );
    expect(dateTicks(long, MONTHS, 3).length).toBeLessThanOrEqual(4);
  });
});

describe("the day's stretches", () => {
  it("places stretches and breaks at local clock time in the reader's zone", () => {
    expect(localMinutes("2026-12-16T08:30:00Z", "Europe/Berlin")).toBe(570);
    const segments = daySegments(
      [
        {
          boutId: "a",
          startedAt: "2026-12-16T07:00:00Z",
          endedAt: "2026-12-16T09:00:00Z",
          activeMs: 6_000_000,
          reads: 12,
        },
        {
          boutId: "b",
          startedAt: "2026-12-16T09:40:00Z",
          endedAt: "2026-12-16T11:00:00Z",
          activeMs: 4_000_000,
          reads: 9,
        },
      ],
      [
        {
          startedAt: "2026-12-16T09:00:00Z",
          endedAt: "2026-12-16T09:40:00Z",
          durationMs: 2_400_000,
        },
      ],
      "UTC",
    );
    expect(
      segments.map((segment) => [segment.kind, segment.from, segment.to]),
    ).toEqual([
      ["bout", 420, 540],
      ["break", 540, 580],
      ["bout", 580, 660],
    ]);
  });

  it("ticks the continuous-work axis every half hour, every hour on long stretches, and clock hours", () => {
    expect(minuteTicks(90).map((tick) => tick.value)).toEqual([0, 30, 60, 90]);
    expect(minuteTicks(300).map((tick) => tick.value)).toEqual([
      0, 60, 120, 180, 240, 300,
    ]);
    expect(hourTicks(7, 13).map((tick) => tick.label)).toEqual([
      "07:00",
      "09:00",
      "11:00",
      "13:00",
    ]);
  });

  it("widens the day frame to work outside the usual hours", () => {
    expect(dayFrame(7, 19, [600])).toEqual([7, 19]);
    expect(dayFrame(7, 19, [380, 1230])).toEqual([6, 21]);
  });
});

describe("headline numbers and requests", () => {
  it("fills the meter to today and marks the median inside the same scale", () => {
    const comparison = compare(31, 36);
    expect(comparison.delta).toBe(-5);
    expect(comparison.fill).toBeLessThan(comparison.mark);
    expect(comparison.mark).toBeLessThan(1);
    expect(compare(0, 0)).toMatchObject({ fill: 0, mark: 0 });
  });

  it("asks each sub-screen for exactly what it draws", () => {
    expect(sectionRequests("speed", "week", "2026-12-16")).toEqual([
      { kind: "speed", key: "week" },
    ]);
    expect(sectionRequests("today", "6months", "2026-12-16")).toEqual([
      { kind: "pace", key: "today" },
      { kind: "bouts", key: "2026-12-16" },
    ]);
  });
});

describe("pace, rates and date series", () => {
  const pace: StatsPace = {
    range: { from: "2026-12-16", to: "2026-12-16", timeZone: "UTC" },
    nowMinute: 600,
    frame: [480, 1080],
    baselineDays: 20,
    usual: [],
    today: [
      { minute: 520, cases: 1 },
      { minute: 560, cases: 2 },
    ],
    figures: {
      cases: 2,
      usualCases: 3,
      activeMs: 0,
      usualActiveMs: 0,
      medianActiveMs: 0,
      usualMedianActiveMs: 0,
      stretchMs: 0,
    },
  };

  it("draws today's pace as a cumulative step from the frame start to now", () => {
    expect(paceSteps(pace)).toEqual([
      { x: 480, y: 0 },
      { x: 520, y: 0 },
      { x: 520, y: 1 },
      { x: 560, y: 1 },
      { x: 560, y: 2 },
      { x: 600, y: 2 },
    ]);
    expect(paceSteps({ ...pace, today: [] })).toEqual([
      { x: 480, y: 0 },
      { x: 600, y: 0 },
    ]);
  });

  it("draws bins under 20 reads hollow and allows rates from 100 reads", () => {
    expect(isThin(19)).toBe(true);
    expect(isThin(20)).toBe(false);
    expect(rateAllowed(99)).toBe(false);
    expect(rateAllowed(100)).toBe(true);
    expect(perHundred(3, 50)).toBe(6);
    expect(perHundred(3, 0)).toBe(0);
    expect(percent(2, 3)).toBe(67);
  });

  it("places days and weeks on one numeric axis and finds the week's Monday", () => {
    const x = dateX(["2026-11-30", "2026-12-07", "2026-12-14"]);
    expect(x("2026-12-14")).toBe(14);
    expect(weekStartOf("2026-12-20")).toBe("2026-12-14");
    expect(weekStartOf("2026-12-14")).toBe("2026-12-14");
  });

  // A label between two close lines is crossed by the upper one and reads as struck through.
  it("stacks close end labels above the highest of their lines and leaves distant ones", () => {
    const spread = spreadLabels(
      [
        { id: "you", y: 104 },
        { id: "expected", y: 100 },
        { id: "usual", y: 102 },
      ],
      14,
    );
    expect(spread.get("you")).toBe(100);
    expect(spread.get("usual")).toBe(86);
    expect(spread.get("expected")).toBe(72);
    const apart = spreadLabels(
      [
        { id: "a", y: 10 },
        { id: "b", y: 60 },
      ],
      14,
    );
    expect([apart.get("a"), apart.get("b")]).toEqual([10, 60]);
  });
});

/** Rest and rhythm: wrong sums here tell a reader they rested when they did not. */
describe("rest and rhythm", () => {
  const hours = Array.from({ length: 24 }, (_, hour) =>
    hour === 9 ? 10 : hour === 21 ? 3 : 0,
  );
  /** Longest stretch, long days, breaks and late cases come from the stretches and hours as worked. */
  it("sums up stretches, breaks and late cases", () => {
    const summary = restSummary(
      [
        {
          date: "2026-12-01",
          stretches: [{ from: 480, to: 630, reads: 8, activeMs: 0 }],
        },
        {
          date: "2026-12-02",
          stretches: [
            { from: 480, to: 540, reads: 4, activeMs: 0 },
            { from: 560, to: 620, reads: 4, activeMs: 0 },
            { from: 1260, to: 1300, reads: 3, activeMs: 0 },
          ],
        },
        { date: "2026-12-03", stretches: [] },
      ],
      hours,
      20,
      120,
    );
    expect(summary).toEqual({
      days: 2,
      longestMinutes: 105,
      longDays: 1,
      breaks: 1,
      lateReads: 3,
      reads: 13,
    });
  });
  /** A period with no work gives zeros, never NaN or -Infinity. */
  it("gives zeros for an empty period", () => {
    expect(restSummary([], Array(24).fill(0), 20, 120)).toEqual({
      days: 0,
      longestMinutes: 0,
      longDays: 0,
      breaks: 0,
      lateReads: 0,
      reads: 0,
    });
  });
  /** The hour axis widens to evening work and marks late hours. */
  it("widens the hour frame to late work and highlights late hours", () => {
    const columns = hourColumns(hours, 20);
    expect(columns[0].key).toBe("7");
    expect(columns[columns.length - 1]).toEqual({
      key: "21",
      value: 3,
      highlight: true,
    });
    expect(columns.find((column) => column.key === "9")?.highlight).toBe(false);
  });
});

describe("cases per active hour", () => {
  it("divides cases by active hours and answers 0 with no active time", () => {
    expect(casesPerHour(9, 90 * 60_000)).toBe(6);
    expect(casesPerHour(3, 0)).toBe(0);
  });
});
