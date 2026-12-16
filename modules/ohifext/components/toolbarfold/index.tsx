/**
 * The fold of OHIF's toolbar (`uiType` registered by the extension, `index.ts`): a three-dot menu
 * at the end of a toolbar section holding the buttons the row has no width for, the way the
 * workspace's own toolbars fold (`components/foldbar`).
 *
 * The row never shrinks a button: it lays its buttons out on one visible line and wraps the rest
 * onto a hidden one (`look.scss`), so the last buttons leave first and the first one, "Add key
 * image", stays. This button only measures which buttons wrapped and lists them; a pick runs the
 * button's own interaction, and a folded group (a split button) lists its tools as a side sheet.
 * It is drawn only while something is folded. Impersonal: its name and hint arrive as props.
 */
import { useSystem, useToolbar } from "@ohif/core";
import { Icons } from "@ohif/ui-next";
import { useLayoutEffect, useRef, useState } from "react";
import ActionMenu, { type MenuEntry } from "@/components/actionmenu";
import styles from "@/modules/ohifext/components/toolbarfold/index.module.scss";

/** Sub-pixel slack, px, so a rounded top is not read as a wrap. */
const EDGE_TOLERANCE = 0.5;

/** Props OHIF's toolbar passes, plus the button definition's own. */
export interface ToolbarFoldProps {
  id: string;
  /**
   * The toolbar section this fold ends. Not `buttonSection`: OHIF reads that prop as a nested
   * section to evaluate, and this one holds the fold itself.
   */
  foldSection: string;
  /** Accessible name of the menu. */
  label: string;
  /** Hint on hover. */
  tooltip: string;
}

/** What the fold reads of a button's props. */
interface ButtonLook {
  label?: string;
  tooltip?: string;
  icon?: string;
  disabled?: boolean;
  isActive?: boolean;
  buttonSection?: string;
}

/**
 * @param row - The toolbar row.
 * @param anchor - The fold's own element, left out.
 * @returns Indices of the row's entries laid out below its visible line.
 */
const wrappedIndices = (row: HTMLElement, anchor: HTMLElement) => {
  const bottom = row.getBoundingClientRect().bottom - EDGE_TOLERANCE;
  return [...row.children].flatMap((wrapper, index) => {
    const box = wrapper.firstElementChild;
    if (!box || wrapper.contains(anchor)) return [];
    return box.getBoundingClientRect().top >= bottom ? [index] : [];
  });
};

/**
 * @param props - {@link ToolbarFoldProps}.
 * @returns The menu of folded buttons, or an empty anchor while nothing is folded.
 */
export const ToolbarFold = ({
  foldSection,
  label,
  tooltip,
}: ToolbarFoldProps) => {
  const { servicesManager } = useSystem();
  const { toolbarService } = servicesManager.services;
  const { toolbarButtons, onInteraction } = useToolbar({
    buttonSection: foldSection,
  });
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [folded, setFolded] = useState<string[]>([]);
  const order = toolbarButtons.map((button: { id: string }) => button.id);
  const orderKey = order.join(" ");
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const row = anchor?.parentElement?.parentElement;
    if (!anchor || !row) return;
    const measure = () => {
      const next = wrappedIndices(row, anchor).map((index) => order[index]);
      setFolded((current) =>
        current.join(" ") === next.join(" ") ? current : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
    // `order` is read through its key: a new array with the same ids is the same row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderKey, folded.length]);
  const look = (id: string): ButtonLook => toolbarService.getButtonProps(id);
  const run = (itemId: string) => onInteraction({ itemId });
  const entries: MenuEntry[] = folded.map((id) => {
    const button = look(id);
    const icon = button.icon ? (
      <Icons.ByName name={button.icon} className={styles.glyph} />
    ) : undefined;
    const name = button.label ?? button.tooltip ?? id;
    if (!button.buttonSection)
      return {
        id,
        label: name,
        icon,
        disabled: button.disabled,
        onSelect: () => run(id),
      };
    const tools = toolbarService
      .getButtonSection(button.buttonSection)
      .map(({ id: toolId }: { id: string }) => toolId);
    const options = Object.fromEntries(
      tools.map((toolId: string) => {
        const tool = look(toolId);
        return [
          toolId,
          {
            label: tool.label ?? tool.tooltip ?? toolId,
            disabled: tool.disabled,
          },
        ];
      }),
    );
    return {
      id,
      label: name,
      icon,
      choice: {
        options,
        value: tools.find((toolId: string) => look(toolId).isActive) ?? null,
        onChange: run,
      },
    };
  });
  return (
    <span
      ref={anchorRef}
      className={styles.fold}
      data-toolbar-fold={folded.length > 0}
    >
      {entries.length ? (
        <ActionMenu entries={entries} ariaLabel={label} hint={tooltip} />
      ) : null}
    </span>
  );
};
