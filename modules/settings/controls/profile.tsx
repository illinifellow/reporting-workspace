/**
 * Profile controls: the identity band (the mark, redrawn by pressing it, and the likeness
 * switch), the name as signed on reports, the handle, the professional title, the organization
 * (read-only) and the role.
 */
import { useEffect, useState } from "react";
import Input from "@/components/input";
import { useStrings } from "@/modules/i18n";
import { IdentityBand } from "@/modules/settings/components/identity";
import { resolveSettingsStrings } from "@/modules/settings/strings";
import type { SettingsControlProps } from "@/modules/settings/controls/types";
import { userActions } from "@/modules/user/reducer";
import { selectProfile, selectRole } from "@/modules/user/selectors";
import styles from "@/modules/settings/index.module.scss";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** What the title field accepts while typing; the server checks the same set (`TITLE_SCHEMA`). */
const TITLE_PATTERN = "[A-Za-z0-9 .,'()&/-]*";

/** Longest title the server stores. */
const TITLE_MAX_LENGTH = 40;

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

/**
 * The professional title signed after the name on reports. Edited in place and stored on Enter or
 * when the field loses focus, only when it changed; an emptied field clears the title.
 *
 * @param props - The row's label (accessible name), description id and inert reason.
 * @returns The title field.
 */
export const ProfileTitleControl = ({
  label,
  describedById,
  disabledReason,
}: SettingsControlProps) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveSettingsStrings).profile;
  const stored = useAppSelector(selectProfile)?.title ?? "";
  const [draft, setDraft] = useState(stored);
  useEffect(() => setDraft(stored), [stored]);
  const commit = () => {
    const title = draft.trim();
    if (title === stored) return setDraft(stored);
    dispatch(userActions.PATCH_PROFILE({ title }));
  };
  return (
    <Input
      value={draft}
      placeholder={strings.titlePlaceholder}
      clearInputAriaLabel={strings.titleClear}
      aria-label={label}
      aria-describedby={describedById}
      maxLength={TITLE_MAX_LENGTH}
      allowedPattern={TITLE_PATTERN}
      disabled={Boolean(disabledReason)}
      data-hint={disabledReason}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
};

/** @returns The organization's name as plain text: nobody changes it from the workspace. */
export const ProfileOrganizationControl = () => {
  const profile = useAppSelector(selectProfile);
  return <span className={styles.readout}>{profile?.organization?.name}</span>;
};

/** @returns The session's role. */
export const ProfileRoleControl = () => {
  const role = useAppSelector(selectRole);
  return <span className={styles.readout}>{role}</span>;
};
