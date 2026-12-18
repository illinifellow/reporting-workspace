# User guide

This guide is for the radiologist who reads cases in Reporting Workspace. It walks through every screen in the order a reading day goes: sign in, pick a case, look at the images, write the report, check it, sign it.

Every action below can also be found in the command palette: press `⌘K` on a Mac or `Ctrl+K` elsewhere and type a few letters of what you want. `Mod` in this guide means `⌘` on a Mac and `Ctrl` on other systems.

## Signing in

The sign-in screen shows the reader's picture and name (John Doe) and one password field. Type the password you were given and press Enter. The password decides your role:

- **radiologist** — read cases, write and sign reports, change your own settings, see your own statistics;
- **tester** — the same, plus Reset demo data and the API documentation at `/api/docs`;
- **admin** — every capability.

After several wrong passwords in a row the screen asks you to wait a few seconds before the next try, and the wait grows with each further failure. If your session ends while you work (after 12 hours without activity, or 7 days after signing in), a sign-in card appears over the blurred workspace; sign in again and you continue where you were, with the same case, scroll and caret. Nothing you typed is lost meanwhile.

If you open a link to a case (`/cases/<id>`) while signed out, you land on that case after signing in.

## The workspace

The workspace has three parts:

- the **side bar** on the left: one row per pane (Worklist, Viewer, Report, Voice), then Search (the command palette), Stats, the microphone, Sync, Settings and your picture (Profile settings). A slim handle on its right edge widens or narrows it; drag it or click it;
- the **dock** in the middle: the panes, side by side;
- the **status bar** at the bottom: what just happened, the report's save state, the worklist counts.

While no case is open, a welcome screen stands where the viewer and report will be, with a greeting and a few starting actions (command palette, open the first unread case, reset the layout).

### Arranging panes

Every pane can be resized by dragging the seam between panes (seams snap lightly to quarters, thirds and halves), moved by dragging its header to another place, folded to a thin strip, closed, or popped out into its own browser window (useful on a second monitor). A popped-out pane stays connected: a key image captured in a popped-out viewer lands in the report of the main window, and while no case is open a popped-out viewer or report says "No case is open" instead of showing the last case. "Return to the workspace" brings it back. The arrangement is remembered and follows you to another computer (see [Settings follow you](#settings-follow-you)). Reset the layout from the palette ("Reset layout") or with the leader keys `Space D L`.

In a window narrower than 960 px one pane is open at a time (the one in focus) and the others are folded into strips. Click a pane in the side bar to open it; the previous one folds.

## Worklist

The worklist shows the cases assigned to you. Each case has a status:

| Status  | Meaning                                                          |
| ------- | ---------------------------------------------------------------- |
| Unread  | nobody has touched the report yet; it holds the prefilled draft  |
| Draft   | you have changed the report; it is not signed                    |
| On hold | you signed it less than 10 minutes ago; it can still be reopened |
| Signed  | the hold is over; the report is final and read-only              |

Tabs on top filter the list: **Today** (every status), **Drafts**, **On hold**, **Signed**, each with its count. The search field matches every word you type against the patient's name and the accession number.

A narrow worklist shows cards: the patient's name, age, sex, region, the study description, accession, scan date and, for drafts and reports on hold, when the report was last edited. A wide worklist shows a table; click a column header to sort by it and again to flip the order. Choose which columns the table shows in Settings → Workflow.

Open a case with a click, or move with `↑` `↓` and press `Enter` while the worklist has the focus. `Mod+Shift+Enter` opens the first unread case from anywhere. Cases arrive ten at a time as you scroll; grey placeholders stand in for the rows on their way.

The open case's address is `/cases/<id>`, so the browser's back and forward buttons walk through the cases you opened, and the address can be bookmarked.

### Patient details

`Mod+.` (or "Show or hide the patient details of the open case" in the palette) slides a sheet out under the open case's card: the patient's facts (name, sex, age, birth date, weight), the clinical history and the case's studies (the target first, then the priors). Each section folds. A value copies itself when you click it.

## Viewer

The viewer is OHIF, embedded in the workspace. It opens the case's target study and its prior studies, laid out by your Settings → Viewer choices (grid and series order). The series panel lists every study of the case with its role, accession and date.

Toolbar tools, each with a shortcut while the viewer has the focus:

| Tool or action            | Shortcut              | Leader                    |
| ------------------------- | --------------------- | ------------------------- |
| Scroll through slices     | `Shift+S`             | `Space V S`               |
| Window / level            | `Shift+W`             | `Space V W`               |
| Zoom                      | `Shift+Z`             | `Space V Z`               |
| Pan                       | `Shift+P`             | `Space V P`               |
| Length measurement        | `Shift+L`             | `Space V L`               |
| Angle measurement         | `Shift+A`             | `Space V A`               |
| Reset the view            | `Shift+R`             | `Space V R`               |
| Next / previous slice     | `Shift+J` / `Shift+U` | `Space V J` / `Space V U` |
| Next / previous series    | `Shift+N` / `Shift+B` | `Space V N` / `Space V B` |
| Change the layout         | `Shift+G`             | `Space V G`               |
| One viewport full size    | `Shift+M`             | `Space V M`               |
| Show or hide level labels | `Shift+O`             | `Space V O`               |
| Add key image             | `Shift+K`             | `Space V K`               |

**Level labels** mark the vertebrae and discs near the slice on screen, where the case has a level map.

**Compare** puts the newest prior study of the same spine region beside the target. With "Compare with the prior automatically" on, it happens when the case opens. **Slice link** scrolls the two studies together at the same level.

**Multiviewer** (Settings → Viewer): off, one viewer shows the target and every prior; on, each prior opens in a viewer pane of its own.

## Report

The report pane holds the editor, a formatting toolbar on top and a bottom bar with the helpers and Sign.

An unread case opens with a **prefilled draft** and a small "Prefilled draft" mark. Your first change turns it into your draft.

The toolbar has two heading levels (section and subsection), bold, italic, underline, bulleted and numbered lists, undo, redo, clear formatting and clear; the usual editor keys work too (`Mod+B`, `Mod+I`, `Mod+U`, `Mod+Z`, `Mod+Shift+Z`). When the pane is narrow, the toolbar folds whole groups into a "⋯" menu.

The report accepts Latin text only (letters, digits, punctuation and a few medical symbols such as `°`, `±`, `×`, `≤`, `≥`). Characters from other alphabets are removed as you type or paste, and a short hint says so; typographic look-alikes (non-breaking spaces, curly single quotes, bullets) become their plain equivalents. With "Fix look-alike letters" on (Settings → Workflow), letters from other alphabets that look like Latin ones are replaced by the Latin letter instead of being removed.

### Saving

There is no Save button. Your text is saved a moment after you stop typing, and the status bar always says where it stands ("Report saved at 14:32", "Saving report…", "Offline — 3 changes waiting"). Anything the report has to tell you appears in the strip over the bottom bar, one row per message: a past version on view, the check status, the case open in another tab, a save problem, a key image being added. A row that arrives later joins at the bottom; × hides a row until what it says changes. A save that failed for a passing reason (no network, a busy server) is sent again by itself, so there is no Retry button; a save the server refused is settled for you (see [Two windows on one report](#two-windows-on-one-report)) or shown in Sync. Every keystroke is also copied to the browser's own storage first, so a crash, a closed tab or a reload never loses text: the report comes back exactly as it was, key images in their places.

### Key images

Put the caret where the image should go, then in the viewer:

- press **Add key image** in the viewer's toolbar, or
- press `Shift+K` while the viewer has the focus, or
- hold `Alt` and drag a viewport straight onto the report; a line shows where the image will land.

You can click into the viewer, scroll to the right slice and press the button: the report remembers where its caret was. The image is the frame as you see it (window, zoom, rotation, your measurements) without the level labels and corner text. Its caption is filled from what it shows, for example "Sag T2, right parasagittal, L4-L5, image 7/15"; a prior adds its date.

- **Edit the caption** — click into it and type; it can be formatted like any text. "Set as caption" turns the selected text into the caption.
- **Move** — press the image, carry it along the green line that shows between paragraphs, and release; image and caption move together. Or press `Alt+↑` / `Alt+↓` with the caret in its caption.
- **Remove** — the remove button beside the image, or Backspace/Delete while it is selected. A notice offers Undo.

Deleting text around an image never removes the image.

### Checks

The **Checks** panel (button on the toolbar, lit while the panel is open) lists everything worth a look before signing, as cards. Point at a card and its place in the text is shown; each card offers up to two proposed actions and Dismiss:

- **Sign checks** (red, they block Sign): the report must have a History section with text and a Conclusion section with text. The card proposes the edit, such as adding the missing section or filling it. The count of open checks stands beside the Sign button.
- **Warnings** (never block): a key image with an empty caption (proposes writing one); a key image with no text right before or after it (proposes adding text).
- **Laterality**: places where left and right disagree, for example the Findings say "right foraminal narrowing at L4-L5" and the Conclusion says left; or "bilateral" in one section and one side in another; or a caption whose side disagrees with the text next to it. The flagged phrase is underlined in amber. When the fix is unambiguous, "Fix" applies it; otherwise the card offers the two sides to keep.
- **AI review suggestions** (after Review with AI): each quotes a passage, says what is wrong and proposes a replacement or a deletion; "Apply" puts it into the text. A remark with no edit to propose has only Dismiss.

Rest the pointer on a flagged phrase in the text and a note explains it with the proposed edit; a click opens its card. The panel closes by itself once you resolved its last check.

### AI helpers

The bottom bar holds three icons:

- **Generate conclusion** — writes the Conclusion section from the rest of the report (it replaces the existing Conclusion or adds one). The report is read-only while it runs. The new text is tinted for a moment so you can see what changed.
- **Review with AI** — proofreads the report strictly (spelling, grammar, stray or repeated text, missing sections, contradictions, levels, laterality, units, unclear wording and more) and lists every problem it finds in the Checks panel, each with a proposed edit. Keyboard mashing and stray text are found even when the AI does not answer; the review gives up on the AI after a minute.
- **Download PDF** — the report as a PDF: your organization's header, patient panel, sections, key images and the signature block (see [Signing](#signing)). A draft carries a draft mark.

Both AI helpers work on the latest saved version, so a pending save is finished first.

### History

The **History** panel lists every saved version as its own row, newest first; the newest is marked Latest. Each row has two lines: the day and time, the characters added and removed and the key images added or removed; then the kind for anything but a plain edit (Prefill, Restored, Not used, Generate conclusion, Signed, Reopened) and an excerpt of the changed words. Pick one to see it read-only with its difference to the version before it: added text tinted, removed text struck through, added images outlined. "Restore" makes that version the current report (as a new version; nothing is deleted). A Signed or Reopened version is a record and can only be viewed.

In a narrow report pane the History and Checks panels rise from the bottom with the text above them; drag the panel's edge to size it.

### Two windows on one report

Only one tab in a browser edits a case at a time. If you open the same case in a second tab, the second one edits; in the first, every pane of the case is veiled with "Open in another tab" and **Edit here instead**, which takes the editing back. If the same report is changed on another computer, your next save notices it: when the two texts are the same, nothing is asked; when they merge cleanly, you see "Merged with changes made in another window"; when they cannot be merged, a dialog shows both versions with their differences and asks which one stays. The other one stays in History.

## Signing

Press **Sign** (violet, in the bottom bar). Sign waits for the last save, checks the sign rules, and signs exactly the text you see (the server compares a fingerprint of the document). The report then goes **on hold** for 10 minutes: the bottom bar shows "Reopen · 9:41" counting down, and the worklist shows a clock with the time left.

- **Reopen** during the hold brings the report back to draft. The signed version stays in History, followed by a Reopened version with the same text.
- When the hold ends, the report is signed for good. The bottom bar reads "Sent to the clinic". This is a status label only: the report becomes final and read-only; nothing is sent anywhere.
- A signed report cannot be changed: the editor is read-only and the server refuses any change.

With "Open the next case automatically" on (Settings → Workflow), the next unread case opens a moment after you sign; the signed case stays on screen with its hold and Reopen until then.

Every signature is sealed: the server computes a signature ID from the case, the version, a fingerprint of the text (the document digest), the signer and the signing moment, with a secret key only the server holds. The PDF of a signed report prints your name with your title ("John Doe, MD"), the Signature ID, the digest, an address to check it and a QR code of that address. Anyone can scan the code or open `/verify/<id>` without signing in to see whether the signature is valid, who signed, for which organization and when; the page shows no patient data. A changed text no longer matches its ID.

## Working without a network

Every change you make (report text, key images, Sign, Reopen, settings) is written first to a journal in your browser and then sent to the server in order. When the network drops:

- you keep working; the status bar says "Offline — N changes waiting";
- **Sign works offline**: the report reads "Signed — waiting for connection" and the hold starts when the server receives it. You can still take the sign back with Reopen until then;
- the workspace itself opens offline from the browser's cache, and images of studies you already viewed are kept too;
- when the server answers again, the journal is sent and a notice confirms it.

**Sync** in the side bar shows the journal: "Everything is saved" with the time of the last change that reached the server, or every waiting change with its state. A change that failed for a passing reason is sent again by itself, so nothing offers a Retry. A change the server refused will be refused again, so it is never resent: Sync lists it with the reason, and you can discard it (it asks first when discarding loses your work) or discard every refused change at once. A report text refused because the report changed elsewhere is settled by itself when both texts are the same, and opens the choice between them when they differ.

## Voice

Voice lets you dictate into the report and run the workspace by speaking. It has two modes:

- **Control** — say what you want done, the way you'd do it with the mouse: open things, press buttons, change settings, add or remove key images, edit the report. If it isn't on screen, voice opens it first (a pane, a settings section, a menu, a case) and closes what it opened only to get there. Actions that delete or sign still ask you to confirm. Phrases the workspace knows by heart run at once without the network; anything else goes to the AI, which looks at the screen and acts through the same buttons a click would. For example:
  - "open the first unread case"
  - "show axial T2 and go to slice 12"
  - "turn on bionic reading" (Settings › Display, without leaving the worklist)
  - "switch to the light theme"
  - "test my microphone" (opens Settings › Voice and presses the test)
  - "remove the key images"
  - "click drafts in the worklist"
  - "make the report pane wider"
- **Dictate** — what you say becomes report text at the caret. Spoken punctuation and breaks are written as such, and spine levels are written the usual way ("L four five" becomes "L4–L5").

Say "control" or "dictate" to switch. Start listening with the microphone in the side bar, or use **push-to-talk**: hold `Alt+Space` (even while typing) or hold `Space` outside a text field; listening stops when you let go. The chord can be changed in Settings → Shortcuts. The Voice pane keeps a log per case, plus one general log for what you said with no case open; a floating transcript shows what was heard while the pane is closed.

## Shortcuts

Shortcuts come in two tiers:

- **Chords** — one key combination for a frequent action, such as `Mod+K` for the palette or `Shift+K` for a key image. A pane's chord works while that pane has the focus.
- **Leader keys** — tap `Space` (outside a text field), then an area letter, then the action letter. Areas: `W` worklist, `V` viewer, `R` report, `D` dock, `P` profile, `S` settings. While you type the sequence, the status bar shows the choices.

| Action                                   | Chord             | Leader                        |
| ---------------------------------------- | ----------------- | ----------------------------- |
| Command palette                          | `Mod+K`           |                               |
| Focus worklist / viewer / report / voice | `Mod+1` … `Mod+4` | `Space D W` / `V` / `R` / `O` |
| Next / previous case                     | `↓` / `↑`         | `Space W N` / `Space W P`     |
| Open the selected case                   | `Enter`           | `Space W O`                   |
| Open the first unread case               | `Mod+Shift+Enter` | `Space W U`                   |
| Refresh the worklist                     |                   | `Space W R`                   |
| Patient details                          | `Mod+.`           | `Space W I`                   |
| Show or hide the side bar                | `Mod+\`           | `Space D S`                   |
| Push-to-talk (hold)                      | `Alt+Space`       | hold `Space`                  |
| Settings                                 | `Mod+,`           | `Space S G`                   |
| Close settings                           | `Escape`          |                               |
| Move a key image up / down               | `Alt+↑` / `Alt+↓` |                               |

Viewer shortcuts are in the [Viewer](#viewer) table. Every command and its keys are in Settings → Shortcuts, shown three ways: a drawn **Keyboard** (one modifier layer at a time), the **Leader map** (areas × letters; drag a command onto a free cell to bind it) and a searchable **List** with "Modified" and "Conflicts" filters, where you record a new chord by pressing it. The browser's own chords (close tab, reload, new window and similar) can never be taken.

## Settings

Settings open full screen (`Mod+,`, or the gear in the side bar). Sections:

- **Profile** — your name as signed on reports, your professional title (for example "MD", printed after your name on signed reports), handle, role, your organization (read-only; it heads every report PDF with its logo, address and email), your picture (a generated portrait or initials; click it to draw a new one). Sign out is in the avatar menu.
- **Display** — theme (Graphite, dark; Milk, light), text size (Small, Medium, Large), bionic reading (the start of each word in bold).
- **Workflow** — pin the active case to the top of the worklist, open the next case automatically after signing, fix look-alike letters, the worklist table's columns.
- **Viewer** — Multiviewer, the layout of the target viewer and of prior viewers, the series order (plane and weighting, for example sagittal T2 first), compare with the prior automatically, sync scrolling automatically, and resets for each.
- **Shortcuts** — see [Shortcuts](#shortcuts).
- **Voice** — microphone, a microphone test (watch the level, record a few seconds and hear it back), default mode, how long a pause ends a phrase, language.
- **Data** — reset what this computer keeps (worklist view, layout, popped-out panes, shortcuts, unsaved drafts, everything), and **Reset demo data**.

### Settings follow you

Settings, the pane arrangement, shortcut changes and the worklist view are kept in the browser and mirrored to the server. Sign in on another computer and they are there. If the same setting was changed on two computers, the newer change wins and a notice says so; the other value is kept in a short history.

## Stats

**Stats** in the side bar opens your own reading statistics, full screen. Nobody else's numbers are shown. Sub-screens:

- **Today** — whether you are on your usual pace at this hour: four tiles against your usual value by this time of day, the pace line over the band of a usual day, and today's work stretches and breaks on a clock.
- **Speed** — were you slower, or were the cases heavier: minutes per case against the minutes expected from your own case mix, by hour of day and by minutes without a break, and what interruptions cost.
- **Second looks** — how often a report had to be touched again around Sign (reopened during hold, a sign refused by a check, a laterality remark open at Sign, a conflict).
- **Reporting** — how much of the prefilled draft survives to the signature, AI suggestions applied, what adds minutes, your slowest reads.
- **Workload** — what your days looked like: work stretches per day, a six-month calendar of cases per day, cases and active hours per week.

A period switch picks the range. Time counts as reading while a case is open, the tab is visible, the window has the focus and you touched the keyboard or mouse recently. The demo comes with six months of generated history so the screens have something to show on the first visit.

## Resetting the demo data

The demo set is finite: cases get read and signed. To walk through it again, a tester or admin opens Settings → Data → **Reset demo data** and confirms. In one step the server puts every case back to Unread with its prefilled draft, removes reports, versions, key images (their image files too) and voice logs made since, regenerates the statistics history, and clears every user's settings. Any other open tab notices the reset and reloads its data instead of writing old changes into the fresh set.
