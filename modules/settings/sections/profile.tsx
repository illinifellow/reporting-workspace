/**
 * Profile: the identity band (the mark, redrawn by pressing it, and the likeness switch), then
 * the name as signed on reports, the handle, the role, and signing out.
 */
import { FieldLine } from "@/components/fieldline";
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import { IdentityBand } from "@/modules/settings/components/identity";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import styles from "@/modules/settings/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/** @returns The Profile section. */
export const ProfileSection = () => {
  const strings = useStrings(resolveSettingsStrings).profile;
  const profile = useAppSelector(selectProfile);
  const role = useAppSelector(selectRole);
  return (
    <>
      <IdentityBand
        strings={{
          redraw: strings.redraw,
          redrawHint: strings.redrawHint,
          likeness: strings.likeness,
        }}
      />
      <FieldLine name={strings.name} explanation={strings.nameDescription}>
        {() => <span className={styles.readout}>{profile?.displayName}</span>}
      </FieldLine>
      <FieldLine name={strings.handle} explanation={""}>
        {() => (
          <span className={`${styles.readout} mono`}>
            <span className={styles.sigil}>@</span>
            {profile?.handle}
          </span>
        )}
      </FieldLine>
      <FieldLine name={strings.role} explanation={strings.roleDescription}>
        {() => <span className={styles.readout}>{role}</span>}
      </FieldLine>
      <FieldLine
        name={strings.signOut}
        explanation={strings.signOutDescription}
      >
        {() => (
          <CommandButton
            id={"profile.signOut"}
            variant={"secondary"}
            size={"small"}
            label={strings.signOut}
          />
        )}
      </FieldLine>
    </>
  );
};

export default ProfileSection;
