# Reporting Workspace: overview

Reporting Workspace is a workstation for a radiologist. It shows the list of cases assigned to the reader, opens a case with its imaging studies in an embedded viewer, and gives a report editor beside the images. The reader writes the report as rich text, places key images from the viewer right into the text with a caption under each one, and signs the report when it is done. Every change is saved automatically, a reload brings the report back exactly as it was (key images in their places), two tabs or two computers never overwrite each other without the reader knowing, and work done without a network is kept and sent once the connection returns.

The application is one Next.js project: the pages and the API live together, the data lives in Postgres, and the image files and key images live in object storage.

- Live stand: [r.illinifellow.com](https://r.illinifellow.com). The sign-in screen asks for a password only; the password is handed over together with the link and is never shown on the screen or written in this repository.
- API reference of a running instance: `/api/docs` (Swagger UI, generated from the code; open to the tester and admin roles).

## Contents

- [What the product does](#what-the-product-does)
- [Running it on your computer](#running-it-on-your-computer)
- [Passwords and roles](#passwords-and-roles)
- [Configuration](#configuration)
- [How the open questions are answered](#how-the-open-questions-are-answered)
- [Voice](#voice)
- [Reading the report on screen](#reading-the-report-on-screen)
- [How it is built, in short](#how-it-is-built-in-short)
- [Tests](#tests)
- [Deployment](#deployment)
- [Known gaps](#known-gaps)
- [Documentation](#documentation)

## What the product does

| Area        | What the reader gets                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| Worklist    | cases with status Unread, Draft, On hold, Signed; tabs, search, sort, cards or a table by pane width    |
| Viewer      | embedded OHIF viewer: target study and priors, scroll, window/level, zoom, pan, measurements, layouts   |
| Report      | rich text (headings, bold, italic, underline, lists), undo and redo, a prefilled draft per case         |
| Key images  | Add key image on every viewport, `Shift+K` or an `Alt` drag, into the caret; caption; move, delete      |
| Saving      | autosave, its state in the status bar's one status line, exact restore after a reload                   |
| Two windows | one editing tab per case (the first, or the one that takes over), a merge or a choice on a conflict     |
| Sign        | sign checks, a 10-minute hold with Reopen, then the report is signed for good and read-only             |
| Checks      | sign checks, a laterality check, AI review remarks; Fix, Dismiss, Fix all; a Legend of the marks shown  |
| AI helpers  | Generate conclusion and Review with AI through a language model (Claude Haiku 5.5 on the stand)         |
| History     | every saved version with its time, characters added and removed, an excerpt, its difference and Restore |
| Offline     | every write waits in an IndexedDB journal and is sent in order when the server answers again            |
| Keyboard    | command palette (⌘K / Ctrl+K), chords, a Space leader key, every shortcut rebindable in Settings        |
| PDF         | Download PDF of the report, with patient panel, key images and signature block                          |
| Stats       | the reader's own reading statistics: Today, Speed, Second looks, Reporting, Workload                    |
| Layout      | a dock of panes to resize, move, fold, close and pop out; the theme switch sits on the side rail        |
| Voice       | dictation into the report, and anything a mouse can do, said in your own words (see [Voice](#voice))    |
| Desktop     | an optional Electron window around the same web app (`electron/`)                                       |

The full walk-through for a reader is in [user-guide.md](user-guide.md).

"Sent to the clinic" in the report's bottom bar is a status label: it means the hold is over and the report is signed for good. Nothing is delivered to any outside system.

## Running it on your computer

You need a Mac, Linux or Windows computer with a terminal. No database server, Docker or cloud account is needed for a local run: the app brings its own embedded Postgres (PGlite) and keeps its files in a folder of the project.

1. Install Node.js 24 from [nodejs.org](https://nodejs.org) (the repository's `.nvmrc` says `24`; with nvm, run `nvm use`).
2. Install Yarn 1: `npm install -g yarn`.
3. Download the project and enter its folder:

   ```bash
   git clone https://github.com/illinifellow/reporting-workspace.git
   cd reporting-workspace
   ```

4. Make your own settings file: copy `.env.example` to a new file named `.env` in the same folder. Every variable in it is optional for a local run, but without at least one password hash nobody can sign in, so do the next step.
5. Make a password for yourself (see [Passwords and roles](#passwords-and-roles)):

   ```bash
   yarn install
   yarn hash-password tester
   ```

   Type the password you want, press Enter, and copy the printed `.env` line into `.env`.

   The owner's own `.env` points `DATABASE_URL`, the four `R2_*` variables and `SIGNATURE_SECRET` at the same Neon database, R2 bucket and signature key as the stand, so a local run and the stand show one set of cases, and every write made locally (a probe, a test, a demo reset) is a write to the stand's data. Leave those variables empty for a private sandbox.

6. Start the app:

   ```bash
   yarn local
   ```

   `yarn local` installs the libraries and starts the development server over HTTPS on port 3000 (`next dev --experimental-https`). On the first start Next.js creates a local certificate in `certificates/`; the browser may ask you to trust it.

7. Open [https://localhost:3000](https://localhost:3000), type your password and press Enter.

Without `DATABASE_URL`, on the first request the server creates the embedded database in `.data/pglite`, creates the tables from `server/db/schema.ts` and fills it with eight generated phantom cases (synthetic lumbar and cervical spine MR studies, some with priors, with fictional patients and prefilled reports). Their image files go to `.data/storage`. Both folders are ignored by git. Delete `.data/` to start over from nothing.

Other commands:

| Command              | What it does                                                                    |
| -------------------- | ------------------------------------------------------------------------------- |
| `yarn start`         | the development server only, without the install step                           |
| `yarn build`         | applies the schema to `DATABASE_URL` (skipped without it), then `next build`    |
| `yarn start:prod`    | serves a production build                                                       |
| `yarn test`          | the jest suites (client in jsdom, server on an in-memory PGlite)                |
| `yarn e2e`           | the Playwright suite in headless Chrome against the running workspace           |
| `yarn typecheck`     | `tsc --noEmit`                                                                  |
| `yarn lint`          | ESLint over the project                                                         |
| `yarn db:generate`   | generates a SQL migration from `server/db/schema.ts` (drizzle-kit)              |
| `yarn db:schema`     | brings the Neon database in `DATABASE_URL` in line with the schema              |
| `yarn hash-password` | prints the argon2id hash of a password for one of the role variables            |
| `yarn desktop`       | opens the desktop window (Electron) on the baked target URL or the public stand |
| `yarn dev:desktop`   | opens the desktop window on the local server at `https://localhost:3000`        |
| `yarn build:desktop` | packages the desktop app (electron-builder, `electron-builder.yml`)             |

More detail, including loading the private demo snapshot and resetting the demo data, is in [operations.md](operations.md).

## Passwords and roles

There is one user, John Doe (`server/config.yaml` → `defaultUser`). There is no user name to type: the password alone decides the role the session gets.

| Role          | Variable holding its hash        | What it may do                                                  |
| ------------- | -------------------------------- | --------------------------------------------------------------- |
| `radiologist` | `AUTH_PASSWORD_HASH_RADIOLOGIST` | read cases, write and sign reports, own settings and statistics |
| `tester`      | `AUTH_PASSWORD_HASH_TESTER`      | everything above, plus Reset demo data and the API docs         |
| `admin`       | `AUTH_PASSWORD_HASH_ADMIN`       | every capability                                                |

The rules behind this table are data in `modules/guard/config.yaml`, read by the client (to disable a button with the reason) and by the server (to refuse the request) alike.

Passwords are never stored anywhere: not in the repository, not in the database, not in logs. Only argon2id hashes live in the environment. To make one, run `yarn hash-password <role>`, type the password (it is not echoed) and press Enter. The script prints the hash twice:

- as is, for a hosting dashboard such as Vercel's environment variables;
- as a ready `.env` line with every `$` written `\$`, because Next.js expands `$NAME` inside `.env` values and would otherwise cut the hash at its first `$`.

A role whose variable is unset cannot sign in. With none of the three set, sign-in answers "Sign-in is not set up" (503 `AUTH_NOT_CONFIGURED`). Repeated wrong passwords from one address make the server wait longer before each next try (`signInBackoff` in `server/config.yaml`).

## Configuration

Everything that can be a setting is a YAML file read and validated at start; a wrong key or value stops the start with a message naming the file and the key.

- **`config/app.yaml`** — product name, UI locales
- **`server/config.yaml`** — database folder, storage folder, sessions, hold length, limits, rate limits, LLM, stats
- **`modules/<name>/config.yaml`** — each module's own behaviour (timings, layout, toolbar, columns, rules)
- **`modules/<name>/strings.yaml`** — each module's interface text, one block per locale
- **`modules/guard/config.yaml`** — who may do what, and in which case status
- **`modules/report/schema.yaml`** — what a report document may hold, its size limits and the allowed character set
- **`modules/shortcuts/config.yaml`** — default key bindings, leader areas, reserved browser chords
- **`modules/settings/config.yaml`** — every Settings section, its rows and the preference defaults

Secrets never live in YAML. They are environment variables, all listed with an explanation in `.env.example`:

- **`DATABASE_URL`** — Neon Postgres connection string; when unset: embedded PGlite in `.data/pglite`
- **`AUTH_PASSWORD_HASH_RADIOLOGIST`, `_TESTER`, `_ADMIN`** — argon2id hash per role; when unset: that role cannot sign in
- **`R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`** — private Cloudflare R2 bucket; when unset: local folder `.data/storage`
- **`SIGNATURE_SECRET`** — key of the HMAC that signs every report (32 characters or more), shared by local and the stand; when unset: signing fails with an error naming it
- **`LLM_PROVIDER`** — `anthropic` on the stand (Claude Haiku 5.5, `llm.anthropic.model`), `claude-local` on the developer's machine, `fake` in the tests and the end-to-end suite, `gemini` also available; when unset: `llm.provider` from `server/config.yaml` (`fake`)
- **`ANTHROPIC_API_KEY`** — Claude API key; when unset: with `anthropic`: the AI buttons answer 503
- **`GEMINI_API_KEY`**, **`GEMINI_API_KEYS`** — Gemini API keys; when unset: with `gemini`: the AI buttons answer 503

## How the open questions are answered

**How a key image is placed and moved in the text.** A key image is a block of its own in the report document, holding only the image id and an editable caption. It goes where the report's caret is, three ways: the "Add key image" button at the bottom of every viewport (it adds the image of that viewport), the shortcut `Shift+K` while a viewer has the focus, or dragging a frame from a viewport onto the report while holding `Alt` (a line shows where it will land). The editor remembers its caret while the focus is in the viewer, so the reader can scroll to the right slice and press the button without clicking back into the text. The capture is the viewport as the reader set it up (window, zoom, rotation, own measurements) without the level labels, corner text and the button itself, and its caption is filled from what the frame shows ("Sag T2, right parasagittal, L4-L5, image 7/15"). The image moves by pressing it and carrying it to the drop line, or with `Alt+↑` / `Alt+↓`; the caption is edited in place under the image; the image is removed by its remove button or by Backspace/Delete while it is selected, with Undo.

**What happens when two tabs disagree.** In one browser, one tab edits a case at a time: the tab that opened the case first holds a Web Lock for it, and every later tab turns read-only, says so and offers "Edit here instead" to take the lock over; when the editing tab closes, the next one takes the lock and reloads the report. Across browsers or computers, every save names the version it grew from (`baseSeq`); the server appends a version only on top of the latest one and answers 409 with the latest version otherwise. The client then merges three ways (the common base, its own text, the other text). A clean merge is saved as a new version and the reader sees "Merged with changes made in another window"; when the two texts cannot be merged, a dialog shows both with their differences and the reader picks which one stays. The other text is never lost: it stays in the version history.

**What happens to a key image when the text around it is deleted.** Nothing. The image is a top-level block, so deleting text before or after it never takes it along; it goes away only when it is selected and removed on purpose.

**How a narrow window behaves.** Below 960 px (`narrowWidth` in `modules/workstation/config.yaml`) panes do not shrink into each other or stack as tabs: the focused pane stays open and the others fold into thin strips with a vertical name. A click on a pane in the side bar opens it and folds the previous one. The worklist switches from a table to cards when its pane is narrow, and every toolbar folds the controls it cannot hold into a "⋯" menu instead of squeezing them.

**API shape and data model.** A REST API under `/api`, one definition per route that drives validation, access, rate limits and the OpenAPI document together. Every error has one shape, `{ error: { code, debug, requestId, issues? } }`. The report is not a field of the case: every save appends a row to `report_versions`, and the case keeps the latest `seq` and its status. See [api.md](api.md) and [data-model.md](data-model.md).

## Voice

Voice has two modes, Control and Dictate, and a composer at the bottom of the Voice pane: the heard text, one state line, the CONTROL / DICTATE switch and a breathing glow while it listens. A floating copy with the full information appears only while the Voice pane is closed.

- **Fast path.** Phrases the grammar knows (`modules/voice/grammar.yaml`) and every command's own name run at once, without the network. Examples: close the open case, remove the last key image or all of them, put the cursor at the start or the end of a section.
- **Planner.** Anything else goes to `POST /api/voice/plan` with a snapshot of the visible controls and an app map built from the settings sections, the panes and the menus (`modules/uimap`), so a control that is not on screen is reached through the place that shows it. The model answers with ordered steps (at most `maxSteps`), either registered commands or the generic `ui.*` actions: click, type, select, key, scroll, focus, drag. The registered commands are only a fast shortcut; everything a click could do, voice can do.
- **Step loop.** After every step the screen is read again. A step is marked done only when the screen or the state changed; a step that changed nothing is failed and shows its reason, with Retry, or Reopen when the report is signed.

The full description is in [architecture.md](architecture.md#voice) and [user-guide.md](user-guide.md#voice).

## Reading the report on screen

- **Second tab.** A second tab on an open case is read-only and says so, with "Edit here instead"; the first tab keeps editing. A read-only report (another tab, a signed report, a hold) keeps the whole toolbar in place, disabled.
- **Checks.** The Checks panel carries a "Legend" that lists only the marks present in the report now.
- **Toasts.** Every toast closes by itself, at the latest after 15 seconds (`modules/notices/config.yaml`); hovering pauses it, and × closes it at once.
- **Status bar.** One status on the left, counts on the right.
- **Shadows.** The report pane's top and bottom shadows show only while the text is scrolled under them.
- **Level labels.** Spine level labels in the viewer come from each series' own level map (`series_level_maps`, in patient coordinates), so a series is labelled by what it shows; the demo seed carries maps for sagittal series.
- **Organization and signature.** Every user belongs to an organization whose logo, address and email head the PDF. A signed report prints its name with title, the Signature ID, the digest and a QR code of the public page `/verify/<id>`, which checks them without sign-in and shows no patient data (`/api/signatures/<id>` answers the same as JSON).

## How it is built, in short

- **Frontend:** Next.js 16 (Pages Router), React 18, Redux Toolkit with redux-saga, CSS Modules (Sass), TipTap (ProseMirror) for the report, OHIF Viewer 3.13.19 embedded as a module (not an iframe), Dexie over IndexedDB (the only browser storage of the workspace; `localStorage` holds only the viewer libraries' own keys), a service worker for opening offline.
- **Backend:** Next.js API routes, zod schemas on every input and output, Drizzle ORM over Neon Postgres (or PGlite when `DATABASE_URL` is unset), argon2id passwords, opaque session tokens in an httpOnly cookie, rate limits and idempotency keys stored in Postgres.
- **Storage:** DICOMweb files (series lists, metadata, frames) and key images (re-encoded to WebP) in a private Cloudflare R2 bucket, served only through session-checked routes.
- **Structure:** `components/` (impersonal UI parts), `modules/` (one folder per domain, each with its own slice, sagas, selectors, config and strings), `pages/`, `server/`, `store/` (wiring only).
- **One look:** one `Chip` component for every status, code and date; every inline notice (report strip rows, risks, conflicts) is a notice plate (`components/noticePlate`); one status line in the status bar.
- **One path for input:** every action is a command; buttons, shortcuts, the palette and voice all send `command/INVOKE`, so a button, its chord and its spoken phrase never disagree.

The full picture is in [architecture.md](architecture.md).

## Tests

```bash
yarn test
```

`yarn test` runs jest with `NODE_OPTIONS=--experimental-vm-modules` and two workers. The flag is needed because PGlite, `@react-pdf/renderer` and the avatar library are ES modules only; started without it, the jest config stops at once and says so. Two projects share the config: `client` (jsdom: components, modules, store) and `server` (Node: the route layer and the services on an in-memory PGlite database). The server suites call the real route handlers, so they cover the API end to end: malformed, huge and deeply nested input, extra fields, a foreign id, XSS in text, a forged image, 409, 423, 429 and the hold. See [operations.md](operations.md#tests).

`yarn e2e` drives the running development server in headless Chrome in two branches, two Playwright projects that also run apart: `yarn e2e:core` is the critical chain, the radiologist's ordinary case as one chain of six steps that must never break; `yarn e2e:features` covers the important features beside it, whose failure breaks a feature but does not stop the day. In the core branch `journey.spec` runs the whole chain in a single test, and each numbered spec tests the edges of its step:

| #   | Step of the chain                  | Spec                              |
| --- | ---------------------------------- | --------------------------------- |
| 1–6 | the whole chain in one pass        | `journey.spec`                    |
| 1   | open the case                      | `case.spec`                       |
| 2   | read the images, the priors        | `viewer.spec`                     |
| 3   | write the report                   | `report.spec`, `history.spec`     |
| 4   | add key images                     | `keyimage.spec`                   |
| 5   | check the report (AI helpers)      | `assist.spec`                     |
| 6   | sign, go to the next case          | `sign.spec`                       |
| R   | no network; helpers or images fail | `offline.spec`, `resilience.spec` |

The features branch (`e2e/specs/features/`):

| Feature    | What it proves                                                               | Spec                     |
| ---------- | ---------------------------------------------------------------------------- | ------------------------ |
| Voice      | Control opens a case and the history, Dictate writes at the caret            | `features/voice.spec`    |
| History    | each save is a version, a version shows its change, Restore brings it back   | `features/history.spec`  |
| Checks     | the laterality check and the AI review mark the text, a fix rewrites it      | `features/checks.spec`   |
| Key images | add, move with Alt+↑, remove, kept after a reload                            | `features/keyimage.spec` |
| PDF        | the draft's PDF and the signed one, with its Signature ID and verify address | `features/pdf.spec`      |

It runs only on the owner's word: the development server shares its database and file storage with the stand, so every write is real. Tests work only in the cases `e2e/config/e2e.yaml` assigns them, every request to a case under `protectedCases` is aborted, and the demo data is never reset. It needs `RW_PASSWORD_RADIOLOGIST`, `RW_PASSWORD_ADMIN` and `RW_PASSWORD_TESTER` and leaves its report, traces and screenshots in `e2e-results/`; the arrangement is in [operations.md](operations.md#end-to-end-suite).

## Deployment

The stand runs on Vercel, the database on Neon, the files in Cloudflare R2. Vercel builds `master` on every push; `yarn build` applies the database schema to `DATABASE_URL` before `next build`. There is no other CI. Setting up a deployment from nothing is described in [operations.md](operations.md#deployment).

## Known gaps

- **No error tracking service**; errors go to the structured server log only.
- **One user and one locale** (English). Adding a locale is a line in `config/app.yaml` and a block in each `strings.yaml`.
- **The demo data is a closed snapshot**: no way to add cases from the interface. Reset demo data (tester and admin) brings back the initial cases, reports and statistics and clears every user's settings; local and the stand share one database, so a reset from either resets both.

## Documentation

- **[user-guide.md](user-guide.md)** — the reader; what it covers: every screen and action, shortcuts, settings, offline, demo reset
- **[architecture.md](architecture.md)** — developers; what it covers: modules, store, dock, commands, viewer embedding, sync, stats, voice
- **[data-model.md](data-model.md)** — developers; what it covers: every table, field and index; versions, key images, lifecycle
- **[api.md](api.md)** — developers; what it covers: routes, error contract, codes, headers, limits
- **[validation.md](validation.md)** — developers; what it covers: input guards, document schema, sign checks, Latin-only, laterality
- **[operations.md](operations.md)** — developers, ops; what it covers: local run, environment, data loading, reset, tests, logs, deployment
- **[design-system.md](design-system.md)** — developers; what it covers: tokens, themes, type, spacing, components and conventions
