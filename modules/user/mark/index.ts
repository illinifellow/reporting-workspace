/**
 * The reader's mark: the generated likeness or the initials disc, chosen in Profile settings and
 * redrawn per identity (account and role), each form on its own count, so switching forms shows
 * each as it was last drawn and another role keeps its own.
 */
import { selectPreferences } from "@/modules/settings/selectors";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import type { RootState } from "@/store/state";

/** The two forms of the mark. */
export type MarkForm = "likeness" | "letters";

/**
 * @param identity - Account id and role, `id:role`.
 * @param form - The form.
 * @returns The key its redraw count is stored under.
 */
export const markKey = (identity: string, form: MarkForm) =>
  `${identity}:${form}`;

/** @returns The identity marks are drawn for: `<account id>:<role>`. */
export const selectIdentity = (state: RootState) =>
  `${selectProfile(state)?.id ?? ""}:${selectRole(state) ?? ""}`;

/** @returns Whether the likeness (not the initials) is the mark in use. */
export const selectShowsLikeness = (state: RootState) =>
  selectPreferences(state).profile.likeness;

/**
 * @param state - Root state.
 * @param form - The form.
 * @returns How often the current identity redrew that form; `0` when never.
 */
export const selectRedraws = (state: RootState, form: MarkForm) =>
  selectPreferences(state).profile.redraws[
    markKey(selectIdentity(state), form)
  ] ?? 0;

/**
 * @returns The likeness seed: the account's own seed until the identity redraws its likeness,
 *   then that seed with the identity and count, so each redraw gives a new face that stays.
 */
export const selectLikenessSeed = (state: RootState) => {
  const base = selectProfile(state)?.avatarSeed ?? "";
  const count = selectRedraws(state, "likeness");
  return count ? `${base}:${selectRole(state) ?? ""}#${count}` : base;
};

/** @returns The tint of the initials disc: its redraw count (`0`, the accent disc, when never). */
export const selectLettersTint = (state: RootState) =>
  selectRedraws(state, "letters");
