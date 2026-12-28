# Danbooru Insights

[![version](https://img.shields.io/badge/version-10.6.1-blueviolet)](CHANGELOG.md)
[![docs](https://img.shields.io/badge/docs-wiki-informational)](https://github.com/AkaringoP/Danbooru-Insights/wiki)
[![license](https://img.shields.io/badge/license-MIT-green)](LICENSE)
![platform](https://img.shields.io/badge/platform-Userscript-orange)
![typescript](https://img.shields.io/badge/typescript-✓-blue)
![build](https://img.shields.io/badge/build-Vite-646CFF)

**Danbooru Insights** (formerly **Danbooru Grass**) is a userscript that adds analytics to [Danbooru](https://danbooru.donmai.us/) profile, wiki and artist pages. It is three apps in one script:

| App | Where | What it is |
|---|---|---|
| **GrassApp** | Profile pages | A GitHub-style **contribution graph**: uploads, approvals and notes by day, with an hourly view, 12 themes and selectable grass colours. |
| **UserAnalyticsApp** | Profile pages, from the **📊** beside the user's name | A **preview popover** and a **dashboard** of a user's uploads: what they upload, when, and how it is received, in widgets you arrange yourself. |
| **TagAnalyticsApp** | Wiki and artist pages | A **dashboard of one tag**: its history, top uploaders and approvers, top artists, popular posts and milestones. |

It works at every account level, with no Gold-only features; a few things need you to be logged in.

## Examples
#### GrassApp
<img width="820" alt="GrassApp: the contribution graph" src="https://github.com/user-attachments/assets/968da1d7-6763-4e93-9c41-902ba39181bf" />

#### UserAnalyticsApp
<img width="264" align="top" alt="UserAnalyticsApp 1: At a glance, the pie, Popular Posts, Milestones, Monthly Activity and Taste Timeline" src="https://github.com/user-attachments/assets/65fa69c2-7d29-426d-b29c-6190db1e9d40" />
<img width="264" align="top" alt="UserAnalyticsApp 2: Signature Characters and Uploader Type" src="https://github.com/user-attachments/assets/d641f857-4ebc-460c-a29f-2ab3053221e4" />
<img width="264" align="top" alt="UserAnalyticsApp 3: Created Tags, Tag Cloud and Post Performance" src="https://github.com/user-attachments/assets/422092b2-649a-43ff-8a65-403ef8bb8928" />

#### TagAnalyticsApp
<img width="400" align="top" alt="TagAnalyticsApp 1: the totals, the pies, the rankings, Top Artists and Popular Posts" src="https://github.com/user-attachments/assets/261fbd08-5bed-46e4-b697-b449108d4017" />
<img width="400" align="top" alt="TagAnalyticsApp 2: Milestones and Post History" src="https://github.com/user-attachments/assets/17035f4f-cbc5-438d-a868-197a168ed63f" />

Click a picture for its full size. They are taken with made-up data.

---

## Install

1. Install a userscript manager: **[Tampermonkey](https://www.tampermonkey.net/)** (recommended) or Violentmonkey.
2. **[Click here to install the script](https://github.com/AkaringoP/Danbooru-Insights/raw/build/danbooruinsights.user.js)**.
3. Confirm the installation in your manager when prompted.
4. Open any Danbooru profile, wiki or artist page.

The script updates itself from the `build` branch. It needs no permission from the manager (`@grant none`).

> **Official source.** The install link above, the `build` branch of this repository, is the only official copy. The `testbuild` branch carries work-in-progress builds published automatically before review; use it only to test a change on purpose.

> **An early copy?** If you installed v5.x to v8 from the old `AkaringoP/JavaScripts` repository, remove that copy from your manager: it still runs beside this one and changes the saved data. See [Installing and Updating](https://github.com/AkaringoP/Danbooru-Insights/wiki/Installing-and-Updating#older-copies).

---

## Quick Start

**On a profile** (`/users/<id>`, or your own `/profile`):

1. The **contribution graph** appears beside the Statistics table. Pick Uploads, Approvals or Notes and a year; hover a cell for its count, click it for that day's search.
2. Rest the mouse on **📊** beside the user's name for a mini-report (on a phone, tap **📋**; ⚙ can give a computer that button too).
3. Click **📊** for the dashboard. The first time, the user's uploads are fetched once and kept in your browser; a large account takes a couple of minutes, later opens take seconds.
4. **🧩** on the status line chooses which widgets the dashboard shows and in what order; **⚙** holds its settings.

**On a tag** (`/wiki_pages/<tag>` or `/artists/<id>`): click the chart button beside the title. The first click analyzes the tag; the report is then kept for a day.

The [wiki](https://github.com/AkaringoP/Danbooru-Insights/wiki) covers each piece in detail.

---

## What it does

- **Contribution graph**: three metrics, a card for each month (compared with the month and the year before), a 24-hour distribution, resizable and movable, 12 themes with 4 grass colours each, thresholds you set or auto-tune.
- **Preview popover**: a profile card, an "At a glance" summary of the newest 200 uploads, a grid of recent uploads with status and mintag / abandoned labels, and a strip of the last 200 actions with suspicious ones picked out.
- **User dashboard**: twelve widgets, among them At a glance, a pie with 13 tabs (copyright, character, artist, favorites, status, rating, source site and more), Monthly Activity by rating with a running total, Taste Timeline, Milestones, Tag Cloud, Created Tags and Post Performance (a scatter plot with a median band).
- **Tag dashboard**: monthly post history with a running total, top uploaders and approvers, Top Artists, Popular Posts, milestones, and status, rating and related-tag pies.
- **Shared**: light and dark dashboard themes, seasonal backdrops and birthdays, phone layouts with a two-tap rule, full keyboard access, reduced motion and high contrast followed.
- **Gentle on Danbooru**: everything is kept in your browser after the first fetch, and every request goes through one rate limiter shared by all your tabs.

---

## Documentation

The user manual lives in the [wiki](https://github.com/AkaringoP/Danbooru-Insights/wiki):

| App | Page | What's in it |
|---|---|---|
| **GrassApp** | [The Contribution Graph](https://github.com/AkaringoP/Danbooru-Insights/wiki/The-Contribution-Graph) | Metrics, the month card, the hourly distribution, moving and resizing, themes and thresholds. |
| **UserAnalyticsApp** | [The Preview Popover](https://github.com/AkaringoP/Danbooru-Insights/wiki/The-Preview-Popover) | The profile card, At a glance, recent uploads and their labels, the activity strip, Suspicious. |
| | [The User Dashboard](https://github.com/AkaringoP/Danbooru-Insights/wiki/The-User-Dashboard) | The status line, opening the report, the header, loading and failures, the report's settings. |
| | [Dashboard Widgets](https://github.com/AkaringoP/Danbooru-Insights/wiki/Dashboard-Widgets) | Each of the twelve widgets. |
| | [Arranging the Dashboard](https://github.com/AkaringoP/Danbooru-Insights/wiki/Arranging-the-Dashboard) | The 🧩 layout editor. |
| | [Syncing a User's Uploads](https://github.com/AkaringoP/Danbooru-Insights/wiki/Syncing-a-Users-Uploads) | The kinds of sync, the one-time update after v10, how fresh the numbers are. |
| **TagAnalyticsApp** | [The Tag Dashboard](https://github.com/AkaringoP/Danbooru-Insights/wiki/The-Tag-Dashboard) | History, rankings, Top Artists, Popular Posts, milestones, what is locked logged out, its settings. |
| **Common** | [Stored Data and Requests](https://github.com/AkaringoP/Danbooru-Insights/wiki/Stored-Data-and-Requests) | Where the data is, what each app keeps, request limits, time zones, starting over. |
| | [Settings and Themes](https://github.com/AkaringoP/Danbooru-Insights/wiki/Settings-and-Themes) | Where each ⚙ is; dashboard theme, NSFW, seasonal backdrops. |
| | [Phones and Keyboard](https://github.com/AkaringoP/Danbooru-Insights/wiki/Phones-and-Keyboard) | The two-tap rule, keyboard access, reduced motion, high contrast. |
| | [Troubleshooting and FAQ](https://github.com/AkaringoP/Danbooru-Insights/wiki/Troubleshooting-and-FAQ) | Messages and marks, app by app; common questions. |
| | [Installing and Updating](https://github.com/AkaringoP/Danbooru-Insights/wiki/Installing-and-Updating) | Requirements, updates, channels, older copies, uninstalling. |

---

## Storage & Privacy

- **Everything stays in your browser**, in the storage of `danbooru.donmai.us`: the graph's daily counts, a small row per synced upload, tag reports and your settings. No images are stored.
- **Nothing leaves the browser** except requests to Danbooru's public API. The script uses no `GM_*` API and cannot reach other sites.
- **Old data goes by itself**: other users' synced uploads after 14 days without use, graph data after 90 days, tag reports after 7 days (adjustable). The user on screen is never touched.

Details: [Stored Data and Requests](https://github.com/AkaringoP/Danbooru-Insights/wiki/Stored-Data-and-Requests).

---

## Compatibility

- Tested with Tampermonkey on Chrome, Edge, Whale and Firefox. Safari should work with Userscripts.app or Tampermonkey for Safari. The graph and both dashboards work on phones and tablets.
- Loads `d3`, `d3-cloud`, `cal-heatmap` and `Dexie` at fixed versions from jsDelivr (`@require`).
- Logged out, what needs three search tags or Danbooru's reports is locked: some pie slices and thumbnails, uploader rankings, and the tag dashboard's rankings and a large tag's history and milestones.
- **Updating from v9**: the first dashboard open after the update updates the stored posts once; a progress line shows, and the Source tab fills in when it ends.

---

## Changelog

Major and minor versions; every release, fixes included, is in [CHANGELOG.md](CHANGELOG.md).

- **v10.2** — Uploader Type: how a user uploads, as one of four types among the last year's uploaders; At a glance in three lengths.
- **v10.1** — Signature Characters: the characters Danbooru would hardly have without a user's uploads.
- **v10.0** — A dashboard you arrange yourself (🧩 layout editor); Taste Timeline, Artist and Source pies, Monthly Activity by rating with a running total, a median band on Post Performance, uploader rankings, a profile card; the tag dashboard's Top Artists and Popular Posts; seasonal backdrops and birthdays; keyboard access, AA contrast, reduced motion, high contrast.
- **v9.13** — The database opens after an older copy of the script touched it; PC Firefox gets the desktop layout; the tag dashboard follows the account's time zone.
- **v9.12** — Far fewer requests: pies counted from the synced posts, tag history from Danbooru's reports, pacing per Danbooru limit.
- **v9.11** — "At a glance": the user summed up in two lines.
- **v9.10** — Full syncs of large accounts finish in one run; a rate limiter that adapts to 429s.
- **v9.9** — The dashboard opens in seconds after a sync; month card charts.
- **v9.8** — The graph's month card.
- **v9.7** — The preview popover; mintag and abandoned upload detection.
- **v9.6** — Counts that refresh, loading progress, Tag Cloud signatures, widget gating.
- **v9.5** — Threshold auto-tune.
- **v9.4** — Quota-safe storage; faster tag analytics.
- **v9.1 – v9.3** — Dark mode for the dashboards, vertical drag and snapping for the graph.
- **v9.0** — Mobile support, the scatter plot rewrite, Tag Cloud and Created Tags.
- **v8.x** — New widgets, the theme system, request pacing shared between tabs.
- **v7.0** — TypeScript, Vite and a unit-test suite.
- **v6.x** — TagAnalyticsApp; token-bucket rate limiting; the resizable, movable graph.
- **v4.x – v5.x** — The analytics dashboard (renamed from *Danbooru Grass*), hourly activity, approvals.
- **v2.0 – v3.x** — The contribution graph, themes and thresholds.

---

## Development

```bash
git clone https://github.com/AkaringoP/Danbooru-Insights.git
cd Danbooru-Insights
npm install          # also wires the pre-commit hook

npm run dev          # Vite dev server with HMR
npm run test         # Vitest unit tests (2,000+)
npm run test:e2e     # Playwright e2e: screenshot baselines and accessibility checks (53)
npm run lint         # GTS lint (npm run fix to auto-fix)
npm run check:dead   # knip dead-code detection
npm run build        # vitest run && tsc && vite build → dist/danbooruinsights.user.js
```

The pre-commit hook chains `build → lint → check:dead` and is skipped when only docs change. Architecture rules (layer direction, one shared rate limiter, no raw `fetch`, independent widgets) are tests of their own.

See [CLAUDE.md](CLAUDE.md) for the contributor guide: architecture, layer rules, conventions and the evaluator rubric. [docs/](docs/) holds the debugging guide and design notes.

---

## Credits

- **Author**: [AkaringoP](https://danbooru.donmai.us/users/701499)
- **Co-Author**: Claude Code with VS Code (AI)
- **Birthday backdrops**: the blobs are [Blobmoji](https://github.com/C1710/blobmoji)'s, the community's continuation of Google's blob emoji (Apache License 2.0, a copy in [third_party/blobmoji](third_party/blobmoji/LICENSE)), the partying one mirrored, simplified and given a sash, the two beside Danbooru's box drawn after its 😮 and 😄; the sash's lettering is traced from [Klee One](https://github.com/fontworks-fonts/Klee) (SIL Open Font License 1.1); the box is redrawn after [Danbooru](https://github.com/danbooru/danbooru)'s logo.

## License

MIT — see [LICENSE](LICENSE).
