/**
 * The window family: a tab and the pane windows it popped out. Each family has its own token, which
 * names its message channel and the case it edits, so two tabs of the workspace never steer each
 * other while a tab and its pane windows stay in step.
 */
import { logger } from "@/modules/logger";

/** Session storage key of this window family's token. */
export const FAMILY_STORAGE_KEY = "reporting-workspace.windows.family";

/** This window's family token, once read. */
let familyToken: string | null = null;

/** @returns Whether this page load is a reload of the window. */
const isReload = (): boolean => {
  const [entry] = performance.getEntriesByType("navigation") as
    PerformanceNavigationTiming[] | [];
  return entry?.type === "reload";
};

/**
 * The token of this window's family. A pane window takes its opener's token; a tab keeps its own
 * across a reload and gets a fresh one otherwise (a tab opened from another one starts with a copy
 * of its session storage, and is a family of its own).
 *
 * @returns The token.
 */
export const windowFamilyToken = (): string => {
  if (familyToken) return familyToken;
  let token: string | null = null;
  try {
    token =
      (window.opener as Window | null)?.sessionStorage.getItem(
        FAMILY_STORAGE_KEY,
      ) ?? null;
    if (!token && isReload())
      token = sessionStorage.getItem(FAMILY_STORAGE_KEY);
  } catch {
    token = null;
  }
  familyToken = token ?? crypto.randomUUID();
  try {
    sessionStorage.setItem(FAMILY_STORAGE_KEY, familyToken);
  } catch (error) {
    logger.error("the window family token could not be stored", {}, error);
  }
  return familyToken;
};
