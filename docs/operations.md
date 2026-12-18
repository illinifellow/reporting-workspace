# Operations

How to run Reporting Workspace locally, configure it, load data, reset the demo, test it, read its logs and deploy it.

## Requirements

- Node.js 24 (`.nvmrc`), Yarn 1.
- Nothing else for a local run: the database is an embedded Postgres (PGlite) and storage is a local folder.
- For a deployment: a Vercel project, a Neon Postgres database, a private Cloudflare R2 bucket and, for the AI helpers, an Anthropic API key.

The local `.env` points at the stand's Neon database and R2 bucket, so a local run and the stand share one dataset: what a local session, a probe or an end-to-end run writes shows on the stand. Without `DATABASE_URL` and the R2 variables a local run uses its own embedded database and folder instead.

## Local run

```bash
cp .env.example .env
yarn install
yarn hash-password tester     # type a password, paste the printed line into .env
yarn local                    # install + next dev over HTTPS on port 3000
```

Open [https://localhost:3000](https://localhost:3000).

`yarn local` is `yarn install --non-interactive && yarn start`; `yarn start` is `next dev --webpack --experimental-https -p 3000`. HTTPS is needed because the session cookie uses the `__Host-` prefix (always `Secure`) and the viewer needs a secure context. Next.js creates a development certificate in `certificates/` on the first start (ignored by git).

### What the first start does

With `DATABASE_URL` unset, the server opens PGlite in `.data/pglite` (`server/config.yaml` → `database.pgliteDataDir`), creates the tables straight from `server/db/schema.ts`, and, because `database.seedPhantomWhenEmpty` is on and `seed_cases` is empty, fills it with generated phantom data:

- eight fictional patients (Jane Doe, Sherlock Holmes, Ellen Ripley, Marty McFly, Sarah Connor, Atticus Finch, Hercule Poirot, Mary Poppins) with lumbar or cervical spine MR studies, some with priors (`server/demo/phantom.yaml`);
- for every study a sagittal and an axial T2 series of synthetic slices, written as static DICOMweb files (series list, metadata, frames) into `.data/storage/dicom-web/` (`storage.localDir`);
- level maps for every series, a prefilled report per case, and six months of generated statistics history.

The phantom generator is deterministic and uses no input data. Delete `.data/` to start over. A database that already holds a snapshot is never touched by the phantom fill.

The `.data/pglite` folder can be open in one process only. Stop the dev server before pointing another tool (for example the snapshot loader) at the same folder.

## Environment variables

Every variable is optional for a local run. All are described in `.env.example`; `.env` is never committed (`.gitignore` keeps only `.env.example`).

- **`DATABASE_URL`** — Neon connection string (pooled URL from the Neon console); unset: embedded PGlite in `.data/pglite`
- **`AUTH_PASSWORD_HASH_RADIOLOGIST`** — argon2id hash of the radiologist password; unset: that role cannot sign in
- **`AUTH_PASSWORD_HASH_TESTER`** — argon2id hash of the tester password; unset: that role cannot sign in
- **`AUTH_PASSWORD_HASH_ADMIN`** — argon2id hash of the admin password; unset: that role cannot sign in
- **`R2_ENDPOINT`** — the account's R2 S3 API address, `https://<account id>.r2.cloudflarestorage.com` (dashboard → R2 → Settings → S3 API); unset: all four needed for R2; otherwise `.data/storage`
- **`R2_ACCESS_KEY_ID`** — R2 API token access key id
- **`R2_SECRET_ACCESS_KEY`** — R2 API token secret
- **`R2_BUCKET`** — bucket name
- **`LLM_PROVIDER`** — `anthropic`, `gemini`, `fake` or `claude-local`, one switch for every model call (conclusion, review, voice planner); unset: `llm.provider` in `server/config.yaml` (`fake`)
- **`ANTHROPIC_API_KEY`** — Claude Console key (Settings → API keys); unset with `anthropic` and no other Anthropic credentials: AI buttons answer 503 `LLM_NOT_CONFIGURED`
- **`GEMINI_API_KEY`** — Google AI Studio key (free tier works); unset: with `gemini`: AI buttons answer 503 `LLM_NOT_CONFIGURED`

With none of the three password hashes set, sign-in answers 503 `AUTH_NOT_CONFIGURED`.

### Language-model providers

- `anthropic` — the deployed stand (`LLM_PROVIDER=anthropic`, Claude Haiku). The Claude API through the official SDK with structured outputs. Model and effort come from `llm.anthropic` (`claude-haiku-5-5`, effort `low`); the review takes `llm.review.anthropicEffort` (`medium`) and, when set, `llm.review.anthropicModel`. A refusal or a cut-off answer fails with 502 `LLM_FAILED`; token usage of every call is logged.
- `gemini` — the Gemini API. The models in `llm.gemini.models` are tried in order; one that is missing, overloaded or out of quota passes the request to the next. A call slower than 15 s fails with 502 `LLM_FAILED`.
- `fake` — deterministic answers from the request text (the conclusion is "Findings summarised: " plus the first sentence of Findings; the review suggests one change). For tests and local runs without a key.
- `claude-local` — runs the `claude` command-line tool on a developer's own machine (`llm.claudeLocal`). It cannot work on a deployment.

Per user at most 10 calls in 10 minutes; the whole deployment at most 300 a day (`rateLimits.llm`, `rateLimits.llmDaily`).

## Passwords

Passwords are never stored or printed. Only argon2id hashes live in the environment.

```bash
yarn hash-password radiologist
```

Type the password (it is not echoed; it can also be piped in) and press Enter. The script prints:

1. the hash as is — paste it into a hosting dashboard (Vercel environment variables);
2. a ready `.env` line such as `AUTH_PASSWORD_HASH_RADIOLOGIST=\$argon2id\$v=19\$…`, with every `$` escaped as `\$`, because Next.js expands `$NAME` inside `.env` values and would cut an unescaped hash at its first `$`.

The role argument (`radiologist`, `tester`, `admin`) only names the variable in the printed line; the hash is the same either way. To change a password, generate a new hash and replace the variable; existing sessions stay valid until they expire or sign out.

## Demo data

### The seed

The initial demo state lives in the database itself, in the `seed_*` tables. It is filled once by a loader, never by migrations:

- locally and in tests, by the phantom generator (automatic on an empty embedded database);
- on the stand, by the private snapshot loader.

Nothing about the stand's cases (studies, reports, level maps) is in the repository. The repository holds only the loader and its conversion rules.

### Loading the private snapshot

The snapshot is a folder kept outside the repository: `snapshot.json` (patients, studies with series, cases with priors, the reports as sections of paragraphs, level maps as per-slice labels in image pixels) and a `dicomweb/` folder beside it with each series' metadata.

```bash
# into Neon (the stand)
DATABASE_URL='postgres://…' npx tsx --require ./scripts/yamlRequire.cjs \
  scripts/load-snapshot.ts <path-to-seed>/snapshot.json

# into a local embedded database (not the folder a running dev server holds)
npx tsx --require ./scripts/yamlRequire.cjs \
  scripts/load-snapshot.ts <path-to-seed>/snapshot.json --pglite .data/pglite-snapshot
```

Options:

- `--dicomweb <folder>` — where the series metadata is read for level-map geometry; default `dicomweb/` beside the snapshot;
- `--pglite <folder>` — load into an embedded database instead of `DATABASE_URL`.

The loader insists on exactly one target: `DATABASE_URL` or `--pglite`, never both or neither, so an unset variable never falls through to a local database by accident.

What it does, in one transaction: validates the snapshot against its schema; converts each report into the report document format (headings renamed by `server/demo/snapshot.yaml`, typographic characters normalised, then the server's own document and Latin-only checks); turns pixel label positions into patient coordinates from the DICOM metadata; replaces the `seed_*` tables; restores the working tables from them (every case `unread`, assigned to the default user, with one `prefill` version); raises `meta.dataset_epoch`. Every problem found is printed and the run exits non-zero with nothing written. Ids are deterministic, so a re-run yields the same rows. A re-run replaces the demo set.

The loader does not copy image files. The DICOMweb files must already be in storage under `dicom-web/studies/<StudyInstanceUID>/…` (series list as `series/index.json`, each series' metadata as `series/<SeriesInstanceUID>/metadata`, frames as `…/instances/<SOPInstanceUID>/frames/<n>`). Upload them to the R2 bucket with any S3-compatible tool, or copy them into `.data/storage/dicom-web/` for a local run.

### Demo reset

A tester or admin presses Settings → Data → **Reset demo data** (`POST /api/demo/reset`, `{ "resetSettings": false }`). In one transaction:

- report versions, key image records, reading intervals, read facts, voice logs and other work data are deleted;
- cases, statuses and prefilled reports are copied back from `seed_*`;
- the statistics become the generated six-month history again;
- the user's settings (`user_state`) are cleared only when `resetSettings` is true;
- `meta.dataset_epoch` grows, so any tab that loaded data before the reset has its stale writes refused and reloads.

Once the transaction commits, key image files no row points at are deleted from storage; DICOM files stay. Since the local run and the stand share the database and the bucket, one reset resets both. Restored cases keep a fixed arrival order spread over the last 12 hours (`demo.arrivalSpreadMinutes`). The reset is limited to 5 per hour per user and can be switched off with `demo.resetEnabled: false`.

## Database schema

The schema source is `server/db/schema.ts`, and until the first production release there are no migration files: when you change `schema.ts`, the change is applied to the database directly, because `database.schemaApply: push` in `server/config.yaml` makes drizzle-kit compare the live tables with the schema and run the difference (dropped or retyped columns included, logged as a warning). The embedded database does this every time the server opens it, and against Neon `yarn build` runs `scripts/schema.ts` before `next build` (by hand: `yarn db:schema`), so every deployment is in line with the schema first; without `DATABASE_URL` that step does nothing, and a failure stops the build.

```bash
yarn db:schema     # brings DATABASE_URL in line with schema.ts (push, or migrate when switched)
yarn db:generate   # writes a SQL migration into server/db/migrations (for the migrate mode)
```

The migration path stays ready for production: generate the first migration with `yarn db:generate`, set `database.schemaApply: migrate`, and from then on both the embedded database and `yarn db:schema` run the SQL files of `server/db/migrations` instead of pushing.

## Tests

```bash
yarn test                                   # every suite
yarn test modules/report                    # suites under a path
yarn test --findRelatedTests modules/report/merge.ts
```

`yarn test` is `NODE_OPTIONS=--experimental-vm-modules jest --maxWorkers=2`. The VM-modules flag is required: PGlite loads its WebAssembly through a dynamic `import()`, and `@react-pdf/renderer` and the avatar library ship ES modules only. Started without the flag, `jest.config.js` stops at once with that instruction. Two workers keep the machine usable.

Two jest projects share one config (built on `next/jest`, SWC transform, `.env` loading, YAML compiled the way webpack serves it):

- `client` — jsdom: components, modules, sagas, store (set-up in `test/clientSetup.ts`, helpers such as `test/renderWithStore.tsx`);
- `server` — Node: files under `server/` or named `*.server.test.ts`; each runs on a fresh in-memory PGlite database (`test/serverSetup.ts`).

The server suites (`server/test/`) call the real route handlers through `server/test/harness.ts`, so they test the API end to end: sign-in, sessions, the route layer (405, 401, 403, origin, epoch, 429, 413, 415, 422 depth and size, malformed JSON, extra fields), case reads, versions with 409 and 423, sign and hold, key image uploads (forged files, mismatched pixels), storage, DICOMweb, snapshot conversion, the phantom generator, statistics facts and metrics, the AI helpers on the fake provider, and the endpoint registry. Client suites cover the dock layout algebra, the merge, the laterality check, the validator, the outbox drain and journal, state sync, the keymap, the command layer, the caption builder, history grouping and difference, and the components.

### End-to-end suite

`yarn e2e` drives the running workspace in headless Google Chrome with Playwright. It expects the development server (`yarn start`, https://localhost:3000) to be up, and the three sign-in passwords in the shell that starts it:

```bash
export RW_PASSWORD_RADIOLOGIST=… RW_PASSWORD_ADMIN=… RW_PASSWORD_TESTER=…
yarn e2e                                  # the whole suite, both branches
yarn e2e:core                             # the critical chain only
yarn e2e:features                         # the features beside it only
yarn e2e e2e/specs/viewer.spec.ts         # one spec
E2E_BASE_URL=https://r.illinifellow.com yarn e2e   # against a deployed stand
```

The suite has two branches, one Playwright project each. `core` is the critical chain, what must hold for a radiologist to get through the day: open a task (`case.spec`), read the case (`viewer.spec`), edit and prepare the report (`report.spec`, `history.spec`, `assist.spec`, `keyimage.spec`), sign it (`sign.spec`), and complete it with the network, the AI helpers or the viewer's images away (`offline.spec`, `resilience.spec`). `features` (`e2e/specs/features/`) covers what is important but not critical, so a failure there names a broken feature rather than a blocked day: voice in Control and Dictate (`voice.spec`), the version history with its diff and restore (`history.spec`), the report checks (`checks.spec`), moving and removing key images across a reload (`keyimage.spec`) and the report PDF before and after signing (`pdf.spec`). The voice planner has its own unit tests and the phrase corpus; statistics, the command palette, settings, the dock layout, sign-in refusals and the demo reset are not tested end to end.

The features branch hears a recorded clip as its microphone (`e2e/fixtures/voice/phrase.wav`, speech followed by silence, fed through Chrome's fake capture device), so the level meter and the end of each phrase run as with a person speaking. Headless Chrome's speech service recognises nothing, so the browser's recogniser is replaced by a stand-in that delivers the words the test says (`e2e/support/speech.ts`); every phrase of the voice spec is one the workspace knows without the planner, and a planner request fails the test. The PDF spec reads the downloaded files with a small reader of its own (`e2e/support/pdf.ts`): header, page count, the text of the pages.

Before the first test the global setup waits until the sign-in page answers and signs every role in once (each from its own client address, so the server's per-address sign-in limit never slows a test). No test resets the demo data; the cases listed under `protectedCases` in `e2e.yaml` are never opened by a test browser, every request naming one is aborted.

What is configurable lives in `e2e/config/e2e.yaml`: the address, timeouts, the window size, the worker count (at most two, fewer when the machine is busy; `E2E_WORKERS` fixes it), the case each test owns, extra Chrome flags, and the console messages a page may show. Each test owns its case, so the tests of one project run side by side; the features branch reuses the core tests' cases and runs apart from them.

Every test fails on an unexpected console error, page error or failed request. The routes backed by a language model (conclusion, review) are answered by deterministic stand-ins in the browser (`e2e/support/models.ts`), so a run neither depends on the model's wording nor spends its quota; the conclusion stand-in still saves the new version through the server. One test makes a real call: `features/checks.spec` runs one real review per run and checks only that it finishes.

Each run writes into `e2e-results/<run stamp>/` (ignored by git): `summary.md` with every test's result, steps and durations, console and page errors and failed requests; the HTML report in `report/`; and a trace and screenshot of every failure in `artifacts/` (`npx playwright show-trace <trace.zip>`).

Other checks:

```bash
yarn typecheck   # tsc --noEmit
yarn lint        # eslint
```

## Logs

The server writes one JSON line per event (`modules/logger`): `info` and `debug` to stdout, `warn` and `error` to stderr. Fields: `time`, `level`, `msg`, plus structured ones such as `requestId`, `route`, `status`, `durationMs`, `code`. The route layer writes one line per request; an unexpected failure is logged at `error` with the request id that the client also receives in the error body. No request body, report text or personal detail is logged.

On Vercel these lines appear in the project's runtime logs and can be filtered by `requestId`. There is no error-tracking service.

## Deployment

The stand runs at [r.illinifellow.com](https://r.illinifellow.com) on Vercel, with Neon Postgres and a private Cloudflare R2 bucket.

### Setting one up

1. **Neon.** Create a project and database; copy the pooled connection string.
2. **R2.** Create a private bucket (no public access, no custom domain) and an API token with read and write rights on it. Upload the DICOMweb files under `dicom-web/` (see [Loading the private snapshot](#loading-the-private-snapshot)).
3. **Vercel.** Import the repository as a Next.js project on Node.js 24. Set the environment variables: `DATABASE_URL`, the password hashes you want (as printed by `yarn hash-password`, the unescaped form), the four `R2_*` variables, `LLM_PROVIDER=gemini` and `GEMINI_API_KEY`.
4. **First deploy.** Vercel runs `yarn build`: migrations against Neon, then `next build`.
5. **Data.** Run the snapshot loader against `DATABASE_URL` from your machine. A Neon database is never filled with phantom data.
6. Open the deployment and sign in.

Vercel deploys `master` on every push. There is no separate CI.

### What the build ships

- Next.js pages and API routes (serverless functions). `next.config.js` keeps PGlite and argon2 as external server packages, traces the migrations into every API function and the Swagger UI files into `/api/docs/[asset]`.
- Rewrites: `/dicom-web/*` → `/api/dicom-web/*`, `/cases/<id>` → `/?case=<id>`.
- Redirects: `/case/<id>` → `/cases/<id>` (permanent, query kept), so older links still open their case.
- Security headers on every response (`server/http/securityHeaders.js`): a Content-Security-Policy that allows the same origin only, plus `wasm-unsafe-eval`, workers and `blob:` for the viewer's image codecs and captured frames; COOP and COEP for cross-origin isolation, which the viewer needs for `SharedArrayBuffer`.
- The proxy (`proxy.ts`) sends a page request without a session cookie to `/login?next=<path>`; the API answers 401 on its own. Paths served without a session are listed once in `modules/routes/config.yaml`.

## Troubleshooting

- **"Sign-in is not set up"** — no `AUTH_PASSWORD_HASH_*` is set; generate one and restart
- **the right password is refused locally** — the hash in `.env` was pasted without `\$` escapes; use the `.env` line the script prints
- **jest stops with "Jest needs Node's VM modules"** — run `yarn test`, or set `NODE_OPTIONS=--experimental-vm-modules`
- **the loader says "Name exactly one target"** — set `DATABASE_URL` or pass `--pglite`, not both
- **the loader cannot open the PGlite folder** — a dev server holds it; stop it or load into another folder
- **AI buttons answer 503** — `LLM_PROVIDER=gemini` without `GEMINI_API_KEY`
- **AI buttons answer 429 `LLM_DAILY_CAP`** — the deployment's daily cap is spent; it resets after 24 h
- **a tab keeps reloading its data after a reset** — expected once: its writes carried the old dataset epoch
