# Instructions for agents

These are the engineering standards and product rules of Reporting Workspace. A team that follows them can build this project from an empty repository to its current quality and keep it there. Every rule below describes the code as it stands; when the code and this file disagree, fix whichever is wrong in the same change.

Read before changing a module: [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md), [docs/design-system.md](docs/design-system.md), [docs/validation.md](docs/validation.md), [docs/api.md](docs/api.md), [docs/operations.md](docs/operations.md).

## 1. Product

### 1.1 Who uses it

- The user is a radiologist who reads spine MRI studies and writes their reports. Interface copy and documentation call this person the reader or the radiologist.
- The working day is a queue: open the next case from the worklist, read the images with priors, correct the prefilled draft, place key images, run the checks, sign, move to the next case. Every surface serves that chain, and nothing may slow it down or break it.
- Design for long sittings on one or several monitors: keyboard first, voice second, pointer always available; quiet chrome, dense information, no surprises.

### 1.2 Surfaces

- **Worklist.** The reader's own cases, loaded in batches by keyset cursor; tabs, search, sort, a keyboard cursor; a table in a wide pane, cards in a narrow one; case counts in the status bar. The patient sheet sits under the open case.
- **Viewer.** The OHIF viewer embedded as a React component (not an iframe), vendored under `modules/viewer/ohif` and built by the app's webpack. Several instances may share a page. Priors open beside the target study; vertebra and disc level labels are drawn over each viewport from the series level maps. Hanging protocol, layout and series order come from Settings → Viewer.
- **Report.** A rich-text editor over one document schema shared with the server. Key images are top-level blocks with one editable caption each; the caption is built from the capture (study, series, plane, side, level) through a template in config. Images move by pointer along a drop line, image and caption as one block.
- **Key images.** The report asks the viewer for a frame; the frame is rendered at natural size with the reader's window, rotation, flips and measurements, without overlays or corner text; the bytes go to IndexedDB and are uploaded before the version that references them.
- **Autosave, versions, history.** Every settled change becomes an appended version. A reload restores the report exactly, including text typed since the last saved version. History lists every version as its own row, newest first, with time, characters added and removed, key images, kind and an excerpt. Signed and reopened versions are records: viewing one offers "Back to the latest", never Restore.
- **Conflicts.** Two tabs or two computers never overwrite each other silently. In one browser the tab that opened a case last edits it (one Web Lock per case, taken with steal); other tabs veil that case's panes and offer "Edit here instead". Between computers a stale save gets 409 with the latest version, a clean three-way merge is saved, and an unclean one opens the conflict dialog with both texts side by side.
- **Signing.** Sign waits for the pending save, sends the version seq and the SHA-256 of the document, and puts the case on hold for a configured period during which Reopen is possible; then it is final. The PDF carries the organization header, the signer with title, the signing moment with zone, the signature id, the document digest prefix and a QR code to the public verification page. `/verify/<id>` and `GET /api/signatures/{id}` answer valid or not valid without a session and without patient data.
- **AI check and conclusion.** Review with AI is a strict proofread returning items of kind fix, delete or remark, led by a deterministic stray-text check that still answers when the model fails. Generate conclusion replaces or appends the Conclusion section as its own version. The provider is chosen by `LLM_PROVIDER` (else `llm.provider` in `server/config.yaml`); a deterministic `fake` provider serves tests.
- **Checks panel.** Blocking sign checks, non-blocking validator warnings, laterality remarks and AI suggestions as cards with up to two proposed actions and Dismiss; pointing at a card shows its place in the text; a fix is one editor transaction, so Undo takes it back.
- **Voice.** Control and Dictate modes, push-to-talk, a Voice pane with the session log; see section 5.
- **Statistics.** The reader's own reading: active time per case, bouts and breaks, cases per day, read time, case mix. Facts are written in the sign transaction; daily roll-ups are recomputed from their sources so they never drift.
- **Settings.** Every section and row declared in `modules/settings/config.yaml`, drawn by one renderer. Settings, layout, shortcuts and the worklist view sync across computers.
- **Multi-window dock.** Panes resize, move, fold to a strip, close (still mounted) and pop out into browser windows that stay one family over `BroadcastChannel`. A pane never remounts when it moves, so the viewer keeps its state.
- **Narrow window.** Below the configured narrow width the shell keeps one pane open and folds the others into strips; every pane must stay usable at its narrowest size.
- **Offline.** Every write goes to an IndexedDB journal first and is sent from there; the app shell and viewed studies are cached by the service worker; work continues without a network and drains when it returns.
- **Status bar.** One status line on the left; on the right the slots `glance` (case counts, signed today, hold countdown), `leader`, `language`, `hint`.

### 1.3 Trust rules

- **Nothing is lost.** No keystroke, key image, sign or setting may disappear because of a reload, a crash, a lost network, a second tab, a second computer or a failed request. Every new write path goes through the outbox.
- **Signed is exactly what was signed.** The server refuses a sign whose document hash differs from the latest version (409 `SIGN_HASH_MISMATCH`). The signature is an HMAC over the case id, seq, document digest, signer, title and moment, stored on the signed version.
- **Signed reports are read-only.** The server refuses every write to a case on hold or signed (423 `REPORT_LOCKED`) and Reopen after the hold (409 `HOLD_EXPIRED`). The client disables the controls and says why; the server is the authority.
- **Every rule lives on the server too.** Client checks are a convenience; the same code (`modules/signcheck`, `modules/report/schema.ts`, `modules/guard`) runs on both sides.
- **The reader always knows the state.** Saving, saved, waiting offline, refused, conflict, on hold: each has a visible, plain-language state.

## 2. Architecture

### 2.1 Stack

- Next.js (Pages Router) with React, Redux Toolkit and redux-saga, TypeScript strict, Sass CSS Modules, YAML config and strings, zod, `react-icons` (Lucide set).
- Editor: TipTap over a ProseMirror schema declared in `modules/report/schema.yaml` and `schema.ts`.
- Server: API routes under `pages/api`, built from route definitions in `server/`; Postgres through Drizzle; S3-compatible private object storage or a local folder; PDF through `@react-pdf/renderer`.
- Browser storage: IndexedDB through Dexie (`modules/storage`). `localStorage` is never written; older keys are migrated once by `modules/storage/legacy.ts`.
- Tests: jest (client project on jsdom, server project on Node with in-memory PGlite) and Playwright for the end-to-end chain.
- Desktop shell: Electron wrapper in `electron/` around the same web app.

### 2.2 Repository layout

- `components/` — impersonal UI parts.
- `modules/<name>/` — one domain each: `reducer.ts`, `sagas/` or `sagas.ts`, `selectors.ts`, `services/`, `commands.ts`, `components/`, `config.yaml` with `config.ts`, `strings.yaml` with `strings.ts`, `test/`.
- `pages/` — the workspace, sign-in, popped-out panes, verification and `pages/api` (one file per path, built by `createEndpoint`).
- `server/` — route layer, services, database, storage, auth, language model, OpenAPI, server tests.
- `store/` — wiring only: store factory, module registry, typed hooks, shared types, the server clock.
- `config/app.yaml` — product-wide settings such as the locale list.
- `scripts/`, `public/`, `test/`, `e2e/` — tooling, static files and the service worker, jest helpers, the end-to-end suite.

### 2.3 Module ownership

- A domain's slice, sagas, selectors, services, commands, components, config and strings live in its module. Never put domain logic in `store/`.
- Register a new module in `store/registry.ts`; the root reducer and root saga are built from that list.
- Every slice has four sections: `data` (domain payload), `ui` (transient view state), `requests` (idle, pending, success, failure per request kind), `errors` (last error code per request kind).
- Slice names are one word. Action types start with a verb, the HTTP method when they request (`GET_TASKS`, `POST_VERSION`), domain events in past tense (`case/OPENED`).
- Modules talk through actions and selectors. `case/OPENED` is the signal for everything that depends on the open case.
- Every action of the workstation is a command (`modules/command`): id, area, argument schema, availability over context keys, handler returning actions. Buttons, chords, leader sequences, the palette, menus, voice and tests all dispatch `command/INVOKE`; a refusal becomes `command/REFUSED` and the status bar explains it. Never wire an action that bypasses the command layer.
- Only `modules/ohifext/adapter.ts` talks to viewer services; only `modules/report/editor/bridge.ts` lets sagas and commands act on the open editor.
- Access decisions are made in one place, `modules/guard`, from `config.yaml`, for client and server alike.

### 2.4 Components

- A component in `components/` is impersonal: text, values, handlers, class names and CSS custom properties arrive as props. It never imports the store, a module or the server (eslint enforces this), never names a domain, never owns a user-facing string.
- Name props for their role in the component (`tag`, `options`, `renderItem`), never for a consumer's subject.
- A container (pane, card, dialog, row) owns its affordances (dim, busy, veil, overflow) and obeys a flag plus copy from its caller.
- A module's private components live in its own `components/`; a second consumer moves one to `components/` and makes it impersonal.
- Test: would it work unchanged in another project? If not, it is a module.

### 2.5 Server routes

- Every endpoint is a route definition (`server/http/route.ts`): method, path, access (public or a session with a capability), rate-limit class, zod `.strict()` schemas for params, query, body and every response, and a handler.
- List every `pages/api` file in `server/registry.ts`; a test fails when one is missing. The OpenAPI document is built from the same definitions; never write it by hand.
- Processing order is fixed: request id and security headers, method (405), session (401) and capability (403), same-origin `Origin` on mutations (403), dataset epoch (409), rate limit (429), params and query (422), body media type (415), byte cap while streaming (413), depth and value count before parsing (422), parse (400), schema (422), idempotency replay, handler, one log line.
- Next's body parser is off on every API route; `server/http/body.ts` reads the bytes with the route's cap.
- One error shape everywhere: `{ error: { code, debug, requestId, issues? } }`. Codes are declared once in `modules/error/codes.ts`; the client maps each to a sentence from `strings.yaml`. `debug` never carries user data.
- Status codes carry meaning: 4xx for anything the caller can fix, 409 for state conflicts, 423 for locked reports, 429 with `Retry-After`, 502 for a failed model, 503 for an unavailable dependency. Bad, huge, malformed or deeply nested input is always a 4xx with a code, never a 500. A 500 `INTERNAL_ERROR` means a bug and is logged at `error`.
- Limits live in `server/config.yaml`: byte caps per route, `http.maxJsonDepth` (64) and `http.maxJsonNodes` (50 000). Every id is checked for format, every string has a length limit, every list a size limit.
- A case that exists but belongs to another user answers 403 `CASE_FORBIDDEN`; one that does not exist answers 404.
- Mutations from the outbox carry `Idempotency-Key`; the server stores the first answer below 500 per user and key and replays it, so a write sent twice applies once.
- Every client write carries the dataset epoch; an older epoch is refused with 409 `DATASET_EPOCH_STALE`.
- Security headers on every response: same-origin CSP (plus what the viewer's codecs need), COOP and COEP. Paths served without a session are listed once in `modules/routes/config.yaml`.

### 2.6 Data model

- One schema source: `server/db/schema.ts` (Drizzle), which also yields the row types. No database functions or triggers; every rule is server code.
- Report versions are append-only. The case points at its `latest_seq`; the report is never a field of the case. A version is accepted only on top of the latest: lock the case row, check `baseSeq = latest_seq`, insert `seq = baseSeq + 1`, move `latest_seq` and `status` in one transaction.
- Version kinds say what produced them: `prefill`, `edit`, `restore`, `conflict`, `conclusion`, `signed`, `reopened`. Reopen appends a `reopened` version carrying the signed text unchanged.
- Derived values (`plain_text`, version stats, `document_hash`) are computed by the server, never supplied by the client.
- Lifecycle: `unread → draft → on_hold → signed`, with Reopen from `on_hold` back to `draft` before `hold_until`. Expired holds are finalised by one indexed UPDATE that runs before every read or write; there is no background job.
- Key images are stored once by content hash (`key-images/<sha256>.webp`); a stored file never changes. Same id and pixels is a no-op; same id with other pixels or another case is 409.
- Client-generated ids (UUIDv7 for key images, voice sessions, utterances, intervals) make replays insert nothing twice.
- All timestamps are `timestamp with time zone`. Statistics compute local values from the user's time zone at insert.
- Schema changes: until the first production release the schema is pushed (`database.schemaApply: push`); after it, generate SQL migrations with `yarn db:generate` and switch to `migrate`. A schema change requires a server restart.

### 2.7 Storage

- Postgres for every record; an embedded PGlite in `.data/pglite` when no `DATABASE_URL` is set; in-memory PGlite in tests. Services never know which driver runs.
- Object storage for DICOMweb files, key images and organization logos. Nothing in the bucket is public; files reach the browser only through session-checked routes and the public logo route.
- Browser: one IndexedDB database (`modules/storage/db.ts`). Every schema change is a new Dexie version with an upgrade that opens any database an earlier version left. Raising `epoch` in `modules/storage/config.yaml` wipes every store once.
- Synced keys (`settings.preferences`, `workstation.shell`, `shortcuts.overrides`, `worklist.view`) live in IndexedDB and in the server's `user_state` with revisions; `modules/statesync` keeps them in line.

### 2.8 Configuration first

- Every timing, limit, size, threshold, list, rule, toolbar group, column, pane, settings row, shortcut and chart geometry is a key in a YAML file, read by a typed loader (`config.ts` beside it) that validates it once with zod or explicit checks.
- A missing or malformed key throws a message naming the file and the key. Never hide a missing key with `?? <literal>`, a fallback constant or a copied value.
- Read a value from its one source; never duplicate a constant in code, tests or styles.
- Interface text lives in each module's `strings.yaml`, one block per locale (`en:` first). The locale list is `config/app.yaml` → `locales`; the first locale is the fallback.
- Text built by code (captions, sentences from data) lives in its own module with a hand-editable template (`{placeholders}`, flat keys).

### 2.9 Environment

- Code is environment-agnostic: no identifier, constant, type or branch named after an environment. Differences come only from environment variables.
- Secrets live only in environment variables. Every variable is listed, with no value and a comment (what, where to get it, what happens if unset), in `.env.example`, updated in the same commit that adds it. `.env` is never committed.
- Local and deployed servers may share one database and bucket. Treat every write from a local session, probe or test as a write to real data.

## 3. UI and design system

### 3.1 Tokens

- Every colour, spacing, radius, size, duration, easing, opacity and layer is a CSS custom property in `pages/styles.scss`. Components read tokens; call sites adjust through a custom property or a class name.
- Colour tokens are roles (`--groundColor`, `--panelColor`, `--fieldColor`, `--hoverColor`, `--pressedColor`, `--textColor`, `--secondaryTextColor`, `--mutedTextColor`, `--lineColor`, `--accentColor` and variants, `--errorColor`, `--warnColor`, `--infoColor`, chart series and steps). A new need reuses a role; never add a shade or an ad-hoc `color-mix` for one problem.
- Two themes on `data-theme`: `graphite` (dark, default) and `milk` (light), one accent. The server render reads the theme cookie, so the first paint is right. Every screen is checked in both.
- Stacking uses the named layers (`--layerPopover`, `--layerToast`, `--layerDialog`…); never a raw `z-index`.

### 3.2 Spacing and shape

- One spacing scale: the unit `--u` (2 px) and `--s1`…`--s6` (4, 8, 12, 16, 24, 32 px). Every padding, margin, gap and inset comes from it.
- Containers that share an edge keep equal insets to it. Panes use `--panePadding` on every side; the gap between panes is `--paneGap`.
- Measure visible edges, where a surface visibly ends, not layout boxes. An element without a plate (avatar, bare icon, text) aligns by its visible edge so its inset matches the insets around it.
- Radii: `--radiusTile` for tiles, panes and controls, `--radiusControl` for items inside them, `--radiusRound` for pills and avatars, `--radiusSmall` for marks. Nested shapes follow the outer radius minus the inset.
- Icons and dots beside text sit on the text's optical centre, never on its baseline.

### 3.3 Type

- Text face `--textFont` for words; mono face `--monoFont` for values the eye compares: numbers, dates, times, durations, counts, ids, accession numbers, the status bar, chart figures. A label with a value keeps the label in the text face (`modules/i18n/valuetext.tsx`).
- Sizes come from the four steps `--textCaption`, `--textBody`, `--textTitle`, `--textDisplay` through role tokens (`--textPaneTitle`, `--textControl`, `--textMeta`, `--textChip`); the reader's text size setting scales the body.
- Chips use `--chipFont` at `--textChip`, smaller than body text.

### 3.4 Controls

- Icon buttons: a square box `--iconButtonBox` with a centred glyph `--iconButtonGlyph`, spaced by `--iconButtonGap`, no margins. Idle: bare glyph at `--iconIdleOpacity`, no plate, border or shadow; hover: full opacity; active or toggled: accent; disabled: `--opacityDimmed`.
- A control's default size lives in its own stylesheet as a token, so neighbours of one kind match.
- An unavailable control stays in place, disabled, and its hint says why (permission, case status, no network, no case open). Never hide it. Only controls of an absent surface vanish.
- Controls never shrink to fit. What does not fit folds, least important first, into a "⋯" menu (`components/foldbar`) shown only when something folded; the primary action never folds.
- Hover styles only on interactive elements. Static cards and tiles get none.
- No native `title` tooltips. Hints show in the status bar's `hint` slot after the pointer rests (`components/hoverHint`).
- Only content is selectable (report text, history, patient data, ids, error texts); chrome is not.
- An icon names the control's subject in the reader's terms.

### 3.5 Layout and state

- A state change never moves the layout. Hover, focus, saving, editing, errors and confirmations change only what is inside a box already sized for them; captions and errors float or use space reserved at rest.
- Nothing overflows its pane at any width the dock allows.
- Every element that appears or disappears animates with the shared motion tokens (`--durationFast`, `--durationBase`, `--durationSlow`, `--easeStandard`, `--easeEmphasized`, `--motionEnter`, `--motionExit`). Animation runs only while something moves, and a moving block moves whole.
- Scroll shadows appear only while content is scrolled under the bar that casts them: the toolbar or header at the top, the footer or pane edge at the bottom. Use the shared scroll-driven mechanism; never one per component.
- One floating scrollbar (`components/scrollbar`, `components/scroller`) over a natively scrolling box.
- No left accent stripes on toasts, cards or rows; use an icon, a tint or whole-element colour.
- A lone group carries no heading.
- No explanatory text lines added to panes unasked; a read-only pane dims.

### 3.6 Colour meaning

- Green and teal mark only a positive outcome (saved, signed, passed, copied). Anything in progress, pending or running uses the accent.
- Error, warning and info use their role tokens and their surface variants, never a new tint.

### 3.7 Feedback

- Toasts (`modules/notices`) always time out: a plain notice after `shownMs`, a sticky or waiting one after `longestMs` at the latest. No notice stays forever.
- The status bar holds one status line: what runs now, else what just happened, else offline writes waiting, else the open report's saving state. Its slots fold in configured order as it narrows; the status line truncates last.
- A message holds the status line for `messageHoldMs` while a case is open, then the report state takes it back.

### 3.8 Loading

- Nothing of the workspace is drawn before the reader is known: the preloader (`modules/boot`) stays until fonts are loaded and `GET /api/me` answers; a failure shows only the error with Try again.
- Skeletons (`components/skeleton`) are filled shapes that read the same tokens as the content they sketch, breathe with one shared animation, and are inert (no hover, no pointer cursor, no selection, hidden from assistive technology). Real content replaces them in the same box with no jump.
- A skeleton changes in the same commit as what it sketches.
- A code chunk that fails to load is retried, then a reload is offered (`modules/chunk`).

### 3.9 Copy

- Interface text is polite, plain and complete: a placeholder says what to write, a confirmation says what was received and what happens next, an error apologises and says what to do. No clipped slang, no vague single words.
- Read every new string beside its neighbours. Name buttons and states the same way everywhere.

### 3.10 Styles

- CSS Modules (Sass) only: `className={styles.x}`, no inline styles, no CSS-in-JS.
- One root class named after the component, the stylesheet one tree mirroring the markup. camelCase classes; modifiers `_active`, `_disabled`. Top-level exceptions only for portalled subtrees, keyframes and `:global`, each with a one-line comment.
- CSS first: every visual state CSS can express (`:hover`, `:focus-visible`, `:has()`, data attributes, custom properties, container queries, scroll timelines) stays out of React state. No `onMouseEnter`, `onFocus` or `onBlur` handler whose only effect is a class or style.
- No wrapper element for its own sake: group with fragments, draw decoration with `::before` and `::after`, space with `gap` and grid.
- Never duplicate DOM to fake a visual effect; use blend modes, masks, clip-path or scroll timelines on the one real element.
- `rem` values keep at most two decimals; `prefers-reduced-motion` is not branched on.

## 4. Reliability and observability

- Every failure reaches the reader as a toast, a strip row in the report, a status line or a notice, with what happened and what to do. Silent failure is a defect.
- Every failure is logged. The server writes one JSON line per event through `modules/logger` (`info`, `debug` to stdout; `warn`, `error` to stderr) with `time`, `level`, `msg`, `requestId`, `route`, `status`, `durationMs`, `code`. The route layer logs every request. Request bodies, report text and personal details are never logged.
- No empty `catch`. A caught error is handled, reported to the reader, logged, or rethrown with context.
- Errors are descriptive: what failed, what was expected, what was received.
- The outbox (`modules/outbox`) carries every client write: report versions, key image uploads, sign, reopen, reading intervals, `user_state` changes, voice log entries. Writes of one lane go strictly in order; lanes are independent; `supersedeKey` replaces older writes of the same key.
- Transient failures (no answer, 408, 429, 5xx, configured `transientCodes`) are retried by the journal with growing pauses, honouring `Retry-After`. The retry is announced once per outage, never per attempt. No Retry button is offered.
- A permanent refusal stops its lane and is never sent again; its owner settles it or the reader discards it in the Sync panel. Background writes refused as invalid are dropped with a log line.
- One tab per browser drains the journal (Web Lock); a `BroadcastChannel` tells the others it changed. While offline the client probes `GET /api/health`.
- Conflicts resolve as follows: a report version refused as stale re-bases by itself when its text equals the server's latest, merges three ways when it differs, and opens the conflict dialog when the merge is not clean. A synced setting changed on two computers keeps the newer value, stores the other in the key's history and shows a notice.
- A write made against data older than a demo reset is refused by epoch; the client drops its stale queue and reloads.
- The language model has a timeout per task and a deployment-wide daily cap; its failures answer 502 or 503 with codes the client explains. Prompts keep report text in a separate block, and answers are validated (length, allowed characters, quotes that exist exactly once) before anything touches a document.
- Report text holds the allowed Latin set only; the editor filters inserted text and the server refuses anything else (422 `NON_LATIN_TEXT`).
- No user input reaches `dangerouslySetInnerHTML`; the document renders only through the editor schema.

## 5. Voice

- Voice is part of the product, held in `modules/voice` on the client and `server/voice` on the server. It can do only what a click could: every step runs through `command/INVOKE` and is checked against the command's schema and availability.
- Two modes, named Control and Dictate everywhere (ids `command` and `dictation`); Control by default. Mode phrases are understood in both modes.
- Push-to-talk: the `voice.listen` chord listens while held, also in a text field; holding the leader key outside a text field does the same. End of phrase comes from the recogniser's final mark or a pause below the loudness threshold set by the reader.
- Dictation lands at the editor's caret. A normaliser turns spoken punctuation, breaks and spine levels into report text ("L four five" becomes "L4–L5").
- In Control, a fast deterministic path (`grammar.yaml` plus every command's title and short name) runs known phrases without the network. It is a shortcut only; it never grows into a list of features.
- Everything else goes to the planner (`POST /api/voice/plan`), which acts like a person at the workstation: it gets the commands available now as tools, a small snapshot of the workspace (listed cases, open case and studies, screen, focused pane, mode, text before the caret), the live map of controls on screen (`modules/uimap/snapshot.ts`) and the map of every reachable place (`modules/uimap/appmap.ts`, built from the app's own declarative sources). It answers ordered steps or a question. When a control is not on screen it opens the place first and returns the rest; the next round carries the fresh screen. Steps and rounds are capped in config.
- Steps are checked on the server against the offered tools and again on the client. Nothing beyond that snapshot leaves the browser.
- Sessions follow the case: one voice session per case, reused on every open, and one general session without a case. Utterances and steps are logged through the outbox and shown in the Voice pane with their status; a floating transcript glides into the pane and back.
- Voice is tested by its phrase corpus (`modules/voice/test/eval/corpus.yaml`, evaluated by `eval.test.ts`), unit tests for grammar, dictation and sagas, and the end-to-end features branch (`e2e/specs/features/voice.spec.ts`: the microphone fed a recorded clip, a recogniser stand-in for the words, only phrases known without the planner). Every misunderstood phrase found becomes a corpus entry.

## 6. Code style

### 6.1 Language and types

- TypeScript strict everywhere. No unjustified `any`, no `as unknown as`, no unsafe casts in product code; narrow with zod or type guards.
- Validate at every boundary: zod on the server edge, schemas for config, guards for IndexedDB values and messages between windows.

### 6.2 Imports and naming

- Imports go through `@/`; `./` only for a sibling in the same module. eslint refuses parent-relative imports.
- Folders, files, top-level slice keys and the root CSS class are one word and agree (`block/`, `block/index.module.scss`, `.block`). Module entry is `index.ts(x)`. File names never start with a capital or contain dashes.
- Identifiers are fully descriptive, with no abbreviations (`fieldRegistration`, not `fldReg`); loop indices are `index` or `itemIndex`, never `i`.
- Module-level constant values are `UPPER_SNAKE_CASE`. Redux action types start with a verb.
- JSX string attributes go in braces: `type={"button"}`.
- Rename when meaning changes; never start an unasked rename wave.

### 6.3 Documentation in code

- JSDoc is mandatory: a block at the top of every file, and one per exported symbol stating what it is, why it exists, what it belongs to and its full contract (fields, events, callbacks, side effects, every throw and its condition), one `@param` per parameter (type, purpose, permitted values, behaviour on missing or invalid input) and a complete `@returns`.
- Few words, full contract. Update JSDoc in the same edit as the code; stale JSDoc is a defect.
- Test files carry a file block naming the area and the breakage caught; each test says what behaviour it pins.
- Comments describe the code as it is. No "was", "previously", "now uses", "moved from", no history and no rationale for a past state.
- Code, comments, names and tests are in English and never cite people, chats, tickets or outside sources.

### 6.4 Formatting

- Every written file is run through the project's Prettier; Format Document must change nothing.
- Modern patterns: arrows, destructuring, ternaries, fewest braces. Minimal blank lines: none after `{` or before `}`, never two in a row, one between top-level declarations.

### 6.5 Craft

- Native, documented mechanisms first. Find the existing mechanism before adding one; add a general one rather than a special case.
- No crutches: no special-case guard beside a general mechanism, no guessed size the element could measure, no copied constant, no ad-hoc state on a DOM element, no observer or listener that is never disconnected, no rule computed in two places. If the clean path is impossible, stop, explain the trade-off and wait for a decision.
- Read runtime values at runtime (`getComputedStyle`), never assume defaults.
- Third-party fixes go upstream; a local patch (`patches/`) is a temporary bridge tied to that fix.
- No dead code, unused exports, leftovers, debug logs or temporary files. Remove what a change makes obsolete in the same change.
- Expose only what consumers need. Less code at equal clarity wins.
- One-off tools and their outputs stay outside the repository; it holds only what the product runs, builds or tests.

## 7. Testing

- Test behaviour the reader would feel: lost text, a wrong report, a broken save, a wrong signature, wrong access, a crash. Never pin implementation details (a field set by a reducer, a literal string, a getter).
- Prefer integration over isolated units: realistic data through the whole path. Lock deterministic results as obtained; test non-deterministic ones by invariants.
- Server suites (`server/test/`) call the real route handlers through `server/test/harness.ts` on a fresh in-memory PGlite. Every route gets its contract tested: success, 401, 403, origin, epoch, 409, 413, 415, 422 (depth, size, unknown fields, malformed JSON), 423, 429, idempotent replay.
- Client suites run on jsdom with `test/renderWithStore.tsx`: dock layout algebra, merge, laterality, validator, outbox drain and journal, state sync, keymap, command layer, caption builder, history, components.
- The language model is the `fake` provider in jest and deterministic stand-ins (`e2e/support/models.ts`) in end-to-end runs. The review has its own evaluation corpus (`server/test/reviewEval/corpus.yaml`).
- Every bug fixed gets a regression test that fails before the fix. A test broken by an intended change is rewritten in the same commit; a test that caught an unintended regression is a bug signal, never a reason to edit the test.
- End-to-end (`e2e/specs`, Playwright, headless Chrome against the running server) has two branches, one Playwright project each (`yarn e2e:core`, `yarn e2e:features`). `core` is the radiologist chain, what must never break: open a case (`case.spec`), read it (`viewer.spec`), prepare the report including a key image and the AI helpers (`report.spec`, `history.spec`, `assist.spec`, `keyimage.spec`), sign (`sign.spec`), the whole journey (`journey.spec`), and resilience: reload, second tab, failed save, offline, bad input, missing viewer images (`offline.spec`, `resilience.spec`). `features` (`e2e/specs/features/`) covers important features beside the chain: voice in Control and Dictate, the version history with diff and restore, the report checks, moving and removing key images across a reload, the report PDF before and after signing.
- Every end-to-end test owns its case, fails on any unexpected console error, page error or failed request, never resets the demo data and never opens the cases listed under `protectedCases` in `e2e/config/e2e.yaml`.
- Run only tests related to the change: `NODE_OPTIONS=--experimental-vm-modules npx jest --maxWorkers=2 --findRelatedTests <changed files>`. The full suite and the end-to-end suite run only when explicitly requested. At most two workers.

## 8. Workflow

### 8.1 Planning

- Cut work into small tasks. Each has a written brief: goal, expected result, files involved, limits, how it will be checked.
- Read every file before changing it and follow the patterns already in the codebase.
- Treat a requirement as a result to reach, not a literal instruction. If literal compliance gives a worse result, say so with facts and propose the better path.
- A defect report is an example of a class: find the cause, fix every instance project-wide, and report the full set.
- Reproduce a suspected cause in the running app and observe the mechanism before changing code; the same reproduction must pass afterwards. No reproduction, no code change.

### 8.2 Verification

- Before reporting a task: `yarn typecheck`, the related jest tests, and for anything visible, headless screenshots and measurements of the running app (both themes, the widths the change touches).
- When matching an agreed look, screenshot the target and the build in the same state and size, compare element by element, and fix every difference.
- An approved look or behaviour is a baseline. After any later change, check the approved spots it could touch; a regression is fixed before anything else.
- Measure insets, alignment and centring numerically; do not judge them by eye.
- Checks run headless against the running development server; never start a second server or run a production build beside it.

### 8.3 Data safety

- Never write to real user data. Probes and tests work only on cases they created or own and abort every other write.
- Sign in once per session and reuse it; the sign-in rate limit is shared.
- Never revert, delete or overwrite uncommitted work you did not make; stage only your own hunks.

### 8.4 Commits

- One commit per task. Later fixes to an unpushed task are folded into its commit.
- The message is a flat list of bullets, one blank line between them, no title line and no prefixes. Each bullet is a lowercase present-tense imperative verb for what was done to the code (add, fix, rework, remove, unify, speed up), saying what and why at a high level, in plain English.
- Describe the net change of the commit against its parent; work added and removed within it does not appear.
- No tool or assistant attribution anywhere: commits, trailers, code, comments, docs.
- Push only after the type check passes on a clean checkout of the commit and the related tests pass. The deployment builds `master` on every push.

## 9. Definition of done

- [ ] The brief's expected result is reached, verified in the running app, and nothing outside the brief changed.
- [ ] The whole class of the defect is fixed, not one instance.
- [ ] No write path bypasses the outbox; a reload, a second tab and a lost network lose nothing.
- [ ] The server validates the new input with zod `.strict()`, answers bad input with a 4xx in the one error shape, and enforces every rule the client shows.
- [ ] Every failure is shown to the reader and logged; no empty `catch`.
- [ ] Every new constant is a config key with a schema; every new string is in `strings.yaml`; no `?? literal` defaults.
- [ ] Domain code sits in its module; components stay impersonal; actions go through commands.
- [ ] Styles use tokens only; insets equal on shared edges; nothing moves on state change; nothing overflows its pane; both themes checked.
- [ ] Unavailable controls are disabled with a reason, not hidden; appearing elements animate with motion tokens.
- [ ] IndexedDB changes come with a Dexie version and an upgrade from every earlier one; no `localStorage`.
- [ ] Schema changes are in `server/db/schema.ts` and the server restart is announced.
- [ ] New environment variables are in `.env.example` with no value.
- [ ] JSDoc covers every file and export, comments describe the current code, Prettier leaves the files unchanged.
- [ ] Behaviour tests and a regression test for every fixed bug; related tests and `yarn typecheck` pass.
- [ ] Approved looks are unchanged, confirmed by screenshots.
- [ ] Documentation in `docs/` and this file describes the code as it now is.
- [ ] One commit per task in the agreed message format, no attribution.

## Commands

- `yarn local` installs dependencies and starts the HTTPS dev server on port 3000; `yarn start` starts it alone.
- `yarn typecheck`, `yarn lint`, `yarn test` run the checks; `yarn test --findRelatedTests <files>` runs the related suites.
- `yarn e2e` runs the end-to-end suite (both branches) against a running server, `yarn e2e:core` and `yarn e2e:features` one branch each; run it only when asked.
- `yarn db:schema` brings the database in line with `server/db/schema.ts`; `yarn db:generate` writes a SQL migration.
- `yarn hash-password <role>` prints a password hash for `.env`.
- `yarn desktop`, `yarn build:desktop` run and package the desktop shell.
