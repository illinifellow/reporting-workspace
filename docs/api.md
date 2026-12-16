# API

The API lives under `/api` in the same Next.js application as the pages. The frontend reads and writes only through it. A running instance serves its own reference, generated from the same route definitions that validate requests:

- `GET /api/docs` — Swagger UI;
- `GET /api/openapi.json` — the OpenAPI 3.1 document.

Both need a session with the `api.docs` capability (roles `tester` and `admin`). Swagger UI is served from the same origin, because the Content-Security-Policy allows no third-party script.

## Authentication

`POST /api/session` with `{ "password": "…" }` checks the password against one argon2id hash per role (`AUTH_PASSWORD_HASH_RADIOLOGIST`, `_TESTER`, `_ADMIN`) and answers the role and its capabilities. The session token is 256 random bits in a `__Host-rw_session` cookie (`Secure`, `HttpOnly`, `SameSite=Strict`, path `/`); the database keeps only its SHA-256. A session ends 12 hours after the last request or 7 days after sign-in, whichever is first (`session` in `server/config.yaml`). `DELETE /api/session` revokes it.

Sign-in is the only public mutation. It is rate-limited per IP (20 per 15 minutes) and, after three failures from one IP, each further failure doubles a forced wait from 2 seconds up to 15 minutes (`signInBackoff`); a request during the wait gets 429 with `Retry-After`.

Every other route needs a session; most also need a capability:

| Capability     | Roles                      | Covers                                             |
| -------------- | -------------------------- | -------------------------------------------------- |
| `cases.read`   | radiologist, tester, admin | worklist, case detail, versions, images, PDF       |
| `cases.write`  | radiologist, tester, admin | report versions, key images, AI helpers, voice log |
| `report.sign`  | radiologist, tester, admin | sign and reopen                                    |
| `settings.own` | radiologist, tester, admin | profile, `user_state`                              |
| `stats.own`    | radiologist, tester, admin | reading intervals, statistics                      |
| `demo.reset`   | tester, admin              | `POST /api/demo/reset`                             |
| `api.docs`     | tester, admin              | `/api/docs`, `/api/openapi.json`                   |
| `diagnostics`  | admin                      | reserved                                           |

The rules are data in `modules/guard/config.yaml`; the same file also says which case statuses allow an act (`report.edit` while `unread` or `draft`; `report.reopen` while `on_hold`).

A case belongs to its assignee; a request for a case the user is not assigned to gets 403 `CASE_FORBIDDEN`.

## Request processing

Every route runs the same steps in this order (`server/http/route.ts`):

1. request id, security headers, `Cache-Control: no-store` (DICOMweb files and key images are privately cacheable instead);
2. method dispatch — 405 `METHOD_NOT_ALLOWED` with `Allow`;
3. session from the cookie — 401 `UNAUTHENTICATED`; capability — 403 `FORBIDDEN_ROLE`;
4. on every mutation, `Origin` must be this host — 403 `ORIGIN_MISMATCH`; `X-Dataset-Epoch`, when sent, must be the current epoch — 409 `DATASET_EPOCH_STALE` (the demo reset itself is exempt);
5. rate limit — 429 `RATE_LIMITED` with `Retry-After`;
6. params and query through their schemas — 422 `VALIDATION_FAILED`;
7. body: `Content-Type` must be JSON — 415; byte cap while streaming — 413 `PAYLOAD_TOO_LARGE`; nesting depth and value count before parsing — 422 `PAYLOAD_TOO_COMPLEX`; parse — 400 `MALFORMED_JSON`; schema — 422 `VALIDATION_FAILED`;
8. `Idempotency-Key` replay on routes that accept it;
9. the handler; then one JSON log line with `requestId`, `route`, `status`, `durationMs`.

All schemas are zod `.strict()`: an unknown field is a 422, not silently dropped. Every response carries `X-Request-Id`.

## Error contract

Every error has one shape:

```json
{
  "error": {
    "code": "REPORT_VERSION_CONFLICT",
    "debug": "baseSeq 4 is not the latest (6)",
    "requestId": "…",
    "issues": [{ "path": "document.content.3", "code": "…" }]
  }
}
```

- `code` — one of the codes below; the client maps it to a sentence from `strings.yaml`.
- `debug` — a short developer note; it never carries user data.
- `requestId` — the id of the log line for this request.
- `issues` — for validation errors, each failing path and its reason.

An unreachable database answers 503 `DATABASE_UNAVAILABLE`; anything unexpected answers 500 `INTERNAL_ERROR` and is logged at `error` level. A malformed, huge or deeply nested input is always a 4xx with a code, never a 500.

| Status | Code                       | When                                                                |
| ------ | -------------------------- | ------------------------------------------------------------------- |
| 400    | `MALFORMED_JSON`           | the body is not valid JSON                                          |
| 401    | `UNAUTHENTICATED`          | no session, or it expired or was revoked                            |
| 401    | `INVALID_PASSWORD`         | sign-in with a password no role accepts                             |
| 403    | `FORBIDDEN_ROLE`           | the role lacks the route's capability                               |
| 403    | `CASE_FORBIDDEN`           | the case is not assigned to this user                               |
| 403    | `ORIGIN_MISMATCH`          | a mutation without a same-origin `Origin`                           |
| 403    | `DEMO_RESET_DISABLED`      | `demo.resetEnabled` is off                                          |
| 404    | `NOT_FOUND`                | no such case, version, image or file                                |
| 405    | `METHOD_NOT_ALLOWED`       | the path exists, the method does not                                |
| 409    | `REPORT_VERSION_CONFLICT`  | `baseSeq` is not the latest; the body carries the latest version    |
| 409    | `SIGN_HASH_MISMATCH`       | the signed document's hash is not the latest version's              |
| 409    | `DATASET_EPOCH_STALE`      | the write was made against data from before a demo reset            |
| 409    | `HOLD_EXPIRED`             | Reopen after the hold ended                                         |
| 409    | `INVALID_CASE_STATUS`      | the act does not fit the case's status                              |
| 409    | `IDEMPOTENCY_KEY_REUSED`   | the same `Idempotency-Key` with a different request                 |
| 409    | `KEY_IMAGE_MISMATCH`       | a key image id reused with other pixels or for another case         |
| 409    | `VOICE_UTTERANCE_CONFLICT` | an utterance id or seq reused with other content                    |
| 413    | `PAYLOAD_TOO_LARGE`        | the body exceeds the route's byte cap                               |
| 415    | `UNSUPPORTED_MEDIA_TYPE`   | the body is not JSON                                                |
| 422    | `VALIDATION_FAILED`        | params, query or body break the schema                              |
| 422    | `PAYLOAD_TOO_COMPLEX`      | JSON deeper than 64 levels or with more than 50 000 values          |
| 422    | `INVALID_DOCUMENT`         | the report document breaks the document schema or its limits        |
| 422    | `NON_LATIN_TEXT`           | the report holds characters outside the allowed set                 |
| 422    | `UNKNOWN_KEY_IMAGE`        | the document names a key image that was not uploaded for this case  |
| 422    | `INVALID_IMAGE`            | the uploaded bytes are not a PNG or WebP of allowed size            |
| 422    | `REPORT_VALIDATION_FAILED` | Sign refused by the sign checks; `issues` lists the rules           |
| 423    | `REPORT_LOCKED`            | a write to a report on hold or signed                               |
| 429    | `RATE_LIMITED`             | the route class's limit, or the sign-in backoff                     |
| 429    | `LLM_DAILY_CAP`            | the deployment-wide daily cap of language-model calls is spent      |
| 500    | `INTERNAL_ERROR`           | an unexpected failure                                               |
| 502    | `LLM_FAILED`               | the language model failed, timed out or answered something unusable |
| 503    | `DATABASE_UNAVAILABLE`     | the database cannot be reached                                      |
| 503    | `AUTH_NOT_CONFIGURED`      | no password hash is set at all                                      |
| 503    | `LLM_NOT_CONFIGURED`       | the provider needs a key that is not set                            |

The codes are declared once in `modules/error/codes.ts` and shared by the server and the client.

## Headers

- **`Idempotency-Key`** (request) — the journal id of an offline write; the first response (below 500) is stored per user and key for 24 h and replayed on a retry
- **`X-Dataset-Epoch`** (request) — the dataset epoch the client loaded; an older one is refused
- **`Origin`** (request) — must be this host on every mutation
- **`X-Request-Id`** (response) — the request id, also in error bodies and the log
- **`Retry-After`** (response) — seconds to wait after 429 or 503
- **`Date`** (response) — the client derives the server clock from it (hold countdowns use server time)

## Routes

Routes marked idempotent accept `Idempotency-Key`.

- **POST `/api/session`** — sign in (public, rate class signIn)
- **DELETE `/api/session`** — sign out (session)
- **GET `/api/health`** — connectivity probe: the server answers and reaches its database (public)
- **GET `/api/me`** — the user, the session's role and capabilities (session, rate class read)
- **PATCH `/api/me`** — name on reports, portrait seed, handle, browser time zone (`settings.own`, rate class write, idempotent)
- **GET `/api/cases`** — one worklist page by keyset cursor, with per-status totals (`cases.read`, rate class read)
- **GET `/api/cases/{id}`** — case, patient, target, priors, latest version, key image URLs (`cases.read`, rate class read)
- **GET `/api/cases/{id}/level-maps`** — vertebra and disc labels of every series of the case (`cases.read`, rate class read)
- **GET `/api/cases/{id}/report/versions`** — version metadata, newest first, by cursor (`cases.read`, rate class read)
- **POST `/api/cases/{id}/report/versions`** — save a new version from `baseSeq` (201 / 409 / 423) (`cases.write`, rate class autosave, idempotent)
- **GET `/api/cases/{id}/report/versions/{seq}`** — one version with its document (`cases.read`, rate class read)
- **POST `/api/cases/{id}/report/sign`** — sign the latest version (`report.sign`, rate class write, idempotent)
- **POST `/api/cases/{id}/report/reopen`** — back to draft before the hold ends (`report.sign`, rate class write, idempotent)
- **POST `/api/cases/{id}/report/conclusion`** — Generate conclusion from version `baseSeq` (`cases.write`, rate class llm, idempotent)
- **POST `/api/cases/{id}/report/review`** — Review with AI: suggestions for the latest version (`cases.write`, rate class llm)
- **GET `/api/cases/{id}/report/pdf`** — PDF of a report version (`cases.read`, rate class read)
- **GET `/api/report/sign-rules`** — the sign checks as data, for the editor (`cases.read`, rate class read)
- **PUT `/api/key-images/{id}`** — upload a key image (PNG or WebP, base64, ≤ 2 MB), stored as WebP (`cases.write`, rate class upload, idempotent)
- **GET `/api/key-images/{id}`** — the stored WebP (`cases.read`, rate class read)
- **GET `/dicom-web/*` → `/api/dicom-web/{path*}`** — static DICOMweb: study search, series, metadata, frames (`cases.read`, rate class dicom)
- **GET `/api/state`** — every `user_state` key, for the first load on a device (`settings.own`, rate class read)
- **POST `/api/state/batch`** — apply key changes in order, each from its revision (`settings.own`, rate class write, idempotent)
- **POST `/api/reading-intervals`** — a batch of active-reading intervals (`stats.own`, rate class write, idempotent)
- **GET `/api/stats/pace`** — today's cumulative reads against the usual band (`stats.own`, rate class read)
- **GET `/api/stats/speed`** — actual against expected minutes, by hour and stretch length (`stats.own`, rate class read)
- **GET `/api/stats/secondlooks`** — second looks around Sign (`stats.own`, rate class read)
- **GET `/api/stats/reporting`** — prefill kept, AI suggestions applied, slowest reads (`stats.own`, rate class read)
- **GET `/api/stats/workload`** — cases and active time per day and week (`stats.own`, rate class read)
- **GET `/api/stats/bouts`** — work stretches and breaks of one local day (`stats.own`, rate class read)
- **POST `/api/demo/reset`** — the demo dataset back to its initial state (`demo.reset`, rate class reset, idempotent)
- **GET `/api/voice/sessions`** — the user's voice sessions, newest first (`cases.read`, rate class read)
- **GET `/api/voice/sessions/{id}`** — a session with a page of utterances and their steps (`cases.read`, rate class read)
- **POST `/api/voice/utterances`** — store an utterance with its steps (`cases.write`, rate class write, idempotent)
- **PATCH `/api/voice/steps/{id}`** — update a step's state (`cases.write`, rate class write, idempotent)
- **GET `/api/openapi.json`** — the OpenAPI document (`api.docs`, rate class read)
- **GET `/api/docs`** — Swagger UI (`api.docs`, rate class read)
- **GET `/api/docs/{asset}`** — the page's script and stylesheet (`api.docs`)

The ranged statistics routes take `?range=today|week|month|6months`.

### Selected bodies

`GET /api/cases` query: `status` (one or repeated: `unread`, `draft`, `on_hold`, `signed`), `q` (every word must appear in the patient name or accession, ≤ 200 characters), `sort`, `order` (`asc`, `desc`), `cursor` (opaque keyset cursor), `limit` (1–50, default 10).

`POST /api/cases/{id}/report/versions`:

```json
{ "baseSeq": 4, "epoch": 1, "kind": "edit", "document": { "type": "doc", "content": [] } }
```

`kind` is `edit` (default), `restore` or `conflict`. Answer 201 `{ version, status }`; 409 carries the latest version for the client's merge.

`POST /api/cases/{id}/report/sign`:

```json
{
  "seq": 5,
  "epoch": 1,
  "documentHash": "<sha-256 hex of the signed document>",
  "signals": { "lateralityFlags": 0, "aiSuggestionsAccepted": 1, "priorsViewed": 1 }
}
```

`POST /api/cases/{id}/report/reopen`: `{ "epoch": 1 }`.

`POST /api/demo/reset`: `{ "resetSettings": false }`; answers the new `{ datasetEpoch }`.

## Rate limits

Fixed windows counted in Postgres with one atomic upsert per request (`server/config.yaml` → `rateLimits`):

| Class      | Limit | Window | Keyed by             |
| ---------- | ----- | ------ | -------------------- |
| `signIn`   | 20    | 15 min | IP                   |
| `read`     | 1200  | 1 min  | user                 |
| `write`    | 300   | 1 min  | user                 |
| `autosave` | 120   | 1 min  | user and case        |
| `upload`   | 120   | 1 min  | user                 |
| `reset`    | 5     | 1 hour | user                 |
| `dicom`    | 6000  | 1 min  | user                 |
| `llm`      | 10    | 10 min | user                 |
| `llmDaily` | 300   | 1 day  | the whole deployment |

## Body size caps

Default 64 KiB per request (`http.bodyLimitBytes`). Routes with their own cap (`http.bodyLimits`):

- **`reportVersions.create`** — 1 MiB
- **`state.batch`** — 1 MiB
- **`keyImages.put`** — 3 000 000 bytes (base64 of a 2 MiB image)
- **`readingIntervals.create`** — 128 KiB
- **`voice.utterances.create`** — 64 KiB
- **`me.patch`** — 2 KiB
- **`session.create`, `report.sign`, `report.reopen`, `report.conclusion`, `report.review`, `demo.reset`, `voice.steps.update`** — 1 KiB

## Adding an endpoint

1. Define the route with `defineRoute` in a `routes.ts` of its server folder: method, path, summary, access, rate class, schemas, responses, handler.
2. Add a file under `pages/api` that re-exports the endpoint.
3. Add one line to `server/registry.ts`.

`server/test/registry.test.ts` fails when any of the three is missing, and the OpenAPI document picks the route up by itself.
