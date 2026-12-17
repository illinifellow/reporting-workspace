/**
 * @file Playwright configuration of the end-to-end suite (`yarn e2e`).
 *
 * Purpose: prove that a radiologist's ordinary day works end to end, and that a failure anywhere
 * else never blocks the core chain: opening a task (`case.spec`), reading the case (`viewer.spec`),
 * editing and preparing the report (`report.spec`, `history.spec`, `assist.spec`) and signing it
 * (`sign.spec`). Resilience specs impose one degraded condition each (no network in `offline.spec`,
 * no planner in `voicecontrol.spec`, a stand-in instead of the language model everywhere) and
 * require the chain to complete anyway. The tools, voice and exclusive specs cover what sits around
 * the chain. Not covered: the server's own logic beyond what the screen shows, the clinic's side of
 * a delivered report, real speech and real model output, browsers other than Chrome.
 *
 * Data rules: the workspace under test may share its database and file storage with a live
 * server, so every write is real. Tests work only in the cases `e2e.yaml` assigns them
 * (`cases`); every request naming a case under `protectedCases` is aborted by the fixtures;
 * the demo reset, which rewrites every case and every user's settings, runs only with
 * `E2E_RESET=1`.
 *
 * Workers: the ordered runs use one worker (`--workers=1`). Tests of one user share the server's
 * settings, presence and the next-unread order, and a slow machine turns parallel waits into
 * timeouts; one worker makes a failure mean a broken workspace, not a race between tests.
 *
 * Sign-in: the server allows a limited number of sign-ins per address and period. The global setup
 * signs each role in once, from an address of its own, and stores the session as a storage state;
 * every test starts from it (as `defaultRole`), and only `signin.spec` signs in for real.
 *
 * Drives the running workspace (`e2e.yaml` → `baseUrl`, or `E2E_BASE_URL`) in headless Chrome.
 * The global setup waits for the sign-in page and signs every role in once (the demo reset only
 * with `E2E_RESET=1`). Three projects: `parallel` holds the tests that own their case and
 * may run side by side; `voice` runs the voice specs one at a time beside them; `exclusive` holds
 * the tests that change what every test shares (the user's settings, the layout, the demo data) and
 * runs after both, one test at a time. Results of a run land in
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

/** The specs that show the voice pane and speak into it. */
const VOICE_SPECS = /voice(control)?\.spec\.ts$/;

/**
 * The Playwright run: browser settings and base address, then three projects: the parallel specs,
 * the voice specs one at a time, and the exclusive specs alone after both.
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
    permissions: ["microphone", "clipboard-read", "clipboard-write"],
    locale: "en-US",
  },
  projects: [
    {
      name: "parallel",
      testIgnore: [/exclusive/, VOICE_SPECS],
      teardown: "exclusive",
    },
    // The voice pane is one for every browser of the user and its rail button toggles it, so two
    // voice tests side by side close each other's pane: they run one at a time, beside the rest.
    {
      name: "voice",
      testMatch: VOICE_SPECS,
      workers: 1,
      fullyParallel: false,
      teardown: "exclusive",
    },
    // Runs after the parallel project whatever its result (a teardown project has no
    // dependencies to fail), alone and in file order.
    {
      name: "exclusive",
      testMatch: /exclusive\.spec\.ts$/,
      workers: 1,
      fullyParallel: false,
    },
  ],
});
