/**
 * One embedded OHIF viewer, client-only (loaded through `index.tsx`).
 *
 * Mounts OHIF's `App` inside a root box of its own with the viewer mode, OHIF's default and
 * Cornerstone extensions, OHIF's segmentation extension (Cornerstone's toolbar evaluates through
 * it), the viewer's data source and the workspace extension (`modules/ohifext`).
 * The root carries the scope class OHIF's page-wide CSS is limited to (so does the body-level box
 * OHIF's popovers portal into, `portal.ts`) and is the only element OHIF's hotkeys listen on; a
 * pointer press inside the viewer focuses it so its keys work. Each instance reserves its
 * `instanceId`, which keys its Cornerstone rendering engine, tool groups and synchronizers. Changing
 * the studies or the instance id starts a fresh OHIF instance; unmounting releases the instance
 * (OHIF's mode exit, then its rendering engine and hotkeys).
 *
 * OHIF renders in a React root of its own inside the viewer's box, as in its standalone app: OHIF is
 * not written for strict mode, whose effect replay in development would start a viewer, tear it down
 * half-loaded and let the torn-down instance save a camera the next one restores.
 */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "@ohif/app-src/App";
import cornerstoneExtension from "@ohif/extension-cornerstone";
import segmentationExtension from "@ohif/extension-cornerstone-dicom-seg";
import defaultExtension from "@ohif/extension-default";
import { ohifExtension } from "@/modules/ohifext";
import {
  buildAppConfig,
  buildInitialEntry,
  claimInstanceId,
  VIEWER_CONFIG,
} from "@/modules/viewer/config";
import { viewerDataExtension } from "@/modules/viewer/dataSource";
import styles from "@/modules/viewer/index.module.scss";
import { createViewerMode } from "@/modules/viewer/mode";
import { ensurePortalContainer } from "@/modules/viewer/portal";
import type { ViewerProps } from "@/modules/viewer/types";

const EXTENSIONS = [
  defaultExtension,
  cornerstoneExtension,
  segmentationExtension,
  viewerDataExtension,
  ohifExtension,
];
const MODES = [createViewerMode(VIEWER_CONFIG.modeRoute)];

const ViewerInstance = ({ studyUids, instanceId, className }: ViewerProps) => {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const studyKey = studyUids.join(",");
  useEffect(() => {
    if (!root) return;
    const releaseInstanceId = claimInstanceId(instanceId);
    ensurePortalContainer(VIEWER_CONFIG.scopeClass);
    const host = document.createElement("div");
    host.className = styles.host;
    root.appendChild(host);
    const ohifRoot = createRoot(host);
    ohifRoot.render(
      <App
        config={buildAppConfig({
          origin: window.location.origin,
          hardwareConcurrency: navigator.hardwareConcurrency,
        })}
        defaultExtensions={EXTENSIONS}
        defaultModes={MODES}
        embedding={{
          instanceId,
          hotkeysTarget: root,
          initialEntries: [buildInitialEntry(studyKey.split(","))],
        }}
      />,
    );
    return () => {
      releaseInstanceId();
      // Unmounting a root while React commits the host tree is not allowed; the next task is.
      setTimeout(() => {
        ohifRoot.unmount();
        host.remove();
      });
    };
  }, [root, instanceId, studyKey]);
  const focusRoot = () => {
    if (root && !root.contains(document.activeElement))
      root.focus({ preventScroll: true });
  };
  return (
    <div
      ref={setRoot}
      className={[styles.viewer, VIEWER_CONFIG.scopeClass, className]
        .filter(Boolean)
        .join(" ")}
      tabIndex={-1}
      onPointerDownCapture={focusRoot}
      data-viewer-instance={instanceId}
    />
  );
};

export default ViewerInstance;
