# Preview popover and profile card

This page covers the preview popover (how it opens and closes), the profile card at its top and the card's badges. The code is in `ui/dashboard-preview-popover.ts`, `ui/profile-card-view.ts`, `core/profile-card.ts`, `core/signature-badges.ts` and `ui/card-badges.ts`. In this page `core/x.ts` means `src/core/x.ts`, and likewise for `ui/` and `apps/`.

## Opening the popover

A desktop viewer chooses how it opens, in the ⚙ popover's **Preview** group. A touch screen does not show the group.

| Way | How it behaves |
|---|---|
| A mouse resting on 📊 (the default) | Opens after 400 ms without a move (`PREVIEW_HOVER_REST_MS`). Not pinned, so it goes when the pointer leaves 📊 and the popover |
| A 📋 button on the status line, after ⚙ and 🧩 | Pinned. A mouse on 📊 then opens nothing and 📊 takes its `title` |

- The setting is `PREVIEW_OPEN_SELECT_HTML` in `ui/popover-utils.ts` (`#preview-open-select`), part of the popover's Save. It is `previewOpen` in the settings (`PreviewOpenMode`, `SettingsManager.getPreviewOpen`).
- The button is `buildMiniReportButton` with `actAsButton`, labelled "Open quick mini-report".
- A touch screen has the 📋 whatever the setting says. For an account of few uploads, 📊 opens the pinned popover everywhere.
- `previewByHover()` is asked at each event, so a saved change needs no new wiring: the status line is drawn again with or without its 📋, and an open popover is closed.
- In the hover's mode a keyboard has no way to the popover. The button's mode gives one.

## Loading: the popover opens whole

In both modes the popover is not shown at once. Its sections (the profile card, the summary, the recent uploads, the activity) are loaded first, then the pictures they draw. The card's and the grid's thumbnails are fetched into the browser's cache, for `PICTURES_CAP_MS` (2.5 s) at most. It then opens with everything drawn.

- The code is `openWhenReady` and `loadSections` in `ui/dashboard-preview-popover.ts`. The option `onLoading` switches this on and is told of each section that settles, and `null` when the popover opens or is given up.
- A section that failed is drawn as failed, not asked again.
- After `READY_CAP_MS` (15 s) the popover opens with what it has, and the rest loads inside, with skeletons.
- When every section is fresh in its cache, it opens at once, with no note.

While it loads, the app writes a note on the profile's status line (`notePreviewLoading`, `ui/status-note.ts`):

- "Loading preview · 2 / 4" and "Waiting for the profile card…", in `--di-status-busy`, `role="status"`.
- The line's own nodes are put back when loading ends, the focus with them, unless a sync or a new status rewrote the line meanwhile.
- ⚙ 🧩 📋 are away while the note shows. A sync's progress keeps them: it can run for minutes.

A loading open is given up in these cases:

- `hide` (📊's dashboard, 🧩).
- The pointer leaving 📊 while a hover's open loads (`scheduleHide`). What it asked for stays in the caches, so the next rest is shorter.

A press meanwhile pins it.

## Closing and the back button

On a touch device the pinned popover (📋, or 📊 for an account of few uploads) has a history entry of its own (`ui/back-entry.ts`, `history.state.diPopoverOpen`), so the phone's back closes the popover and not the page.

| Closed by | What happens to the entry |
|---|---|
| Another way | The popover takes it along (`drop`) |
| A tap that leaves the page (a link outside) | It is not dropped: `history.back()` could call the navigation off. Chromium follows the link either way |
| 📊, whose dashboard takes the entry over | `hide({keepEntry: true})`, `isPopoverEntry` in `ui/modal.ts`: `replaceState`, so one back leads to the page |

The page is not scroll-locked under the popover, so its entry is `scrollRestoration = 'manual'` until it is current again. Otherwise going back would scroll the page to where the popover was opened.

A pinned popover that the viewer closes (back, a tap outside, Escape), on a desktop too, fades out over the hover's 350 ms (`dismiss`), at once under reduced motion. 📊 and 🧩, which open something else, close it at once.

## The profile card: what it shows

The popover opens with a card of the user (`ui/profile-card-view.ts`, `section.di-pcard`, 150px or more, `data-state` loading / ready / failed). It has white text over a dark veil on a picture, whatever the theme.

The page's facts are drawn at once: the name, and how many to the next milestone (`getNextMilestone`). The level, join date and upload count are left out, since they are on the profile page beside the card.

`getProfileCard` (`AnalyticsDataManager`, `core/profile-card.ts`) then adds:

- The user's signature character and the work they are from, as links to their searches.
- The ratings bar.
- A share figure (below).
- The picture's post.
- A line of the uploads a month, from the first month to the last whole one (`ui/sparkline.ts`, SVG, no d3). The month in progress is left out (`wholeMonths`): its count is not whole, and as the last point it would draw a fall at the end of every card.

## Which character the card names

| Case | Line |
|---|---|
| The user has a signature character | "Signature: X · Y" |
| No signature character, but a main character | "Main character: X · Y" |
| Neither, or the counts are lost and there is no main one | "Most uploaded: X · Y" |

- The signature character is the lead of [Signature Characters](signature-characters.md), `signatureCharacter`: from the rows and the day's saved post counts, `signature_sizes`, else from up to four `/tags.json` requests.
- The main character (`findMainCharacter`, `core/main-character.ts`) needs 100 uploads that are 15% or more of all of the user's. It is the most uploaded of those that imply no other. Its uploads are `ProfileCardData.mainUploads`.
- The main character exists because hardly anybody reaches a signature tag's share of a character as popular as Hatsune Miku (3.1% of 150,000 posts).
- Signature Characters shows the same main character. The rule of its lists is not affected.
- The signature character is `ProfileCardData.signature`.

### The work

Y is the work the character is from (`findWork`, `core/character-work.ts`):

- It is the copyright on most of the user's uploads of the character, at least half of them, or a part of it on nearly as many: `honkai:_star_rail` and not `honkai_(series)`.
- With no such copyright, no work is written.
- A name's qualifier that is the work is left out: "Columbina · genshin impact".
- The main character's work is found the same way.

### The share figure

| Case | Example | Numbers |
|---|---|---|
| Signature character: how much of its posts on Danbooru are the user's | "Signature share: 24%" | "1,234 of 5,100 on Danbooru", rounded down as Signature Characters rounds |
| Main character: its share of the uploads | "Character share: 29%" | "435 of 1,458 uploads", rounded down |
| Neither: the most uploaded copyright's share | "Copyright share: 31%" | "14,880 of 48,000 uploads" |

A share is marked "≈" when estimated from `/related_tag.json`. The block is `standoutBlock`, without the names, which the line beside it has. The card shows no deleted share: it is near 0 for almost everybody, and At a glance writes it below.

## Data and requests

What does not wait for another part is asked at once: the ratings, the months and the characters, then the chosen character's work and its picture. The endpoints are listed in [api-endpoints.md](../.claude/rules/api-endpoints.md).

There are three paths.

### 1. The user's rows

This path is used when the local pies qualify (`getLocalDistributions`).

- Counts, top tags and months come from the open's row scan. The top tags have the signature character first, then the cached pies' first, else the rows' most counted.
- The months are those of `created_at` (the account's zone at the sync). There is no `sync_meta.timeZone` check, although the design draft named one: a zone change moves a month's edge by hours.

The picture (`pickSignaturePictures` and `shownPicture`, `core/character-picture.ts`, the same rule as Signature Characters' and the Character pie's pictures):

- The scan's candidates come from `createBackgroundPicker`: rating g, not deleted, banned, pending or flagged, the best three by score.
- Before them come up to twenty uploads of the signature character alone, those with the fewest character tags first: the tag by itself, then with one of its forms, as `chartags:1`, `chartags:2` would find them, the better scored within a count.
- The first `solo` one of them is shown, in the order of the scores Danbooru answers with (`byReply`), since the rows' scores are as old as the sync.
- One `/posts.json` `id:a,b,c` lookup with `media_asset[variants]` serves it, and the post shown is one that has an image (a post the viewer cannot see has none).

### 2. Without qualifying rows, logged in

One group report (`rating`), the monthly report and `/related_tag.json` (categories 4 and 3) for the top tags.

### 3. Logged out

Four counts (`user:X rating:<r>`) replace the reports, and the monthly line says it needs a login.

### The character on paths 2 and 3

The card is often opened before any sync, so the signature character comes from Danbooru too (`core/remote-signature.ts`).

- The category 4 answer (250 characters) holds each tag's share of the uploads and its `post_count`, which is all that Signature Characters' rule asks.
- Danbooru reads 5,000 posts of a search (`RELATED_SAMPLE`), so up to that many uploads the numbers are exact.
- Above that, the five likeliest characters (their estimates within 0.7 of the conditions) are counted (`user:X <tag>`). A lost count leaves the card `partial`.
- The main character comes from the same answer, with no count sent for it.
- The category 3 answer is asked after it, of `user:X <character>` for the work, or of `user:X` without either character: one request either way.
- The main character's share and the copyright's are "≈" only above those 5,000.

### The picture on paths 2 and 3

The picture is picked by the same rule from the best scored 200 of the user's rating g uploads of the character (`user:X <tag> rating:g status:active order:score`), then the same lookup by ids. A logged-out viewer gets the newest 200, since the viewer's tag limit has no room for `order:`.

### When there is no picture of the character

- A main character is pictured by the same rule. With no upload of it alone (a `trainer_(umamusume)` hardly has one), the card keeps Danbooru's logo.
- A signature character falls back on the best upload of any (path 1).
- With neither character, the card shows Danbooru's logo and searches for nothing.

## Caching

- The card is cached in piestats `profile_card` for the count TTL.
- A card with a lost part is marked `partial` and not cached. That includes a card whose character counts were lost.
- A kept card carries `rule`, `PROFILE_CARD_RULE`. One of another rule, or one kept without it (written before v10.2.1), is made again, so a change to what the card says shows at once and not a count TTL later.

### The card and the dashboard agree

Both count the synced rows, so they differ only when the card is of other rows than the dashboard's. For example, a card kept from before a sync would name another signature character than Signature Characters does.

- The kept card carries `madeFrom` (`cardRowsMark`, `core/analytics/card-rows.ts`): the rows' number, their last sync, fields version and change watermark, whether a sync is unfinished, and the profile's upload count.
- It is used only under the same mark. The mark is read before the rows are, so a sync that ends while a card is made leaves it marked old.
- The popover's own one-minute cache of the card and of At a glance ends with the rows too: `rowsVersion` is a number `forgetLocalRows` raises, and in `ui/cached-fetcher.ts` a fetch from before a change is neither joined nor kept.

A card can also be opened while the rows are behind:

- When the dashboard would sync before it opens (`syncsBeforeOpening`: any missing upload up to 1,200, above that more than the viewer's slack), the missing uploads are fetched after the newest row (`user:X order:id id:>N`, 200 a page, 1,000 at most).
- They are counted in with the rows, storing nothing (`scanWithNewUploads`).
- Within the slack, both stay on the rows.
- When the missing uploads cannot be had, the card is of the rows and is not kept in piestats.

## Badges

Up to four badges sit under the card's lines. All but Original are only for a user with a signature character (never for a main one), and are for the lead alone however many signature characters the user has. The rules are pure code in `core/signature-badges.ts`, and the drawing is in `ui/card-badges.ts`.

| Badge (in row order) | Rule |
|---|---|
| **Major** | The character has 10,000 posts or more on Danbooru. No tiers |
| **Self-made**, in Major's place | A Major character of which half or more of the posts are the user's (`SELF_MADE_SHARE`, Signature Characters' "mostly theirs") |
| **Original** | 1,000 or more uploads of the copyright `original` that are 25% or more of all the user's. No tiers. With a signature character or without |
| A star | The user's uploads of the character, in seven tiers |
| A pair of heads | How many signature characters the user has, in seven tiers |

With four badges the row takes the card's whole width, under the ratings too (`.di-pcard-top--wide`), as a phone's card always does. The card is 150px or taller when its text and the badges need it.

### Tiers of the star and the heads

| Tier | Star: uploads from | Heads: signature characters from | Effect |
|---|---|---|---|
| bronze | 500 | 5 | |
| silver | 1,000 | 10 | |
| gold | 2,000 | 20 | |
| platinum | 3,000 | 30 | a rim |
| emerald | 5,000 | 50 | a soft glow too |
| diamond | 7,000 | 70 | a colour that flows through the chip under that glow |
| master | 10,000 | 100 | the flow, embers rising from it and a stronger glow that breathes |

The heads' numbers are the star's divided by a hundred: a character for a hundred uploads. The tier colours are in the order of a well-known game's ranks, with none of its art.

### Looks and effects

- Major: a gold crown on blue with a gold rim and a gloss, the colours of the top rank of the game the tiers follow. Black and gold reads as dated. It has sparks along its edge, and its crown is still.
- Self-made: black with gold, pink and violet flowing through it, a soft glow, Major's sparks and a crown that flashes.
- Original (`.di-badge--original`): plain and classic, with no effects. A still slip of yellowed paper with square corners and browned edges, a pen nib and a serif font.
- Every badge, spark and ember is on a clock of its own, drawn at random (`scatter`): on one clock they would go off in the row's order.
- Effects only, no ornaments (no gems or wings).
- Everything is still under reduced motion.

### Data

- The signature badges' numbers come with the card (`ProfileCardData.signature`), with no request. `characters` is the length of Signature Characters' first list.
- For a user not synced with more than 5,000 uploads, that count is not known and its badge is left out.
- Original's constants are `ORIGINAL_MIN_UPLOADS` and `ORIGINAL_MIN_SHARE`.
- Original's count is the rows', else one `user:X original` count for a user of 1,000 uploads or more (`ProfileCardData.original`, `originalUploads`). It is left out under 1,000 uploads, and a lost count makes the card `partial`.

### Notes on the badges

A badge's note gives the exact numbers and what the next tier takes. It opens over the monthly line inside the card, by a mouse, a keyboard focus or a tap (`ui/tap-tooltip.ts`, which the popover's "?" notes use too). It is placed from the card, so nothing between the card and a badge may be positioned.

| Note | Wording |
|---|---|
| Heads | "56 candidates for signature character (100+ uploads, 10%+ of the posts, less for a large tag)" (`SIGNATURE_RULE_WORDS`). "The signature character" is the one the card names |
| Major | What makes one: "a character with 10,000+ posts on Danbooru". Not the user's share, which stands beside it |
| Self-made | The rule and the two counts: "50%+ of the posts of a character with 10,000+. Rover: 7,424 of 10,957 (67%)." |

Self-made's note is kept to two lines on a phone's card, where a third would cover the badges.

### Measured on the upload archive's last year

| Measure | Result |
|---|---|
| Characters of 10,000 posts in the year with a Self-made uploader | 2 |
| Characters of 5,000 with one | 9, so a handful of users at most |
| Original: share of works that are original | 11.6% |
| Original: uploaders meeting both conditions | 32, 13 of them without a signature character |
| Uploaders of 200 or more | 964 |
| Star: reaching the lowest tier / the highest | 91 / 1 |
| Heads: reaching the lowest tier / the highest | 122 / 2 |
