# Instructions for agents

## Goal and scope

Reporting Workspace is a workstation for a radiologist. Build and maintain it as one Next.js project that covers:

- **Worklist** of the reader's cases, as a table or as cards in a narrow pane.
- **Viewer:** the OHIF viewer embedded as a module, with priors and level labels.
- **Report:** a rich-text editor (TipTap) with key images placed in the text, each with an editable caption.
- **Autosave you can trust:** every change saved, a reload restores the report exactly, offline work kept in IndexedDB and sent when the network returns, two tabs or computers never overwrite each other silently.
- **Versions:** every save appends a version, kept in the report history.
- **Signing:** a signed report with a verifiable PDF (signature id, digest, QR code to a public check page).
- **AI helpers:** report check and conclusion draft; the provider is switched by `LLM_PROVIDER`.
- **Voice:** dictation into the report and control of anything on screen.
- **Statistics:** the reader's own reading statistics.
- **Multi-monitor dock:** panes to resize, move, fold, close and pop out into separate windows.

Read [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md) and [docs/design-system.md](docs/design-system.md) before changing a module.

## Engineering rules

### Code

- TypeScript strict throughout; no unjustified `any` or unsafe casts.
- Each domain lives in its own `modules/<name>/` folder: slice, sagas, selectors, components, `config.yaml`, `strings.yaml`. `store/` holds wiring only.
- `components/` holds impersonal UI: no domain words, no store access, all text and colours through props.
- Config first: every timing, limit, size and rule is a key in a `config.yaml`, validated at start. No hardcoded constants and no `?? <literal>` defaults hiding a missing key.
- Imports go through `@/`.
- JSDoc on every exported symbol: what it is, its full contract, every parameter and return case.
- Comments describe the code as it is, never its history.

### Interface

- CSS Modules only, values from the design tokens in `pages/styles.scss`: one corner radius, one spacing scale, equal insets for containers sharing an edge.
- No native `title` tooltips; use the app's hover hint.
- An unavailable control stays in place, disabled, with a hint saying why; it is never hidden.
- Appearing and disappearing elements animate with the shared motion tokens; nothing overflows its pane.
- Interface text comes from the module's `strings.yaml`, never from a component.

### Failures and data

- Every failure is shown to the reader (a toast or a notice) and logged with what was attempted.
- The server validates every input with zod and answers bad input with a 4xx in the one error shape, `{ error: { code, debug, requestId, issues? } }`; bad input never yields a 500.
- Browser storage is IndexedDB (Dexie); `localStorage` is not used for workspace data.
- Secrets live only in environment variables, every one listed with no value in `.env.example`. Never commit `.env`.

### Tests

- Test behaviour a reader would feel (lost text, wrong report, broken save, wrong access), never implementation details.
- Server suites call the real route handlers on an in-memory PGlite.
- Every bug fixed gets a regression test.

## Workflow

1. Cut the work into small tasks, each with a written brief: goal, expected result, files involved, limits.
2. Read the files before changing them; follow the patterns already in the codebase.
3. Verify each task before reporting it:
   - `yarn typecheck`;
   - the related tests: `NODE_OPTIONS=--experimental-vm-modules npx jest --maxWorkers=2 --findRelatedTests <changed files>`;
   - headless screenshots and measurements of the running app for anything visible.
4. Never touch the user's own data. The development server may share the database and storage with the live demo, so probes and tests work only in test cases and abort other writes.
5. One commit per task, with lowercase imperative messages that say what changed and why.
6. Run Prettier on every file you write.

## Commands

- `yarn local` installs dependencies and starts the HTTPS dev server on port 3000.
- `yarn typecheck`, `yarn lint` and `yarn test` run the checks.
- `yarn e2e` runs the end-to-end suite; run it only when asked.
- `yarn db:generate` creates a migration from `server/db/schema.ts`.
- `yarn hash-password <role>` prints a password hash for `.env`.
