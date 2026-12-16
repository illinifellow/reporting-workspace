/**
 * Lets Node scripts (run through `tsx --require`) import `*.yaml` files the way webpack's
 * `yaml-loader` serves them to the application: the parsed value as the module export.
 */
const fs = require("node:fs");
const YAML = require("yaml");

for (const extension of [".yaml", ".yml"])
  require.extensions[extension] = (module, filename) => {
    const value = YAML.parse(fs.readFileSync(filename, "utf8"));
    module.exports = value;
    // Non-enumerable, so strict config schemas see only the file's own keys.
    Object.defineProperty(module.exports, "default", {
      value,
      enumerable: false,
    });
  };
