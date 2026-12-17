/**
 * The reader's mark: each identity (account and role) keeps its own redraw counts, one per form,
 * the likeness seed stays the account's own until the first redraw, and the initials tint follows
 * the letters' count. Breaks when a redraw of one form or role changes another.
 */
import { settingsActions } from "@/modules/settings/reducer";
import {
  markKey,
  selectLettersTint,
  selectLikenessSeed,
} from "@/modules/user/mark";
import { userActions } from "@/modules/user/reducer";
import { createStore } from "@/store/configureStore";

const signIn = (store: ReturnType<typeof createStore>, role: string) =>
  store.dispatch(
    userActions.GET_ME_SUCCESS({
      user: {
        id: "u1",
        displayName: "Ann Lee",
        handle: "ann",
        title: null,
        organization: null,
        avatarSeed: "base",
        timezone: null,
      },
      role,
      capabilities: [],
      allCapabilities: [],
    }),
  );

describe("mark", () => {
  it("keeps the account seed until the identity redraws its likeness", () => {
    const store = createStore();
    signIn(store, "radiologist");
    expect(selectLikenessSeed(store.getState())).toBe("base");
    store.dispatch(
      settingsActions.SET_PREFERENCE({
        section: "profile",
        key: "redraws",
        value: { [markKey("u1:radiologist", "likeness")]: 2 },
      }),
    );
    expect(selectLikenessSeed(store.getState())).toBe("base:radiologist#2");
    expect(selectLettersTint(store.getState())).toBe(0);
    signIn(store, "admin");
    expect(selectLikenessSeed(store.getState())).toBe("base");
  });

  it("tints the initials by their own redraw count", () => {
    const store = createStore();
    signIn(store, "tester");
    store.dispatch(
      settingsActions.SET_PREFERENCE({
        section: "profile",
        key: "redraws",
        value: { [markKey("u1:tester", "letters")]: 3 },
      }),
    );
    expect(selectLettersTint(store.getState())).toBe(3);
    expect(selectLikenessSeed(store.getState())).toBe("base");
  });
});
