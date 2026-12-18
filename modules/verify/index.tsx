/**
 * The public signature verification card: the sign-in page's card on its ground with the verdict
 * of one printed signature id in place of the form. Valid: a check mark, who signed, the
 * organization, when, the signature id, the document digest and the version note. Not valid: the
 * same card saying the signature could not be verified, with the id as given. Nothing about the
 * case or the patient is shown; the page needs no session.
 */
import { useEffect, useState } from "react";
import classnames from "classnames";
import { LuCircleAlert, LuCircleCheck } from "react-icons/lu";
import { Brand } from "@/components/brand";
import { formatDateTime } from "@/modules/datetime";
import { defineStrings, formatUiString, useStrings } from "@/modules/i18n";
import rawStrings from "@/modules/verify/strings.yaml";
import styles from "@/modules/verify/index.module.scss";

/** Strings of the verification page. */
interface VerifyStrings {
  title: string;
  validHeading: string;
  validLead: string;
  invalidHeading: string;
  invalidLead: string;
  limitedHeading: string;
  limitedLead: string;
  signedBy: string;
  organization: string;
  signedAt: string;
  signatureId: string;
  digest: string;
  version: string;
}

const resolveVerifyStrings = defineStrings<VerifyStrings>(
  rawStrings,
  "modules/verify/strings.yaml",
);

/** What the page shows for one id: the public facts of a valid signature, or only the id; `limited` when this address checked too many signatures in a short time. */
export type VerifyVerdict =
  | {
      valid: true;
      id: string;
      signerName: string;
      organization: string | null;
      /** ISO moment of signing. */
      signedAt: string;
      /** First 16 hex digits of the document digest, as the PDF prints them. */
      digest: string;
      seq: number;
    }
  | { valid: false; id: string; limited?: boolean };

/**
 * @param props.verdict - The verdict to show.
 * @returns The page body.
 */
export const Verify = ({ verdict }: { verdict: VerifyVerdict }) => {
  const strings = useStrings(resolveVerifyStrings);
  // The server prints the moment in UTC; once mounted it is the reader's own zone.
  const [timeZone, setTimeZone] = useState<string | undefined>("UTC");
  useEffect(() => setTimeZone(undefined), []);
  const facts = verdict.valid
    ? [
        { label: strings.signedBy, value: verdict.signerName },
        ...(verdict.organization
          ? [{ label: strings.organization, value: verdict.organization }]
          : []),
        {
          label: strings.signedAt,
          value: `${formatDateTime(verdict.signedAt, "pdfDay", { timeZone })}, ${formatDateTime(verdict.signedAt, "pdfTime", { timeZone })}`,
        },
        { label: strings.signatureId, value: verdict.id, code: true },
        { label: strings.digest, value: verdict.digest, code: true },
      ]
    : [{ label: strings.signatureId, value: verdict.id, code: true }];
  const Mark = verdict.valid ? LuCircleCheck : LuCircleAlert;
  return (
    <main
      className={classnames(styles.verify, styles.grounded, {
        [styles._invalid]: !verdict.valid,
      })}
      data-ground={"lit"}
    >
      <header>
        <Brand tag={"p"} name={strings.title} />
      </header>
      <section className={styles.card}>
        <div className={styles.verdict}>
          <Mark className={styles.mark} aria-hidden={"true"} />
          <h1 className={styles.heading}>
            {verdict.valid
              ? strings.validHeading
              : verdict.limited
                ? strings.limitedHeading
                : strings.invalidHeading}
          </h1>
          <p className={styles.lead}>
            {verdict.valid
              ? strings.validLead
              : verdict.limited
                ? strings.limitedLead
                : strings.invalidLead}
          </p>
        </div>
        <dl className={styles.facts}>
          {facts.map((fact) => (
            <div key={fact.label} className={styles.fact}>
              <dt className={styles.label}>{fact.label}</dt>
              <dd
                className={classnames(styles.value, {
                  [styles.code]: "code" in fact,
                })}
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
        {verdict.valid ? (
          <p className={styles.note}>
            {formatUiString(strings.version, { seq: verdict.seq })}
          </p>
        ) : null}
      </section>
    </main>
  );
};
