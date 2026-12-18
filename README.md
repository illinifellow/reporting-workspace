# Reporting Workspace

A workstation for a radiologist: a worklist of cases, the imaging studies in an embedded viewer, and a rich-text report with key images placed in the text, autosaved, versioned and signed.

Live: [r.illinifellow.com](https://r.illinifellow.com) — one password, no login; the cases use anonymised MRI studies.

## Run locally

Node.js 24 and Yarn 1:

```bash
cp .env.example .env                 # every variable is explained there
yarn hash-password radiologist       # put the printed hash into .env
yarn local                           # installs and starts https://localhost:3000
```

Without `DATABASE_URL` and `R2_*` the app runs on an embedded Postgres (PGlite) and a local folder in `.data/`, seeded on first start. Other commands: `yarn test`, `yarn typecheck`, `yarn lint`, `yarn e2e`. More in [docs/operations.md](docs/operations.md).

## Using it

- **Worklist** (left): cases with their status — unread, draft, on hold, signed. Open one to load its studies and report.
- **Viewer**: the target study and its priors, with spine level labels; layouts and compare from the toolbar.
- **Report**: write in the rich-text editor; it saves by itself and the status bar shows saved, saving or failed. To add a key image, put the caret where it belongs and press **Add key image** under that image in the viewer (or `Shift+K`).
- **Check** and **Generate conclusion** under the report ask the AI model; **History** (top right of the report) shows every version and what changed.
- **Sign** locks the report; the PDF carries a Signature ID and a QR code to a public verification page.
- **Voice**: the microphone at the bottom left. _Control_ runs the app by voice, _Dictate_ types at the caret.
- **Settings** and **Stats** are on the left rail; every pane can be resized, collapsed or moved to another window.

Full guide: [docs/user-guide.md](docs/user-guide.md).

## How it is built

- **Stack:** Next.js (Pages Router), React, TypeScript, Redux Toolkit with redux-saga, TipTap for the report, OHIF as the viewer; Postgres through Drizzle (Neon in production, PGlite locally); Cloudflare R2 for files; the AI provider is chosen by `LLM_PROVIDER`.
- **Structure:** `modules/*` each own one domain — slice, sagas, selectors, components, `config.yaml`, `strings.yaml`; `components/*` is shared UI with no domain knowledge; `server/*` holds the API routes, every input validated by zod; IndexedDB keeps the offline copy and the queue of unsent saves.
- **Configuration:** each module's `config.yaml`, `server/config.yaml` for the server, design tokens in `pages/styles.scss`; secrets only in environment variables.

Details: [architecture](docs/architecture.md) · [data model](docs/data-model.md) · [API](docs/api.md).

## Decisions on the open points

- **Placing and moving a key image.** Inserted at the report's caret (button under the image, `Shift+K` or voice); the caret is remembered while you work in the viewer. Moved by drag or `Alt+↑` / `Alt+↓`; the caption is edited in place.
- **Two tabs disagree.** The first tab keeps editing; the second turns read-only and offers _Edit here instead_. Every save names the version it builds on, so a stale save gets a 409 and is merged or offered as a choice — nothing is lost.
- **Text around a key image is deleted.** The image is its own block and stays; it is removed only when selected and deleted, with Undo.
- **Narrow window.** Below 960 px the focused pane stays open and the others fold into side strips; toolbars fold what does not fit into a "⋯" menu.
- **API and data model.** REST under `/api`, zod on every input and output, one error shape, OpenAPI at `/api/docs`. Each save appends a report version; the case points at the latest one.

## Left out, and next

No error-tracking service yet (errors go to the structured server log); the end-to-end suite is written but not run in CI; there is no CI pipeline for the tests. Next: run the suite against the deployment, connect error tracking, add the pipeline.

## Working with agents

Requirements and design rules came first; the work was split into small tasks, each given to a coding agent with a written brief. Every result was checked before it was kept — type check, related tests, and screenshots and measurements of the running app. One rejected result: an agent drew spine level labels on sagittal images from the axial series’ slice centres, which put them in front of the spine; it was replaced by level maps of each sagittal series. Rules the agents follow are in [AGENTS.md](AGENTS.md).
