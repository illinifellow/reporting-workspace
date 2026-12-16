/**
 * @file Packaging helper: bakes the URL a packaged shell opens into `electron/target.json`.
 *
 * Run before `electron-builder`. With `WORKSPACE_APP_URL` set it writes `{ url, buildId }` (the short
 * commit being packaged, shown in the About panel); without it, it removes a stale `target.json` so
 * the shell opens its default stand. One build per URL:
 *
 *   WORKSPACE_APP_URL=https://r.illinifellow.com yarn build:desktop
 *
 * Dependencies: Node `fs`, `path`, `child_process`.
 */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const targetPath = path.join(__dirname, "target.json");
const url = process.env.WORKSPACE_APP_URL;

/**
 * The short commit being packaged.
 *
 * @returns {string} The hash, or "" outside a git checkout.
 */
const readBuildId = () => {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};

if (url) {
  const buildId = readBuildId();
  fs.writeFileSync(
    targetPath,
    `${JSON.stringify({ url, ...(buildId ? { buildId } : {}) }, null, 2)}\n`,
  );
  console.log(`[set-target] target.json -> ${url}`);
} else {
  if (fs.existsSync(targetPath)) fs.rmSync(targetPath);
  console.log(
    "[set-target] no WORKSPACE_APP_URL; the shell opens its default stand",
  );
}
