/**
 * Builds the PDF of one report version: loads the case, patient, study, version, key image files
 * and signer, picks the variant and renders the page to bytes.
 *
 * The variant follows the case when the latest version is drawn: signed (hold over), on hold (with
 * until when it may be reopened) or draft; an older version is always a draft. Key images are read
 * from storage, converted to PNG (the PDF format has no WebP) and drawn at their natural size (one
 * pixel = 0.75 pt, CSS pixels on paper) scaled down to the column width; a landscape or square image
 * fills the column. The portrait is the
 * profile's DiceBear avatar rasterised to PNG.
 */
import { renderToBuffer } from "@react-pdf/renderer";
import { and, eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { ERROR_CODES } from "@/modules/error/codes";
import { finalizeExpiredHolds, getCaseDetail } from "@/server/cases/service";
import type { Database } from "@/server/db";
import { keyImages, reportVersions, users } from "@/server/db/schema";
import { ApiError } from "@/server/http/errors";
import {
  COLUMN_WIDTH,
  ReportPdf,
  type PdfImage,
  type ReportPdfProps,
} from "@/server/pdf/document";
import {
  collectKeyImageIds,
  type DocumentNode,
} from "@/server/report/document";
import { getStorage } from "@/server/storage";
import { userTimezone } from "@/server/stats/facts";
import { formatDateTime } from "@/modules/datetime";

/** Points per CSS pixel. */
const POINTS_PER_PIXEL = 0.75;

/**
 * Formats a date as "16 Dec 2026".
 *
 * @param moment - A moment or `YYYY-MM-DD`.
 * @param timeZone - Zone of a moment.
 * @returns The text.
 */
const formatDate = (moment: Date | string, timeZone = "UTC"): string =>
  typeof moment === "string"
    ? formatDateTime(moment, "pdfDate")
    : formatDateTime(moment, "pdfDay", { timeZone });

/**
 * Formats a time as "14:32 CET".
 *
 * @param moment - Moment.
 * @param timeZone - Zone.
 * @returns The text.
 */
const formatTime = (moment: Date, timeZone: string): string =>
  formatDateTime(moment, "pdfTime", { timeZone });

/**
 * Reads a stored object fully.
 *
 * @param key - Storage key.
 * @returns The bytes, or `null` when absent.
 */
const readObject = async (key: string): Promise<Buffer | null> => {
  const object = await getStorage().get(key);
  if (!object) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of object.body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

/**
 * Loads the key images of a document, ready to draw.
 *
 * @param database - Database.
 * @param caseId - Case.
 * @param document - The version's document.
 * @returns Images by id; a missing row or file is left out.
 */
const loadImages = async (
  database: Database,
  caseId: string,
  document: unknown,
): Promise<Record<string, PdfImage>> => {
  const ids = collectKeyImageIds(document);
  if (!ids.length) return {};
  const rows = await database
    .select()
    .from(keyImages)
    .where(and(eq(keyImages.caseId, caseId), inArray(keyImages.id, ids)));
  const images: Record<string, PdfImage> = {};
  for (const row of rows) {
    const bytes = await readObject(row.storageKey);
    if (!bytes) continue;
    // A landscape or square image fills the column; a portrait one keeps its natural size, never
    // wider than the column.
    const natural = row.width * POINTS_PER_PIXEL;
    const scale =
      row.width >= row.height
        ? COLUMN_WIDTH / natural
        : Math.min(1, COLUMN_WIDTH / natural);
    images[row.id] = {
      data: await sharp(bytes).png().toBuffer(),
      width: natural * scale,
      height: row.height * POINTS_PER_PIXEL * scale,
    };
  }
  return images;
};

/**
 * Renders the PDF of a report version.
 *
 * @param database - Database.
 * @param input - Case, user and the version (`seq`; the latest when omitted).
 * @param now - Current time.
 * @returns The PDF bytes and a download file name.
 * @throws ApiError 404 (case or version), 403 (another user's case), 409 INVALID_CASE_STATUS when the
 *   case has no report.
 */
export const renderReportPdf = async (
  database: Database,
  input: { caseId: string; userId: string; seq?: number },
  now: Date,
): Promise<{ bytes: Buffer; fileName: string }> => {
  await finalizeExpiredHolds(database, now, input.caseId);
  const detail = await getCaseDetail(database, input.caseId, input.userId, now);
  const seq = input.seq ?? detail.case.latestSeq;
  const [version] = await database
    .select()
    .from(reportVersions)
    .where(
      and(eq(reportVersions.caseId, input.caseId), eq(reportVersions.seq, seq)),
    );
  if (!version)
    throw new ApiError(
      seq ? 404 : 409,
      seq ? ERROR_CODES.NOT_FOUND : ERROR_CODES.INVALID_CASE_STATUS,
      "No such report version",
    );
  const timeZone = await userTimezone(database, input.userId);
  const latest = seq === detail.case.latestSeq;
  const variant: ReportPdfProps["variant"] =
    latest && detail.case.status === "signed"
      ? "signed"
      : latest && detail.case.status === "on_hold"
        ? "onHold"
        : "draft";
  const [author] = await database
    .select({ displayName: users.displayName, avatarSeed: users.avatarSeed })
    .from(users)
    .where(eq(users.id, version.authorId ?? input.userId));
  const signedAt = detail.case.signedAt;
  const signedLine =
    variant === "signed" && signedAt
      ? `Electronically signed ${formatDate(signedAt, timeZone)}, ${formatTime(signedAt, timeZone)}`
      : variant === "onHold" && detail.case.holdUntil
        ? `Signed, may be reopened until ${formatTime(detail.case.holdUntil, timeZone)}`
        : null;
  // Loaded on use: the avatar library is ES-module only and the PDF is the one server user of it.
  const { createLikeness } = await import("@/components/userpic/likeness");
  const portrait =
    variant !== "draft" && author
      ? await sharp(Buffer.from(createLikeness(author.avatarSeed).toString()))
          .resize(144, 144)
          .png()
          .toBuffer()
      : null;
  const bytes = await renderToBuffer(
    <ReportPdf
      variant={variant}
      reportDate={formatDate(signedAt ?? now, timeZone)}
      studyTitle={detail.target.description}
      patient={{
        name: detail.patient.displayName,
        birthDate: formatDate(detail.patient.birthDate),
        sex:
          { F: "Female", M: "Male" }[detail.patient.sex] ?? detail.patient.sex,
      }}
      study={{
        date: formatDate(detail.target.studyDate),
        description: detail.target.description,
        accession: detail.target.accession,
      }}
      document={version.document as DocumentNode}
      images={await loadImages(database, input.caseId, version.document)}
      signer={author ? { name: author.displayName, portrait } : null}
      signedLine={signedLine}
      footerNote={
        variant === "draft"
          ? "Draft. This report has not been signed."
          : variant === "onHold"
            ? (signedLine ?? "")
            : "Final report."
      }
    />,
  );
  const safeAccession = detail.target.accession.replace(/[^A-Za-z0-9_-]/g, "");
  return {
    bytes,
    fileName: `report-${safeAccession || input.caseId}-v${seq}.pdf`,
  };
};
