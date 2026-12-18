/**
 * `/verify/<signature id>`: the public page a signed report's QR code and "Verify at" line open.
 * Served without a session; the server checks the id and passes only the non-patient facts.
 */
import type { GetServerSideProps } from "next";
import Head from "next/head";
import { Verify, type VerifyVerdict } from "@/modules/verify";

/** Props of the verification page. */
interface VerifyPageProps {
  verdict: VerifyVerdict;
}

const VerifyPage = ({ verdict }: VerifyPageProps) => (
  <>
    <Head>
      <meta name={"robots"} content={"noindex"} />
    </Head>
    <Verify verdict={verdict} />
  </>
);

/**
 * Verifies the id of the address (trimmed, upper case); a malformed one is not valid.
 *
 * @param context - Request context; `params.id` is the id as typed or scanned.
 * @returns The page props.
 */
export const getServerSideProps: GetServerSideProps<VerifyPageProps> = async (
  context,
) => {
  const id = String(context.params?.id ?? "")
    .trim()
    .toUpperCase()
    .slice(0, 64);
  const { getDatabase } = await import("@/server/db");
  const { SIGNATURE_ID_PATTERN, verifySignature } =
    await import("@/server/signatures/service");
  const { consumeRateLimit, hashKey } = await import("@/server/http/rateLimit");
  const { readClientIp } = await import("@/server/http/route");
  const database = await getDatabase();
  try {
    await consumeRateLimit(
      database,
      "verify",
      `ip:${hashKey(readClientIp(context.req))}`,
      new Date(),
    );
  } catch (error) {
    const { ApiError } = await import("@/server/http/errors");
    if (!(error instanceof ApiError) || error.status !== 429) throw error;
    context.res.statusCode = 429;
    const retryAfter = error.options.headers?.["Retry-After"];
    if (retryAfter) context.res.setHeader("Retry-After", retryAfter);
    return { props: { verdict: { valid: false, limited: true, id } } };
  }
  const verdict = SIGNATURE_ID_PATTERN.test(id)
    ? await verifySignature(database, id)
    : ({ valid: false } as const);
  return { props: { verdict: { ...verdict, id } } };
};

export default VerifyPage;
