/**
 * @file Session renewal configuration: `modules/reauth/config.yaml` parsed and validated once.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawReauthConfig from "@/modules/reauth/config.yaml";

/** The validated configuration. */
export const REAUTH_CONFIG = parseConfig(
  z
    .object({
      channel: z.string().min(1),
      exempt: z.array(z.string().startsWith("/")),
    })
    .strict(),
  rawReauthConfig,
  "modules/reauth/config.yaml",
);
