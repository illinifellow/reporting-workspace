/**
 * The report's I/O: the case detail and report versions on the API, the unsaved text and the key
 * image outbox in IndexedDB, key image uploads.
 *
 * Uploads of one key image never run twice at once (a save flushing the outbox and the upload
 * started right after the capture share one request).
 */
import { apiRequest } from "@/modules/http";
import type { KeyImageMeta } from "@/modules/keyimage/types";
import type {
  ReportCaseStatus,
  ReportVersionKind,
} from "@/modules/report/reducer";
import type { DocumentNode } from "@/modules/report/schema";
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
  quote: string;
  problem: string;
  replacement: string;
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

/**
 * Signs the latest version: the report goes on hold.
 *
 * @param caseId - Case.
 * @param body - The signed seq, the dataset epoch, the SHA-256 of the signed document and what the
 *   client knows about the read (open laterality remarks, applied AI suggestions).
 * @param idempotencyKey - One key per press, so a retried request signs once.
 * @returns The case state (`on_hold`, `holdUntil`).
 * @throws ApiRequestError: 409 REPORT_VERSION_CONFLICT / SIGN_HASH_MISMATCH (with `latest`), 422
 *   REPORT_VALIDATION_FAILED (with `issues`), 423 REPORT_LOCKED.
 */
export const postSign = (
  caseId: string,
  body: {
    seq: number;
    epoch: number;
    documentHash: string;
    signals: { lateralityFlags: number; aiSuggestionsAccepted: number };
  },
  idempotencyKey: string,
): Promise<CaseStateResponse> =>
  apiRequest<CaseStateResponse>(`/api/cases/${caseId}/report/sign`, {
    method: "POST",
    body,
    idempotencyKey,
    epoch: body.epoch,
  });

/**
 * Reopens a report on hold.
 *
 * @param caseId - Case.
 * @param epoch - Dataset epoch.
 * @param idempotencyKey - One key per press.
 * @returns The case state (`draft`).
 * @throws ApiRequestError: 409 HOLD_EXPIRED after `holdUntil`.
 */
export const postReopen = (
  caseId: string,
  epoch: number,
  idempotencyKey: string,
): Promise<CaseStateResponse> =>
  apiRequest<CaseStateResponse>(`/api/cases/${caseId}/report/reopen`, {
    method: "POST",
    body: { epoch },
    idempotencyKey,
    epoch,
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

const inflight = new Map<string, Promise<void>>();

/**
 * Uploads one queued key image and removes it from the outbox.
 *
 * @param row - The outbox row.
 * @returns Resolves once stored on the server (a repeat of a stored id resolves too).
 * @throws ApiRequestError when the upload fails (the row stays queued).
 */
export const uploadKeyImage = (row: KeyImageOutboxRow): Promise<void> => {
  const running = inflight.get(row.id);
  if (running) return running;
  const upload = (async () => {
    const bytes = new Uint8Array(await row.bytes.arrayBuffer());
    await apiRequest(`/api/key-images/${row.id}`, {
      method: "PUT",
      body: {
        caseId: row.caseId,
        mime: row.mime,
        data: toBase64(bytes),
        meta: row.meta,
      },
      idempotencyKey: `key-image-${row.id}`,
    });
    if (isIndexedDbAvailable())
      await (await getWorkspaceDatabase()).keyImageOutbox.delete(row.id);
  })().finally(() => inflight.delete(row.id));
  inflight.set(row.id, upload);
  return upload;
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
