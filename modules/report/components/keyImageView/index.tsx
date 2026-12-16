/**
 * The node view of a key image in the report: the frame at its natural size (never wider than the
 * text column, never upscaled, cropped or distorted), its caption below, a drag handle and a remove
 * button beside it.
 *
 * The image comes from `report.data.keyImageUrls[id]`: the local object URL right after a capture,
 * the stored file's URL after a reload. The caption is the node's editable content.
 */
import classnames from "classnames";
import {
  NodeViewContent,
  NodeViewWrapper,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { LuGripVertical, LuX } from "react-icons/lu";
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
  deleteNode,
}: ReactNodeViewProps) => {
  const strings = useStrings(resolveReportStrings);
  const id = String(node.attrs.id);
  const url = useAppSelector((state) => state.report.data.keyImageUrls[id]);
  const editable = editor.isEditable;
  return (
    <NodeViewWrapper
      as={"figure"}
      className={classnames(styles.keyImage, { [styles._selected]: selected })}
      data-key-image={id}
    >
      <div className={styles.frame}>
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
        {editable ? (
          <div className={styles.actions} contentEditable={false}>
            <button
              type={"button"}
              className={styles.handle}
              data-drag-handle={""}
              draggable={true}
              title={strings.keyImage.move}
              aria-label={strings.keyImage.move}
            >
              <LuGripVertical aria-hidden={"true"} />
            </button>
            <button
              type={"button"}
              className={styles.remove}
              title={strings.keyImage.remove}
              aria-label={strings.keyImage.remove}
              onClick={() => deleteNode()}
            >
              <LuX aria-hidden={"true"} />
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
