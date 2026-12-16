/**
 * Public surface of the key-image contract: actions, types, selectors and the drag MIME type.
 */
export { keyImageActions, keyImageSlice } from "@/modules/keyimage/reducer";
export {
  selectCanInsertKeyImage,
  selectKeyImageInsertBlock,
  selectPendingCaptures,
} from "@/modules/keyimage/selectors";
export {
  KEY_IMAGE_DRAG_MIME,
  type CaptureFailedPayload,
  type CapturedPayload,
  type CaptureRequestedPayload,
  type KeyImageMeta,
  type KeyImagePixels,
  type KeyImagePlane,
  type KeyImageTarget,
  type KeyImageViewportRef,
} from "@/modules/keyimage/types";
