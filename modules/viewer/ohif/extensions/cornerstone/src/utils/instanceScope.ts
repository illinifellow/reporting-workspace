/**
 * EMBEDDING (Reporting Workspace): several OHIF viewers run on one page and share the page-wide
 * Cornerstone registries (rendering engines, tool groups, synchronizers). Every id this extension
 * puts into such a registry carries the viewer instance id, so instances neither collide nor tear
 * down each other's state. The instance id is `appConfig.instanceId`, set on the services manager
 * by `appInit`; a viewer without one uses `ohif`.
 */
import { ToolGroupManager, SynchronizerManager } from '@cornerstonejs/tools';
import { RENDERING_ENGINE_ID } from '../services/ViewportService/constants';

const SEPARATOR = '::';

/** The part of OHIF's services manager the scope reads. */
type ScopedServicesManager = { instanceId?: string } | null | undefined;

/** The viewer instance id of a services manager, `ohif` when none was configured. */
export function getInstanceId(servicesManager: ScopedServicesManager): string {
  return servicesManager?.instanceId || 'ohif';
}

/** Prefix of every registry id owned by the instance. */
export function getInstancePrefix(servicesManager: ScopedServicesManager): string {
  return `${getInstanceId(servicesManager)}${SEPARATOR}`;
}

/** The registry id of `id` for the instance; an id that already carries the prefix is kept. */
export function scopeId(
  servicesManager: ScopedServicesManager,
  id: string | { id?: string }
): string {
  // EMBEDDING: OHIF's viewport cleanup passes whole sync-group configs here; read their id.
  const plain = typeof id === 'string' ? id : id?.id;
  const prefix = getInstancePrefix(servicesManager);
  return !plain || plain.startsWith(prefix) ? (plain ?? '') : `${prefix}${plain}`;
}

/** The plain id OHIF configs use, with the instance prefix removed. */
export function unscopeId(servicesManager: ScopedServicesManager, id: string): string {
  const prefix = getInstancePrefix(servicesManager);
  return id?.startsWith(prefix) ? id.slice(prefix.length) : id;
}

/** True when the registry id belongs to the instance. */
export function ownsId(servicesManager: ScopedServicesManager, id: string): boolean {
  return !!id?.startsWith(getInstancePrefix(servicesManager));
}

/** The rendering engine id of the instance. */
export function getRenderingEngineId(servicesManager: ScopedServicesManager): string {
  return scopeId(servicesManager, RENDERING_ENGINE_ID);
}

/**
 * A view of Cornerstone's `ToolGroupManager` limited to the instance: ids are scoped on the way in,
 * listings and `destroy` cover only the instance's own tool groups.
 */
export function createScopedToolGroupManager(servicesManager: ScopedServicesManager) {
  return {
    scope: (id: string) => scopeId(servicesManager, id),
    unscope: (id: string) => unscopeId(servicesManager, id),
    owns: (id: string) => ownsId(servicesManager, id),
    getToolGroup: (id: string) => ToolGroupManager.getToolGroup(scopeId(servicesManager, id)),
    createToolGroup: (id: string) => ToolGroupManager.createToolGroup(scopeId(servicesManager, id)),
    destroyToolGroup: (id: string) =>
      ToolGroupManager.destroyToolGroup(scopeId(servicesManager, id)),
    getToolGroupForViewport: (viewportId: string, renderingEngineId?: string) =>
      ToolGroupManager.getToolGroupForViewport(
        viewportId,
        renderingEngineId || getRenderingEngineId(servicesManager)
      ),
    getAllToolGroups: () =>
      ToolGroupManager.getAllToolGroups().filter(toolGroup =>
        ownsId(servicesManager, toolGroup.id)
      ),
    destroy: () =>
      ToolGroupManager.getAllToolGroups()
        .filter(toolGroup => ownsId(servicesManager, toolGroup.id))
        .forEach(toolGroup => ToolGroupManager.destroyToolGroup(toolGroup.id)),
  };
}

/**
 * A view of Cornerstone's `SynchronizerManager` limited to the instance, on the same terms as
 * `createScopedToolGroupManager`.
 */
export function createScopedSynchronizerManager(servicesManager: ScopedServicesManager) {
  return {
    getSynchronizer: (id: string) =>
      SynchronizerManager.getSynchronizer(scopeId(servicesManager, id)),
    createSynchronizer: (
      id: string,
      eventName: string,
      eventHandler: Parameters<typeof SynchronizerManager.createSynchronizer>[2],
      options?: Parameters<typeof SynchronizerManager.createSynchronizer>[3]
    ) =>
      SynchronizerManager.createSynchronizer(
        scopeId(servicesManager, id),
        eventName,
        eventHandler,
        options
      ),
    destroySynchronizer: (id: string) =>
      SynchronizerManager.destroySynchronizer(scopeId(servicesManager, id)),
    getAllSynchronizers: () =>
      SynchronizerManager.getAllSynchronizers().filter(synchronizer =>
        ownsId(servicesManager, synchronizer.id)
      ),
    destroy: () =>
      SynchronizerManager.getAllSynchronizers()
        .filter(synchronizer => ownsId(servicesManager, synchronizer.id))
        .forEach(synchronizer => SynchronizerManager.destroySynchronizer(synchronizer.id)),
  };
}
