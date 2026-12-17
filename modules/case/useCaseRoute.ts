/**
 * @file case/useCaseRoute — keeps the address bar and the open case in step: opening a case puts
 * `/cases/<id>` in the address (one history entry per case, so back and forward walk the cases),
 * and an address typed, bookmarked or reached by back/forward opens its case; `/` closes it.
 * Used by the workspace page only; a pane in its own window follows the case over the window
 * channel and keeps its own address.
 */
import { useEffect, useRef } from "react";
import { useRouter } from "next/router";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { caseActions } from "@/modules/case/reducer";
import {
  selectMissingCaseId,
  selectOpenCaseId,
} from "@/modules/case/selectors";
import { CASE_PATH, HOME_PATH } from "@/modules/routes";
import { worklistActions } from "@/modules/worklist/reducer";

/** The query key the rewrite (`/cases/<id>` onto the workspace page) puts the case id under. */
const CASE_QUERY = "case";

/**
 * @param id - The case id, or `null` for none.
 * @returns The address that shows it.
 */
export const casePath = (id: string | null): string =>
  id ? `${CASE_PATH}/${encodeURIComponent(id)}` : HOME_PATH;

/**
 * Binds the open case to the address. The address wins when it changes (load, back, forward);
 * the store wins when the case changes inside the app (worklist, sign-and-next, a command).
 */
export const useCaseRoute = (): void => {
  const router = useRouter();
  const dispatch = useAppDispatch();
  // A missing case keeps its address, so the reader sees what was asked for until leaving it.
  const openId = useAppSelector(selectOpenCaseId);
  const missingId = useAppSelector(selectMissingCaseId);
  const openCaseId = openId ?? missingId;
  const routeId =
    typeof router.query[CASE_QUERY] === "string"
      ? router.query[CASE_QUERY]
      : null;
  const ready = router.isReady;
  // What each side showed when it was last followed: the address is followed when it changes, the
  // store when it changes, so neither undoes the other while a case from the address is opening.
  const routeRef = useRef<string | null>(null);
  const storeRef = useRef(openCaseId);
  useEffect(() => {
    if (!ready || routeId === routeRef.current) return;
    routeRef.current = routeId;
    if (routeId === openCaseId) return;
    dispatch(
      routeId ? worklistActions.OPEN_CASE(routeId) : caseActions.CLOSED(),
    );
    // The store is read, not followed: this effect answers the address alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, routeId, dispatch]);
  useEffect(() => {
    if (!ready || openCaseId === storeRef.current) return;
    storeRef.current = openCaseId;
    if (openCaseId !== routeId)
      // One page serves both addresses, so the move is shallow: the workspace stays mounted.
      void router.push(
        {
          pathname: HOME_PATH,
          query: openCaseId ? { [CASE_QUERY]: openCaseId } : {},
        },
        casePath(openCaseId),
        { shallow: true },
      );
    // The address is read, not followed: this effect answers the store alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, openCaseId]);
};
