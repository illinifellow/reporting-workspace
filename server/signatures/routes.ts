/**
 * `GET /api/signatures/{id}`: public verification of a report signature, printed under the signer
 * block of a signed PDF. Answers whether the id is genuine and still matches its document, with the
 * signer, the moment, the organization and the version; never patient data.
 */
import { z } from "zod";
import { createEndpoint, defineRoute } from "@/server/http/route";
import { errorResponse } from "@/server/http/schemas";
import {
  SIGNATURE_ID_PATTERN,
  verifySignature,
} from "@/server/signatures/service";

/** Body of the answer. */
const VERDICT_SCHEMA = z.union([
  z
    .object({
      valid: z.literal(true),
      signerName: z.string(),
      signedAt: z.string(),
      organization: z.string().nullable(),
      seq: z.number().int(),
      digest: z.string(),
    })
    .strict(),
  z.object({ valid: z.literal(false) }).strict(),
]);

/** `GET /api/signatures/{id}`. */
export const getSignatureRoute = defineRoute({
  id: "signatures.get",
  method: "GET",
  path: "/api/signatures/{id}",
  summary:
    "Verify a report signature id (XXXX-XXXX-XXXX-XXXX), public: valid with the signer, signing moment, organization, version and the first 16 hex digits of the document digest, or not valid. No patient data.",
  tags: ["signatures"],
  access: { kind: "public" },
  rateLimit: { routeClass: "verify", by: "ip" },
  params: z
    .object({
      id: z
        .string()
        .transform((value) => value.trim().toUpperCase())
        .pipe(z.string().regex(SIGNATURE_ID_PATTERN)),
    })
    .strict(),
  responses: {
    200: { description: "The verdict.", schema: VERDICT_SCHEMA },
    422: errorResponse(
      "The id is not shaped XXXX-XXXX-XXXX-XXXX (VALIDATION_FAILED).",
    ),
  },
  handler: async ({ params, database }) => ({
    status: 200,
    body: await verifySignature(database, params.id),
  }),
});

/** Endpoint of `pages/api/signatures/[id].ts`. */
export const signatureEndpoint = createEndpoint([getSignatureRoute]);
