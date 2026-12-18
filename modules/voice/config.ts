/**
 * The voice module's config: recognition, end of speech, modes, sessions, the planner's limits,
 * the loudness meter, the floating transcript, the microphone test and the journal write.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/voice/config.yaml";

/** What speech becomes: text at the report caret, or commands. */
export const VOICE_MODES = ["command", "dictation"] as const;

/** A voice mode. */
export type VoiceMode = (typeof VOICE_MODES)[number];

/** Validated `config.yaml`. */
export const VOICE_CONFIG = parseConfig(
  z
    .object({
      recognition: z
        .object({
          engine: z.string().min(1),
          languages: z.array(z.string().min(2)).min(1),
          maxRestarts: z.number().int().nonnegative(),
        })
        .strict(),
      endOfSpeech: z
        .object({
          pausesMs: z.array(z.number().int().positive()).min(1),
          silenceLevel: z.number().min(0).max(1),
        })
        .strict(),
      defaultMode: z.enum(VOICE_MODES),
      olderEdgePx: z.number().nonnegative(),
      sessionWaitMs: z.number().int().positive(),
      claims: z
        .object({
          prefix: z.string().min(1),
          keep: z.number().int().positive(),
        })
        .strict(),
      focusHighlightMs: z.number().int().positive(),
      cueMs: z.number().int().positive(),
      clearMs: z.number().int().positive(),
      planner: z
        .object({
          path: z.string().startsWith("/"),
          maxSteps: z.number().int().positive(),
          maxCases: z.number().int().positive(),
          maxDone: z.number().int().nonnegative(),
          textChars: z.number().int().nonnegative(),
          maxRounds: z.number().int().positive(),
          suggestions: z.number().int().nonnegative(),
        })
        .strict(),
      earlyRun: z
        .object({
          enabled: z.boolean(),
          never: z.array(z.string().min(1)),
        })
        .strict(),
      confirm: z.object({ commands: z.array(z.string().min(1)) }).strict(),
      undo: z
        .object({
          depth: z.number().int().positive(),
          inverse: z.record(
            z.string().min(1),
            z
              .object({
                command: z.string().min(1),
                args: z.literal("none").optional(),
              })
              .strict(),
          ),
        })
        .strict(),
      executor: z
        .object({
          retryable: z.array(z.string().min(1)),
          waitMs: z.number().int().nonnegative(),
          pollMs: z.number().int().positive(),
          waitFor: z.array(z.string().min(1)),
          alternatives: z.record(z.string().min(1), z.array(z.string().min(1))),
          effectMs: z.number().int().nonnegative(),
          effectIgnores: z.array(z.string().min(1)),
          effectAlso: z.array(z.string().min(1)),
        })
        .strict(),
      meter: z
        .object({
          release: z.number().min(0).max(1),
          bands: z
            .tuple([z.number(), z.number(), z.number()])
            .refine(
              ([low, mid, high]) =>
                0 < low && low < mid && mid < high && high <= 1,
              "bands rise within (0, 1]",
            ),
        })
        .strict(),
      floating: z
        .object({
          stateKey: z.string().min(1),
          bottomGap: z.number().nonnegative(),
          keepVisible: z.number().positive(),
        })
        .strict(),
      micTest: z.object({ recordSeconds: z.number().positive() }).strict(),
      journal: z
        .object({ kind: z.string().min(1), lane: z.string().min(1) })
        .strict(),
    })
    .strict(),
  rawConfig,
  "modules/voice/config.yaml",
);

/** The validated config. */
export type VoiceConfig = typeof VOICE_CONFIG;
