/**
 * @file Playwright configuration of the end-to-end suite (`yarn e2e`).
 *
 * Two branches, two Playwright projects, run together (`yarn e2e`) or apart (`yarn e2e:core`,
 * `yarn e2e:features`):
 *
 * - `core` (`specs/*.spec.ts`) — the critical chain. It proves the radiologist's ordinary day works
 *   from the first case to the signature, and that a break beside that path never blocks it.
 * - `features` (`specs/features/`) — important features that are not on the critical path: voice
 *   (Control and Dictate), the version history, the report checks, key images, the report PDF. A
 *   failure here is a broken feature, not a blocked day. Its browser hears a recorded clip as its
 *   microphone (`fixtures/voice/phrase.wav` through Chrome's fake capture device).
 *
 * The core chain has six steps; each spec
 * owns a step and opens with the same header (step, what the radiologist does, what must hold,
 * what breaks it; resilience specs name the degraded condition and why the chain still completes).
 *
 * | #   | Step of the chain             | Spec                              |
 * | --- | ----------------------------- | --------------------------------- |
 * | 1   | open the case                 | `case.spec`                       |
 * | 2   | read the images, the priors   | `viewer.spec`                     |
 * | 3   | write the report              | `report.spec`, `history.spec`     |
 * | 4   | add key images                | `keyimage.spec`                   |
 * | 5   | check the report (AI helpers) | `assist.spec`                     |
 * | 6   | sign, go to the next case     | `sign.spec`                       |
 * | 1–6 | the whole chain in one pass   | `journey.spec`                    |
 * | R1  | no network                    | `offline.spec`                    |
 * | R2  | AI helpers or images fail     | `resilience.spec`                 |
 *
 * `journey.spec` walks one ordinary case through steps 1 to 6 in a single test, each step named
 * in the radiologist's words; the numbered specs test each step's edges. The language model is
 * replaced by deterministic stand-ins everywhere (`support/models.ts`), except one real review in
 * `features/checks.spec`, which checks only that it finishes.
 *
 * | Feature    | What must hold                                                      | Spec                     |
 * | ---------- | ------------------------------------------------------------------- | ------------------------ |
 * | Voice      | Control opens a case and the history, Dictate writes at the caret  | `features/voice.spec`    |
 * | History    | each save a version, its change shown, Restore brings it back      | `features/history.spec`  |
 * | Checks     | laterality and review remarks marked in the text, a fix rewrites it | `features/checks.spec`   |
 * | Key images | add, move with Alt+↑, remove, kept after a reload                  | `features/keyimage.spec` |
 * | PDF        | the draft's PDF, the signed one with its Signature ID               | `features/pdf.spec`      |
 *
 * Outside this suite: the voice planner and the recogniser's hearing (their own unit tests and
 * phrase corpus; the voice spec says only phrases the workspace knows without the planner, through
 * a recogniser stand-in), statistics, the palette, settings, the dock layout, sign-in refusals, the
 * demo reset, the server's logic beyond what the screen shows, the clinic's side of a delivered
 * report, the wording of real model output, browsers other than Chrome.
 *
 * Runs only on the owner's word.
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
 * The global setup waits for the sign-in page and signs every role in once. Each test owns its case,
 * so the tests of a project may run side by side. Results of a run land in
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

/** Where the features branch's microphone clip lives. */
const MICROPHONE_CLIP = path.join(
  __dirname,
  "..",
  "fixtures",
  "voice",
  "phrase.wav",
);

/**
 * The Playwright run: browser settings and base address, then the two projects: `core` (the
 * critical chain) and `features` (the features beside it, with a microphone).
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
  projects: [
    { name: "core", testIgnore: "features/**" },
    {
      name: "features",
      testDir: path.join(__dirname, "..", "specs", "features"),
      use: {
        permissions: ["clipboard-read", "clipboard-write", "microphone"],
        launchOptions: {
          args: [
            ...E2E_CONFIG.chromeArgs,
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            `--use-file-for-fake-audio-capture=${MICROPHONE_CLIP}`,
          ],
        },
      },
    },
  ],
});
