/**
 * The plate's "?" (`voice.help`): it brings a closed or folded Voice pane up with the list of what
 * voice understands, toggles the list when the pane shows, and puts the pane back when the list
 * closes, unless the reader changed the pane by hand. Breaks if "?" does nothing for a hidden pane,
 * leaves the pane open after the help, or undoes the reader's own close.
 */
import type { SagaIterator } from "redux-saga";
import {
  helpClosedSaga,
  helpPressedSaga,
  paneChangedSaga,
} from "@/modules/voice/sagas/help";
import { voiceActions } from "@/modules/voice/reducer";
import { workstationActions } from "@/modules/workstation/reducer";

/**
 * Runs a saga to its end, answering its selects in order and collecting what it puts.
 *
 * @param saga - The saga.
 * @param answers - What each select yields, in order.
 * @returns The actions put.
 */
const putsOf = (saga: SagaIterator, answers: unknown[]): unknown[] => {
  const puts: unknown[] = [];
  let step = saga.next();
  while (!step.done) {
    const effect = step.value as {
      type: string;
      payload: { action?: unknown };
    };
    if (effect.type === "PUT") {
      puts.push(effect.payload.action);
      step = saga.next();
    } else step = saga.next(answers.shift());
  }
  return puts;
};

describe("helpPressedSaga", () => {
  it("shows a closed pane with the help and remembers it was closed", () => {
    expect(putsOf(helpPressedSaga(), [["voice"], []])).toEqual([
      workstationActions.SHOW_PANE("voice"),
      voiceActions.SET_HELP(true),
      voiceActions.SET_HELP_FROM("closed"),
    ]);
  });

  it("unfolds a folded pane with the help and remembers it was folded", () => {
    expect(putsOf(helpPressedSaga(), [[], ["voice"]])).toEqual([
      workstationActions.FOLD_PANE({ pane: "voice", kind: "expand" }),
      voiceActions.SET_HELP(true),
      voiceActions.SET_HELP_FROM("folded"),
    ]);
  });

  it("toggles the help when the pane shows", () => {
    expect(putsOf(helpPressedSaga(), [[], []])).toEqual([
      voiceActions.SET_HELP(undefined),
    ]);
  });
});

describe("helpClosedSaga", () => {
  it("closes the pane again when the help it was opened for closes", () => {
    expect(putsOf(helpClosedSaga(), [false, "closed"])).toEqual([
      voiceActions.SET_HELP_FROM(null),
      workstationActions.CLOSE_PANE("voice"),
    ]);
  });

  it("folds the pane again when it was folded", () => {
    expect(putsOf(helpClosedSaga(), [false, "folded"])).toEqual([
      voiceActions.SET_HELP_FROM(null),
      workstationActions.FOLD_PANE({ pane: "voice", kind: "collapse" }),
    ]);
  });

  it("leaves the pane alone when the help was not brought up by '?' or is still open", () => {
    expect(putsOf(helpClosedSaga(), [false, null])).toEqual([]);
    expect(putsOf(helpClosedSaga(), [true, "closed"])).toEqual([]);
  });
});

describe("paneChangedSaga", () => {
  it("forgets the pane's earlier state once the reader closes it by hand", () => {
    expect(
      putsOf(paneChangedSaga(workstationActions.CLOSE_PANE("voice")), [
        "folded",
      ]),
    ).toEqual([voiceActions.SET_HELP_FROM(null)]);
    // Then closing the help restores nothing.
    expect(putsOf(helpClosedSaga(), [false, null])).toEqual([]);
  });

  it("keeps it when another pane changes", () => {
    expect(
      putsOf(paneChangedSaga(workstationActions.CLOSE_PANE("report")), [
        "closed",
      ]),
    ).toEqual([]);
  });
});
