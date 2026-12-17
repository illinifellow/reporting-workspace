"use client";
/**
 * @file Menu: a button that opens a short list of actions in a floating surface.
 *
 * Impersonal: the items, the trigger's accessible name and its hint come from the caller. An
 * item is either a command (pressing it runs `onSelect` and closes the menu) or a choice (a row
 * showing the current value that opens a side surface of options, the active one marked with an
 * accent check), or a hairline between groups. A disabled item stays listed and inert; with a hint, it stays focusable so the
 * hint can say why. The surface hangs below the trigger, flips or shifts to stay on screen, never
 * grows taller than the room left and scrolls with the floating scrollbar.
 *
 * Built on `@floating-ui/react` (placement, click, hover with a safe triangle for the side surface,
 * dismissal, menu roles, focus) and the shared hover hint. A menu inside another menu joins its
 * floating tree, so dismissing the outer one closes the inner one too.
 */
import { themeScopeOf } from "@/components/themescope";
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
import { useHoverHint } from "@/components/hoverHint";
import { usePresence } from "@/components/presence";
import FloatingScrollbar from "@/components/scrollbar";
import styles from "@/components/menu/index.module.scss";

/** Distance between the trigger (or a parent row) and the surface, px. */
const SURFACE_GAP = 4;
/** Room the surface keeps from the viewport's edges, px. */
const VIEWPORT_MARGIN = 8;
/** The surface never gets shorter than this, px, however little room is left. */
const SHORTEST_SURFACE = 120;

/** Colour of an item: neutral, or red for a destructive action. */
export type MenuItemTone = "default" | "danger";

/**
 * The floating surface that holds items; exported for a caller that builds its own popover
 * content in the menu's look. Scrolls with the floating scrollbar.
 *
 * @param props - The attributes of a `div`.
 * @param ref - The surface element (the floating element of a popover).
 * @returns The surface.
 */
export const MenuSurface = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(({ className, children, ...surfaceAttributes }, ref) => {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  return (
    <div
      ref={(element) => {
        surfaceRef.current = element;
        if (typeof ref === "function") ref(element);
        else if (ref) ref.current = element;
      }}
      className={classnames(styles.surface, className)}
      {...surfaceAttributes}
    >
      {children}
      <FloatingScrollbar scrollRef={surfaceRef} axes={"vertical"} />
    </div>
  );
});
MenuSurface.displayName = "MenuSurface";

/** Props of {@link MenuRow}. */
export interface MenuRowProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Glyph in the leading slot. */
  icon?: ReactNode;
  /** Content of the trailing slot: a value, a check, a chevron. */
  trailing?: ReactNode;
  /** Colour of the item; `default` when absent. */
  tone?: MenuItemTone;
  /** Marks the active option. */
  active?: boolean;
}

/**
 * One row of a surface: leading glyph, label (clipped with an ellipsis), trailing slot.
 *
 * @param props - See {@link MenuRowProps}; other props land on the `<button>`.
 * @param ref - The row's `<button>`.
 * @returns The row.
 */
export const MenuRow = forwardRef<HTMLButtonElement, MenuRowProps>(
  (
    {
      icon,
      trailing,
      tone = "default",
      active = false,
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
        styles.row,
        { [styles._active]: active, [styles._danger]: tone === "danger" },
        className,
      )}
      {...buttonAttributes}
    >
      {icon && <span className={styles.rowIcon}>{icon}</span>}
      <span className={styles.rowLabel}>{children}</span>
      {trailing && <span className={styles.rowTrailing}>{trailing}</span>}
    </button>
  ),
);
MenuRow.displayName = "MenuRow";

/** A hairline between groups of items. */
export const MenuDivider = () => (
  <div className={styles.divider} role={"separator"} aria-hidden={true} />
);

/** What every item carries. */
interface MenuItemBase {
  /** Stable key. */
  id: string;
  /** Visible name. */
  label: string;
  /** Leading glyph. */
  icon?: ReactNode;
  /** Colour; `default` when absent. */
  tone?: MenuItemTone;
  /** Inert, but still listed. */
  disabled?: boolean;
  /** Hover explanation (for a disabled item, why). */
  hint?: string;
}

/** An item that runs an action and closes the menu (unless `keepsOpen`). */
export interface MenuActionItem extends MenuItemBase {
  onSelect: () => void;
  /** Leaves the menu open after the action starts, so the row can show it running. */
  keepsOpen?: boolean;
  choice?: undefined;
  divider?: undefined;
}

/** One option of a {@link MenuChoiceItem}. */
export interface MenuChoiceOption {
  label: string;
  disabled?: boolean;
  hint?: string;
}

/** The options of a {@link MenuChoiceItem} and its current value. */
export interface MenuChoice {
  /** Options keyed by value, in display order. */
  options: Record<string, MenuChoiceOption>;
  /** The active value, or `null` when none is. */
  value: string | null;
  /** Called with the picked value when it differs from the current one. */
  onChange: (value: string) => void;
}

/** An item that shows a value and opens a side surface of options (a select folded into a menu). */
export interface MenuChoiceItem extends MenuItemBase {
  choice: MenuChoice;
  onSelect?: undefined;
  divider?: undefined;
}

/** One item of an {@link Menu}. */
/** A hairline between two groups of items. */
export interface MenuDividerItem {
  id: string;
  divider: true;
  choice?: undefined;
  onSelect?: undefined;
}

/** One line of the surface: an action, a choice or a hairline between groups. */
export type MenuItem = MenuActionItem | MenuChoiceItem | MenuDividerItem;

/** What both trigger styles share. */
interface MenuBaseProps {
  /** Items in display order. */
  items: MenuItem[];
  /** Which edge of the trigger the surface aligns to; `end` by default. */
  align?: "start" | "end";
  /** Where the surface hangs off the trigger; overrides `align` (a trigger at a screen edge). */
  placement?: Placement;
  /** Extra class on the trigger. */
  className?: string;
  /** Hint while there are no items (the trigger is inert then); `hint` when absent. */
  emptyHint?: string;
}

/** The default three-dot trigger, which needs a name and a hint. */
interface MenuDefaultTriggerProps extends MenuBaseProps {
  trigger?: undefined;
  ariaLabel: string;
  hint: string;
}

/** A caller-drawn trigger, whose content names itself. */
interface MenuCustomTriggerProps extends MenuBaseProps {
  trigger: ReactNode;
  ariaLabel?: string;
  hint?: string;
}

/** Props of {@link Menu}. */
export type MenuProps = MenuDefaultTriggerProps | MenuCustomTriggerProps;

/**
 * Whether a disabled thing keeps focus to show its hint (disabled with a reason) or is fully inert.
 *
 * @param disabled - The item's flag.
 * @param hint - The item's hint.
 * @returns `true` when the native `disabled` attribute should be set.
 */
const isHardDisabled = (disabled?: boolean, hint?: string) =>
  Boolean(disabled && !hint);

/**
 * A command row.
 *
 * @param props.item - The command.
 * @param props.onDone - Closes the menu after the command runs.
 * @returns The row.
 */
const MenuActionRow = ({
  item: { icon, tone, disabled, hint, label, onSelect, keepsOpen },
  onDone,
}: {
  item: MenuActionItem;
  onDone: () => void;
}) => (
  <MenuRow
    role={"menuitem"}
    icon={icon}
    tone={tone}
    disabled={isHardDisabled(disabled, hint)}
    aria-disabled={disabled || undefined}
    {...useHoverHint(hint)}
    onClick={() => {
      if (disabled) return;
      onSelect();
      if (!keepsOpen) onDone();
    }}
  >
    {label}
  </MenuRow>
);

/**
 * An option row of a choice's side surface.
 *
 * @param props.option - The option.
 * @param props.active - Whether it is the current value.
 * @param props.onPick - Picks it.
 * @returns The row.
 */
const MenuOptionRow = ({
  option: { label, disabled, hint },
  active,
  onPick,
}: {
  option: MenuChoiceOption;
  active: boolean;
  onPick: () => void;
}) => (
  <MenuRow
    role={"menuitemradio"}
    aria-checked={active}
    active={active}
    disabled={isHardDisabled(disabled, hint)}
    aria-disabled={disabled || undefined}
    trailing={
      active ? <LuCheck className={styles.check} aria-hidden={"true"} /> : null
    }
    {...useHoverHint(hint)}
    onClick={() => !disabled && onPick()}
  >
    {label}
  </MenuRow>
);

/**
 * A choice row: shows the current value and opens the options beside it on hover or press.
 *
 * @param props.item - The choice.
 * @param props.onDone - Closes the whole menu once an option is picked.
 * @returns The row and, while open, its side surface.
 */
const MenuChoiceRow = ({
  item,
  onDone,
}: {
  item: MenuChoiceItem;
  onDone: () => void;
}) => {
  const [open, setOpen] = useState(false);
  const nodeId = useFloatingNodeId();
  const enabled = !item.disabled;
  const shown = open && enabled;
  const { refs, elements, floatingStyles, context } = useFloating({
    nodeId,
    open: shown,
    onOpenChange: setOpen,
    placement: "right-start",
    // jsdom lays out nothing, so the auto-update loop only adds noise under test.
    ...(process.env.NODE_ENV === "test"
      ? {}
      : { whileElementsMounted: autoUpdate }),
    middleware: [
      offset(SURFACE_GAP),
      flip({ padding: VIEWPORT_MARGIN }),
      shift({ padding: VIEWPORT_MARGIN }),
    ],
  });
  // The side surface stays mounted while it plays the shared popover exit.
  const presence = usePresence<HTMLDivElement>(shown);
  const surfaceRef = useMergeRefs([refs.setFloating, presence.ref]);
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useHover(context, { enabled, handleClose: safePolygon() }),
    useClick(context, { enabled }),
    useDismiss(context, { bubbles: true }),
    useRole(context, { role: "menu" }),
  ]);
  const hintHandlers = useHoverHint(item.hint);
  const { options, value, onChange } = item.choice;
  const valueLabel = value === null ? undefined : options[value]?.label;
  return (
    <FloatingNode id={nodeId}>
      <MenuRow
        ref={refs.setReference}
        role={"menuitem"}
        aria-haspopup={"menu"}
        aria-expanded={shown}
        icon={item.icon}
        tone={item.tone}
        disabled={isHardDisabled(item.disabled, item.hint)}
        aria-disabled={item.disabled || undefined}
        trailing={
          <>
            {valueLabel && (
              <span className={styles.rowValue}>{valueLabel}</span>
            )}
            <LuChevronRight aria-hidden={"true"} />
          </>
        }
        {...getReferenceProps(hintHandlers)}
      >
        {item.label}
      </MenuRow>
      {presence.mounted && (
        <FloatingPortal>
          <MenuSurface
            ref={surfaceRef}
            data-theme={themeScopeOf(elements.domReference)}
            style={floatingStyles}
            {...presence.exitProps}
            {...getFloatingProps()}
          >
            {Object.entries(options).map(([key, option]) => (
              <MenuOptionRow
                key={key}
                option={option}
                active={key === value}
                onPick={() => {
                  if (key !== value) onChange(key);
                  setOpen(false);
                  onDone();
                }}
              />
            ))}
          </MenuSurface>
        </FloatingPortal>
      )}
    </FloatingNode>
  );
};

/**
 * The menu inside a floating tree: trigger and, while open, the surface.
 *
 * @param props - See {@link MenuProps}.
 * @returns The trigger and its surface.
 */
const MenuNode = ({
  items,
  ariaLabel,
  trigger,
  align = "end",
  placement,
  className,
  hint,
  emptyHint,
}: MenuProps) => {
  const [open, setOpen] = useState(false);
  const empty = !items.some((item) => !item.divider);
  const hintHandlers = useHoverHint(empty ? (emptyHint ?? hint) : hint);
  const nodeId = useFloatingNodeId();
  const { refs, elements, floatingStyles, context } = useFloating({
    nodeId,
    open,
    onOpenChange: setOpen,
    placement: placement ?? (align === "start" ? "bottom-start" : "bottom-end"),
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(SURFACE_GAP),
      flip({
        padding: VIEWPORT_MARGIN,
        fallbackAxisSideDirection: "none",
        crossAxis: false,
      }),
      shift({ padding: VIEWPORT_MARGIN, crossAxis: false }),
      size({
        padding: VIEWPORT_MARGIN,
        apply: ({ availableHeight, elements }) =>
          void (elements.floating.style.maxHeight = `${Math.max(SHORTEST_SURFACE, availableHeight - VIEWPORT_MARGIN)}px`),
      }),
    ],
  });
  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useDismiss(context),
    useRole(context, { role: "menu" }),
  ]);
  const shown = open && !empty;
  // The surface stays mounted while it plays the shared popover exit.
  const presence = usePresence<HTMLDivElement>(shown);
  const surfaceRef = useMergeRefs([refs.setFloating, presence.ref]);
  const close = () => setOpen(false);
  // A press on the trigger or the surface never reaches the row or pane underneath (a card that
  // would open, a header that would start a drag).
  const keepPressHere = {
    onClick: (event: { stopPropagation: () => void }) =>
      event.stopPropagation(),
  };
  return (
    <FloatingNode id={nodeId}>
      <button
        ref={refs.setReference}
        type={"button"}
        className={classnames(styles.menu, className)}
        aria-label={ariaLabel}
        aria-disabled={empty || undefined}
        {...hintHandlers}
        {...(empty ? keepPressHere : getReferenceProps(keepPressHere))}
      >
        {trigger ?? <LuEllipsisVertical />}
      </button>
      {presence.mounted && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <MenuSurface
              ref={surfaceRef}
              data-theme={themeScopeOf(elements.domReference)}
              style={floatingStyles}
              {...presence.exitProps}
              {...getFloatingProps(keepPressHere)}
            >
              {items.map((item) =>
                item.divider ? (
                  <MenuDivider key={item.id} />
                ) : item.choice ? (
                  <MenuChoiceRow key={item.id} item={item} onDone={close} />
                ) : (
                  <MenuActionRow key={item.id} item={item} onDone={close} />
                ),
              )}
            </MenuSurface>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </FloatingNode>
  );
};

/**
 * Renders a menu; opens a floating tree of its own unless it already sits inside one.
 *
 * @param props - See {@link MenuProps}.
 * @returns The trigger and, while open, its surface.
 */
export const Menu = (props: MenuProps) =>
  useFloatingParentNodeId() === null ? (
    <FloatingTree>
      <MenuNode {...props} />
    </FloatingTree>
  ) : (
    <MenuNode {...props} />
  );

export default Menu;
