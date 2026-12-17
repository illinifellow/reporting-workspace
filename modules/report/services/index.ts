/**
 * The report's I/O: the case detail and report versions on the API, the unsaved text and the key
 * image bytes in IndexedDB, and the report's writes as the outbound journal takes them.
 *
 * Every write of a case goes through one journal lane (`report:<caseId>`), in the order the reader
 * made it: a key image upload before the version that shows it, a version before the sign of it.
 * A newer version replaces an older one still waiting in the lane.
 */
import { apiRequest } from "@/modules/http";
import type { OutboxWrite } from "@/modules/outbox";
import type { KeyImageMeta } from "@/modules/keyimage/types";
import type {
  ReportCaseStatus,
  ReportVersionKind,
} from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
import { zoneBody } from "@/modules/timezone";
import {
  getWorkspaceDatabase,
  isIndexedDbAvailable,
  type KeyImageOutboxRow,
  type ReportDraftRow,
} from "@/modules/storage";

/** What `GET /api/cases/{id}` answers that the report reads. */
export interface CaseDetailResponse {
  case: {
    id: string;
    status: ReportCaseStatus;
    latestSeq: number;
    holdUntil: string | null;
    signedAt: string | null;
  };
  patient: { clinicalHistory: string };
  report: {
    seq: number;
    kind: ReportVersionKind;
    createdAt: string;
    document: DocumentNode;
  } | null;
  keyImageUrls: Record<string, string>;
  datasetEpoch: number;
}

/** Metadata of a stored version (history entries). */
export interface VersionMeta {
  seq: number;
  kind: ReportVersionKind;
  createdAt: string;
  authorId: string | null;
  stats: {
    words: number;
    charsDelta: number;
    /** Characters added and removed against the version before (absent on versions saved before these were counted). */
    charsAdded?: number;
    charsRemoved?: number;
    /** Words added and removed, kept on versions saved before characters were counted. */
    wordsAdded?: number;
    wordsRemoved?: number;
    /** The changed text, one line, capped ('+new', '−old' or '−old → +new'; absent on older versions). */
    excerpt?: string;
    keyImagesAdded: number;
    keyImagesRemoved: number;
  };
}

/** A stored version with its document, as `GET …/report/versions/{seq}` answers. */
export interface VersionResponse extends VersionMeta {
  document: DocumentNode;
  keyImageUrls: Record<string, string>;
}

/** A page of `GET …/report/versions`. */
export interface VersionPage {
  versions: VersionMeta[];
  nextCursor: number | null;
}

/** Case state after a sign or a reopen. */
export interface CaseStateResponse {
  status: ReportCaseStatus;
  signedAt?: string | null;
  holdUntil?: string | null;
  seq?: number;
}

/** What `POST …/report/conclusion` answers. */
export interface ConclusionResponse {
  version: VersionMeta & { document: DocumentNode };
  status: ReportCaseStatus;
}

/** One remark of `POST …/report/review`. */
export interface ReviewSuggestion {
  /**
   * `fix` (Apply replaces the quote), `delete` (Apply removes the quote, or block `blockIndex`) or
   * `remark` (no Apply; `replacement` is suggested wording, possibly empty).
   */
  kind: "fix" | "delete" | "remark";
  /** Exact text of the report it points at; empty for a remark without a place. */
  quote: string;
  problem: string;
  replacement: string;
  /** The top-level block of a repeated stray paragraph (the whole block is deleted), or omitted. */
  blockIndex?: number;
}

/** What `POST …/report/review` answers. */
export interface ReviewResponse {
  seq: number;
  suggestions: ReviewSuggestion[];
}

/** What `POST /api/cases/{id}/report/versions` answers. */
export interface AppendVersionResponse {
  version: { seq: number; kind: ReportVersionKind; createdAt: string };
  status: ReportCaseStatus;
}

/**
 * Loads a case's detail.
 *
 * @param caseId - Case.
 * @returns The detail.
 * @throws ApiRequestError as {@link apiRequest}.
 */
export const fetchCaseDetail = (caseId: string): Promise<CaseDetailResponse> =>
  apiRequest<CaseDetailResponse>(`/api/cases/${caseId}`);

/**
 * Saves a new version.
 *
 * @param caseId - Case.
 * @param body - `baseSeq`, `epoch` and the document.
 * @returns The new version and the case status.
 * @throws ApiRequestError: 409 REPORT_VERSION_CONFLICT (with `latest`), 423 REPORT_LOCKED, 422, …
 */
export const postVersion = (
  caseId: string,
  body: {
    baseSeq: number;
    epoch: number;
    document: DocumentNode;
    /** `edit` by default; `restore` (Restore this version), `conflict` (the unchosen side). */
    kind?: "edit" | "restore" | "conflict";
  },
): Promise<AppendVersionResponse> =>
  apiRequest<AppendVersionResponse>(`/api/cases/${caseId}/report/versions`, {
    method: "POST",
    body: { ...body, kind: body.kind ?? "edit" },
    epoch: body.epoch,
  });

/**
 * Loads one version with its document.
 *
 * @param caseId - Case.
 * @param seq - Version number (from 1).
 * @returns The version and the URLs of its key images.
 * @throws ApiRequestError: 404 for an unknown version.
 */
export const fetchVersion = (
  caseId: string,
  seq: number,
): Promise<VersionResponse> =>
  apiRequest<VersionResponse>(`/api/cases/${caseId}/report/versions/${seq}`);

/**
 * Loads a page of version metadata, newest first.
 *
 * @param caseId - Case.
 * @param cursor - `nextCursor` of the previous page, or omitted for the newest.
 * @returns The page.
 */
export const fetchVersionPage = (
  caseId: string,
  cursor?: number,
): Promise<VersionPage> =>
  apiRequest<VersionPage>(
    `/api/cases/${caseId}/report/versions${cursor ? `?cursor=${cursor}` : ""}`,
  );

/** Kinds of the report's journal writes (copy keys of the sync centre). */
export const REPORT_WRITE_KINDS = {
  version: "report.version",
  keyImage: "report.keyImage",
  sign: "report.sign",
  reopen: "report.reopen",
} as const;

/**
 * @param caseId - Case.
 * @returns The journal lane of the case's writes.
 */
export const reportLane = (caseId: string): string => `report:${caseId}`;

/**
 * A new version as a journal write (it replaces a version of the case still waiting).
 *
 * @param caseId - Case.
 * @param subject - What the reader knows the case by, or `null`.
 * @param body - `baseSeq`, `epoch` and the document.
 * @returns The write; the server answers {@link AppendVersionResponse} or 409
 *   REPORT_VERSION_CONFLICT (with `latest`), 423 REPORT_LOCKED, 422.
 */
export const versionWrite = (
  caseId: string,
  subject: string | null,
  body: { baseSeq: number; epoch: number; document: DocumentNode },
): OutboxWrite => ({
  lane: reportLane(caseId),
  kind: REPORT_WRITE_KINDS.version,
  caseId,
  subject,
  epoch: body.epoch,
  supersedeKey: REPORT_WRITE_KINDS.version,
  request: {
    path: `/api/cases/${caseId}/report/versions`,
    method: "POST",
    body: { ...body, kind: "edit" },
  },
});

/**
 * A sign as a journal write: the report goes on hold once it lands.
 *
 * @param caseId - Case.
 * @param subject - What the reader knows the case by, or `null`.
 * @param body - The signed seq, the dataset epoch, the SHA-256 of the signed document and what the
 *   client knows about the read (open laterality remarks, applied AI suggestions).
 * @returns The write, its body carrying the reader's zone at this moment (signing time in the
 *   reader's clock); the server answers {@link CaseStateResponse} or 409
 *   REPORT_VERSION_CONFLICT / SIGN_HASH_MISMATCH (with `latest`), 422 REPORT_VALIDATION_FAILED (with
 *   `issues`), 423 REPORT_LOCKED.
 */
export const signWrite = (
  caseId: string,
  subject: string | null,
  body: {
    seq: number;
    epoch: number;
    documentHash: string;
    signals: {
      lateralityFlags: number;
      aiSuggestionsAccepted: number;
      priorsViewed: number;
    };
  },
): OutboxWrite => ({
  lane: reportLane(caseId),
  kind: REPORT_WRITE_KINDS.sign,
  caseId,
  subject,
  epoch: body.epoch,
  request: {
    path: `/api/cases/${caseId}/report/sign`,
    method: "POST",
    body: { ...body, ...zoneBody() },
  },
});

/**
 * A reopen of a report on hold as a journal write.
 *
 * @param caseId - Case.
 * @param subject - What the reader knows the case by, or `null`.
 * @param epoch - Dataset epoch.
 * @returns The write, its body carrying the reader's zone; the server answers
 *   {@link CaseStateResponse} or 409 HOLD_EXPIRED after
 *   `holdUntil`.
 */
export const reopenWrite = (
  caseId: string,
  subject: string | null,
  epoch: number,
): OutboxWrite => ({
  lane: reportLane(caseId),
  kind: REPORT_WRITE_KINDS.reopen,
  caseId,
  subject,
  epoch,
  request: {
    path: `/api/cases/${caseId}/report/reopen`,
    method: "POST",
    body: { epoch, ...zoneBody() },
  },
});

/**
 * Generates the Conclusion of version `baseSeq`; the server stores it as a new version.
 *
 * @param caseId - Case.
 * @param body - `baseSeq` and `epoch`.
 * @param idempotencyKey - One key per press.
 * @returns The new version with its document.
 * @throws ApiRequestError: 404/501 before the route exists, 409, 423, 429, 502, 503.
 */
export const postConclusion = (
  caseId: string,
  body: { baseSeq: number; epoch: number },
  idempotencyKey: string,
): Promise<ConclusionResponse> =>
  apiRequest<ConclusionResponse>(`/api/cases/${caseId}/report/conclusion`, {
    method: "POST",
    body,
    idempotencyKey,
    epoch: body.epoch,
  });

/**
 * Reviews version `baseSeq` with the language model.
 *
 * @param caseId - Case.
 * @param body - `baseSeq` and `epoch`.
 * @returns The remarks, each quoting the report exactly once.
 * @throws ApiRequestError as {@link postConclusion}.
 */
export const postReview = (
  caseId: string,
  body: { baseSeq: number; epoch: number },
): Promise<ReviewResponse> =>
  apiRequest<ReviewResponse>(`/api/cases/${caseId}/report/review`, {
    method: "POST",
    body,
    epoch: body.epoch,
  });

/**
 * Serializes a value with object keys sorted (the server hashes documents the same way).
 *
 * @param value - JSON value.
 * @returns Canonical JSON text.
 */
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
};

/**
 * The SHA-256 of a document's canonical JSON, as the server stores it with each version.
 *
 * @param document - Document.
 * @returns Lower-case hex.
 */
export const documentHash = async (document: DocumentNode): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalJson(document)),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

/**
 * Reads a case's unsaved text.
 *
 * @param caseId - Case.
 * @returns The draft row, or `undefined` (also without IndexedDB).
 */
export const readDraft = async (
  caseId: string,
): Promise<ReportDraftRow | undefined> =>
  isIndexedDbAvailable()
    ? (await getWorkspaceDatabase()).reportDrafts.get(caseId)
    : undefined;

/**
 * Keeps a case's unsaved text.
 *
 * @param row - The draft.
 */
export const writeDraft = async (row: ReportDraftRow): Promise<void> => {
  if (isIndexedDbAvailable())
    await (await getWorkspaceDatabase()).reportDrafts.put(row);
};

/**
 * Forgets a case's unsaved text (it reached the server, or the dataset was reset).
 *
 * @param caseId - Case.
 */
export const deleteDraft = async (caseId: string): Promise<void> => {
  if (isIndexedDbAvailable())
    await (await getWorkspaceDatabase()).reportDrafts.delete(caseId);
};

/**
 * Queues a captured key image for upload.
 *
 * @param row - The outbox row (bytes as a Blob).
 */
export const queueKeyImage = async (row: KeyImageOutboxRow): Promise<void> => {
  if (isIndexedDbAvailable())
    await (await getWorkspaceDatabase()).keyImageOutbox.put(row);
};

/**
 * Key images of a case waiting for their upload.
 *
 * @param caseId - Case.
 * @returns The rows, oldest first.
 */
export const pendingKeyImages = async (
  caseId: string,
): Promise<KeyImageOutboxRow[]> =>
  isIndexedDbAvailable()
    ? (await getWorkspaceDatabase()).keyImageOutbox
        .where("caseId")
        .equals(caseId)
        .sortBy("createdAt")
    : [];

/**
 * Encodes bytes as base64 (chunked, so large images do not overflow the argument list).
 *
 * @param bytes - Bytes.
 * @returns Base64 text.
 */
export const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
};

/** Route prefix of key image uploads; the image id follows. */
export const KEY_IMAGE_PATH = "/api/key-images/";

/**
 * A queued key image's upload as a journal write.
 *
 * @param row - The key image row (bytes as a Blob).
 * @param subject - What the reader knows the case by, or `null`.
 * @returns The write (a repeat of a stored id is answered 2xx too).
 */
export const keyImageWrite = async (
  row: KeyImageOutboxRow,
  subject: string | null,
): Promise<OutboxWrite> => ({
  lane: reportLane(row.caseId),
  kind: REPORT_WRITE_KINDS.keyImage,
  caseId: row.caseId,
  subject,
  epoch: null,
  request: {
    path: `${KEY_IMAGE_PATH}${row.id}`,
    method: "PUT",
    body: {
      caseId: row.caseId,
      mime: row.mime,
      data: toBase64(new Uint8Array(await row.bytes.arrayBuffer())),
      meta: row.meta,
    },
    idempotencyKey: `key-image-${row.id}`,
  },
});

/**
 * Forgets a key image's kept bytes once the server has it.
 *
 * @param id - Key image id.
 */
export const forgetKeyImage = async (id: string): Promise<void> => {
  if (isIndexedDbAvailable())
    await (await getWorkspaceDatabase()).keyImageOutbox.delete(id);
};

/**
 * Reads a captured frame's pixels from its object URL as a PNG.
 *
 * The page's Content-Security-Policy lets images, not requests, read `blob:` URLs, so the frame is
 * decoded as an image and drawn once onto a canvas; PNG keeps the pixels exactly (the server
 * re-encodes to WebP once).
 *
 * @param blobUrl - Object URL of the frame.
 * @returns The PNG bytes.
 * @throws Error when the frame does not decode or the canvas cannot encode it.
 */
export const readCapturedPng = async (blobUrl: string): Promise<Blob> => {
  const image = new Image();
  image.src = blobUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D context is unavailable");
  context.drawImage(image, 0, 0);
  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!png)
    throw new Error(
      `Canvas could not encode the ${canvas.width}×${canvas.height} frame`,
    );
  return png;
};

/**
 * The capture facts an upload carries (what the `key_images` row keeps): exactly the contract's
 * keys, `level` and `side` only when known, so extra fields of a capture never fail the upload.
 *
 * @param meta - Capture meta.
 * @returns The facts to send.
 */
export const uploadMeta = (meta: KeyImageMeta): KeyImageMeta => ({
  studyUid: meta.studyUid,
  seriesUid: meta.seriesUid,
  sopUid: meta.sopUid,
  frame: meta.frame,
  imageIndex: meta.imageIndex,
  imageCount: meta.imageCount,
  plane: meta.plane,
  seriesDescription: meta.seriesDescription,
  studyDate: meta.studyDate,
  isPrior: meta.isPrior,
  windowCenter: meta.windowCenter,
  windowWidth: meta.windowWidth,
  zoom: meta.zoom,
  ...(meta.level ? { level: meta.level } : {}),
  ...(meta.side ? { side: meta.side } : {}),
});
