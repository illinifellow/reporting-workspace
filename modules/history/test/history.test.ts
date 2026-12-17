/**
 * The version history: saves grouped into editing sessions, and the difference between two versions
 * shown in the history view. Breaks if a burst of autosaves floods the list, a sign or a conclusion
 * hides inside a session, the difference misses changed words or swapped key images, or a session
 * row's preview is compared with a save inside its own session.
 */
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { diffDocuments } from "@/modules/history/diff";
import { groupSessions } from "@/modules/history/group";
import { historyActions } from "@/modules/history/reducer";
import { restoreSaga, selectSaga } from "@/modules/history/sagas";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import type { DocumentNode } from "@/modules/report/schema";
import type { VersionMeta } from "@/modules/report/services";

const STATS = {
  words: 10,
  charsDelta: 5,
  keyImagesAdded: 0,
  keyImagesRemoved: 0,
};

const version = (
  seq: number,
  kind: VersionMeta["kind"],
  minute: number,
): VersionMeta => ({
  seq,
  kind,
  createdAt: new Date(Date.UTC(2026, 11, 16, 14, minute)).toISOString(),
  authorId: null,
  stats: STATS,
});

describe("groupSessions", () => {
  it("joins saves within the gap and keeps other kinds apart", () => {
    // Newest first, as the API pages them.
    const sessions = groupSessions(
      [
        version(7, "signed", 50),
        version(6, "edit", 41),
        version(5, "edit", 39),
        version(4, "edit", 35),
        version(3, "conclusion", 20),
        version(2, "edit", 5),
        version(1, "prefill", 0),
      ],
      10 * 60_000,
    );
    expect(
      sessions.map((session) => session.versions.map((item) => item.seq)),
    ).toEqual([[7], [6, 5, 4], [3], [2], [1]]);
    expect(sessions[1].stats.charsDelta).toBe(15);
  });

  it("starts a new session after a long pause", () => {
    const sessions = groupSessions(
      [version(3, "edit", 59), version(2, "edit", 30), version(1, "edit", 29)],
      10 * 60_000,
    );
    expect(sessions.map((session) => session.latest.seq)).toEqual([3, 2]);
  });
});

describe("diffDocuments", () => {
  const schema = getSchema([
    StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
    Caption,
    KeyImage,
  ]);
  const paragraph = (text: string): DocumentNode => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const keyImage = (id: string): DocumentNode => ({
    type: "keyImage",
    attrs: { id },
    content: [{ type: "caption", content: [{ type: "text", text: "Sag T2" }] }],
  });
  const doc = (...content: DocumentNode[]): DocumentNode => ({
    type: "doc",
    content,
  });
  const IMAGE_A = "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0a";
  const IMAGE_B = "01936b2e-1f2a-7c3d-8e4f-5a6b7c8d9e0b";

  it("marks a changed word as removed and added, whole words", () => {
    const after = doc(paragraph("L4-L5: moderate right foraminal narrowing."));
    const result = diffDocuments(
      schema,
      doc(paragraph("L4-L5: mild right foraminal narrowing.")),
      after,
    );
    expect(result.deleted.map((item) => item.text)).toEqual(["mild"]);
    const newer = schema.nodeFromJSON(after);
    expect(
      result.inserted.map((range) => newer.textBetween(range.from, range.to)),
    ).toEqual(["moderate"]);
  });

  it("compares key images by id", () => {
    const result = diffDocuments(
      schema,
      doc(paragraph("Text."), keyImage(IMAGE_A)),
      doc(paragraph("Text."), keyImage(IMAGE_B)),
    );
    expect(result.imagesAdded).toEqual([IMAGE_B]);
    expect(result.imagesRemoved).toEqual([IMAGE_A]);
  });

  it("finds nothing between equal versions", () => {
    const same = doc(paragraph("Normal study."));
    expect(diffDocuments(schema, same, same)).toEqual({
      inserted: [],
      deleted: [],
      imagesAdded: [],
      imagesRemoved: [],
    });
  });
});

describe("selectSaga", () => {
  // A session row summed every save of its session while its preview was compared with the save
  // just before it, so the marks showed a few characters or nothing at all.
  it("compares a version with the base the row asks for, else the version before it", () => {
    const baseOf = (payload: { seq: number; baseSeq?: number }) => {
      const saga = selectSaga(historyActions.SELECT(payload));
      saga.next();
      const step = saga.next("case-1" as never).value as {
        payload: { [index: number]: { payload: { args: unknown[] } } | null };
      };
      return step.payload[1]?.payload.args[1] ?? null;
    };
    expect(baseOf({ seq: 9, baseSeq: 5 })).toBe(5);
    expect(baseOf({ seq: 9 })).toBe(8);
    expect(baseOf({ seq: 1 })).toBeNull();
  });
});

describe("restoreSaga", () => {
  // Restore pressed right after picking another row restored the version on view before it.
  it("waits for the picked version and restores nothing that was not picked", () => {
    const saga = restoreSaga();
    saga.next();
    const waiting = saga.next(true as never).value as { type: string };
    expect(waiting.type).toBe("TAKE");
    saga.next(historyActions.PREVIEW_LOADED({ seq: 3 } as never) as never);
    saga.next(false as never);
    const stale = {
      history: {
        data: { preview: { seq: 7 } },
        ui: { selectedSeq: 3 },
      },
      report: { data: { caseId: "case-1" } },
    };
    expect(saga.next(stale as never).done).toBe(true);
  });
});
