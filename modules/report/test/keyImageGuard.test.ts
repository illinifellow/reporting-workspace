/**
 * A key image stays one top-level block with a unique id, and every refused capture names its
 * reason. Breaks when Enter in a caption copies an image (the server then refuses every save of the
 * report with INVALID_DOCUMENT), when a caret in a list puts an image inside the list item, or when
 * a failed insert leaves the reader with a generic message, when one capture request answered twice
 * (a mirrored answer heard by a second store) adds a second image, or when a press without a caret
 * is refused instead of placed.
 */
import { Editor, getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { runSaga } from "redux-saga";
import type { AnyAction } from "@reduxjs/toolkit";
import { keyImageActions } from "@/modules/keyimage/reducer";
import {
  insertKeyImage,
  registerEditor,
  unregisterEditor,
} from "@/modules/report/editor/bridge";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import {
  dropRepeatedKeyImages,
  keyImageIdsOf,
  keyImageInsertPoint,
  leaveKeyImage,
} from "@/modules/report/editor/keyImageRules";
import { reportActions } from "@/modules/report/reducer";
import { capturedSaga, captureFailedSaga } from "@/modules/report/sagas";

jest.mock("@/modules/report/editor/bridge", () => ({
  ...jest.requireActual("@/modules/report/editor/bridge"),
  insertKeyImage: jest.fn(),
  forgetDrop: jest.fn(),
}));

jest.mock("@/modules/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

const schema = getSchema([
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
  KeyImage,
]);

const ID = "01a28540-ccfb-710e-a2af-8f2b743e25c9";

const image = (id: string, caption: string) => ({
  type: "keyImage",
  attrs: { id },
  content: [{ type: "caption", content: [{ type: "text", text: caption }] }],
});

const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const stateOf = (...content: object[]) =>
  EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: "doc", content }),
  });

const withCaret = (state: EditorState, pos: number) =>
  state.apply(state.tr.setSelection(TextSelection.create(state.doc, pos)));

/** The caret in the middle of an image's caption: positions 1 (image) + 1 (caption) + 2 letters. */
const captionCaret = () =>
  withCaret(stateOf(image(ID, "L4-L5 disc"), paragraph("after")), 4);

describe("key image rules", () => {
  /**
   * The cause of the refused saves: no editor command takes Enter at the end of a caption, so the
   * browser splits the figure itself and the editor reads both halves back with the image's id. With
   * the guard Enter is taken: the caret moves to the paragraph below and the image stays one.
   */
  test.each([
    ["without the guard", false],
    ["with the guard", true],
  ])("Enter at the end of a caption %s", (_name, guarded) => {
    const node = guarded
      ? KeyImage.extend({ addNodeView: () => null })
      : KeyImage.extend({ addNodeView: () => null, addExtensions: () => [] });
    const editor = new Editor({
      extensions: [
        StarterKit.configure({ dropcursor: false, link: false }),
        Caption,
        node,
      ],
      content: {
        type: "doc",
        content: [image(ID, "L4-L5 disc"), paragraph("after")],
      },
    });
    editor.commands.setTextSelection(12);
    const handled = editor.view.someProp("handleKeyDown", (handler) =>
      handler(editor.view, new KeyboardEvent("keydown", { key: "Enter" })),
    );
    expect(Boolean(handled)).toBe(guarded);
    expect(keyImageIdsOf(editor.state.doc)).toEqual([ID]);
    if (guarded)
      expect(editor.state.selection.$from.parent.textContent).toBe("after");
    editor.destroy();
  });

  test("a repeated id is removed after its first occurrence", () => {
    const state = stateOf(image(ID, "a"), paragraph("p"), image(ID, "b"));
    const fixed = state.apply(dropRepeatedKeyImages(state)!);
    expect(keyImageIdsOf(fixed.doc)).toEqual([ID]);
    expect(fixed.doc.child(0).textContent).toBe("a");
  });

  test("Enter in a caption leaves the image for the paragraph below", () => {
    const state = captionCaret();
    const next = state.apply(leaveKeyImage(state)!);
    expect(keyImageIdsOf(next.doc)).toEqual([ID]);
    expect(next.selection.$from.parent.textContent).toBe("after");
  });

  test("Enter on the last image creates a paragraph after it", () => {
    const state = withCaret(stateOf(paragraph("before"), image(ID, "x")), 10);
    const next = state.apply(leaveKeyImage(state)!);
    expect(next.doc.lastChild?.type.name).toBe("paragraph");
    expect(next.selection.$from.parent.type.name).toBe("paragraph");
  });

  test("a unique document is left as is", () => {
    expect(dropRepeatedKeyImages(captionCaret())).toBeNull();
  });

  test("a caret inside a list item puts the image after the whole list", () => {
    const list = {
      type: "bulletList",
      content: [{ type: "listItem", content: [paragraph("first item")] }],
    };
    const state = withCaret(stateOf(list, paragraph("tail")), 5);
    const listSize = state.doc.child(0).nodeSize;
    expect(keyImageInsertPoint(state)).toEqual({ pos: listSize, split: false });
  });
});

const stateFor = (mounted = true) => ({
  case: { data: { openId: "case-1" } },
  report: {
    data: { caseId: "case-1", caseStatus: null, signQueued: false },
    requests: { load: "success" },
    ui: { mounted, hasCaret: true, lock: "owned" },
  },
  assist: { requests: { conclusion: "idle" } },
});

const run = async (
  saga: (action: AnyAction) => Generator,
  action: AnyAction,
) => {
  const dispatched: AnyAction[] = [];
  await runSaga(
    {
      dispatch: (put: AnyAction) => dispatched.push(put),
      getState: () => stateFor(),
    },
    saga,
    action,
  ).toPromise();
  return dispatched.filter((put) => put.type === reportActions.SET_STRIP.type);
};

describe("capture refusals name their reason", () => {
  const captured = keyImageActions.CAPTURED({
    requestId: "request-1",
    target: { kind: "caret" },
    image: { blobUrl: "blob:x", mime: "image/webp", width: 1, height: 1 },
    meta: {} as never,
  });

  test("an editor that throws on insert reads editorUnavailable, not a crash", async () => {
    (insertKeyImage as jest.Mock).mockImplementation(() => {
      throw new Error("Invalid content");
    });
    const strips = await run(
      capturedSaga as (action: AnyAction) => Generator,
      captured,
    );
    expect(strips[0].payload).toMatchObject({
      key: "captureRefused",
      params: { reasonKey: "editorUnavailable" },
    });
  });

  test.each([
    ["NO_IMAGE", "captureNoImage"],
    ["TIMEOUT", "captureTimeout"],
    ["NO_VIEWER", "captureNoViewer"],
  ])("viewer failure %s reads %s", async (code, reasonKey) => {
    const strips = await run(
      captureFailedSaga as (action: AnyAction) => Generator,
      keyImageActions.CAPTURE_FAILED({ requestId: "r", code, debug: "" }),
    );
    expect(strips[0].payload).toMatchObject({ params: { reasonKey } });
  });

  test("an unknown viewer failure keeps the generic message", async () => {
    const strips = await run(
      captureFailedSaga as (action: AnyAction) => Generator,
      keyImageActions.CAPTURE_FAILED({ requestId: "r", code: "X", debug: "" }),
    );
    expect(strips[0].payload).toMatchObject({ key: "captureFailed" });
  });
});

describe("one capture request inserts one image", () => {
  const captured = keyImageActions.CAPTURED({
    requestId: "request-once",
    target: { kind: "caret" },
    image: { blobUrl: "blob:x", mime: "image/webp", width: 1, height: 1 },
    meta: {} as never,
  });

  const urlsSet = async () => {
    const dispatched: AnyAction[] = [];
    await runSaga(
      {
        dispatch: (put: AnyAction) => dispatched.push(put),
        getState: () => stateFor(),
      },
      capturedSaga as (action: AnyAction) => Generator,
      captured,
    ).toPromise();
    return dispatched.filter(
      (put) => put.type === reportActions.KEY_IMAGE_URL_SET.type,
    ).length;
  };

  test("an answer heard again for the same request adds nothing", async () => {
    (insertKeyImage as jest.Mock).mockReset().mockReturnValue(false);
    const editor = {
      isDestroyed: false,
      state: stateOf(paragraph("text")),
      on: () => editor,
      off: () => editor,
    } as unknown as Editor;
    registerEditor(editor, "case-1");
    try {
      expect(await urlsSet()).toBe(1);
      expect(await urlsSet()).toBe(0);
    } finally {
      unregisterEditor(editor);
    }
  });

  test("without a caret the image is placed, not refused", async () => {
    (insertKeyImage as jest.Mock).mockReset().mockReturnValue(false);
    const dispatched: AnyAction[] = [];
    await runSaga(
      {
        dispatch: (put: AnyAction) => dispatched.push(put),
        getState: () => ({
          ...stateFor(),
          report: {
            ...stateFor().report,
            ui: { mounted: true, hasCaret: false, lock: "owned" },
          },
        }),
      },
      capturedSaga as (action: AnyAction) => Generator,
      keyImageActions.CAPTURED({ ...captured.payload, requestId: "no-caret" }),
    ).toPromise();
    expect(dispatched.map((put) => put.type)).toContain(
      reportActions.KEY_IMAGE_URL_SET.type,
    );
    expect(JSON.stringify(dispatched)).not.toContain("placeCaretFirst");
  });
});
