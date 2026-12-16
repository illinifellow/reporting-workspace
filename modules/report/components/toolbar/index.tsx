/**
 * The report's formatting toolbar: groups of command buttons from `config.yaml` → `toolbar`, each
 * lit while its format applies at the selection. Statuses never live here (the strip over the
 * footer and the status bar carry them).
 */
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { Fragment } from "react";
import { CommandButton } from "@/modules/command/commandButton";
import { useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/toolbar/index.module.scss";
import { REPORT_CONFIG } from "@/modules/report/config";
import { resolveReportStrings } from "@/modules/report/strings";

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
};

/**
 * @param props.editor - The editor, or `null` while it starts.
 * @returns The toolbar.
 */
export const ReportToolbar = ({ editor }: { editor: Editor | null }) => {
  const strings = useStrings(resolveReportStrings);
  const active =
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
  return (
    <div
      className={styles.toolbar}
      role={"toolbar"}
      aria-label={strings.toolbarLabel}
      onMouseDown={(event) => event.preventDefault()}
    >
      {REPORT_CONFIG.toolbar.map((group, index) => (
        <Fragment key={group.join()}>
          {index ? (
            <span className={styles.divider} aria-hidden={"true"} />
          ) : null}
          {group.map((id) => (
            <CommandButton
              key={id}
              id={id}
              size={"small"}
              active={active[id]}
            />
          ))}
        </Fragment>
      ))}
    </div>
  );
};

export default ReportToolbar;
