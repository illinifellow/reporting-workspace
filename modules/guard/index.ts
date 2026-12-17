/**
 * @file guard module — the ONLY place an access decision is made. Commands, settings rows, sagas and
 * the server's routes and services ask {@link createGuard}; the decision itself is data in
 * `modules/guard/config.yaml`, evaluated by `modules/guard/config`.
 *
 * THE LAW: ROLE decides whether a user may act at all, STATUS decides whether the case lets the act
 * run now. Either "no" leaves the control in place, disabled, its title saying why. Rules know
 * nothing about requests in flight.
 *
 * ONE ENTRY POINT, {@link createGuard}: components take it from `useGuard()`
 * (`modules/guard/context`), sagas and selectors from {@link selectGuard}, the server builds it from
 * the session's role; all of them read the same rules.
 */
import { createSelector } from "@reduxjs/toolkit";
import {
  evaluateGuardRule,
  GUARDS_DOCUMENT,
  parseGuardsConfig,
  holdsGuardCondition,
  type Condition,
  type GuardState,
} from "@/modules/guard/config";
import type { RootState } from "@/store/state";

export { ROLES, type Role, type GuardState } from "@/modules/guard/config";

/** Rules that read only the role: the server checks one per route, the session lists those it holds. */
export const ROLE_RULES = [
  "cases.read",
  "cases.write",
  "report.sign",
  "settings.own",
  "stats.own",
  "demo.reset",
] as const;

/** A role rule. */
export type RoleRule = (typeof ROLE_RULES)[number];

/** Rules that read the case's state. */
export const STATE_RULES = [
  "report.edit",
  "report.reopen",
  "report.leaveAsksSign",
] as const;

/**
 * Every rule the code asks. `modules/guard/config.yaml` must declare each exactly once; add the
 * name here, then its rule there.
 */
export const GUARD_TYPES = [...ROLE_RULES, ...STATE_RULES] as const;

/** A rule name. */
export type GuardType = (typeof GUARD_TYPES)[number];

/** The shipped rules, validated against {@link GUARD_TYPES} at module load. */
export const GUARDS_CONFIG = parseGuardsConfig(GUARDS_DOCUMENT, GUARD_TYPES);

/**
 * Answers one rule for the user it was made for.
 *
 * @param type - The rule.
 * @param state - The case's state, for a rule that reads it; absent reads every field as unset.
 * @returns Whether the rule passes.
 */
export type Guard = (
  type: GuardType,
  state?: Partial<GuardState> | null,
) => boolean;

/**
 * The one entry point: a {@link Guard} for a role.
 *
 * @param role - The user's role; `null`/absent while not known, when every rule reading the role
 *   fails.
 * @returns The guard.
 */
export const createGuard =
  (role?: string | null): Guard =>
  (type, state) =>
    evaluateGuardRule(GUARDS_CONFIG[type], { state, role });

/**
 * Answers a condition another config states in the rules' `when` syntax (read with
 * `readGuardCondition`), for a case.
 *
 * @param condition - The condition.
 * @param state - The case's state; absent reads every field as unset.
 * @returns Whether it holds.
 */
export const isGuardConditionMet = (
  condition: Condition,
  state?: Partial<GuardState> | null,
): boolean => holdsGuardCondition(condition, state ?? {});

/**
 * The guard for code with no user at hand (the server's services, state-only selectors): every
 * case-state rule answers, every role rule fails.
 */
export const caseGuard: Guard = createGuard(null);

/**
 * The role rules a role passes, in {@link ROLE_RULES} order: what the session reports as its
 * capabilities.
 *
 * @param role - A role.
 * @returns The rule names.
 */
export const roleRulesOf = (role: string): RoleRule[] => {
  const guard = createGuard(role);
  return ROLE_RULES.filter((rule) => guard(rule));
};

/** The guard of the signed-in user, rebuilt only when the role changes. */
export const selectGuard = createSelector(
  [(state: RootState) => state.user.data.role],
  (role): Guard => createGuard(role),
);
