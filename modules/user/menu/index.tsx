/**
 * @file UserMenu: the reader's avatar as a button that opens the avatar menu.
 *
 * The rows come from `modules/user/menu/config.yaml`; each runs its command through the command path, so a
 * row shows its short label from `strings.yaml` (else the command's own title) and the command's icon, and is inert, with the reason as its hint, while the
 * command cannot run. The caller draws the avatar (the trigger content) and places the menu.
 */
import type { Placement } from "@floating-ui/react";
import type { ReactNode } from "react";
import { ActionMenu, type MenuEntry } from "@/components/actionmenu";
import { Spinner } from "@/components/spinner";
import { useCommandViews } from "@/modules/command/useCommand";
import { defineStrings, useStrings } from "@/modules/i18n";
import { USER_MENU } from "@/modules/user/menu/config";
import rawStrings from "@/modules/user/menu/strings.yaml";

const resolveMenuStrings = defineStrings<Record<string, string>>(
  rawStrings,
  "modules/user/menu/strings.yaml",
);

/** Every command the menu shows, in display order. */
const MENU_COMMAND_IDS = USER_MENU.groups.flatMap(({ rows }) =>
  rows.map((row) => row.command),
);

/**
 * The short label a row names.
 *
 * @param strings - The menu's strings.
 * @param key - The row's `label` key.
 * @returns The label.
 * @throws When the key is missing from `modules/user/menu/strings.yaml`.
 */
const labelOf = (strings: Record<string, string>, key: string): string => {
  const label = strings[key];
  if (!label)
    throw new Error(
      `modules/user/menu/strings.yaml: no label "${key}" named by config.yaml`,
    );
  return label;
};

/** Props of {@link UserMenu}. */
export interface UserMenuProps {
  /** What the trigger shows: the avatar, and the name beside it when there is room. */
  trigger: ReactNode;
  /** Accessible name and hover hint of the trigger. */
  label: string;
  /** Where the sheet hangs off the trigger. */
  placement: Placement;
  /** Class of the trigger button. */
  className?: string;
}

/**
 * @param props - {@link UserMenuProps}.
 * @returns The avatar trigger and, while open, the menu.
 */
export const UserMenu = ({
  trigger,
  label,
  placement,
  className,
}: UserMenuProps) => {
  const views = useCommandViews(MENU_COMMAND_IDS);
  const strings = useStrings(resolveMenuStrings);
  let index = 0;
  const entries: MenuEntry[] = USER_MENU.groups.flatMap(
    ({ rows }, groupIndex) => [
      ...(groupIndex
        ? [{ id: `rule-${groupIndex}`, rule: true as const }]
        : []),
      ...rows.map((row): MenuEntry => {
        const view = views[index++];
        const Icon = view.icon;
        return {
          id: row.command,
          label: row.label ? labelOf(strings, row.label) : view.title,
          icon: view.pending ? (
            <Spinner />
          ) : Icon ? (
            <Icon aria-hidden={"true"} />
          ) : undefined,
          tone: row.tone,
          disabled: view.blocked !== null || view.pending,
          keepsOpen: view.tracksPending,
          hint: view.blocked ? view.hint : undefined,
          onSelect: () => view.invoke("pointer"),
        };
      }),
    ],
  );
  return (
    <ActionMenu
      entries={entries}
      trigger={trigger}
      ariaLabel={label}
      hint={label}
      placement={placement}
      triggerVariant={"plain"}
      className={className}
    />
  );
};
