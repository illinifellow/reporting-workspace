/**
 * Fix all and Dismiss all of the report strip's check row. Breaks when Fix all touches a check
 * that needs the reader (two choices, an AI remark), when its edits land as several undo steps, when
 * a stale quote is applied anyway, or when the notice miscounts what was applied, dismissed or left.
 */
import { Editor } from "@tiptap/core";
import { undo } from "@tiptap/pm/history";
import StarterKit from "@tiptap/starter-kit";
import type { AnyAction } from "@reduxjs/toolkit";
import { runSaga } from "redux-saga";
import type { AssistSuggestion } from "@/modules/assist/reducer";
import type { LateralityIssue } from "@/modules/laterality/analyze";
import { planApplyAll } from "@/modules/report/checksBulk";
import { Highlights } from "@/modules/report/editor/highlights";
import {
  applyEdits,
  registerEditor,
  unregisterEditor,
} from "@/modules/report/editor/bridge";
import {
  applyAllChecksSaga,
  dismissAllChecksSaga,
} from "@/modules/report/sagas/checksBulk";

const issue = (id: string, fixes: number): LateralityIssue => ({
  id,
  rule: "historyMismatch" as LateralityIssue["rule"],
  severity: "warning",
  blockIndex: 0,
  quote: "left",
  params: {},
  fixes: Array.from({ length: fixes }, (_value, index) => ({
    label: index ? "keepRight" : "fix",
    blockIndex: 0,
    quote: "left knee",
    replacement: "right knee",
  })),
});

const suggestion = (
  id: string,
  kind: AssistSuggestion["kind"],
  quote: string,
  replacement = "",
): AssistSuggestion => ({ id, kind, quote, problem: "p", replacement });

const paragraph = (text: string) => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const editorWith = (...texts: string[]) => {
  const editor = new Editor({
    extensions: [
      StarterKit.configure({ dropcursor: false, link: false }),
      Highlights,
    ],
    content: { type: "doc", content: texts.map(paragraph) },
  });
  registerEditor(editor, "case-1");
  return editor;
};

const textOf = (editor: Editor) =>
  editor.state.doc.content.content.map((node) => node.textContent);

describe("planApplyAll", () => {
  /** Only checks with one clear edit are applied; choices and remarks stay for the reader. */
  it("takes single fixes and AI fixes and deletes only", () => {
    const plan = planApplyAll(
      [issue("one", 1), issue("two", 2), issue("none", 0)],
      [
        suggestion("fix", "fix", "moderate based", "broad-based"),
        suggestion("delete", "delete", "stray"),
        suggestion("remark", "remark", "look"),
      ],
    );
    expect(plan.map((entry) => entry.id)).toEqual(["one", "fix", "delete"]);
  });
});

describe("applyEdits", () => {
  /** Every edit goes in as one transaction: one undo takes them all back. */
  it("applies several edits as one undo step and skips a stale quote", () => {
    const editor = editorWith("left knee pain", "moderate based bulge", "end");
    const applied = applyEdits([
      { quote: "left knee", replacement: "right knee", blockIndex: 0 },
      { quote: "moderate based", replacement: "broad-based" },
      { quote: "no longer here", replacement: "x" },
      { quote: "end", replacement: "", blockIndex: 2, wholeBlock: true },
    ]);
    expect(applied).toEqual([true, true, false, true]);
    expect(textOf(editor)).toEqual(["right knee pain", "broad-based bulge"]);
    undo(editor.state, editor.view.dispatch);
    expect(textOf(editor)).toEqual([
      "left knee pain",
      "moderate based bulge",
      "end",
    ]);
    unregisterEditor(editor);
    editor.destroy();
  });
});

/** Runs a saga over a state; returns the actions it put. */
const run = async (saga: () => Generator, state: unknown) => {
  const dispatched: AnyAction[] = [];
  await runSaga(
    {
      dispatch: (action: AnyAction) => dispatched.push(action),
      getState: () => state,
    },
    saga,
  ).toPromise();
  return dispatched;
};

const stateWith = (
  issues: LateralityIssue[],
  suggestions: AssistSuggestion[],
) => ({
  laterality: { data: { caseId: "case-1", issues, dismissed: [] } },
  assist: { data: { suggestions } },
  report: {
    data: { unsavedDocument: null, savedDocument: null },
    ui: { signIssues: [] },
  },
  validator: undefined,
});

jest.mock("@/modules/report/selectors", () => ({
  selectOpenChecks: (state: {
    laterality: { data: { issues: unknown[] } };
    assist: { data: { suggestions: unknown[] } };
  }) => ({
    count:
      state.laterality.data.issues.length +
      state.assist.data.suggestions.length,
    blocking: false,
  }),
}));

describe("bulk sagas", () => {
  /** The notice counts what went in and what is left for the reader. */
  it("applies the clear checks and says how many are left", async () => {
    const editor = editorWith("left knee pain", "moderate based bulge");
    const dispatched = await run(
      applyAllChecksSaga,
      stateWith(
        [issue("one", 1), issue("two", 2)],
        [
          suggestion("fix", "fix", "moderate based", "broad-based"),
          suggestion("remark", "remark", "pain"),
        ],
      ),
    );
    expect(dispatched.at(-1)?.payload).toEqual({
      key: "checksAppliedLeft",
      tone: "default",
      params: { applied: 2, left: 2 },
    });
    expect(
      dispatched.find((action) => action.type === "assist/SUGGESTIONS_APPLIED")
        ?.payload,
    ).toEqual({ ids: ["fix"] });
    unregisterEditor(editor);
    editor.destroy();
  });

  /** Dismiss all closes every laterality remark and AI suggestion and counts them. */
  it("dismisses everything and counts it", async () => {
    const dispatched = await run(
      dismissAllChecksSaga,
      stateWith(
        [issue("one", 1), issue("two", 2)],
        [suggestion("remark", "remark", "pain")],
      ),
    );
    expect(dispatched.map((action) => action.type)).toEqual([
      "laterality/DISMISS_ALL",
      "assist/DISMISS_SUGGESTIONS",
      "report/SET_STRIP",
    ]);
    expect(dispatched.at(-1)?.payload.params).toEqual({ count: 3 });
  });
});
