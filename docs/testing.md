# Testing

How the tests are laid out, which to run while working, and what kinds there
are. The gates a change must pass are listed in [CLAUDE.md](../CLAUDE.md); what
each of them checks is at the end of this page.

## What to run

| When | Command | Takes |
|---|---|---|
| After an edit | `npm run test:changed` | seconds |
| One file | `npx vitest run test/grass/graph-renderer.test.ts` | 1–5 s |
| The tests of given sources | `npx vitest related src/core/seasons.ts --run` | seconds |
| One app | `npm run test:grass`, `test:user`, `test:tag` | 5 s, 19 s, 4 s |
| What the apps share | `npm run test:common` | 8 s |
| A part of the user app | `npx vitest run test/user/preview` | 5–9 s |
| The repository's rules | `npm run test:guards` | 1 s |
| Everything (the pre-commit hook does) | `npm run test` | 34 s |

Times are of 2026-12-27 on four cores.

`npm run test:changed` runs the tests that import, directly or through other
modules, a file changed since the last commit (`vitest run --changed`), then
the guards, which read the sources as files and so are related to none.
A change to `src/core/grass-month-stats.ts` runs 7 files; one to
`src/core/seasons.ts`, which both dashboards use, 19. A change to a module
everything imports (`config.ts`, `utils.ts`, the rate limiter) runs nearly
everything, which is right.

A name alone finds a file too: `npx vitest run profile-card` runs every test
file with that in its path.

The pre-commit hook still runs everything, with the build, the lint and the
dead-code check. The commands above are for the work before it.

## Where a test goes

By the module it tests. A module only one app uses belongs to that app; one
that two apps use is common. `test/guards/test-layout.test.ts` fails for a
test left outside these folders.

| Folder | What is tested |
|---|---|
| `test/guards/` | The repository's rules, checked on the sources as text: dependency direction and the other architecture rules, the inline style and file length budgets, the writing rules, where the tests are |
| `test/common/` | What every app stands on: the rate limiter and its lanes, the database and its migrations, storage quota, settings, the entry point, time zones, seasons, the milestones' steps, the update check, shared UI parts (modal, toast, popovers, taps) |
| `test/grass/` | GrassApp: the contribution graph, its data and integrity checks, thresholds and their tuning, the month popover, the graph's settings popover |
| `test/tag/` | TagAnalyticsApp: the monthly history and reports, rankings, milestones, pies, lost counts, the cache, Top Artists and Popular Posts |
| `test/user/data/` | `AnalyticsDataManager`: the syncs and their repair, the stored rows, what is counted from them |
| `test/user/dashboard/` | The dashboard around its widgets: the app, the header, the status line, the sync views, resources, the layout and its editor |
| `test/user/widgets/` | One widget each, its rules in `core/` and its drawing |
| `test/user/preview/` | The preview popover: the profile card and its badges, At a glance, the tag rank card |
| `test/dev/` | The diagnostic panel and the log capture |
| `test/scripts/` | The upload archive's collector and the sample script |
| `test/helpers/` | Shared by tests (the model of Danbooru's rate limits, deferred promises) |
| `test/e2e/` | Playwright: see below |

A test that needs the DOM starts with `// @vitest-environment jsdom`; the rest
run in Node. Tests on a real IndexedDB import `fake-indexeddb/auto`.

## End to end

`npm run test:e2e` runs all of it (3 to 5 minutes); the parts:

| Command | Specs | For a change to |
|---|---|---|
| `npm run test:e2e:grass` | `grass-renderer`, `profile-layout`, `settings-popover` | The graph and the profile page |
| `npm run test:e2e:user` | `user-analytics`, `user-analytics-full`, `pie-widget` | The user dashboard and the preview popover |
| `npm run test:e2e:tag` | `tag-analytics` | The tag dashboard's window |
| `npm run test:e2e:a11y` | `a11y` | Anything a reader sees, in either dashboard |
| `npm run test:e2e:common` | `smoke`, `db-migration` | The entry point, the database |

All of it is still run once before a merge (Gate 8). The tag dashboard has no
pictures of its own: `tag-analytics` opens it and measures its header, and its
parts are unit tested.

## Kinds of tests

| Kind | What it shows | Where |
|---|---|---|
| Unit | A function returns what it should | Most files; pure modules in `core/` |
| DOM | What is drawn and what a click does | jsdom files, most of `ui/` and the widgets |
| Real database | Queries, transactions and error shapes hold on IndexedDB | `common/database-migration`, `common/database-real-idb`, `grass/grass-year-cache`, `user/data/sync-recovery`, `user/preview/profile-card-rows` |
| Simulation | The real limiter against a model of Danbooru's limits | `common/rate-limiter-sim.test.ts` |
| Guard | A rule of the repository holds for every source file | `guards/` |
| Visual | The pixels did not change | `e2e/`, the screenshots |
| Accessibility | axe-core's count per rule did not change, keyboard walks | `e2e/a11y.spec.ts` |
| Coverage | Which code no test runs | `npm run coverage` (Gate 9) |

### Performance

The usual six kinds of performance test are meant for a server under traffic.
This is a script in a browser, so "the system under load" is two things: our
requests against Danbooru's limits, and the browser holding a large account's
data. What each kind means here, and what checks it:

| Kind | Here | Checked by |
|---|---|---|
| Load: the expected heavy use | A 46,000-upload sync; a sync with the graph loading; a tag page's first visit | `rate-limiter-sim`, scenarios A, B and T: every page arrives, no 429 |
| Spike: a sudden burst | Several features asking at once | `rate-limiter-sim`, "the cap": never more than 6 requests in a second or 47 in ten |
| Stress: past the limit | 429s, a paused queue, a full disk, a page stuck in its retries | `common/rate-limiter` (pause, slow start, halved rate, recovery), `common/quota-manager` and `database-real-idb` (the three quota shapes), `user/data/analytics-data-manager` (page retries, the reorder buffer's cap) |
| Endurance: a long session | Listeners and nodes left behind by each open; the rate recovering over minutes | `user/widgets/user-analytics-scatter-lifetime`, `common/rate-limiter` (fake time) |
| Volume: much data | Lists past the spread limit; 8,000 seeded rows | `common/utils-large-array`, the e2e dashboard (`fixtures/dashboard-seed.ts`) |
| Scalability: more of the same | More tabs sharing one limit | `common/tab-coordinator`, `common/rate-limiter` (the split) |

None of these asserts a time: a time limit fails on a slow CI machine and says
nothing on a fast one. How long things take is measured by hand, from a real
account's perf log ([perf-logging.md](../.claude/rules/perf-logging.md),
`scripts/bench-collect.ts`, `scripts/bench-compare.ts`).

Not covered by a test today:

- **Endurance**: no test opens and closes a dashboard many times and counts
  what is left (listeners, nodes on `<body>`). Only the scatter plot has one.
- **Volume**: no test scans 50,000 rows. The row scan's batches are tested
  with small ones.
- **Scalability**: the simulation runs one tab. Several tabs against one
  server bucket are tested by the split's arithmetic, not by a run.

## The gates in detail

### The architecture rules

`test/guards/architecture.test.ts` holds fifteen:

1. `core/` does not import `apps/`.
2. `core/` does not import `ui/`.
3. `ui/` does not import `apps/`.
4. `apps/` does not import `main`.
5. No `[key: string]: any`.
6. No raw `fetch()` or `pageFetch()`: use `rateLimiter.fetch()` (exceptions:
   `rate-limiter.ts`, `page-context.ts`, `dev/`).
7. No raw `console.*`: use `createLogger()` (exceptions: `logger.ts`,
   `perf-logger.ts`, `dev/`).
8. The legacy NSFW localStorage keys only in the migration code of
   `core/settings.ts`.
9. `/counts/posts.json` addresses only through `fetchRemoteCount()`.
10. A `/wiki_pages/` link encodes the tag's name, which can contain `/`
    (`fate/grand_order`).
11. `new RateLimitedFetch(` only in `main.ts`, one bucket a tab. `DataManager`,
    `AnalyticsDataManager`, the three Apps and `UserAnalyticsDataService` take
    the limiter as a required argument. A bucket made elsewhere ignores the
    split between tabs and the pause after a 429, and doubles the rate.
12. The position formula of a popover (`getBoundingClientRect` with
    `pageXOffset` / `pageYOffset`) only in `ui/popover-utils.ts`.
13. `dev/` does not import `core/`, `ui/` or `apps/`.
14. No inline script in markup: `on*="…"` attributes in HTML strings, `on*`
    attributes set by `setAttribute` or d3's `.attr`, `javascript:` addresses.
    Danbooru's CSP has no `unsafe-inline`, so they silently do nothing. Attach
    listeners; where innerHTML redraws, use a delegated listener on the outer
    container (`ui/thumb-fallback.ts`).
15. The user dashboard's widgets do not import each other: a file in
    `apps/user-widgets/` belongs to the widget whose name it is or starts with
    (`pie`, `pie-render`) and imports only that widget's files, `shared/` and
    modules outside.

**A rule that checks nothing passes.** These tests filter file paths as strings,
and a filter that matches no file finds no violation. Compare paths through
`relFromSrc()`: on Windows `path.relative` returns backslashes, so `'apps/'`
never matches. A new rule asserts that it read more than no files.

### The budgets

Each holds the number of now, per file, in a JSON beside it. A file over its
number fails, and a number above the count fails too, so it only goes down.

| Guard | Counts |
|---|---|
| `inline-style-budget` | Literal style declarations outside `styles.ts` ([styling.md](styling.md)) |
| `file-size-budget` | Lines of a source file: 1,500, or its own number. One that shrinks by more than 100 lines lowers it. `styles.ts` and the generated sample are not counted |

`writing-rules.test.ts` is no budget: what the writing rules of CLAUDE.md ban
may not appear at all, a helper may not be defined twice, and a document's link
must lead somewhere. The few exceptions stand in the test with their reasons.

### Complexity and dead code

ESLint caps a function at 200 lines (blank lines and comments not counted), a
depth of 6, a complexity of 15 and 4 nested callbacks. The functions that were
over when the caps came carry a disable that says so; a new one is split. `knip`
(`npm run check:dead`) finds unused files, exports, types and dev dependencies.

### Coverage

`npm run coverage` fails when lines, statements, functions or branches fall under
the floors in `vitest.config.ts`. A floor is raised when a run is a point or more
above it, never lowered. Coverage says which code no test runs, not that the code
is right: a test that asserts nothing about what the user sees or a function
returns does not count as cover. CI runs it in place of the plain tests.

### Screenshots

The baselines are per platform (`…-chromium-linux.png`, `-win32`, `-darwin`).
Without one, the first run fails with "A snapshot doesn't exist … writing actual"
and makes one from the code at hand, and every pass after that compares against
that. So make a new platform's baselines from `develop` and commit them. The
populated dashboard has linux ones only.

`test/e2e/user-analytics-full.spec.ts` is the net under the user dashboard. The
real `UserAnalyticsApp` runs over 8,000 seeded rows
(`test/e2e/fixtures/dashboard-seed.ts`) and a mock of Danbooru's API that answers
every search from those same posts (`test/e2e/helpers/mock-danbooru.ts`). A
request the mock cannot answer fails the test, so a new endpoint or metatag needs
a line there.

- It pictures the whole dashboard (light, dark, NSFW, a phone, the seasons and the
  birthdays) and each state of a widget a click reaches. Behaviour without a
  picture is asserted in the same file: taps, keyboard walks, what a second hover
  sends, a second tab, a widget a release adds.
- What the pixels depend on is pinned: the clock, `Math.random`, the zone and
  locale, the upload card's animation, the sample of uploaders, and the script's
  version (`fixVersion`), so that a release changes no picture.
- No pixel may differ at a colour `threshold` of 0.02, just above Chromium's noise
  on rounded corners (4/255). Playwright's default, 0.2, lets a border move
  unnoticed.
- A refactor passes it unchanged. For an intended change, look at the difference,
  then `npm run test:e2e:update`, and `npm run previews:update` for the layout
  editor's pictures of the widgets.
- In the dev server `import … from 'd3'` is the npm module, which d3-cloud (a CDN
  script on the global `d3`) never reaches, so the mock serves that module as a
  re-export of the global one.

In a cloud session the installed Chromium is not the one `@playwright/test` looks
for: run with a local config that spreads `playwright.config.ts` and sets
`use.launchOptions.executablePath` to `/opt/pw-browsers/chromium`. The harnesses
need `cdn.jsdelivr.net` and `d3js.org`.

### Accessibility

`test/e2e/a11y.spec.ts` opens the same dashboard (light with every widget opened,
dark, a phone, the backdrops), the layout editor, the sync settings, the toasts
and what a press opens in the widgets. Over each it runs axe-core's default rules
and `pointer-only`, a count of elements drawn clickable that a keyboard cannot
reach. A drawing hidden with `aria-hidden="true"` whose clicks are links beside it
is skipped.

The failing nodes per rule must equal `test/e2e/a11y-baseline.json`. A rise fails,
and so does a drop: a fix lowers the file.

The rest of the spec walks by keyboard:

| Where | What it asks |
|---|---|
| The status line | Tab to 📊, Enter opens the report as a focused dialog (`ui/modal.ts`'s `dialog`: Tab stays inside, Escape closes, the focus goes back). ⚙ the same way |
| The scatter plot | The rating switches (`aria-pressed`), the score labels, whose focus draws the threshold line, and the line at 10 in Tag Count mode, whose tooltip takes the focus and gives it back on Escape |
| The tag cloud | One Tab stop, the most used word; the arrows, Home and End move it (roving `tabindex`); a keyboard focus shows the tooltip (`:focus-visible`); Enter or Space opens the search |
| The monthly chart | The same, from the latest month |
| Reduced motion | Nothing moves for longer than 0.01ms but the spinners and the upload card |
| Forced colours | One tab of each group pressed and filled, the colour keys still in their colours |

A mouse press never focuses a word of the cloud or a month: Chrome rings any
focused SVG element, and the ring outlives the click.
