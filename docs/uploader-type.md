# Uploader Type

How an account uploads, as one of four types, placed among the last year's uploaders. The page covers the widget and then the sample behind it.

It is the `uploaderType` widget, full width, after [Signature Characters](signature-characters.md), for 200 uploads or more. The rules are in `core/uploader-type.ts` (pure); those the script and the widget share are in `core/uploader-type-rules.ts`, which imports nothing so that Node can load it. `core/x.ts` means `src/core/x.ts`.

## The two planes

The uploads are two kinds, each with a plane of its own. A kind needs 100 uploads (`PLANE_MIN_UPLOADS`) to have one.

| Kind | Which uploads | *focus* | *rare* |
|---|---|---|---|
| **Franchise works** | without the `original` copyright | the share with the most uploaded copyright | the share of those with a character that have one of under 100 posts (`RARE_POSTS`) |
| **Original works** | where a copyright and a character say nothing, so they are read by their artists | the share by the most uploaded artist | the share by an artist of under 50 posts (`RARE_ARTIST_POSTS`) |

- A costume of a character with more posts is not rare: another tag on the post with the same base name counts.
- `banned_artist` and the like name no artist.
- Original works need fields version 4; without it the kind has no plane.
- A tag Danbooru counts 0 posts for (renamed since the sync) has no count: it is not rare.

The middle of each measure cuts the plane into four types:

| Type | Copyrights or artists | Rare |
|---|---|---|
| Explorer | many | rare |
| Archivist | one | rare |
| Curator | many | few rare |
| Devotee | one | few rare |

The two lines (100 and 50 posts) were settled on the first sample on 2026-12-24: the middle half of the uploaders lies at 7–28% rare on the franchise plane and 12–42% on the original one. The four names are to be looked at again if readers find them odd.

## Which uploads are counted

The account's uploads of the sample's year are counted (`UPLOADER_TYPE_SAMPLE.period`, whole UTC days, by `SignatureRows.times`), except the deleted and the banned ones (`SignatureRows.live`). The archive the others are counted from holds neither, and the note under the chart says so.

The account is counted over the same year as the others, not over all time: one at 61% and 2% in the sample stood at 26% and 9% on its own dashboard over all time, another type with other similar uploaders.

- An account of the sample takes its two measures from it (`ownEntries`), so it stands where its dot is on everybody else's chart, and no post count is asked.
- One not in it (under 200 uploads that year, or left out at its request) is counted from its rows of those days.
- With under 100 uploads of either kind in them, it is placed by all of its uploads (`UploaderType.period` `'all'`), never a mix of the two periods, so somebody who no longer uploads still has a type.
- A line under the sentence says which period (`periodWords`), and the link of the most uploaded tag searches the same days.

## When there is no plane

- An account with neither kind at 100 counted uploads has no plane, and the widget says what it takes (`{kind: 'few'}`), not that a sync is missing.
- Original works enough for a plane whose artists are not stored yet (below fields version 4) are not too few (`UploaderType.unread`, `{kind: 'unread'}`). The widget shows the update's line while it runs, and after one that failed, that they are read once the stored posts are updated.

## Words and layout

The kind with more uploads is shown first. With both, tabs over the chart at the top right (`.di-utype-tabs`, `button.di-pie-tab`, `aria-pressed`, "Franchise · 79%") change the plane, the type, the sentence and the lines. A note under the sentence names the other kind's type, the tab clicked keeps the keyboard's focus, and a change sends nothing.

### The left column

- **What the type is**, a grey line under its name: "Curators: many copyrights, few rare characters." (`definition`). The sentence after it is about the account alone, and may say "about average" of a measure.
- **The type in a sentence** made of a word for each measure: low, about the middle (within 8 points, `sideOf`: "about average focus on one artist") or high.
- For a measure about the middle, "Similar to a Devotee, but slightly less focused on one artist." stands under it: the type across the line and how the account differs from it. When both measures are, it says "all four types" and both differences (`near`, `leanWords`).
- **A line per measure**, the chart's two axes. On a single plane with under 10% of the other kind their words say "uploads", else "franchise uploads" / "original uploads".
- The share of a kind without a plane is written under the chart: "Original uploads (2% of all uploads) are left out."
- **Similar uploaders** (below).

The sentence's account name is a `span`, not a link, as in [Signature Characters](signature-characters.md).

### Narrow windows

The words and the chart stand side by side from a 1001px window, and in one column below. The dashboard is 80% of the window, and the chart beside 300px of words was 170px wide at 769px.

In one column the tabs stand over the words they change, and the switch stays by the chart. `placeTabs` moves the same element when the window crosses the width (`STACKED`), so the keyboard's order is the order seen.

### Under the chart

What the chart needs stands in its own column, right under it, so the words beside it are not longer than they have to be:

1. How it is asked (`.di-utype-hint`): "Point at a dot to see the uploader, click it to open the profile. Click a level to mark its dots.", "Tap a dot…, tap it again…" on a touch screen.
2. The level key (below).
3. Whom the account is placed among and what a dot is (`dotsNote`). The account's own days are said once, in the left column ("Uploads from … to …").

## Similar uploaders

These are the compared uploaders nearest to the account on the plane (`similarUploaders`):

- of its own type only, within 8 points, three at most (with their numbers a longer list was too long), the nearest first;
- from everybody, not from the dots drawn, so the same at every open;
- with none near, there is no list.

They stand under a line and a heading of the widget's text size, each on two lines:

- A swatch in its level's colour, its name in Danbooru's level colour as a link to the profile in a new tab, and its level. The name has the line to itself but for the level: beside the year's uploads a name of ten letters was cut short.
- Under the name, its uploads of the year and its two measures, to read against the account's own ("≈2,800 uploads · 21% one copyright · 2% rare"; "… one artist · … little-known" on the original plane), short enough for one line.

On a touch screen the name's line is 28px high. Each has a dot on the chart, drawn at random or not (`dotsOn`), and a mouse on a name or a keyboard's focus shows that dot's tip. Their names come in the one names request (`nameUploaders` writes those that arrive later).

On the sample of 2026-12-24, three in four of the similar uploaders list each other, and ten steps from one to the next end about 4 points from the start (11 at the 95th percentile).

### How many are near

Under the list a line says how many of the compared uploaders, of any type, stand within that same reach of the account, out of all of the plane's (`crowdAround`, `p.di-utype-crowd`): "45 of 943 uploaders are this near." It is short enough for one line of the 300px column.

There is no list of them, and on a phone the chart is left open. The count is not set against the plane's middle: "more than most (20)" read as a count of the dots on the chart, which are a random few of them.

## The chart

The plane is on the right (SVG, `aria-hidden`), a dot an uploader.

### Dots and colours

- At each open `drawDots` draws 120 uploaders a plane, each quarter and size in proportion (one out of each run of the list by quarter and uploads), without the account itself. They are kept while the widget is there.
- The places and the middles come from everybody, so a draw changes nobody's type.
- A dot's radius is 3 to 12 px by the rank of the year's uploads. The account's own is always 8, to be found among them; it is in the text's colour, ringed, with its name.
- The account's own quarter is filled with its type's colour and its dots are in their user levels' colours; the others' dots are grey, and only their type names are coloured.
- Level colours are the `getLevelClass` classes, except Builder, Contributor and Approver (one purple on Danbooru, and most of the sample), which are three depths of it, `di-utype-lv--<level>`.
- Type colours are `--di-utype-<type>`, light and dark each, told apart by colour-blind readers too, and `--di-utype-<type>-text` for the names, at AA.
- Dots lying on each other are drawn up to 10 px from their place, within their quarter (`spreadCircles`), so none hides another.

### Color all

A **Color all** switch right of the tabs (`input.di-switch`, `role="switch"`, off at first, not saved, kept over a change of plane) fills all four quarters, each in its type's colour, and gives every dot its level's (`.di-utype-chart--all`, faded over 350 ms, nothing redrawn).

### The level key

A key under the chart names every level on the plane, since a mouse colours any dot. Each level there is a switch (`button.di-utype-key-item`, `aria-pressed`), one at a time, not saved.

- A mouse on it or a keyboard's focus marks that level's dots in its colour and fades the rest (`.di-utype-chart--pick`). A click or a tap keeps it.
- A finger, which cannot leave a level as a mouse does, lets go of it by a tap anywhere else (`TypeKey.release`): not by a scroll, which is how the chart above is reached, nor by a tap on a dot, which names one of those marked.
- A mouse resting 300 ms, a focus or a tap says "Builder: 16 of 94 shown on this chart", the 94 being everybody of that level on the plane (`countLevels`).

### Pointing and tapping

- The dot nearest to the pointer (its edge within 12 px of a mouse, 24 of a tap) says its name, level, type and numbers and takes its level's colour.
- A click opens its profile in a new tab. A tap shows it, and a second on it or on its tip opens it.
- Under a mouse the dots it touches (12 px) fade to their level's colour (350 ms), staying where they are and as large as they are.
- A press elsewhere, a scroll or Escape closes the tip or the list, Escape stopping there only when something was open.
- There is no keyboard way to the dots but the similar uploaders' names, and the a11y ratchet counts the chart as one `pointer-only`.

A tap whose nearest dots are less than 6 px apart in distance (`FINGER_APART`), about one in four taps, lists them all instead (`.di-utype-tip--list`, after Mobile Note Assist's note chooser):

- A row a dot, with its swatch as large as on the chart, name, level, type and numbers, and a link to the profile.
- The listed dots are outlined, and the list is on the side of them with more room.
- The dot shown is opened by a second tap on it, and a tap on a neighbour within a finger's reach lists the two.

### Names

The names are not in the script. One `/users.json?search[id]=…` asks them once the widget is drawn (`getUserNames`). Until then a dot is named "User #id" and still opens; an open tip or list is written when the names come (`nameUploaders`).

## Loading and requests

- Focus is counted from every counted row of the kind, rare from 1,000 of them (`uploaderTypeSample`).
- Those rows are picked by a hash of the post's id (`spreadOver`), so the same posts are read at every open and nearly the same after a sync adds uploads. Every k-th row would change all of them, and the tags to ask with them, with one new upload.
- Their characters' (or artists') post counts are asked as Signature Characters asks its own (`tagSizes`, kept a day in piestats `uploader_type_sizes`).
- A kind too small for a plane is asked nothing.
- The widget loads after it is mounted. A load that comes while another runs wins (`runs`).
- What is drawn stays while it is counted again, and when that fails, with a warning in the log.
- The new drawing keeps the plane being read, Color all and the level kept on that plane (`typeViews`). The names asked are those not known yet.
- It is null under the local pies' conditions.

## The sample

The numbers the account is compared with are in `core/uploader-type-sample.ts`, written by `scripts/build-uploader-type-sample.ts` from the [upload archive](upload-archive.md), never by hand. Drawing them sends nothing but the names' request.

It holds:

- everybody with 200 uploads or more in the archive's latest 365 days, and 100 of a kind for its plane, as the 101 percentiles of each measure;
- each of them by user id, with their two measures, uploads of that year to two figures, and user level.

The sample is of a whole year of the archive. The current one is 2025-12-21 to 2026-12-20, with 943 uploaders on the franchise plane and 417 on the original one. The first whole-year one was 2025-12-18 to 2026-12-17.

## Building the sample

```
node scripts/build-uploader-type-sample.ts --archive <dir> --not-drawn <file | https URL | none>
npm run fix
```

`<dir>` is a checkout of the `upload-archive` branch. The script counts the archive's latest 365 days into `src/core/uploader-type-sample.ts` in about two minutes. It asks Danbooru, paced as the collector is (`scripts/collector/client.ts`), for the characters and artists that are not rare and for the uploaders' levels (about 90 requests).

## Who is left out

Who asked not to be drawn is left out of the entries by user id, but still counted in the percentiles.

- The list is given by `--not-drawn`, or the environment's `DI_NOT_DRAWN`: a user id a line (`parseNotDrawn`).
- The list is a secret Gist, never kept in this public repository, which would name them.
- The script does not run without it; `none` says there is none.
- A list that cannot be read, is empty (a list of nobody holds a note) or holds anything but ids ends the run.
- Its address is never printed: no message repeats the value given, whatever is wrong with it. The options' own error is replaced.
- `notDrawnSource` refuses another scheme, and a Gist's address of one revision (which the Raw button gives), since that would never show a later request.

The account's own dashboard, and anybody's who opens that profile, still places it: that is counted from its uploads, not from the sample.

### Asking and taking back

A request is a DMail to the author, which only the account itself can send, so it is known to be its own.

- On its own dashboard (`viewerUserId() === ` the profile's id) a line under the chart's note (`p.di-utype-ask`) links to Danbooru's own form, filled in ("Ask by DMail").
- `core/chart-request.ts` builds `/dmails/new?dmail[to_id]=<the author's id, APP_AUTHOR_ID>&dmail[title]=…&dmail[body]=…` (a new tab). The account presses Send; the script sends nothing.
- It is taken back by a DMail too, written by hand, with the line removed. There is no link for it in the widget.
- The wiki's Uploader Type page says how, with when either shows and what being left out does not hide.
- Either shows with the next sample, so with the next release.

## Renewing the sample

Danbooru's CSP lets the page fetch from its own hosts only, so the numbers are part of the script. They are renewed with every release, and at the latest when the archive is 90 days ahead of them.

The collector's workflow runs `scripts/check-sample-age.ts` after each day's collection and then opens an issue that asks for a release. It opens one issue a sample: closed without one, it is not asked again.

Measured on the archive, 2026-12-24 (220-day windows moved as far as a year's would be):

| After | Accounts that change type | New uploaders |
|---|---|---|
| three months | 1–2% (up to 5% on the original plane, which is smaller) | 11% |
| six months | 4% | 20% |

After three months a place moves 1.5 points on average and 5 at most, under the 8 that count as about the middle.

## Tests

The tests' pictures do not follow the sample. The e2e mock serves one of its own (`serveFixedSample`; `test/e2e/fixtures/uploader-type-sample.json`, the sample of 2026-12-24 with made-up user ids in the real ones' order), so a renewal changes one file and no baseline or preview.
