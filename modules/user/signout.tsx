/**
 * @file user/signout — the question asked before the session ends: Sign out or Cancel. Every way to
 * sign out (the user line, the avatar menu, the command palette) asks it through
 * `user/ASK_SIGN_OUT`; only the confirmation ends the session. Mounted once per window.
 */
import { LuLogOut } from "react-icons/lu";
import Confirm from "@/components/confirm";
import { defineStrings, useStrings } from "@/modules/i18n";
import { userActions } from "@/modules/user/reducer";
import rawStrings from "@/modules/user/strings.yaml";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Strings of the sign-out question. */
interface SignOutStrings {
  signOutTitle: string;
  signOutLead: string;
  signOutCancel: string;
  signOutConfirm: string;
}

const resolveSignOutStrings = defineStrings<SignOutStrings>(
  rawStrings,
  "modules/user/strings.yaml",
);

/** @returns The question, open while `user.ui.signOutAsked`. */
export const SignOutConfirm = () => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSignOutStrings);
  const open = useAppSelector((state) => state.user.ui.signOutAsked);
  return (
    <Confirm
      open={open}
      onCancel={() => dispatch(userActions.SIGN_OUT_DECLINED())}
      onConfirm={() => dispatch(userActions.DELETE_SESSION())}
      title={strings.signOutTitle}
      lead={strings.signOutLead}
      cancelLabel={strings.signOutCancel}
      confirmLabel={strings.signOutConfirm}
      confirmIcon={LuLogOut}
    />
  );
};

export default SignOutConfirm;
