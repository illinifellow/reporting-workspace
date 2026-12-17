/**
 * The node view of a key image in the report: the frame at its natural size (never wider than the
 * text column, never upscaled, cropped or distorted), its caption below and a remove button just
 * past the picture's top end corner. The button is the frame's sibling, never inside it, so its
 * press removes the image and never starts a move or selects the node.
 *
 * The frame is the block's grip: a press on it, carried by the pointer and released, moves the whole
 * node (image and caption) to the boundary between top-level blocks the report's drop line shows
 * (`followKeyImagePointer` in `editor/dropZone.ts`); the browser's drag and drop is off on it. A
 * read-only report offers no move. The image comes from
 * `report.data.keyImageUrls[id]`: the local object URL right after a capture, the stored file's URL
 * after a reload. The caption is the node's editable content.
 */
import classnames from "classnames";
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { FaXmark } from "react-icons/fa6";
import { useHoverHint } from "@/components/hoverHint";
import { followKeyImagePointer } from "@/modules/report/editor/dropZone";
import { formatUiString, useStrings } from "@/modules/i18n";
import styles from "@/modules/report/components/keyImageView/index.module.scss";
import { resolveReportStrings } from "@/modules/report/strings";
import { useAppSelector } from "@/store/hooks";

/**
 * @param props - TipTap node view props.
 * @returns The figure.
 */
export const KeyImageView = ({
  node,
  selected,
  editor,
  getPos,
  deleteNode,
}: ReactNodeViewProps) => {
  const strings = useStrings(resolveReportStrings);
  const id = String(node.attrs.id);
  const url = useAppSelector((state) => state.report.data.keyImageUrls[id]);
  const editable = editor.isEditable;
  // The app's hover hint (the status bar readout) names what the frame and the button do.
  const moveHint = useHoverHint(editable ? strings.keyImage.move : null);
  const removeHint = useHoverHint(strings.keyImage.remove);
  return (
    <NodeViewWrapper
      as={"figure"}
      className={classnames(styles.keyImage, { [styles._selected]: selected })}
      data-key-image={id}
    >
      <div className={styles.media}>
        <div
          className={styles.frame}
          contentEditable={false}
          draggable={false}
          data-movable={editable || undefined}
          // The image moves by the pointer itself, not the browser's drag and drop (which the
          // viewer's drag layer cancels on drop): press, carry, release on the drop line.
          onPointerDown={(event) => {
            const pos = getPos();
            if (!editable || event.button !== 0 || typeof pos !== "number")
              return;
            event.preventDefault();
            followKeyImagePointer(editor.view, pos, event.nativeEvent);
          }}
          {...moveHint}
        >
          {url ? (
            <img
              className={styles.image}
              src={url}
              alt={formatUiString(strings.keyImage.alt, {
                caption: node.textContent,
              })}
              draggable={false}
              contentEditable={false}
            />
          ) : (
            <div className={styles.missing} contentEditable={false} />
          )}
        </div>
        {editable ? (
          <div className={styles.actions} contentEditable={false}>
            <button
              type={"button"}
              className={styles.remove}
              aria-label={strings.keyImage.remove}
              {...removeHint}
              onClick={() => deleteNode()}
            >
              <FaXmark aria-hidden={"true"} />
            </button>
          </div>
        ) : null}
      </div>
      <NodeViewContent<"figcaption">
        as={"figcaption"}
        className={styles.caption}
        data-placeholder={strings.emptyCaption}
      />
    </NodeViewWrapper>
  );
};

export default KeyImageView;
