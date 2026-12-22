# Recap — plan

Status: **plan only, no code yet** (written 2026-12-22).

Recap is a banner at the top of the user dashboard, shown through December,
that opens a year of the user's uploads as seven cards to page through. Its
first showing is December 2027, covering uploads of 2026-12-01 – 2027-11-30.

## Decided

| Item | Decision |
|---|---|
| Subject | Uploads only. Approvals, notes and tagging of others' posts are left for later |
| Period | 1 December of the year before – 30 November |
| Showing | 1 – 31 December each year, a banner at the top of the user dashboard (`UserAnalyticsApp`) |
| Whose recap | The dashboard's user: any profile's dashboard shows that user's recap |
| Release | A v10 minor release |
| Order of work | v10.0 release → built alongside stage 5 (TagAnalyticsApp widgets) → released before December 2027 |

## References

All three page through cards one at a time and end with a summary card. Recap
keeps that form, but counts from the stored uploads instead of fetching them
on every open.

### Danbooru Year Resume

A userscript posted in
[forum post #403164](https://danbooru.donmai.us/forum_posts/403164). Its code
was read on its
[gist page](https://gist.github.com/whatdoyoucare03/0b8ca1da8ce4cd56a113bdd24a356520)
(2026-12-22); it was not run.

| | Year Resume | Recap |
|---|---|---|
| Data | Fetches `user:X date:<year>-01-01..<year>-12-31 status:any`, 200 a page to the end, on every open. No cache | Counted from the stored rows; two post lookups for thumbnails |
| Whose | The logged-in user's own uploads | The dashboard's user, whoever it is |
| Period | The browser clock's calendar year. Active in December and January only, and in January the new year is the subject | 1 December – 30 November, fixed |
| Form | Nine full-screen slides, 5 s each, a pause button, clicks on the left / right half | Seven cards, 6 s each, pause, taps and keys, reduced motion handled |
| Contents | Total and deleted share; top 5 copyrights, characters, artists; best scored post; a line about the ratings; gender; hair colour; a summary card | The first five and the summary card in phase 1; the ratings line, gender and hair in phase 2. Adds the change from the period before, NEW marks and the upload rhythm |
| Best post | A deleted post can be picked, with a broken image | Deleted and banned posts are not candidates |
| Image | The summary card saved as a PNG through html2canvas | Phase 2, once checked that it can work |

### YouTube Recap 2026 and Spotify Wrapped 2026

From search result summaries only: the pages themselves could not be opened
from the work environment (network allowlist). Check the originals before
relying on a number here.

| Reference | Point | In Recap |
|---|---|---|
| YouTube Recap 2026 | Up to 13 cards, one at a time | Same form, seven cards |
| YouTube Recap 2026 | Daily rhythm: what is watched in the morning, afternoon, evening | The hour bands of the rhythm card |
| YouTube Recap 2026 | Interests by two-month spans; a scrapbook of several years | Phase 2's "journey of the top copyright" |
| YouTube Recap 2026 | A three-question quiz; top fan status for a creator | Later (quiz, uploader rank per tag) |
| Spotify Wrapped 2026 | Covers 1 January – 15 November | The same idea: the period ends in November so that it can show in December |
| Spotify Wrapped 2026 | Receipts: the numbers behind a ranking | Top 5 lists show the upload count and share |
| Spotify Wrapped 2026 | Opens with the year's first song | The period's first upload on the best-upload card |
| Spotify Wrapped 2026 | Ends with one card made for sharing | The summary card; saving it as an image is phase 2 |

Pages the search returned: YouTube —
[YouTube blog](https://blog.youtube/news-and-events/youtube-recap-2026/),
[9to5Google](https://9to5google.com/2026/12/01/youtube-recap-2026/),
[Tubefilter](https://www.tubefilter.com/2026/12/01/youtube-annual-recap-2026/).
Spotify —
[Engadget](https://engadget.com/2333246/spotify-wrapped-2026-will-reveal-an-audio-twin-that-shares-your-musical-tastes),
[9to5Google](https://9to5google.com/2026/12/02/spotify-wrapped-2026/),
[Online Tech Tips](https://www.online-tech-tips.com/spotify-wrapped-2026-nine-new-features/).

## Period and showing

The banner shows in December only, and opens the recap only when every upload
of the period is in the stored rows.

- **Period**: 1 December of the year before – 30 November. A day is the day
  written in `created_at`, the account's time zone at the sync, as the monthly
  chart counts.
- **Name**: the year the period ends in. 2026-12-01 – 2027-11-30 is the
  "2027 Recap".
- **Showing**: 1 – 31 December, days of the viewer's account time zone, as the
  seasonal backdrop reads them.
- **Outside December**: no banner, and none of the recap's data is loaded.

| Situation | Banner |
|---|---|
| Fewer uploads in the period than the minimum (proposed: 30) | Not shown |
| The last sync ended before 1 December | Shown, saying the recap opens after a sync |
| A sync under way or failed, a gap in the numbering, rows below fields version 2 | Not shown; decided again at the next open |
| Rows below fields version 4 (no artist tags) | Shown; the artist card is left out until the backfill ends |
| The year's banner closed with its × | Not shown again that year in this browser |

The third row's conditions are those of the pies counted from the stored rows.

## Cards

### Phase 1

| # | Card | Shows |
|---|---|---|
| 1 | The year in numbers | Uploads, the change from the period before (%), days with an upload, the busiest day (date and count), the deleted share |
| 2 | Top 5 copyrights | Thumbnail, uploads, share. NEW on a copyright first uploaded in the period |
| 3 | Top 5 characters | As the copyrights |
| 4 | Top 5 artists | As the copyrights. `banned_artist`, `unknown_artist`, `anonymous_artist` left out |
| 5 | Best upload | The best scored upload and the period's first upload, large thumbnails |
| 6 | Upload rhythm | Twelve monthly bars, December to November; the busiest weekday and hour band |
| 7 | Summary | Uploads, the top copyright, character and artist, and the best upload on one card |

- **Top 5**: the dashboard pies' rules. A tag that implies another is left out;
  the order is by uploads in the period.
- **Share**: the tag's uploads ÷ the period's uploads. A crossover counts for
  each of its works, so shares can pass 100% together.
- **NEW**: no upload before the period's start has the tag.
- **Top 5 thumbnails**: among the tag's uploads in the period, the best scored
  one that is rating:g and not banned (`core/best-posts.ts`' rule).
- **Best upload**: deleted and banned uploads are not candidates. Its picture
  follows the dashboard's NSFW switch, as the Top Posts widget's.
- **Tag links**: `user:X <tag> date:2026-12-01..2027-11-30`. `date:` is a free
  metatag, so the search counts two terms and a logged-out viewer can open it.

### Phase 2 and later

| Item | What | Why later |
|---|---|---|
| Journey of the top copyright | The most uploaded copyright month by month | To keep phase 1 short. No request |
| Sources | Share per site, and the change from the period before | As above |
| A line about the ratings | G / S / Q / E shares with a short comment | The tone of the wording is to be decided first |
| Hair colour, gender | From the stored tag flags | Overlaps Year Resume; low priority |
| Milestones | Upload marks passed in the period | The Milestones widget shows them |
| Summary card as an image | Save the summary card as a PNG | Drawing Danbooru CDN images on a canvas may make the browser refuse to save it; check first |
| Uploader rank per tag | "Nth among this character's uploaders" | A rank within a period takes a report per tag, and reports need a login |
| Quiz | Questions about the year's uploads | Needs design |
| Other activity | Approvals, notes, tagging of others' posts | To be decided separately |

## Screens and behaviour

The banner opens a view over the dashboard window that pages through the
cards.

### Banner

- **Place**: under the dashboard header, above the widget list. It is not a
  widget, so the layout editor does not list it.
- **Contents**: "<name>'s 2027 Recap", the period, one line with the upload
  count, a button that opens it, a × that closes it.
- **Seasonal backdrop**: it shows with the Christmas backdrop
  (12-12 – 12-25). The banner is an opaque card, as the widgets are.

### Card view

- **Form**: a dialog over the dashboard window, through `ui/modal.ts`'s
  `dialog` option: Tab stays inside, Escape closes it, the focus goes back to
  the banner.
- **Progress**: a strip at the top, one segment a card. A card moves on after
  6 s; the last one stays.
- **Controls**: a pause / play button (`aria-pressed`), previous / next
  buttons, ← → keys, a tap on the left / right of the screen.
- **Held**: it does not move on while the mouse is over the card or a keyboard
  focus is inside it.
- **Phone**: one column; the top 5 lists use smaller thumbnails to fit a
  screen.

### Accessibility and theme

- **Reduced motion**: no automatic paging and no transition. Durations go
  through `motionMs`.
- **High contrast**: the progress strip's current segment and a pressed button
  are drawn in `Highlight` / `HighlightText`.
- **Contrast and theme**: text meets WCAG AA (4.5:1) and follows the
  dashboard's light / dark theme.
- **Words**: English; dates `YYYY-MM-DD`, counts with thousands separators.

## Data

Recap is counted from the stored `posts` rows. Its requests are two post
lookups for thumbnails and implication lookups for tags not in the cache.

- **Input**: one more counter on the row scan the dashboard runs once per open
  (`getRowSnapshot`). No other read of the database.
- **When**: the counter and the resource run only in December, or with the
  preview flag.
- **Conditions**: those of the pies counted from the stored rows
  (`getLocalDistributions`).

| Value | Fields | Requests |
|---|---|---|
| Uploads in the period, months, weekdays, hours, days with an upload, the busiest day | `created_at` | None |
| Change from the period before | `created_at` of that period's rows | None |
| Deleted share | `is_deleted` | None |
| Top 5 copyrights and characters | `cpy`, `chr` | Implication lookups for tags not cached (`/tag_implications.json`, 50 names a request) |
| Top 5 artists | `art` (fields version 4) | None |
| NEW marks | `cpy`, `chr`, `art` of the rows before the period | None |
| Top 5 thumbnails | Post ids the scan picked, 15 at most | One `/posts.json` `id:a,b,c`, `only=id,preview_file_url` |
| Best upload and first upload | `score`, `rating`, `is_deleted`, `is_banned`, `created_at` | One `/posts.json` `id:a,b,c,d`, `only=id,score,media_asset[variants]` |

- **The lookups**: both use only the free metatag `id:`, so the search tag
  limit does not apply and a logged-out viewer gets them. They go through the
  general queue, not the counts or reports lanes.
- **Scores**: a stored score is the last sync's. The best upload is chosen
  again among the three best stored scores by the scores the lookup returns,
  as the profile card picks its picture.
- **Posts the viewer cannot see**: a banned post, or one with a restricted
  tag, comes back without an image URL. Its place is drawn without a picture.
- **Stored**: the counts are not stored. Only the thumbnail URLs, in piestats
  under `recap_<year>`, for the count cache TTL.
- **Database**: no schema change.

### Where the code goes

| File | Role |
|---|---|
| `src/core/recap.ts` | Pure: the period, the row counter, the card model |
| `src/apps/user-analytics-data.ts` | A `recap` resource (asked for only in December or with the preview flag), the thumbnail lookups |
| `src/ui/recap-banner.ts` | The banner; remembers that it was closed (`di.recap.dismissed`) |
| `src/ui/recap-view.ts` | The card view and the seven cards |
| `src/apps/user-analytics-app.ts` | Puts the banner above the widget list and opens the view |
| `src/styles.ts` | `di-recap-*` classes |

## Steps

Work starts after the v10.0 release, alongside stage 5, and ships as a v10
minor release before December 2027. The banner first shows on 2027-12-01.

1. **Pure counting** (`core/recap.ts`): the period, the row counter, the card
   model, unit tests. Execution path: Direct (Opus)
2. **Resource and thumbnails**: the `recap` resource, the counter on the row
   scan, the two post lookups, a test that nothing loads outside December.
   Execution path: Direct (Opus)
3. **Banner** (`ui/recap-banner.ts`): when it shows, the sync note, the
   remembered close. Execution path: Direct (Opus)
4. **Card view** (`ui/recap-view.ts`): seven cards, automatic paging and
   pause, keys and taps, reduced motion, high contrast.
   Execution path: Direct (Opus)
5. **e2e and accessibility**: tests with the clock in December, screenshots
   (light, dark, a phone), the banner and the view in the a11y ratchet, a
   keyboard walk through the cards. Execution path: Direct (Opus)
6. **Docs and gates**: `CLAUDE.md`, CHANGELOG, README, gates 1–8.
   Execution path: Direct (Opus)

Every step needs judgement along the way and touches fewer than five files,
so none is delegated.

### Checking it

- **Preview flag**: a year in localStorage `di.recap.preview` shows that
  year's banner in any month. For checks on Danbooru with a real account.
- **e2e clock**: the harness's `time` option makes it December.
- **Existing baselines**: the Christmas backdrop test's clock is 2026-12-20,
  so the banner appears in it. Its screenshot and the a11y baseline of the
  same day change on purpose and are updated.

## To decide

| Question | Proposal | Other choices |
|---|---|---|
| Fewest uploads for the banner | 30 | Lower (10), or any upload at all |
| Closing the banner | × hides it for that year, per browser | A Recap switch in the ⚙ settings |
| Seeing it again after December | Not in phase 1; the preview flag only | A link to past recaps in the dashboard footer |
| `original` among the top 5 copyrights | Kept, as in the pies | Left out, as Year Resume does |
| Time per card | 6 s | 5 s (Year Resume), or no automatic paging |
| Tone of the wording | Plain: numbers and names | A one-line comment per card |
| Summary card as an image | Phase 2, once checked that it can work | In phase 1 |
| A recap on the tag dashboard | No | Look at a year's summary per tag during stage 5 |
