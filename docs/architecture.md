# Architecture

Reporting Workspace is one Next.js 16 application (Pages Router): the pages, the API routes and the shared code live in one repository and deploy as one unit. This document describes how the code is organised and how its parts talk to each other.

## Repository layout

- **`components/`** — impersonal UI parts (button, dialog, select, switch, scrollbar, skeleton…): no store, no domain words
- **`modules/`** — one folder per domain: its components, slice, sagas, selectors, services, config and strings
- **`pages/`** — Next pages (`index.tsx` is the workspace, `login.tsx`, `pane/` for popped-out panes) and `pages/api`
- **`server/`** — the API: route layer, services, database, storage, auth, language model, OpenAPI
- **`store/`** — Redux wiring only: store factory, module registry, typed hooks, shared types, the server clock
- **`config/`** — product-wide configuration (`app.yaml`)
- **`scripts/`** — password hashing, applying the database schema, the demo snapshot loader
- **`public/`** — fonts and the service worker (`sw.js`)
- **`test/`** — jest set-up, transforms and test helpers

Imports go through `@/` (`@/modules/report/schema`), mapped to the repository root in `tsconfig.json`, webpack and jest. YAML files are imported as modules (`yaml-loader` in webpack, a transform in jest, `scripts/yamlRequire.cjs` for `tsx` scripts).

## Configuration-driven

Behaviour lives in YAML, code reads it. Every config file has a typed loader (`config.ts` beside it) that validates it once at load with zod or explicit checks and throws a message naming the file and key on any mismatch. Examples:

- `modules/workstation/config.yaml` declares the panes, the default dock arrangement, the narrow-window threshold and the pop-out size;
- `modules/shortcuts/config.yaml` declares the default key bindings and leader areas;
- `modules/settings/config.yaml` declares every settings section, its rows and preference defaults; one renderer draws them;
- `modules/report/config.yaml` declares the toolbar groups, autosave timings and highlight kinds;
- `modules/guard/config.yaml` declares access rules for the client and the server alike;
- `server/config.yaml` declares sessions, limits, rate limits, the hold length, the LLM provider and the statistics rules.

Interface text lives in `strings.yaml` per module, one block per locale (`en:` first). The locale list is `config/app.yaml` → `locales`; the first locale is the fallback. A language switch appears by itself once a second locale is listed.

## The client

### Store

Redux Toolkit with redux-saga. Domain redux lives in its module (`modules/<name>/reducer.ts`, `sagas/`, `selectors.ts`); `store/registry.ts` is the one list of modules, and the root reducer and root saga are built from it. Every slice has four sections: `data` (domain payload), `ui` (transient view state), `requests` (idle, pending, success, failure per request kind) and `errors` (last error code per request kind).

Registered modules: `assist`, `attention`, `boot`, `case`, `chunk`, `command`, `history`, `keyImage`, `laterality`, `notices`, `outbox`, `patient`, `report`, `settings`, `shortcuts`, `statesync`, `stats`, `status`, `tracker`, `uimap`, `user`, `viewer` (from `modules/ohifext`), `voice`, `winsync`, `worklist`, `workstation`.

Nothing of the workspace is drawn before the reader is known: the preloader (`modules/boot`) stays until the fonts are in and `GET /api/me` has answered; when that request fails, the page shows only "We couldn't load your account" with Try again.

In development every store change is written to the console with the whole state.

### Modules

- **`workstation`** — the shell: side bar, dock host, welcome screen, sync centre, status bar mount, pane registry
- **`dock`** — the dock engine: layout tree, measuring, resizing, drag and drop, folding, motion
- **`worklist`** — case list in batches by keyset cursor, tabs, search, sort, cards or table, keyboard cursor
- **`case`** — which case is open; `case/OPENED` is the signal every consumer listens to; `/cases/<id>` routing
- **`patient`** — the patient sheet under the open case
- **`viewer`** — the embedded OHIF viewer as one impersonal component
- **`ohifext`** — the workspace's OHIF extension and the bridge between OHIF and the store
- **`keyimage`** — the capture contract between the report and the viewer
- **`report`** — the editor, autosave, conflicts, tab lock, sign and reopen, key image nodes, the strip over the footer, the side panel with Checks and History
- **`history`** — version list (one row per version), the baseline of the change highlight, structural difference between versions
- **`validator`** — client side of sign checks plus non-blocking warnings
- **`signcheck`** — the sign rules, shared by client and server
- **`laterality`** — the deterministic laterality check and its fixes
- **`assist`** — Generate conclusion, Review with AI, Download PDF
- **`voice`** — recognition, the fast phrase grammar, the planner client, the Voice pane, the floating transcript and the microphone test
- **`outbox`** — the outbound journal in IndexedDB, its drain loop and the service worker registration
- **`statesync`** — mirrors settings, layout, shortcuts and worklist view to the server's `user_state`
- **`settings`** — preferences and the settings screen
- **`shortcuts`** — keymap, keyboard layer, leader sequences, Settings → Shortcuts views
- **`command`** — command catalogue, availability, the command saga and the palette
- **`stats`** — the Stats screen and its charts
- **`tracker`** — measures active reading per case and sends intervals
- **`winsync`** — the window family: panes popped out into browser windows, mirrored actions over `BroadcastChannel`
- **`attention`** — marks a pane out of sight (folded or closed) that has something to show, such as a background check result
- **`uimap`** — the live map of controls on screen, which voice uses to press a control by its name
- **`boot`** — the preloader and what every page waits for before it paints
- **`guard`** — the one place an access decision is made, from `modules/guard/config.yaml`
- **`reauth`** — renews a lapsed session in place over the workspace
- **`status`** — the status bar's message bus
- **`notices`** — toasts
- **`user`** — who is signed in, role and capabilities, the reader's picture
- **`theme`, `i18n`, `datetime`, `monoFont`** — theme, strings, date formats, the mono font loader
- **`http`** — the API client: JSON in and out, errors as `ApiRequestError`, the server clock offset
- **`storage`** — the browser's IndexedDB database (Dexie, version 5) and the one-time move of older `localStorage` keys into it
- **`chunk`** — retries a code chunk that failed to load and offers a reload
- **`error`** — error codes shared with the server and the error screens
- **`logger`** — one logger for the server and the browser
- **`routes`, `authReturnTo`, `navigation`, `surface`, `poll`, `caption`** — small shared helpers

### Components versus modules

A component in `components/` is impersonal: everything arrives through props (text, handlers, class names, CSS custom properties); it never imports the store and never names a domain. A module is the domain assembly bound to the store. Private components of a module live in its own `components/` folder.

## The shell and the dock

`modules/workstation` renders the black base layer: the side bar on the left, the dock (or a full-screen Settings or Stats) in the middle, the status bar at the bottom, the command palette on top.

The dock (`modules/dock`) keeps the arrangement as an immutable tree of splits and leaves (`layoutModel.ts`). It renders two layers: a skeleton layer of empty leaf slots that only establish geometry, and a content layer with one absolutely positioned box per pane, each mounted once and moved only by restyling it to its slot's measured rectangle. A pane therefore never remounts when it moves, folds or resizes, so the embedded viewer keeps its state. Seams snap lightly to configured shares (`snapShares`). Motion runs only while a move is in progress. A pane can be open, folded to a strip, closed (still mounted) or popped out.

Below `narrowWidth` (960 px) the shell keeps one pane open and folds the others into strips.

The arrangement, closed panes and popped-out panes persist in IndexedDB under `workstation.shell` and sync to the server (see [State sync](#state-sync)).

### Popped-out panes

`modules/winsync` runs a window family over one `BroadcastChannel`. The main window opens a pane in a browser window of its own (`/pane/<id>`), raises it when the pane is focused and learns from the channel when it returns or closes. Selected actions are mirrored to every window (preferences, shortcuts, the open case, the key-image contract), so a viewer in its own window captures frames for the report in the main window. Closing a case is mirrored too: a popped-out pane that needs a case shows "No case is open" while no case is open in the window family, instead of the last case.

## Commands: one path for every input

Every action of the workstation is a command (`modules/command/types.ts`), modelled on VS Code's commands: an id, an area, an optional argument schema, an availability rule over context keys, and a handler that returns actions. Each module declares its commands in its own `commands.ts`; `modules/command/catalog.ts` collects them.

Every input sends the same action, `command/INVOKE { id, args, source }`:

- a button built with `CommandButton` or `useCommand` (`source: pointer`);
- the keyboard layer (`modules/shortcuts/layer.ts`): chords and leader sequences;
- the command palette (`⌘K`);
- menus;
- voice (see [Voice](#voice));
- tests.

The command saga looks the command up, validates the arguments against its schema, checks availability and either runs the handler's actions or records a refusal (`command/REFUSED`) that the status bar explains. A button therefore never disagrees with its chord or its spoken phrase. An unavailable command's button is disabled, never hidden, and says why.

The keymap (`modules/shortcuts/keymap.ts`) is the configured bindings with the reader's overrides on top. Overrides are stored in IndexedDB and synced. Reserved browser chords are refused.

## Viewer embedding

OHIF Viewer 3.13.19 is vendored under `modules/viewer/ohif` (MIT licence kept) and built by the app's own webpack (`modules/viewer/build/webpack.js`): `@ohif/*` resolves to the vendored packages, OHIF's global stylesheets are scoped to the viewer's root class, its Tailwind and `rem` sizes are compiled at OHIF's root font size. It runs as a React component inside the page, not in an iframe.

- `modules/viewer` exposes `<Viewer studyUids instanceId />`, loaded with `next/dynamic` (`ssr: false`). Several viewers can share a page, each an OHIF instance with its own id.
- The data source is OHIF's DICOMweb client pointed at the same origin (`/dicom-web/*`, rewritten to `/api/dicom-web/*`).
- `modules/ohifext` is the workspace's OHIF extension: the look in both themes, toolbar commands, the hanging protocol (layout and series order from Settings → Viewer), level labels drawn on a canvas over each viewport, key image capture and the corner text.
- `modules/ohifext/adapter.ts` is the only code that talks to OHIF services and Cornerstone. It wraps each running instance in a `ViewerInstanceHandle` listed in `instances.ts`.
- `modules/ohifext/sagas` is the bridge: `case/OPENED` loads the case's studies and level maps into the `viewer` slice; OHIF events become `viewer/*` actions; `viewer/RUN` runs a command on the named or active viewer; `keyImage/CAPTURE_REQUESTED` captures a viewport and answers `keyImage/CAPTURED` or `keyImage/CAPTURE_FAILED`.

### Key image capture

The report asks for a frame (`keyImage/CAPTURE_REQUESTED` with the target position in the document); the extension renders the viewport without the level overlay and corner text, at the image's natural size, with the reader's window, rotation, flips and measurements; the capture meta (study, series, instance, frame, plane, side, level from the level map) builds the caption through `modules/caption` and its template in `config.yaml`. The report inserts the node, keeps the bytes in IndexedDB and queues the upload in the outbox before the version that references the image.

## The report

The editor is TipTap over a schema shared with the server (`modules/report/schema.ts` and `schema.yaml`). A report is ProseMirror JSON. A key image is a top-level `keyImage` block holding its id and one `caption` node; the pixels are a stored file referenced by id.

- **Autosave.** Every change reaches the store as `report/CHANGED`; after `changeDebounceMs` of quiet the settled document becomes one version (`POST …/report/versions` with `baseSeq`), sent through the outbox. The unsaved text is copied to IndexedDB after `draftWriteDebounceMs`, so a reload starts from it and saves it at once.
- **Conflicts.** A 409 brings the server's latest version. `modules/report/merge.ts` merges three ways (base, ours, theirs) over the canonical JSON with diff-match-patch. A clean merge is saved; otherwise the conflict dialog offers both texts with a side-by-side comparison.
- **Tab lock.** `modules/report/sagas/tasklock.ts` takes one Web Lock per case with `steal: true`, so the tab that opened a case last edits it. In a tab whose lock was taken every pane of that case is veiled ("Open in another tab") with "Edit here instead", which takes the lock back; the pane headers stay within reach.
- **Sign and reopen.** `modules/report/sagas/sign.ts` waits for the pending save, then queues `POST …/report/sign` with the seq, the SHA-256 of the document and the read signals. Offline, the sign waits in the journal. Reopen withdraws a queued sign or posts `…/reopen`; the server then adds a `reopened` version carrying the signed text unchanged, so History shows when the report went back to draft.
- **The editor bridge** (`modules/report/editor/bridge.ts`) lets sagas, commands, checks, AI and voice act on the open editor without holding it.
- **Highlights** (added text, re-check phrases) are decorations, never stored in the document. Added text is measured from the version before the reader's current editing sitting (`modules/history/baseline.ts`: the reader's own versions with no pause longer than `sittingGapMinutes`), so a reload keeps it. Resting the pointer on a re-check phrase for `highlightHoverMs` opens a note (`components/explainer`) with the remark and its proposed edits; a click opens its card in Checks.
- **Key image move.** A key image moves by the pointer, not the browser's drag and drop (the viewer's drag layer cancels a drop): press the frame, carry it along the drop line between top-level blocks, release (`followKeyImagePointer` in `editor/dropZone.ts`). Image and caption move as one block.

### The strip and the side panel

The **strip** over the footer (`modules/report/stripStack.ts`, `components/strip`) holds every message the report has at once, one row each: the past version on view, the check status, the case edited in another tab, a save problem, a key image being added, a passing notice. Rows that arrive together are ordered by `stripOrder` in `modules/report/config.yaml`; after that a row on screen keeps its place and a new row joins at the bottom, next to the footer. Text wraps instead of being cut, a click on a row's text opens its panel, and × hides a row until what it says changes.

The **side panel** (`components/sidePanel`) holds History or Checks. In a wide pane it stands at the right edge beside the text; in a narrow pane it sits at the foot, rising from below, with the text and the strip above it and the text field ending on its top edge. Its seam resizes it in both places. The toolbar and the footer cast the scroll shadows across the whole body, side panel and strip included; at the foot the panel also casts over the text while text remains below. Opening another case closes the panel.

- **History** (`modules/history`, `components/history`) lists every version as its own row, newest first, the newest marked Latest. Each row has two lines: the day and time, the characters added and removed and the key images; then the kind (Prefill, Restored, Not used, Generate conclusion, Signed, Reopened; a plain edit has none) and an excerpt of the changed words. A signed or reopened version is a record: viewing it offers Back to the latest, never Restore.
- **Checks** (`components/checks`) groups sign checks, validator warnings, laterality remarks and AI review suggestions as cards. Pointing at a card shows its place in the text. A card offers up to two proposed actions (`components/checks/proposals.ts`: add or fill a missing section, write a caption, add text beside an image; for laterality one Fix or the two sides to keep; for the review Apply) and Dismiss. Card and hover note read the same copy (`modules/report/explain.ts`) and are tied by one id (`checkIds.ts`). The panel closes by itself once its last check is resolved; a panel opened on an empty list stays open.

## Outbox: writes that survive the network

`modules/outbox` is the outbound journal. Every write the client makes (report versions, key image uploads, sign, reopen, reading intervals, `user_state` changes, voice log entries) is appended to an IndexedDB journal first and sent from there.

- **Lanes.** Each write belongs to a lane (one case's report, or one kind of state). Writes of one lane go strictly in order; lanes are independent. A write with a `supersedeKey` replaces earlier ones of the same key.
- **Drain.** One pass at boot, on every `outbox/KICK`, on the browser's `online` event and on a timer while something waits. A 2xx removes the write.
- **Failures** (`modules/outbox/failure.ts`). A transient failure (no answer, 408, 429, 5xx, or a code in `transientCodes` such as a key image still on its way up) is sent again by the journal with a growing pause (`retry` in `modules/outbox/config.yaml`), honouring `Retry-After`; no Retry button is offered anywhere. Any other refusal is permanent: sending it again would get the same answer, so it stops its lane and is never offered again. Its owner settles it or the reader discards it in the Sync panel. A report version refused as a conflict re-bases by itself when its text equals the server's latest, and opens the conflict decision when it differs (`modules/report/sagas/outbox.ts`). A notice of a refusal points to Sync only while the Sync panel is closed. Background writes (`backgroundKinds`, reading time) refused as invalid are dropped with a log line.
- **Idempotency.** Each write carries its journal id as `Idempotency-Key`; the server stores the answer and replays it on a retry, so a write sent twice applies once.
- **One sender.** A Web Lock keeps one tab of the browser sending at a time; a `BroadcastChannel` tells the other tabs the journal changed.
- **Offline detection.** While offline the client probes `GET /api/health`.
- **Service worker.** `public/sw.js` keeps the app shell (pages, scripts, styles, fonts) for opening offline and keeps every DICOMweb answer of a study once viewed in its own cache up to 2 GB, oldest first out. API answers are never cached by it.

## State sync

`modules/statesync` keeps four IndexedDB keys in line with the server's `user_state`: `settings.preferences`, `workstation.shell`, `shortcuts.overrides`, `worklist.view`.

- Each key carries the server revision this computer last saw. A change goes out through the outbox from that revision; the server applies it only if that is still its revision, else answers `stale` with its own value and time.
- At start, before any module reads a synced key, the client hydrates: server values win over a fresh browser; a key only this computer holds is sent up; a key with a waiting change goes out.
- A conflict (a change made on two computers) is resolved by time: the newer wins, the other is kept in the key's history (5 values) and a notice says which stands.

## Browser storage

`modules/storage` owns the browser's IndexedDB database `reporting-workspace` (Dexie, schema version 5). Its stores are `settings`, `meta`, `reportDrafts`, `keyImageOutbox`, `outbox` and `local`; the last holds small values of this browser that its windows share and the server never sees (the last signed-in person, the window family editing a case, voice phrases already carried out), one row per key with its write time, pruned by age. Every schema change is a new Dexie version with an upgrade, so a database left by any earlier version opens cleanly; raising `epoch` in `modules/storage/config.yaml` wipes every store once on every browser.

On each page load `migrateLegacyLocalStorage` (`modules/storage/legacy.ts`) carries the values older versions kept in `localStorage` into `local` (a row already there wins) and removes the old keys; `legacy.yaml` lists which keys move and which are dropped. The app itself no longer writes `localStorage`.

## Dataset epoch

`meta.dataset_epoch` grows on every demo reset. Every client write carries the epoch it loaded (`X-Dataset-Epoch` header or `epoch` in the body); the server refuses an older one with 409 `DATASET_EPOCH_STALE`, and the client drops its stale queue and reloads. A tab that loaded data before a reset therefore cannot write into the fresh dataset.

## The server

### Route layer

Every endpoint is a route definition (`server/http/route.ts`): method, path template, access (public, or a session with a capability), rate-limit class, zod `.strict()` schemas for params, query, body and every response, and a handler. `createEndpoint` turns the definitions of one path into the Next API handler of one `pages/api` file. `server/registry.ts` lists every endpoint by file, and a test fails when a file under `pages/api` is missing from it or exports something else. The OpenAPI document (`server/openapi/build.ts`) is built from the same definitions. Request processing order is described in [api.md](api.md#request-processing).

Next's body parser is off on every API route; `server/http/body.ts` reads the raw bytes with the route's cap and guards nesting depth and value count before parsing.

### Services

| Folder                 | Responsibility                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------- |
| `server/auth`          | password check (argon2id per role), sessions (hashed tokens, idle and absolute expiry) |
| `server/cases`         | worklist query, case detail, report versions, sign, reopen, hold finalisation          |
| `server/keyimages`     | key image upload checks, WebP re-encoding, storage                                     |
| `server/dicomweb`      | static DICOMweb from storage after the session check                                   |
| `server/levelmaps`     | vertebra and disc labels per series                                                    |
| `server/assist`        | Generate conclusion and Review with AI                                                 |
| `server/llm`           | the language-model adapter: `anthropic`, `gemini`, `fake`, `claude-local`              |
| `server/pdf`           | the report PDF (`@react-pdf/renderer`): organization header, signer line, signature    |
| `server/signatures`    | the report signature (HMAC) and its public verification                                |
| `server/organizations` | the seeded organization and its public logo                                            |
| `server/me`            | the profile: name, handle, title, read-only organization, time zone                    |
| `server/signcheck`     | the sign rules as data for the editor                                                  |
| `server/state`         | `user_state` with revisions                                                            |
| `server/intervals`     | reading intervals in batches, bout assignment                                          |
| `server/stats`         | read facts, daily roll-ups, metrics, generated demo history                            |
| `server/voice`         | the voice log: sessions, utterances, steps                                             |
| `server/demo`          | phantom generator, snapshot conversion, seed copy, demo reset                          |
| `server/db`            | Drizzle schema, migrations, the Neon or PGlite driver                                  |
| `server/storage`       | R2 or local-folder object storage                                                      |
| `server/epoch`         | the dataset epoch                                                                      |
| `server/openapi`       | OpenAPI document and Swagger UI                                                        |

### Database drivers

The local dev server and the stand run on the same Neon database and the same R2 bucket when `.env` carries the stand's `DATABASE_URL` and R2 variables, as it does now: every write from a local session, a probe or an end-to-end run lands in the data the stand shows.

`server/db/index.ts` gives one Drizzle instance over one of two drivers: Neon Postgres (`@neondatabase/serverless` WebSocket pool, so interactive transactions work) when `DATABASE_URL` is set, otherwise an embedded PGlite in `.data/pglite` that applies the schema itself on first use and fills itself with phantom cases when empty. Services never know which runs. Tests swap in an in-memory PGlite. There are no database functions or triggers: every rule is server code.

### Storage

`server/storage` is one adapter over Cloudflare R2 (S3 API, private bucket) or a local folder, with get, put, list and delete. DICOMweb files live under `dicom-web/studies/<study>/series/...` (the series list as `series/index.json`), key images under `key-images/<sha256>.webp`, organization logos under `organization-logos/`. Nothing in the bucket is public; files reach the browser only through routes: session-checked ones, and the public logo route `GET /api/organizations/{id}/logo`. A demo reset, once its transaction commits, deletes every key image file no row points at; DICOM files stay.

### Organizations, profile and signatures

- **Organization.** On boot `server/organizations/seed.ts` creates the organization when none exists with its logo key `organization-logos/<id>.png`, and puts every user without one into it. The logo file lives only in storage, put there once by hand; the repository holds no copy. Without it the public logo route answers 404 and the PDF header has no logo. No route writes organizations; the profile shows it read-only.
- **Profile.** `GET /api/me` gives the user (name, handle, professional title, organization, picture seed, time zone), the role and its capabilities; `PATCH /api/me` changes the name, handle, title (up to 40 characters, "MD", "MD, PhD"), picture seed and time zone, and refuses a body naming the organization. The default user's title is seeded from the config.
- **Signature.** On sign the server computes an HMAC-SHA256 keyed by `SIGNATURE_SECRET` (at least 32 characters) over the case id, version seq, SHA-256 of the canonical document, signer id, signer name with title and the signing moment. The payload and the signature id (the first 16 hex digits of the HMAC, `XXXX-XXXX-XXXX-XXXX`) are stored on the signed version. `GET /api/signatures/{id}` is public: it recomputes both and answers valid (signer, moment, organization, version, the first 16 hex digits of the document digest) or not valid, with no patient data. The page `/verify/<id>` (`pages/verify/[id].tsx`, `modules/verify`) shows the same verdict without a session on the sign-in page's card.
- **PDF.** The header carries the organization's logo (read from storage, left out when the file is missing), name, address and email (a placeholder when the author has none). A signed or on-hold PDF prints the signer as "John Doe, MD", the signing moment with date and zone (on hold also "May be reopened until <date>, <time> <zone>"), then the Signature ID, the first 16 hex digits of the document digest and "Verify at <base>/verify/<id>" in small Courier, with a QR code of that address on the right; `<base>` is `SIGNATURE_VERIFY_BASE_URL` (the public site, so a PDF made on any machine sharing the database points there), else the request origin.

### Language model

`server/llm` is one interface over several providers: `anthropic` (the Claude API, key in `ANTHROPIC_API_KEY`), `gemini` (Gemini API over REST with a JSON response schema, key in `GEMINI_API_KEY`; the configured models are tried in order when one is missing, overloaded or out of quota), `fake` (deterministic answers from the request text, for tests) and `claude-local` (runs `claude -p` on a developer's own machine; it fails on a deployment). The environment variable `LLM_PROVIDER` picks the provider for every model call (conclusion, review, voice planner); unset, `llm.provider` in `server/config.yaml` decides. Every call has the `llm.timeoutSeconds` limit unless its task sets its own. A failure answers 502 `LLM_FAILED`, a provider without its key 503 `LLM_NOT_CONFIGURED`. Prompts keep the report text in a separate `<report>` block so nothing in it reads as an instruction. Answers are validated (length, Latin-only, quotes must exist in the report).

**Review with AI** (`server/assist`) is a strict proofread. The prompt (`prompts.ts`) is a checklist of 14 problem classes of a spine MRI report: spelling, grammar, stray text, duplicated text, empty or missing sections, content in the wrong section, contradictions, levels that do not exist, a significant finding missing from the Conclusion (or a Conclusion item with no finding), laterality, units, unclear wording, inconsistent terms, formatting. Every instance is its own item, of kind `fix` (a replacement), `delete` (stray or duplicated text, empty replacement) or `remark` (no edit possible). A stray paragraph repeated word for word is addressed by its `blockIndex`, one deletion per copy, and Apply removes the whole block. Before the model, a deterministic stray-text check (`stray.ts`: keyboard mashing, vowel-less runs, repeated chunks, junk glued to a word) runs, and its findings lead the list. The review waits for the model at most `llm.review.timeoutSeconds` (60 s); when the model fails, the stray-text findings are answered alone. An item that applies at more than one place keeps no Apply.

## Statistics

The tracker (`modules/tracker`) measures active reading: time counts while a case is open, the tab is visible, the window focused and the last input younger than the idle threshold. Closed intervals go to the outbox in batches (`POST /api/reading-intervals`). The server assigns each interval to a bout (a continuous stretch; a gap of 15 minutes or more starts a new one).

On sign, the server writes one `case_reads` fact in the sign transaction (active and wall time, bout position, local hour and date in the reader's time zone, case mix, word counts, how much of the prefill survived, finding levels, second-look signals) and recomputes the `user_daily_stats` row of that date. `GET /api/stats/*` reads only facts and roll-ups; metrics are computed in memory (six months are a few thousand rows). A demo reset regenerates a deterministic six-month history (`server/stats/history.ts`).

## Voice

Voice is part of the product. `modules/voice` holds it on the client; the server keeps the voice log (`/api/voice/sessions`, `/api/voice/utterances`, `/api/voice/steps/{id}`) and the planner (`/api/voice/plan`). Its parts:

- recognition through the browser's Web Speech API (`recognition.engine: webSpeech`, `en-US` or `en-GB`), with end of phrase by the recogniser's final mark or a pause below a loudness threshold; the pause is the reader's end-of-speech setting;
- two modes, named Control and Dictate everywhere (ids `command` and `dictation`; Control by default). In Dictate a normaliser turns spoken punctuation, breaks and spine levels into report text ("L four five" → "L4–L5"); in Control phrases run commands. The mode phrases, old names and new, are understood in both;
- push-to-talk: the `voice.listen` chord (`Alt+Space` by default, rebindable in Settings → Shortcuts) listens while held and stops on release, in a text field too; holding the leader key (`Space`) outside a text field does the same;
- sessions follow the case: one voice session per case, reused on every open, and one general session without a case, chosen by themselves;
- a fast deterministic path (`grammar.yaml` plus every command's own title and short name) that understands control phrases, spoken edits and command names without the network;
- a planner (`POST /api/voice/plan`) for everything else: the language model gets the commands available now as tools with their argument schemas and answers with ordered steps or a question. Every step is checked on the server against the offered tools and again on the client against the command's schema and availability, then runs through `command/INVOKE`. Voice can only do what a click could;
- a control can be pressed by its spoken name through the live screen map (`modules/uimap`);
- a Voice pane with the session log, a floating transcript that glides into the pane and back, a loudness meter and a microphone test in Settings → Voice.

## Logging

`modules/logger` is shared by the server and the browser. On the server every call writes one JSON line: `info` and `debug` to stdout, `warn` and `error` to stderr, with `time`, `level`, `msg` and structured fields (`requestId`, `route`, `status`, `durationMs`, `code`). The route layer writes one line per request. Input data and personal details are never logged.
