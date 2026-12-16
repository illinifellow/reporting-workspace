/// <reference types="@testing-library/jest-dom" />
/**
 * Ambient module declarations of the Reporting Workspace.
 *
 * YAML files (configs, strings) are imported as parsed values (webpack `yaml-loader`, the jest YAML
 * transform, the script loader in `scripts/yamlRequire.cjs`). Their shape is unknown to TypeScript on
 * purpose: every loader validates it with a zod schema and fails loudly on a mismatch.
 */
declare module "*.yaml" {
  const value: unknown;
  export default value;
}

declare module "*.module.scss" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}
