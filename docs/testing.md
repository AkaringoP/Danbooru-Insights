# Testing

How the tests are laid out, which to run while working, and what kinds there
are. The gates a change must pass are in [CLAUDE.md](../CLAUDE.md) (Evaluator
Rubric); this page is about running less than everything in between.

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

| Folder | What is tested | Files | Tests |
|---|---|---|---|
| `test/guards/` | The repository's rules, checked on the sources as text: dependency direction and the other architecture rules, the inline style and file length budgets, where the tests are | 4 | 27 |
| `test/common/` | What every app stands on: the rate limiter and its lanes, the database and its migrations, storage quota, settings, the entry point, time zones, seasons, the milestones' steps, the update check, shared UI parts (modal, toast, popovers, taps) | 41 | 596 |
| `test/grass/` | GrassApp: the contribution graph, its data and integrity checks, thresholds and their tuning, the month popover, the graph's settings popover | 15 | 305 |
| `test/tag/` | TagAnalyticsApp: the monthly history and reports, rankings, milestones, pies, lost counts, the cache, Top Artists and Popular Posts | 18 | 274 |
| `test/user/data/` | `AnalyticsDataManager`: the syncs and their repair, the stored rows, what is counted from them | 11 | 348 |
| `test/user/dashboard/` | The dashboard around its widgets: the app, the header, the status line, the sync views, resources, the layout and its editor | 14 | 256 |
| `test/user/widgets/` | One widget each, its rules in `core/` and its drawing | 35 | 518 |
| `test/user/preview/` | The preview popover: the profile card and its badges, At a glance, the tag rank card | 19 | 350 |
| `test/dev/` | The diagnostic panel and the log capture | 4 | 29 |
| `test/scripts/` | The upload archive's collector and the sample script | 3 | 38 |
| `test/helpers/` | Shared by tests (the model of Danbooru's rate limits, deferred promises) | | |
| `test/e2e/` | Playwright: see below | 10 | 80 |

A test that needs the DOM starts with `// @vitest-environment jsdom`; the rest
run in Node. Tests on a real IndexedDB import `fake-indexeddb/auto`.

## End to end

`npm run test:e2e` runs all of it (3 to 5 minutes); the parts:

| Command | Specs | For a change to |
|---|---|---|
| `npm run test:e2e:grass` | `grass-renderer`, `profile-layout`, `settings-popover` | The graph and the profile page |
| `npm run test:e2e:user` | `user-analytics`, `user-analytics-full`, `pie-widget` | The user dashboard and the preview popover |
| `npm run test:e2e:a11y` | `a11y` | Anything a reader sees, in either dashboard |
| `npm run test:e2e:common` | `smoke`, `db-migration` | The entry point, the database |

All of it is still run once before a merge (Gate 8). The tag dashboard has no
pictures of its own: `smoke` opens it, and its parts are unit tested.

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
