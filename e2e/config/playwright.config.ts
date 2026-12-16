/**
 * @file Playwright configuration of the end-to-end suite (`yarn e2e`).
 *
 * Drives the running workspace (`e2e.yaml` → `baseUrl`, or `E2E_BASE_URL`) in headless Chrome. The
 * global setup waits for the sign-in page, signs every role in once and resets the demo data, so
 * every run starts from the seed. Two projects: `parallel` holds the tests that own their case and
 * may run side by side; the `exclusive-*` projects hold the tests that change what every test shares (the user's
 * settings, the layout, the demo data), one spec at a time after it. Results of a run land in
 * `e2e-results/<run stamp>/`: the HTML report, a trace and screenshot of every failure, and
 * `summary.md` with every test's result, steps, console errors and failed requests.
 */
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import {
  BASE_URL,
  E2E_CONFIG,
  RUN_DIR,
  storageStatePath,
  workerCount,
} from "@/e2e/config";

const { timeouts } = E2E_CONFIG;

/** Specs under `specs/exclusive/`, in the order they run: each alone, after the one before. */
const EXCLUSIVE_SPECS = ["worklist", "settings", "dock", "demo"];

/**
 * One project per exclusive spec, chained by dependencies, so each runs after the parallel tests
 * and after the previous exclusive spec, with no other test beside it.
 *
 * @returns The chained projects.
 */
const exclusiveProjects = () =>
  EXCLUSIVE_SPECS.map((name, index) => ({
    name: `exclusive-${name}`,
    testMatch: new RegExp(`exclusive/${name}\\.spec\\.ts$`),
    dependencies: [
      index ? `exclusive-${EXCLUSIVE_SPECS[index - 1]}` : "parallel",
    ],
    fullyParallel: false,
  }));

export default defineConfig({
  testDir: path.join(__dirname, "..", "specs"),
  outputDir: path.join(RUN_DIR, "artifacts"),
  globalSetup: path.join(__dirname, "..", "support", "globalSetup.ts"),
  timeout: timeouts.test,
  expect: { timeout: timeouts.expect },
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  workers: workerCount(),
  reporter: [
    ["list"],
    ["html", { outputFolder: path.join(RUN_DIR, "report"), open: "never" }],
    [path.join(__dirname, "..", "support", "summary.ts")],
  ],
  use: {
    ...devices["Desktop Chrome"],
    channel: E2E_CONFIG.channel,
    headless: true,
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    viewport: E2E_CONFIG.viewport,
    storageState: storageStatePath(E2E_CONFIG.defaultRole),
    actionTimeout: timeouts.action,
    navigationTimeout: timeouts.navigation,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { args: E2E_CONFIG.chromeArgs },
    permissions: ["microphone", "clipboard-read", "clipboard-write"],
    locale: "en-US",
  },
  projects: [
    { name: "parallel", testIgnore: /exclusive\// },
    ...exclusiveProjects(),
  ],
});
