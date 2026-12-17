/**
 * @file The sign-in cover over the workspace while the session has to be renewed.
 *
 * Raised by `modules/reauth` when a request met a lapsed session. It shows the sign-in card of
 * `modules/login` over the blurred workspace with a line saying the work is kept; the application
 * root is made `inert` while it stands, so neither the pointer nor the keyboard reaches the
 * workspace. A successful sign-in drops the cover in every window and the refused requests go out
 * again.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { shallowEqual } from "react-redux";
import { defineStrings, useStrings } from "@/modules/i18n";
import { Login } from "@/modules/login";
import {
  completeSessionRenewal,
  isSessionRenewalPending,
  subscribeSessionRenewal,
} from "@/modules/reauth";
import rawStrings from "@/modules/reauth/strings.yaml";
import styles from "@/modules/reauth/index.module.scss";
import {
  readRememberedPerson,
  rememberPerson,
} from "@/modules/user/lastPerson";
import type { LoginUser } from "@/modules/login";
import { selectSignInPerson } from "@/modules/user/mark";
import { useAppSelector } from "@/store/hooks";

const resolveReauthStrings = defineStrings<{ notice: string }>(
  rawStrings,
  "modules/reauth/strings.yaml",
);

/** Next.js mounts the application here; the whole of it goes inert under the cover. */
const APP_ROOT_ID = "__next";

/** @returns The cover, or `null` while no renewal is pending. */
export const ReauthCover = () => {
  const shown = useSyncExternalStore(
    subscribeSessionRenewal,
    isSessionRenewalPending,
    () => false,
  );
  const person = useAppSelector(selectSignInPerson, shallowEqual);
  const strings = useStrings(resolveReauthStrings);
  // The person is kept across loads, so the cover still says whose session it renews when the
  // session lapsed before the profile could be read.
  const [remembered, setRemembered] = useState<LoginUser | undefined>();
  useEffect(() => {
    if (person) void rememberPerson(person);
  }, [person]);
  // Read when the cover rises, while the store knows no person (the profile was never read).
  useEffect(() => {
    if (!shown || person) return undefined;
    let current = true;
    void readRememberedPerson().then((stored) => {
      if (current) setRemembered(stored);
    });
    return () => {
      current = false;
    };
  }, [shown, person]);
  useEffect(() => {
    const root = document.getElementById(APP_ROOT_ID);
    if (!shown || !root) return undefined;
    root.inert = true;
    return () => {
      root.inert = false;
    };
  }, [shown]);
  if (!shown) return null;
  return createPortal(
    <div className={styles.reauth} role={"alertdialog"} aria-live={"assertive"}>
      <Login
        notice={strings.notice}
        grounded={false}
        onSignedIn={completeSessionRenewal}
        user={person ?? remembered}
      />
    </div>,
    document.body,
  );
};

export default ReauthCover;
