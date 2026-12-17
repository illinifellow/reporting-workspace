/**
 * The voice plate's glide between its two homes: floating over the workspace and inside the Voice
 * pane.
 *
 * An action that moves the plate from one home to the other (the pane opens, closes, folds or
 * leaves for its own window while voice listens) is applied inside a view transition of the type
 * `voiceglide`, so the browser morphs the one plate (both homes carry the view-transition name
 * `voiceplate` during that transition) from where it stood to where it lands, size included, and
 * the dock's own pane motion plays as usual under it. Every other action passes straight through,
 * and so does every action in a browser without view transitions, which then moves the plate at
 * once.
 */
import type { Middleware, Reducer, UnknownAction } from "@reduxjs/toolkit";
import { flushSync } from "react-dom";
import { selectPlateHome } from "@/modules/voice/selectors";
import type { RootState } from "@/store/state";

/** The view-transition type the glide declares; the stylesheets name the plate only under it. */
export const GLIDE_TRANSITION_TYPE = "voiceglide";

/**
 * Creates the middleware that runs plate-moving actions inside a view transition.
 *
 * It predicts the next state with the root reducer (reducers are pure, and the prediction runs only
 * while the plate is on screen), and holds such an action back until the browser has captured the
 * old frame; the action is then dispatched and rendered synchronously, so the new frame is the
 * moved plate. A held action's `dispatch` returns `undefined` and its state lands one frame later.
 *
 * @param reduce - The root reducer, used only to predict the state after an action.
 * @returns The middleware.
 */
export const createGlideMiddleware =
  (reduce: Reducer<RootState>): Middleware<object, RootState> =>
  (storeApi) =>
  (next) =>
  (action) => {
    if (
      typeof document === "undefined" ||
      typeof document.startViewTransition !== "function"
    )
      return next(action);
    const state = storeApi.getState();
    const home = selectPlateHome(state);
    if (!home) return next(action);
    const nextHome = selectPlateHome(reduce(state, action as UnknownAction));
    if (!nextHome || nextHome === home) return next(action);
    document.startViewTransition({
      update: () => flushSync(() => next(action)),
      types: [GLIDE_TRANSITION_TYPE],
    });
    return undefined;
  };
