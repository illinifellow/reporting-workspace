/**
 * @file Global setup of the end-to-end suite: runs once before any test.
 *
 * 0. Deletes result folders beyond the newest `keepRuns`.
 * 1. Waits until the sign-in page answers 200 (the development server may still be compiling).
 * 2. Signs each role in through `POST /api/session` and stores its cookie as a Playwright storage
 *    state, so tests start signed in without spending the server's sign-in limit.
 * 3. With `E2E_RESET=1`, resets the demo data (`POST /api/demo/reset`, settings included), so the
 *    run starts from the seed. Off by default: a reset rewrites every case and every user's
 *    settings on the server, the cases people work in included.
 * 4. Records every case's status at the start (`seed.json`) for the demo-reset test.
 *
 * A failure here stops the run with what failed and what the server answered.
 */
import fs from "node:fs";
import path from "node:path";
import { request } from "@playwright/test";
import {
  BASE_URL,
  clientAddress,
  E2E_CONFIG,
  type E2eRole,
  passwordOf,
  REPOSITORY_ROOT,
  RUN_DIR,
  seedStatusPath,
  storageStatePath,
} from "@/e2e/config";

/** Pause between two probes of the sign-in page, ms. */
const PROBE_INTERVAL_MS = 5000;

/**
 * Waits until `GET /login` answers 200.
 *
 * @throws Error when it has not within `timeouts.serverReady`.
 */
const waitForServer = async (): Promise<void> => {
  const context = await request.newContext({ ignoreHTTPSErrors: true });
  const deadline = Date.now() + E2E_CONFIG.timeouts.serverReady;
  let last = "no answer";
  try {
    while (Date.now() < deadline) {
      try {
        const response = await context.get(`${BASE_URL}/login`, {
          timeout: PROBE_INTERVAL_MS * 6,
        });
        if (response.status() === 200) return;
        last = `HTTP ${response.status()}`;
      } catch (error) {
        last = (error as Error).message.split("\n")[0];
      }
      await new Promise((resolve) => setTimeout(resolve, PROBE_INTERVAL_MS));
    }
  } finally {
    await context.dispose();
  }
  throw new Error(
    `${BASE_URL}/login did not answer 200 in time (last: ${last})`,
  );
};

/**
 * Signs a role in and writes its storage state.
 *
 * @param role - The role.
 * @param index - The role's position, which picks its client address.
 */
const signIn = async (role: E2eRole, index: number): Promise<void> => {
  const context = await request.newContext({
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    timeout: E2E_CONFIG.timeouts.navigation,
    extraHTTPHeaders: {
      origin: BASE_URL,
      "x-forwarded-for": clientAddress(index + 1),
    },
  });
  try {
    const response = await context.post("/api/session", {
      data: { password: passwordOf(role) },
    });
    if (response.status() !== 201)
      throw new Error(
        `Sign-in as ${role} answered ${response.status()}: ${await response.text()}`,
      );
    const file = storageStatePath(role);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await context.storageState({ path: file });
  } finally {
    await context.dispose();
  }
};

/**
 * Resets the demo data and the user's settings as the default role.
 *
 * @throws Error with the server's answer when the reset is refused.
 */
const resetDemo = async (): Promise<void> => {
  const context = await request.newContext({
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    timeout: E2E_CONFIG.timeouts.navigation,
    storageState: storageStatePath(E2E_CONFIG.defaultRole),
    extraHTTPHeaders: { origin: BASE_URL },
  });
  try {
    const response = await context.post("/api/demo/reset", {
      data: { resetSettings: true },
    });
    if (response.status() !== 200)
      throw new Error(
        `Demo reset answered ${response.status()}: ${await response.text()}`,
      );
  } finally {
    await context.dispose();
  }
};

/**
 * Writes the status of every case at the start of the run (`seed.json`), which the demo-reset test
 * expects a reset to bring back.
 */
const recordSeed = async (): Promise<void> => {
  const context = await request.newContext({
    baseURL: BASE_URL,
    ignoreHTTPSErrors: true,
    timeout: E2E_CONFIG.timeouts.navigation,
    storageState: storageStatePath(E2E_CONFIG.defaultRole),
  });
  try {
    const response = await context.get("/api/cases?limit=50");
    const body = (await response.json()) as {
      cases: { patientName: string; status: string }[];
    };
    fs.writeFileSync(
      seedStatusPath(),
      JSON.stringify(
        Object.fromEntries(
          body.cases.map((row) => [row.patientName, row.status]),
        ),
        null,
        2,
      ),
    );
  } finally {
    await context.dispose();
  }
};

/** Deletes the oldest result folders beyond `keepRuns` (folder names sort by their start time). */
const pruneResults = (): void => {
  const resultsDir = path.join(REPOSITORY_ROOT, E2E_CONFIG.resultsDir);
  const runs = fs
    .readdirSync(resultsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of runs.slice(
    0,
    Math.max(0, runs.length - E2E_CONFIG.keepRuns),
  ))
    fs.rmSync(path.join(resultsDir, name), { recursive: true, force: true });
};

/** Runs the setup steps in order. */
const globalSetup = async (): Promise<void> => {
  fs.mkdirSync(RUN_DIR, { recursive: true });
  pruneResults();
  await waitForServer();
  const roles = Object.keys(E2E_CONFIG.roles) as E2eRole[];
  for (const [index, role] of roles.entries()) await signIn(role, index);
  if (process.env.E2E_RESET === "1") await resetDemo();
  await recordSeed();
};

export default globalSetup;
