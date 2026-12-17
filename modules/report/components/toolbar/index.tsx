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
import { selectReportPanel } from "@/modules/report/selectors";
import { selectPaneThemes } from "@/modules/settings/paneTheme";
import { useAppSelector } from "@/store/hooks";

/** The toolbar of a read-only report: only the pinned groups (the History and Checks panels). */
const READ_ONLY_TOOLBAR = REPORT_CONFIG.toolbar.filter(({ pinned }) => pinned);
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
 * @param props.formatting - Whether the formatting groups show (the report is editable).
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
  const ownTheme = useAppSelector(selectPaneThemes).report !== undefined;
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
    // Lit while the report shows in a theme of its own rather than the app's.
    "report.theme.toggle": ownTheme,
  };
  const controls = (formatting ? REPORT_CONFIG.toolbar : READ_ONLY_TOOLBAR).map(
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
              return {
                id: command,
                label: title,
                icon: Icon && <Icon aria-hidden={"true"} />,
                disabled: blocked !== null,
                hint,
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
