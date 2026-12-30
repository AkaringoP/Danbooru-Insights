# Styling

The CSS rules, themes, contrast, motion, taps, toasts and the wording of words and numbers. Styles live in `src/styles.ts`; other file names are given short (`ui/toast.ts` means `src/ui/toast.ts`).

## Basics

- All styles are centralised in `GLOBAL_CSS` in `src/styles.ts`.
- `injectGlobalStyles()` injects one `<style>` tag.
- The CSS class prefix is `di-` (Danbooru Insights).
- A new class name must not already be used anywhere in `src/`: the tag dashboard and the popovers share `GLOBAL_CSS`, and a bare rule reaches their elements too (`.di-milestones-header` is the tag dashboard's).

## Classes, not literal inline styles

A fixed value goes in a `di-<widget>-<role>` rule.

`test/guards/inline-style-budget.test.ts` counts the literal declarations each file still writes (`el.style.x = '…'`, `cssText`, `style="…"`, d3 `.style(…)`) against `test/guards/inline-style-budget.json`. A file may not go over its number, and a number above the count fails too, so lower it when you move styles out. The user dashboard is done; the rest (Grass, the tag dashboard, the popovers) holds its old counts.

What stays inline:

- A computed value.
- Any property that code writes or reads later (its first value too).
- On a `<button>`: `background`, `background-color` and `box-shadow`, because Danbooru's `button:not(:disabled):hover` (specificity 0,2,1) sets them.
- On a button that can be disabled: `cursor` and `color` too (`button:disabled`, 0,1,1).

## Danbooru's stylesheet

Danbooru's stylesheet applies to our markup, and a class does not outrank it as an inline style does.

- A link that sets `color` lists its states (`a.x, a.x:visited, a.x:hover, a.x:active`): Danbooru's are 0,1,1.
- A rule for a `<button>`, `<select>` or `<input>` names the element (`button.di-x`).
- A `<button>` without a box of its own sets `padding` too: Danbooru's `0.25em 1em` more than doubles the width of a "×" and lays it over what stands beside it. The e2e harnesses do not show it, since they load no Danbooru stylesheet: add the rule in the test (`tag-analytics.spec.ts`).
- Our `<style>` is added after Danbooru's sheet, so an equal selector of ours wins.
- Among our own rules, a new one goes after any equal rule it must beat.

## Danbooru's page theme

The page theme is read from Danbooru's own `--theme-background` on `<body>` (`light` / `dark`, set by each of its themes; `isPageDark`, `core/page-theme.ts`), never from a theme's name, so a theme Danbooru adds needs nothing here. The names known are asked only of a page without that variable (the e2e harnesses).

A dashboard on Auto follows the page theme. `markPageTheme` (at the start and when Danbooru's theme changes, `main.ts`) puts `data-di-page-theme="dark"` on `<body>` for the rules of what stands on the page itself, the status lines.

The contribution graph has themes of its own (`CONFIG.THEMES`). Until the viewer picks one, it is Light on a light page and Dracula on a dark one (`getTheme`, `core/settings.ts`). A pick is kept with `themeChosen`, since a `light` stored without it may be only the default that was saved with the other settings. `applyTheme` draws with a theme and keeps nothing; `chooseTheme` keeps it.

## Chosen state and colours

A selected tab, mode, year or page has one look on both dashboards, with `aria-pressed`:

- `background: var(--di-btn-active-bg, #005ac3)`
- `color: var(--di-btn-active-text, #fff)`

An on/off key (the G / S / Q / E switches, Median) is not a choice among several: it is a label with a swatch that goes grey, with no pill.

There is one palette each, read by both dashboards' pies, the monthly chart, the scatter and the profile card:

| Palette | Constant | File |
|---|---|---|
| Ratings | `RATING_COLORS` | `user-widgets/shared/ratings.ts` |
| Statuses | `STATUS_COLORS` | `core/status-colors.ts` (the Status pies and the preview's borders) |

The user dashboard's tags have one more, `TAG_COLORS` (`user-widgets/shared/tag-colors.ts`), for the pie's slices and Taste Timeline:

- A tag has one colour in the whole dashboard. A chart asks `ctx.tagColors(kind, tags)`, which one dashboard open shares: a tag it knows keeps its colour, a new one takes the first free. The favourite copyrights ask as copyrights.
- Colours are given out in the order the widgets are drawn. With all twelve given out, a chart repeats none in itself, but one may stand for another tag elsewhere.
- Neighbours in the list differ in hue, to a colour blind eye too, and each carries white text (4.4:1 or more).
- Others is `OTHERS_COLOR`, in both.

The status lines have four colours:

| Variable | Use |
|---|---|
| `--di-status-ok` | Green, `var(--di-status-ok, #006e19)`; `#00ab2c` under Danbooru's dark themes |
| `--di-status-due` | Orange: uploads still to sync, and a sync that waits for the rate limit |
| `--di-status-busy` | Blue: a run in progress is not an error |
| `--di-status-error` | An error |

Tag categories drawn from script (the Tag Cloud's words) take `--di-cat-general`, `-artist`, `-copyright` and `-character`: Danbooru's light colours as the fallbacks, its dark steps in our dark theme. The tag links of Popular Posts take them too, with `#006e19` for a character on a light page: Danbooru's own green is 3:1 on white, too little for small text.

The inputs of the graph's levels in ⚙ wear `--grass-level-1` to `-4`, the colours the graph itself is drawn in.

Level names take `--di-level-*`, darker in our light theme (AA). New colours come from Danbooru's palette steps (`040_colors.scss`).

## Text contrast

Text meets WCAG AA (4.5:1), checked by the a11y ratchet.

Inside our themed containers (the dashboards, their popovers, the hover card, the layout editor) the light theme sets:

- `--di-link` / `--di-accent` to Danbooru's blue-6 `#005ac3`;
- `--di-text-muted` / `--di-text-faint` to `#757575`.

This is one `:is(…):not([data-di-theme="dark"])` rule after the dark block. The `var()` fallbacks keep their old values for what sits on Danbooru's page (Grass, the status lines), whose theme may be dark.

## Widget titles

Two, on both dashboards:

| Widget | Title |
|---|---|
| Full width | 16px bold over the card, a thin line under it, the widget's tabs or switches at the right (`sectionHead` in `ui/dom.ts`, or its classes `di-section-head` and `di-section-title` in markup) |
| Half the width or less, or a list in a row of lists | 12px grey capitals as the card's first line (`di-card-label`) |

- A title is the widget's name as the layout editor gives it, with a count after it at most ("Created Tags · 5"). Popular Posts' menu is its title, in the label's look.
- At a glance keeps the label though it is full width: it leads the page.
- A tab in a section head stands on the window and not on a card, where the plain tab's grey would not show: it is white (the card's colour) with a thin edge.
- A chart is named once. Its key and its switches go in the head.

## Font sizes

A user dashboard text size is one of Danbooru's steps, written with the px fallback (the e2e harnesses load no Danbooru stylesheet):

| Value | px |
|---|---|
| `var(--text-xxs, 9px)` | 9 |
| `--text-xs` | 11 |
| `--text-sm` | 12 |
| `--text-md` | 14 |
| `--text-lg` | 16 |
| `--text-xl` | 21 |
| `--text-xxl` | 28 |

- No `em` sizes: they multiply Danbooru's 14px body into 11.9 or 15.4.
- SVG attributes and canvas text use the px value.
- Shared rules (`.di-pie-tab`, the footer, `.star-shiny`) and the tag dashboard, Grass and the popovers are not converted yet.

## Words and numbers

- Dates are `YYYY-MM-DD`, and ranges take " – ".
- Counts have thousands separators; an axis and a milestone's card write them short ("12k").
- A user's posts are "uploads". The category is "copyright" (not series or work).
- A character's name takes capitals, but not what is in brackets after it (`characterLabel` in `utils.ts`: "Haru Haru (koikoko)"). This applies in every widget, card and tooltip of both dashboards and the popovers, and is written when drawn (cached names keep Danbooru's lower case).
- Copyrights, artists and general tags stay as Danbooru writes them, as do the tag dashboard's title and Created Tags, which name tags.

## Card heights

Two cards in a row are as tall as the taller one, so a card's list must not set the row's height. A longer list there leaves an empty half in the card beside it.

- User History's timeline takes the height its row has (at least 92px) and scrolls with a fade.
- The pie's legend is as tall as its drawing (220px: ten slices, Others and the title fit at its fixed line heights).

## Toasts and questions

Toasts (`ui/toast.ts`) are for something that just happened. A question about something on the page is asked beside it, and a fact that stays true is written where it applies.

A value that cannot be taken is said right under its field, never in a toast (`ui/field-error.ts`): the field gets a red outline and `aria-invalid` until it is typed in again. `readNumberSettings` does it for the fields of both ⚙ dialogs, and the graph's levels say it as they are edited ("Must be less than Level 3 (25)."). The graph's settings stay open while levels are out of order.

The graph's tuning suggestions are such a question: `ui/grass-notice.ts`, `#danbooru-grass-notice`, inside the graph's card, one at a time, so it goes under an open dashboard with the graph.

- Leave `duration` out: it is 5 to 10 s by the message's length, and 10 s for an error or a toast with a button.
- The time runs only while the tab is visible and no toast has the pointer or the focus (all of them wait together).
- Give a `key` to a toast that a repeated click can raise.
- "No" to a tuning (Dismiss, Undo) is kept 30 days per profile and metric (`tuneSnoozedAt`, `SettingsManager.snoozeTune`).
- Dismiss on the scheduled one closes the period.

## Taps

There is one tap rule (`ui/two-step-tap.ts`):

- The first tap shows an item.
- A second tap on it (or on its tooltip) opens it.
- A tap elsewhere or a scroll closes it (`resetOnScroll` captures, since a dashboard scrolls its own box).

**A control is 36px high on a touch screen** (the `pointer: coarse` block of `GLOBAL_CSS`): buttons, menus, number fields, the rows of the layout editor. Where it stands in a line of text, the room reaches over the lines around it. An e2e test measures the dashboard, the settings and the editor.

**On a phone the close button has a disc of its own**, since the content scrolls under it and leaves no margin for it.

What opens on a second tap says so (`tapAgainHint()`). Only what opens nothing (Grass's hours and legend) uses `navigateOnSameTap: false`.

## The pie tooltip's picture

On a touch screen, a tap on a slice's thumbnail opens the post it is of; the rest of the tooltip opens the slice's search ("Tap to search, or the picture for its post"). A mouse cannot reach the tooltip, which follows it.

The post opens as `/posts/<id>?q=<search>` (`pictureUrl`, `pie-helpers.ts`), because Danbooru's post page fills its search box from `q`, not from `tags` (danbooru `f7128f8`). The search is the one that finds the picture first (`user:X <tag> chartags:2 solo order:score rating:g`), less what the viewer's tag limit does not take.

- `DistributionItem.thumbPost` / `thumbTerms` keep the post and those terms. A thumbnail saved without its post is asked for again.
- A thumbnail picked from the synced rows is picked again a day later (`thumbAt`, `THUMB_REPICK_MS`): when its pie is next counted, in the pie's one lookup. The old picture stays until the answer, and when none comes.
- A thumbnail found by a search per slice (a pie the rows cannot count, Fav_Copy) is kept.

## Content replaced in place

A tab or a switch that replaces a whole block fades the new content in (`fadeIn` in `ui/motion.ts`, 160 ms, the Web Animations API): the Signature Characters tabs, Uploader Type's Franchise / Original, the tag dashboard's Uploaders / Approvers, and the post of Popular Posts on both dashboards. Nothing waits for the fade, and the tabs themselves are left out of it, so a click never blinks its own button.

It is for a block drawn anew. A chart that moves its own marks (the pies of both dashboards, whose slices turn into the new tab's, Taste Timeline, Monthly Activity) keeps its own transition, and the scatter plot, a canvas, redraws at once. A menu that changes a few numbers needs none.

## Reduced motion

With the system's "reduce motion" on (`prefers-reduced-motion: reduce`), every transition and animation in our markup ends at once. One `!important` rule over `MOTION_SCOPE` in `styles.ts` (our ids and classes and their descendants, at zero specificity through `:where()`) sets them to 0.01ms, not 0, so code waiting for `transitionend` still gets it.

- The spinners keep turning.
- The upload card keeps turning its panes and its pause, swapping them without the slide (`di-swap-a/b/c`; a pane's keyframes come from `di-upload-card-pane--a/b/c`).

Script-driven motion asks `ui/motion.ts` (`motionMs`): the d3 transitions of the pies and the tag dashboard's charts, `fadeIn`, and the pie's sub-chart crossfade, which would otherwise hold a blank chart for its half-time. A new d3 `.duration()`, or a timer that waits for a fade, goes through `motionMs`.

## High contrast

In a forced-colours mode (Windows contrast themes) the browser repaints our colours with the system's.

- SVG and canvas drawings keep theirs, so the keys read against them do too (`forced-color-adjust: none` on the pie legend swatches, the scatter's rating dots and the other swatches).
- A selected tab that only its background marks (`.di-pie-tab`, the scatter's mode and downvote buttons) carries `aria-pressed` (`.active` / `aria-current="page"` count too). It is drawn in `Highlight` / `HighlightText` with `forced-color-adjust: none`; without it Chromium's text backplate, in `Canvas`, hides the text.
- A new toggle or tab marks its state with `aria-pressed`, not with its colours alone.
- Safe areas need nothing: Danbooru's viewport has no `viewport-fit=cover`, so the insets are 0.
