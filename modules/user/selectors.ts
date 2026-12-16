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
 * Builds a selector telling whether the session holds a capability.
 *
 * @param capability - Capability name (see `server/config.yaml` → `roles`).
 * @returns The selector.
 */
export const selectHasCapability = (capability: string) => (state: RootState) =>
  state.user.data.capabilities.includes(capability);

/**
 * @param state - Root state.
 * @returns The profile request state.
 */
export const selectGetMeRequest = (state: RootState) =>
  state.user.requests.getMe;
