/**
 * Registry of the running OHIF instances of this window.
 *
 * The extension's adapter adds an instance when OHIF enters its mode and removes it when the mode
 * exits (the viewer unmounts); the `viewer` sagas follow the registry through
 * {@link watchInstances}. Holds handles only, no OHIF types.
 */
import type { ViewerInstanceHandle } from "@/modules/ohifext/handle";

/** A registry change. */
export type InstanceChange =
  | { kind: "added"; handle: ViewerInstanceHandle }
  | { kind: "removed"; instanceId: string };

const handles = new Map<string, ViewerInstanceHandle>();
const watchers = new Set<(change: InstanceChange) => void>();

/**
 * Adds an instance.
 *
 * @param handle - The instance's handle; a handle with the id of a listed one replaces it.
 * @returns Removes this handle (does nothing once another handle took its id).
 */
export const registerInstance = (
  handle: ViewerInstanceHandle,
): (() => void) => {
  if (handles.has(handle.instanceId))
    watchers.forEach((watch) =>
      watch({ kind: "removed", instanceId: handle.instanceId }),
    );
  handles.set(handle.instanceId, handle);
  watchers.forEach((watch) => watch({ kind: "added", handle }));
  return () => {
    if (handles.get(handle.instanceId) !== handle) return;
    handles.delete(handle.instanceId);
    watchers.forEach((watch) =>
      watch({ kind: "removed", instanceId: handle.instanceId }),
    );
  };
};

/**
 * Finds an instance.
 *
 * @param instanceId - Viewer instance id.
 * @returns Its handle, or `undefined` when no such viewer runs.
 */
export const findInstance = (
  instanceId: string,
): ViewerInstanceHandle | undefined => handles.get(instanceId);

/**
 * Follows the registry.
 *
 * @param watch - Receives an `added` change for every instance already running, then every change.
 * @returns Stops following.
 */
export const watchInstances = (
  watch: (change: InstanceChange) => void,
): (() => void) => {
  watchers.add(watch);
  handles.forEach((handle) => watch({ kind: "added", handle }));
  return () => {
    watchers.delete(watch);
  };
};
