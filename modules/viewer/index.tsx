/**
 * The viewer module: OHIF Viewer 3.13.19 embedded in the app (`ohif/`, MIT) as one impersonal
 * component.
 *
 * `<Viewer studyUids instanceId />` renders one OHIF instance on the given studies; several can share
 * a page, each with its own instance id. OHIF runs only in the browser, so the component is loaded
 * with `next/dynamic` (`ssr: false`) and its code arrives when the first viewer mounts, through
 * `modules/chunk`, which repeats a failed load and offers a reload after the last one.
 */
import dynamic from "next/dynamic";
import { loadComponentChunk } from "@/modules/chunk";
import type { ViewerProps } from "@/modules/viewer/types";

export type { ViewerProps } from "@/modules/viewer/types";

/** One embedded OHIF viewer; see `ViewerProps`. */
export const Viewer = dynamic<ViewerProps>(
  () => loadComponentChunk(() => import("@/modules/viewer/viewer")),
  { ssr: false },
);
