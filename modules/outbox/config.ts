/**
 * The outbox module's config: retry timing, the connectivity probe, the cross-tab lock and the
 * service worker's cache rules.
 */
import { z } from "zod";
import { parseConfig } from "@/config";
import rawConfig from "@/modules/outbox/config.yaml";

/** Validated `config.yaml`. */
export const OUTBOX_CONFIG = parseConfig(
  z
    .object({
      retry: z
        .object({
          firstMs: z.number().int().positive(),
          factor: z.number().min(1),
          maxMs: z.number().int().positive(),
        })
        .strict(),
      probePath: z.string().startsWith("/"),
      lockName: z.string().min(1),
      channelName: z.string().min(1),
      signatureKind: z.string().min(1),
      serviceWorker: z
        .object({
          scriptUrl: z.string().startsWith("/"),
          cacheName: z.string().min(1),
          bypassPrefixes: z.array(z.string().startsWith("/")).min(1),
          keptReads: z.array(z.string().startsWith("/")),
          images: z
            .object({
              prefix: z.string().startsWith("/"),
              cacheName: z.string().min(1),
              maxBytes: z.number().int().positive(),
            })
            .strict(),
        })
        .strict(),
    })
    .strict(),
  rawConfig,
  "modules/outbox/config.yaml",
);

/** The config's shape. */
export type OutboxConfig = typeof OUTBOX_CONFIG;
