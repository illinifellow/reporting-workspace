/**
 * The command saga: every `command/INVOKE` checked and carried out.
 *
 * Looks the command up, validates the arguments against its schema, asks its availability rule
 * over the current context and, when it may run, dispatches the actions its handler returns.
 * A refusal is recorded (`command/REFUSED`) and told in the status bar with its reason, so a
 * pressed chord that does nothing still says why.
 *
 * A command of a pane this window does not show (the viewer popped out to its own window, or a pane
 * of the main window pressed in a pane window) is forwarded (`command/FORWARDED`, mirrored); the
 * window showing the pane carries it out and answers (`command/FORWARD_SETTLED`), and the invoking
 * window records that outcome as its own, so voice and the status bar see it where it was asked.
 */
import type { Action, UnknownAction } from "@reduxjs/toolkit";
import {
  call,
  delay,
  put,
  race,
  select,
  take,
  takeEvery,
} from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { commandActions, type InvokePayload } from "@/modules/command/reducer";
import { findCommand } from "@/modules/command/catalog";
import {
  commandBlockOf,
  selectCommandContext,
} from "@/modules/command/selectors";
import type { CommandContext } from "@/modules/command/types";
import { statusActions } from "@/modules/status/reducer";
import { pulseSurface } from "@/modules/surface";
import { uuidv7 } from "@/modules/keyimage/uuid";
import { WINSYNC_CONFIG } from "@/modules/winsync/config";
import { hostsPane } from "@/modules/winsync/hosting";
import { isRemoteAction } from "@/modules/winsync/mirrored";
import type { RootState } from "@/store/state";

/**
 * Carries out one invocation.
 *
 * @param action - `command/INVOKE`.
 */
export function* invokeSaga(action: ReturnType<typeof commandActions.INVOKE>) {
  yield call(carryOut, action.payload);
}

/**
 * Posts a refusal's reason to the status bar.
 *
 * @param commandId - The refused command.
 * @param reason - Reason key.
 */
function* tellRefusal(commandId: string, reason: string) {
  yield put(
    statusActions.POST({
      source: "command",
      key: "commandUnavailable",
      params: { commandId, reasonKey: reason },
      tone: "warn",
    }),
  );
}

/**
 * Sends an invocation to the window that shows its pane and records what came of it here.
 *
 * @param payload - The invocation.
 * @param pane - The command's pane.
 * @returns The reason key when refused (`paneWindowSilent` when that window did not answer in
 *   time), `null` when it ran.
 */
function* forward(payload: InvokePayload, pane: string) {
  const { id, source, requestId } = payload;
  const forwardId = uuidv7();
  yield put(commandActions.FORWARDED({ ...payload, pane, forwardId }));
  const { settled } = yield race({
    settled: take(
      (next: Action): boolean =>
        commandActions.FORWARD_SETTLED.match(next) &&
        next.payload.forwardId === forwardId,
    ),
    timeout: delay(WINSYNC_CONFIG.forwardTimeoutMs),
  });
  const reason: string | null = settled
    ? (settled as ReturnType<typeof commandActions.FORWARD_SETTLED>).payload
        .reason
    : "paneWindowSilent";
  yield put(
    reason
      ? commandActions.REFUSED({
          id,
          source,
          requestId,
          reason,
          at: Date.now(),
        })
      : commandActions.INVOKED({ id, source, requestId, at: Date.now() }),
  );
  if (reason) yield call(tellRefusal, id, reason);
  return reason;
}

/**
 * Carries out an invocation another window forwarded, when this window shows its pane, and answers.
 *
 * @param action - `command/FORWARDED`.
 */
export function* forwardedSaga(
  action: ReturnType<typeof commandActions.FORWARDED>,
) {
  if (!isRemoteAction(action)) return;
  const { pane, forwardId, ...payload } = action.payload;
  const state: RootState = yield select((root: RootState) => root);
  if (!hostsPane(state, pane)) return;
  const reason: string | null = yield call(carryOut, payload, true);
  yield put(commandActions.FORWARD_SETTLED({ forwardId, reason }));
}

/**
 * Validates, checks and runs one invocation, recording the outcome.
 *
 * @param payload - The invocation.
 * @param forwarded - Whether another window forwarded it (it is then never forwarded again).
 * @returns The reason key when refused, `null` when it ran.
 */
function* carryOut(payload: InvokePayload, forwarded = false) {
  const { id, args, source, requestId } = payload;
  const command = findCommand(id);
  if (!command) {
    logger.warn("unknown command invoked", { id, source });
    yield put(
      commandActions.REFUSED({
        id,
        source,
        requestId,
        reason: "unknown",
        at: Date.now(),
      }),
    );
    return "unknown";
  }
  if (command.args) {
    const parsed = command.args.safeParse(args);
    if (!parsed.success) {
      logger.warn("command arguments refused", {
        id,
        source,
        issues: parsed.error.issues.length,
      });
      yield put(
        commandActions.REFUSED({
          id,
          source,
          requestId,
          reason: "args",
          at: Date.now(),
        }),
      );
      return "args";
    }
  }
  if (!forwarded && command.pane) {
    const state: RootState = yield select((root: RootState) => root);
    if (!hostsPane(state, command.pane))
      return (yield call(forward, payload, command.pane)) as string | null;
  }
  const context: CommandContext = yield select(selectCommandContext);
  const reason = commandBlockOf(command, context, args);
  if (reason) {
    yield put(
      commandActions.REFUSED({ id, source, requestId, reason, at: Date.now() }),
    );
    yield call(tellRefusal, id, reason);
    return reason;
  }
  const result = command.run(args, context);
  const actions: UnknownAction[] = !result
    ? []
    : Array.isArray(result)
      ? result
      : [result];
  for (const next of actions) yield put(next);
  yield put(commandActions.INVOKED({ id, source, requestId, at: Date.now() }));
  const surface =
    source === "pointer" ? null : command.surface?.(args, context);
  if (surface && typeof document !== "undefined")
    yield call(pulseSurface, surface);
  return null;
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const commandEffects = () => [
  takeEvery(commandActions.INVOKE.type, invokeSaga),
  takeEvery(commandActions.FORWARDED.type, forwardedSaga),
];
