/**
 * The report's formatting toolbar: groups of command buttons from `config.yaml` → `toolbar`, each
 * lit while its format applies at the selection. It is a folding bar: a group the pane cannot hold
 * moves, whole, into the three-dot menu in its `foldRank` order, and a pinned group stays at every
 * width. A read-only report keeps only the pinned groups (the History and Checks panels and the
 * report's own theme). Statuses never live here (the strip over the footer and the status bar
 * carry them).
 */
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import FoldingBar, { type BarControl } from "@/components/foldbar";
import { CommandButton } from "@/modules/command/commandButton";
import { useCommandViews } from "@/modules/command/useCommand";
import { useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/toolbar/index.module.scss";
import { isDiffShown } from "@/modules/report/editor/diff";
import { REPORT_CONFIG } from "@/modules/report/config";
import { resolveReportStrings } from "@/modules/report/strings";
import { resolveCommandStrings } from "@/modules/command/strings";
import { selectReportPanel } from "@/modules/report/selectors";
import { useAppSelector } from "@/store/hooks";

/** Why an editing button of a read-only report is off when its command itself is not blocked. */
const READ_ONLY_REASON = "reportReadOnly";
/** Every command id of the toolbar, in display order. */
const TOOLBAR_COMMANDS = REPORT_CONFIG.toolbar.flatMap(
  ({ commands }) => commands,
);

/** What lights each toggle button. */
const ACTIVE_RULES: Readonly<Record<string, (editor: Editor) => boolean>> = {
  "report.heading.section": (editor) =>
    editor.isActive("heading", { level: REPORT_CONFIG.headings.section }),
  "report.heading.subsection": (editor) =>
    editor.isActive("heading", { level: REPORT_CONFIG.headings.subsection }),
  "report.bold": (editor) => editor.isActive("bold"),
  "report.italic": (editor) => editor.isActive("italic"),
  "report.underline": (editor) => editor.isActive("underline"),
  "report.bulletList": (editor) => editor.isActive("bulletList"),
  "report.orderedList": (editor) => editor.isActive("orderedList"),
  "report.diff.toggle": (editor) => isDiffShown(editor.state),
};

/** The panel buttons, lit while their side panel is open. */
const PANEL_COMMANDS: Readonly<Record<string, string>> = {
  "report.checks.toggle": "checks",
  "report.history": "history",
};

/**
 * @param props.editor - The editor, or `null` while it starts.
 * @param props.formatting - Whether the editing groups work (the report is editable). A read-only
 *   report keeps every group in place, its editing buttons disabled with the reason in their hint;
 *   the pinned groups (diff, checks, history, theme) stay on.
 * @returns The toolbar.
 */
export const ReportToolbar = ({
  editor,
  formatting,
}: {
  editor: Editor | null;
  formatting: boolean;
}) => {
  const strings = useStrings(resolveReportStrings);
  const views = useCommandViews(TOOLBAR_COMMANDS);
  const viewOf = (id: string) => views[TOOLBAR_COMMANDS.indexOf(id)];
  const panel = useAppSelector(selectReportPanel);
  const editorActive =
    useEditorState({
      editor,
      selector: ({ editor: current }) =>
        current
          ? Object.fromEntries(
              Object.entries(ACTIVE_RULES).map(([id, rule]) => [
                id,
                rule(current),
              ]),
            )
          : {},
    }) ?? {};
  const active: Record<string, boolean> = {
    ...editorActive,
    ...Object.fromEntries(
      Object.entries(PANEL_COMMANDS).map(([id, name]) => [id, panel === name]),
    ),
  };
  const commandStrings = useStrings(resolveCommandStrings);
  const controls = REPORT_CONFIG.toolbar.map(
    ({ commands, foldRank, pinned }): BarControl => {
      const id = commands.join();
      const node = (
        <>
          {/* A pinned group stands across the free space, which already parts it. */}
          {!pinned && <span className={styles.divider} aria-hidden={"true"} />}
          {commands.map((command) => (
            <CommandButton
              key={command}
              id={command}
              size={"small"}
              active={active[command]}
              blockedBy={formatting || pinned ? undefined : READ_ONLY_REASON}
            />
          ))}
        </>
      );
      return pinned
        ? { id, node, pinned }
        : {
            id,
            node,
            foldRank: foldRank ?? 0,
            menuEntries: commands.map((command) => {
              const {
                title,
                icon: Icon,
                blocked,
                hint,
                invoke,
              } = viewOf(command);
              const readOnly =
                !formatting && blocked === null
                  ? commandStrings.reasons[READ_ONLY_REASON]
                  : null;
              return {
                id: command,
                label: title,
                icon: Icon && <Icon aria-hidden={"true"} />,
                disabled: blocked !== null || readOnly !== null,
                hint: readOnly ? `${title} — ${readOnly}` : hint,
                onSelect: () => invoke("pointer"),
              };
            }),
          };
    },
  );
  return (
    <FoldingBar
      className={styles.toolbar}
      role={"toolbar"}
      data-pane-toolbar
      aria-label={strings.toolbarLabel}
      menuLabel={strings.toolbarMore}
      menuHint={strings.toolbarMoreHint}
      controls={controls}
      onMouseDown={(event) => event.preventDefault()}
    />
  );
};

export default ReportToolbar;
