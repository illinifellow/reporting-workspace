/**
 * @file The end-to-end suite's configuration: `e2e.yaml` parsed, checked and typed, plus the values
 * derived from the run (base URL override, results folder of this run, worker count for this machine).
 *
 * Read by the Playwright config, the global setup and the fixtures. A missing or mistyped key stops
 * the run with the key's name instead of a test failing later for an unclear reason.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse } from "yaml";

/** A role of the workspace's single user; the password decides it. */
export type E2eRole = "radiologist" | "admin" | "tester";

/** The parsed `e2e.yaml`. */
export interface E2eConfig {
  baseUrl: string;
  resultsDir: string;
  keepRuns: number;
  workers: {
    maxWorkers: number;
    coresPerWorker: number;
    loadPerWorker: number;
  };
  timeouts: {
    test: number;
    expect: number;
    action: number;
    navigation: number;
    serverReady: number;
    viewer: number;
  };
  viewport: { width: number; height: number };
  roles: Record<E2eRole, string>;
  defaultRole: E2eRole;
  clientAddressPrefix: string;
  chromeArgs: string[];
  channel: string;
  cases: Record<string, string>;
  protectedCases: string[];
  allowedConsole: string[];
  allowedRequests: string[];
  reportedWarnings: string[];
}

/** Root of the repository (the folder holding `package.json`). */
export const REPOSITORY_ROOT = path.resolve(__dirname, "..", "..");

const REQUIRED_KEYS: (keyof E2eConfig)[] = [
  "baseUrl",
  "resultsDir",
  "keepRuns",
  "workers",
  "timeouts",
  "viewport",
  "roles",
  "defaultRole",
  "clientAddressPrefix",
  "chromeArgs",
  "channel",
  "cases",
  "protectedCases",
  "allowedConsole",
  "allowedRequests",
  "reportedWarnings",
];

/**
 * Reads and checks `e2e.yaml`.
 *
 * @returns The configuration.
 * @throws Error naming the first missing key.
 */
const readConfig = (): E2eConfig => {
  const raw = parse(
    fs.readFileSync(path.join(__dirname, "e2e.yaml"), "utf8"),
  ) as Partial<E2eConfig>;
  for (const key of REQUIRED_KEYS)
    if (raw[key] === undefined || raw[key] === null)
      throw new Error(`e2e/config/e2e.yaml: "${key}" is missing`);
  return raw as E2eConfig;
};

/** The end-to-end settings from `e2e/config/e2e.yaml`, read once; a missing key throws. */
export const E2E_CONFIG: E2eConfig = readConfig();

/** The workspace under test: `E2E_BASE_URL` when set, else `baseUrl`. */
export const BASE_URL = (
  process.env.E2E_BASE_URL || E2E_CONFIG.baseUrl
).replace(/\/$/, "");

/**
 * Folder of this run's results. The stamp is fixed once per run through `E2E_RUN_STAMP`, so the
 * config, the setup and every worker write into the same folder.
 */
export const RUN_DIR = (() => {
  if (!process.env.E2E_RUN_STAMP)
    process.env.E2E_RUN_STAMP = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, 19);
  return path.join(
    REPOSITORY_ROOT,
    E2E_CONFIG.resultsDir,
    process.env.E2E_RUN_STAMP,
  );
})();

/** Signed-in browser state of each role, written by the global setup. */
export const storageStatePath = (role: E2eRole): string =>
  path.join(RUN_DIR, "auth", `${role}.json`);

/** Every case's status when the run started, by patient name, written by the global setup. */
export const seedStatusPath = (): string => path.join(RUN_DIR, "seed.json");

/**
 * Parallel browsers for this machine: bounded by `maxWorkers`, by the cores and by the load above
 * the core count, never below one. `E2E_WORKERS` overrides it.
 *
 * @returns The worker count.
 */
export const workerCount = (): number => {
  if (process.env.E2E_WORKERS)
    return Math.max(1, Number(process.env.E2E_WORKERS));
  const { maxWorkers, coresPerWorker, loadPerWorker } = E2E_CONFIG.workers;
  const cores = os.cpus().length;
  const overload = Math.max(0, os.loadavg()[0] - cores);
  const byCores = Math.floor(cores / coresPerWorker);
  const byLoad = byCores - Math.floor(overload / loadPerWorker);
  return Math.max(1, Math.min(maxWorkers, byCores, byLoad));
};

/**
 * The client address one sign-in is attributed to.
 *
 * @param index - A number unique to the role or test (0–65535).
 * @returns An address inside `clientAddressPrefix`.
 */
export const clientAddress = (index: number): string =>
  `${E2E_CONFIG.clientAddressPrefix}${Math.floor(index / 256) % 256}.${index % 256}`;

/**
 * The password of a role, from its environment variable.
 *
 * @param role - The role.
 * @returns The password.
 * @throws Error naming the variable when it is unset.
 */
export const passwordOf = (role: E2eRole): string => {
  const variable = E2E_CONFIG.roles[role];
  const value = process.env[variable];
  if (!value)
    throw new Error(
      `${variable} is not set: export the ${role} password before running the suite (see .env.example)`,
    );
  return value;
};

/**
 * The patient whose case a test owns.
 *
 * @param key - Key under `cases` in `e2e.yaml`.
 * @returns The patient's name.
 * @throws Error when the key is missing.
 */
export const caseOwnedBy = (key: string): string => {
  const name = E2E_CONFIG.cases[key];
  if (!name) throw new Error(`e2e/config/e2e.yaml: no case for "${key}"`);
  return name;
};
