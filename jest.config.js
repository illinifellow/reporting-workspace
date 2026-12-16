/**
 * Jest configuration of the Reporting Workspace.
 *
 * Built on `next/jest` (SWC transform, `.env` loading). Two projects share it: `client` runs in jsdom
 * (components, modules, store), `server` runs in Node (route layer, database, auth) on an in-memory
 * PGlite database. A server test file lives under `server/` or carries `.server.test.ts`. YAML files
 * are compiled to JSON modules the way webpack's `yaml-loader` serves them. Run with
 * `--maxWorkers=2`.
 */
const nextJest = require("next/jest");

/** Jest-config factory bound to the project root. */
const createJestConfig = nextJest({ dir: "./" });

/** Settings both projects share. */
const sharedConfig = {
  transform: {
    "^.+\\.(yml|yaml)$": "<rootDir>/test/transforms/yamlTransform.cjs",
  },
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/$1",
    "\\.(css|scss)$": "<rootDir>/test/styleMock.cjs",
  },
  testPathIgnorePatterns: ["<rootDir>/.next/", "<rootDir>/node_modules/"],
  moduleFileExtensions: ["ts", "tsx", "js", "mjs", "cjs", "json", "yaml"],
};

/**
 * Builds one project on top of the `next/jest` defaults.
 *
 * @param {string} displayName - Project name shown in the run.
 * @param {string} testEnvironment - `node` or `jsdom`.
 * @param {string[]} testMatch - Globs of the project's test files.
 * @param {string[]} [ignored] - Extra path patterns the project skips.
 * @param {string[]} [setupFiles] - Files run before each test file.
 * @returns {Promise<import("jest").Config>} The resolved project config.
 */
const buildProject = async (
  displayName,
  testEnvironment,
  testMatch,
  ignored = [],
  setupFiles = [],
) => {
  const config = await createJestConfig({
    ...sharedConfig,
    setupFilesAfterEnv: setupFiles,
    displayName,
    testEnvironment,
    testMatch,
    testPathIgnorePatterns: [
      ...sharedConfig.testPathIgnorePatterns,
      ...ignored,
    ],
  })();
  return {
    ...config,
    transform: { ...sharedConfig.transform, ...config.transform },
    // next/jest skips all of node_modules; the avatar library ships ES modules only, so it is
    // compiled like the project's own code (patched after the factory, which would overwrite it).
    transformIgnorePatterns: [
      "/node_modules/(?!(@dicebear)/)",
      ...(config.transformIgnorePatterns ?? []).filter(
        (pattern) => !pattern.startsWith("/node_modules/"),
      ),
    ],
  };
};

module.exports = async () => ({
  projects: [
    await buildProject(
      "server",
      "node",
      ["<rootDir>/server/**/*.test.ts", "<rootDir>/**/*.server.test.ts"],
      [],
      ["<rootDir>/test/serverSetup.ts"],
    ),
    await buildProject(
      "client",
      "jsdom",
      ["<rootDir>/{components,modules,store,pages,config}/**/*.test.{ts,tsx}"],
      ["\\.server\\.test\\.ts$"],
      ["<rootDir>/test/clientSetup.ts"],
    ),
  ],
});
