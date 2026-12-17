/**
 * The report editor: TipTap over the report document schema, with the key image node, the
 * Latin-only filter, the length limits with their character counter, the changes against the version
 * the report was opened on (toggled from the toolbar), text highlights and the drop zone for frames
 * dragged from a viewer.
 *
 * One editor per open case and load (`loadId`, raised by a reload): it starts from the unsaved local
 * text when there is one, else from the loaded version. Mounting it asks for the case's
 * single-editor lock (`report/EDITOR_MOUNTED`); resting the pointer on a phrase a check marked
 * explains its remark in a note under the pointer, a click opens the remark in the Checks panel. Every change of the document goes to the store (`report/CHANGED`), where the
 * autosave picks it up. The editor tells the store whether a caret was placed (key images go
 * there), why "Set as caption" is unavailable for the current selection, and when a key image left
 * the document (a toast offers Undo).
 */
import classnames from "classnames";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { FieldArea } from "@/components/field/area";
import { writeTextToClipboard } from "@/modules/clipboard";
import { plainTextOf } from "@/modules/report/merge";
import Scroller from "@/components/scroller";
import { commandActions } from "@/modules/command/reducer";
import { formatUiString, useStrings } from "@/modules/i18n";
import { keyImageActions } from "@/modules/keyimage/reducer";
import { uuidv7 } from "@/modules/keyimage/uuid";
import {
  HighlightExplainer,
  useHighlightHover,
} from "@/modules/report/components/explainer";
import { CHECK_HIGHLIGHTS } from "@/modules/report/checkKinds";
import { KeyImageView } from "@/modules/report/components/keyImageView";
import styles from "@/modules/report/components/editor/index.module.scss";
import { ReportToolbar } from "@/modules/report/components/toolbar";
import {
  registerEditor,
  unregisterEditor,
} from "@/modules/report/editor/bridge";
import { Bionic } from "@/modules/report/editor/bionic";
import { Diff } from "@/modules/report/editor/diff";
import { DropZone } from "@/modules/report/editor/dropZone";
import { Highlights } from "@/modules/report/editor/highlights";
import { Caption, KeyImage } from "@/modules/report/editor/keyImageNode";
import {
  captionBlockOf,
  keyImageIdsOf,
} from "@/modules/report/editor/keyImageRules";
import { LatinFilter } from "@/modules/report/editor/latinFilter";
import { TextLimit, textLengthOf } from "@/modules/report/editor/textLimit";
import { noticesActions } from "@/modules/notices/reducer";
import { reportActions } from "@/modules/report/reducer";
import { DOCUMENT_CONFIG, type DocumentNode } from "@/modules/report/schema";
import { selectReportEditable } from "@/modules/report/selectors";
import { resolveReportStrings } from "@/modules/report/strings";
import { usePreference } from "@/modules/settings/usePreference";
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";

/** Props of {@link ReportEditor}. */
export interface ReportEditorProps {
  caseId: string;
  /** The document the editor starts from. */
  initialDocument: DocumentNode;
}

/**
 * @param props - {@link ReportEditorProps}.
 * @returns The toolbar and the editable document.
 */
export const ReportEditor = ({
  caseId,
  initialDocument,
}: ReportEditorProps) => {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const strings = useStrings(resolveReportStrings);
  const editable = useAppSelector(selectReportEditable);
  const [bionic] = usePreference("display", "bionicReading");
  const captionBlock = useRef<string | null>(null);
  const [textLength, setTextLength] = useState(0);
  const highlightHover = useHighlightHover();
  // A click on a phrase a check marked opens its card in the Checks panel (the note gives way).
  const openCheck = (event: MouseEvent<HTMLDivElement>) => {
    const marked = (event.target as HTMLElement).closest("[data-highlight-id]");
    const id = marked?.getAttribute("data-highlight-id");
    const kind = marked?.getAttribute("data-highlight");
    if (id && CHECK_HIGHLIGHTS.some((check) => check === kind)) {
      highlightHover.handlers.onPointerLeave();
      dispatch(reportActions.FOCUS_CHECK(id));
    }
  };
  const stringsRef = useRef(strings);
  stringsRef.current = strings;
  const editor = useEditor(
    {
      immediatelyRender: false,
      shouldRerenderOnTransaction: false,
      editable: selectReportEditable(store.getState()),
      content: initialDocument,
      editorProps: {
        attributes: {
          class: styles.document,
          "aria-label": stringsRef.current.editorLabel,
          spellcheck: "true",
        },
      },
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
        LatinFilter.configure({
          onReject: () => {
            if (store.getState().report.ui.latinHintShown) return;
            dispatch(reportActions.LATIN_REJECTED());
            dispatch(
              reportActions.SET_STRIP({ key: "latinOnly", tone: "default" }),
            );
          },
        }),
        TextLimit.configure({
          onReject: (reason) =>
            dispatch(
              reportActions.SET_STRIP({
                key: reason === "text" ? "textLimit" : "captionLimit",
                tone: "default",
                params: {
                  limit:
                    reason === "text"
                      ? DOCUMENT_CONFIG.limits.maxTextLength
                      : DOCUMENT_CONFIG.limits.maxCaptionLength,
                },
              }),
            ),
        }),
        Diff.configure({
          addedClassName: styles.diffAdded,
          removedClassName: styles.diffRemoved,
          addedImageClassName: styles.diffImageAdded,
          removedImageClassName: styles.diffImageRemoved,
          imageUrlOf: (id) => store.getState().report.data.keyImageUrls[id],
        }),
        Highlights.configure({
          classNames: {
            added: styles.added,
            fixable: styles.fixable,
            warning: styles.warning,
            dictated: styles.dictated,
          },
        }),
        Bionic.configure({ className: styles.bionicHead }),
        DropZone.configure({
          indicatorClassName: styles.dropIndicator,
          canDrop: () => selectReportEditable(store.getState()),
          createRequestId: () => uuidv7(),
          onDropFrame: (requestId, pos, viewport) =>
            dispatch(
              keyImageActions.CAPTURE_ASKED({
                requestId,
                target: { kind: "drop", pos },
                ...(viewport ? { viewport } : {}),
              }),
            ),
        }),
      ],
      onCreate: ({ editor: created }) => {
        setTextLength(textLengthOf(created.state.doc));
        // Changes are measured against the version the case was opened on, which a reload keeps.
        const { diffBaseline, savedDocument } = store.getState().report.data;
        created.commands.setDiffBaseline(
          diffBaseline ?? savedDocument ?? initialDocument,
        );
      },
      onUpdate: ({ editor: updated }) => {
        setTextLength(textLengthOf(updated.state.doc));
        dispatch(
          reportActions.CHANGED({
            caseId,
            document: updated.getJSON() as DocumentNode,
          }),
        );
      },
      onFocus: () => dispatch(reportActions.FOCUS_CHANGED(true)),
      onBlur: () => dispatch(reportActions.FOCUS_CHANGED(false)),
      onSelectionUpdate: ({ editor: updated }) => {
        const block = captionBlockOf(updated.state);
        if (block === captionBlock.current) return;
        captionBlock.current = block;
        dispatch(reportActions.CAPTION_BLOCK_CHANGED(block));
      },
      onTransaction: ({ editor: updated, transaction }) => {
        if (!transaction.docChanged || transaction.getMeta("history$")) return;
        const before = new Set(keyImageIdsOf(transaction.before));
        if (!before.size) return;
        const after = new Set(keyImageIdsOf(updated.state.doc));
        const removed = [...before].filter((id) => !after.has(id));
        // A move deletes and reinserts in one transaction: the id is still there.
        if (removed.length) announceRemoval(dispatch, stringsRef.current);
      },
    },
    [caseId],
  );
  useEffect(() => {
    if (!editor) return;
    registerEditor(editor, caseId);
    dispatch(reportActions.EDITOR_MOUNTED({ caseId }));
    return () => {
      unregisterEditor(editor);
      dispatch(reportActions.EDITOR_UNMOUNTED({ caseId }));
    };
  }, [editor, caseId, dispatch]);
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.isEditable !== editable)
      editor.setEditable(editable, false);
  }, [editor, editable]);
  return (
    <div
      className={styles.editor}
      data-editable={editable}
      data-bionic={bionic}
    >
      <ReportToolbar editor={editor} formatting={editable} />
      <FieldArea
        className={styles.area}
        fill={true}
        readOnly={!editable}
        counter={{
          count: textLength,
          limit: DOCUMENT_CONFIG.limits.maxTextLength,
          label: formatUiString(strings.counterLabel, {
            count: textLength,
            limit: DOCUMENT_CONFIG.limits.maxTextLength,
          }),
        }}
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
            className={classnames(styles.scroller, controlClassName)}
            onClick={openCheck}
            {...highlightHover.handlers}
            casts
          >
            <EditorContent editor={editor} />
          </Scroller>
        )}
      </FieldArea>
      <HighlightExplainer hovered={highlightHover.hovered} />
    </div>
  );
};

/**
 * Posts the "Key image removed" notice with Undo, which runs the report's undo command.
 *
 * @param dispatch - Store dispatch.
 * @param strings - Report copy.
 */
const announceRemoval = (
  dispatch: ReturnType<typeof useAppDispatch>,
  strings: ReturnType<typeof resolveReportStrings>,
): void => {
  dispatch(
    noticesActions.SHOW({
      kind: "neutral",
      message: strings.toasts.keyImageRemoved,
      button: {
        label: strings.toasts.undo,
        action: commandActions.INVOKE({ id: "report.undo", source: "pointer" }),
      },
    }),
  );
};

export default ReportEditor;
