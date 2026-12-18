/**
 * @file Playwright configuration of the end-to-end suite (`yarn e2e`).
 *
 * Purpose: prove the radiologist's core chain end to end, and that a break anywhere else never
 * blocks it: open a task (`case.spec`: worklist to case), read the case (`viewer.spec`: patient,
 * priors, images), edit and prepare the report (`report.spec`, `history.spec`, `assist.spec`:
 * typing, versions, the AI helpers, `keyimage.spec`: key images) and sign it (`sign.spec`).
 * `offline.spec` and `resilience.spec` are the resilience checks: they take the network, the AI
 * helpers or the viewer's images away and require the chain to complete anyway, and the language
 * model is replaced by deterministic stand-ins everywhere. Nothing else is tested here: voice is
 * covered by its own unit tests and the phrase corpus, and statistics, the palette, settings, the
 * dock layout, sign-in refusals and the demo reset are outside this suite. Not covered: the server's
 * own logic beyond what the screen shows, the clinic's side of a delivered report, real model
 * output, browsers other than Chrome.
 *
 * Data rules: the workspace under test may share its database and file storage with a live
 * server, so every write is real. Tests work only in the cases `e2e.yaml` assigns them
 * (`cases`); every request naming a case under `protectedCases` is aborted by the fixtures;
 * a test never resets the demo data.
 *
 * Workers: the ordered runs use one worker (`--workers=1`). Tests of one user share the server's
 * settings, presence and the next-unread order, and a slow machine turns parallel waits into
 * timeouts; one worker makes a failure mean a broken workspace, not a race between tests.
 *
 * Sign-in: the server allows a limited number of sign-ins per address and period. The global setup
 * signs each role in once, from an address of its own, and stores the session as a storage state;
 * every test starts from it (as `defaultRole`).
 *
 * Drives the running workspace (`e2e.yaml` → `baseUrl`, or `E2E_BASE_URL`) in headless Chrome.
 * The global setup waits for the sign-in page and signs every role in once. One project, `parallel`,
 * holds the tests; each owns its case, so they may run side by side. Results of a run land in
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

/**
 * The Playwright run: browser settings and base address, then the one project of parallel specs.
 */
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
    permissions: ["clipboard-read", "clipboard-write"],
    locale: "en-US",
  },
  projects: [{ name: "parallel" }],
});
