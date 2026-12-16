/**
 * Server configuration: `server/config.yaml` parsed and validated once.
 *
 * Secrets (database URL, password hashes, storage keys) are environment variables, never config.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawServerConfig from "@/server/config.yaml";

/** Every capability a role can hold. */
export const CAPABILITIES = [
  "cases.read",
  "cases.write",
  "report.sign",
  "settings.own",
  "stats.own",
  "demo.reset",
  "api.docs",
  "diagnostics",
] as const;

/** One capability. */
export type Capability = (typeof CAPABILITIES)[number];

/** Every role a session can carry. */
export const ROLES = ["radiologist", "tester", "admin"] as const;

/** One role. */
export type Role = (typeof ROLES)[number];

const RATE_LIMIT_SCHEMA = z
  .object({
    limit: z.number().int().positive(),
    windowSeconds: z.number().int().positive(),
  })
  .strict();

/** Route classes with their own rate limit. */
export const RATE_LIMIT_CLASSES = [
  "signIn",
  "read",
  "write",
  "autosave",
  "upload",
  "reset",
  "dicom",
  "llm",
  "llmDaily",
] as const;

/** One rate-limit class. */
export type RateLimitClass = (typeof RATE_LIMIT_CLASSES)[number];

const SERVER_CONFIG_SCHEMA = z
  .object({
    database: z
      .object({
        pgliteDataDir: z.string().min(1),
        seedPhantomWhenEmpty: z.boolean(),
      })
      .strict(),
    storage: z.object({ localDir: z.string().min(1) }).strict(),
    session: z
      .object({
        cookieName: z.string().min(1),
        idleSeconds: z.number().int().positive(),
        absoluteSeconds: z.number().int().positive(),
        touchEverySeconds: z.number().int().nonnegative(),
      })
      .strict(),
    roles: z.record(z.enum(ROLES), z.array(z.enum(CAPABILITIES))),
    defaultUser: z
      .object({
        displayName: z.string(),
        handle: z.string(),
        avatarSeed: z.string(),
      })
      .strict(),
    report: z
      .object({
        holdSeconds: z.number().int().positive(),
      })
      .strict(),
    keyImages: z
      .object({
        maxBytes: z.number().int().positive(),
        minDimension: z.number().int().positive(),
        maxDimension: z.number().int().positive(),
        webpQuality: z.number().int().min(1).max(100),
      })
      .strict(),
    http: z
      .object({
        bodyLimitBytes: z.number().int().positive(),
        maxJsonDepth: z.number().int().positive(),
        maxJsonNodes: z.number().int().positive(),
        idempotencyTtlSeconds: z.number().int().positive(),
      })
      .strict(),
    rateLimits: z.record(z.enum(RATE_LIMIT_CLASSES), RATE_LIMIT_SCHEMA),
    signInBackoff: z
      .object({
        freeAttempts: z.number().int().nonnegative(),
        baseSeconds: z.number().positive(),
        maxSeconds: z.number().positive(),
        windowSeconds: z.number().int().positive(),
      })
      .strict(),
    readingIntervals: z
      .object({
        breakMinutes: z.number().positive(),
        maxBatch: z.number().int().positive(),
        maxIntervalMinutes: z.number().int().positive(),
      })
      .strict(),
    userState: z
      .object({
        maxBatch: z.number().int().positive(),
        maxValueBytes: z.number().int().positive(),
      })
      .strict(),
    llm: z
      .object({
        provider: z.enum(["gemini", "fake", "claude-local"]),
        timeoutSeconds: z.number().positive(),
        gemini: z
          .object({
            endpoint: z.url(),
            models: z.array(z.string().min(1)).min(1),
          })
          .strict(),
        claudeLocal: z
          .object({ command: z.string().min(1), model: z.string().min(1) })
          .strict(),
        conclusion: z
          .object({
            title: z.string().min(1),
            minChars: z.number().int().positive(),
            maxChars: z.number().int().positive(),
          })
          .strict(),
        review: z
          .object({
            maxSuggestions: z.number().int().positive(),
            maxQuoteChars: z.number().int().positive(),
            maxTextChars: z.number().int().positive(),
          })
          .strict(),
      })
      .strict(),
    stats: z
      .object({
        historyDays: z.number().int().positive(),
        historySeed: z.string().min(1),
        defaultTimezone: z.string().min(1),
        stretchBucketMinutes: z.number().int().positive(),
        paceStepMinutes: z.number().int().positive(),
        paceBaselineDays: z.number().int().positive(),
        expectedHistoryDays: z.number().int().positive(),
        expectedMinReads: z.number().int().positive(),
        slowestCount: z.number().int().positive(),
        findings: z
          .object({
            section: z.string().min(1),
            levelPattern: z.string().min(1),
            normalPattern: z.string().min(1),
          })
          .strict(),
      })
      .strict(),
    demo: z.object({ resetEnabled: z.boolean() }).strict(),
    voice: z.object({ pageSize: z.number().int().positive() }).strict(),
    worklist: z
      .object({
        pageSize: z.number().int().positive(),
        maxPageSize: z.number().int().positive(),
        searchMaxLength: z.number().int().positive(),
      })
      .strict()
      .refine((value) => value.pageSize <= value.maxPageSize, {
        message: "pageSize must not exceed maxPageSize",
      }),
  })
  .strict();

/** The validated server configuration. */
export type ServerConfig = z.infer<typeof SERVER_CONFIG_SCHEMA>;

/** The server configuration. */
export const SERVER_CONFIG: ServerConfig = parseConfig(
  SERVER_CONFIG_SCHEMA,
  rawServerConfig,
  "server/config.yaml",
);

/**
 * Capabilities of a role.
 *
 * @param role - A session role.
 * @returns The role's capabilities from config (empty when the config omits the role).
 */
export const capabilitiesOf = (role: Role): readonly Capability[] =>
  SERVER_CONFIG.roles[role] ?? [];
