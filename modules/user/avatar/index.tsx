/**
 * The signed-in reader's mark in the rail and elsewhere: the likeness or the initials disc, as
 * chosen and redrawn in Profile settings; initials (blank) while the profile loads.
 */
import { Userpic } from "@/components/userpic";
import { Likeness } from "@/components/userpic/likeness";
import {
  selectLettersTint,
  selectLikenessSeed,
  selectShowsLikeness,
} from "@/modules/user/mark";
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
 * @returns The reader's mark.
 */
export const UserAvatar = ({ className }: { className?: string }) => {
  const profile = useAppSelector(selectProfile);
  const showsLikeness = useAppSelector(selectShowsLikeness);
  const seed = useAppSelector(selectLikenessSeed);
  const tint = useAppSelector(selectLettersTint);
  return (
    <Userpic
      letters={profile ? initialsOf(profile.displayName) : ""}
      seed={seed}
      tint={tint}
      showLikeness={Boolean(profile) && showsLikeness}
      likeness={Likeness}
      className={className}
    />
  );
};

export default UserAvatar;
