"use client";
/**
 * @file ActionMenu: a button that opens a short list of actions in a floating sheet.
 *
 * Impersonal: the entries, the trigger's accessible name and its hint come from the caller. An
 * entry is either a command (pressing it runs `onSelect` and closes the menu) or a choice (a row
 * showing the current value that opens a side sheet of options, the chosen one marked with an
 * accent check), or a hairline between groups. A disabled entry stays listed and inert; with a hint, it stays focusable so the
 * hint can say why. The sheet hangs below the trigger, flips or shifts to stay on screen, never
 * grows taller than the room left and scrolls with the floating scrollbar.
 *
 * Built on `@floating-ui/react` (placement, click, hover with a safe triangle for the side sheet,
 * dismissal, menu roles, focus) and the shared hover hint. A menu inside another menu joins its
 * floating tree, so dismissing the outer one closes the inner one too.
 */
import {
  FloatingFocusManager,
  FloatingNode,
  FloatingPortal,
  FloatingTree,
  autoUpdate,
  flip,
  offset,
  safePolygon,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useFloatingNodeId,
  useFloatingParentNodeId,
  useHover,
  useInteractions,
  useMergeRefs,
  useRole,
  type Placement,
} from "@floating-ui/react";
import classnames from "classnames";
import {
  forwardRef,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { LuCheck, LuChevronRight, LuEllipsisVertical } from "react-icons/lu";
import Button from "@/components/button";
import { useDwellHint } from "@/components/dwellhint";
import { usePresence } from "@/components/presence";
import FloatingScrollbar from "@/components/scrollbar";
import styles from "@/components/actionmenu/index.module.scss";

/** Distance between the trigger (or a parent row) and the sheet, px. */
const SHEET_GAP = 4;
/** Room the sheet keeps from the viewport's edges, px. */
const VIEWPORT_MARGIN = 8;
/** The sheet never gets shorter than this, px, however little room is left. */
const SHORTEST_SHEET = 120;

/** Colour of an entry: neutral, or red for a destructive action. */
export type EntryTone = "default" | "danger";

/**
 * The floating sheet that holds entries; exported for a caller that builds its own popover
 * content in the menu's look. Scrolls with the floating scrollbar.
 *
 * @param props - The attributes of a `div`.
 * @param ref - The sheet element (the floating element of a popover).
 * @returns The sheet.
 */
export const MenuSheet = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(({ className, children, ...sheetAttributes }, ref) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  return (
    <div
      ref={(element) => {
        sheetRef.current = element;
        if (typeof ref === "function") ref(element);
        else if (ref) ref.current = element;
      }}
      className={classnames(styles.sheet, className)}
      {...sheetAttributes}
    >
      {children}
      <FloatingScrollbar scrollRef={sheetRef} axes={"vertical"} />
    </div>
  );
});
MenuSheet.displayName = "MenuSheet";

/** Props of {@link MenuEntryButton}. */
export interface MenuEntryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Glyph in the leading slot. */
  icon?: ReactNode;
  /** Content of the trailing slot: a value, a check, a chevron. */
  trailing?: ReactNode;
  /** Colour of the entry; `default` when absent. */
  tone?: EntryTone;
  /** Marks the chosen option. */
  chosen?: boolean;
}

/**
 * One row of a sheet: leading glyph, label (clipped with an ellipsis), trailing slot.
 *
 * @param props - See {@link MenuEntryButtonProps}; other props land on the `<button>`.
 * @param ref - The row's `<button>`.
 * @returns The row.
 */
export const MenuEntryButton = forwardRef<
  HTMLButtonElement,
  MenuEntryButtonProps
>(
  (
    {
      icon,
      trailing,
      tone = "default",
      chosen = false,
      className,
      children,
      type = "button",
      ...buttonAttributes
    },
    ref,
  ) => (
    <button
      ref={ref}
      type={type}
      className={classnames(
        styles.entry,
        { [styles._chosen]: chosen, [styles._danger]: tone === "danger" },
        className,
      )}
      {...buttonAttributes}
    >
      {icon && <span className={styles.glyph}>{icon}</span>}
      <span className={styles.label}>{children}</span>
      {trailing && <span className={styles.trailing}>{trailing}</span>}
    </button>
  ),
);
MenuEntryButton.displayName = "MenuEntryButton";

/** A hairline between groups of entries. */
export const MenuRule = () => (
  <div className={styles.rule} role={"separator"} aria-hidden={true} />
);

/** What every entry carries. */
interface EntryCommon {
  /** Stable key. */
  id: string;
  /** Visible name. */
  label: string;
  /** Leading glyph. */
  icon?: ReactNode;
  /** Colour; `default` when absent. */
  tone?: EntryTone;
  /** Inert, but still listed. */
  disabled?: boolean;
  /** Hover explanation (for a disabled entry, why). */
  hint?: string;
}

/** An entry that runs an action and closes the menu (unless `keepsOpen`). */
export interface CommandEntry extends EntryCommon {
  onSelect: () => void;
  /** Leaves the menu open after the action starts, so the row can show it running. */
  keepsOpen?: boolean;
  choice?: undefined;
  rule?: undefined;
}

/** One option of a {@link ChoiceEntry}. */
export interface ChoiceOption {
  label: string;
  disabled?: boolean;
  hint?: string;
}

/** The options of a {@link ChoiceEntry} and its current value. */
export interface EntryChoice {
  /** Options keyed by value, in display order. */
  options: Record<string, ChoiceOption>;
  /** The chosen value, or `null` when none is. */
  value: string | null;
  /** Called with the picked value when it differs from the current one. */
  onChange: (value: string) => void;
}

/** An entry that shows a value and opens a side sheet of options (a select folded into a menu). */
export interface ChoiceEntry extends EntryCommon {
  choice: EntryChoice;
  onSelect?: undefined;
  rule?: undefined;
}

/** One entry of an {@link ActionMenu}. */
/** A hairline between two groups of entries. */
export interface RuleEntry {
  id: string;
  rule: true;
  choice?: undefined;
  onSelect?: undefined;
}

/** One line of the sheet: an action, a choice or a hairline between groups. */
export type MenuEntry = CommandEntry | ChoiceEntry | RuleEntry;

/** What both trigger styles share. */
interface ActionMenuCommon {
  /** Entries in display order. */
  entries: MenuEntry[];
  /** Which edge of the trigger the sheet aligns to; `end` by default. */
  align?: "start" | "end";
  /** Where the sheet hangs off the trigger; overrides `align` (a trigger at a screen edge). */
  placement?: Placement;
  /** Look of the trigger (`data-variant` of the button); `icon` by default. */
  triggerVariant?: string;
  /** Extra class on the trigger. */
  className?: string;
  /** Hint while there are no entries (the trigger is inert then); `hint` when absent. */
  emptyHint?: string;
}

/** The default three-dot trigger, which needs a name and a hint. */
interface DotsTriggerProps extends ActionMenuCommon {
  trigger?: undefined;
  ariaLabel: string;
  hint: string;
}

/** A caller-drawn trigger, whose content names itself. */
interface DrawnTriggerProps extends ActionMenuCommon {
  trigger: ReactNode;
  ariaLabel?: string;
  hint?: string;
}

/** Props of {@link ActionMenu}. */
export type ActionMenuProps = DotsTriggerProps | DrawnTriggerProps;

/**
 * Whether a disabled thing keeps focus to show its hint (disabled with a reason) or is fully inert.
 *
 * @param disabled - The entry's flag.
 * @param hint - The entry's hint.
 * @returns `true` when the native `disabled` attribute should be set.
 */
const isHardDisabled = (disabled?: boolean, hint?: string) =>
  Boolean(disabled && !hint);

/**
 * A command row.
 *
 * @param props.entry - The command.
 * @param props.onDone - Closes the menu after the command runs.
 * @returns The row.
 */
const CommandRow = ({
  entry: { icon, tone, disabled, hint, label, onSelect, keepsOpen },
  onDone,
}: {
  entry: CommandEntry;
  onDone: () => void;
}) => (
  <MenuEntryButton
    role={"menuitem"}
    icon={icon}
    tone={tone}
    disabled={isHardDisabled(disabled, hint)}
    aria-disabled={disabled || undefined}
    {...useDwellHint(hint)}
    onClick={() => {
      if (disabled) return;
      onSelect();
      if (!keepsOpen) onDone();
    }}
  >
    {label}
  </MenuEntryButton>
);

/**
 * An option row of a choice's side sheet.
 *
 * @param props.option - The option.
 * @param props.chosen - Whether it is the current value.
 * @param props.onPick - Picks it.
 * @returns The row.
 */
const OptionRow = ({
  option: { label, disabled, hint },
  chosen,
  onPick,
}: {
  option: ChoiceOption;
  chosen: boolean;
  onPick: () => void;
}) => (
  <MenuEntryButton
    role={"menuitemradio"}
    aria-checked={chosen}
    chosen={chosen}
    disabled={isHardDisabled(disabled, hint)}
    aria-disabled={disabled || undefined}
    trailing={
      chosen ? <LuCheck className={styles.tick} aria-hidden={"true"} /> : null
    }
    {...useDwellHint(hint)}
    onClick={() => !disabled && onPick()}
  >
    {label}
  </MenuEntryButton>
);

/**
 * A choice row: shows the current value and opens the options beside it on hover or press.
 *
 * @param props.entry - The choice.
 * @param props.onDone - Closes the whole menu once an option is picked.
 * @returns The row and, while open, its side sheet.
 */
const ChoiceRow = ({
  entry,
  onDone,
}: {
  entry: ChoiceEntry;
  onDone: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const nodeId = useFloatingNodeId();
  const enabled = !entry.disabled;
  const shown = open && enabled;
  const { refs, floatingStyles, context } = useFloating({
    nodeId,
    open: shown,
    onOpenChange: setOpen,
    placement: "right-start",
    // jsdom lays out nothing, so the auto-update loop only adds noise under test.
    ...(process.env.NODE_ENV === "test"
      ? {}
      : { whileElementsMounted: autoUpdate }),
    middleware: [
      offset(SHEET_GAP),
      flip({ padding: VIEWPORT_MARGIN }),
      shift({ padding: VIEWPORT_MARGIN }),
    ],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useHover(context, { enabled, handleClose: safePolygon() }),
    useClick(context, { enabled }),
    useDismiss(context, { bubbles: true }),
    useRole(context, { role: "menu" }),
  ]);
  const presence = usePresence<HTMLDivElement>(shown);
  const sheetRef = useMergeRefs([refs.setFloating, presence.ref]);
  const hintHandlers = useDwellHint(entry.hint);
  const { options, value, onChange } = entry.choice;
  const valueLabel = value === null ? undefined : options[value]?.label;
  return (
    <FloatingNode id={nodeId}>
      <MenuEntryButton
        ref={refs.setReference}
        role={"menuitem"}
        aria-haspopup={"menu"}
        aria-expanded={shown}
        icon={entry.icon}
        tone={entry.tone}
        disabled={isHardDisabled(entry.disabled, entry.hint)}
        aria-disabled={entry.disabled || undefined}
        trailing={
          <>
            {valueLabel && <span className={styles.value}>{valueLabel}</span>}
            <LuChevronRight aria-hidden={"true"} />
          </>
        }
        {...getReferenceProps(hintHandlers)}
      >
        {entry.label}
      </MenuEntryButton>
      {presence.mounted && (
        <FloatingPortal>
          <MenuSheet
            ref={sheetRef}
            style={floatingStyles}
            {...getFloatingProps()}
            {...presence.exitProps}
          >
            {Object.entries(options).map(([key, option]) => (
              <OptionRow
                key={key}
                option={option}
                chosen={key === value}
                onPick={() => {
                  if (key !== value) onChange(key);
                  setOpen(false);
                  onDone();
                }}
              />
            ))}
          </MenuSheet>
        </FloatingPortal>
      )}
    </FloatingNode>
  );
};

/**
 * The menu inside a floating tree: trigger and, while open, the sheet.
 *
 * @param props - See {@link ActionMenuProps}.
 * @returns The trigger and its sheet.
 */
const ActionMenuInTree = ({
  entries,
  ariaLabel,
  trigger,
  align = "end",
  placement,
  triggerVariant = "icon",
  className,
  hint,
  emptyHint,
}: ActionMenuProps) => {
  const [open, setOpen] = useState(false);
  const empty = !entries.some((entry) => !entry.rule);
  const hintHandlers = useDwellHint(empty ? (emptyHint ?? hint) : hint);
  const nodeId = useFloatingNodeId();
  const { refs, floatingStyles, context } = useFloating({
    nodeId,
    open,
    onOpenChange: setOpen,
    placement: placement ?? (align === "start" ? "bottom-start" : "bottom-end"),
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(SHEET_GAP),
      flip({
        padding: VIEWPORT_MARGIN,
        fallbackAxisSideDirection: "none",
        crossAxis: false,
      }),
      shift({ padding: VIEWPORT_MARGIN, crossAxis: false }),
      size({
        padding: VIEWPORT_MARGIN,
        apply: ({ availableHeight, elements }) =>
          void (elements.floating.style.maxHeight = `${Math.max(SHORTEST_SHEET, availableHeight - VIEWPORT_MARGIN)}px`),
      }),
    ],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context, { role: "menu" }),
  ]);
  const presence = usePresence<HTMLDivElement>(open && !empty);
  const sheetRef = useMergeRefs([refs.setFloating, presence.ref]);
  const close = () => setOpen(false);
  // A press on the trigger or the sheet never reaches the row or pane underneath (a card that
  // would open, a header that would start a drag).
  const keepPressHere = {
    onClick: (event: { stopPropagation: () => void }) =>
      event.stopPropagation(),
  };
  return (
    <FloatingNode id={nodeId}>
      <Button
        ref={refs.setReference}
        variant={triggerVariant}
        size={"small"}
        Icon={trigger ? undefined : LuEllipsisVertical}
        active={open}
        className={classnames(styles.trigger, className)}
        aria-label={ariaLabel}
        aria-disabled={empty || undefined}
        {...hintHandlers}
        {...(empty ? keepPressHere : getReferenceProps(keepPressHere))}
      >
        {trigger}
      </Button>
      {presence.mounted && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <MenuSheet
              ref={sheetRef}
              style={floatingStyles}
              {...getFloatingProps(keepPressHere)}
              {...presence.exitProps}
            >
              {entries.map((entry) =>
                entry.rule ? (
                  <MenuRule key={entry.id} />
                ) : entry.choice ? (
                  <ChoiceRow key={entry.id} entry={entry} onDone={close} />
                ) : (
                  <CommandRow key={entry.id} entry={entry} onDone={close} />
                ),
              )}
            </MenuSheet>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </FloatingNode>
  );
};

/**
 * Renders a menu; opens a floating tree of its own unless it already sits inside one.
 *
 * @param props - See {@link ActionMenuProps}.
 * @returns The trigger and, while open, its sheet.
 */
export const ActionMenu = (props: ActionMenuProps) =>
  useFloatingParentNodeId() === null ? (
    <FloatingTree>
      <ActionMenuInTree {...props} />
    </FloatingTree>
  ) : (
    <ActionMenuInTree {...props} />
  );

export default ActionMenu;
