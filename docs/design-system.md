# Design system

The look of Reporting Workspace comes from one set of design tokens and a small set of impersonal components. This document lists them and the conventions every screen follows.

## Tokens

All tokens are CSS custom properties in `pages/styles.scss`. No component hardcodes a colour, a spacing, a radius or a duration; each reads a token, and a call site adjusts a component through a custom property or a class name, never by restyling it.

### Themes

Two themes, chosen by `data-theme` on `<html>`. The server render reads the theme cookie, so the first paint is already in the right theme; the choice is also kept in IndexedDB and synced (`modules/theme`).

- **`graphite`** — dark, default: cool ink greys on a black ground, a faint violet-to-teal wash towards the top-right corner and a static grain; blue-violet `#5967be` is the only accent
- **`milk`** — light: the warm light family, the same accent

Colour tokens are roles, not shades: `--groundColor`, `--shellColor`, `--panelColor`, `--cardColor`, `--plateColor`, `--popoverColor`, `--fieldColor`, `--hoverColor`, `--pressedColor`, `--textColor`, `--secondaryTextColor`, `--mutedTextColor`, `--lineColor`, `--accentColor` and its variants, `--errorColor`, `--warnColor`, `--infoColor`, the chart series and steps. A new need reuses a role. Panels, popovers and dialogs are slightly translucent with a backdrop blur (`--surfaceAlpha`, `--surfaceBlur`, `--floatingAlpha`, `--floatingBlur`).

Green and teal mark only a positive outcome; anything in progress uses the accent.

### Spacing

One scale: a 2 px unit `--u` and its multiples.

| Token  | Value |
| ------ | ----- |
| `--s1` | 4 px  |
| `--s2` | 8 px  |
| `--s3` | 12 px |
| `--s4` | 16 px |
| `--s5` | 24 px |
| `--s6` | 32 px |

Every padding, gap and inset comes from it, so neighbours sharing an edge keep equal insets. Panes use `--panePadding` (12 px) on every side, and the gap between panes is one token too.

### Radii

`--radiusTile` (14 px) for tiles, panes and controls; `--radiusControl` (10 px) for items inside them; `--radiusRound` for pills and avatars; `--radiusSmall` for marks.

### Icon buttons

One set of tokens in every toolbar, footer and header: a 28 px square box (`--iconButtonBox`), a 16 px glyph (`--iconButtonGlyph`), a 4 px gap between buttons (`--iconButtonGap`). Idle glyphs sit at reduced opacity with no plate, hover brings them to full, an active or toggled one takes the accent. A disabled control stays in place at `--opacityDimmed` and explains itself in its hint. Icons come from `react-icons` (Lucide set).

### Type

- **Text face** `--textFont`: Inter, then the system sans.
- **Mono face** `--monoFont`: Martian Mono (`public/fonts`, one variable file per subset), loaded by `modules/monoFont` with the text face's vertical metrics so both share one baseline.

The mono face is for values the eye scans and compares: numbers, dates, times, durations, counts, ages, accession numbers, ids, window and level, the whole status bar, statistics figures. The text face is for words: names, titles, headings, prose, labels. A label with a value keeps the label in the text face and sets only the value in mono (`modules/i18n/valuetext.tsx`). Mono runs are set a little tighter (`--monoTracking`, `--monoWordSpacing`).

Sizes come from one four-step scale in `pages/styles.scss`: `--textCaption` (small capitals, chips, keycaps, counts, chart axes), `--textBody` (everything read, in either face), `--textTitle`, `--textDisplay`; role names (`--textPaneTitle`, `--textControl`, `--textMeta`, `--textChip`) point at a step and the reader's text size setting scales the body. The monospace face is drawn at the text face's visual size (`modules/monoFont` `sizeAdjust`), so one token reads as one size in either face. Every chip (status, value, study tag, tone tab, voice choice) is set in `--chipFont` (the monospace face) at `--textChip`. Report headings carry a faint violet tint (`--headingTintColor`). Bionic reading (an optional setting) sets the head of every word in bold as a decoration, never in the stored document.

### Motion

Three durations (`--durationFast`, `--durationBase`, `--durationSlow`) and two easings (`--easeStandard`, `--easeEmphasized`). Animation runs only while something moves, and a moving block moves whole.

### Layers

Stacking order is named: `--layerContent`, `--layerDockPane`, `--layerDockRail`, `--layerDockSeam`, `--layerPopover`, `--layerToast`, `--layerDialog`, `--layerPalette`, `--layerScreen` and the drag layers. No component picks a raw `z-index`.

## Components

`components/` holds impersonal parts: every word, value and handler comes from the caller; none reads the store or names a domain.

- **`button`** — the one clickable control, in a few variants; spinner and confirmation states
- **`actionmenu`** — a button opening a short list of actions or choices
- **`select`** — single choice in a floating sheet; as wide as its longest option
- **`switch`** — one on/off setting that takes effect at once
- **`textfield`, `searchbox`** — single-line entry; the search preset with a magnifier and a clear button
- **`dialog`, `confirm`** — a centred panel over a dimmed workspace; the question before an act that cannot be undone
- **`noticestack`** — toasts
- **`foldbar`** — a row that moves the controls it cannot hold into a "⋯" menu, least important first; controls never shrink
- **`keyBadge`** — a shortcut drawn as one cap per key
- **`copy2clipboard`** — a value that copies itself on a click and ticks until the pointer leaves
- **`skeleton`** — filled shapes standing in for content while it loads; real content replaces them without a jump
- **`scrollbar`, `scroller`** — the one floating scrollbar of the app, drawn over a natively scrolling box
- **`paneSegments`, `paneVeil`, `paneHeaderIconButton`** — parts of a dock pane's header and its closed-state veil
- **`gridglyph`** — a small picture of a rows × columns arrangement
- **`ranklist`** — a numbered list the reader rearranges
- **`sexmark`** — a patient's sex as a small glyph in a muted blue or pink
- **`userpic`** — a person's mark: initials on a tinted disc or a generated portrait
- **`emptyState`, `spinner`, `presence`, `hoverHint`, `errorBoundary`, `datagrid`, `filterchips`, `fieldline`** — supporting parts

## Conventions

- **Styles** are CSS Modules (Sass): one root class named after the component, the stylesheet mirroring the markup, modifiers as `_active`, `_disabled`. No inline styles, no CSS-in-JS.
- **CSS first.** Every visual state CSS can express (hover, focus, `:has()`, data attributes, container queries, scroll-driven shadows) stays out of React state.
- **A state change never moves the layout.** Hover, focus, saving, errors and confirmations change what is inside a box already sized for them.
- **Hover only on interactive elements.**
- **Controls are disabled, never hidden**, and say why in their hint (permission, case status, no network).
- **Scroll shadows** come from the nearest bar: the toolbar (or the header) at the top, the footer (or the pane edge) at the bottom.
- **Only content is selectable**: the report, history, patient data, ids and error texts can be selected and copied; interface chrome cannot.
- **Hints** live in the status bar after the pointer rests on an element, never as native tooltips.
- **Strings** come from `strings.yaml` of the consuming module, never from a component.
- **Configuration first.** Toolbar groups, columns, panes, settings rows, shortcuts and chart geometry are YAML; components draw what the config says.
