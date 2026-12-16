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
  case: { id: string; status: ReportCaseStatus; latestSeq: number };
  report: {
    seq: number;
    kind: ReportVersionKind;
    createdAt: string;
    document: DocumentNode;
  } | null;
  keyImageUrls: Record<string, string>;
  datasetEpoch: number;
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
  body: { baseSeq: number; epoch: number; document: DocumentNode },
): Promise<AppendVersionResponse> =>
  apiRequest<AppendVersionResponse>(`/api/cases/${caseId}/report/versions`, {
    method: "POST",
    body: { ...body, kind: "edit" },
  });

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
