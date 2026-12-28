# Debugging Guide

How to diagnose issues with Danbooru Insights on both desktop and mobile.

---

## 1. Diagnostic Panel

An in-page overlay that shows the internal state of all three apps (GrassApp, UserAnalyticsApp, TagAnalyticsApp) without needing browser DevTools.

### Activation

| Method | How | Best for |
|---|---|---|
| **URL hash** | Append `#di_diag` to the end of the page URL and reload | Mobile (quickest) |
| **localStorage** | Run `localStorage.setItem('di.diag.enabled', '1')` in DevTools, then reload | PC (persists across reloads) |

**To disable:** Remove the `#di_diag` hash, or run `localStorage.removeItem('di.diag.enabled')` and reload.

### Using the Panel

- The panel starts closed: a small floating **DI** button appears in the bottom-right corner. Tap it, and the panel opens at the bottom of the page.
- **Sections** are collapsible — tap the header to expand/collapse.
- The section most relevant to the current page is expanded by default (GrassApp + UserAnalytics on profile pages, TagAnalytics on wiki/artist pages).
- **Copy** button copies all diagnostic data as plain text to the clipboard, including the latest **Logs**. Since v10.5.2 a reading older than 5 seconds is taken again first (the button says "Reading…"), so the copy holds the state after a sync and not the one at page load, and its second line says when it was copied. When the reading takes longer than 3 seconds the button asks for a second press ("Tap to copy"): a browser lets a page write to the clipboard only shortly after a press.
- **Refresh** (v9.10) re-reads every section. The database sections are otherwise a snapshot taken when the panel was first built (shortly after page load), so refresh after a sync finishes or fails. It fires a few remote count queries, which is why it is manual.
- **Close** hides the panel and leaves the **DI** button. Tap it to reopen.

While the gate is on, console output is captured from page load (before any app starts), so the **Logs** section shows what happened even if the panel was closed at the time. Keep `#di_diag` in the URL while reproducing a problem.

### What Each Section Shows

#### System
- Script version, page URL, User-Agent, DB version, IndexedDB store list
- The set-up (v10.5.2, `src/dev/environment.ts`), which issue 83 could not be read from:
  - **Script manager**: its name and version from `GM_info`, with **Sandbox mode** (Tampermonkey) or **Inject into** (Violentmonkey) and **Granted** when it gives them
  - **Runs in**: `page`, or `sandbox` when Firefox's userscript manager runs the script apart from the page (CLAUDE.md, Key constraints)
  - **Libraries**: d3, d3-cloud, cal-heatmap and Dexie with their versions; `MISSING`, or `(on the page's window only)` for one the script cannot read by its name (d3-cloud in a sandbox, where that is expected)
  - **Viewer**: logged in (with the level) or logged out, as the page was served
  - **Requests**: one count sent the way every request of the script is (`/counts/posts.json?tags=id:1`): the status, the time and whether Danbooru counted it against a user (`users/<id>` among the buckets of `X-Rate-Limit`). "sent WITHOUT the login, though the page is logged in" is the sandbox's own `fetch`; `FAILED (…)` gives the error
  - **Storage**: used and allowed, and whether the browser keeps it (`navigator.storage.persisted()`)
  - **Web Locks**: `available`, `not used in the sandbox` or `not in this browser`
- **Old copy trace** (v9.13): `none`, or what an older copy of the script (v5.x–v8, which runs Dexie 4 from an unpinned `@require`) left — a DB version that is not a multiple of 10 (Dexie 4 raised it by one to put back indexes it declares) and/or a `bubble_data` store. Tell the user to remove the old copy from the userscript manager; the data itself stays usable
- The `di*` / `danbooru*` localStorage keys and their values (60 characters). A key of another user (a numeric part that is neither the profile on screen nor the viewer) is counted by its pattern (`danbooru_grass_last_sync_<id>: 12 other users`) and not written: the report goes into a public issue

#### Logs (v9.10)
- Every `console.warn` / `console.error` since page load, an error nobody caught and a rejection nobody handled (`Uncaught: …`, `Unhandled rejection: …`; v10.5.2 — not in Firefox's sandbox, where the page's `error` event does not see the script's errors), plus the script's own `[DI:…]` / `[Perf …]` info and debug lines (`src/dev/log-capture.ts`). Newest 500 lines, oldest first, each stamped with seconds since page load.
- Re-rendered every time the panel opens and right before **Copy**, unlike the database sections.
- Collapsed by default; its first line counts the captured error / warn lines.

#### GrassApp
- How many users are cached, and whether the profile on screen is one of them (a count since v10.5.2: the ids are the profiles the viewer opened)
- For each metric (uploads, approvals, notes):
  - Today's cached count
  - Last 7 days of cached counts
  - Current year local total
  - Remote count from Danbooru API (for uploads)
  - **Match/mismatch** comparison between local and remote
  - `completed_years` flag status
- Grass layout settings

#### UserAnalyticsApp
- Total posts cached for the user
- Sync path indicator (Quick Sync vs Full Sync based on the 1200-post threshold; only once rows are stored)
- Last sync timestamp and age, and `sync_meta`: the fields version, the time zone of the sync and the marks still open (`syncStartedAt`, `needsFullSync`, `pendingSync`, `renumbering`, `backfill`, `catchUp`)
- Recent 5 posts sample (ID, date, score, rating)
- `piestats` cache entries and their age
- `hourly_stats` and `user_stats` cache existence

#### TagAnalyticsApp
- Current tag name (extracted from URL)
- Cache existence and age, 24-hour expiry check
- Cached vs remote post count comparison
- Small tag optimization threshold check (1200 posts)
- Recently cached tags (up to 10, sorted by age)

---

## 2. Debug Logging

Structured console logs with module prefixes and severity levels.

### Enable

```js
// In browser DevTools console:
localStorage.setItem('di.debug.enabled', '1');
// Then reload the page
```

### Disable

```js
localStorage.removeItem('di.debug.enabled');
// Then reload
```

### Log Format

```
[DI:ModuleName] LEVEL  message  {structured meta}
```

**Levels:**
- `ERROR` / `WARN` — Always visible in console (never gated)
- `INFO` — Visible in dev/feature builds only (dead-code eliminated on `main`)
- `DEBUG` — Requires both a non-main build AND the runtime localStorage flag

### Build-Time vs Runtime Gating

Debug and performance logs use a **two-stage gating** system:

| Stage | What it controls | How it works |
|---|---|---|
| **Build-time** (`__DEBUG_ENABLED__` / `__PERF_ENABLED__`) | Whether `INFO`/`DEBUG`/`Perf` code exists in the bundle at all | Automatically set to `false` on the `main` branch. Vite replaces the constant with a literal `false`, and esbuild/terser removes the dead code entirely. On `develop`/`feature` branches it's `true`. |
| **Runtime** (`localStorage` flag) | Whether enabled code actually fires | Even on dev builds, `DEBUG` and `Perf` logs only fire when the user explicitly opts in via localStorage. |

**Practical implications:**
- On the **release build** (installed from GitHub): `INFO`, `DEBUG`, and `Perf` logs physically do not exist in the script — zero runtime cost, no way to enable them.
- On a **dev/feature build** (built locally): `ERROR`/`WARN` always visible. `INFO` visible immediately. `DEBUG` requires `di.debug.enabled`. `Perf` requires `di.perf.enabled`.

**How to check which build you have:**
1. Open DevTools Console on a Danbooru page with the script loaded
2. Any `[DI:*] INFO` message visible on page load → you're on a dev build
3. No `[DI:*]` messages at all (except errors) → you're on a release build

**Override at build time** (for local builds):
```sh
# Force debug logging ON even on main branch
DI_DEBUG=1 npm run build

# Force it OFF on any branch
DI_DEBUG=0 npm run build

# Same for performance logging
DI_PERF=1 npm run build
```

### Filtering in DevTools

Use the Console filter box to narrow down logs:
- `[DI:` — all Danbooru Insights logs
- `[DI:DataManager]` — GrassApp data layer only
- `[DI:Analytics]` — UserAnalytics data layer only
- `[DI:TagAnalytics]` — TagAnalytics app logs
- `ERROR` — errors only across all modules

### On Mobile Without DevTools

If you don't have DevTools access (e.g., mobile browser):
1. Use the **Diagnostic Panel** (Section 1 above). Its **Logs** section captures every `WARN` / `ERROR` line since page load (they are never gated, so release builds produce them too); **Copy** exports them with the rest of the report.
2. Alternatively, inject a mobile console tool like [Eruda](https://github.com/nickstenning/eruda) or [vConsole](https://github.com/nickstenning/vconsole) via a bookmarklet. Bookmarklets are unreliable on some mobile browsers, which is why option 1 exists.

---

## 3. Performance Logging

Detailed timing data for sync and render operations.

### Enable

```js
localStorage.setItem('di.perf.enabled', '1');
// Then reload
```

### Disable

```js
localStorage.removeItem('di.perf.enabled');
// Then reload
```

### Log Format

```
[Perf #42] dbi:db:sync:quick:page: 234.1ms (abs 1738ms) { page: 3, cursor: 'a12345', fetched: 200 }
```

- `#42` — monotonic sequence number
- `234.1ms` — operation duration
- `abs 1738ms` — absolute time since page load
- Trailing object — optional structured metadata

---

## 4. Common Diagnostic Scenarios

### "Today's count shows 0 but I uploaded posts"

1. Open the Diagnostic Panel (`#di_diag`)
2. In the **GrassApp** section, check:
   - `Today` row — is the count 0 or missing?
   - `Remote today` — does the API return the correct count?
   - `Today match` — does it say MISMATCH?
3. If mismatch: the local cache is stale. Try reloading the page to trigger a delta sync.
4. Copy the diagnostic output and include it in a bug report if the issue persists.

### "Pie charts won't load"

1. Open the Diagnostic Panel
2. In the **UserAnalyticsApp** section, check:
   - `Posts in DB` — is there data? If 0, sync hasn't completed.
   - `piestats entries` — are there cache entries? Check their age.
   - An entry older than the count cache TTL (10 min by default) is refreshed when next used; the dashboard may paint the old value first.

### "Sync stops before 100%" / "Sync incomplete" toast

1. Open the page with `#di_diag`, reproduce the sync, then open the panel, tap **Refresh** and **Copy**.
2. In **Logs**:
   - `Page fetch attempt failed {page, attempt, kind, error}` — a page fetch that will be retried. `kind` is `rate-limit` (429), `transient` (5xx, timeout, network) or `fatal`.
   - `Page failed, stopping sync {page, error}` — retries ran out (or the error was fatal). This is what ends a sync early.
   - `429 received, pausing requests {waitMs, source, cause, throttle, ceiling, xRateLimit}` — a 429 from the edge in front of Danbooru (no `X-Rate-Limit`): the shared rate limiter paused everything. `cause` is `rate` (sending too fast: rate halved), `pause-too-short` (429 right after resuming: next pause doubled) or `in-flight` (a request sent before the pause). `source: default` means the 429 carried no wait hint. The entry also records what led up to it, because the edge's own rule is not known: `sent1s` / `sent10s` / `sent60s` / `sent120s` are the requests this tab dispatched in the 1 / 10 / 60 / 120 s up to and including the refused one (an upper bound on the edge's limit), `peakOk10s` / `peakOk60s` / `peakOk120s` the busiest such windows among requests the edge let through since its previous 429 (a lower bound), `inFlight` the requests still out (the refused one included), `laneInFlight` how many of them were counts / reports / related tags, `rps` this tab's current share of the rate and `tabs` the number of tabs splitting it. When reporting an edge 429, include these numbers; a few of them are enough to tell a per-second rule from a per-minute one. Copy them from this panel: the browser console collapses the object to its first few fields.
   - `Sync traffic {edge429s, sent1s, sent10s, sent60s, sent120s, pages, elapsedMs}` — logged when a full sync ends, dev builds only (INFO). `elapsedMs` is the whole sync, count query and stats refresh included. `edge429s` is how many edge 429s the sync met; the `sent*` fields are the busiest windows the edge let through since its last 429 (or since the page loaded). A sync with `edge429s: 0` still bounds the limit from below.
   - `429 on a per-action limit, holding that lane {lane, action, waitMs, xRateLimit, url}` — one of Danbooru's own per-action limits (counts, reports, related tags) refused a request. Only that lane waits; syncs and other traffic keep going. Seeing these regularly means the lane's estimate drifts from the server (another tab, or a changed limit).
   - `Partial fetch not cached {cacheKey}` — some counts behind a stat were lost even after a retry; that stat was shown but not saved, and the next open refetches it.
3. In **UserAnalyticsApp**, `Posts in DB` should match the user's upload count after a successful sync.

### "The dashboard stays on Loading dashboard"

The user dashboard loads named resources (summary stats, status counts, copyright distribution, copyright thumbnails, …; `apps/user-analytics-data.ts`), and the spinner shows `Loading dashboard · done/total` with the ones still loading under it.

1. Note the resources the spinner still names.
2. In **Logs** (or the console):
   - `Resource <key> (<label>) failed {requestedBy, ms, error, stillLoading}` — the resource that failed, which widgets asked for it and what was still loading then. A resource that failed because one it needs failed logs nothing of its own; look for the root one.
   - `Loading the user dashboard failed {…}` — the whole trace: every resource with its state, time and askers. The dashboard stays on the spinner after it.
   - `Widget <id> failed to mount` — the data loaded but one widget threw while drawing; the others are still drawn.
3. On a dev build with debug logging on (`di.debug.enabled`), each resource also logs `Resource <key>: start {requestedBy}` and `Resource <key>: done {ms}`, and the load ends with `Loaded the user dashboard {ms, resources, slowest}`. With perf logging on, each resource is a `dbi:res:<key>` event.

### "A pie tab only says Loading..."

After a full reset (or on a first visit), Status, Rating, Copyright and Character load with the dashboard, and, when the stored posts are at fields version 4, Artist and Source too. The other seven tabs (nine below version 4) load the first time they are opened, so a "Loading..." there is expected — Fav_Copy's takes about as many seconds as it has candidate tags to count (around 37 for a large account), since T-704, and shows "Counting · N%" meanwhile. Below version 4 the Source tab says it is waiting for the stored posts to hold their sources (with "Updating stored posts · N%" while that update runs), and the Artist tab is drawn from estimates ("≈") until its counts are in. A tab stuck on "No data available" when the user has matching uploads is a bug — check **Logs** for errors.

### "Tag data seems outdated"

1. Open the Diagnostic Panel on the wiki/artist page
2. In the **TagAnalyticsApp** section, check:
   - `Cache expired (24h)` — if YES, data will refresh on next load.
   - `Count match` — if DIFF, the cached data has fewer posts than the live count.

---

### "Does the update notice work?"

In the test build (**Danbooru Insights (dev)**, not in a release), open `https://danbooru.donmai.us/profile#di_update_test`: version 99.1.0 is taken as just listed, so the ⚙ has its red dot and its **Version** group offers the update. **Check again** reads the author's forum post and puts the real answer back.

## 5. Reporting Issues

1. Open the Diagnostic Panel on the affected page
2. Click **Copy** to copy all diagnostic data
3. Open a [GitHub Issue](https://github.com/AkaringoP/Danbooru-Insights/issues/new)
4. Paste the diagnostic output in a code block:

````
```
=== Danbooru Insights Diagnostic ===
(paste here)
```
````

This gives maintainers the exact DB state, cache ages, and remote comparison data needed to diagnose the issue.
