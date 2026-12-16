/**
 * @file Error screens configuration: `modules/error/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawErrorConfig from "@/modules/error/config.yaml";

/** The validated configuration. */
export const ERROR_CONFIG = parseConfig(
  z.object({ redirectSeconds: z.number().int().positive() }).strict(),
  rawErrorConfig,
  "modules/error/config.yaml",
);
