/**
 * The command saga: every `command/INVOKE` checked and carried out.
 *
 * Looks the command up, validates the arguments against its schema, asks its availability rule
 * over the current context and, when it may run, dispatches the actions its handler returns.
 * A refusal is recorded (`command/REFUSED`) and told in the status bar with its reason, so a
 * pressed chord that does nothing still says why.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { call, put, select, takeEvery } from "redux-saga/effects";
import { logger } from "@/modules/logger";
import { commandActions } from "@/modules/command/reducer";
import { findCommand } from "@/modules/command/catalog";
import {
  commandBlockOf,
  selectCommandContext,
} from "@/modules/command/selectors";
import type { CommandContext } from "@/modules/command/types";
import { statusActions } from "@/modules/status/reducer";
import { pulseSurface } from "@/modules/surface";

/**
 * Carries out one invocation.
 *
 * @param action - `command/INVOKE`.
 */
export function* invokeSaga(action: ReturnType<typeof commandActions.INVOKE>) {
  const { id, args, source } = action.payload;
  const command = findCommand(id);
  if (!command) {
    logger.warn("unknown command invoked", { id, source });
    yield put(
      commandActions.REFUSED({ id, source, reason: "unknown", at: Date.now() }),
    );
    return;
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
        commandActions.REFUSED({ id, source, reason: "args", at: Date.now() }),
      );
      return;
    }
  }
  const context: CommandContext = yield select(selectCommandContext);
  const reason = commandBlockOf(command, context, args);
  if (reason) {
    yield put(commandActions.REFUSED({ id, source, reason, at: Date.now() }));
    yield put(
      statusActions.POST({
        source: "command",
        key: "commandUnavailable",
        params: { commandId: id, reasonKey: reason },
        tone: "warn",
      }),
    );
    return;
  }
  const result = command.run(args, context);
  const actions: UnknownAction[] = !result
    ? []
    : Array.isArray(result)
      ? result
      : [result];
  for (const next of actions) yield put(next);
  yield put(commandActions.INVOKED({ id, source, at: Date.now() }));
  const surface =
    source === "pointer" ? null : command.surface?.(args, context);
  if (surface && typeof document !== "undefined")
    yield call(pulseSurface, surface);
}

/**
 * Effects the module starts.
 *
 * @returns The watchers.
 */
export const commandEffects = () => [
  takeEvery(commandActions.INVOKE.type, invokeSaga),
];
