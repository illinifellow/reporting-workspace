/**
 * A stored version shown read-only in the report area (picked in the History panel), with its
 * difference to the version before: added text green, removed text red and struck through where it was,
 * added key images outlined. The report toolbar stays on top; the strip over the footer says this
 * is a past version and offers Restore and Back to the latest (`modules/report/stripStack.ts`).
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
import classnames from "classnames";
import { FieldArea } from "@/components/field/area";
import Scroller from "@/components/scroller";
import { writeTextToClipboard } from "@/modules/clipboard";
import { noticesActions } from "@/modules/notices/reducer";
import { plainTextOf } from "@/modules/report/merge";
import type { DocumentNode } from "@/modules/report/schema";
import { diffDocuments } from "@/modules/history/diff";
import { historyActions, type HistoryPreview } from "@/modules/history/reducer";
import { useStrings } from "@/modules/i18n";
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
  return (
    <div className={styles.preview}>
      <ReportToolbar editor={editor} formatting={editable} />
      {/* The live editor's frame and field: the same text insets, gutter and scroll shadows. */}
      <div className={editorStyles.editor}>
        <FieldArea
          className={editorStyles.area}
          fill={true}
          readOnly={!editable}
          copy={{
            text: () =>
              editor ? plainTextOf(editor.getJSON() as DocumentNode) : "",
            writeToClipboard: writeTextToClipboard,
            copyLabel: strings.copyButton,
            copiedLabel: strings.copiedButton,
            onCopyFailed: () =>
              dispatch(
                noticesActions.SHOW({
                  kind: "error",
                  message: strings.toasts.copyFailed,
                }),
              ),
          }}
        >
          {(controlClassName) => (
            <Scroller
              className={classnames(editorStyles.scroller, controlClassName)}
              casts
            >
              <EditorContent editor={editor} />
            </Scroller>
          )}
        </FieldArea>
      </div>
    </div>
  );
};

export default VersionPreview;
