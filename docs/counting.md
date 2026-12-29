# How the numbers are counted

What a statistic on a dashboard is counted from, and what it shows when a part
of it cannot be had. The syncs that fill the rows are in
[sync-strategies.md](../.claude/rules/sync-strategies.md), the endpoints and the
search tag limit in [api-endpoints.md](../.claude/rules/api-endpoints.md).

## Counts from Danbooru

- The statistics made of counts (status, rating and the eleven distributions) ask
  through `countBatch()` and save through `cacheUnlessPartial()`. A new one does
  the same and never calls `fetchRemoteCount` itself.
- A 429, a 5xx or a network failure is asked once more, behind the rate limiter's
  pause. A count still lost means nothing is cached: the previous value stays on
  screen and the next open asks again.
- Another 4xx (a Member's 422 over the tag limit) is neither asked again nor a
  reason not to save.
- **A `null` count is not 0.** Danbooru gives it when counting takes too long and
  keeps it for five minutes. `fetchRemoteCount` throws `CountUnavailableError`:
  not asked again, not cached.
- A lost slice in Commentary, Translation, Gender, Breasts, Hair length or
  Hair color is `unknown`: "—" in the legend and no share of the pie. A Gender slice is the sum of several counts,
  and one lost part makes the whole of it unknown.
- A search over the viewer's tag limit is not sent (`fitsViewerTagLimit`,
  `core/search-terms.ts`) and its slice shows 🔒.
- On a tag page `fetchCountWithRetry` follows the same rules, gives a lost value
  as `null`, and saving keeps the previous whole pie.

Values are kept for `getCountCacheTtlMs()`, 10 minutes unless the viewer sets
another in ⚙ (`tryGetCachedStats<T>`).

### A user's total

Danbooru keeps the count of `user:X` for five minutes, so `getTotalPostCount`
also asks the account's own counter (`/users/<id>.json?only=post_upload_count`,
the profile's "Posts") and takes the larger. A new reader of a user's upload
count goes through it, not through `fetchRemoteCount('user:X')`. Details: "The
user's total" in [sync-strategies.md](../.claude/rules/sync-strategies.md).

### Dates of a tag

The tag dashboard's months and dates are in the viewer's account time zone
(`core/account-time-zone.ts`), as Danbooru's reports and bare-date searches are.
A logged-out viewer is sent no report: the history, the milestones and the
rankings are locked, rating and status are counted.

## Pies from the synced rows

`getLocalDistributions` (`core/local-distributions.ts`) counts a pie from the
local `posts` rows, in the open's one row scan, instead of sending counts.

It needs `sync_meta.fieldsVersion` 2 or more, a completion stamp, no sync under
way or failed, and no gap in the rows' numbering. Otherwise the counts above are
used. Both give the same shapes under the same piestats keys.

| From fields version | Pies |
|---|---|
| 2 (`LOCAL_PIES_FIELDS_VERSION`) | Status (but appealed), Rating, Character, Copyright, and the two values of fewer than 10 tags |
| 3 (`TAG_FLAGS_FIELDS_VERSION`), every row with its tag flags `tf` | Gender, Breasts, Hair length, Hair color, Translation, and two slices of Commentary (`getLocalTagCounts`) |
| 4 (`SOURCE_FIELDS_VERSION`) | Artist and Source (`getLocalSourceCounts`) |

- The tag strings are not stored. A row keeps indices into `TAG_FLAG_NAMES`
  (`core/post-tag-flags.ts`); changing that list bumps `POST_FIELDS_VERSION` and
  moves `TAG_FLAGS_FIELDS_VERSION` with it.
- Commentary's Untagged is `has:commentary`, an artist commentary record and not a
  tag, so it stays three counts.
- To count another pie locally, add its fields to `SYNC_POST_FIELDS` and bump
  `POST_FIELDS_VERSION`. Existing users get the backfill again; the first pies
  check version 2 only and stay local meanwhile.

### Source

The uploads by the site of their source (piestats `source_dist`): the ten largest
sites, Others (an unknown site, a CDN, a source that is not a URL, the rest) and
No source. The sites are Danbooru's own table, the `site` declarations of its
source URL parsers (danbooru `dcf6114`; `core/source-sites.ts`). A domain several
sites share is named only where the host settles it, and a general CDN is left out.

A slice searches `user:X` and the domains its uploads are on
(`siteSearchTerms`): `~source:*/x.com/* ~source:*twitter.com*`, the one with the
most posts first.

- A name of one letter before its first dot (`x.com`, the shorteners) is searched
  between slashes: `*t.co*` also finds deviantart.com, and `*x.com*` wix.com.
- A host that names its site on another site's domain, `booth.pximg.net`, is
  searched whole.
- As many domains go in as the viewer's tag limit takes: all from Gold, two for a
  Member, the first one for a logged-out viewer. No source searches `source:none`.

At a glance's site links search the same.

Below version 4 the tab says that it waits for the stored sources, with the
update's progress (`DashboardBackfill.watch`), and says so when the update could
not finish. There is no remote path. At version 4 a row can still lack its source
(a post Danbooru no longer returns; a row written by a copy of the script from
before v10): it counts as Others, and as a post without an artist, since nothing
would add the fields later.

### Artist

From the rows' artist tags, with no request but its pictures. Below version 4 it
is drawn from `/related_tag.json`'s estimates ("≈", an "Updating…" badge) until
its counts are in.

Artist and Source are counted and cached while the dashboard opens
(`prepareLocalPieTabs`, the `pieTabs` resource), and again after a catch-up that
changed rows, so their tabs show at once. The Artist pie's pictures load with the
dashboard the first time (`artistThumbs`); one a later top ten lacks, when the tab
opens.

### Favorites

The copyrights of a user's favourites cannot be counted from their uploads: one
`fav:X <tag>` count a candidate, when the tab is opened, with its progress
(`Counting · N%`). There is no sub-series breakdown, whose one count a sub-series
took minutes. A count Danbooru does not return leaves its slice estimated
(`frequency × the favourites`, "≈"), the pie is kept with its pool
(`fav_copyright_pool`), and the next open within the TTL counts only what is
missing.

## Pictures

`getBestThumbnailUrl()` takes the 720x720 webp, then the 360x360 webp, another
variant, the preview, the file. Variants come from `media_asset.variants`
(Danbooru has no top-level `variants`) or from a stored row.

Only the cards of a single post ask for the large sizes
(`only=…,media_asset[variants]`): single post, milestones, top posts, recent
popular, random, the tag page's latest, trending, milestones and Popular Posts,
and the profile card's picture. Lists, the syncs, the pies' pictures (80px) and
the preview grid (180px) use `preview_file_url`, the 180×180 jpg. Sync rows hold
no thumbnail; the milestone lookup writes it on its rows once (`variants: []` when
there is none).

## Milestones

A tag's posts and a user's uploads are marked in one set of steps
(`core/milestone-steps.ts`): twelve steps from 100 (under 2,500) to 500,000 (from
5 million), with 1, 100, 1,000, 10,000, 100,000 and a million always marked. The
Milestones widget's Auto and the profile card's "N to the next milestone" use it.

- A change of the steps needs a new stamp key in `getMilestones` (`__count2`), or a
  list saved under the old ones is shown until the upload count changes.
- A card names a milestone short: "5k", "12.5k", "1M" (`milestoneLabel`); one that
  two decimals cannot hold is written out, "1,111". A sentence keeps the ordinal
  ("400 to the 10,000th upload", User History).
- The widget's menu offers every 1k, 2.5k, 5k and 10k to everybody, 25k above
  500,000 uploads and 50k above a million (`milestoneIntervals`).
- Not of these steps: the widget's fixed steps and Repeated digits, the monthly chart's
  stars (every 1,000), and User History's (100, 1,000, every 10,000).

## A backfill that stopped short

The run that adds new fields to the stored rows rejects with
`BackfillStoppedError` when it could not finish. The scatter's label ("update
failed"), the header's line and the Source tab then say so. A dashboard opened
during a run joins it and hears its progress (`backfillRuns` keeps the
listeners). The scatter's downvote filter waits for it only while some point
lacks its downvote count (rows before fields version 2).
