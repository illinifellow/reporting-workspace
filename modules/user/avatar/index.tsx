/**
 * The signed-in reader's avatar: the DiceBear portrait drawn from the profile's seed (or the
 * seed the reader drew anew in Profile settings), initials while the profile loads.
 */
import { Userpic } from "@/components/userpic";
import { Likeness } from "@/components/userpic/likeness";
import { selectAvatarSeed } from "@/modules/settings/selectors";
import { selectProfile } from "@/modules/user/selectors";
import { useAppSelector } from "@/store/hooks";

/**
 * Initials of a display name.
 *
 * @param name - Display name.
 * @returns Up to two capital letters.
 */
export const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

/**
 * @param props.className - Placement from the caller.
 * @returns The avatar.
 */
export const UserAvatar = ({ className }: { className?: string }) => {
  const profile = useAppSelector(selectProfile);
  const seed = useAppSelector(selectAvatarSeed) ?? profile?.avatarSeed ?? "";
  return (
    <Userpic
      letters={profile ? initialsOf(profile.displayName) : ""}
      seed={seed}
      showLikeness={Boolean(profile)}
      likeness={Likeness}
      className={className}
    />
  );
};

export default UserAvatar;
