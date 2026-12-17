/**
 * The outbox module's config: retry timing, the connectivity probe, the cross-tab lock, which writes
 * are background (dropped on refusal) and which ask before a discard, and the service worker's cache
 * rules.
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
      backgroundKinds: z.array(z.string().min(1)),
      transientCodes: z.array(z.string().min(1)),
      ownerSettledCodes: z.array(z.string().min(1)),
      confirmDiscardKinds: z.array(z.string().min(1)),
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

/**
 * @param kind - A write's kind.
 * @returns `true` for a write the client makes on its own (`backgroundKinds`).
 */
export const isBackgroundKind = (kind: string): boolean =>
  OUTBOX_CONFIG.backgroundKinds.includes(kind);

/**
 * @param kind - A write's kind.
 * @returns `true` when discarding it loses the reader's work (`confirmDiscardKinds`).
 */
export const isConfirmDiscardKind = (kind: string): boolean =>
  OUTBOX_CONFIG.confirmDiscardKinds.includes(kind);
