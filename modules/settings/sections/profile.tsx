/**
 * Profile: the reader's name as signed on reports, the portrait (with "Draw again"), handle,
 * role, and signing out.
 */
import { LuRefreshCw } from "react-icons/lu";
import Button from "@/components/button";
import { SettingRow } from "@/components/settingRow";
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import { usePreference } from "@/modules/settings/usePreference";
import { UserAvatar } from "@/modules/user/avatar";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import styles from "@/modules/settings/index.module.scss";
import { useAppSelector } from "@/store/hooks";

/**
 * A new random portrait seed.
 *
 * @returns A short random string.
 */
export const newAvatarSeed = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);

/** @returns The Profile section. */
export const ProfileSection = () => {
  const strings = useStrings(resolveSettingsStrings).profile;
  const profile = useAppSelector(selectProfile);
  const role = useAppSelector(selectRole);
  const [, setSeed] = usePreference("profile", "avatarSeed");
  return (
    <>
      <SettingRow
        label={strings.portrait}
        description={strings.portraitDescription}
      >
        {() => (
          <span className={styles.identity}>
            <UserAvatar className={styles.identityMark} />
            <Button
              variant={"secondary"}
              size={"small"}
              Icon={LuRefreshCw}
              onClick={() => setSeed(newAvatarSeed())}
            >
              {strings.redraw}
            </Button>
          </span>
        )}
      </SettingRow>
      <SettingRow label={strings.name} description={strings.nameDescription}>
        {() => <span className={styles.readout}>{profile?.displayName}</span>}
      </SettingRow>
      <SettingRow label={strings.handle} description={""}>
        {() => (
          <span className={`${styles.readout} mono`}>@{profile?.handle}</span>
        )}
      </SettingRow>
      <SettingRow label={strings.role} description={strings.roleDescription}>
        {() => <span className={styles.readout}>{role}</span>}
      </SettingRow>
      <SettingRow
        label={strings.signOut}
        description={strings.signOutDescription}
      >
        {() => (
          <CommandButton
            id={"profile.signOut"}
            variant={"secondary"}
            size={"small"}
            label={strings.signOut}
          />
        )}
      </SettingRow>
    </>
  );
};

export default ProfileSection;
