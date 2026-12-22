# Danbooru Insights

![license](https://img.shields.io/badge/license-MIT-green)
![typescript](https://img.shields.io/badge/typescript-✓-blue)
![platform](https://img.shields.io/badge/platform-Userscript-orange)
![build](https://img.shields.io/badge/build-Vite-646CFF)
![version](https://img.shields.io/badge/version-10.0.0-blueviolet)

**Danbooru Insights** (formerly **Danbooru Grass**) is a comprehensive analytics suite for Danbooru users and tags. It injects GitHub-style contribution graphs and advanced dashboards directly into profile, wiki, and artist pages — no Gold-only features, and it works on every account level (a few things need you to be logged in).

The script consists of three main components:
* **GrassApp**: Visualizes user contributions (Uploads, Approvals, Notes) on a GitHub-like calendar heatmap with hourly activity analysis, 12 themes, and selectable grass color palettes.
* **UserAnalyticsApp**: Deep insights into a user's posting habits — milestones, a taste timeline, tag cloud, created tags discovery, post scores, and 13 distribution pie chart tabs, in a dashboard you arrange yourself.
* **TagAnalyticsApp**: A specialized dashboard for Artist, Copyright, and Character tags — historical trends, popular posts, active uploaders/approvers, and milestones for any specific tag.

## Examples
#### GrassApp
<img width="1365" height="404" alt="GrassApp" src="https://github.com/user-attachments/assets/a4c0bf04-0adf-4ebc-92c6-7123a693e237" />

#### UserAnalyticsApp
<img width="706" height="500" alt="UserAnalyticsApp 1" src="https://github.com/user-attachments/assets/30116ec5-497a-471e-bff5-9fb9a48baa41" />
<img width="706" height="525" alt="UserAnalyticsApp 2" src="https://github.com/user-attachments/assets/9ce42888-1f12-4b15-90bf-be2809d1b5b5" />

#### TagAnalyticsApp
<img width="608" height="685" alt="TagAnalyticsApp 1" src="https://github.com/user-attachments/assets/981b57c3-bb01-423b-927c-8a5f5a17d55b" />
<img width="564" height="551" alt="TagAnalyticsApp 2" src="https://github.com/user-attachments/assets/a66065f8-87cc-4d3e-9772-953ee037871e" />

---

## Features (v10)

### Grass / Contribution Graph
* **3 metrics**: Uploads, Approvals, Notes — switch via the metric selector in the graph header. Clicking a cell jumps to the corresponding Danbooru search (e.g. Notes cell → `/note_versions` filtered by updater + date).
* **Hourly activity heatmap**: Click the clock icon to overlay a 24-hour distribution showing what time of day the user is most active.
* **Month popover** (v9.8–9.9): hover (desktop) or tap (mobile) a month label for that month's summary — total, active days, busiest day, daily average, and a month-over-month delta. January compares against *last* December via a one-off lookup (local data → remembered value → single server query). A daily sparkline gives the month its shape, and a row of bars, one a month, its place in the year, with the year before beside it in grey when the browser holds it (v10); both follow the active grass palette. The card also compares the month with the same month a year before, without a request.
* **Resizable / movable layout**: Drag the corner handle to resize, drag the header to reposition (inline vs below the profile stats). Per-user settings persist in IndexedDB.
* **12 themes × 4 grass color palettes each**: 48 color combinations. Each theme remembers its own grass color.
* **Customizable thresholds**: Manual thresholds or one-click auto-tune (percentile-based, with a preview modal showing per-row source — `P40` / `P70` / `P90`).
* **Approval detail popover**: Click an approval cell to see the exact post IDs approved that day, with thumbnails on hover.

### User Analytics Dashboard
Open via the **📊 Button** next to the username.

* **Your own layout** (v10): the **🧩 button** on the profile's status line opens the layout editor. Switch widgets on or off, drag them by their handle (or press ↑ ↓) into the order you want, and see an example of each and a map of the dashboard. One layout applies to every profile and is saved in your browser.
* **At a glance** (v9.11): a short summary card at the top of the dashboard, built from your synced uploads — when they started and what they mainly upload (copyright / character shares, each linking to `user:<name> <tag>`), deleted / banned / pending counts with their share of all uploads, tagging health, and the long-term arc (30-day pace, current streak, busiest year, recent reception). Wording is coloured by tone (green / amber / red). Since v10 it also says, where the data shows it, which sites the uploads come from, how many copyrights and characters they span, how the top copyright changed over the years, and any lean to weekends, a weekday or a season.
  * **Uploader rankings** (v10): hover (or first tap) a copyright or character link to see that tag's top uploaders, the user's place and share. Needs a login.
* **Preview popover** (v9.7): hovering the 📊 icon shows a mini-report before you commit to the full dashboard — a **profile card** (v10: next milestone, most uploaded character and copyright, ratings, deleted share, uploads a month), an **At a glance** summary of the newest 200 uploads compared with the user's record (v9.11), a recent-uploads grid with status borders and suspicious / mintag / abandoned-upload labels, plus a colour-coded strip of the user's last 200 activities across 11 feed types, every legend entry linking out to the exact page. Touch devices get a 📋 mini-report button instead of hover.
* **Fast open after a sync** (v9.9): heavy tag distributions paint from cache and refresh in the background, so the dashboard opens in seconds even on 40k+ post accounts (was ~30s). Only the visible pie tab revalidates on open — the rest on first visit — with a "⟳ Updating…" badge while counts converge and in-place live patching when they land.
* **Live loading progress** (v9.6): a counter of the data loaded so far (`Loading dashboard · done/total`) with the names of what is still loading.
* **Pie Chart (13 tabs)**: Copyright, Character, Artist (v10), Favorites, Status, Rating, Commentary, Translation, Source site (v10), Gender, Breast Size (NSFW-gated), Hair Length, Hair Color.
  * **Sub-chart mode** (v9.6, Copyright / Character): Hover (desktop) or tap (mobile) a legend row — the pie redraws to show the parent's sub-tag breakdown, with a tooltip listing percentages and `/posts?tags=user:...+sub_tag` links.
* **Tag Cloud (4 category tabs)**: d3-cloud word cloud showing user's most characteristic tags per category (General / Artist / Copyright / Character).
  * **Signature filter** (v9.6): the General tab drops the 50 most-frequent site-wide tags *unless* the user uses them at a notably above-average rate (Lift ≥ 2.0). Result: your cloud shows tags actually characteristic of *your* work — not the same `1girl` / `simple_background` everyone has.
  * **Unlocks at 100 uploads** — below that the widget is left out, and the 🧩 editor shows 🔒 with the reason.
* **Created Tags**: discovers general tags created by the user (via NNTBot forum reports). Status indicator: Active / Aliased / Deprecated / Empty. Lazy-loaded.
* **Monthly Activity**: uploads per month, with a star on each milestone's month; a month opens its posts. **G / S / Q / E** switches (v10) choose which ratings are counted, and the month under the pointer is shown cut by rating. A line over the bars shows the running total of uploads on its own axis at the right (v10); it follows the rating switches.
* **Taste Timeline** (v10): each year's uploads split by the copyrights (or characters) that led some year, with that year's top three and best-scored post.
* **User History**: when the user joined, their first and 100th posts, and every level change since.
* **Scatter Plot (Post Performance) — Score / Tag Count mode**:
  * A **median** line and a band for the middle half of each month's (or quarter's) posts, with a switch to hide them (v10).
  * **G / S / Q / E** rating switches.
  * Hover any dot for a thumbnail preview (with score, favs, artist/copy/char metadata).
  * Drag to range-select; a popover lists the matched posts.
  * Score mode: filter by downvote count (`>0`, `>2`, `>5`, `>10`).
  * Tag Count mode `Y=10` click: jump to posts with fewer than 10 tags (general or total).
  * Adaptive grid density (v9.6): Y-axis step picks the nicest round value relative to the max, so small and large users see consistently ~6 grid sections.
  * **Unlocks at 300 uploads** — left out below that, as the Tag Cloud is.
* **Milestones**: configurable target ladder (Auto / Every 1k / 2.5k / 5k / 10k / Repdigit 111-11111). The "Next Milestone" card shows progress to the upcoming target.
* **Popular Posts**: a thumbnail card — Recent Popular, Most Popular or Random. Filtered to `status:active` (v9.6) so banned/deleted posts don't surface as blank cards.
* **Count refresh TTL** (v9.6): the dashboard's count-driven distributions (status, rating, tag distributions, etc.) auto-refresh after a configurable window (default 10 min, user-settable). Previously these were "trust until reset" — could go arbitrarily stale.
* **Seasonal backdrop** (v10): for two weeks each, cherry blossoms, summer fireworks, Halloween and Christmas decorate the user and tag dashboards. On the anniversary of the day a user joined, their dashboard throws a birthday party, and Danbooru's own birthday (post #1, in May) gets one on both dashboards. It can be switched off in the settings.
* **Accessibility** (v10): the dashboard and its settings work from the keyboard, and the system's reduced-motion and high-contrast settings are followed.

### Tag Analytics Dashboard
Visit any Wiki page (`/wiki_pages/TAG_NAME`) or Artist page (`/artists/NUMERIC_ID`) and click the chart button next to the title.

* **History chart**: monthly post counts going back to the tag's first appearance, with the running total as a line over the bars (v10).
* **Top uploaders / approvers**: top-ten lists for all time, the last year and the first 100 posts.
* **Top Artists** (v10, copyright and character pages): the ten artists with the most posts of the tag.
* **Popular Posts** (v10): one post at a time — popular this month, most popular or random.
* **Milestones**: the posts that marked round numbers, with steps that scale to the tag's size.
* **Logged out**: Danbooru's reports need a login, so the rankings, and a large tag's history and milestones, are locked.
* **Small-tag optimization**: tags with ≤1,200 posts are fetched entirely into memory — instant render, no DB storage, no incremental sync overhead.

### Mobile Support
* **Responsive layout**: both dashboards fill the viewport (`100dvh`); widgets reflow under 768 px.
* **2-step tap interactions**: the first tap shows the details, a second tap on the same item (or on its tooltip) opens it, a tap elsewhere or a scroll closes it — heatmap cells, pie slices, months, scatter dots, tag cloud words and tag links alike.
* **Browser Back button**: closes open modals (via `history.pushState`).

### Theme System (12 Themes × 4 grass palettes = 48 combinations)
* **Light**: Light, Solarized Light, Sakura, Lavender, Ice, Aurora
* **Dark**: Midnight, Solarized Dark, Dracula, Ocean, Monokai, Ember
* **Grass Color Picker**: 4 selectable palettes per theme (Green, Blues, Purples, Oranges, Viridis, Plasma, Inferno, Magma, Turbo, …) inspired by d3-scale-chromatic. Per-theme memory — each theme remembers its own last-used grass color.
* **Dashboard theme**: Auto (follows Danbooru's theme), Light or Dark, for the dashboards and their popovers.

### Performance & Reliability
* **Rate-limited fetcher**: one token bucket of 4.5 req/sec (no bursts, up to 8 concurrent) with multi-tab coordination, plus a separate lane for each of Danbooru's per-action limits (counts, reports, related tags). Every dashboard code path goes through the one shared limiter (enforced by an architecture test since v9.9). Since v9.10 it adapts to Danbooru's 429s — a gentle restart after a pause, a halved rate that recovers below the rate that drew the 429, doubling pauses when a 429 lands right after resuming, and `X-Rate-Limit` / `Retry-After` honoured when present.
* **IndexedDB persistence**: post history, daily counts, piestats, and tag analytics cached locally. Quota-safe writes — least-recently-used non-current-user data is evicted on `QuotaExceededError`, never the current user's.
* **Honest syncs** (v9.9): a sync that could not fetch every page warns and resumes on the next open instead of claiming success over partial data, and posts that vanished from Danbooru entirely since the last sync (expunged, or no longer credited to the user) are pruned from the local mirror so milestones and counts don't drift. Since v9.10 rate limits, timeouts and dropped connections are retried, so a full re-sync of a large account finishes in one run.
* **Persistent storage opt-in** (v9.4+): after first successful sync, requests `navigator.storage.persist()` to survive Safari ITP / Chrome heuristic eviction.

### Engineering
* **2,000+ Vitest unit tests** + **53 Playwright e2e tests** (screenshot baselines of the graph and dashboard, accessibility checks; a mandatory pre-merge gate).
* **Architecture fitness tests**: layer-direction enforcement, raw `fetch()` ban, NSFW localStorage key consolidation, `/counts/posts.json` URL consolidation, popover-position formula consolidation, wiki-link tag-name encoding, shared-rate-limiter construction, no inline scripts, independent dashboard widgets.
* **Pre-commit hook**: `npm run build` → `npm run lint` → `npm run check:dead` (knip) chained. Blocks regressions before commit.

---

## Installation

1. Install a UserScript manager:
   * **[Tampermonkey](https://www.tampermonkey.net/)** (recommended — Chrome / Edge / Whale / Firefox / Safari)
   * Violentmonkey also works
2. **[Click here to install the latest release](https://github.com/AkaringoP/Danbooru-Insights/raw/build/danbooruinsights.user.js)**
3. Confirm the installation in your UserScript manager.

The script auto-updates from the GitHub `build` branch — new releases reach you without manual reinstall.

If you installed an early version (v5.x to v8) from the old `AkaringoP/JavaScripts` repository, remove that copy from your UserScript manager: it still runs beside the new one and changes the saved data. Since v9.13 this no longer stops the script, and the diagnostic panel (`#di_diag`) shows an **Old copy trace** line while it is there.

---

## Usage

### 1. Profile pages (GrassApp + UserAnalyticsApp)

Visit any user profile, e.g. `https://danbooru.donmai.us/users/701499` or your own `/profile`.

* The **Contribution Graph** appears automatically above the statistics section. Hover any cell for the date + count; click to jump to the matching Danbooru search.
* The metric selector (top-left of the graph) switches between **Uploads / Approvals / Notes**.
* The graph's **⚙️ button** opens its settings popover — color theme, grass color, contribution thresholds, etc.
* The **⚙️ button** on the profile's status line holds the report's settings: how many missing uploads the report opens with before it syncs first, the count-refresh interval, the dashboard theme and the seasonal backdrop. The **🧩 button** beside it arranges the dashboard.
* The **📊 button** (next to the username) opens the **Analytics Dashboard** modal. Inside the dashboard:
  * Read the **At a glance** summary at the top, then tab through the 13 pie chart categories.
  * Scroll down for **Monthly Activity**, **Taste Timeline**, **Created Tags**, **Tag Cloud** (4 category tabs), **Scatter Plot** (Score / Tag Count modes) and the other widgets (in the default order).
  * The dashboard header has the **Enable NSFW** checkbox and a 🗑️ button that deletes the saved data.
  * Press the browser **Back** button or click outside the modal to close.
* The graph supports drag-resize (corner handle) and drag-move (header). Inline vs below-stats layout is toggleable.

### 2. Tag pages (TagAnalyticsApp)

Visit any wiki or artist page:

* `https://danbooru.donmai.us/wiki_pages/TAG_NAME` (Wiki)
* `https://danbooru.donmai.us/artists/NUMERIC_ID` (Artist)

Click the chart button next to the page title. The first click collects the data; then you'll see:

* **History chart** — monthly post counts and the running total.
* **Top uploaders** / **Top approvers** ranked tables.
* **Top Artists** and **Popular Posts** cards.
* **Milestones** showing key post-count anniversaries.

### 3. Tips

* **First load is slowest** — the script fetches the user's full post history once, then caches in IndexedDB. Subsequent visits are near-instant; only deltas are fetched.
* **Updating from v9** — the first dashboard open after updating to v10 updates the stored posts once; a progress line shows, and the Source tab fills in when it ends.
* **Multi-tab safe** — open the dashboard on multiple users in different tabs; the rate limiter coordinates so you stay under Danbooru's request cap.
* **NSFW toggle** — disabled by default. Tick **Enable NSFW** in the dashboard header to show the Breast Size pie tab and NSFW posts.
* **Mobile** — both dashboards work on phones/tablets; just visit the same URLs in mobile Chrome/Safari with a UserScript manager.
* **Tag Cloud / Scatter Plot are upload-gated** — they need a minimum of 100 / 300 uploads respectively to be meaningful. Below that they are not drawn, and the 🧩 editor says why.

---

## Compatibility

* Tested on Chrome / Edge / Whale / Firefox with Tampermonkey. Safari should work with Userscripts.app or Tampermonkey for Safari.
* Requires `d3.v7`, `d3-cloud`, `cal-heatmap`, and `dexie.js` (automatically loaded via `@require` from jsDelivr).
* **Works on every account level** — no Gold-only features are needed. A few searches use three tags: logged out, those slices show 🔒 and pie thumbnails are missing. Logged out, anything built on Danbooru's reports (rankings, tag history and milestones, the profile card's monthly line) is locked too.
* `@grant none` — the script does not use any `GM_*` API, so it cannot read your Tampermonkey storage or make cross-origin requests outside `*.donmai.us`.

---

## Version History

See [CHANGELOG.md](CHANGELOG.md) for the full per-release notes.

### v10.0 — A dashboard you arrange yourself

* **Your own layout**: the 🧩 editor switches widgets on or off and
  reorders them by drag or keyboard; the dashboard loads only what is
  shown.
* **New on the user dashboard**: Taste Timeline, Artist and Source pie
  tabs, Monthly Activity by rating with a running total, a median band on
  Post Performance, more in At a glance and uploader rankings on its
  tags, a profile card in the preview popover.
* **New on the tag dashboard**: Top Artists, Popular Posts, the running
  total as a line over the monthly bars.
* **Seasonal backdrops and birthdays**, switchable in the settings.
* **Accessibility**: keyboard access throughout, WCAG AA contrast,
  reduced motion and high contrast followed.
* Failures shown as failures with a retry, syncs that repair themselves,
  one sync per user at a time, a much faster warm open. Unit suite
  1536 → 2034, 53 e2e tests.

### v9.10 – v9.13 — Reliability, far fewer requests, "At a glance"

* **v9.13**: the database opens after an older copy of the script touched
  it (Dexie 4), PC Firefox gets the desktop layout, the tag dashboard
  follows the account's time zone and sends no reports logged out.
* **v9.12**: most pies counted from the synced posts, tag history from
  Danbooru's reports, requests paced per Danbooru limit, lost counts
  shown as unknown instead of 0.
* **v9.11**: the "At a glance" summary on the dashboard and in the
  preview popover.
* **v9.10**: full syncs of large accounts finish in one run; the rate
  limiter adapts to 429s.

### v9.9 — Faster dashboard, month popover charts, hardening

* **Dashboard opens in seconds after a sync** (~30s → ~5s on a 46k-post
  account): heavy tag distributions defer to the background with lazy
  per-tab revalidation, an "⟳ Updating…" badge, and in-place live patching.
* **Month popover charts**: daily sparkline + year-trend line, and January
  finally gets a month-over-month delta (vs last December, via a one-off
  cached lookup).
* **Hardening pass** from a full self-audit: angle-bracket tag escaping,
  failed syncs warn-and-resume instead of claiming success, remotely-deleted
  posts pruned from the local mirror, all dashboard traffic on the shared
  rate limiter, repeated count queries memoised, thumbnails carried across
  refreshes. Unit suite 759 → 893.

### v9.8 — Grass month-label popover

* Hover/tap a month label → per-month stats popover: total, active days,
  busiest day, daily average, month-over-month delta.
* v9.7.2 staleness fixes folded in: popular-post / milestone caches refresh
  on every partial sync instead of one open later.

### v9.7 — Dashboard preview popover + mintag detection

* **Preview popover** on the analytics icon — **Section A**: recent-uploads grid
  with status borders, suspicious-upload labels, and an NSFW blur toggle;
  **Section B**: a colour-coded activity strip across 11 feed types with a
  link-out legend (`&limit=200` + oldest-row `#anchor`).
* **Suspicious-activity detection**: deleted/banned or heavily-downvoted uploads
  and downvoted comments re-typed into a `suspicious` category; clicking the
  legend item opens the exact flagged posts.
* **Mintag / abandoned detection** (v9.7.1): orange label when the uploader
  added ≤10 tags (from `post_versions` `added_tags`), escalating to red when v2
  lands ≥15 min after v1. A `?` legend explains every label/border colour.
* **Created-tags sort headers**: per-column ▲/▼ sort arrows replace the
  segmented control.
* Mobile/touch tier: mini-report button, unified loading, two-step-tap legends,
  dark-theme-aware popover.

### v9.6 — Counts refresh + sub-chart mode + widget gating

* **Tag Cloud signature filter**: General tab now drops global high-volume tags unless the user uses them above the global rate (Lift filter), so each user's cloud is genuinely characteristic.
* **Sub-chart mode + sub-tag breakdown tooltip** on Copy / Fav_Copy / Char pie legends.
* **Live loading progress** with phase counter + rotating substatus.
* **Configurable count cache TTL** (default 10 min) — 11 distributions + Created Tags refresh automatically.
* **Widget gating**: Tag Cloud (≥100 uploads) and Scatter Plot (≥300 uploads).
* **Status:active filter** on Random / Recent Popular / Top Posts widgets.
* **Adaptive scatter grid density**.
* `RateLimitedFetch`: 6 → 9 req/sec, 6 → 8 concurrent.
* Major internal cleanup — see [docs/audit-remediation.md](docs/audit-remediation.md) for the 6-phase Phase 1-6 audit retrospective.

### v9.5 — UX polish

* Threshold auto-tune preview modal with per-row percentile source.
* Notes cell now navigates to `/note_versions` (was `/posts?...noteupdater:USER`, which excluded most days).
* Approval year selector now correctly handles users promoted past Approver.
* Mobile grass legend tap targets enlarged.

### v9.4 — Reliability

* IndexedDB quota-safe writes with LRU eviction.
* Persistent storage opt-in after first sync.

### v9.0 — Tag Cloud + Created Tags + Scatter rewrite

* New widgets: Tag Cloud (d3-cloud), Created Tags discovery.
* Pie chart expanded to 11 tabs including NSFW-gated categories.
* Scatter plot Score / Tag Count modes with drag selection and hover preview.
* 12 themes × 4 grass palettes each.

### v7.0 — TypeScript Migration

* ~12,000 lines migrated to TypeScript across 13+ modules.
* Build system: Vite + vite-plugin-monkey, `tsc` type checking.
* Vitest unit-test suite introduced.

### v6.x — Tag Analytics & Architecture Overhaul

* TagAnalyticsApp introduced (full analytics for Artist / Copyright / Character tags).
* 3-pane animated summary card with streak duration.
* Token bucket rate limiting (originally 6 req/s).
* GrassApp resizable/movable layout with per-user IndexedDB storage.

### v5.x — Advanced Analytics

* Hourly activity heatmap.
* Approvals module with exact post-ID tracking.

### v4.x — Analytics Dashboard

* Renamed from *Danbooru Grass* to *Danbooru Insights*.
* Tag Distribution, Milestones, Top Posts, Scatter Plot.

### v3.x — Themes & Settings

* Theme customization, contribution thresholds, parallel batch fetching.

### v2.0 — Core Implementation

* Built with `d3.v7` + `cal-heatmap` + `Dexie.js`.

---

## Development

```bash
# clone
git clone https://github.com/AkaringoP/Danbooru-Insights.git
cd Danbooru-Insights
npm install                    # also wires the pre-commit hook automatically

# develop
npm run dev                    # Vite dev server with HMR
npm run test                   # Vitest unit tests
npm run test:e2e               # Playwright e2e (visual baselines)
npm run lint                   # GTS lint
npm run fix                    # auto-fix lint
npm run check:dead             # knip dead-code detection

# build
npm run build                  # vitest run && tsc && vite build → dist/danbooruinsights.user.js
```

The pre-commit hook chains `build → lint → check:dead` and short-circuits when only docs change.

See [CLAUDE.md](CLAUDE.md) for the contributor guide (architecture, layer rules, helper conventions, evaluator rubric).

---

## Credits

- **Author**: [AkaringoP](https://danbooru.donmai.us/users/701499)
- **Co-Author**: Claude Code with VS Code (AI)
- **Birthday backdrops**: the blobs are [Blobmoji](https://github.com/C1710/blobmoji)'s, the community's continuation of Google's blob emoji (Apache License 2.0, a copy in [third_party/blobmoji](third_party/blobmoji/LICENSE)), the partying one mirrored, simplified and given a sash, the two beside Danbooru's box drawn after its 😮 and 😄; the sash's lettering is traced from [Klee One](https://github.com/fontworks-fonts/Klee) (SIL Open Font License 1.1); the box is redrawn after [Danbooru](https://github.com/danbooru/danbooru)'s logo.

## License

MIT — see [LICENSE](LICENSE).
