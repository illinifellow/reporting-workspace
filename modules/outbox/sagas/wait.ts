/**
 * Waiting for one write of the journal: what happened to it in the next pass.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { take } from "redux-saga/effects";
import { outboxActions } from "@/modules/outbox/reducer";

/** What happened to a write. */
export type WriteFate =
  | "sent"
  | "refused"
  | "retrying"
  | "deferred"
  | "dropped"
  /** A pass ran and left it waiting: an earlier write of its lane holds it back. */
  | "held";

/**
 * Waits until the journal says what happened to a write (call after appending it and kicking).
 *
 * @param id - The write's id.
 * @returns Its fate; the event action itself went to the store for the modules that settle state.
 */
export function* waitForWriteSaga(id: string) {
  let passStarted = false;
  for (;;) {
    const action: UnknownAction = yield take([
      outboxActions.DRAIN.type,
      outboxActions.DRAINED.type,
      outboxActions.SENT.type,
      outboxActions.REFUSED.type,
      outboxActions.RETRYING.type,
      outboxActions.DEFERRED.type,
      outboxActions.DROPPED.type,
    ]);
    if (outboxActions.DRAIN.match(action)) passStarted = true;
    else if (outboxActions.DRAINED.match(action)) {
      if (passStarted) return "held" satisfies WriteFate;
    } else if (
      (outboxActions.SENT.match(action) ||
        outboxActions.REFUSED.match(action) ||
        outboxActions.RETRYING.match(action)) &&
      action.payload.item.id === id
    )
      return (
        outboxActions.SENT.match(action)
          ? "sent"
          : outboxActions.REFUSED.match(action)
            ? "refused"
            : "retrying"
      ) satisfies WriteFate;
    else if (
      (outboxActions.DEFERRED.match(action) ||
        outboxActions.DROPPED.match(action)) &&
      action.payload.items.some((item) => item.id === id)
    )
      return (
        outboxActions.DEFERRED.match(action) ? "deferred" : "dropped"
      ) satisfies WriteFate;
  }
}
