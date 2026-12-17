/**
 * @file The workspace's HTTP API as the tests use it: reading cases and report versions, and the
 * few writes a test needs to arrange its case (reopen) or check the server's view of an action.
 *
 * Calls go out with the session of the browser context that owns the request context, and with the
 * workspace's own `Origin` (the server refuses writes from other origins). A non-2xx answer throws
 * with the status and body, so a test fails at the call that went wrong.
 */
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { BASE_URL, E2E_CONFIG } from "@/e2e/config";

/** One row of `GET /api/cases`. */
export interface CaseRow {
  id: string;
  status: "unread" | "draft" | "on_hold" | "signed";
  patientName: string;
  accession: string;
  region: string;
  priorsCount: number;
  keyImagesCount: number;
  latestSeq: number;
  holdUntil: string | null;
}

/** One entry of a report's history. */
export interface VersionRow {
  seq: number;
  kind: string;
  createdAt: string;
}

/** `GET /api/cases/{id}` as the tests read it. */
export interface CaseDetail {
  case: { id: string; status: CaseRow["status"]; latestSeq: number };
  report: { seq: number; kind: string; document: unknown };
  priors: unknown[];
}

const ORIGIN_HEADERS = { origin: BASE_URL };

/** How long one call may take: the development server can be busy compiling. */
const TIMEOUT = { timeout: E2E_CONFIG.timeouts.navigation };

/**
 * Reads an address, once more when the connection breaks under the request: the server closes an
 * idle kept-alive connection at the moment the next request reuses it (`ECONNRESET`).
 *
 * @param request - The request context (its session).
 * @param path - Address to read.
 * @returns The answer.
 * @throws The second failure, or any failure other than a broken connection.
 */
export const getOrRetry = async (
  request: APIRequestContext,
  path: string,
): Promise<APIResponse> => {
  try {
    return await request.get(path, TIMEOUT);
  } catch (error) {
    if (!String(error).includes("ECONNRESET")) throw error;
    return request.get(path, TIMEOUT);
  }
};

/** The workspace API bound to one browser context's session. */
export class WorkspaceApi {
  constructor(private readonly request: APIRequestContext) {}

  /**
   * Fails on a non-2xx answer.
   *
   * @param response - The answer.
   * @param what - What was asked, for the message.
   * @returns The parsed JSON body (`null` for an empty one).
   */
  private async json<T>(response: APIResponse, what: string): Promise<T> {
    const text = await response.text();
    if (!response.ok())
      throw new Error(
        `${what} answered ${response.status()}: ${text.slice(0, 500)}`,
      );
    return (text ? JSON.parse(text) : null) as T;
  }

  /** @returns Every case of the worklist (one page of the largest size). */
  async cases(): Promise<CaseRow[]> {
    const body = await this.json<{ cases: CaseRow[] }>(
      await getOrRetry(this.request, "/api/cases?limit=50"),
      "GET /api/cases",
    );
    return body.cases;
  }

  /** @returns The number of cases per status. */
  async totals(): Promise<Record<CaseRow["status"], number>> {
    const body = await this.json<{ totals: Record<CaseRow["status"], number> }>(
      await getOrRetry(this.request, "/api/cases?limit=1"),
      "GET /api/cases totals",
    );
    return body.totals;
  }

  /**
   * @param patientName - The patient's display name.
   * @returns The case of that patient.
   * @throws Error when the worklist has none.
   */
  async caseOf(patientName: string): Promise<CaseRow> {
    const found = (await this.cases()).find(
      (row) => row.patientName === patientName,
    );
    if (!found) throw new Error(`No case of ${patientName} in the worklist`);
    return found;
  }

  /**
   * @param id - Case id.
   * @returns The case with its latest report version.
   */
  async caseDetail(id: string): Promise<CaseDetail> {
    return this.json<CaseDetail>(
      await getOrRetry(this.request, `/api/cases/${id}`),
      `GET /api/cases/${id}`,
    );
  }

  /**
   * @param id - Case id.
   * @returns The report's versions, newest first.
   */
  async versions(id: string): Promise<VersionRow[]> {
    const body = await this.json<{ versions: VersionRow[] }>(
      await getOrRetry(
        this.request,
        `/api/cases/${id}/report/versions?limit=50`,
      ),
      `GET versions of ${id}`,
    );
    return body.versions;
  }

  /**
   * Tries a sign-in from a given client address. A successful one replaces the context's session.
   *
   * @param password - The password tried.
   * @param address - Client address the attempt is attributed to.
   * @returns The answer's status and `Retry-After` header.
   */
  async trySignIn(
    password: string,
    address: string,
  ): Promise<{ status: number; retryAfter: string | null }> {
    const response = await this.request.post("/api/session", {
      ...TIMEOUT,
      headers: { ...ORIGIN_HEADERS, "x-forwarded-for": address },
      data: { password },
    });
    return {
      status: response.status(),
      retryAfter: response.headers()["retry-after"] ?? null,
    };
  }
}
