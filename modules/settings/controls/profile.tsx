/**
 * Profile controls: the identity band (the mark, redrawn by pressing it, and the likeness
 * switch), the name as signed on reports, the handle, the role and signing out.
 */
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import { IdentityBand } from "@/modules/settings/components/identity";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import styles from "@/modules/settings/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/** @returns The identity band. */
export const IdentityControl = () => {
  const strings = useStrings(resolveSettingsStrings).profile;
  return (
    <IdentityBand
      strings={{
        redraw: strings.redraw,
        redrawHint: strings.redrawHint,
        likeness: strings.likeness,
      }}
    />
  );
};

/** @returns The name as signed on reports. */
export const ProfileNameControl = () => {
  const profile = useAppSelector(selectProfile);
  return <span className={styles.readout}>{profile?.displayName}</span>;
};

/** @returns The handle, its sigil muted, in the value face. */
export const ProfileHandleControl = () => {
  const profile = useAppSelector(selectProfile);
  return (
    <span className={`${styles.readout} mono`}>
      <span className={styles.sigil}>@</span>
      {profile?.handle}
    </span>
  );
};

/** @returns The session's role. */
export const ProfileRoleControl = () => {
  const role = useAppSelector(selectRole);
  return <span className={styles.readout}>{role}</span>;
};

/**
 * @param props.label - The row's label, the button's text.
 * @returns The sign-out button.
 */
export const SignOutControl = ({ label }: { label: string }) => (
  <CommandButton
    id={"profile.signOut"}
    variant={"secondary"}
    size={"small"}
    label={label}
  />
);
