/**
 * Continuing from a past version: the version on view takes keystrokes but no change, the first
 * edit asks "continue from this version?", No keeps the version untouched, Yes makes a new live text
 * of the version with that edit on top (saved by the autosave as a new version), and toolbar actions
 * ask nothing (undo and redo step to the neighbouring versions, Clear starts from an empty
 * document). Breaks if a keystroke changes a past version, the confirming keystroke is lost, a
 * toolbar action opens the question, or an action rewrites a version instead of making a new one.
 */
import { Editor, getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { runSaga } from "redux-saga";
import type { UnknownAction } from "@reduxjs/toolkit";
import {
  applyHeldEdit,
  baseForCommand,
  EMPTY_DOCUMENT,
} from "@/modules/history/adopt";
import {
  HISTORY_INITIAL_STATE,
  historyActions,
  historySlice,
  type HistoryState,
} from "@/modules/history/reducer";
import {
  editConfirmedSaga,
  pastVersionCommandSaga,
} from "@/modules/history/sagas";
import * as bridge from "@/modules/report/editor/bridge";
import { holdEdits } from "@/modules/report/editor/holdEdits";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import { reportActions } from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import * as services from "@/modules/report/services";

jest.mock("@/modules/report/editor/bridge", () => ({
  ...jest.requireActual("@/modules/report/editor/bridge"),
  adoptDocument: jest.fn(() => true),
  runEditorCommand: jest.fn(() => true),
  previewSelection: jest.fn(() => ({ anchor: 1, head: 4 })),
  editorSchema: jest.fn(),
}));
jest.mock("@/modules/report/services", () => ({
  ...jest.requireActual("@/modules/report/services"),
  fetchVersion: jest.fn(),
}));

const EXTENSIONS = [
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
  KeyImage,
];
const schema = getSchema(EXTENSIONS);
/** A live editor's extensions without the key image view (these documents hold no images). */
const TEXT_EXTENSIONS = [
  StarterKit.configure({ dropcursor: false, link: false }),
  Caption,
];

const doc = (...texts: string[]): DocumentNode =>
  ({
    type: "doc",
    content: texts.map((text) => ({
      type: "paragraph",
      content: [{ type: "text", text }],
    })),
  }) as DocumentNode;

const PAST = doc("No fracture.");
const LIVE = doc("No fracture. Mild edema.");
const plainText = (document: DocumentNode) =>
  schema.nodeFromJSON(document).textContent;

/** A state with version 3 of 5 on view. */
const viewing = (history: Partial<HistoryState["ui"]> = {}) => ({
  history: {
    ...HISTORY_INITIAL_STATE,
    data: {
      ...HISTORY_INITIAL_STATE.data,
      caseId: "case-1",
      preview: {
        seq: 3,
        createdAt: "2026-12-17T10:00:00.000Z",
        document: PAST,
        previous: null,
        keyImageUrls: {},
      },
    },
    ui: { ...HISTORY_INITIAL_STATE.ui, selectedSeq: 3, ...history },
  },
  report: { data: { caseId: "case-1", baseSeq: 5 } },
});

/**
 * Runs a saga against a fixed state.
 *
 * @returns Every action it put.
 */
const run = async (
  state: unknown,
  saga: (...args: never[]) => Generator,
  ...args: unknown[]
) => {
  const dispatched: UnknownAction[] = [];
  const start = runSaga as unknown as (
    options: object,
    saga: unknown,
    ...rest: unknown[]
  ) => { toPromise: () => Promise<unknown> };
  await start(
    {
      getState: () => state,
      dispatch: (action: UnknownAction) => dispatched.push(action),
    },
    saga,
    ...args,
  ).toPromise();
  return dispatched;
};

jest.mock("@/modules/report/selectors", () => ({
  ...jest.requireActual("@/modules/report/selectors"),
  selectReportEditable: () => true,
}));

beforeEach(() => jest.clearAllMocks());

describe("the version on view", () => {
  it("refuses the first keystroke, hands it over, and stays unchanged", () => {
    const attempts: unknown[][] = [];
    const editor = new Editor({
      extensions: [
        ...TEXT_EXTENSIONS,
        holdEdits((steps) => attempts.push(steps)),
      ],
      content: PAST,
    });
    editor.commands.insertContentAt(1, "Old: ");
    expect(editor.getText()).toBe("No fracture.");
    expect(attempts).toHaveLength(1);
    // The held keystroke still applies to the version it was typed into.
    expect(plainText(applyHeldEdit(schema, PAST, attempts[0]))).toBe(
      "Old: No fracture.",
    );
    editor.destroy();
  });
});

describe("the question", () => {
  const reduce = (state: HistoryState, action: UnknownAction) =>
    historySlice.reducer(state, action);

  it("opens at the first edit attempt", () => {
    const state = reduce(
      viewing().history as HistoryState,
      historyActions.EDIT_ATTEMPTED({
        seq: 3,
        steps: [],
        selection: { anchor: 1, head: 1 },
      }),
    );
    expect(state.ui.heldEdit).not.toBeNull();
  });

  it("No keeps the version on view and its content, and saves nothing", () => {
    const asked = viewing({
      heldEdit: { seq: 3, steps: [], selection: { anchor: 1, head: 1 } },
    }).history as HistoryState;
    const state = reduce(asked, historyActions.EDIT_DECLINED());
    expect(state.ui.heldEdit).toBeNull();
    expect(state.data.preview?.document).toBe(PAST);
    expect(bridge.adoptDocument).not.toHaveBeenCalled();
  });

  it("Yes makes a new live text: the past version with the edit on top", async () => {
    jest.mocked(bridge.editorSchema).mockReturnValue(schema);
    const attempts: unknown[][] = [];
    const editor = new Editor({
      extensions: [
        ...TEXT_EXTENSIONS,
        holdEdits((steps) => attempts.push(steps)),
      ],
      content: PAST,
    });
    editor.commands.insertContentAt(13, " Stable.");
    editor.destroy();
    const dispatched = await run(
      viewing({
        heldEdit: {
          seq: 3,
          steps: attempts[0],
          selection: { anchor: 21, head: 21 },
        },
      }),
      editConfirmedSaga,
    );
    const [caseId, adopted, selection] = jest.mocked(bridge.adoptDocument).mock
      .calls[0];
    expect(caseId).toBe("case-1");
    expect(plainText(adopted)).toBe("No fracture. Stable.");
    expect(plainText(adopted)).not.toBe(plainText(LIVE));
    expect(selection).toEqual({ anchor: 21, head: 21 });
    // The version view closes: the editor is live again on the newest text.
    expect(dispatched.map((action) => action.type)).toContain(
      historyActions.CLOSE_PREVIEW.type,
    );
  });
});

describe("toolbar actions on the version on view", () => {
  it("make a new version from it without asking", async () => {
    const dispatched = await run(
      viewing(),
      pastVersionCommandSaga,
      reportActions.EDITOR_COMMAND({ name: "bold" }),
    );
    expect(jest.mocked(bridge.adoptDocument).mock.calls[0][1]).toBe(PAST);
    expect(jest.mocked(bridge.adoptDocument).mock.calls[0][2]).toEqual({
      anchor: 1,
      head: 4,
    });
    expect(bridge.runEditorCommand).toHaveBeenCalledWith("bold", undefined);
    expect(dispatched.map((action) => action.type)).not.toContain(
      historyActions.EDIT_ATTEMPTED.type,
    );
  });

  it("Clear starts from an empty document", async () => {
    await run(
      viewing(),
      pastVersionCommandSaga,
      reportActions.EDITOR_COMMAND({ name: "clear" }),
    );
    expect(jest.mocked(bridge.adoptDocument).mock.calls[0][1]).toBe(
      EMPTY_DOCUMENT,
    );
    expect(bridge.runEditorCommand).not.toHaveBeenCalled();
  });

  it("undo takes the version before as the new base", async () => {
    jest.mocked(services.fetchVersion).mockResolvedValue({
      seq: 2,
      createdAt: "2026-12-17T09:00:00.000Z",
      document: doc("Older."),
      keyImageUrls: {},
    } as never);
    await run(
      viewing(),
      pastVersionCommandSaga,
      reportActions.EDITOR_COMMAND({ name: "undo" }),
    );
    expect(services.fetchVersion).toHaveBeenCalledWith("case-1", 2);
    expect(plainText(jest.mocked(bridge.adoptDocument).mock.calls[0][1])).toBe(
      "Older.",
    );
    expect(bridge.runEditorCommand).not.toHaveBeenCalled();
  });

  it("name their base: undo and redo the neighbours, Clear empty, the rest the version", () => {
    expect(baseForCommand("undo", 3, 5)).toEqual({ kind: "version", seq: 2 });
    expect(baseForCommand("undo", 1, 5)).toEqual({ kind: "empty" });
    expect(baseForCommand("redo", 3, 5)).toEqual({ kind: "version", seq: 4 });
    expect(baseForCommand("redo", 5, 5)).toEqual({ kind: "shown" });
    expect(baseForCommand("clear", 3, 5)).toEqual({ kind: "empty" });
    expect(baseForCommand("italic", 3, 5)).toEqual({ kind: "shown" });
  });
});
