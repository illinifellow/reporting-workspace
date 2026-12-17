/**
 * Page readiness in one place: for every page, what must be known before it may draw at least its
 * skeletons. The global preloader (`modules/boot/cover`) covers the window until the base (mounted,
 * fonts loaded) and the page's own condition both hold. A page not listed needs the base only.
 */
import { selectReaderSettled } from "@/modules/user/selectors";
import { selectWorkspaceReady } from "@/modules/workstation/selectors";
import type { RootState } from "@/store/state";

/** A page's own readiness condition. */
type PageReadiness = (state: RootState) => boolean;

/**
 * Conditions by Next page path (`router.pathname`, so `/cases/<id>` is the workspace page `/`).
 * The sign-in, not-found and error pages get everything they draw from the server render.
 */
const PAGE_READINESS: Readonly<Record<string, PageReadiness>> = {
  "/": selectWorkspaceReady,
  "/pane/[id]": selectReaderSettled,
};

/**
 * @param state - Root state.
 * @returns Whether the app is mounted and its fonts are loaded.
 */
export const selectBootBase = (state: RootState) =>
  state.boot.ui.mounted && state.boot.ui.fontsLoaded;

/**
 * @param pathname - The Next page path of the page on screen.
 * @returns A selector telling whether that page may be revealed.
 */
export const selectPageReady =
  (pathname: string) =>
  (state: RootState): boolean =>
    selectBootBase(state) && (PAGE_READINESS[pathname]?.(state) ?? true);
