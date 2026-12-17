/**
 * The change highlight's starting point: the version before the reader's current editing sitting.
 * Breaks if the highlight starts at the prefill and so shows other people's or older edits as the
 * reader's, if a pause longer than the configured gap does not start a new sitting, if a sign, a
 * reopen or a restore does not close the sitting (edits after a reopen would then be highlighted
 * against the text before the sign), or if the command title stops naming the configured gap.
 */
import commandStrings from "@/modules/command/strings.yaml";
import { diffBaselineOf } from "@/modules/history/baseline";
import { HISTORY_CONFIG } from "@/modules/history/config";
import type { VersionMeta } from "@/modules/report/services";

const ME = "user-me";
const OTHER = "user-other";
const MINUTE = 60_000;
const GAP = 30 * MINUTE;
const NOW = Date.parse("2026-12-17T12:00:00.000Z");

/** A version `minutesAgo` before now. */
const version = (
  seq: number,
  kind: VersionMeta["kind"],
  authorId: string | null,
  minutesAgo: number,
): VersionMeta => ({
  seq,
  kind,
  authorId,
  createdAt: new Date(NOW - minutesAgo * MINUTE).toISOString(),
  stats: {
    words: 0,
    charsDelta: 0,
    keyImagesAdded: 0,
    keyImagesRemoved: 0,
  },
});

describe("diff baseline", () => {
  /** My edits right after the prefill: the prefill is where my changes start. */
  it("starts at the prefill when the sitting began on it", () => {
    const versions = [
      version(3, "edit", ME, 1),
      version(2, "edit", ME, 5),
      version(1, "prefill", null, 6),
    ];
    expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(1);
  });

  /** Someone else edited before me: their version is the baseline, their edits are not shown. */
  it("starts at the newest version by someone else", () => {
    const versions = [
      version(4, "edit", ME, 1),
      version(3, "edit", OTHER, 10),
      version(2, "edit", OTHER, 12),
      version(1, "prefill", null, 60),
    ];
    expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(3);
  });

  /** A pause longer than the gap between my own saves starts a new sitting. */
  it("starts at the last version before a pause longer than the gap", () => {
    const versions = [
      version(4, "edit", ME, 2),
      version(3, "edit", ME, 10),
      version(2, "edit", ME, 120),
      version(1, "prefill", null, 125),
    ];
    expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(2);
  });

  /** Coming back after the gap: nothing is mine yet, the newest version is the baseline. */
  it("starts at the newest version when it was saved more than the gap ago", () => {
    const versions = [
      version(2, "edit", ME, 90),
      version(1, "prefill", null, 95),
    ];
    expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(2);
  });

  /** A signing, a reopen or a restore closes the sitting even when I made it. */
  it.each<VersionMeta["kind"]>(["signed", "reopened", "restore"])(
    "starts at my own %s version",
    (kind) => {
      const versions = [
        version(3, "edit", ME, 1),
        version(2, kind, ME, 3),
        version(1, "edit", ME, 4),
      ];
      expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(2);
    },
  );

  /** Sign, reopen, edit: the highlight starts at the reopened text, not at the edits before the sign. */
  it("starts at the reopened version after a sign and a reopen", () => {
    const versions = [
      version(6, "edit", ME, 1),
      version(5, "reopened", ME, 2),
      version(4, "signed", ME, 3),
      version(3, "edit", ME, 4),
      version(2, "edit", ME, 5),
      version(1, "prefill", null, 6),
    ];
    expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(5);
  });

  /** A whole page of my sitting: the oldest version on it is the best known start. */
  it("falls back to the oldest version on the page", () => {
    const versions = [version(3, "edit", ME, 1), version(2, "edit", ME, 3)];
    expect(diffBaselineOf(versions, ME, GAP, NOW)?.seq).toBe(2);
    expect(diffBaselineOf([], ME, GAP, NOW)).toBeNull();
  });
});

describe("sitting gap", () => {
  /** The command title states the gap; it must change together with the config. */
  it("is named in the change highlight's command title", () => {
    const titles = (
      commandStrings as { en: { titles: Record<string, string> } }
    ).en.titles;
    expect(titles["report.diff.toggle"]).toContain(
      `${HISTORY_CONFIG.sittingGapMinutes} minutes`,
    );
  });
});
