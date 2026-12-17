/**
 * The case module's config: the alphabet and length of a case id.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/case/config.yaml";

/** Validated `config.yaml`. */
export const CASE_CONFIG = parseConfig(
  z
    .object({
      idAlphabet: z
        .string()
        .regex(/^[0-9A-Za-z]+$/)
        .refine((alphabet) => new Set(alphabet).size === alphabet.length, {
          message: "idAlphabet repeats a character",
        }),
      idLength: z.number().int().min(8).max(32),
    })
    .strict(),
  rawConfig,
  "modules/case/config.yaml",
);
