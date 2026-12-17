/**
 * The reader's mark: the generated likeness or the initials disc, chosen in Profile settings and
 * redrawn per identity (account and role), each form on its own count, so switching forms shows
 * each as it was last drawn and another role keeps its own.
 */
import { z } from "zod";
import { SETTINGS_CONFIG } from "@/modules/settings/config";
import { selectPreferences } from "@/modules/settings/selectors";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import type { LoginUser } from "@/modules/login";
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

/**
 * @param state - Root state.
 * @returns The identity marks are drawn for: `<account id>:<role>`.
 */
export const selectIdentity = (state: RootState) =>
  `${selectProfile(state)?.id ?? ""}:${selectRole(state) ?? ""}`;

/**
 * @param state - Root state.
 * @returns Whether the likeness (not the initials) is the mark in use.
 */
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
 * @param state - Root state.
 * @returns The likeness seed: the account's own seed until the identity redraws its likeness,
 *   then that seed with the identity and count, so each redraw gives a new face that stays.
 */
export const selectLikenessSeed = (state: RootState) =>
  likenessSeedOf(
    selectProfile(state)?.avatarSeed ?? "",
    selectRole(state),
    selectRedraws(state, "likeness"),
  );

/**
 * @param base - The account's own portrait seed.
 * @param role - The identity's role, `null` when unknown.
 * @param count - The identity's likeness redraws.
 * @returns The likeness seed, the same rule on the workstation and on the sign-in card.
 */
export const likenessSeedOf = (
  base: string,
  role: string | null,
  count: number,
): string => (count ? `${base}:${role ?? ""}#${count}` : base);

/** Inputs of {@link markOf}: the account, its last role and its stored profile preferences. */
export interface MarkSource {
  userId: string;
  displayName: string;
  avatarSeed: string;
  role: string | null;
  /** Whether the likeness is shown rather than the initials. */
  likeness: boolean;
  /** Redraw counts by {@link markKey}. */
  redraws: Readonly<Record<string, number>>;
}

/**
 * Builds the person a sign-in surface shows, drawn exactly as the workstation draws the reader.
 *
 * @param source - {@link MarkSource}.
 * @returns The name, portrait seed, form and disc tint.
 */
export const markOf = ({
  userId,
  displayName,
  avatarSeed,
  role,
  likeness,
  redraws,
}: MarkSource): LoginUser => {
  const identity = `${userId}:${role ?? ""}`;
  return {
    displayName,
    avatarSeed: likenessSeedOf(
      avatarSeed,
      role,
      redraws[markKey(identity, "likeness")] ?? 0,
    ),
    showLikeness: likeness,
    tint: redraws[markKey(identity, "letters")] ?? 0,
  };
};

/**
 * @param state - Root state.
 * @returns The signed-in reader as a sign-in surface shows them, `null` before the profile loads.
 */
export const selectSignInPerson = (state: RootState): LoginUser | null => {
  const profile = selectProfile(state);
  if (!profile) return null;
  const { likeness, redraws } = selectPreferences(state).profile;
  return markOf({
    userId: profile.id,
    displayName: profile.displayName,
    avatarSeed: profile.avatarSeed,
    role: selectRole(state),
    likeness,
    redraws,
  });
};

/**
 * @param state - Root state.
 * @returns The tint of the initials disc: its redraw count (`0`, the accent disc, when never).
 */
export const selectLettersTint = (state: RootState) =>
  selectRedraws(state, "letters");

/** The profile part of stored preferences, read leniently: a missing or odd field takes its default. */
const STORED_PROFILE_SCHEMA = z.object({
  profile: z
    .object({
      likeness: z.boolean().optional(),
      redraws: z.record(z.string(), z.number().int().nonnegative()).optional(),
    })
    .optional(),
});

/**
 * Builds the sign-in card's person from what the server keeps of the default user.
 *
 * @param person - The account, the role of its latest session and its stored preferences.
 * @returns The person drawn as the workstation drew them last.
 */
export const signInPersonOf = (person: {
  userId: string;
  displayName: string;
  avatarSeed: string;
  lastRole: string | null;
  preferences: unknown;
}): LoginUser => {
  const parsed = STORED_PROFILE_SCHEMA.safeParse(person.preferences);
  const stored = parsed.success ? parsed.data.profile : undefined;
  const defaults = SETTINGS_CONFIG.defaults.profile;
  return markOf({
    userId: person.userId,
    displayName: person.displayName,
    avatarSeed: person.avatarSeed,
    role: person.lastRole,
    likeness: stored?.likeness ?? defaults.likeness,
    redraws: stored?.redraws ?? defaults.redraws,
  });
};
