/**
 * How a failed write is classified and what the reader is told. Breaks if a permanent refusal is
 * sent again like a transient one (holding its lane forever), if a transient one waits for the
 * reader, or if a notice says "Open Sync" (or offers a retry) while the Sync panel is open.
 */
import { classifyFailure, refusedNotice } from "@/modules/outbox/failure";
import { resolveOutboxStrings } from "@/modules/outbox/strings";
import { reasonKeyOf } from "@/modules/report/stripStack";
import { sameContent } from "@/modules/report/sagas/outbox";

const STRINGS = resolveOutboxStrings("en").toasts;

describe("failure classification", () => {
  /** No answer, a timeout, throttling and server errors clear on their own: the journal resends. */
  it.each([0, 408, 429, 500, 502, 503, 504])("%i is transient", (status) => {
    expect(classifyFailure({ status, code: null })).toBe("transient");
  });

  /** A conflict, a forbidden case, invalid text and a locked report get the same answer again. */
  it.each([
    [409, "REPORT_VERSION_CONFLICT"],
    [403, "CASE_FORBIDDEN"],
    [422, "VALIDATION_FAILED"],
    [423, "REPORT_LOCKED"],
    [404, "NOT_FOUND"],
  ])("%i %s is permanent", (status, code) => {
    expect(classifyFailure({ status, code })).toBe("permanent");
  });

  /** A key image still on its way up clears by itself, though the server answers 422. */
  it("treats a code listed as transient as transient", () => {
    expect(classifyFailure({ status: 422, code: "UNKNOWN_KEY_IMAGE" })).toBe(
      "transient",
    );
  });
});

describe("refused notice copy", () => {
  /** With the panel closed the notice links to it; no copy ever offers a retry. */
  it("links to Sync while the panel is closed", () => {
    const notice = refusedNotice(STRINGS, "Doe · MRI", false);
    expect(notice.openSync).toBe(true);
    expect(notice.message).toContain("Doe · MRI");
    expect(notice.message).toContain("Open Sync");
    expect(notice.message.toLowerCase()).not.toContain("retry");
  });

  /** With the panel open neither the link nor the text sends the reader to it. */
  it.each(["Doe · MRI", null])(
    "never says Open Sync while the panel is open (subject %s)",
    (subject) => {
      const notice = refusedNotice(STRINGS, subject, true);
      expect(notice.openSync).toBe(false);
      expect(notice.message).not.toContain("Open Sync");
      expect(notice.message.toLowerCase()).not.toContain("retry");
    },
  );

  /** The strip's "held" reason has a wording for the open panel, others stay. */
  it("picks the strip's held reason by the panel", () => {
    expect(reasonKeyOf("held", false)).toBe("held");
    expect(reasonKeyOf("held", true)).toBe("heldInSync");
    expect(reasonKeyOf("server", true)).toBe("server");
  });
});

describe("re-base comparison", () => {
  /** The server may store a document with its keys in another order: still the same text. */
  it("compares documents by content, not key order", () => {
    const local = {
      type: "doc",
      content: [{ type: "paragraph", attrs: { a: 1, b: 2 } }],
    } as never;
    const server = {
      content: [{ attrs: { b: 2, a: 1 }, type: "paragraph" }],
      type: "doc",
    } as never;
    expect(sameContent(local, server)).toBe(true);
    expect(sameContent(local, { type: "doc", content: [] } as never)).toBe(
      false,
    );
  });
});
