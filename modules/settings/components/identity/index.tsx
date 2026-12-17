/**
 * The identity band of Profile settings: the mark in use with the other form behind it, the name
 * and role, and the switch between the likeness and the initials. The mark is also its own redraw
 * control: a press draws the form in front anew for this account and role.
 */
import { LuRefreshCw } from "react-icons/lu";
import { Toggle } from "@/components/toggle";
import { Userpic } from "@/components/userpic";
import { Likeness } from "@/components/userpic/likeness";
import { useDwellHint } from "@/components/dwellhint";
import styles from "@/modules/settings/components/identity/index.module.scss";
import { settingsActions } from "@/modules/settings/reducer";
import { initialsOf } from "@/modules/user/avatar";
import {
  markKey,
  selectIdentity,
  selectLettersTint,
  selectLikenessSeed,
  selectRedraws,
  selectShowsLikeness,
} from "@/modules/user/mark";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import { selectPreferences } from "@/modules/settings/selectors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * @param props.strings - `redraw` (accessible name), `redrawHint`, `likeness` (switch label).
 * @returns The band.
 */
export const IdentityBand = ({
  strings,
}: {
  strings: Record<"redraw" | "redrawHint" | "likeness", string>;
}) => {
  const dispatch = useAppDispatch();
  const profile = useAppSelector(selectProfile);
  const role = useAppSelector(selectRole);
  const showsLikeness = useAppSelector(selectShowsLikeness);
  const seed = useAppSelector(selectLikenessSeed);
  const tint = useAppSelector(selectLettersTint);
  const identity = useAppSelector(selectIdentity);
  const redraws = useAppSelector(
    (state) => selectPreferences(state).profile.redraws,
  );
  const frontCount = useAppSelector((state) =>
    selectRedraws(state, showsLikeness ? "likeness" : "letters"),
  );
  const letters = profile ? initialsOf(profile.displayName) : "";
  const redraw = () =>
    dispatch(
      settingsActions.SET_PREFERENCE({
        section: "profile",
        key: "redraws",
        value: {
          ...redraws,
          [markKey(identity, showsLikeness ? "likeness" : "letters")]:
            frontCount + 1,
        },
      }),
    );
  return (
    <section className={styles.identity}>
      <button
        type={"button"}
        className={styles.mark}
        aria-label={strings.redraw}
        onClick={redraw}
        {...useDwellHint(strings.redrawHint)}
      >
        <Userpic
          className={showsLikeness ? styles.behind : styles.front}
          letters={letters}
          seed={seed}
          tint={tint}
          likeness={Likeness}
        />
        <Userpic
          className={showsLikeness ? styles.front : styles.behind}
          letters={letters}
          seed={seed}
          showLikeness
          likeness={Likeness}
        />
        <LuRefreshCw className={styles.redraw} aria-hidden={"true"} />
      </button>
      <span className={styles.who}>
        <span className={styles.name}>{profile?.displayName}</span>
        <span className={styles.role}>{role}</span>
      </span>
      <span className={styles.choice}>
        <span className={styles.choiceLabel}>{strings.likeness}</span>
        <Toggle
          checked={showsLikeness}
          onChange={(likeness) =>
            dispatch(
              settingsActions.SET_PREFERENCE({
                section: "profile",
                key: "likeness",
                value: likeness,
              }),
            )
          }
          label={strings.likeness}
        />
      </span>
    </section>
  );
};

export default IdentityBand;
