/**
 * Public types of the viewer module.
 */

/** Props of `<Viewer />`. */
export interface ViewerProps {
  /** StudyInstanceUIDs the viewer opens, target first; at least one. */
  studyUids: readonly string[];
  /**
   * Id of this viewer instance: letters, digits, `_`, `-`; unique among the viewers mounted at the
   * same time (it keys the instance's Cornerstone registries).
   */
  instanceId: string;
  /** Extra class of the root box, for the host's layout. */
  className?: string;
}
