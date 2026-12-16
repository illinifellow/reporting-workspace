/**
 * Copying the report's text (`report.copy`). Breaks if the copied text is not what the reader sees
 * (unsaved typing left out), or if a refused copy is announced as a success.
 */
import { runSaga } from "redux-saga";
import type { UnknownAction } from "@reduxjs/toolkit";
import { writeTextToClipboard } from "@/modules/clipboard";
import { copySaga } from "@/modules/report/sagas";
import type { DocumentNode } from "@/modules/report/schema";
import { createStore } from "@/store/configureStore";

jest.mock("@/modules/clipboard", () => ({ writeTextToClipboard: jest.fn() }));

const paragraph = (text: string): DocumentNode => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

const run = async (unsaved: DocumentNode | null) => {
  const state = createStore().getState();
  const put: UnknownAction[] = [];
  await runSaga(
    {
      dispatch: (action: UnknownAction) => {
        put.push(action);
      },
      getState: () => ({
        ...state,
        report: {
          ...state.report,
          data: {
            ...state.report.data,
            savedDocument: paragraph("Saved text."),
            unsavedDocument: unsaved,
          },
        },
      }),
    },
    copySaga,
  ).toPromise();
  return put;
};

describe("copySaga", () => {
  it("copies the text on screen, unsaved typing included, and says so", async () => {
    jest.mocked(writeTextToClipboard).mockResolvedValue();
    const put = await run(paragraph("Typed, not saved yet."));
    expect(writeTextToClipboard).toHaveBeenCalledWith("Typed, not saved yet.");
    expect(put.at(-1)).toMatchObject({ payload: { kind: "success" } });
  });

  it("tells the reader when the browser refuses", async () => {
    jest.mocked(writeTextToClipboard).mockRejectedValue(new Error("focus"));
    const put = await run(null);
    expect(writeTextToClipboard).toHaveBeenLastCalledWith("Saved text.");
    expect(put.at(-1)).toMatchObject({ payload: { kind: "error" } });
  });
});
