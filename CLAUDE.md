# DanbooruInsights: notes for Claude

A Tampermonkey userscript that adds a GitHub-style contribution graph and
analytics dashboards to Danbooru's profile, wiki and artist pages. TypeScript,
bundled by Vite into one `.user.js`. Repository: `AkaringoP/Danbooru-Insights`.

This page holds what every change needs. What a feature does and why is in
`docs/`, one page a subject: **read the page before changing the feature, and
change it with the feature** ([where to look](#where-to-look)).

## Working principles

- **Search before reading**: find the target with Grep or Glob; do not read whole files.
- **Report before changing behaviour** a user can see, and wait for the confirmation.
- **Test right after an edit**: `npm run test:changed`, one file, or one app's folder ([docs/testing.md](docs/testing.md)). Not the whole suite each time: the pre-commit hook runs it.
- **Trust the gates below, not a feeling** that something looks fine. When one fails, fix the cause: no whitelist, no suppression, no way around.
- **Name the changed files** and how they changed in every report.
- **One task at a time.**
- **The userscript header and `dist/` are generated** (`vite.config.ts`): never edit them by hand.
- **Repository documents are in English.** The one exception is `.archive/v<version>.md`, the record of a major release, in Korean. The rest of `.archive/`, `TASK.md` and `PLAN.md` stay local.

## Writing rules

They hold for code, comments, documents, commit messages and pull requests. The
ones marked (guard) are checked by `test/guards/writing-rules.test.ts`. The
same rules for the author's other repositories: [shared-standards.md](docs/shared-standards.md).

- **A comment says why the code is as it is now.** Not what the next line does, how it used to work, when it changed or who decided: the CHANGELOG and git hold that. A trap already met is told as a present fact ("a null count is not 0: Danbooru gives it when counting takes too long").
- **No internal task numbers in code** (guard): a reader cannot look them up. **No release numbers in comments** (guard), unless the code handles data that release wrote.
- **No commented-out code.** Delete it, git keeps it.
- **No em dash** (guard). A comma, a colon, brackets or a full stop. The one exception is the lone mark for an unknown value in a chart's legend.
- **A `catch` that swallows an error says why that is safe**, in a sentence.
- **Use the shared helper.** DOM elements come from `src/ui/dom.ts`. Search before writing a small helper; two files never define the same one (guard).
- **Emoji in the interface only where they are the control or the state** (guard): the buttons 📊 ⚙ 🧩 📋 🔄 🗑 ❔ 👎 and the marks 🔒 ⚠ ★ ✓.
- **Documents are pages, not walls**: headings by subject, short paragraphs, a table for parallel facts. A decision goes in [docs/decisions.md](docs/decisions.md) with its reason, not into the text about the feature.
- **No counts in the README** that go out of date (tests, files, lines).
- **Commit subjects** are `type(scope): what changed`, the scope left out or one of `grass`, `user`, `tag`, `sync`, `db`, `ui`, `e2e`, `docs`, `deps`. One change a commit. Claude's co-author line stays: the use of AI is stated, not hidden.
- **Fixes wait for each other**: small fixes of one day go out as one release, unless one of them stops people from using the script.

## Code rules

- TypeScript by [GTS](https://google.github.io/styleguide/tsguide.html), checked by `npm run lint`.
- The dependency goes `core/ → ui/ → apps/`; a lower layer never imports a higher one ([docs/architecture.md](docs/architecture.md)).
- `@grant none`: no `GM_*`. Browser only, no Node APIs. Libraries come through `@require`, are read by their name and never from `window`, and requests go through the shared rate limiter: the script may run in a sandbox apart from the page.
- `d3` is `any`: use the `D3Any` alias, do not add `@types/d3`.
- A change of the database's schema bumps the version in `core/database.ts`. Only an indexed field can be queried.
- CSS lives in `GLOBAL_CSS` (`src/styles.ts`), its classes begin with `di-`, a fixed value is a class and not an inline style ([docs/styling.md](docs/styling.md)).
- Danbooru's search tag limit follows the viewer's level: 2 terms logged out, 3 for a Member, none from Gold. Fit a new query to 2, or check it with `fitsViewerTagLimit`. `user:`, `order:`, `has:`, `fav:` and `source:` cost one each.
- A count that did not come is unknown, never 0 ([docs/counting.md](docs/counting.md)).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite's dev server |
| `npm run build` | Tests, types and the bundle in `dist/` |
| `npm run lint`, `npm run fix` | GTS |
| `npm run test:changed` | The tests of what changed since the last commit, then the guards |
| `npm run test` | Every unit test. One folder: `test:grass`, `test:user`, `test:tag`, `test:common`, `test:guards` |
| `npm run coverage` | The tests with coverage and its floors |
| `npm run check:dead` | knip: unused files, exports, dependencies |
| `npm run test:e2e` | Playwright. One part: `test:e2e:grass`, `:user`, `:tag`, `:a11y`, `:common` |
| `npm run test:e2e:update` | New baselines, for an intended visual change only |
| `npm run previews:update` | The layout editor's pictures of the widgets, after a visible change to one: look at them, then commit |

## Gates

Work is done when 1 to 7 pass. The pre-commit hook (`.githooks/pre-commit`) runs
them all; running one during the work is faster feedback. What each checks:
[docs/testing.md](docs/testing.md).

| # | Gate | Command |
|---|---|---|
| 1 | Types | `npm run compile` |
| 2 | Lint and style | `npm run lint` |
| 3 | Tests | `npm run test` |
| 4 | Architecture rules and budgets | `npm run test:guards` (part of 3) |
| 5 | The build | `npm run build` |
| 6 | Complexity caps | `npm run lint` |
| 7 | No dead code | `npm run check:dead` |
| 8 | End to end, before a merge | `npm run test:e2e` |
| 9 | Coverage, before a merge and in CI | `npm run coverage` |

## Branches and releases

- `main` holds releases, `develop` is where work comes together; both stay releasable and take no direct commit. Work happens on `feature/<short-name>` or `hotfix/<short-name>`, from `develop`.
- `APP_VERSION` in `src/version.ts` is the one place of the version. A release adds its CHANGELOG section with `<a id="vX.Y.Z"></a>` above the heading.
- The update notice reads the version from the author's forum post, so a release shows as an update once it is written there ([docs/update-notice.md](docs/update-notice.md)).
- The user manual is the [GitHub wiki](https://github.com/AkaringoP/Danbooru-Insights/wiki), a repository of its own that a cloud session cannot push to: hand the changed pages to the user as files. A page over 18,000 characters goes in parts cut at a heading (`Name-1of2.md`, `Name-2of2.md`): a longer copy loses its end, at 20,000. A change users can see goes into the CHANGELOG and the manual, not into the README.

## Delegating

The strongest model runs the main session and does the design, the debugging, the
reviews and any change under five files. A Sonnet subagent gets work that is
mechanical, clearly specified, and either wide (five files or more) or noisy. Its
prompt stands alone, since it cannot see the conversation, and its result is
reviewed and put through the gates like any other. Each item of `TASK.md` says
which way it goes: `Direct` or `Delegate (Sonnet)`.

## Glossary

| Term | Meaning |
|---|---|
| Grass | The contribution graph, a calendar heatmap |
| Quick Sync | The path for users with 1,200 posts or fewer: one page after another by cursor |
| Full Sync | Numbered pages by several workers, with retries, for larger accounts |
| Delta Sync | A tag's analysis brought up to date from its newest posts |
| Backfill | The run that adds new fields to the rows stored before them |
| Piestats | Cached statistics of the dashboard. No expiry of their own: a reader that needs fresh ones applies the count cache's TTL |
| At a glance | The written summary of a user: `lifetime` on the dashboard, `recent` (the latest 200) in the popover |
| Untagged, under-tagged | By the post as it is now: 3 or fewer, under 10 general tags, 15 minutes after upload |
| Mintag, abandoned | By what the uploader put in the first version. A different notion: do not mix the two |

## Where to look

| Before changing | Read |
|---|---|
| Anything in a new place | [architecture.md](docs/architecture.md): layers, modules, the page around the script |
| A test, or a failing gate | [testing.md](docs/testing.md) |
| The user dashboard, its widgets or the layout editor | [dashboard.md](docs/dashboard.md) |
| Signature Characters | [signature-characters.md](docs/signature-characters.md) |
| Uploader Type or its sample | [uploader-type.md](docs/uploader-type.md), [upload-archive.md](docs/upload-archive.md) |
| The preview popover, the profile card, the badges | [profile-card.md](docs/profile-card.md) |
| The tag dashboard's widgets | [tag-dashboard.md](docs/tag-dashboard.md) |
| A pie, a count, a picture, milestones | [counting.md](docs/counting.md) |
| CSS, colours, text, taps, toasts | [styling.md](docs/styling.md), [seasonal-backdrops.md](docs/seasonal-backdrops.md) |
| The rate limiter, or how many requests go out | [rate-limiting.md](docs/rate-limiting.md) |
| The update notice | [update-notice.md](docs/update-notice.md) |
| A sync | [sync-strategies.md](.claude/rules/sync-strategies.md) |
| A request to Danbooru | [api-endpoints.md](.claude/rules/api-endpoints.md) |
| The database | [database-schema.md](.claude/rules/database-schema.md) |
| Something slow | [perf-logging.md](.claude/rules/perf-logging.md) |
| Something that fails on a user's machine | [debugging.md](docs/debugging.md) |
| Why it is this way | [decisions.md](docs/decisions.md), [CHANGELOG.md](CHANGELOG.md), [.archive/v10.0.0.md](.archive/v10.0.0.md) |

**Danbooru itself.** Its limits and search rules change often. The facts already
checked are in `docs/danbooru/` of `AkaringoP/JavaScripts`
(`../JavaScripts/docs/danbooru/` in a cloud session), each with its source and
the commit it was checked at. Look there first, then in the source: the
`production` branch of [danbooru/danbooru](https://github.com/danbooru/danbooru)
(`app/models/user.rb`, `app/logical/post_query.rb`, `app/policies/`). When a
check finds something new, update that page and its `log.md`, and the pages here.
