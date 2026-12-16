/**
 * The outage notices of the outbound journal. Breaks if the reader is not told the connection came
 * back when nothing was waiting to be sent, or if the offline notice is not settled on return.
 */
import { runSaga, stdChannel } from "redux-saga";
import type { UnknownAction } from "@reduxjs/toolkit";
import { noticesActions } from "@/modules/notices/reducer";
import { outboxActions } from "@/modules/outbox/reducer";
import { noticesSaga } from "@/modules/outbox/sagas";
import { createStore } from "@/store/configureStore";

describe("outage notices", () => {
  it("settles the offline notice and says nothing was waiting when the connection returns", () => {
    const channel = stdChannel<UnknownAction>();
    const store = createStore();
    const put: UnknownAction[] = [];
    let connection = "offline";
    runSaga(
      {
        channel,
        dispatch: (action: UnknownAction) => {
          put.push(action);
        },
        getState: () => {
          const state = store.getState();
          return {
            ...state,
            outbox: {
              ...state.outbox,
              ui: { ...state.outbox.ui, connection },
              data: { ...state.outbox.data, items: [] },
            },
          };
        },
      },
      noticesSaga,
    );
    channel.put(outboxActions.CONNECTION_CHANGED("offline"));
    connection = "online";
    channel.put(outboxActions.CONNECTION_CHANGED("online"));
    expect(put.map(({ type }) => type)).toEqual([
      noticesActions.SHOW.type,
      noticesActions.SETTLE.type,
      noticesActions.SHOW.type,
    ]);
    expect(put.at(-1)).toMatchObject({
      payload: {
        kind: "success",
        message: expect.stringMatching(/back online/i),
      },
    });
  });
});
