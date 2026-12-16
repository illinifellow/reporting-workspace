/**
 * EMBEDDING (Reporting Workspace): upstream generates this file at build time from
 * pluginConfig.json. Embedded, the host passes extension and mode objects to the App directly;
 * appInit records them here (registerBundledPlugins) so a later load by name (a mode's extension
 * dependencies) finds the same object. A name nothing registered means a plugin the host did not
 * bundle.
 */
const extensions = [];
const modes = [];
const bundledById = new Map();

function registerBundledPlugins(plugins) {
  plugins.forEach(plugin => {
    if (plugin && typeof plugin === 'object' && plugin.id) {
      bundledById.set(plugin.id, plugin);
    }
  });
}

async function loadModule(module) {
  if (typeof module !== 'string') {
    return module;
  }
  if (bundledById.has(module)) {
    return bundledById.get(module);
  }
  throw new Error(`OHIF plugin "${module}" is not bundled with the embedded viewer`);
}

export default function importItems(modules) {
  return Promise.all(modules.map(loadModule));
}

export { loadModule, modes, extensions, importItems, registerBundledPlugins };
