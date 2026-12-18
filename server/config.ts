/**
 * Server configuration: `server/config.yaml` parsed and validated once.
 *
 * Secrets (database URL, password hashes, storage keys) are environment variables, never config.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawServerConfig from "@/server/config.yaml";
import { ANTHROPIC_EFFORTS, LLM_PROVIDER_NAMES } from "@/server/llm/names";
import {
  ROLE_RULES,
  ROLES,
  roleRulesOf,
  type Role,
  type RoleRule,
} from "@/modules/guard";

/**
 * What a role may do: the role rules of `modules/guard/config.yaml`, which the client reads too. A
 * route names the one it needs; the session lists those its role passes.
 */
export const CAPABILITIES = ROLE_RULES;

/** One capability. */
export type Capability = RoleRule;

export { ROLES, type Role };

const RATE_LIMIT_SCHEMA = z
  .object({
    limit: z.number().int().positive(),
    windowSeconds: z.number().int().positive(),
  })
  .strict();

/** A `#rrggbb` colour. */
const HEX_COLOUR = z.string().regex(/^#[0-9a-f]{6}$/);

/** Route classes with their own rate limit. */
export const RATE_LIMIT_CLASSES = [
  "signIn",
  "read",
  "write",
  "autosave",
  "upload",
  "reset",
  "dicom",
  "verify",
  "llm",
  "llmDaily",
  "voicePlan",
  "voicePlanDaily",
] as const;

/** One rate-limit class. */
export type RateLimitClass = (typeof RATE_LIMIT_CLASSES)[number];

const SERVER_CONFIG_SCHEMA = z
  .object({
    database: z
      .object({
        pgliteDataDir: z.string().min(1),
        seedPhantomWhenEmpty: z.boolean(),
        schemaApply: z.enum(["push", "migrate"]),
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
    defaultUser: z
      .object({
        displayName: z.string(),
        handle: z.string(),
        /** Professional title after the name on signed reports; empty: none. */
        title: z.string(),
        avatarSeed: z.string(),
      })
      .strict(),
    organization: z
      .object({
        name: z.string().min(1),
        address: z.string().min(1),
        email: z.string().email(),
      })
      .strict(),
    report: z
      .object({
        holdSeconds: z.number().int().positive(),
        pdfPalette: z
          .object({
            ink: HEX_COLOUR,
            muted: HEX_COLOUR,
            panel: HEX_COLOUR,
            draft: HEX_COLOUR,
            logoFrame: HEX_COLOUR,
            kicker: HEX_COLOUR,
            heading: HEX_COLOUR,
            rule: HEX_COLOUR,
            signed: HEX_COLOUR,
          })
          .strict(),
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
        bodyLimits: z.record(z.string(), z.number().int().positive()),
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
        provider: z.enum(LLM_PROVIDER_NAMES),
        timeoutSeconds: z.number().positive(),
        gemini: z
          .object({
            endpoint: z.url(),
            models: z.array(z.string().min(1)).min(1),
            retryMs: z.array(z.number().int().positive()),
          })
          .strict(),
        anthropic: z
          .object({
            model: z.string().min(1),
            effort: z.enum(ANTHROPIC_EFFORTS),
            maxTokens: z.number().int().positive(),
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
            geminiModels: z.array(z.string().min(1)).min(1),
            thinkingLevel: z.enum(["low", "medium", "high"]),
            claudeModel: z.string().min(1),
            anthropicModel: z.string().min(1).optional(),
            anthropicEffort: z.enum(ANTHROPIC_EFFORTS),
            timeoutSeconds: z.number().positive(),
            maxSuggestions: z.number().int().positive(),
            maxQuoteChars: z.number().int().positive(),
            maxTextChars: z.number().int().positive(),
          })
          .strict(),
        voicePlan: z
          .object({
            maxSteps: z.number().int().positive(),
            maxChoices: z.number().int().positive(),
            maxLabelChars: z.number().int().positive(),
          })
          .strict(),
      })
      .strict(),
    stats: z
      .object({
        insertChunk: z.number().int().positive(),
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
    demo: z
      .object({
        resetEnabled: z.boolean(),
        arrivalSpreadMinutes: z.number().int().positive(),
      })
      .strict(),
    voice: z.object({ pageSize: z.number().int().positive() }).strict(),
    reportVersions: z
      .object({
        pageSize: z.number().int().positive(),
        maxPageSize: z.number().int().positive(),
      })
      .strict(),
    dicomweb: z
      .object({ studySearchMaxUids: z.number().int().positive() })
      .strict(),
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
 * @returns The role rules of `modules/guard/config.yaml` the role passes.
 */
export const capabilitiesOf = (role: Role): readonly Capability[] =>
  roleRulesOf(role);
