"use client";
/**
 * @file Select: a single-choice control whose options open in a floating sheet under it.
 *
 * Impersonal: options, the accessible name and the hint come from the caller. The closed control
 * wears the field look and is as wide as its longest option, so picking one never changes its
 * width. The sheet is the action menu's sheet with its rows; the arrow keys walk the options
 * (skipping disabled ones, wrapping at the ends), typing jumps to a matching label, Enter or Space
 * picks, Escape or a press outside closes. A disabled select stays in place, dimmed, and its hint
 * says why. With `shrinkable` the control may narrow inside a folding bar, down to its glyph and
 * caret, before the bar folds it into the menu ({@link selectChoiceEntry} builds that menu row).
 *
 * Built on `@floating-ui/react` (placement, list navigation, typeahead, dismissal, listbox role).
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
  shift,
  useClick,
  useDismiss,
  useFloating,
  useFloatingNodeId,
  useFloatingParentNodeId,
  useInteractions,
  useListNavigation,
  useMergeRefs,
  useRole,
  useTypeahead,
} from "@floating-ui/react";
import classnames from "classnames";
import {
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type SVGProps,
} from "react";
import { LuChevronDown } from "react-icons/lu";
import { MenuRow, MenuSurface, type MenuChoiceItem } from "@/components/menu";
import { useHoverHint } from "@/components/hoverHint";
import { usePresence } from "@/components/presence";
import styles from "@/components/select/index.module.scss";

/** Distance between the control and its sheet, px. */
const SHEET_GAP = 4;
/** Room the sheet keeps from the viewport's edges, px. */
const VIEWPORT_MARGIN = 8;

/** One option. */
export interface SelectOption {
  /** The value reported to `onChange`. */
  value: string;
  /** Visible name. */
  label: string;
  /** Listed but not pickable. */
  disabled?: boolean;
  /** Hover explanation of the option (for a disabled one, why). */
  hint?: string;
  /** Text colour of the option and, once chosen, of the value (a colour token). */
  color?: string;
}

/** Props of {@link Select}. */
export interface SelectProps {
  /** The chosen value, or `null` (and an unknown value) for none: the placeholder shows. */
  value: string | null;
  /** Options in display order. */
  options: readonly SelectOption[];
  /** Called with the picked value when it differs from the current one. */
  onChange: (value: string) => void;
  /** Accessible name. */
  label: string;
  /** Shown while nothing is chosen; empty by default. */
  placeholder?: string;
  /** Inert, dimmed, in place. */
  disabled?: boolean;
  /** Hover explanation (for a disabled select, why). */
  title?: string;
  /** Id of an element describing the control. */
  describedById?: string;
  /** Extra class on the control. */
  className?: string;
  /** Leading glyph. */
  Icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** May narrow inside a folding bar before it folds. */
  shrinkable?: boolean;
}

/**
 * The select inside a floating tree.
 *
 * @param props - See {@link SelectProps}.
 * @returns The control and, while open, its sheet.
 */
const SelectInTree = ({
  value,
  options,
  onChange,
  label,
  placeholder = "",
  disabled = false,
  title,
  describedById,
  className,
  Icon,
  shrinkable = false,
}: SelectProps) => {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const chosen = options.findIndex((option) => option.value === value);
  const chosenIndex = chosen < 0 ? null : chosen;
  const rowsRef = useRef<Array<HTMLElement | null>>([]);
  const labelsRef = useRef<Array<string | null>>([]);
  labelsRef.current = options.map((option) => option.label);
  const typingRef = useRef(false);
  const nodeId = useFloatingNodeId();
  const { refs, elements, floatingStyles, context } = useFloating({
    nodeId,
    open,
    onOpenChange: setOpen,
    placement: "bottom-start",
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
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions(
    [
      useClick(context, { enabled: !disabled }),
      useDismiss(context, { outsidePressEvent: "mousedown" }),
      useRole(context, { role: "select" }),
      useListNavigation(context, {
        listRef: rowsRef,
        activeIndex: highlighted,
        selectedIndex: chosenIndex,
        onNavigate: setHighlighted,
        disabledIndices: options.flatMap((option, index) =>
          option.disabled ? [index] : [],
        ),
        loop: true,
      }),
      useTypeahead(context, {
        listRef: labelsRef,
        activeIndex: highlighted,
        selectedIndex: chosenIndex,
        onMatch: setHighlighted,
        onTypingChange: (typing) => void (typingRef.current = typing),
        enabled: open,
      }),
    ],
  );
  const hintHandlers = useHoverHint(title);
  const pick = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    setOpen(false);
    setHighlighted(null);
  };
  /** Enter, or Space outside a typeahead run, picks the highlighted option. */
  const pickByKey = (index: number) => (event: KeyboardEvent) => {
    if (event.key !== "Enter" && (event.key !== " " || typingRef.current))
      return;
    event.preventDefault();
    pick(index);
  };
  /** The colour hook of an option, or nothing. */
  const colourOf = (option?: SelectOption) =>
    option?.color
      ? ({ "--selectOptionColor": option.color } as CSSProperties)
      : undefined;
  const chosenOption = chosenIndex === null ? undefined : options[chosenIndex];
  const presence = usePresence<HTMLDivElement>(open);
  const sheetRef = useMergeRefs([refs.setFloating, presence.ref]);
  return (
    <FloatingNode id={nodeId}>
      <button
        {...getReferenceProps({
          ...hintHandlers,
          ref: refs.setReference,
          type: "button",
          disabled,
          className: classnames(styles.select, className, {
            [styles._open]: open,
            [styles._chosen]: chosenOption,
            [styles._shrinkable]: shrinkable,
          }),
          "aria-label": label,
          "aria-describedby": describedById,
        })}
        data-shrinkable={shrinkable || undefined}
      >
        {Icon && <Icon className={styles.glyph} aria-hidden={"true"} />}
        <span className={styles.face}>
          <span className={styles.shown}>
            <span className={styles.shownText} style={colourOf(chosenOption)}>
              {chosenOption?.label ?? placeholder}
            </span>
          </span>
          {/* Every label, unseen and stacked, so the control is as wide as its longest option. */}
          <span className={styles.measure} aria-hidden={"true"}>
            {placeholder && <span>{placeholder}</span>}
            {options.map((option) => (
              <span key={option.value}>{option.label}</span>
            ))}
          </span>
        </span>
        <LuChevronDown className={styles.caret} aria-hidden={"true"} />
      </button>
      {presence.mounted && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <MenuSurface
              ref={sheetRef}
              data-theme={themeScopeOf(elements.domReference)}
              {...presence.exitProps}
              {...getFloatingProps({
                className: styles.sheet,
                style: floatingStyles,
              })}
            >
              {options.map((option, index) => (
                <OptionButton
                  key={option.value}
                  option={option}
                  chosen={chosenIndex === index}
                  highlighted={highlighted === index}
                  rowRef={(row) => void (rowsRef.current[index] = row)}
                  itemProps={getItemProps({
                    active: highlighted === index,
                    selected: chosenIndex === index,
                    tabIndex: highlighted === index ? 0 : -1,
                    onClick: () => pick(index),
                    onKeyDown: pickByKey(index),
                  })}
                  style={colourOf(option)}
                />
              ))}
            </MenuSurface>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </FloatingNode>
  );
};

/**
 * One option row of the sheet; carries its own hover hint.
 *
 * @param props.option - The option.
 * @param props.chosen - Whether it is the current value.
 * @param props.highlighted - Whether the keyboard is on it.
 * @param props.rowRef - Registers the row for list navigation.
 * @param props.itemProps - Floating-ui item props (role, selection, handlers).
 * @param props.style - Its colour hook.
 * @returns The row.
 */
const OptionButton = ({
  option,
  chosen,
  highlighted,
  rowRef,
  itemProps,
  style,
}: {
  option: SelectOption;
  chosen: boolean;
  highlighted: boolean;
  rowRef: (row: HTMLButtonElement | null) => void;
  itemProps: Record<string, unknown>;
  style?: CSSProperties;
}) => (
  <MenuRow
    ref={rowRef}
    active={chosen}
    {...useHoverHint(option.hint)}
    {...itemProps}
    aria-disabled={option.disabled || undefined}
    className={classnames(styles.option, {
      [styles._highlighted]: highlighted,
      [styles._coloured]: !!option.color,
    })}
    style={style}
  >
    {option.label}
  </MenuRow>
);

/**
 * The menu row a select becomes when a folding bar folds it: its name, its current value and a side
 * sheet of the same options.
 *
 * @param select.id - Entry key.
 * @param select.label - The row's name.
 * @param select.icon - Leading glyph.
 * @param select.hint - Hover explanation.
 * @param select.disabled - Inert, still listed.
 * @param select.options - The select's options.
 * @param select.value - Its current value.
 * @param select.onChange - Called with the picked value.
 * @returns The choice entry.
 */
export const selectChoiceEntry = ({
  id,
  label,
  icon,
  hint,
  disabled,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  disabled?: boolean;
  options: readonly SelectOption[];
  value: string | null;
  onChange: (value: string) => void;
}): MenuChoiceItem => ({
  id,
  label,
  icon,
  hint,
  disabled,
  choice: {
    options: Object.fromEntries(
      options.map(({ value: key, label: name, disabled: off, hint: why }) => [
        key,
        { label: name, disabled: off, hint: why },
      ]),
    ),
    value,
    onChange,
  },
});

/**
 * Renders a select; opens a floating tree of its own unless it already sits in one.
 *
 * @param props - See {@link SelectProps}.
 * @returns The control and, while open, its sheet.
 */
export const Select = (props: SelectProps) =>
  useFloatingParentNodeId() === null ? (
    <FloatingTree>
      <SelectInTree {...props} />
    </FloatingTree>
  ) : (
    <SelectInTree {...props} />
  );

export default Select;
