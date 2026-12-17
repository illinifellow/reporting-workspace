/**
 * The `user` slice: who is signed in, with which role and capabilities.
 *
 * Filled from `GET /api/me` when the workstation starts. The capabilities let the UI disable (never
 * hide) controls the role cannot use, with a reason.
 */
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { RequestError, RequestState } from "@/store/types";

/** The organization a user belongs to: read-only, nobody changes it from the workspace. */
export interface OrganizationSummary {
  id: string;
  name: string;
  address: string;
  email: string;
  /** Public URL of the logo; `null`: none. */
  logoUrl: string | null;
}

/** The profile as `GET /api/me` returns it. */
export interface UserProfile {
  id: string;
  displayName: string;
  handle: string;
  /** Professional title signed after the name on reports; `null`: none. */
  title: string | null;
  /** `null` until the server has put the user into an organization. */
  organization: OrganizationSummary | null;
  avatarSeed: string;
  timezone: string | null;
}

/** The `GET /api/me` answer. */
export interface MeResponse {
  user: UserProfile;
  role: string;
  capabilities: string[];
  allCapabilities: string[];
}

/** State of the `user` slice. */
export interface UserState {
  data: {
    profile: UserProfile | null;
    role: string | null;
    capabilities: string[];
  };
  ui: {
    /** Whether the sign-out question is on screen. */
    signOutAsked: boolean;
  };
  requests: {
    getMe: RequestState;
    patchProfile: RequestState;
    deleteSession: RequestState;
  };
  errors: {
    getMe: RequestError;
    patchProfile: RequestError;
    deleteSession: RequestError;
  };
}

/** Initial state. */
export const USER_INITIAL_STATE: UserState = {
  data: { profile: null, role: null, capabilities: [] },
  ui: { signOutAsked: false },
  requests: { getMe: "idle", patchProfile: "idle", deleteSession: "idle" },
  errors: { getMe: null, patchProfile: null, deleteSession: null },
};

/** The slice. */
export const userSlice = createSlice({
  name: "user",
  initialState: USER_INITIAL_STATE,
  reducers: {
    GET_ME: (state) => {
      state.requests.getMe = "pending";
      state.errors.getMe = null;
    },
    GET_ME_SUCCESS: (state, action: PayloadAction<MeResponse>) => {
      state.requests.getMe = "success";
      state.data = {
        profile: action.payload.user,
        role: action.payload.role,
        capabilities: action.payload.capabilities,
      };
    },
    GET_ME_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.getMe = "failure";
      state.errors.getMe = action.payload;
    },
    /** Stores profile fields (`PATCH /api/me`); the saga sends them. */
    PATCH_PROFILE: (state, _action: PayloadAction<{ title: string }>) => {
      state.requests.patchProfile = "pending";
      state.errors.patchProfile = null;
    },
    PATCH_PROFILE_SUCCESS: (state, action: PayloadAction<UserProfile>) => {
      state.requests.patchProfile = "success";
      state.data.profile = action.payload;
    },
    PATCH_PROFILE_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.patchProfile = "failure";
      state.errors.patchProfile = action.payload;
    },
    /** Asks the reader to confirm signing out (`modules/user/signout`). */
    ASK_SIGN_OUT: (state) => {
      state.ui.signOutAsked = true;
    },
    /** The reader backed out of signing out. */
    SIGN_OUT_DECLINED: (state) => {
      state.ui.signOutAsked = false;
    },
    DELETE_SESSION: (state) => {
      state.ui.signOutAsked = false;
      state.requests.deleteSession = "pending";
      state.errors.deleteSession = null;
    },
    DELETE_SESSION_SUCCESS: (state) => {
      state.requests.deleteSession = "success";
      state.data = USER_INITIAL_STATE.data;
    },
    DELETE_SESSION_FAILURE: (state, action: PayloadAction<RequestError>) => {
      state.requests.deleteSession = "failure";
      state.errors.deleteSession = action.payload;
    },
  },
});

/** Actions of the slice. */
export const userActions = userSlice.actions;
