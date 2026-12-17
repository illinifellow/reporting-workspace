/**
 * Selectors of the `user` slice.
 */
import type { RootState } from "@/store/state";

/**
 * @param state - Root state.
 * @returns The profile, or `null` before it loads.
 */
export const selectProfile = (state: RootState) => state.user.data.profile;

/**
 * @param state - Root state.
 * @returns The session's role, or `null`.
 */
export const selectRole = (state: RootState) => state.user.data.role;

/**
 * @param state - Root state.
 * @returns The profile request state.
 */
export const selectGetMeRequest = (state: RootState) =>
  state.user.requests.getMe;

/**
 * @param state - Root state.
 * @returns Whether the reader is settled: the profile is read, or reading it failed (the page then
 * says what failed instead of waiting forever).
 */
export const selectReaderSettled = (state: RootState) =>
  state.user.data.profile !== null;

/** @returns Whether reading the signed-in reader failed (nothing but its error may show then). */
export const selectReaderFailed = (state: RootState) =>
  state.user.data.profile === null && state.user.requests.getMe === "failure";
