# Architecture

Where the code is and which rules hold between its parts. `core/x.ts` means
`src/core/x.ts` here and on the other pages.

## Entry point

`src/main.ts` routes by the page's path:

- **Profile mode** (`/users/*`, `/profile`): `GrassApp` and `UserAnalyticsApp`.
  While the graph is loading, a 📊 click starts no sync (`GrassLoadGate`, see
  [sync-strategies.md](../.claude/rules/sync-strategies.md)).
- **Tag mode** (`/wiki_pages/*`, `/artists/*`): `TagAnalyticsApp`.

From there:

1. `ProfileContext` or `detectCurrentTag()` says who or what the page is about.
2. `DataManager` and `AnalyticsDataManager` ask Danbooru and keep the answers in
   IndexedDB.
3. `GraphRenderer` and the App classes draw with D3.js and CalHeatmap.

## Layers

The dependency goes `core/ → ui/ → apps/`: a lower layer never imports a higher
one. `test/guards/architecture.test.ts` checks it.

| Layer | Role |
|---|---|
| `src/core/` | Data: the API, the database, rate limiting, settings, storage quota, and the rules of each feature without a DOM |
| `src/ui/` | Parts of the interface that know no app: popovers, cards, toasts, the graph renderer |
| `src/apps/` | The three apps, which put core and ui together, and their widgets |
| `src/dev/` | The diagnostic panel and the log capture. Imports none of the others |
| `src/` | `main.ts`, `types.ts`, `utils.ts`, `config.ts`, `styles.ts`, `version.ts`, `page-context.ts` (the page's `fetch` for a sandboxed script) |

A file is named after what it does, and its first comment says the rest.

### Where a subject lives

| Subject | Files |
|---|---|
| Requests | `core/rate-limiter.ts`, `rate-lane.ts`, `tab-coordinator.ts`, `fetch-retry.ts`, `search-terms.ts` (the tag limit) |
| Database | `core/database.ts`, `sync-meta.ts`, `post-record.ts` (a row), `post-tag-flags.ts`, `quota-manager.ts`, `sync-lock.ts` |
| Counting from the rows | `core/local-distributions.ts`, `source-sites.ts`, `best-posts.ts`, `core/analytics/` |
| Features without a DOM | `core/taste-timeline.ts`, `signature-tags.ts`, `uploader-type.ts`, `profile-card.ts`, `profile-summary.ts`, `seasons.ts`, `milestone-steps.ts`, `dashboard-layout.ts` |
| The contribution graph | `apps/grass-app.ts`, `core/data-manager.ts`, `ui/graph-renderer.ts`, `ui/grass-month-popover.ts`, `ui/settings-popover.ts` |
| The user dashboard | `apps/user-analytics-app.ts` and its `user-*.ts`, `apps/dashboard-widget.ts`, `apps/dashboard-resources.ts`, `apps/user-widgets/` |
| The tag dashboard | `apps/tag-analytics-app.ts`, `tag-analytics-data.ts`, `tag-analytics-charts.ts`, `tag-history-chart.ts`, `tag-dashboard-header.ts`, `apps/tag-widgets/` |
| DOM helpers | `ui/dom.ts`, `popover-utils.ts`, `modal.ts`, `two-step-tap.ts`, `tap-tooltip.ts`, `motion.ts`, `theme-palette.ts`, `field-error.ts` (a wrong value, under its field), `post-tag-lines.ts` (a post's tags on both Popular Posts cards), `period-strip.ts` (over both monthly charts) |

## Large classes in modules

`AnalyticsDataManager` and `UserAnalyticsApp` keep what one open shares (the
memos, the elements, the state) and a one-line method for each piece of work.
The work is in functions whose first argument is the class (`manager`, `app`),
named as the method. Callers and tests know the class alone.

A module calls another's function through the class
(`manager.getTotalPostCount(user)`), never by importing it, so that a test that
replaces a method sees every call. It imports the class as a type only. The
tab's one sync is `analytics/sync-state.ts` (`AnalyticsDataManager.isGlobalSyncing`
and the rest read it).

**`src/core/analytics/`**

| Kind | Modules |
|---|---|
| Shared | `stats-cache` (piestats, `countBatch`, failed loads), `row-scan` (the open's one scan), `types` |
| Syncing | `post-count`, `sync-full`, `sync-quick`, `sync-start`, `sync-repair`, `backfill`, `catch-up`, `cleanup` |
| Pies | `local-pies`, `distributions`, `secondary-distributions`, `fav-copyright-pie`, `artist-source-pies`, `thumbnails` |
| Widgets and cards | `history`, `milestones`, `tag-cloud`, `created-tags`, `post-cards`, `row-widgets`, `signature-loader`, `profile-card-loader`, `card-rows` (what the card is counted from), `preview` |

A new statistic goes in the module of its kind, with a delegate in the class
under the same heading.

**`src/apps/user-*.ts`**: `user-dashboard-header` (the head and its loading bar),
`user-dashboard-schedule` (what runs after the paint), `user-status-line` (📊, the
status line, 🧩 and 📋), `user-sync-settings` (⚙), `user-sync-views` (the views
before and between syncs).

**The scatter plot**: `scatter-render` (the render pass and the entry),
`scatter-state`, `scatter-scale` (arithmetic, no DOM), `scatter-dom`,
`scatter-draw`, `scatter-wire`, `scatter-select`.

## The script and the page

### Libraries

Loaded by `@require` and left out of the bundle (`externalGlobals`):

| Library | Global | For |
|---|---|---|
| d3 v7 | `d3` | Charts |
| d3-cloud | `d3.layout.cloud` | The tag cloud's layout. `@require` only, not in `externalGlobals` |
| cal-heatmap | `CalHeatmap` | The contribution graph |
| Dexie 4.4.7 | `Dexie` | IndexedDB. The exact version stands in `@require`, `package.json` and the e2e harnesses |

`d3` is typed as `any`: `@types/d3` breaks the app files' typing. A call site
uses the `D3Any` alias of `src/types.ts`, the only place where
`@typescript-eslint/no-explicit-any` is off. The Dexie tables have the row types
of `src/types.ts`, never `Table<any>`.

### A sandboxed script

A userscript manager on Firefox can run a `@grant none` script in the
extension's sandbox (issue 83; why it does so for some users is not known).
There:

- `window` is the page's and the libraries are the script's own globals. Read a
  library by its name (`CalHeatmap`, `d3`), never from `window`. The one
  exception is d3-cloud, which adds itself to `window.d3`
  (`tag-cloud-widget.ts` looks in both).
- The script's own `fetch` takes no relative address and sends no session
  cookie. Requests go through `pageFetch` (`src/page-context.ts`), the page's.
- A browser function that takes a promise from a callback refuses the script's
  (`navigator.locks`: "Permission denied to access property "then""), so
  `sync-lock.ts` runs without a lock there.

It was reproduced in Firefox 162 with the built script as an extension's content
script; Tampermonkey itself was not at hand. `@grant GM_info` in an installed
copy's header forces the sandbox. The diagnostic panel says which set-up it is
(**Script manager**, **Runs in**, **Libraries**, **Requests**;
`src/dev/environment.ts`, [debugging.md](debugging.md)).

### The database above its declared version

An older copy of the script (v5.x to v8, on Dexie 4 from an unpinned `@require`)
puts back the indexes it declares by raising the native version by one
(130 to 131). Dexie 4 opens such a database, Dexie 3 refuses it. The extra
indexes and `bubble_data` are left in place on purpose: removing them makes a
still-installed old copy raise the version on every load. `oldCopyTraces` logs
it and the diagnostic panel shows it. More in
[database-schema.md](../.claude/rules/database-schema.md).

### Positions on `<body>`

While a dashboard is open the body is `position: fixed` at minus the scroll
(`core/scroll-lock.ts`), so an absolutely positioned child of `<body>` is placed
from the body's box and the window's scroll reads 0. A tooltip placed with
`rect + window.scrollY`, or from a pointer's `pageX` and `pageY`, stands that
many px above its target. `bodyOffset()` (`ui/popover-utils.ts`) is the scroll
normally and the body's own displacement while it is positioned: use
`clientX + bodyOffset().left`, not `pageX`. The graph's own popovers are never
under the lock and keep the scroll.

### Beside Danbooru Profile Customizer

That script moves parts of ours on a profile. It relies on our ids
(`danbooru-grass-wrapper`, `danbooru-grass-container`, `danbooru-grass-column`),
the class `analytics-entry-btn` and the `inline-flex` span in the profile's h1:
renaming one breaks it quietly.

- **The status line** (`.di-profile-status`). It finds the span by its inline
  `inline-flex` (2.3.1, `adoptInsights`), moves it into a slot with the h1's font
  size and sets an inline `transform: scale(1.7)`, which takes no room in the
  layout, so the line lies over the card below. Our rule undoes the transform
  with `!important` and names the h1's font (`--header-font`).
- **The graph.** A moved scroll box goes back to 0, which is January.
  `followCurrentMonth` (`ui/graph-renderer.ts`) keeps it on the current month: it
  holds the box at its own width (an inline `max-width`), so that a layout pass
  that is briefly too wide cannot clamp the scroll, and aligns again on a move, a
  width change or a scroll the user did not start. A pointer, a touch, a key or a
  wheel with a horizontal part on the box ends the aligning.

### The profile's Statistics table

Danbooru sizes the label column as 15% of the table
(`table.user-statistics th`), and the table shrinks inside our flex wrapper.
`ensureGrassWrapper` measures the column before wrapping and gives every label
cell that share of the wrapper's width (`keepStatsLabelColumn`, followed by a
`ResizeObserver`). `test/e2e/profile-layout.spec.ts` checks the geometry.

## Small rules

- `mapConcurrent()` runs parallel requests, a few at a time.
- `MAX_OPTIMIZED_POSTS` (1,200, `src/config.ts`) is the most posts for the Quick
  Sync and the small tag path.
- A theme added to `CONFIG.THEMES` goes under its light or dark comment.
