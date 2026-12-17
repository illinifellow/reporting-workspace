/**
 * A stored version shown read-only in the report area (picked in the History panel), with its
 * difference to the version before: added text tinted, removed text struck through where it was,
 * added key images outlined. The report toolbar stays on top; under it a bar says this is a past
 * version, not the latest, and leads back to the latest.
 *
 * The text takes a caret but no change: a typed, pasted or deleted edit is held
 * (`history/EDIT_ATTEMPTED`) and the reader asked whether to continue from this version (the
 * dialog lives in the report pane). Toolbar actions ask nothing (`modules/history/sagas`).
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef } from "react";
import { LuHistory } from "react-icons/lu";
import Button from "@/components/button";
import Scroller from "@/components/scroller";
import { diffDocuments } from "@/modules/history/diff";
import { historyActions, type HistoryPreview } from "@/modules/history/reducer";
import { formatUiString, useStrings } from "@/modules/i18n";
import editorStyles from "@/modules/report/components/editor/index.module.scss";
import { KeyImageView } from "@/modules/report/components/keyImageView";
import { ReportToolbar } from "@/modules/report/components/toolbar";
import { registerPreviewEditor } from "@/modules/report/editor/bridge";
import { holdEdits } from "@/modules/report/editor/holdEdits";
import { selectReportEditable } from "@/modules/report/selectors";
import styles from "@/modules/report/components/versionPreview/index.module.scss";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import { resolveReportStrings } from "@/modules/report/strings";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatDateTime } from "@/modules/datetime";

/**
 * Builds the extension drawing the difference.
 *
 * @param preview - The version and the one before it.
 * @returns An extension whose plugin decorates the shown document once.
 */
const diffExtension = (preview: HistoryPreview) =>
  Extension.create({
    name: "versionDiff",
    addProseMirrorPlugins() {
      const key = new PluginKey("versionDiff");
      return [
        new Plugin({
          key,
          props: {
            decorations: (state) => {
              const cached = key.getState(state) as DecorationSet | undefined;
              if (cached) return cached;
              return null;
            },
          },
          state: {
            init: (_config, state) => {
              if (!preview.previous) return DecorationSet.empty;
              const diff = diffDocuments(
                state.schema,
                preview.previous,
                preview.document,
              );
              const decorations: Decoration[] = diff.inserted.map((range) =>
                Decoration.inline(range.from, range.to, {
                  class: styles.inserted,
                }),
              );
              for (const removed of diff.deleted)
                decorations.push(
                  Decoration.widget(
                    removed.at,
                    () => {
                      const node = document.createElement("del");
                      node.className = styles.deleted;
                      node.textContent = removed.text;
                      return node;
                    },
                    { side: -1 },
                  ),
                );
              state.doc.descendants((node, pos) => {
                if (
                  node.type.name === "keyImage" &&
                  diff.imagesAdded.includes(node.attrs.id)
                )
                  decorations.push(
                    Decoration.node(pos, pos + node.nodeSize, {
                      class: styles.imageAdded,
                    }),
                  );
              });
              return DecorationSet.create(state.doc, decorations);
            },
            apply: (_transaction, value) => value,
          },
        }),
      ];
    },
  });

/**
 * @param props - The version on view.
 * @param props.preview - The version and the one before it.
 * @returns The read-only version with its difference.
 */
export const VersionPreview = ({ preview }: { preview: HistoryPreview }) => {
  const dispatch = useAppDispatch();
  const strings = useStrings(resolveReportStrings);
  const editable = useAppSelector(selectReportEditable);
  // Read by the plugin at the moment of an edit, so it never holds a stale version.
  const seqRef = useRef(preview.seq);
  seqRef.current = preview.seq;
  const editor = useEditor(
    {
      immediatelyRender: false,
      // Takes a caret and keystrokes (so a first edit can ask), never a change.
      editable,
      content: preview.document,
      editorProps: { attributes: { class: editorStyles.document } },
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          code: false,
          codeBlock: false,
          blockquote: false,
          strike: false,
          horizontalRule: false,
          link: false,
          dropcursor: false,
        }),
        Caption,
        KeyImage.configure({ view: KeyImageView }),
        diffExtension(preview),
        holdEdits((steps, selection) =>
          dispatch(
            historyActions.EDIT_ATTEMPTED({
              seq: seqRef.current,
              steps,
              selection,
            }),
          ),
        ),
      ],
    },
    [preview, editable],
  );
  useEffect(() => {
    if (!editor) return;
    registerPreviewEditor(editor);
    return () => registerPreviewEditor(null);
  }, [editor]);
  const time = formatDateTime(preview.createdAt, "clock");
  return (
    <div className={styles.preview}>
      <ReportToolbar editor={editor} formatting={editable} />
      {/* Also the pane's toolbar anchor: a side panel starts under this bar, never over it. */}
      <div className={styles.bar} role={"status"} data-pane-toolbar>
        <LuHistory className={styles.barIcon} aria-hidden={"true"} />
        <span className={styles.caption}>
          {formatUiString(strings.history.viewing, { time })}
        </span>
        <Button
          variant={"secondary"}
          size={"small"}
          onClick={() => dispatch(historyActions.CLOSE_PREVIEW())}
        >
          {strings.history.back}
        </Button>
      </div>
      {preview.previous ? (
        <p className={styles.legend}>
          <span className={styles.inserted}>{strings.history.added}</span>
          <del className={styles.deleted}>{strings.history.removed}</del>
        </p>
      ) : null}
      {/* The live editor's frame: the same text insets and scroll shadows as the report itself. */}
      <div className={editorStyles.editor}>
        <Scroller className={editorStyles.scroller} casts>
          <EditorContent editor={editor} />
        </Scroller>
      </div>
    </div>
  );
};

export default VersionPreview;
