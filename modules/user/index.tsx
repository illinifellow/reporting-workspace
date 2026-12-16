/**
 * The signed-in user's line: who and which role, and a sign-out button. Starts the profile load.
 */
import { useEffect } from "react";
import { Spinner } from "@/components/spinner";
import { defineStrings, formatUiString, useStrings } from "@/modules/i18n";
import { userActions } from "@/modules/user/reducer";
import {
  selectGetMeRequest,
  selectProfile,
  selectRole,
} from "@/modules/user/selectors";
import rawStrings from "@/modules/user/strings.yaml";
import styles from "@/modules/user/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Strings of the user line. */
interface UserStrings {
  signedInAs: string;
  signOut: string;
  loading: string;
}

const resolveUserStrings = defineStrings<UserStrings>(
  rawStrings,
  "modules/user/strings.yaml",
);

/**
 * @returns The user line.
 */
export const UserLine = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveUserStrings);
  const profile = useAppSelector(selectProfile);
  const role = useAppSelector(selectRole);
  const request = useAppSelector(selectGetMeRequest);
  useEffect(() => {
    dispatch(userActions.GET_ME());
  }, [dispatch]);
  if (!profile || !role)
    return (
      <p className={styles.user}>
        {request === "pending" ? <Spinner label={strings.loading} /> : null}
        <span>{strings.loading}</span>
      </p>
    );
  return (
    <p className={styles.user}>
      <span className={"truncate"}>
        {formatUiString(strings.signedInAs, {
          name: profile.displayName,
          role,
        })}
      </span>
      <button
        className={styles.signOut}
        type={"button"}
        onClick={() => dispatch(userActions.DELETE_SESSION())}
      >
        {strings.signOut}
      </button>
    </p>
  );
};
