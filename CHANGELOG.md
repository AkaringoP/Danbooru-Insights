# Changelog

All notable changes to Danbooru Insights are documented here.

---

<a id="v10.7.3"></a>

## v10.7.3: A map for every tab

### Changed

- **Signature Characters always has its Character, Copyright and Artist tabs**,
  with nothing listed too. One listed artist used to hide the other two, and
  their maps with them. A tab with an empty list says what it takes, names the
  closest tag and shows the map.
- **The maps of copyrights and artists fill up as the characters' does**: with
  fewer than 10 tags of 20 uploads or more, the next ones from 5 uploads.

### Fixed

- **The contribution graph's legend on a phone** had its squares three times as
  far apart as the legend of the hours under it. The two are spaced alike now,
  and the row ends where the graph does.

---

<a id="v10.7.2"></a>

## v10.7.2: Room for the delete button

### Fixed

- **The tag dashboard's close button covered half of 🗑**: a click there closed
  the window instead. It is now its own size and stands beside it.

---

<a id="v10.7.1"></a>

## v10.7.1: Whose tag it was

### Fixed

- **Created Tags could list another user's tags**: a short name also got the
  tags of a longer name that holds it. The reports are now read by the user's
  id, so an earlier name that someone else has taken since brings none of theirs.
- **An aliased tag could be shown as "Empty" with 0 posts**, when Danbooru did
  not say where it was aliased to. Its status is now "Not checked" with "?" for
  the posts, and the next load asks again.

---

<a id="v10.7.0"></a>

## v10.7.0: A second look at everything

A review of every screen: what a failure says, one look for both dashboards,
and a phone's screen.

### Added

- **Both dashboards**
  - The tag dashboard has the user dashboard's look, and a **🔄** that analyzes
    the tag from its newest posts at once. The report stays on screen meanwhile.
  - Popular Posts writes the artist, copyright and character in their category's
    colour, each a link to the search for that tag. The tag dashboard's names the
    uploader too.
  - The settings say what is wrong with a number right under its field.
  - A tab's new content fades in, and the pie's slices turn into the new tab's.
- **User dashboard**
  - **A copyright or character has one colour** in the pie and in Taste Timeline.
  - **Others can be opened**: the posts with none of the tags drawn, in the
    Copyright and Character pies and in Taste Timeline. The search has more tags
    than an account below Gold may use, so it is a plain name there.
  - **Monthly Activity** shows its whole period in a strip above the bars when
    they scroll. Press or drag on it to go to another time.
  - **Uploader Type** says what each type is, and **Post Performance** names its
    dashed lines and says how many uploads a filter leaves.
  - The layout editor can undo **Reset to default**.
- **Contribution graph**
  - On a dark Danbooru page the graph is dark until you pick a theme. If you had
    picked Light on such a page, pick it once more.
  - Its buttons, themes and colours can be reached with the keyboard.
  - The settings say whether the levels are shared by every profile or this
    profile's own, with a way back to the shared ones.

### Changed

- **A sync says what it is doing**, in the same words on the line beside 📊 and in
  the window: how many uploads of how many, a page tried again, a wait for
  Danbooru's rate limit. One that stopped short is said there until it is
  resumed, in place of a message that went away.
- **Taste Timeline stacks each year by its own uploads**, the most uploaded at the
  bottom.
- **Pie legends** give each slice's share, and its count is in the tooltip.
- "Almost all theirs" in Signature Characters is **Mostly theirs**: the list
  begins at half of a character's posts.
- Titles, spacing, dates, numbers and terms follow one rule on both dashboards,
  and a post status has one colour everywhere.

### Fixed

- **What did not load is no longer shown as nothing.** The preview's uploads and
  activity, level changes, a tag's last 24 hours and first 100 posts, and slices
  of the Gender, Breasts and Hair color pies say that Danbooru did not answer.
  A popular post that failed to load has a **Try again**.
- **The month in progress is compared by its daily average.** On the 26th, the
  month card read "▼ 38%" against a whole month. The profile card's monthly line
  ends at the last whole month.
- The hourly panel's legend names the ranges of its colours, a touched hour keeps
  its colour, and the panel fits a narrow phone.
- A click on the pie's Others searched a tag named "others", and one on a day
  without approvals opened the same profile in a new tab.
- **Show more** comes whenever a milestone card is hidden.
- The tag dashboard's ⚙ closes its open settings, and Escape closes them before
  the dashboard, where they stayed behind on the page.
- With a year open in Post Performance, the box at the line of ten tags counts and
  searches that year.
- **On a phone**: controls are a finger high, the dashboard's header no longer
  wraps beside its title, the close button can be seen over the content, and
  cards stay inside a 360px screen.
- **On the dark theme**: Created Tags' marks, the Tag Cloud's words and the tag
  dashboard's button have dark colours.
- Names in legends, rankings and Similar uploaders are cut only where there is no
  room.
- User History wraps a long row on a narrow window, in place of a scrollbar.

---

<a id="v10.6.3"></a>

## v10.6.3: Who could get there

### Changed

- **Signature Characters keeps its map without a signature character.** The map
  shows what one takes, as a tinted area, and which characters are on the way.
  An account with few much-uploaded characters gets its next ones on the map
  too, from 5 uploads. Until now an account with nothing listed and fewer than
  three characters of 20 uploads had no map.

### Fixed

- **On a phone, the graph's tooltip was cut off at the screen's right edge**
  when one of the last days was tapped. It now stays inside the screen.
- **A theme Danbooru adds later is told light or dark by itself.** The
  dashboards on **Auto** and the colours of the line beside 📊 follow what
  Danbooru's page says of itself, where they went by a list of theme names.

### Internal

- Search terms are counted as Danbooru counts them since 2026-12-28, when a few
  values such as `status:appealed` began to count toward a viewer's limit.

### Rebuilt on 2026-12-29, with the same version

A copy of 10.6.3 installed before that day does not update by itself. Install it
again to have these now, or get them with the next version.

- **Words in place of decorative emoji.** Widget titles, menus, post cards, User
  History and Created Tags say in words what an emoji stood before. An emoji
  stays where it is a button (📊 ⚙ 🧩 📋 🔄 🗑 ❔) or a state (🔒 ⚠ ★ ✓).
- **Resetting a user's report** asks a plain question, saying what is deleted.
- **The ↗ beside "Popular this week"** can be seen on the dark theme.
- The script's header names its licence (MIT).
- The writing rules of the code and the documents are written down and tested.
  CLAUDE.md is a short guide, and each part of the script has a page in `docs/`.

---

<a id="v10.6.2"></a>

## v10.6.2: The upload count, at once

### Fixed

- **The upload count beside 📊 could stay a few uploads short of the profile's
  "Posts"** for some five minutes after each new upload. Uploads made just as
  an earlier sync ended were taken for an error of that number and left out
  from then on. Such uploads are now told apart, and a browser that already
  counts them out puts itself right when the profile is opened.

---

<a id="v10.6.1"></a>

## v10.6.1: Years side by side

### Added

- **Taste Timeline can compare the years.** With the new **Compare years**
  switch on, each column is as tall as its year's uploads, whose number stands
  over it. Point at a copyright or a character under the chart (a tap on a
  phone) and each year shows how many uploads it had in place of the total.
- **Wider steps in the Milestones menu** for an account with many uploads:
  every 25k above 500,000 uploads, and every 50k above a million.

### Changed

- **A user's milestones count as a tag's do.** With **Auto**, the Milestones
  widget and the profile card's next milestone now take the tag dashboard's
  steps, which keep growing with the number of uploads: 10,000 from 100,000
  uploads on, 50,000 from 500,000. They stopped at 5,000 before.
- **Milestone cards name their number short again** on both dashboards: "5k",
  "12.5k", "1M" in place of "5,000th".
- **Uploader Type's line under Similar uploaders** says how many of all the
  compared uploaders are near: "45 of 943 uploaders are this near." The number
  it was set against before read as a count of the dots on the chart.

### Internal

- Code that only the tests used is gone.

---

<a id="v10.6.0"></a>

## v10.6.0: Updates at a glance

### Added

- **Uploader Type says how many uploaders stand near the user.** A line under
  Similar uploaders counts the uploaders of any type about as close on the
  chart, and says whether that is more or fewer than most have: "31 uploaders
  this near, more than most (20)."

### Changed

- **The ⚙'s Version section compares two versions**, yours and the newest one,
  with **Install** and **Check again** beside each other under them. Install
  is there all the time and reads "Up to date" while there is nothing newer.
  **What's new** stands beside the newest version.
- **A new version is noticed much sooner.** The script looked for one once a
  day. It now looks when you open a profile, a tag page or the ⚙, if the last
  look was five minutes ago or more, and whenever you press **Check again**. A
  look is one small request to Danbooru.
- **Uploader Type compares with newer uploads**, those of 2025-12-21 to
  2026-12-20. A user near a line between two types may change type.

### Internal

- A test build opened at `/profile#di_update_test` shows the update notice, to
  try it on a phone ([docs/debugging.md](docs/debugging.md)). A release has no
  such address.

---

<a id="v10.5.3"></a>

## v10.5.3: The card and the dashboard agree

### Fixed

- **The profile card and the dashboard give the same numbers**, whichever you
  open first. After a sync the card could still name the signature character of
  before it, with fewer uploads, for up to ten minutes. It is now made again as
  soon as your stored posts or the number of uploads change.
- **The card counts uploads that are not synced yet**, when opening the
  dashboard would sync them. It used to show the numbers of the last sync until
  you opened the dashboard. An account more than 1,000 uploads behind still
  sees the last sync's.
- **The upload count beside 📊 has a new upload at once.** For up to five
  minutes after an upload it could show the number from before, under a profile
  that already showed the new one, and a sync started then ended on that older
  number. The count now follows the profile's "Posts".

### Internal

- The total is the larger of Danbooru's count of `user:X`, which it keeps for
  five minutes, and the account's own counter (`/users/<id>.json`,
  `post_upload_count`), less what that counter stood above the posts when a
  sync last completed (`sync_meta.profileCountOver`): one more small request
  with each reading of the total (`src/core/analytics/post-count.ts`). The
  page's own number, the fallback, is read from the row "Posts"; it was looked
  for under "Uploads", the row's earlier name.
- A kept card carries a mark of what it was made from
  (`src/core/analytics/card-rows.ts`). The popover's one-minute cache of the
  card and of At a glance ends with a change of the rows too
  (`src/ui/cached-fetcher.ts`).
- The unit tests are in folders by app (`test/grass/`, `test/user/`,
  `test/tag/`, `test/common/`, `test/guards/`), with commands for one group
  and for the tests a change touches (`npm run test:changed`). See
  [docs/testing.md](docs/testing.md).

---

<a id="v10.5.2"></a>

## v10.5.2: Firefox's sandbox

### Fixed

- **The script works when Firefox runs it in a sandbox.** Some Firefox set-ups
  run it apart from Danbooru's page. The graph then said "Unable to load
  contribution data", and every request failed with "… is not a valid URL"
  ([#83](https://github.com/AkaringoP/Danbooru-Insights/issues/83)). The
  graph, the syncs, the tag cloud and the tag dashboard's history now work there,
  and the requests are sent with your login.
- **The first sync in Firefox ends by itself.** It stood at "Preparing report"
  until Firefox's question about storing data was answered.

### Internal

- In the sandbox, requests go through the page's own `fetch`
  (`src/page-context.ts`). Web Locks refuse a script there, so two tabs are not
  kept from syncing one user at the same time.
- The diagnostic panel (`#di_diag`) shows the set-up: the userscript manager
  and its version, where the script runs, the libraries it found, and whether
  a request goes out with your login.
- **Copy** in the panel reads the data again first. A report copied after a
  sync held what was read when the page loaded.
- A copied report no longer lists the ids of the other profiles you opened,
  only how many.
- Errors nobody caught are in the panel's Logs, with the error's name and,
  for a rejected promise, the file and line it came from.

---

<a id="v10.5.1"></a>

## v10.5.1: Original

### Added

- **The Original badge** on the profile card: a slip of yellowed paper with a
  pen nib, for users with 1,000 uploads or more of original works that make up 25%
  or more of all their uploads. It has no tiers and no effects, and it needs no
  signature character. Its note gives the two counts: "94,660 of 293,026
  (32%)."

### Changed

- **Signature Characters lists the copyright `original`** by the rule of every
  other copyright. v10.4.0 had left it out as no franchise. The rule asks for
  a share of all its posts, about 2.4% of today's 1.66 million, or some 39,000
  uploads, so it stays rare.

### Internal

- For a user whose uploads are not synced, the badge takes one count
  (`user:X original`), sent only from 1,000 uploads on. Profile cards kept by
  an earlier version are made again.
- Four badges take a row of their own under the card's two columns.
- Tests: 2623 → 2626.

---

<a id="v10.5.0"></a>

## v10.5.0: Self-made

### Added

- **The Self-made badge** on the profile card, in Major's place, when half or
  more of all the posts of a character with 10,000 posts or more on Danbooru
  are the user's. Black, with gold, pink and violet flowing through it. Its
  note gives the two counts: "Rover: 7,424 of 10,957 (67%)."

### Changed

- **Major has a new look**: blue with a gold rim, a gold crown and a gloss, in
  place of black and gold. Its sparks stay; its crown no longer flashes.

### Fixed

- With the **Dracula** graph theme, the graph's settings, its month and day
  popovers and the threshold preview are dark, as with the other dark themes.
- A **threshold emptied** in the graph's settings keeps the value it had.
  Before, it was saved as no number, and all four levels went back to the
  defaults at the next page load.
- **Post Performance**: the score axis of an account whose best score is very
  low counts in whole numbers, not in steps of 0.2.

### Internal

- Three large files are split into modules, the code moved as it was: the user
  dashboard's data (7,622 lines, now 955 and 27 modules in
  `core/analytics/`), its app (2,367, now 589 and five modules) and the
  scatter plot (2,218, now 360 and six modules).
- `npm run coverage` measures which code the tests run, with floors that CI
  checks: lines 79% → 87%, branches 68% → 76%. No source file may grow past
  1,500 lines; those longer already may not grow.
- Code nothing used is gone: three methods, three style rules, fields that
  were written and never read, arguments that were passed and never used, and
  three test fixtures.
- The post hover card asks again after a request that threw.
- Tests 2435 → 2623.

---

<a id="v10.4.0"></a>

## v10.4.0: Signature tags of every size

### Changed

- **A large tag is a signature one at a smaller share.** A signature
  character, copyright or artist took 100 uploads that are 10% or more of the
  tag's posts on Danbooru, whatever its size, so nobody could hold a tag such
  as `touhou`: a million posts would take 100,000 uploads. Up to 1,000 posts
  nothing changes. Above that the 10% is divided by one more for each
  tenfold:

  | Posts on Danbooru | Share needed | Uploads that is |
  |---|---|---|
  | up to 1,000 | 10% | 100 |
  | 10,000 | 5% | 500 |
  | 100,000 | 3.3% | 3,333 |
  | 1,000,000 | 2.5% | 25,000 |

  A larger tag still takes more uploads than a smaller one. On Signature
  Characters' map the tinted area's edge now falls to the right of 1,000
  posts, and the widget's notes give the rule.
- What follows from it: the lists of Signature Characters can grow, the
  profile card may name another signature character, the badge with the two
  heads counts the candidates by the new rule, and a Major badge is within
  reach of fewer uploads. "Almost all theirs" (50 uploads, 50%) and the main
  character (100 uploads, 15% of the user's own) are as they were.
- The copyright `original` is never a signature copyright: it is no
  franchise. It stays a dot on the map.
- A main character's note gives the share a signature character of its size
  takes ("A signature character of 152,000 posts on Danbooru takes 3.1% of
  them; here it is 0.2%.").

### Internal

- `signatureShare` in `core/signature-tags.ts`; a profile card kept by an
  earlier version is made again (`PROFILE_CARD_RULE` 9).
- The curve was chosen out of seven, measured on a year of the upload
  archive: a steeper one left the largest tags with ten holders and more.
- Tests 2430 → 2435.

---

<a id="v10.3.1"></a>

## v10.3.1: A quicker profile card

### Changed

- **The profile card loads sooner**: the work a character is from and its
  picture are asked for together, not one after the other, and so are, for a
  user you have synced, the post counts and the tag checks that find the
  signature character. The number of requests is the same.
- The note of the badge with the two heads says "56 candidates for signature
  character": the signature character is the one the card names.
- The Major badge's note says what makes a character a major one: "a character
  with 10,000+ posts on Danbooru".

### Internal

- Tests 2429 → 2430.

---

<a id="v10.3.0"></a>

## v10.3.0: Badges on the profile card

### Added

- **Badges for a signature character** on the profile card of the preview
  popover, up to three:
  - **Major** (a crown): the signature character has 10,000 posts or more on
    Danbooru.
  - **A star**: how many uploads of the signature character the user has.
  - **A pair of heads**: how many signature characters the user has.
- The star and the heads have seven tiers, each with its own colours, and
  from platinum on an effect: a rim, a glow, a colour that flows through it
  and, at the top, rising embers:

  | Tier | Uploads | Characters |
  |---|---|---|
  | Bronze | 500 | 5 |
  | Silver | 1,000 | 10 |
  | Gold | 2,000 | 20 |
  | Platinum | 3,000 | 30 |
  | Emerald | 5,000 | 50 |
  | Diamond | 7,000 | 70 |
  | Master | 10,000 | 100 |

- Hover a badge (tap it on a phone) for the exact numbers and what the next
  tier takes. With the system's "reduce motion" on, nothing on them moves.

### Internal

- `core/signature-badges.ts`, `ui/card-badges.ts`; `ui/tap-tooltip.ts` moved
  out of the preview popover; `PROFILE_CARD_RULE` 8.
- Tests 2420 → 2429, 79 e2e tests, 42 screenshot baselines.

---

<a id="v10.2.3"></a>

## v10.2.3: A main character on the profile card

### Changed

- **The profile card names a main character.** A signature character is one
  whose posts on Danbooru are 10% or more the user's, which nobody reaches
  with a character as popular as Hatsune Miku, so a user who uploads her more
  than anybody else got Danbooru's logo. Without a signature character the
  card now looks at the user's own uploads: a character with 100 or more of
  them, 15% or more of all, is their **main character**. The card says so
  ("Main character: Hatsune Miku"), shows an upload of that character alone,
  and gives its share of the uploads ("Character share: 29%", "435 of 1,458
  uploads") in place of the copyright's.
  - **The work beside the character is the one they are from**, for a
    signature character too, where it was the copyright the user uploads most
    ("Signature: Firefly · honkai: star rail").
  - A user with neither keeps the logo and the copyright's share.
- **Signature Characters shows the main character too.** With no character in
  its lists the Character tab was missing, or said only what it takes. It now
  shows the main character with its picture, its share of the user's uploads
  and the user's place among its uploaders. What puts a tag in the lists is
  unchanged.

### Internal

- `core/main-character.ts` (`findMainCharacter`), `core/character-work.ts`
  (`findWork`), `ProfileCardData.mainUploads`,
  `PROFILE_CARD_RULE` 7.
- Tests 2406 → 2420, 77 e2e tests.

---

<a id="v10.2.2"></a>

## v10.2.2: Uploader Type compares the same year

### Changed

- **Uploader Type places the user by the same year as everybody else.** The
  other uploaders on its chart were counted over the last year and the user
  over all time, so somebody listed under **Similar uploaders** could stand
  elsewhere on their own dashboard, as another type even, with other people
  listed. The user is now placed by the uploads of the same days, and stands
  on their own chart where their dot is on everybody else's.
  - A line under the type says which uploads were counted ("Uploads from
    2025-12-18 to 2026-12-17."), and the link to the most uploaded copyright
    or artist searches those days.
  - A user with under 100 uploads of either kind in that time is placed by
    all of their uploads, as before, and the line says so.
  - The type and the numbers can differ from what 10.2.1 showed. The type
    says how a user uploads now, not over their whole history.

### Internal

- `UploaderType.period` (`TypePeriod`), `SignatureRows.times`;
  `uploaderTypeSample` takes the account's user id: an account of the sample
  takes its two measures from it, and no post count is asked for them.
- Tests 2399 → 2406, 77 e2e tests.

---

<a id="v10.2.1"></a>

## v10.2.1: The profile card names the signature character

### Changed

- **The profile card** (the top of the preview popover) names the user's
  signature character, the first of Signature Characters, where it named
  the character uploaded most, and its picture is of that character:
  "Signature: Fujita Kotone · Most uploaded: gakuen idolmaster". The
  character everybody uploads most of says little of one user. The
  copyright stays the most uploaded one, and a user without a signature
  character keeps "Most uploaded" for both. It is there before any sync:
  Danbooru's related tags give each character's uploads and posts in one
  request, exactly for up to 5,000 uploads; above that the five likeliest
  are counted. Once the uploads are synced, the tags' post counts are the
  ones Signature Characters keeps for a day, so the card asks for them (up
  to four requests) only when the dashboard has not been opened that day. A card
  an earlier version kept is made again, so the change shows at once.
- **The profile card says how much of that character is the user's** in
  place of the deleted share: "Signature share: 24%", and under it
  "1,234 of 5,100 on Danbooru". Almost everybody's deleted share is near
  0, and At a glance gives it right below. A user without a signature character
  gets their most uploaded copyright's share of their uploads,
  marked "≈" only above 5,000 uploads.
- **A user without a signature character gets Danbooru's logo** where the
  card has its picture, drawn clearer than the faint one a card without a
  picture had. It was their best upload of the character they
  uploaded most, or of any.
- **The preview popover opens whole, and a computer chooses how.** It
  came up at once, and its card, summary, uploads and activity filled in
  one after another. Now it loads first, the status line beside 📊 saying
  how far it is ("Loading preview · 2/4", "Waiting for the profile
  card…"), and opens once everything, the pictures too, is there; after
  15 seconds it opens with what it has. On a computer a mouse resting on
  📊 still opens it (moving away before it shows gives it up), and ⚙ has a
  new **Preview** setting that puts a 📋 button beside ⚙ and 🧩 in the
  hover's place, as on a touch screen: a keyboard reaches it, the popover
  it opens stays until closed (a click elsewhere or Escape), and a mouse
  on 📊 then opens nothing. A touch screen's 📋, and 📊 on an account of
  30 uploads or fewer, load first the same way.
- **Taste Timeline's year detail follows the tab.** With Character chosen
  it listed the year's top copyrights too, and the other way round. It now
  describes the year by the kind shown alone, and adds two things of that
  kind: how many different tags of it the year's uploads have, and, from
  the second year on, the characters (or copyrights) whose share of the
  uploads clearly rose from the year before, with the share then and now
  ("Up from 2025: Fujita Kotone 2.1% → 9.8%"): up by five points or more,
  or by one or more and at least doubled; three at most, among the year's
  ten most uploaded. A year without such a rise leaves the part out.

### Internal

- `ProfileCardData.signature` and `rule` (`PROFILE_CARD_RULE`: a kept card
  of another rule is not used), `AnalyticsDataManager.signatureCharacter`
  (a card whose signature lookup lost its counts is not kept);
  `TasteKind.rising` and `tags` (`core/taste-timeline.ts`).
- `core/remote-signature.ts`: the signature character and its picture for a
  user whose uploads are not synced.
- `DashboardPreviewPopoverOptions.onLoading` (`PreviewLoading`,
  `READY_CAP_MS`, `PICTURES_CAP_MS`), `ui/status-note.ts`; the setting
  `previewOpen` (`PreviewOpenMode`, `SettingsManager.getPreviewOpen`,
  `PREVIEW_OPEN_SELECT_HTML`), read at each hover; the touch screen's
  one-spinner load (`loadUnified`) is gone.
- Tests 2363 → 2399, 77 e2e tests.

---

<a id="v10.2.0"></a>

## v10.2.0: Uploader Type

### Added

- **Uploader Type**, a new dashboard widget after Signature Characters. The
  other widgets show what a user uploads; this one shows how, as one of four
  types.
  - Two measures make the type: how far the uploads are of one copyright,
    and how many have a rare character (one with under 100 posts). An
    **Explorer** uploads many copyrights and rare characters, an
    **Archivist** one copyright and rare characters, a **Curator** many
    copyrights and few rare characters, a **Devotee** one copyright and few
    rare characters. Near the line between two types, a note says which type
    the user is similar to and how they differ from it.
  - The user is placed among everybody with 200 or more uploads in the last
    year. A chart draws 120 of them as dots, others at each open, a bigger
    dot for more uploads that year. A dot says its uploader's name, level,
    type and numbers, and a click opens that profile. On a phone a first tap
    shows it and a second opens it, and a tap among several dots lists them
    all.
  - The user's own quarter is filled with its type's colour and its dots
    have their user levels' colours; the others are grey until the mouse is
    on them. **Color all** colours all four quarters, and a level in the key
    under the chart marks that level's dots.
  - **Similar uploaders** lists up to three uploaders of the same type
    nearest on the chart, each with its level, its uploads of the year and
    its two measures, and a link to the profile.
  - Original uploads, where a copyright and a character say nothing, are
    placed apart, by their artists: one artist or many, few little-known
    artists (under 50 posts) or many. An account with 100 uploads of both
    kinds changes between them with tabs over the chart.
  - Needs 200 synced uploads, 100 of them of one kind. Deleted and banned
    uploads are not counted, for the user or for the uploaders they are
    compared with.
  - An account that would rather not be a dot on other people's charts can
    ask the author by DMail: on its own dashboard a link under the chart
    opens Danbooru's message form, filled in, to send. It is left out from
    the script's next release on. Its type is still shown on its own
    profile's dashboard, counted from its uploads like the rest.
- **At a glance in three lengths**: an arrow at the card's top right opens a
  short list that sets how much the dashboard's summary says. The choice is
  kept, for every profile.
  - **Brief** is one line: since when, the main copyrights, the counts by
    status, and the pace only when it has slowed or stopped.
  - **Standard** is the card as it was.
  - **Detailed** adds how many artists the uploads are by and the one with
    the most, how often the user uploads ("active on 62% of days (about 4.3
    uploads on an active day)"), and the weekend's share, the busiest
    weekday and the busiest season even when none stands out.
  - The preview popover's summary is unchanged.

- **Update notice**: the ⚙ settings of both dashboards end with a Version
  section. When the first post of the script's forum topic lists a newer
  version, the ⚙ gets a red dot and the section offers "Install" (your
  userscript manager asks in a new tab) and "What's new" (its section of
  this file). Checked once a day, with one request to Danbooru.

### Changed

- Popular Posts picks by rating on both dashboards: "Popular this week" and
  "Random post" on the user dashboard, and all three choices on a tag page,
  have G / S tabs, and Q / E while NSFW is on, as "Most popular of all"
  already had. They were SFW / NSFW. A rating without a post says so ("No
  Sensitive uploads in the last 7 days."), and the tag page's menu says
  "Random post" too.
- On a phone, the back button or gesture closes the quick mini-report (📋)
  and no longer leaves the page. Closed by it, by a tap outside or by Escape,
  the report fades out.
- The account's own name in Signature Characters' sentence is no longer a
  link (it led to the profile the dashboard is opened on), only written in
  its level's colour.
- **Signature Characters**: "Show all" opens the whole list in a window over
  the dashboard instead of unrolling it in the widget, where a long one
  pushed everything below it away and closing it left the page further down.
- Characters' names are written with capitals ("Haru Haru (koikoko)") in the
  widgets and cards of both dashboards and in the preview popover. Copyrights
  and artists stay as Danbooru writes them.
- **Seasonal backdrop**: the falling pieces (snow, petals, leaves, sparks,
  confetti) come in three sizes, the smaller ones fainter and slower, so the
  fall has depth; there are half as many again.
- On a touch screen, a tap on the picture in a pie's tooltip opens the post it
  is of, with the search that finds it in the post page's search box. A tap on
  the rest of the tooltip opens the slice's search, as before.

### Fixed

- The Cancel button of the ⚙ settings is easier to read on the dark theme.
- **Signature Characters**:
  - A tag renamed after the uploads were synced has no posts left on
    Danbooru, and stood in the lists at 100%, at worst as the lead tag. It is
    left out.
  - One failed request for the post counts failed the whole widget and threw
    away what the other requests had answered. It is asked once more, the
    answers are kept, and a count repeated at the end of the stored posts'
    update leaves the widget as it is when it fails.
  - The tab being read went back to Character when that update ended, and a
    click on a tab lost the keyboard's focus. On a phone the map closed too.
  - A tag that got no count (renamed since the sync) was asked for again at
    every open. It is asked once a day.
  - The map: a small dot was hard to point at (the nearest dot answers now,
    a finger reaching further), a phone's tip stayed until another dot was
    tapped, the axis labels ran into each other on a narrow chart, and an
    account with more than 250 tags of a kind was told the map held all of
    them.
  - The lead picture could show somebody else: a character whose posts always
    carry a second tag of theirs (Rover in Wuthering Waves, with Male Rover or
    Female Rover) had no picture counted as theirs alone. Such tags count as
    the character now, a solo picture goes first, and a picture with another
    character is not used.
  - The lead picture was asked for again at every change of tab.
  - "Show all": selecting text in the list and letting go outside it closed
    the window.
  - The map's dots were hard to see: on the dark theme the listed ones were
    hardly brighter than the frame. They are a lighter blue there with dark
    numbers, and the grey dots and the dashed edge are stronger on both
    themes.
- A user's name in its level colour (Signature Characters, the ranking
  cards) took Danbooru's lighter colours on our light theme, under
  AA contrast for Gold and Platinum. It takes the darker ones the other
  level names have.
- A failed lookup of which tags are costumes or sub-series is asked once
  more before every tag of it is taken for a tag of its own (the pies,
  Taste Timeline and Signature Characters).
- The pictures of the Character pie and of the preview popover's profile card
  could be mostly of somebody else, with the character beside them: they were
  the best scored uploads with the tag. They are of that character alone
  now: the uploads with the fewest character tags first (the tag by itself,
  then with a costume or a form of the character), a solo one among them, the
  best scored of those.
- A pie's pictures follow new uploads and votes: one picked from the synced
  uploads is picked again a day later (one request a pie). It used to stay
  for as long as its tag was in the top ten.
- A failed lookup of a tag's costumes or sub-series was kept for 180 days as
  "none", which left the pies' breakdown of that tag empty. It is asked again.
- Tag names are written into the page more strictly.
- The uploader ranking card rounded a share up, so 1,991 of 1,992 posts read
  100% there and 99% in Signature Characters. Both round down now.
- On a touch screen, a tap on a tag's uploader ranking card (Signature
  Characters, At a glance), which says "Tap again to open", closed the card.
  It opens the tag's posts, as a second tap on the link does.

### Internal

- The upload archive's collector reads a day again when it holds fewer posts
  than Danbooru counts and stops without writing it when it still does, tries
  a 200 that is not JSON again, and refuses options that are not numbers; its
  workflow no longer takes a failed fetch of the archive for a first run, nor
  a failed issue search for "not asked yet". A day Danbooru gives no count
  for is written with a warning that it was not checked, and not at all
  when it came back without posts; a challenge page that comes as a 200 is
  waited out as a refusal.
- The accessibility checks also cover what a press opens in At a glance,
  Signature Characters and Uploader Type, light and dark.
- The uploaders Uploader Type compares with are part of the script and are
  renewed with every release, and every 90 days at the latest: the upload
  archive's workflow opens an issue when the archive is that far ahead of
  them (`scripts/check-sample-age.ts`). The tests draw a sample of their own,
  so a renewal changes no picture.
- The list of the uploaders who asked not to be drawn on other people's
  charts is kept outside the repository, which is public and would name
  them: the sample's script reads it from a file or an address given to it
  and does not run without one. No message of the script repeats that
  address, however it was mistyped; an empty list and a Gist address fixed
  to one revision are refused.
- Development dependencies: `domutils` 4.1.2 through an `htmlparser2`
  override (three advisories). The built script is the same, byte for byte.
- Tests 2152 → 2363, 74 e2e tests. No change to the schema.

---

## v10.1.0: Signature Characters

### Added

- **Signature Characters**, a new dashboard widget after Taste Timeline. The
  pies show which characters fill a user's uploads; this one shows the
  characters Danbooru would hardly have without them: the share of each
  character's posts on Danbooru that the user uploaded.
  - A character counts as a **signature character** from 100 uploads that
    are 10% or more of its posts, and as **almost all theirs** from 50
    uploads that are 50% or more. Each list is in the order of the uploads
    times the share.
  - The first one leads, with a picture, the share in a sentence,
    the day of the first upload and (logged in) the user's place among the
    character's uploaders.
  - A map places every character with 20 or more uploads by its size on
    Danbooru and the share uploaded here.
  - Copyright and Artist tabs appear when the user has such tags too.
  - Needs synced uploads; the post counts are asked once a day.

### Internal

- An upload archive for the Recap's comparison data: a workflow reads the
  posts of one more day into the `upload-archive` branch every day, one
  request a second at most (`scripts/collect-uploads.ts`). The script a
  viewer installs neither reads it nor sends anything for it.
- Tests 2063 → 2152, 59 e2e tests. No change to the schema.

---

## v10.0.4: Danbooru's Christmas themes

### Fixed

- **The dark one of Danbooru's two Christmas themes is read as dark.** The
  sync status by the 📊 button and on tag pages had the light themes' dark
  colours on it, hard to read, and a dashboard whose theme is Auto opened
  light. An account whose Danbooru theme is Auto gets the Christmas themes
  on 24 and 25 December. The light one needed no change.

### Internal

- `christmas_night` (danbooru `5d95121`) joins `DANBOORU_DARK_THEMES`
  (`ui/theme-palette.ts`) and the status lines' rule in `styles.ts`.
- Tests 2058 → 2063 (`test/theme-palette.test.ts`).

---

## v10.0.3: Messages that wait, and stay out of the dashboard's way

### Fixed

- **The graph's tuning suggestions no longer cover the dashboard.** "Tune
  for this profile?" and "Scheduled auto-tune ready" were messages in the
  corner that stayed until closed, over an open report too, and one more
  stacked up with every change of year or metric. They are asked under the
  graph now, one at a time.
- **Dismiss on "Tune for this profile?" lasts 30 days** for that profile and
  metric (it came back with every reload). Undo after a tuning counts too.
- **Messages wait for you.** Their time stops while the tab is in the
  background, so the one at the end of a long sync is still there when you
  come back, and while the mouse or the keyboard is on one of them.
- **Retry works on the contribution graph.** After "Unable to load
  contribution data" the message stayed whatever Retry brought back, until
  the page was reloaded. The year and metric menus stay usable too.
- **A dashboard widget that fails to draw says so**, with a Try again,
  instead of leaving an empty place.
- Clicking a tag's button while its report is being prepared no longer
  stacks up messages; the one there shows the latest percentage.

### Changed

- Messages stay 5 to 10 seconds, by their length, and 10 with an Undo.
- Green and orange messages are darker, so their text reads well, and their
  buttons are larger, more so on a touch screen.

---

## v10.0.2: The status line keeps its size beside Profile Customizer

### Fixed

- **The 📊 button and the sync status keep their usual size on a profile
  customised with Danbooru Profile Customizer.** That script moves them
  under the name and enlarges them 1.7 times in a way that takes no room,
  so they lay over the card below when the name took several lines, and
  on a phone the ⚙, 🧩 and 📋 ran off the screen.

---

## v10.0.1: Less empty space, a switch for the running total, season colour on tag pages

### Added

- **The running total can be switched off.** "Cumulative" over Monthly
  Activity, and over the tag dashboard's Monthly Posts, is a switch now:
  the line and its axis on the right fade out, and back in.
- **The Grass month card gives the counts it compares with**: "▲ 145% vs
  October (295)", and the same for the month a year before.

### Changed

- **Less empty space on the user dashboard.** User History and the pie no
  longer stretch the cards beside them: the history scrolls within its
  row, and the pie's legend is as tall as its drawing.
- **Taste Timeline shows the change of year**: the blue marker slides to
  the year you choose, and its details come in from that side.
- **The tag dashboard's milestone stars are back along the chart's top**,
  as on the user dashboard, instead of on the running-total line.
- **The tag dashboard takes the season's colour** during a seasonal
  backdrop or a birthday, as the user dashboard does.

---

## v10.0.0: A dashboard you arrange yourself, new widgets, keyboard access, seasonal backdrops

### Added

- **Your own dashboard layout.** The 🧩 button on the profile's status line
  opens a layout editor: switch widgets on or off, drag them by their
  handle (or press ↑ ↓) into the order you want. Each widget has a card
  with a description and an example picture, and a map beside the list
  shows how the dashboard will look. One layout applies to every profile
  and is saved in your browser; a change made in another tab is followed
  at once. A widget a later release adds arrives at its default place,
  marked NEW.
- **Taste Timeline**, a new widget: one column a year, split by the
  copyrights (or characters) that led some year, with that year's top
  three, its uploads and its best-scored upload below.
- **Two new pie tabs: Artist and Source.** Artist shows the ten artists
  uploaded most. Source shows which sites the uploads come from (Pixiv,
  Twitter, …, by Danbooru's own list of sites), with No source and Others;
  a slice opens the search for that site's posts.
- **Monthly Activity by rating, with a running total.** G / S / Q / E
  switches choose which ratings the bars count, the month under the
  pointer is shown cut by rating, and a line over the bars gives the
  running total of uploads on an axis of its own.
- **A median line on Post Performance.** The scatter plot draws each
  month's (or quarter's) median and a band for its middle half, following
  the filters and the zoom; a Median switch hides them.
- **At a glance says more.** Where the uploads show it: which sites they
  come from, how many copyrights and characters they span, how the top
  copyright changed over the years, and a lean to weekends, a weekday or
  a season.
- **Uploader rankings on At a glance's tags.** Hover a copyright or
  character link (first tap on a phone) for a card of the tag's top
  uploaders, the user's place among them and their share of the tag.
  Needs a login.
- **A profile card at the top of the preview popover**: how far the next
  milestone is, the most uploaded character and copyright, the ratings,
  the deleted share and the uploads a month as a small line, over one of
  the user's own best uploads.
- **Tag dashboard: Top Artists and Popular Posts.** On copyright and
  character pages, the ten artists with the most posts of the tag. On
  every tag page, one post at a time: the best of the last month, the
  best of all or a random one, following the NSFW switch.
- **Tag dashboard: the running total is a line over the monthly bars**,
  with the milestone stars on it, and a strip of the whole period above
  the bars that shows and moves the part in view.
- **The contribution graph's month card compares with last year.** The
  year is a row of bars, a bar a month, with the year before beside it in
  grey when the browser holds it, and the card compares the month with
  the same month a year before. No request is sent for it.
- **Seasonal backdrops.** For two weeks each, cherry blossoms, summer
  fireworks, Halloween and Christmas decorate the dashboards. On the
  anniversary of the day a user joined, their dashboard throws a birthday
  party, and Danbooru's own birthday (post #1, in May) gets one on both
  dashboards. A **Seasonal backdrop** checkbox in the settings turns them
  off.
- **Keyboard and assistive technology.** The report, its settings, the
  layout editor, the pie, the scatter plot, the tag cloud and the monthly
  chart can all be used from the keyboard; the dashboards open as proper
  dialogs. Text meets WCAG AA contrast. The system's reduced-motion
  setting stops the animations, and a high-contrast mode keeps selected
  tabs and colour keys readable.
- **The 10,000th upload's star glows** on both dashboards' charts.

### Changed

- **The first dashboard open after updating updates the stored posts
  once.** The posts are fetched again to add each one's source and
  artists. A progress line shows meanwhile, and the Source tab fills in
  when it ends.
- **A widget an account has too few uploads for is no longer drawn** as a
  locked box (Tag Cloud below 100 uploads, Post Performance below 300).
  The layout editor shows 🔒 and the reason.
- **Settings come in groups**, each setting with its name, its unit and a
  sentence on what it does. "Partial Sync Threshold" is now "Open without
  syncing", and a value above 10 is honoured: the dashboard used to ask
  for a sync anyway.
- **One sync of a user at a time.** A second tab's sync is refused with a
  notice instead of both writing over each other.
- **One way to tap.** On a touch screen the first tap shows an item, a
  second tap on it (or on its tooltip) opens it, and a tap elsewhere or a
  scroll closes it: heatmap cells, pie slices, months, scatter dots, tag
  cloud words and tag links alike. Touch targets are larger.
- **One look and one wording.** A chosen tab, mode, year or page looks the
  same everywhere; ratings and statuses have one palette on both
  dashboards; dates are `YYYY-MM-DD`, counts have thousands separators,
  and the words are "uploads" and "copyright" throughout. The pie's tabs
  carry their full names.
- **Fav_Copy no longer breaks a copyright into its sub-series**, which
  took minutes on a large favourites list. A count Danbooru does not
  return is estimated and marked "≈", and only the missing counts are
  asked for again.
- **A saved tag report is shown at once** and what changes by the minute
  is refreshed behind it. A busy tag is analysed again after 0.1% new
  posts rather than 50.
- **Every half-width row folds to one column at 768px and below**,
  wherever the layout puts it; on a phone the pie's two tab rows wrap as
  one.
- **Statistics kept of profiles that were only previewed are deleted
  after 14 days.**

### Fixed

- **A load that failed read as "nothing here", or span for good.** The
  dashboard, Quick Sync, the pies, the tag cloud, Created Tags, Popular
  Posts and a tag analysis now say that the load failed and offer to try
  again.
- **Tooltips and lists stood too high or were cut off** when the page had
  been scrolled before a dashboard opened.
- **Syncs that did not end as planned left the data half done.** Posts no
  finished sync stands behind are synced again, or completed when they
  are all there; a page lost past the last one no longer fails the sync;
  a resume that completes a first sync counts as one. "Resume Sync" shows
  its progress.
- **An update of the stored posts that stopped short was reported as
  done.** It now says it could not finish, and a dashboard opened during
  an update shows its progress.
- **Contribution graph: a past year first fetched while it was still
  running was never checked again**, and a year's hourly distribution
  could count a day twice.
- **A theme or seasonal backdrop chosen in the status line's settings was
  undone by the next save elsewhere.**
- **Escape closed too much.** In the scatter plot's post list and on a
  tag's uploader card it now closes only that, not the dashboard.
- **Month and score links ignored the rating switches.** They open the
  search for the ratings chosen.
- **Tag dashboard**: a random post on a very large tag timed out; a
  failed post request read as a tag without posts; a large tag's total
  read 0 logged out; the progress could pass 100%; the "Updated" label was lost
  at the end; milestone dates were not in the account's time zone; an
  estimated pie was not marked "≈"; the two milestone columns did not fit
  a phone; a report opened every day never expired.
- **The profile's status line on a phone**: its icons stood far apart and
  pushed the second line down, and "uploads still to sync" had lost its
  orange.
- **The "Full data refresh recommended" bubble was unreadable in the dark
  theme.**
- **The pie's sub-tag tooltip drifted from its row** when the dashboard
  scrolled, and User History and the pie's legend were cut off.
- **A modal closed twice went back two pages** in the browser's history.

### Performance

- **The dashboard loads only what the widgets shown need.** Each widget
  names the data it reads; a widget switched off costs nothing. The
  loading line counts what is loaded and names what is still loading.
- **The stored posts are read in batches, once.** A dashboard reopened
  within a minute reads nothing. With this release's other changes, a
  warm open of a 48,000-upload account on an emulated phone went from
  4.0 s to 0.7 s.
- **Pie pictures take one request a pie** instead of a search per slice,
  for the pies counted from the stored posts; the Artist pie is counted
  from the stored posts without any count request.
- **Tag dashboard**: the names of a ranking's users come in one request;
  the monthly history is asked for before the rankings; a small tag's
  pages are fetched together and its status and translation counts come
  from its posts (one count instead of a dozen).
- **Requests take turns.** The preview popover's top sections go first,
  and a closed popover's requests go last, so a click on 📊 no longer
  waits behind the popover it closed. Only tabs that are sending share
  the request rate; an idle tab takes no share.
- **Fewer time zone lookups**: about 1,750 date conversions a graph are
  kept instead of repeated, and the summary, the peak year and the
  scatter's band look up the calendar once per period, not per upload.

### Internal

- The user dashboard is a list of widget definitions
  (`apps/dashboard-widget.ts`, `apps/user-widgets/registry.ts`), each in
  its own files, mounted with a lifetime of its own and fed from a store
  of named resources (`apps/dashboard-resources.ts`). Architecture rule
  15 keeps widgets from importing each other.
- Post rows carry fields version 4 (`src`, `art`: the source's host and
  the artist tags). No database schema change (still v13).
- The user dashboard's literal inline styles moved to classes, under a
  per-file budget test (`test/inline-style-budget.test.ts`); its font
  sizes are Danbooru's text steps.
- Tests: 1536 → 2034 unit tests; 53 e2e tests with 39 screenshot
  baselines, 35 of them the populated user dashboard over 8,000 seeded
  posts and a mock of Danbooru's API, and an axe-core accessibility
  ratchet (`test/e2e/a11y.spec.ts`).
- Syncs and the fields backfill hold a Web Lock per user
  (`core/sync-lock.ts`); `sync_meta` gained `pendingSync` and
  `renumbering`; `completed_years` rows carry `rule`, `hourly_stats` rows
  `until`.
- New core modules: `dashboard-layout.ts`, `taste-timeline.ts`,
  `glance-habits.ts`, `tag-uploader-rank.ts`, `seasons.ts`,
  `profile-card.ts`, `source-sites.ts`, `fav-copyright.ts`,
  `best-posts.ts`, `sync-lock.ts`, `calendar-period.ts`, `tag-string.ts`.
- The birthday blobs are drawn after Blobmoji (Apache License 2.0, a copy
  in `third_party/blobmoji/`); the README's Credits name it.
- `docs/recap-plan.md`: the plan for a December Recap, a later v10 minor
  release.

---

## v9.13.4: Dashboards are dark under Danbooru's Halloween Night theme

### Fixed

- **With the dashboard theme on Auto, the dashboards came out light on a
  dark Danbooru page when the page's theme was Halloween Night.** Danbooru
  has two dark themes, Dark and Halloween Night, and only Dark was read as
  dark. Both are now. An account whose Danbooru theme is Auto meets this
  on 31 October, when Danbooru swaps a dark system theme for Halloween
  Night. This covers the user and tag dashboards and their popovers, the
  preview popover and the post hover card. A dashboard theme set to Light
  or Dark is unchanged.

### Internal

- `resolveEffectiveDashboardTheme` (`ui/theme-palette.ts`) reads
  `<body data-current-user-theme>` against the list of Danbooru's dark
  themes (`dark`, `halloween_night`; danbooru `f7128f8`,
  `040_colors.scss`); any other value, a theme added later included, is
  light.
- Tests 1528 → 1536 (`test/theme-palette.test.ts`).

---

## v9.13.3: The tag dashboard counts months as Danbooru does, and asks no reports when logged out

### Fixed

- **The monthly history and dates on tag pages were in UTC, while Danbooru
  counts in your account's time zone.** Since late November Danbooru's
  reports count each month in the time zone set in your account, so the
  bars, the posts a click on a month opened and the milestones could
  disagree near the start and end of a month. The history, the month
  searches, the milestones and every date on the tag dashboard now use
  your account's time zone, named by the chart's title and in the footer.
  A tag analysed before is analysed again once.
- **A history split in two counted one day twice.** When Danbooru was too
  slow for the whole history at once, the two halves both counted the day
  they met on.
- **Logged out, a large tag sent requests that could not succeed.**
  Danbooru's reports now need a login. The tag dashboard no longer sends
  them for a logged-out viewer: the monthly history and the milestones say
  to log in instead of counting month by month for minutes, the rankings
  say rankings need a login, and the rating and status pies are counted
  directly. A small tag (1,200 posts or fewer) is analysed as before.

### Internal

- `core/account-time-zone.ts` maps the Rails zone name on
  `<body data-current-user-time-zone>` to an IANA id (ActiveSupport 8.1.4.1's
  table, as Danbooru runs it); searches use bare dates, which Danbooru reads
  in that zone. Reports and month rows are marked with the zone
  (`historyBasis` / `basis`: `'utc'` or `tz:<IANA id>`); a UTC account keeps
  its earlier records. A logged-out viewer's report is saved with
  `historyLocked` and not used once logged in.

---

## v9.13.2: The contribution graph really stays on the current month beside Profile Customizer

### Fixed

- **The contribution graph still opened on January on a profile laid out
  by Danbooru Profile Customizer.** v9.13.1 aligned the graph again after
  the customizer moved it, but the customizer then lays its page out again
  several times (as it loads, as pictures arrive, on resize), and each
  time it measures, the graph's scroll was pushed back to the start. The
  graph now keeps its place through these passes: it goes to the current
  month once, without flicking back to January in between, and follows
  only real changes such as a window resize. A vertical mouse wheel over
  the graph, which scrolls the page and not the graph, no longer counts as
  you scrolling the graph yourself.

### Internal

- To measure, the customizer clears and resets the margins of its
  `.dpc-tail` in one task. For that moment the scroll box is wide enough
  for the whole year, the browser clamps its scroll to 0, and the box ends
  at its old width, so the ResizeObserver reports nothing.
  `followCurrentMonth` now holds the box at its own width with an inline
  `max-width`, so a passing layout leaves the box and its scroll alone. A
  ResizeObserver on the box and its container sees a real change, measures
  the box again without the cap, holds the new width and aligns, before
  the frame is painted. A `scroll` event the user did not start aligns too.
  Aligning stops on a pointer, mouse, touch or key event on the box, or a
  wheel with a horizontal part (Shift + wheel, a trackpad); the width is
  held either way.
- Reproduced with the customizer's own script on a local copy of a profile
  page (its server answered by a stub), in both load orders, at server
  delays of 0.1 s, 1.5 s and 3 s and at 1000 and 1280 px, painted frame by
  frame: v9.13.1 ended on January; aligning on the `scroll` event alone
  reached the current month but painted January for a frame on every
  later layout pass (two to three times in 5 s); holding the width paints
  January only before the first alignment. A window resize realigns, and a
  position the user chose survives one. Tests 1497 → 1503.

---

## v9.13.1: The contribution graph stays on the current month when another script moves it

### Fixed

- **The contribution graph could open on January instead of the current
  month.** It scrolls to the current month once it is drawn, but a browser
  puts a scroll box back at the start when the page takes it out and puts
  it somewhere else. Danbooru Profile Customizer moves the graph to the
  bottom of a customised profile once its server has answered, which is
  often after the graph was drawn, so whether the graph showed the current
  month depended on which script was faster. The graph now scrolls back to
  the current month after any such move, and when it changes width (a
  window resize, too). Once you scroll the graph yourself it is left where
  you put it, until the next year or metric is drawn.

### Internal

- `followCurrentMonth` in `ui/graph-renderer.ts`, called after every paint:
  a MutationObserver on the page sees the scroll box (or an ancestor) leave
  its parent and aligns on the next frame; a ResizeObserver on the box sees
  a width change. Both are needed: checked in Chromium, a ResizeObserver
  alone misses a move to a place of the same width (a narrow window, or
  the graph below the statistics), and a MutationObserver misses a resize.
  A wheel, pointer, touch or key event on the box stops it until the next
  render; a theme repaint into the same box keeps that.
  Tests 1486 → 1497.

---

## v9.13.0: The database opens after an older copy of the script has touched it; PC Firefox gets the desktop layout; full-disk syncs recover

### Fixed

- **A sync could keep failing on a full disk.** When the browser's storage
  for Danbooru was full, the script is meant to drop the saved posts of
  the user you looked at longest ago (never the one on screen) and try
  again, but it only recognised the error in one of the forms browsers
  report it in. It now recognises every form, so the sync carries on.
- **"Unable to load contribution data … the stored database is a higher
  version than the version requested", and the dashboard stuck at
  "Synced: 0".** It happened when an older copy of the script (v5.x to v8,
  installed from the old repository) ran on the same browser after v9 had
  updated the saved data, for example when the old copy was still
  installed beside the new one. Only deleting the saved data got the
  script going again. The saved data now opens in that state, with
  nothing lost, and stays usable if the old copy is still installed.
  Remove the old copy anyway: the diagnostic panel says when it has been
  there.
- **Firefox on a PC showed the phone layout** (the 📋 button beside the
  sync gear, no hover preview on 📊, no post hover cards, tap-twice charts)
  when Windows reported a touch point: a pen tablet driver, a
  touch-capable monitor. The script now asks whether the mouse can hover,
  not whether touch exists: such a PC, and a touchscreen laptop used with
  a mouse or touchpad, get the desktop layout. Phones and tablets are
  unchanged.

### Internal

- `isTouchDevice` (`ui/two-step-tap.ts`) is `matchMedia('(hover: none)')`,
  the same test as the `@media (hover: hover)` rules, instead of
  `'ontouchstart' in window || navigator.maxTouchPoints > 0`; the old
  check stays only where `matchMedia` is missing (jsdom). Reported PC:
  Firefox with `maxTouchPoints` 1, no `ontouchstart`, `(hover: none)`
  false.
- **Dexie 3.2.7 → 4.4.7** (`@require`, `package.json`, the e2e harnesses).
  The old copies load Dexie unpinned from unpkg, so they now run Dexie 4,
  which opens a database at the version it holds and, when an index it
  declares is missing, adds it by raising the native version by one.
  Schema v13 dropped five `posts` indexes the old copies declare, so an
  old copy took the database from 130 to 131, and Dexie 3 refuses a
  database above the version it asks for. Dexie 4 opens it. The indexes
  and `bubble_data` an old copy adds are left in place:
  removing them would make an old copy still installed raise the version
  on every page load, and the open v9 tab reload each time.
- `oldCopyTraces` in `core/database.ts` warns once per page when the
  native version is not a multiple of 10 or `bubble_data` exists, and the
  diagnostic panel's System section has an **Old copy trace** line.
- The first tests on a real IndexedDB (`fake-indexeddb`): opening from
  nothing, from v5 / v7 / v10 / v12, after an old copy's patch, with an old
  copy left installed, after a newer schema (a roll back), the
  `versionchange` reload (`test/database-migration.test.ts`); and the app's
  own queries and transactions: resume point, milestone lookup, numbering
  check, stale-user cleanup, quota eviction, `sync_meta` merges, the Grass
  fill from synced rows, the tag cache cleanup
  (`test/database-real-idb.test.ts`). A new e2e spec
  (`test/e2e/db-migration.spec.ts`) runs the incident in Chromium's own
  IndexedDB, with no CDN and no screenshot baseline. Tests 1447 → 1486 (with the `isTouchDevice` and quota tests).
- **Quota errors in every shape.** Dexie (3 and 4 alike) rejects
  a write over the storage quota in one of three shapes, by when the
  browser reports it: `AbortError` with the QuotaExceededError in `.inner`
  (at the commit), a `BulkError` of QuotaExceededErrors (on the requests),
  or a `BulkError` of `AbortError`s (the transaction aborted while the
  requests were pending; the quota error is not passed on). `bulkPutSafe`
  read only the first, so in the other two the write failed with no
  eviction. `classifyWriteError` (`core/quota-manager.ts`) reads all
  three; the last counts as a quota error only while
  `navigator.storage.estimate()` reports more than 80% used, since a
  transaction also aborts for other reasons. `unwrapAbortError` adds a
  BulkError's failure names to the logs. Which shape Chrome and Firefox
  produce is not established; real-IndexedDB tests make all three.

---

## v9.12.2: The profile's Statistics table keeps its own layout

### Fixed

- **The Statistics table on a profile page changed shape once the graph sat
  beside it.** The bold label column (User ID, Join Date, … Feedback) moved
  toward the left edge, and the longer labels (Deleted Posts, Favorite
  Groups, Post Changes, …) broke into two lines, which made those rows
  taller. The column now keeps the width and position it has without the
  script, and follows the window when it is resized. On a wide window the
  graph beside it starts a little further right and has that much less
  room, by the width the label column got back.

### Internal

- Danbooru sizes the label column as 15% of the table, and the table
  shrank inside the script's flex row. The column is measured before the
  section is wrapped and each label cell gets that share of the row's
  width (`keepStatsLabelColumn` in `ui/graph-renderer.ts`).
- A new e2e spec (`test/e2e/profile-layout.spec.ts`) compares the table's
  geometry before and after the graph is injected, on a page with
  Danbooru's own markup and rule. It takes no screenshot, so it needs no
  per-platform baseline.

---

## v9.12.1: Dashboard reads its data once; the score plot cleans up after itself

### Fixed

- **A pie tab could show counts from before the latest changes.** After the
  dashboard caught up with posts edited on Danbooru, a pie tab opened for
  the first time within the next minute was counted from the posts as they
  were before the catch-up, and saved that way until its next refresh. Every
  widget now reads the same, up-to-date copy.
- **The dashboard read the account's saved posts twice on every open.** The
  monthly upload chart made its own pass; it now uses the one the rest of
  the dashboard makes.
- **Each dashboard open left the score plot's listeners and its post list
  pop-up behind.** Reopening the dashboard kept adding to them for as long
  as the page stayed open. The plot now removes them when it is closed.

### Internal

- `renderDashboardWidgets` hands every widget the open's manager
  (`fetchDashboardData`'s), which holds the row scan and drops it on
  a catch-up or backfill. The app's long-lived manager kept a scan of its
  own.
- The scatter plot owns its `window` / `document` listeners, its two-step
  tap controller and its popover and Y=10 tooltip on `<body>` through one
  lifetime object (`AbortController`), released on the first global event
  that finds the plot out of the document (the dashboard has no teardown
  hook). Tests 1437 → 1442.

---

## v9.12.0: Far fewer requests (pies from the synced posts, tag history from reports, pacing per Danbooru limit)

### Fixed

- **Clicks and fallbacks that Danbooru's new security policy silenced.**
  Since 2026-11-11 Danbooru blocks inline script in page markup. The monthly
  upload bars in the user dashboard did nothing on click, and a failed
  thumbnail on a tag page kept the broken-image icon. Both work again.
- **Accounts past about 124,000 uploads lost the "At a glance" card, the
  preview popover's summary and the scatter plot** to a browser limit on
  argument counts. They load now.
- **A count Danbooru could not finish was shown and saved as 0.** Danbooru
  answers such a count with an empty value and keeps it for 5 minutes. Read
  as 0, it could wipe a past year of the contribution graph or drop a slice
  from a pie for a day. It is now treated as unknown: the previous value
  stays, and a pie slice without a count shows "—" and takes no share. The
  tag pages follow the same rule and no longer save a failed count as 0.
- **Searches over the viewer's tag limit are no longer sent.** Danbooru
  limits a search to 2 terms logged out and 3 for a Member, and now applies
  that to counts too. A slice that would go over shows "🔒 Log in to see
  it" instead of failing. Commentary "Untagged" used one 4-term search that
  failed for everyone below Gold; it is now worked out from three smaller
  ones.
- **A Member's sync of an account above 200,000 uploads stopped at
  Danbooru's page limit** and needed "Resume Sync" once per 200,000. It now
  continues by itself.
- **A sync of an account whose uploads start far into Danbooru's history
  could fail on its first page**, most often logged out. It now starts at
  the user's first post.
- **"Data Synchronization Required" kept coming back** for accounts whose
  saved posts had a gap. Such an account is synced again from the start.
  A first sync that failed also no longer loses what it had saved.
- **A small account's Quick Sync could save a cut-off set of posts as
  complete** when Danbooru answered a page with an error.
- **Tag page history could count a month in the wrong time zone.** Months
  are now UTC everywhere on the tag dashboard: the chart, the search a bar
  opens, the milestones and every date shown. The chart's title says so.
- **A tag's milestone post could be off by the posts of one day**, and
  milestones deep into a busy month were skipped past Danbooru's page limit.
- **A tag ranking that Danbooru timed out on read "No Data".** It now says
  the ranking could not be loaded (logged-out searches of very large tags
  stop after 3 seconds), and a failed ranking never replaces a saved one.
- **Contribution graph pages gave up too early.** A year's fetch failed
  after four rate-limit answers in a row, or on one network error. Pages
  are retried like the sync's.
- **Hourly distribution and the day cells used two clocks.** For a viewer
  whose browser time zone differs from their Danbooru account's, hours were
  in browser time and days in account time. Both follow the account's now.
  Years already cached keep their old hours until they are fetched again.
- **Large thumbnails never loaded.** The single-post cards (milestones, top
  posts, recent popular, random; latest, trending and milestones on tag
  pages) asked Danbooru for image sizes under a name it does not use and
  always showed the 180px preview. They show the 720px image now.

### Performance

- **Requests are paced per Danbooru limit.** Danbooru limits counts,
  reports and related-tag lookups separately. Each now waits in its own
  lane, kept in step with the limit Danbooru reports on every response, so
  a slow lane no longer holds up a sync and a limit reached in one lane no
  longer pauses everything. The contribution graph, the user dashboard and
  the tag pages share one budget per tab: 4.5 requests per second with no
  bursts. In test runs on a 46,000-upload account, a full sync often
  finished without a single rate-limit answer, where every run drew one or
  two before.
- **Most pies of the user dashboard need no requests.** Status, Rating,
  Character, Copyright, Gender, Boobs, Hair_L, Hair_C, Tran and most of
  Cmnt are counted from the posts the sync already saved, instead of one
  count request per slice. On a 46,000-upload account that is about 125 to
  175 fewer counts on a first open. Changes made on Danbooru since the last sync are
  picked up after the dashboard opens, usually with one request.
  - Existing users get a one-time update of their saved posts the first
    time the dashboard opens ("updating… %" on the scatter plot). The pies
    count the old way until it finishes.
  - These pies show the state as of the last sync or update, not a live
    count. Uploads not yet synced are not in them.
- **A first open of the dashboard is several times faster.** Fav_Copy now
  loads when its tab is opened: a cold open on a 46,000-upload account went
  from about 36 s to about 7 s. The saved posts are also read once instead
  of four times, and cleaning up other users' old data waits until the
  dashboard is on screen.
- **Tag page history takes one request instead of one per month.** It comes
  from Danbooru's reports, falls back to halves of the range when a report
  times out, and only then to monthly counts. Ratings and deleted posts
  come from two reports instead of ten counts, and the exact Copy / Char
  counts are fetched only when that tab is opened.
- **The contribution graph reuses synced posts.** A year of uploads not yet
  cached is filled from the dashboard's saved posts when they are complete,
  without fetching pages. A year with few uploads asks one page, not five.
- **Six unused database indexes are gone**, which makes saving a sync's
  pages faster.

### Changed

- **The report button waits for the contribution graph.** While the graph
  is loading, a click on 📊 shows a short notice instead of starting a sync
  that would slow both. The hover preview still works.
- **The hover preview opens once the pointer rests on 📊** for 0.4 s, so
  passing over the icon opens and loads nothing.
- **Contribution graph caches of profiles not opened for 90 days are
  deleted.** They are fetched again on the next visit.
- **Old tag page data is cleaned up.** Monthly counts and tag lookups past
  their lifetime used to stay forever.

### Internal

- The unit suite grew from 1040 to 1437 tests, with a standing simulation
  of the rate limiter against a model of Danbooru's server limits.
- Database schema v13: a `sync_meta` table (per-user sync state), six
  `posts` indexes dropped. Post rows carry fields version 3
  (`core/post-record.ts`, `core/post-tag-flags.ts`).
- New core modules: `rate-lane.ts`, `monthly-report.ts`,
  `local-distributions.ts`, `change-catch-up.ts`, `search-terms.ts`,
  `fetch-retry.ts`, `sync-meta.ts`, `grass-load-gate.ts`.
- The shared rate limiter is a required constructor argument everywhere;
  architecture rule 14 forbids inline script in markup.
- Known limits, left for a later release: an account with a saved post
  that Danbooru has since expunged keeps counting its secondary pies with
  requests, and a sync that failed after saving every post keeps the pies
  on requests until the next sync.

---

## v9.11.3: "?" tooltips close on a tap elsewhere (mobile)

### Fixed

- **A "?" tooltip opened by a tap stayed open until the "?" was tapped
  again.** On mobile, tapping elsewhere in the preview popover left the
  Suspicious note (v9.11.2) and the Recent uploads colour legend up, and
  closing the popover kept them open for the next time it opened. A tap
  anywhere other than the "?" now closes them, and closing the popover
  resets them. Tapping the "?" also no longer leaves the tooltip pinned by
  the phone's sticky hover or the tap's focus: the hover / focus reveal now
  applies only on devices with a real hover (a mouse).

---

## v9.11.2: Preview popover fits phones; Suspicious explained and reworked

### Added

- **A "?" next to "Suspicious N" in the preview popover's activity legend.**
  Hover it on desktop or tap it on mobile for a short note on what counts as
  suspicious and how to open those posts. The note opens above the legend
  at its full width, so it stays on screen on narrow phones, and the "?"
  never triggers the label's own link or two-tap open.

### Changed

- **What makes an upload "Suspicious" in the activity strip.** An upload now
  counts when its post is deleted, flagged, tagged `off-topic`,
  `third-party_edit`, `ai-generated` or `pixel-perfect_duplicate`, or scored
  −3 or lower. Comments scored −3 or lower still count too.
  - **Banned no longer counts.** Danbooru bans a post at the artist's request,
    which says nothing about the uploader.
  - **Flagged and the four tags are new.** They come from the same post
    lookup the strip already made, now also asking for `is_flagged` and the
    post's Meta-category tags, so there are no extra requests.

### Fixed

- **The preview popover was cut off on the right on phones.** It is 440px
  wide, and on a screen narrower than 456px no position could fit it, so
  the fifth thumbnail column and the end of the activity strip ran off the
  edge. Its width now shrinks to the screen minus 8px margins and the
  content reflows.
- **The width was measured against an inflated screen width on mobile
  Chrome.** While the popover was momentarily wider than the screen, Chrome
  widened the layout to show it, and `innerWidth` then reported that wider
  value (436 on a 412px phone), so the popover stayed too wide. It now uses
  the layout viewport width (`documentElement.clientWidth`).
- **The popover ignored device rotation.** Rotating with it open kept the old
  size and position (portrait → cut off again, landscape → needlessly
  narrow) and left its caret pointing at the icon's old spot. It now
  re-fits on every resize while open.

### Internal

- `.claude/rules/api-endpoints.md` gains a **Search tag limit** section. It
  restores the Member 2-tag rule from the v8.0.3 design note (removed in
  `ec31b2c`): search metatags such as `user:` and `id:` are free, tag names
  count, Meta-category included. A Member-account search with four
  Meta-category tags confirmed it on 2026-10-30 (Search Error). The section
  also lists how each query fits the limit and the two pie-slice links
  (Gender, Translation "Untagged") that knowingly exceed it for Members.

---

## v9.11.1: "At a glance", the user summed up in two lines

### Added

- **An "At a glance" card at the top of the dashboard.** Two lines that sum
  up every synced upload, built only from data the dashboard already loads
  (no extra requests):
  - when they started and what they mainly upload, e.g. "Uploading since
    2021-03, mainly idolmaster (58%) and blue archive (25%), above all …"
    (shares of all uploads; each tag links to `user:<name> <tag>`, in
    Danbooru's copyright / character colours);
  - deleted, banned and pending uploads, each as a count with its share of
    all uploads and a link to that search, plus tagging health ("all tagged
    (avg 18 general tags)" or the uploads still essentially untagged);
  - the long-term arc: 30-day pace against the 12-month pace, the current
    upload streak, the busiest year and how the last 12 months compare, and
    whether recent uploads score below or above their usual median.

  Wording is coloured by tone: green for a clean record or a busier pace,
  amber and red for concerns. Deletion rates are graded against Danbooru's
  upload-limit break-even (10% / 23%), and "untagged" means ≤3 general tags
  more than 15 minutes after upload.

- **The same summary for the newest 200 uploads in the preview popover**
  (desktop hover and the mobile 📋 mini report). It compares the recent
  window with the user's record: recent vs lifetime deletion rate,
  deletions within the 3-day moderation period, uploads still left
  untagged, a drop in tags per upload, heavily downvoted uploads, and focus
  shifts ("lately shifted from A to B", "branching into C"). This view
  costs one `/posts.json` request, cached for the count-refresh period.

### Fixed

- **The upload card's play/pause button was invisible on dark themes.** It
  drew in the browser's default black.
- **The User History scrollbar never showed in Chrome.** The standard
  `scrollbar-width` property made Chrome ignore the custom always-visible
  scrollbar and fall back to macOS overlay scrollbars that only appear while
  scrolling. It now shows with a faint rail in light and dark themes.
- **Coloured words in the summary read at the same size.** Each theme's
  green / blue / amber / red now share one brightness; a dimmer colour next
  to a brighter one looked thinner and smaller, and the light theme's amber
  fell below the WCAG AA contrast minimum.

---

## v9.10.0: Full syncs that finish, a rate limiter that adapts, fewer requests

### Fixed

- **A full re-sync of a large account now finishes in one run.** Deleting
  local data and re-syncing a ~47k-post account stopped at around 42-44k
  every time: the dashboard opened behind a "Sync incomplete" toast, loaded
  its charts, and only then showed "Data Synchronization Required". A single
  HTTP 429 (rate limit) was enough, because the sync retried server errors
  only and gave up on the first 429. Rate limits, timeouts and dropped
  connections are now retried, up to five attempts per page, and each retry
  waits out the current rate-limit pause first.
- **A sync that stops short no longer shows 100 %.** While stats refreshed
  after an interrupted run, the header read "46,894 / 46,894 (100%)" in
  green. It now shows the posts actually saved, in red.
- **"Data Synchronization Required" appears straight away.** The check used
  to run only after all 14 dashboard loading steps; it now runs before them.
- **Failed lookups are no longer saved as real data.** A rate-limited
  request right after a sync could leave the rating pie with Explicit at 0,
  Recent Popular reading "No posts found", or a top character missing from
  the character pie, and that result was cached for the count-refresh
  period. Each count is now retried once. If one is still lost, the result
  is shown but not saved, the previous cached value is kept when there is
  one, and the next open tries again. The popular-post lookups also check
  the response status, so an error page is no longer read as "no posts".
- **Full reset clears the post-metadata flag too**, so it no longer vouches
  for data that was just deleted.
- **Tag pages could cache a wrong "top-level tag" answer for 180 days.** A
  rate-limited implication lookup whose error body was JSON parsed as "no
  implications", marking every candidate top-level. A failed lookup is now
  never cached.

### Performance

- **Requests adapt to Danbooru's rate limit instead of hitting it
  repeatedly.** Measured on mobile, Danbooru's 429s arrive as HTML with no
  wait hint, and after a fixed 5 s pause the whole queued backlog fired at
  once and drew the next 429 within seconds. Now:
  - after a pause, requests resume gently for 5 s (one at a time, two in
    flight at most);
  - a 429 while sending normally halves the request rate (down to 25 %); it
    climbs back after 20 s without a 429, but never above one step below the
    rate that drew the last 429, and that cap itself rises after 2 quiet
    minutes;
  - a 429 right after resuming means the pause was too short, so the next
    pause doubles (5 s, 10 s, 20 s, up to 2 min) and the rate is kept;
  - Danbooru's `X-Rate-Limit` header, or a `Retry-After`, is followed
    whenever a response carries one.

  Testing on a 46k-post account, a full re-sync plus the first dashboard
  load drew about 45 rate-limit hits with page retries alone, and 4 with
  this pacing; none of them lose data any more.

- **The related-tag pies make one lookup instead of 119.** Character,
  copyright and fav-copyright checked every candidate tag's implications
  with its own request on every refresh. They now share one batched, cached
  lookup with the tag pages: at most 4 requests on a cold cache, none once
  cached (180 days).
- **The first open after a reset loads less up front.** Copyright, Char and
  Fav_Copy still load with the dashboard. Gender, Boobs, Hair_L, Hair_C,
  Cmnt and Tran load when first opened (a brief "Loading...") if they have no
  cached data yet, so a tab nobody opens costs nothing.

### Changed

- **Sync progress turns amber while waiting on a rate limit.** The header
  status and the Resume Sync progress bar switch from red / green to amber
  during a rate-limit pause and back when requests resume, so a wait no
  longer looks like an error.

### Added

- **The diagnostic panel keeps a log.** With `#di_diag` in the URL, warnings
  and errors since page load (newest 500, plus the script's own info lines)
  appear in a new **Logs** section, refreshed whenever the panel opens and
  included in **Copy**. Sync problems can now be diagnosed on mobile, where
  there is no browser console. A **Refresh** button re-reads the database
  sections, which used to be a snapshot from page load.

### Internal

- The unit suite grew from 896 to 954 tests. Every new test for a fix was
  checked to fail against the pre-fix code.
- Top-level tag detection moved from the tag-page service into
  `core/top-level-tags.ts`, now shared by both apps; `utils.isTopLevelTag`
  is gone with its last caller.
- Count-based stats go through `countBatch()` + `cacheUnlessPartial()` in
  `AnalyticsDataManager`; new distributions should use the same path rather
  than calling `fetchRemoteCount` directly.
- New `CONFIG.MAX_BACKOFF_MS` (2 min) bounds any rate-limit pause.

---

## v9.9.2: Grass race on rapid metric/year switching (issue #4)

### Fixed

- **Switching contribution type or year mid-load no longer mislabels the
  graph.** Changing the metric (say, approvals → uploads) while the previous
  selection was still fetching let the slower fetch finish last and repaint
  the grass with its own data under the _new_ dropdown labels: an
  uploads-titled graph whose cells and tooltips held approvals counts
  (GitHub issue #4). Each view refresh now snapshots the selection it serves
  and carries a generation token; a run that resumes from a fetch to find a
  newer selection underway discards its result instead of painting it. The
  newest selection always wins, no matter how the fetches interleave, and a
  stale run can no longer clear the newer run's loading spinner out from
  under it.
- **The "activity doesn't fit the current thresholds" prompt no longer
  multiplies.** Every stacked refresh used to run its own post-render
  auto-tune check, so rapid switching stacked duplicate prompts. Only the
  current run reaches that step now.

### Internal

- The superseded fetch is deliberately _not_ aborted: its pages keep flowing
  into the IndexedDB cache, so returning to that metric/year later paints
  instantly. Regression coverage in `test/grass-app-supersede.test.ts`
  (3 cases: stale-run discard, no-switch happy path, last-selection-wins
  across rapid switches), verified to fail against the pre-fix code.

---

## v9.9.1: Windows dashboard stutter + a silently-disabled architecture rule

### Fixed

- **The dashboard no longer stutters and leaves trails on Windows.** The modal
  overlay and the modal window each ran a `backdrop-filter` blur (2px and
  10px) left over from when the overlay was translucent. The overlay has been
  opaque for a while now, so both blurs were compositing a flat colour into
  the same flat colour: no visual effect, full GPU cost. Everything inside
  them keeps the blurred region invalidating every frame: the 15s summary-card
  animation, the spinners, the preview skeleton pulses, the 500ms header
  refresh during a sync, and the scrolling report body. On Windows Chromium
  that surfaced as ghosting and general sluggishness; macOS and mobile
  composite differently and never showed it. Both blurs are gone, and because
  what sat behind them was a solid colour, nothing looks different.

### Internal

- **An architecture rule was passing on Windows without checking anything.**
  `test/architecture.test.ts` selected files with `rel.startsWith('apps/')`,
  but `path.relative` emits backslashes on Windows (`apps\foo.ts`), so the
  filter matched nothing, the loop body never ran, and zero violations read as
  a pass. The v9.9.0 rule that every `DataManager` under `apps/` must be
  constructed with the shared rate limiter was therefore unenforced on
  Windows: 0 files scanned instead of 12, 0 constructor sites checked instead
  of 4. Four other rules failed outright for the same reason. Paths now go
  through a `relFromSrc()` helper that normalises separators before any
  comparison, so all 13 rules run identically on both platforms.

---

## v9.9.0: Faster dashboard, month popover charts, and a hardening pass

### Performance

- **The report opens much faster after a sync.** The nine heavy tag
  distributions (character / copyright / hair colour / …) used to be
  force-refreshed on the blocking path before the dashboard could paint:
  hundreds of per-tag count queries the user had to sit through. They now
  paint from the previous sync's cache immediately and freshen in the
  background, lazily: only the pie tab on screen revalidates when the
  dashboard opens, and each of the other eight the first time it is switched
  to. On a large (~46k post) account the open dropped from roughly 30s to
  about 5s. Freshness is unchanged where it matters: post counts, sync
  stats, milestones and the rating/status splits are still refreshed before
  the dashboard paints.
- **Background refreshes land on the open dashboard.** While a tab's counts
  are being refreshed, a small "⟳ Updating…" pill sits in the pie header so a
  briefly-stale number reads as pending rather than final; when the fresh
  values arrive they are patched into the visible pie in place (proportions,
  counts and thumbnails) with no need to close and reopen the report.
- **Fewer repeated API calls.** One report click used to ask the server for
  the same total post count up to six times (each a separate ~half-second
  query); it is now fetched once per interaction. Refreshing a tag
  distribution also re-derived every thumbnail from scratch, around 30-50
  requests a sync, and now reuses the ones whose tag has not changed.
- **All dashboard traffic goes through the shared rate limiter.** Four code
  paths (the header status refresh, the random-post button, the milestone
  widget and the monthly chart) built private token buckets that ignored the
  multi-tab request split and kept firing while the shared limiter was
  backing off from a 429. They now reuse the app's manager, and an
  architecture test fails the build if a manager is ever constructed without
  the shared limiter under `src/apps/`.

### Added

- **A daily sparkline in the month popover.** Hovering a month label now
  shows the shape of that month beside its total: one bar per day, with the
  busiest day tinted darker so it matches the day named just below. Bars are
  scaled to the month's own peak, follow the active grass palette, and the
  in-progress month stops at today instead of trailing days that have not
  happened yet.
- **A year-trend line above it.** A second chart traces every month of the
  year, so the hovered month has context: where the year rose and fell, with
  a solid dot marking where you are. The dot takes the same green or red as
  the percentage next to it: up from last month is green, down is red, so
  the chart and the sentence always agree.
- **January now shows a month-over-month change.** It was the one month
  without one: its previous month lives in the year before, which the heatmap
  does not load. Hovering January now looks up just last December's total,
  from local data if that year is already synced, from a remembered value if
  it was resolved before, and only otherwise from the server (a single query
  for uploads). The popover opens immediately and the delta is patched in
  when it resolves, and only while January is still the month on screen, so
  a slow lookup can neither rewrite another month's popover nor hold open one
  that is already dismissing.

### Fixed

- **Tags with angle brackets no longer break the page.** Danbooru has real
  tags like `>_<` and `<o>_<o>`, and they were interpolated straight into the
  dashboard's markup: the top-post tag line, the tag-cloud tooltip, the
  created-tags table and the profile-name headers. All of them are escaped
  now, and wiki-page links encode the tag name (tags may contain `/`, as in
  `fate/grand_order`, which silently produced a broken link).
- **A failed sync no longer reports success.** When a page could not be
  fetched after its retries, the sync stopped quietly, stamped itself as
  complete and showed a green "Synced", so the report was built on partial
  data with no indication anything was missing, and because it looked
  complete, it was never resumed. Such a run now withholds the completion
  stamp and warns that it will resume the next time you open the report. A
  run that never started at all (another tab already syncing) stays quiet
  instead of claiming posts could not be fetched.
- **Posts deleted on Danbooru are cleared from the local copy.** Sync
  searches exclude deleted posts, so a post deleted since the last sync
  simply stopped appearing, and its stale local row lingered, taking a
  position number that a live post had since been given. That made milestone
  lookups ambiguous, inflated the local post count above the real one, and
  plotted a nonexistent post on the scatter chart. A clean sync now drops the
  rows the server no longer returns. (Accounts over 1200 posts only; smaller
  ones already rebuild from scratch.)
- **The report button no longer stays stuck on "ERR"** after a failed sync.
- **The upload count is read by label, not by table position.** It previously
  read a fixed row of the profile statistics table, so a layout change would
  silently substitute a different statistic, and an unparseable value produced
  `NaN`, which compared false against everything and re-triggered a sync on
  every single click.

### Internal

- The unit suite grew from 782 to 893 tests: new coverage for the Quick Sync
  path (including the wipe-before-refetch step the larger sync's bookkeeping
  depends on), the events the pie widget and the dashboard use to talk to
  each other, the date-range read behind January's month-over-month, the
  month popover's touch behaviour, and every theme's colour ramps rather
  than two of the twelve. Writing the event-contract tests is what surfaced
  the "Updating…" badge wiring bug fixed above them.
- Playwright e2e (7 visual baselines) is now an explicit pre-merge gate
  instead of an unwritten habit, and a config constant nothing read was
  removed along with the test that pinned it.

---

## v9.8.0: Grass month-label hover popover

### Added

- **Month statistics popover on the contribution graph.** Hovering (or tapping
  on touch) a month label in the grass heatmap opens a popover summarising that
  month for the currently-selected metric (uploads / approvals / notes):
  - **Total + month-over-month** delta in one headline (`▲/▼ %`, or `new` when
    the previous month had no activity).
  - **Active-day ratio** (active days / calendar days, with a mini bar).
  - **Busiest day** (+ count) and **daily average** (calendar-day basis; the
    in-progress month divides by days elapsed).

  Computed entirely from the year's in-memory daily data: no extra API/DB
  calls. January omits the MoM delta (its previous month is last December,
  outside the loaded year); empty months collapse to a "no activity" line.
  Theming follows the grass palette in both light and dark.

### Changed

- **Mobile mini-report button (📋) resized and relocated.** It now matches the
  sync-settings gear (⚙️) and sits directly after it in the header status row,
  rather than as a large icon beside the analytics entry (📊).

### Fixed

- **Grass interactions survive a theme change.** Switching grass theme
  destroys and re-paints the heatmap SVG; the cell tooltips/clicks, legend
  swatches, and the new month-label popover are now re-attached afterwards
  instead of going inert until the next full re-render. The theme-change
  listener is also de-duplicated so it no longer accumulates per render.
- **Removed redundant top-score API calls on every sync.** A leftover
  `getTopScorePost` (uncached, its result discarded) fired two API requests
  per sync for nothing.

---

## v9.7.2: Partial-sync staleness fixes

### Fixed

- **Recent / Most Popular posts now refresh on partial (incremental) sync.**
  These API-driven widgets (`order:score`, `age:<1w`) were only re-fetched
  during a full sync, so large users' incremental re-syncs left the cached
  values stale: the post-sync dashboard render served pre-sync data and only
  caught up one open later via SWR revalidate. `refreshAllStats` now refreshes
  them (and the top-score posts) on every sync.
- **Milestones widget no longer freezes at the first-render post count.** The
  widget reads milestones with the default `auto` step, whose cache was never
  warmed by any sync (only `step=1000` was) and had no TTL, so the list stuck
  at whatever count the dashboard first saw while the live progress bar kept
  advancing, corrupting the "% to next milestone" figure. The cache is now
  count-stamped via a sidecar key and invalidated whenever the post count
  changes; the entries payload stays a plain array so the history-chart star
  overlay is unaffected.

### Changed

- **Full-refresh hint relaxed from 7 days to 30 days**
  (`CONFIG.FULL_REFRESH_HINT_DAYS`). Now that partial syncs keep counts,
  popular posts, and milestones fresh, the "full data refresh recommended"
  nudge above the reset button only needs to cover slow older-post metadata
  drift (score / rating / deleted), a low-urgency, roughly-monthly cadence.

---

## v9.7.1: Mintag / abandoned upload detection + colour legend

### Added

- **Mintag detection.** A recent upload whose uploader added **≤ 10 tags** (the
  count of tags _that user_ added in the post's first version, read from
  `post_versions` `added_tags`, not the post's current total, which others
  inflate) now gets an **orange** label. Replaces the old
  `tag_count_general ≤ 5` heuristic, which wrongly counted everyone's tags.
- **Abandoned detection.** A mintagged upload whose **v2 lands ≥ 15 minutes
  after v1** is re-coloured **red**: the uploader left the post under-tagged
  rather than racing a competing tagger (a v2 within 15 min is treated as a
  tagging race and stays orange). Resolved in a non-blocking background pass
  after the grid renders, guarded against stale popover generations.
- **Colour legend.** A `?` help icon next to the "RECENT UPLOADS" header opens
  a legend (hover on desktop, tap on touch) explaining every border status and
  the orange/red label colours.

### Changed

- **Suspicious-upload label is now score-only** (`score ≤ -3`). The general-tag
  side of the old heuristic moved to the dedicated mintag label above, so the
  red "suspicious" label no longer fires on merely sparse tagging.

---

## v9.7.0: Dashboard preview popover + created-tags sort headers

### Added

- **Dashboard preview popover.** Hovering the analytics icon (or clicking it,
  for users with ≤30 uploads) now opens a two-section preview instead of a
  plain tooltip. **Section A, Recent uploads:** a grid of the user's newest
  uploads with status borders, a red label on suspicious uploads
  (`score ≤ -3` or `≤ 5` general tags), and a top-right NSFW blur toggle that
  reuses the unified NSFW flag. **Section B, Activity:** a colour-coded strip
  of the most-recent ~200 activities across 11 feed types (uploads, tag edits,
  notes, wiki, artist, commentary, pools, forum, approvals, comments, appeals)
  with a legend.
- **Suspicious-activity detection.** Deleted/banned or heavily-downvoted
  uploads and downvoted comments are re-typed into a separate `suspicious`
  category (near-black + red border). Clicking the **Suspicious** legend item
  opens the _exact_ flagged posts via `/posts?tags=id:… status:any`.
- **Legend index links.** Each legend item opens that activity type's Danbooru
  index page with `&limit=200` (the whole analysed window on one page) and an
  `#anchor` that scrolls to the oldest in-window row.
- **Mobile/touch tier.** A dedicated mini-report button (touch only), unified
  loading (one spinner → both sections render together), and two-step-tap
  legends. The popover also follows the dashboard's dark theme.

### Changed

- **Created-tags sort headers.** The Posts/Name/Date segmented control in the
  "Tags created by" table is replaced by per-column sort arrows. Each sortable
  column (Tag Name / Posts / Date) shows a single ▲/▼ arrow that stays hidden
  until you hover the header, except the active sort's arrow, which stays lit
  so the current sort is always visible. The whole header is the click target;
  clicking the active column flips its direction. The Status column is not
  sortable.

---

## v9.6.3: Translation pie tab + Save/Cancel popover + dark-mode rank bar

### Added

- **TagAnalytics: Translation pie tab.** Mirrors the UserAnalytics
  Translated / Requested / Untagged split for tag-side distribution.
  Untagged is computed via the same 6-query inclusion-exclusion
  formula (`max(0, t − a − b − c + ab + ac)`) so every subquery stays
  at ≤2 real tags and Member(Blue) accounts work without paying for
  a Gold-tier search. `buildUntaggedTranslationQueries` was
  generalized to take a prefix so both user-side (`user:X`) and
  tag-side (`{tagName}`) reuse the same helper.

### Changed

- **TagAnalytics pie tabs split into two rows.** Top row: Copy /
  Char / Status / Rating. Bottom row: Commentary / Translation.
  Copyright / Character labels are shortened to fit four tabs on one
  line at typical modal widths; full names restored on hover via the
  `title` attribute. Commentary / Translation now render
  unconditionally (the legacy commentary-only conditional masked
  the tab whenever cache was missing the field; fresh syncs always
  populate both, and old caches expire within 24h).
- **Settings popovers (UserAnalytics sync settings + TagAnalytics
  settings) commit on Save instead of per-field.** Each popover now
  buffers all edits (Partial Sync Threshold, Count Refresh,
  Dashboard Theme, plus Retention / Sync Threshold on the tag side)
  behind a single `[Cancel] [Save]` action row at the bottom. Save
  starts disabled until something is dirty; Cancel or outside-click
  discards every pending edit (including the theme preview).
  Replaces the per-field ✅ Save buttons that previously committed
  threshold / count fields immediately while the theme select
  applied on change, which made cancellation impossible after
  touching the theme.

### Fixed

- **TagAnalytics ranking row % bar was invisible in dark mode.** The
  per-row gradient fill was a hard-coded `rgba(0,0,0,0.06)` overlay,
  fine as a soft tint on the white card, nearly black-on-black on the
  dark card so the user's share of total uploads couldn't be read at
  a glance. Lifted to `--di-ranking-row-fill` so the dark palette
  swaps in a white wash (`rgba(255,255,255,0.09)`); light mode keeps
  the original via CSS fallback.

---

## v9.6.2: Dynamic candidate pool + count rerank + char filter unification

### Fixed

- **Char / Copy / Fav legend: hovering the Others row left the previous
  row's sub-chart frozen on screen and its tooltip open.** Others was
  excluded from the legend-row attribute (`data-di-subtag-idx`) so the
  post-render wire-up skipped it entirely: the legend container's
  mouseleave never fires while the cursor is still inside the legend
  rectangle, and Others had no own handler to drive an explicit exit.
  Others now carries the attribute and the wire-up routes it to an
  exit-only handler: chart-mode exits back to the main pie and the
  sub-tag tooltip hides immediately on enter.
- **Character / Copyright / Fav-copyright pie tabs were selecting TOP10
  using `/related_tag.json`'s `frequency`, which is estimated from at
  most 5,000 md5-ordered posts.** Close-frequency pairs (madoka/sensei,
  shiny/cinderella) could swap, and large dispersed-character uploaders
  could lose true top-10 tags beyond the 11+ candidate window entirely
  (Unbreakable-class catalogues at 276k posts). Accurate per-tag count
  was fetched _after_ the cut so it only fixed the displayed value, not
  the selection.

  Selection now widens the candidate pool dynamically by total post
  count: 10–80 candidates for character (cap 80), 10–40 for copyright /
  fav-copyright (cap 40). All candidates get accurate
  `/counts/posts.json` counts, then are reranked by count desc →
  frequency desc → tagName asc and truncated to 10. Count-fetch
  concurrency raised from 3 to 6 to absorb the wider pool while staying
  under the rate limiter's 8-slot ceiling.

### Changed

- **Character pie now applies the same `isTopLevelTag` filter** as
  Copyright and Fav-copyright. Costume / ascension variants
  (e.g. `abigail_williams_(first_ascension)_(fate)`) no longer appear in
  TOP10 alongside their base character; they show up via the v9.6.0
  sub-tag breakdown tooltip on the base entry. Resolves the
  double-counting that put variant and base side-by-side in the
  character pie for Fate / Hololive / Blue Archive-heavy uploaders.
- **Char / Copy / Fav pie slice area + legend percentages now ride on
  the accurate `/counts/posts.json` value**, matching every other pie
  tab (rating / status / hair / gender / etc. were already count-based).
  The legacy slice-from-frequency render was inconsistent with the
  count number shown next to the same row, e.g. `sensei: 1,353` with a
  3.0% slice computed from a different, sample-estimated frequency.
  Others slice is now `max(0, N − Σ top10.count)` (clamped at 0 because
  one post can carry multiple character/copyright tags); the Fav tab
  spends one extra `/counts/posts.json?tags=fav:NAME` to use the real
  fav-set size as its base instead of the owner's upload count.

---

## v9.6.1: Sub-tag tooltip mobile placement fix

### Fixed

- **Sub-tag breakdown tooltip mobile placement.** On touch devices the
  tooltip was anchored to the right edge of the legend row, which spilled
  past the viewport edge, and because mobile disables horizontal
  scrolling, the spilled portion was unreachable (e.g. `idolmaster`
  truncated to `idolm…`). The touch branch now centres the tooltip
  horizontally in the viewport and places it directly below the selected
  row. Desktop placement (right-edge with vertical clamp) is unchanged.

---

## v9.6.0: Counts refresh, loading progress, tag cloud signatures, widget gating

This release bundles the v9.6 feature cycle: live count refresh with
TTL-tunable freshness, real-time loading progress for both analytics
apps, a more distinctive Tag Cloud General tab, and upload-count gating
for widgets that need a minimum amount of data to be meaningful.

### Added

- **Tag Cloud signature filter** (General tab). The General tab used to
  surface the same set of globally-common tags for every user (`1boy`,
  `simple_background`, `long_sleeves`, `shirt` …) because Cosine-ordered
  selection alone doesn't fully suppress high-volume globals. The cloud
  now drops the 50 most-frequent General tags site-wide, _except_ tags
  that the user uses at a notably above-average rate (Lift ≥ 2.0 vs the
  global rate, with a small-sample floor of 3 uses). Result: each user's
  Tag Cloud highlights tags that are actually characteristic of their
  work. Two new globally-shared 24h-cached lookups
  (`/counts/posts.json?tags=status:any` for the global total,
  `/related_tag.json?...&search[query]=status:any&limit=50` for the top 50) are added in [src/core/global-tag-stats.ts](src/core/global-tag-stats.ts);
  the per-user `/related_tag.json` call now requests `limit=50` for
  General to keep enough headroom after filtering.
- **Sub-tag breakdown tooltip + sub-chart mode on Copy / Fav_Copy / Char
  pie legend.** Hovering (desktop) or tapping (mobile) a top-level
  copyright or character row in the pie chart legend now opens a
  tooltip showing how the user's posts distribute across the parent's
  sub-tags, _and simultaneously swaps the pie chart itself_ to that
  parent's sub-tag breakdown. For example, hovering `idolmaster` reveals
  the per-franchise tooltip rows (`deremas 60%`, `milimas 30%`, `Others
10%`) while the pie redraws to match. Each tooltip row is a link to
  `/posts?tags=user:NAME+sub_tag` in a new tab; hovering a tooltip row
  on desktop also highlights the corresponding slice in the live chart.
  Notable details:
  - The sub-chart's `Others` slice merges two distinct sources: the
    long tail trimmed at the 95% cumulative threshold, plus
    "post-coverage Others" (`parent.count − Σ sub.count`) so the chart
    matches the user's mental model of `top-N + Others`.
  - Parents without sub-tags still drill in: the chart becomes a
    single-slice view of the parent itself when the legend row is
    hovered.
  - Sub-chart counts use `/counts/posts.json` directly (e.g.
    `user:NAME fate/grand_order`) rather than `related_tag` frequencies
    so tooltip + chart percentages match exactly.
  - Sub-tag candidates are batched through `/tag_implications.json`
    with the `consequent_name_comma` filter and cached for 180 days
    under a new `consequent:` key prefix on the existing
    `tag_implications_cache` table: zero per-tag API calls on hover.
  - The legend rectangle (not individual rows) is the boundary for
    sub-chart mode: the cursor can slide between rows or onto the
    body-attached tooltip without flickering back to the main pie.
  - Chart transitions use a sequential fade (chartWrapper fades out,
    data swaps while invisible, fades back in), which matches the
    tag-cloud tab-switch crossfade pattern without the snapshot-overlay
    alignment issues that an earlier symmetric crossfade exposed.
  - The d3 join's update branch resets opacity + filter so the shared
    `Others` slice can't carry stale state from an in-flight
    highlight transition or a leftover `drop-shadow` on main-pie
    return.
  - The legend container's mouseenter/leave listeners are de-duped via
    a `WeakMap` registry so tab switches (which reuse the same
    `legendDiv` element) don't accumulate stale `scheduleExit` timers
    across renders.
- **Widget upload-count gating** for two widgets where small data shows
  noise instead of patterns:
  - Tag Cloud unlocks at 100 uploads
  - Score Distribution (scatter plot) unlocks at 300 uploads

  Below the threshold, a reusable
  [`renderWidgetLockedPlaceholder`](src/ui/widget-locked-placeholder.ts)
  shows a progress bar (`current / required`) and a short explanation
  in place of the widget. The data-layer fetch is skipped entirely when
  gated: small users save one tag-cloud round trip plus the scatter
  data preparation per dashboard open.

- **Real-time loading progress** for both analytics apps. The spinner
  now shows the live phase counter ("Loading dashboard · N/14") plus a
  rotating substatus that reflects what the data layer is actually
  doing (e.g. "Loading character distribution…", per-tag count fetch
  progress). Replaces the static "Analyzing contributions" text.
- **Count cache freshness window** (configurable). 11 count-driven
  distributions plus Created Tags now honour a TTL (default 10 minutes,
  user-settable from the analytics settings popovers). Previously the
  piestats cache was "trust until reset": distributions could go
  arbitrarily stale between syncs.

### Fixed

- **Top-level tag detection now ignores deleted/declined/retired
  implications.** `/tag_implications.json` queries previously omitted
  `search[status]=active`, so historic implications counted toward
  sub-tag judgement. Users with copyrights that _used to_ imply a
  parent tag (e.g. `ninjago → the_lego_group`, now status=deleted)
  were incorrectly excluded from the copyright pie. Cache records are
  invalidated via an embedded schema version
  (`IMPLICATIONS_CACHE_SCHEMA_VERSION = 2`) so pre-v9.6 entries are
  refetched automatically.
- **Random / Recent / Most Popular post cards now filter to
  `status:active`.** Without this, the Random Post pick could land on
  a banned or deleted post and render as a blank thumbnail card
  (reported by user). The same filter is applied to Top Posts (per
  rating) and Recent Popular Posts so a banned high-score post no
  longer occupies the top slot of either widget.
- **Tag Cloud cache now honours TTL + sync invalidation.** The
  `tag_cloud_*` piestats records were previously trust-until-reset,
  so users who had cached results from before v9.6.0 kept seeing
  pre-Lift-filter clouds (with `1girl`, `1boy`, etc.) indefinitely.
  Cache reads now apply the same TTL as the count distributions
  (default 10 min), and `refreshAllStats` force-refreshes all four
  category tabs on partial / full sync, matching the staleness
  contract documented elsewhere in v9.6.0.

### Changed

- **Scatter Plot Score-tab grid density** is now adaptive. The Y-axis
  step size picks the nicest round value (multiples of 1, 2, 2.5, 5,
  10 × 10^N) closest to `maxVal / 6`, so users with a small score
  range and users with a large score range both see ~6 grid sections
  at consistent density. Previously the step was hard-tiered (50, 100,
  500), which gave only 3 sections to typical-range users.
- **Status/Rating SWR revalidate now honours the count-cache TTL.**
  Previously, opening the dashboard fired two background API calls
  (status + rating distribution) on every open, regardless of cache
  age or whether the user had uploaded anything. The SWR helper now
  takes an optional `maxAgeMs` and skips the background revalidate
  when the cache is younger than the TTL, matching the 9 other
  count-driven distributions and the user's "Count Refresh (min)"
  setting. Partial-sync trigger still refreshes everything as before
  (via `refreshAllStats`), so a delta past the Partial Sync Threshold
  still forces fresh counts even within the TTL window.

### Changed

- `RateLimitedFetch` concurrency bumped 6 → 8 and rps 6 → 9 to absorb
  the new TTL-driven refresh fan-out without inflating wall-clock load
  time. Stays under the Danbooru 10 req/s server cap.

### Internals

- `src/core/data-manager.ts:getStats` gains an optional `maxAgeMs` arg
  for the count-cache TTL path. Legacy callers (no arg) keep the
  trust-until-reset semantics.
- `src/apps/tag-analytics-app.ts` overlay refresh: a new
  schema-additive `countsUpdatedAt` field separates count-overlay
  freshness from the 24h report cache.

---

## v9.5.4: Auto-tune preview anchors + Notes click target

### Changed

- **Threshold auto-tune preview modal** now annotates each row with the
  source of its proposed value: `Level 1 (≥1)` for the fixed L1 cutoff,
  `Level 2 (P40)` / `Level 3 (P70)` / `Level 4 (P90)` for the percentile-
  driven levels. A small footer beneath the table explains the notation
  ("Px = x-th percentile of active-day counts."). Helps when manually
  editing thresholds in the popover afterward: the user can see whether
  the proposed value came from a near-the-middle (P40) or far-tail (P90)
  percentile of their own activity. UI-only; tuning math
  ([src/core/threshold-tuner.ts](src/core/threshold-tuner.ts)) is
  unchanged.

### Fixed

- **Notes-metric grass-cell click** now navigates to `/note_versions`
  filtered by updater + created_at, showing the actual note edits the
  user made on that day. Previously the click target was
  `/posts?tags=noteupdater:USER+date:DATE`, the intersection of
  "posts whose notes user X has ever edited" with "posts uploaded on
  date Y", which excluded most edit days, because users typically
  translate _older_ posts on a given day. The new URL mirrors the
  `/note_versions.json` fetch already used by `getMetricData` in
  [src/core/data-manager.ts](src/core/data-manager.ts) (`search[updater_id]`
  - `created_at`), so the page contents match the tooltip count
    one-to-one.

---

## v9.5.3: Approvals year dropdown for users with later promotions

### Fixed

- **Approvals year selector** now correctly shows the year a user first
  became an Approver, even after they've been promoted further (e.g.
  Approver → Moderator). Previously,
  `DataManager.fetchPromotionDate` queried
  `/user_feedbacks.json?search[body_matches]=to+Approver&limit=1`
  without an order parameter, which returns newest-first. For a user
  whose most recent feedback is "promoted to a Moderator level account
  from Approver", the body still tokenises as `to` + `Approver`, so the
  query matched and returned that 2026 entry, hiding 2025 from the
  Approvals dropdown despite real approval activity from late 2025.
  Fix fetches `limit=20` and picks the oldest entry by `created_at`
  client-side, which is unambiguously the first promotion to Approver.

---

## v9.5.2: Legend tap targets on mobile

### Fixed

- **Grass legend swatches now respond reliably to taps on mobile.**
  The five Less/More color swatches at the bottom-right of the grass
  graph only had `mouseover` / `mouseout` handlers: on touch devices
  the synthetic mouse events fired unreliably, and `mouseout` from
  the next tap collapsed the tooltip immediately after it appeared.
  Mirrored the v9.4.8 hourly-grid / v9.5.1 cell pattern: on
  `isTouchDevice()` build a `createTwoStepTap` controller with
  `navigateOnSameTap: false`, attach `TapTracker`-gated
  `touchstart` / `touchmove` / `touchend` per swatch with an
  `AbortController`-grouped signal so re-renders don't stack
  listeners, and position the tooltip above the swatch via the
  existing `positionTooltipAboveCell` helper. Hit area expanded to
  ~24×24 px (`padding: 7px; box-sizing: content-box;`); the visible
  10×10 swatch is unchanged. Desktop hover behavior is untouched.

---

## v9.5.1 (hotfixes): mobile approval tooltip + post-paint handler race

### Fixed

- **Mobile approvals tooltip tap now opens the post-list popover.** The
  desktop click handler on a grass cell special-cased the `approvals`
  metric to open `showApprovalsDetail` (paginated list of post IDs
  approved that day), but the mobile two-step-tap path only routed
  through `getUrl()`, which returns `'#'` for approvals, so the
  tooltip tap closed silently with no popover. The mobile path now
  mirrors the desktop branch, synthesizing `pageX` / `pageY` from the
  tooltip's bounding rect so the popover positions next to the
  tooltip the user just tapped (`graph-renderer.ts:onSecondTap`).
- **Cells and legend swatches stay clickable after a threshold edit
  / auto-tune Apply / Undo.** v9.5.0's `applyAndOfferUndo` flow can
  re-render the grass while the settings popover is still open, and
  fast Apply→Undo (or rapid threshold edits) can fire a second
  `renderGraph` before the prior render's 300ms post-paint
  `setTimeout` resolves. The stale timeout then ran
  `d3.selectAll('#cal-heatmap-scroll rect')` against an
  already-destroyed selection, leaving the freshly-painted cells
  (and the legend tooltip handlers, since the legend divs survive
  CalHeatmap.destroy() and a stale timeout would last-write-wins
  overwrite them with stale closures) without working click /
  mouseover handlers. Tracked the pending id on the renderer
  instance and clear it both at `renderGraph` entry and on each
  reschedule, so only the latest render's handler-attachment pass
  ever runs.

---

## v9.5.0: Threshold auto-tune (per-profile)

The grass-graph thresholds (Level 1–4) can now be auto-tuned from the
viewed profile's recent 180 days of activity, with results stored as a
**per-profile override** so that tuning one profile never breaks the
visualization on another. The popover gets an auto-tune button, and the
graph proactively suggests tuning via a toast when the active-day
distribution looks saturated. No schema changes.

### Added

- **Auto-tune button in settings popover** (Set thresholds header,
  sparkles icon). One click, single metric (whichever is selected in
  the dropdown), reads the last 180 days of active-day counts
  (`count > 0`) from IndexedDB, and computes thresholds as `L1=1`
  (fixed) plus P40/P70/P90 of the sample with strict-increasing
  correction. The user previews the proposed values vs. the current
  ones in a modal before applying. Closing the modal (Cancel, ESC, or
  backdrop click) now keeps the underlying settings popover open:
  modal click events are scoped so they don't trigger the popover's
  click-outside dismissal. Backed by
  [src/core/threshold-tuner.ts](src/core/threshold-tuner.ts) + 23
  unit tests.
- **Auto-tune suggestion toast** after each grass render. Triggers only
  when ≥90% of active days fall into the L1 or L4 bucket _and_ a
  simulation shows that proposed thresholds would reduce max-bucket
  concentration by ≥20 percentage points. Skips when the profile
  already has an override or was dismissed in the current session.
  Inline `[Apply] [Dismiss]` buttons on the toast (new
  `actions?: ToastAction[]` option on `showToast`).
- **Per-profile threshold storage**: new optional
  `SettingsData.perProfileThresholds: Record<userId, Partial<ThresholdMap>>`
  with `getThresholdsForView(userId, metric)` taking precedence over the
  global default at render time. Manual input edits in the popover stay
  global (user's "baseline preference"); auto-tune and the suggestion
  toast write per-profile.

### Changed

- `graph-renderer.ts` rendering paths now resolve thresholds via
  `getThresholdsForView` (cell paint + legend tooltip) so per-profile
  overrides actually take effect.
- Settings popover threshold inputs are now WYSIWYG: they read the
  active layer (`getThresholdsForView`) and write back to whichever
  layer is active (`setProfileThresholds` if the current profile has
  an override for that metric, else `setThresholds`). Validation runs
  against the active layer. Auto-tune `Apply` re-renders the inputs
  immediately so they reflect the just-saved per-profile values
  instead of the previous global ones.
- `ThresholdMap` is now a 4-tuple type (`Threshold4 = [number, number,
number, number]`) instead of `number[]`, locking the length-4
  invariant at compile time across `computeAutoThresholds`,
  `simulateDistribution`, `wouldTuningImprove`, `detectSaturation`,
  and the popover/modal APIs. `getThresholds` and
  `getThresholdsForView` now also runtime-validate stored entries
  (`isThreshold4` guard: must be Array, length 4, all numbers) so
  hand-edited or corrupt localStorage entries can't leak undefined
  values into the cell-paint code at `t[3]`.
- **Auto-tune scheduler**: opt-in cadence-based sweep that runs on each
  profile visit and proposes refreshing per-profile thresholds when a new
  period boundary has passed. New checkbox + dropdown row in the settings
  popover ("Auto-tune every Month / Quarter / Half year / Year"). Default
  is disabled with `Half year` selected. Boundaries are always the 1st of
  the relevant period (no day picker). When triggered, a single prompt
  toast lists the candidate metrics for the current profile (e.g.
  `Scheduled auto-tune ready: Uploads, Approvals. [Apply] [Dismiss]`);
  Apply tunes them in one batch and surfaces a combined Undo, Dismiss
  marks the period as handled so it won't re-prompt until the next
  boundary. Backed by `mostRecentBoundary` in `threshold-tuner.ts` (8
  unit tests covering every interval) and per-(profile, metric) tune
  timestamps stored under `SettingsData.perProfileTuneTimes` (8 unit
  tests). Scheduler runs _before_ the saturation prompt and short-circuits
  it on the same render so the user is never double-prompted.
- Auto-tune `Apply` (both the manual modal and the auto-detect toast)
  now triggers the graph re-render _immediately_ and keeps the settings
  popover open. The follow-up success toast carries an `Undo` action
  (8s window) that restores the prior state: either the previous
  per-profile override (via `setProfileThresholds`) or the bare global
  fallback (via the new `clearProfileThreshold` helper, which also
  drops empty per-profile entries). Undo additionally calls
  `dismissSuggestion` so the auto-detect toast won't immediately
  re-prompt the user who just walked it back.
- Threshold preview modal redesign: per-level Before/After grid with
  swatch + arrow (↑ ↓ =) per row, monospace tabular numerals, and the
  modal now picks up the active grass theme's light/dark palette via
  `applyPopoverPalette` (previously stayed white on dark themes).
- Settings popover now refreshes its threshold inputs every time it is
  opened (`createSettingsPopover` exposes a new `refresh(metric?)`
  method, called from the gear button's open path with the current
  main metric). This (a) surfaces the toast-driven Apply path's
  per-profile changes (previously the popover element was constructed
  once and its inputs only updated on modeSelect change, so a
  per-profile write that happened while the popover was closed stayed
  invisible until the user manually toggled the dropdown) and (b)
  aligns the popover's metric dropdown with whatever the user is
  actually viewing in the main grass each time the popover opens
  (previously frozen at first-render metric).

### Polish (added during the same release window)

- **Settings popover layout reshuffle**: the Snap-to-edge row moved from
  the bottom of the threshold section up between the theme grid and the
  "Set thresholds" header, with a horizontal divider above the threshold
  section (mirroring the existing Cache Info divider). All
  threshold-related controls (mode dropdown, Level 1–4 inputs,
  auto-tune scheduler) are now visually grouped.
- **Help (?) icon on the schedule row**: hover on desktop, tap on mobile,
  keyboard-accessible (Enter / Space / Esc), themed via
  `applyPopoverPalette` so light/dark grass themes carry through. Custom
  tooltip (not native `title`) so it works on touch devices. Lists what
  each interval boundary maps to (e.g. _Half year · 1st of Jan / Jul_).
- **`ToastOptions.onClose`**: fires when the user closes a toast via the
  × button or the auto-dismiss timer, NOT when an action button is
  clicked (a `actionTriggered` flag short-circuits). The auto-tune
  suggestion and scheduler prompts both wire `onClose` to
  `dismissSuggestion(userId)` so X'ing out either flavor session-dismisses
  both; refresh restores them. Keeps "X = silence me for now" distinct
  from `Dismiss` (which marks the period itself as handled in the
  scheduler case).
- **Manual auto-tune button now skips the modal when proposed values
  match the active thresholds**: applying would be a no-op, so the
  button just shows an info toast (`<Metric> thresholds already match
the recent activity: nothing to change`) and returns.
- **Schedule row alignment fix**: removed the `popover-select` class from
  the schedule dropdown: it forces `width:100%` and a bottom margin
  which broke the inline flex layout. Replaced with explicit inline
  styles matching the surrounding 11px text height.
- **Apply button hover regression**: Danbooru's global
  `button:hover { background: white }` was outranking the modal's
  primary-button background, painting white text on white background
  on hover. Restated `background` / `color` / `border-color` on
  `:hover` / `:focus` / `:active` with `!important` so host stylesheets
  can't repaint our buttons mid-interaction. Cancel button protected
  the same way.
- **Modal click-isolation**: clicking Cancel / backdrop in the auto-tune
  preview modal also dismissed the underlying settings popover because
  the click bubbled to document, where the popover's "click outside"
  handler caught it. Modal backdrop and card now `e.stopPropagation()`.

### Migration

- Existing users get an empty `perProfileThresholds` object on next
  load (deep-merge in `SettingsManager.load`). The new
  `autoTuneSchedule` and `perProfileTuneTimes` fields also start empty.
  No action needed.
- No IndexedDB schema change; current schema v12.

---

## v9.4.8 (hotfix): Hourly Distribution tooltips on mobile

The Hourly Distribution panel in the GrassApp summary widget had two
mobile-only failures: the tooltip often didn't appear when a cell was
tapped, and once it did appear, tapping a different cell wouldn't
update or dismiss it. No schema changes.

### Fix

- **Hourly cells now drive their tooltip from real touch events**: the
  per-cell handlers in `updateSummaryGrid` were `onmouseenter` /
  `onmouseleave` only, which on iOS Safari + Chrome Android rely on
  synthetic mouse events fired after a tap. Those fire unreliably and
  often leave the cell stuck in a hover state, so subsequent taps on
  other cells were ignored. Mirrored the pattern already used by the
  CalHeatmap year grid: branch on `isTouchDevice()`, attach
  `touchstart` / `touchmove` / `touchend` via a per-cell `TapTracker`
  (15 px / 600 ms tap budget; drags still scroll), and route
  recognised taps through a `createTwoStepTap` controller. The
  controller manages the active-cell state and handles outside-tap
  dismiss (document-level `touchstart` / `click`), so tapping another
  cell moves the tooltip and tapping anywhere off the grid hides it.
  Desktop hover behaviour is unchanged.
- **Tooltip no longer clips above the viewport top**: extracted a
  `positionTooltipAboveCell` helper that flips the tooltip below the
  cell when there isn't room above, and clamps it horizontally inside
  the viewport. Used by both the touch and desktop paths so the AM-row
  cells (which sit near the top of the panel) render their tooltip
  correctly when the panel is at the top of the page.

---

## v9.4.7 (hotfix): Milestones expanded-state cut-off

Follow-up to v9.4.6. The collapsed-state cut-off was fixed in v9.4.6, but
users with many milestones (~20+ rows on mobile's 2-column layout) were
still seeing the last row sliced in half once they clicked "Show More".

### Fix

- **Expanded milestone grid now sizes to actual content height**: the
  expanded-state `max-height` was hardcoded to `2000px`, which on mobile
  fits ~19 rows of ~100px cards before clipping the next row mid-card,
  so a user with 38+ milestones (~20 rows) lost the last row right above
  the "Monthly Activity" heading. The two `'2000px'` assignments in
  `renderMilestonesWidget` (initial render when already expanded, and
  inside the Show More click handler) now use
  `milestoneContainer.scrollHeight + 'px'` instead, so the container
  expands to exactly fit whatever the current milestone step (1k, 2.5k,
  5k, repdigit, …) produces. The existing `transition: max-height 0.3s
ease` animates smoothly from collapsed (90px mobile / 110px desktop)
  to the computed scrollHeight.

---

## v9.4.6 (hotfix): User Analytics milestones display on mobile

Two small but visible regressions in the User Analytics milestones widget
on mobile. No schema changes.

### Fixes

- **NSFW milestone cards no longer collapse into a 45×45 box**: the mobile
  CSS rule that resized the thumbnail wrapper (`#analytics-milestone-container > a > div:last-child`)
  fell through to the text div whenever the thumbnail was omitted (NSFW
  filter off + NSFW post), squeezing the card so the date wrapped onto two
  lines and "Score:" was clipped. Scoped the rule to
  `:last-child:not(:first-child)` so it only matches when an actual
  sibling thumbnail exists.
- **Collapsed milestone grid no longer cuts cards mid-row on mobile**: the
  inline `max-height:110px` showed one full row plus ~25–30px of the next
  row on mobile (cards are ~75–80px tall with the smaller padding/thumb),
  so the next row's cards were sliced in half right above "Monthly
  Activity". Moved collapse height onto a `.di-milestone-collapsed` class
  and overrode it to `90px` inside the `(max-width: 768px)` block; the
  Show More / Show Less toggle now flips the class alongside the existing
  inline max-height.

---

## v9.4.5: Pie chart UX overhaul + dashboard isolation

Mobile-focused polish pass on the User Analytics pie-chart widget plus
three security/correctness fixes surfaced by code review, and a
dashboard-isolation pass so the modal fully covers the underlying
Danbooru profile page when open. The pie chart's mobile interaction model
has been rebuilt around explicit tap detection, far-side tooltip
placement, and a tag-cloud-style crossfade between tabs. No schema
changes.

### Security

- **Pie tooltip / legend XSS hardening**: every interpolation site that
  fed `tooltip.html(...)` or `legendDiv.innerHTML` (slice label, color,
  thumbnail URL) now goes through `escapeHtml` / a `safeColor` whitelist
  (`/^#[0-9a-fA-F]{3,8}$/`) / `safeThumbUrl` (donmai.us host whitelist).
  Test coverage in `test/pie-escape.test.ts` (17 cases). Closes a
  long-standing path where a malicious tag label or `details.thumb`
  (merged via the async `DanbooruInsights:DataUpdated` event) could
  break out of an attribute and execute on the Danbooru origin.

### Correctness

- **Pie percentages now sum to exactly 100%**: independent rounding per
  slice could yield 33+33+33=99 or 16.67×6=102. New `computePercentages`
  (largest-remainder method) is called once after `processedData` and
  the resulting `pctByLabel` is shared by tooltip + legend so the two
  displays also agree on precision. Test coverage in
  `test/pie-percentages.test.ts`.
- **`PieSlice.details` is now a discriminated union**: the previous
  `details: any` (with an `eslint-disable` to match) let typos and
  backend-schema drifts pass through to URL builders silently.
  `kind: 'rating' | 'status' | 'tag'` with branch-specific fields, plus
  a single `buildSearchQuery(details, ...)` helper that both
  `handlePieClick` and the legend builder call (replacing the "Mirror
  handlePieClick's logic" duplicated branch). Test coverage in
  `test/pie-search-query.test.ts`. `window.open(url, '_blank',
'noopener,noreferrer')` applied as part of the same pass.

### Dashboard isolation

- **iOS-safe page scroll lock**
  (`feat(modal): scroll-lock 유틸 + iOS-safe 페이지 잠금`):
  `document.body.style.overflow = 'hidden'` alone is unreliable on iOS
  Safari (rubber-band still leaks the page underneath). New
  `src/core/scroll-lock.ts` puts `body { position: fixed;
top: -savedScrollY; width: 100%; overflow: hidden }` and matches
  `html { overflow: hidden }` while a modal is open, restoring
  everything (and `window.scrollTo(0, savedScrollY)`) on close.
  UserAnalytics + TagAnalytics both call the helper. Refcount supports
  nested locks. Test coverage in `test/scroll-lock.test.ts` (4 cases).
- **Modal fully covers the underlying profile page**:
  `#danbooru-grass-modal-overlay` background changed from
  `rgba(0,0,0,0.4)` to opaque (`var(--di-overlay-bg, var(--di-bg,
#1a1a2e))`). `#danbooru-grass-modal-window` height is now 100% (was
  80%, leaving a vertical bleed-through gap on desktop).
  `#tag-analytics-modal > div` `max-height: 90vh → 100dvh` for iOS
  address-bar safety.

### Pie chart mobile UX

- **Slice hover/3D clipping resolved**: chart wrapper grew from 180×180
  to 220×220 (`PIE_SVG_SIZE` / `PIE_RADIUS` constants extracted).
  Visible chart diameter still 140 px; the extra 40 px headroom absorbs
  `arcHover` (1.2× outer radius) plus the `rotateX(40deg)` 3D
  projection so popped slices no longer collide with the legend's
  sticky header on mobile.
- **Tap-completion semantics**: a single tap on a slice was previously
  perceived as "tooltip + immediate navigate" because the synthetic
  `click` browsers fire after a tap landed on the just-shown tooltip.
  New `TapTracker` (`src/ui/two-step-tap.ts`) gates both slice → tooltip
  and tooltip → navigate on completed taps (touchstart + touchend,
  ≤15 px move, ≤600 ms), and the slice's d3-bound datum is captured at
  touchstart instead of re-resolved via `document.elementFromPoint`
  (which often returned the parent `<g>` on a 3D-rotated SVG, silently
  dropping a large fraction of taps). `mouseover`/`mousemove`/`mouseout`
  are now `if (isTouch) return;` guarded so the synthetic mouse cascade
  doesn't overwrite the tooltip's position. Test coverage in
  `test/tap-tracker.test.ts` (9 cases).
- **Tooltip stays inside the card**: tooltip placement is no longer
  "touch + 15 px offset and clamp" but a priority list of candidate
  positions (4 touch-relative quadrants, then card-far-side anchors
  with 5 vertical alignments). The first that fits inside `cardRect ∩
wrapperRect ∩ viewport` wins. Tooltip natural width is preserved:
  only the position changes, and the `body { overflow-x: hidden }`
  from the scroll lock is the safety net for the pathological
  "tooltip wider than card" case. Test coverage in
  `test/pie-tooltip-position.test.ts` (8 cases).
- **Tooltip pointer-events sync**: a hidden (`opacity: 0`) tooltip used
  to keep `pointer-events: auto` and its previous position, eating the
  next tap on the slice underneath. Pointer-events is now toggled in
  lockstep with opacity (`auto` while shown, `none` while hidden).
- **Slice highlight resets after navigation**: `onSecondTap` now calls
  `resetSlices()` after `handlePieClick` so coming back via
  browser-back finds the chart in its default arc shape instead of a
  frozen `arcHover` slice with no `activeDatum` to dismiss it.
- **Tab transition crossfade**: the mobile-only `filter: blur(6px) +
opacity: 0.5 + 380 ms` effect is replaced with the same 350 ms
  opacity crossfade pattern the tag-cloud widget uses. A `cloneNode`
  snapshot of the current chart + legend overlays `pieContent` while
  d3 re-renders the originals underneath, then fades out; desktop
  and mobile share the same animation now.

### Internal

- New helpers: `src/core/scroll-lock.ts`,
  `src/ui/two-step-tap.ts::TapTracker`,
  `src/apps/user-analytics-pie-helpers.ts` (`pickFittingPosition`,
  `computePercentages`, `safeColor`, `safeThumbUrl`,
  `buildSearchQuery`),
  `src/ui/two-step-tap.ts::TwoStepTapOptions.navigateOnSameTap`.
- Tests: 27 files / 343+ cases (was 20 / ~280). All new cases run in
  vitest's node environment with `vi.stubGlobal('document', ...)` for
  DOM-touching code.

---

## v9.4.4: Zero-post empty-state handling

Hotfix for a broken UX path on subjects with no posts. Opening the
User Analytics dashboard on a profile with 0 uploads previously triggered
a sync attempt that 404ed on `/posts/random.json` and reset the dialog
back to the start. The Tag Analytics flow on a 0-post tag silently
returned with the status label stuck at "Waiting...". No schema changes.

### Fixes

- **User Analytics** ([`hotfix/zero-post-user-empty-state`]): when
  `getTotalPostCount` reports 0 and the local DB is empty, `renderDashboard`
  now short-circuits before `fetchDashboardData` and renders an
  empty-state panel ("No uploads to analyze"). `updateHeaderStatus`
  treats `total === 0` as vacuously fully synced so the header pill no
  longer turns red and the menu click no longer triggers
  `performPartialSync`. `performPartialSync` itself early-returns on
  `syncTotal === 0` as a defensive backstop so the
  `syncAllPosts → refreshAllStats → /random.json` 404 cascade can no
  longer fire.
- **Tag Analytics**: `_fetchAndRender` now distinguishes a null
  `initialStats` (fetch failure, kept as silent log.warn) from
  `totalCount === 0` (empty tag). The latter renders an empty-state
  modal mirroring the User Analytics pattern, so the analytics button
  on a tag with no posts no longer leaves the user staring at a
  "Waiting..." label.

---

## v9.4.3: Scatter Y-grid threshold filter

Adds an interactive Y-axis grid affordance to the User Analytics "Post
Performance" scatter plot, plus a mobile layout fix for the downvote
filter pill. No schema changes.

### UX

- **Interactive Y-grid threshold** (scatter plot): hovering a Y-axis grid
  label (e.g. `50`, `100` on Score; `25`, `75` on Tag Count) dims points
  below that value and draws a dashed blue threshold line at `y = N`. The
  bottom count badge updates to show only the matching post count
  (`123 items`). Clicking the label opens
  `/posts?tags=user:<name> score:>=N` (or `gentags:>=N` in Tag Count
  mode) in a new tab. On touch devices the affordance follows the
  established two-step tap pattern (first tap highlights, second tap
  navigates, outside tap resets). The existing Tag Count `Y=10`
  affordance is preserved verbatim: `Y=10` is excluded from the new
  ">=N" interaction so the `<10` highlight + tooltip continues to work
  unchanged. `Y=0` and the topmost grid value are also excluded
  (degenerate cases). The threshold auto-clears on mode toggle, year
  zoom in/out, and drag-select to avoid stale highlights when the
  underlying scale changes.
- **Downvote pill order on mobile** (`hotfix/scatter-downvote-mobile-order`):
  the v9.4.2 mobile fix made `.di-scatter-filter` and
  `.di-scatter-downvote` `position: static`, but DOM append order put
  the downvote pill _above_ the chart instead of below the
  `891 items / G S Q E` count badge. Reordered the `appendChild` calls
  so the mobile static-flow stack ends with
  `[toggle][chart][filter][downvote]`. Desktop is unaffected: both
  pills stay absolute-positioned at `top:15px` / `top:45px right:15px`.

### Internal

- New pure helpers `getEligibleYThresholds(scale)` and
  `buildPostsUrlForThreshold(userName, mode, value)` exported from
  `src/apps/user-analytics-scatter.ts` for unit testing. 10 new tests
  in `test/user-analytics-scatter.test.ts` cover the eligibility
  filter (excludes 0, the topmost value, and `Y=10` in tag mode) and
  the URL builder (uses `score` for Score mode, `gentags` for Tag
  Count mode, encodes user names with whitespace).

---

## v9.4.2: Mobile UX polish

Four mobile-only UX hotfixes consolidated from `develop`. No schema changes,
no behavior changes on desktop. Touches the User Analytics dashboard's pie
chart, tag cloud, and scatter widgets, plus the Grass settings flyout and
container layout.

### UX (mobile)

- **Grass settings flyout** (`hotfix/settings-popover-fixes`): anchor the
  flyout under the selected theme button on mobile and dismiss on color pick,
  so the picker lands where the user is looking and doesn't linger after the
  choice is made.
- **Grass container overflow** (`hotfix/grass-mobile-overflow`): force
  `box-sizing: border-box` and `min-width: 0` on the Grass containers in the
  mobile media query, eliminating the thin horizontal scroll that appeared on
  narrow viewports because inline desktop sizing wasn't being overridden.
- **Pie chart polish** (`hotfix/pie-mobile-ux-polish`): drop the white
  drop-shadow filter on touched slices (laggy on mobile, kept for desktop
  hover); add a smooth fade-blur transition between pie tabs (0.35s Material
  curve, 380ms minimum visible duration); exclude the legend from the blur
  via a `:not()` selector so the text stays crisp during transitions.
- **Tag cloud + scatter** (`hotfix/tagcloud-tooltip-scatter-yearlabel`): on
  the tag cloud, the tooltip itself is now the navigation target on mobile:
  same-tag re-tap toggles the tooltip closed instead of navigating, matching
  the pie chart's UX. On the scatter X-axis, year labels fall back to
  two-digit form (`09`, `14`, `25`) when year-per-pixel density is too high
  to fit four-digit labels (≤32px/year), eliminating label collision for
  long activity spans.

---

## v9.4.1: Test infrastructure fix (no user-visible change)

Hotfix released the same day as v9.4.0. Production bundle is byte-identical
to v9.4.0: `dist/danbooruinsights.user.js` rebuilds with the same source
under the same flags. Bumped solely to keep version numbers aligned with
the merge commit on `main`.

### Internal

- **`vitest.config.ts`**: hardcode `__PERF_ENABLED__` and `__DEBUG_ENABLED__` to `true` instead of reading them from the build-flag branch fallback. The previous setup short-circuited `perfLogger.setEnabled` and `logger.debug` on `main`, causing the seven new perf-logger ring-buffer / p95 tests to silently no-op there. Tests now exercise the actual code paths regardless of which branch the developer is on; build-time gating remains the release-bundle optimization (verified by bundle inspection, not vitest).

---

## v9.4.0: Tag Analytics Performance + DB Reliability & Observability

Two converging tracks land in this release: a **performance refactor of
the Tag Analytics pipeline** (29 % faster first-sync on large tags) and
a **DB-strategy reliability + observability upgrade** that closes the
remaining gaps from the v10 DB-strategy audit. Schema bumps to v12 to
support the new tag-analytics caches; the two existing tables added in
v12 are the only schema delta of the release.

### Tag Analytics: first-sync time -29 % on large tags

Headline benchmarks (cold IDB, dev build):

| Target                                         | v9.3.x main | v9.4.0 | Δ         |
| ---------------------------------------------- | ----------- | ------ | --------- |
| `umamusume` (198 k posts) full analysis        | 84.7 s      | 60.3 s | **-29 %** |
| `gakuen_idolmaster` (22 k posts) full analysis | 28.6 s      | 23.4 s | **-18 %** |
| Backward history scan (rename target)          | ~16 s       | 6.98 s | **-56 %** |

Pipeline structure:

- **Phase 1 (Quick Stats) and Phase 2 (Rankings & History) now run concurrently** instead of strictly sequentially. Phase 3 (Rating Counts) stays serial because it depends on `historyData.minDate`.
- The earlier "progressive partial paint" experiment was reverted in favor of an **atomic dashboard render**: every widget paints once, after all data is ready. This kept the UI flow steady and made the savings below safe to take (no widget would surprise the user by re-laying-out mid-paint).

Persistent caches (DB schema v12):

- **`tag_monthly_counts`**: per-tag, per-month post count cache with **distance-based TTL** (the older the month, the longer the TTL; recent months stay short, ancient months effectively immutable, capped at 90 days). Wipes the cache on user-triggered cache reset; refuses to auto-resync after a reset (the reset itself is the user's signal that they wanted fresh state).
- **`tag_implications_cache`**: global 180-day cache for `isTopLevelTag` results. Implications are de-facto immutable per Danbooru's editorial workflow, so a long TTL is safe.

Network-shape changes:

- **Batched `tag_implications` lookup** via `search[antecedent_name_comma]=t1,t2,…&limit=1000` collapses up to 20 individual API calls into a single request. Implementation lives in `TagAnalyticsDataService.fetchTopLevelTagsBatch`.
- **Frequency-approximated distribution** with SWR swap-in: the related-tag pie chart paints immediately from the `frequency` field in `/related_tag.json`, then the exact `/counts/posts.json` per-tag values stream in and the chart re-renders silently. First paint is no longer blocked on N count queries.
- **Stale-while-revalidate ranking reports** on revisit: the Ranking widget paints from cache instantly and only re-fetches the report set in the background, swapping in if anything changed. Removes the visible 2 – 4 s wait on cache-warm reloads.

Backward-scan fixes (the rename-target path that walks history backwards
to find the original tag's posts):

- Duration is now isolated as a perf-logger span (`bw.*` family) so future
  regressions surface in p95 dashboards.
- Override-block and first-100 resolution are deduped: a single
  `fetchTagData` round-trip drives both, and `resolveFirst100Names` no
  longer re-fires when the backward scan already produced names.
- Service-instance memoization on `fetchTagData` removes duplicate
  network calls within a session.

UX touches that came along for the ride:

- Diagnostic panel now starts hidden; a small "DI" reopen button replaces
  the always-on overlay.
- Cache reset now also clears the monthly cache and immediately resets the
  status label, so the next analysis starts visibly cold.

### Reliability (P1): Quota-aware bulkPut + persistence opt-in

- **`bulkPutSafe()`** (`src/core/quota-manager.ts`): quota-aware wrapper around Dexie bulk writes. On `QuotaExceededError` (including the common `AbortError` Dexie wraps it in) runs an evictor closure and retries the write once; second failure rethrows so callers surface the failure rather than loop. Wraps 5 of the 8 `bulkPut` call sites in `analytics-data-manager.ts` and `tag-analytics-data.ts`. The 3 sites inside `db.transaction(...)` callbacks keep the raw `bulkPut` to avoid `PrematureCommitError`.
- **LRU eviction with current-user guard**: `evictOldestNonCurrentUser()` ranks users by their `danbooru_grass_last_sync_<uid>` localStorage timestamp and deletes the oldest non-current user's `posts` + `piestats`. The active profile's data is **never** touched, so analytics correctness is preserved even at quota pressure (enforced by unit test).
- **Pre-emptive sampling**: 25 % of `bulkPutSafe` calls poll `navigator.storage.estimate()`; if usage / quota > 0.8, the evictor runs ahead of the write to avoid the throw entirely. No background loop: sampling is enough without leader election.
- **Persistent storage request**: `requestPersistence()` is invoked once at the end of the first successful Quick / Full sync, idempotent via the `di.persist.requested` localStorage flag. Mitigates Safari ITP 7-day eviction and Chrome's heuristic eviction for engaged users.
- **`AbortError` unwrapping**: `unwrapAbortError()` exposes both the outer name and `.inner.name`, so quota errors hidden inside Dexie's wrapping always show up in `logger.error` payloads instead of being silent.

### Reliability (P2): Multi-tab `versionchange` / `blocked` handlers

- `Database` now subscribes to Dexie's `versionchange` and `blocked` events. On `versionchange`, the old tab calls `db.close()` + `window.location.reload()` so the upgrading tab in another window can proceed instead of deadlocking. On `blocked`, a structured warning is logged.
- Eliminates the `Upgrade 'DanbooruGrassDB' blocked by other connection holding version 0.1` and `Dexie: Need to reopen db` console errors that appeared in multi-tab measurements: 4 such events on the v9.3.x baseline (3 concurrent tabs) → **0 events** on v9.4.0.
- No `confirm()` prompt before reload, DanbooruInsights is a read-only widget, and a confirm-cancel would only preserve the deadlock without giving the user any meaningful work to save.

### Observability (P5): `performance.mark` / `measure` + p95 stats + `dbi:` prefix

- **User Timing API integration**: `perfLogger.mark()` / `measure()` now drive `performance.mark` + `performance.measure`, so spans appear natively in the Chrome DevTools **Performance** panel under "User Timing". Legacy `start()` / `end()` are aliases backed by the same internals, so call sites can mix and match.
- **p95 / p99 stats buffer**: each label keeps a 100-sample FIFO ring buffer. `perfLogger.stats(label)` returns `{p50, p95, p99, count}` (nearest-rank), and `perfLogger.dumpStats()` prints a p95-ranked table when `localStorage['di.perf.stats']='1'` is set. Both are dead-code-eliminated on `main` builds, so leaving the calls in code costs nothing.
- **Unified `dbi:` label namespace**: 59 perf labels rewritten across `analytics-data-manager.ts`, `user-analytics-app.ts`, and `user-analytics-data.ts` to `dbi:<channel>:<op>:<phase>` (e.g. `sync.full.page.w0` → `dbi:db:sync:full:page.w0`, `render.fetchData.summaryStats` → `dbi:net:fetchData:summaryStats`). Makes labels grep-friendly and clearly distinguishable from browser-built-in performance entries.

### Internal

- **Schema migration**: Dexie v11 → v12 with two new tables (`tag_monthly_counts`, `tag_implications_cache`); existing tables and indexes unchanged.
- **Bench A/B tooling**: `scripts/bench-collect.ts` parses both `[Perf #N]` (perf-logger) and the legacy `[DI:…] DEBUG [Task] / [Phase] / [PerfProbe]` (tag-analytics debug) families; `scripts/bench-compare.ts` normalizes labels through a v9.3 → v9.4 alias table and emits a Markdown diff with ±5 % regression flagging. The `bench/` workspace (saved baseline / feature userscripts, captured logs, generated reports) is gitignored.
- **Build variant detection** centralized via branch-fallback in `build-flags.ts`; `DI_PERF` / `DI_DEBUG` / `DI_BUILD_VARIANT` env overrides keep working for Phase 0 / Phase 4 measurements without code changes.
- **Test coverage**: +34 tests / +3 files vs the v9.3.1 baseline. Quota recovery (21), perf-logger ring buffer + p95 (10), and `versionchange` handler (3) are the new files. Total 264 / 19.
- **ESLint**: `@typescript-eslint` override scope tightened so it only applies where the plugin is actually loaded, and the local build-comparison artifact is now in the ignore list.

### Forensic note on the wall-clock comparison

Phase 4 ran a side-by-side A / B between the v9.3.x main build and the
v9.4.0 feature build using the new `bench/` tooling. The headline
result is the P2 deadlock removal (4 events → 0). Many wall-clock
metrics, however, regressed +50 % to +1860 %, including a single
`/counts/posts.json` request jumping from 305 ms to 5996 ms, which is
implausible from a µs-scale wrapper. The pattern is consistent across
network-bound spans and absent on network-independent ones (e.g.
`dbi:db:sync:full:bulkPut.w*` showed +0.8 % to +7.5 %, exactly the
expected `bulkPutSafe` overhead). The most likely cause is Danbooru
API server-side latency variance at measurement time, not a code
change. Full interpretation in `bench/reports/phase4-summary.md`
(local).

---

## v9.3.1: Fix Missing Today's Uploads Across Timezones

### Bug Fix

- **Today's uploads silently missing from the contribution graph**: The delta fetch upper bound was computed as `today + 1 day` in UTC, but Danbooru's `date:A...B` filter is upper-bound-exclusive AND evaluated in the user's configured timezone. For users whose Danbooru TZ is ahead of UTC (e.g. KST = UTC+9), the cutoff landed on the very day they were uploading: those posts were filtered out by the server and never cached, even though they showed up in a direct Danbooru search. Fix: expand the delta fetch window to a symmetric ±3 days around today, absorbing any browser↔Danbooru timezone offset and any future-dated posts (backend queueing, clock skew, rating review).

### Internal

- **Per-branch dev builds via CI**: Pushes to `claude/**`, `fix/**`, `feature/**` branches now auto-publish a `(dev)` variant of the userscript to the `testbuild` branch, installable separately from prod in Tampermonkey for iterative real-environment testing.
- **Diagnostic panel no longer races initial sync**: Previously, `#di_diag` opened in parallel with GrassApp's first sync, so its DB reads could reflect a stale pre-sync snapshot (showing `Today: not cached` / `MISMATCH` even when the grass calendar itself rendered correctly). GrassApp now dispatches a `di:sync-complete` event after the final render, and `main.ts` defers `showDiagnostic()` until that event fires, with a 6 s timeout fallback for tag pages and unusually slow syncs.

---

## v9.3.0: Magnet Snap, Structured Logging, Mobile Fixes & Test Coverage

### GrassApp Magnet Snap-to-Edge Resize

- **Magnet snap effect**: When resizing the grass container, width snaps to the current-month-to-December edge with a ±15 px hysteresis band. Togglable via "Snap to edge when resizing" checkbox in the settings popover.

### Structured Logging & Observability

- **Structured logger**: Replaced all 123 raw `console.*` calls with a dual-gated structured logger (build-time dead-code elimination + runtime `localStorage` opt-in). Supports `debug`, `info`, `warn`, `error` levels with per-module namespaces.
- **Toast notifications**: Replaced 6 `alert()` calls with non-blocking, auto-dismissing toast notifications for a smoother UX.
- **Mobile diagnostic overlay**: All three apps (GrassApp, UserAnalyticsApp, TagAnalyticsApp) gain a floating diagnostic overlay on mobile for debugging sync status and cache state.
- **v9.2.4 cache revalidation**: One-time migration that compares current-year local row sums against remote counts (uploads + approvals) and clears stale data left by the pre-v9.2.3 page-skip bug. Idempotent: stores a per-user flag in `localStorage` and skips on subsequent loads; retries automatically if the network check fails.

### Mobile Fixes

- **Stats max-width reset**: The inline `maxWidth: 60%` (for GrassApp inline layout) was clipping profile stats on mobile. Reset via media query so stats reclaims full width on narrow viewports.
- **Scatter downvote filter layout**: Converted `.di-scatter-downvote` to static positioning on mobile so it flows below the rating filter row instead of overlapping the chart.
- **Milestones 2-column grid**: UserAnalytics milestones forced to a 2-column grid on mobile with compact padding and thumbnail sizing.
- **Grass tooltip tap-only trigger**: Replaced `touchstart`+`touchmove` tooltip handlers with tap detection (≤10 px movement threshold). Drag gestures now only scroll, so no accidental tooltip activations.

### Author Profile Link

- **Dashboard footer**: AkaringoP author label in the dashboard footer now links to the Danbooru profile page.

### Internal

- **DataManager data integrity tests**: 30 new test cases covering remote/local count comparison, safe deletion boundaries, year completion cache, 3-day safety buffer, user ID validation, hourly stats delta merge, `revalidateCurrentYearCache`, `clearCache`, `fetchRemoteCount`, and `fetchAllPages` pagination. Previously 0% test coverage for these critical data paths.
- **185 tests pass** across 13 test files (up from 155).

---

## v9.2.3: Fix Delta Fetch Page Skip

### Bug Fix

- **Fix pages skipped during adaptive batch scale-up**: When delta fetch scaled batch size from 1 to 3 after a full first page, `page += batchSize` used the _new_ batch size (3) instead of the _fetched_ batch size (1), skipping pages 2–3 entirely. This caused partial data overwrites, e.g. a day with 1030 approvals could be written as 509. Fixed by tracking the actual fetched batch size separately.

---

## v9.2.2: Increase Page Limit for Approvals & Notes

### Improvement

- **Approvals and Notes now fetch 1000 items per page** (up from 200). The Danbooru API allows up to 1000 for all endpoints except `/posts.json` (capped at 200). Combined with the adaptive batch size from v9.2.1, this reduces approvals/notes sync to ~1/25th of the original request count.

---

## v9.2.1: Adaptive Batch Size for Approvals

### Bug Fix

- **Approvals full fetch no longer throttled to batch size 1**: Approvals previously forced `BATCH_SIZE=1` regardless of context, making large fetches (e.g. 29,000+ items) ~5× slower than necessary. Now uses the same parallel batching (size 5) as uploads and notes.

### Improvement

- **Adaptive batch size for delta fetches**: Delta fetches start with batch size 1 (optimal for the common case of ≤200 items in the 3-day safety buffer). If the first page returns full (200 items), batch size scales up to 5 for the remaining pages.

---

## v9.2.0: GrassApp Vertical Drag, Performance & Theme Refresh

### GrassApp Vertical Drag-to-Below

- **Inline ↔ Below layout switching**: Drag the move handle vertically (30px+ threshold) to toggle GrassApp between stats-beside (inline) and stats-below (below) mode. Hysteresis (30px activate / 10px deactivate) prevents accidental switches.
- **Per-mode width & offset persistence**: Each layout mode independently remembers its width and horizontal offset; switching modes restores the previously set dimensions instead of resetting.
- **Destination-bar visual hint**: A glowing pulse bar appears at the container edge in the drag direction with a directional label ("Move to below ↓" / "Move to side ↑").
- **Natural width ceiling**: Container width is capped at the CalHeatmap 12-month intrinsic span (measured via `.ch-domain` SVG bounding rects, cached after paint with rAF deferral). Resize handles and initial layout both respect this cap: no empty space beyond December.
- **Resize-time scroll anchoring**: During resize drag, `scrollToCurrentMonth()` runs every frame so the current month stays in view as the container narrows.
- **Long Previous Names support**: Stats section gains `max-width: 60%` + `overflow-wrap: break-word` so users with many previous names still get GrassApp beside stats.
- **Visual mode detection**: Naturally-wrapped users (viewport too narrow for inline) are correctly detected via `offsetTop` fallback even without a saved `layoutMode`.

### GrassApp Width & Handle Improvements

- **Natural width fit**: Container auto-sizes to CalHeatmap's 12-month width instead of stretching to fill the row. Eliminates the "empty space right of December" problem.
- **Hourly panel as drag floor**: Minimum width clamped to the Hourly Distribution panel's rendered width instead of a hardcoded 300px.
- **Resize handle visibility**: Left/right resize handles now have a faint background (`rgba(136,136,136,0.08)`) with hover darkening and rounded inside corners for discoverability.

### Dashboard Render Performance

- **Stale-While-Revalidate (SWR) caching**: 4 cached `fetchData` children (Milestones, TopPosts, RecentPopular, LevelChange) return stale piestats instantly and revalidate in the background. Revalidation thunks are deferred via `setTimeout(0)` until after `render.total` completes to avoid rate-limiter contention.
- **Random posts off critical path**: `getRandomPosts` moved from the blocking `Promise.all` to a post-render microtask.
- **Status/Rating SWR**: Distribution stats also use the SWR pattern with deferred revalidation.
- **Auto-sync race fix**: `isFullySynced` initialization awaited before the sync button handler reads it, preventing spurious partial syncs on fast page loads.

### Theme Changes

- **Dracula replaces Newspaper**: Newspaper (`bg: #f0f0f0`) was a light theme misplaced in the dark section. Replaced with Dracula (`bg: #282a36`) with Green, Pink, Purple, and Cyan grass options. Existing Newspaper users auto-fallback to Light.
- **Theme preview link**: "Preview all" link next to "Color Themes" in the settings popover opens the GitHub Pages-hosted preview page with all 12 themes and 48 grass palettes.
- **Performance instrumentation**: Build-gated `PerfLogger` with two-stage gating (build-time dead-code elimination on main + runtime localStorage opt-in). 20+ labeled measurement points across sync and render paths.

### Internal

- `GrassSettings` extended with `inlineWidth`, `inlineXOffset`, `belowWidth`, `belowXOffset`, `layoutMode` fields (Dexie schemaless, no version bump).
- `scrollToCurrentMonth()` extracted as a `GraphRenderer` class method for reuse across paint, mode-switch, and resize contexts.
- `measureNaturalWidth()` uses `.ch-domain` `getBoundingClientRect` with labels/padding accounting, cached with rAF-deferred invalidation.
- `theme-preview.html` added as a GitHub Pages-hosted visual reference for all themes.

---

## v9.1.0: Dark Mode, Code Quality Overhaul & Perf Fix

### Dashboard Dark Mode (UserAnalyticsApp, TagAnalyticsApp)

- **Auto / Light / Dark selector** in each app's ⚙️ settings popover. Default `auto` follows Danbooru's `data-current-user-theme` attribute; manual choices override and persist in localStorage.
- **Scoped to dashboard containers**: dark overrides apply to our modals and popovers only (`[data-di-theme="dark"]`), never to `body` or `:root`. This avoided the full-page style recalculation that would otherwise hit Danbooru's large DOM.
- **Semantic CSS variable system** (`--di-bg`, `--di-text`, `--di-border`, …) with light values as `var()` fallbacks; light mode is zero-cost (no variables defined). ~410 color references migrated across 11 files.
- **Runtime palette helper** (`src/ui/theme-palette.ts`) for canvas contexts where CSS variables can't be used directly. Scatter plot reads computed styles from its nearest themed ancestor so grid / axis / labels flip with the dashboard.
- **Cross-tab sync** via the `storage` event: changing the theme in one tab reapplies it in any other tab that already has a dashboard open.
- **GrassApp scope carve-outs**:
  - Contribution graph chrome (year selector, ⚙️/∨ buttons, panel border, legend, retry) stays fixed in light colors: its existing 12-theme palette system is independent of the dashboard dark mode.
  - GrassApp settings popover follows the _selected grass theme_ (top 6 themes → light popover, bottom 6 → dark) via `applyPopoverPalette`: no Danbooru theme detection, so no overhead on open.
  - Approvals popover uses the same palette helper.
- **Semantic point color** for the scatter plot `gentags < 10` highlight: `#000` → ruby red `#e0115f`, visible on both themes (slightly larger dots).

### GrassApp Delta-Fetch Performance (hotfix)

- **Reload with cached data: ~2,100 ms → ~300 ms.** Two fixes in `DataManager.getMetricData`:
  1. **Batch size 1 for delta fetches.** `fetchAllPages` fired 5 `/posts.json` pages in parallel even when the delta range held <200 items, wasting 4 empty-page requests (~1.5 s). Added an `isDelta` parameter; set when `lastEntry` exists and no force-full-fetch is requested. Initial full loads still use 5 for parallelism.
  2. **Narrow `endDate` for current-year delta fetches.** The range ran from `lastEntry − 3 days` to _Jan 1 of next year_, forcing the API to scan months of empty range. Now clamped to tomorrow when cached data exists for the current year.
- Past-year paths unchanged: once `markYearComplete` caches a year, the API call is skipped entirely on subsequent opens.

### Code Quality Initiative (no user-facing changes)

#### Lint as a hard CI gate

- ESLint v9 flat config (`eslint.config.js`) vendor-bypasses the broken `gts@7.0.0` path under ESLint v9. Prettier brought in for formatting. `.github/workflows/build.yml` lint step is now a hard gate (no `continue-on-error`).
- Full strict posture: **5,037 → 0** lint errors with **no rule relaxations**.
  - 285 `no-explicit-any` → replaced with real types (Danbooru API response interfaces in `src/types.ts` covering `/posts.json`, `/post_approvals.json`, `/note_versions.json`, `/counts/posts.json`, `/related_tag.json`, `/users.json`, `/tags.json`, `/reports/posts.json`, …). Two documented escape hatches: `D3Any` and `CalHeatmapAny` (single disable on alias definition: libraries lack type packages).
  - 42 `no-floating-promises` → case-by-case fixes. Several latent missing `await`s on `saveToCache` discovered and fixed; others marked `void` with intent comments; one detached chain gained `.catch()` so fetch failures log instead of disappearing silently.
  - Plus miscellaneous cleanup: `== null` → `=== undefined`, empty-catch drops, dead-code removal, `function`-expression d3 callbacks to arrow functions.
- Tests included, no `warn` escape valve.

#### Structural refactors

- **Inline `style="..."` → `GLOBAL_CSS`**: `tag-analytics-app.ts` template literals migrated to ~350 new lines of `di-` prefixed CSS (`buildMainGrid`, `buildDashboardHeader`, `buildRankingsSection`, `buildBottomSections`, `showSettingsPopover`, `createButton`, `createModal`). One intentional dynamic survivor: the category-driven `<h2 style="color: ${titleColor};">`. Fixed a `.di-nsfw-monitor` base rule that would have crushed milestone-card layout (added the same `:not(.di-milestone-card)` carve-out the mobile override already used).
- **`TagAnalyticsApp._fetchAndRender()` split**: 878-line method → 67-line orchestrator + 6 private helpers (`_checkCache`, `_fetchSmallTag`, `_calculateLocalTagDistribution`, `_fetchLargeTag`, `_runQuickStatsPhase`, `_buildHeavyStatPromises`). Cache-first / delta-sync / small-tag-optimization semantics preserved.
- **Scatter plot decomposition**: `renderScatterPlot()` 1,252-line closure → 50-line orchestrator calling 22 top-level helpers. All 11 closure-captured variables moved into a `ScatterState` interface; 17 DOM references into `ScatterDom`. Pure helpers (`computeScatterScale`, `filterVisiblePoints`, `createInitialScatterState`) now testable without DOM mocking.
- **Shared two-step tap utility** (`src/ui/two-step-tap.ts`): consolidated the touch-then-tap pattern used by the tag cloud, pie chart, and CalHeatmap. Exports a generic `createTwoStepTap<T>({onFirstTap, onSecondTap, onReset, …})` factory and a single `isTouchDevice()` detector; it replaces 5 inline duplicates across widgets.

#### Backfill error recovery (user-facing for heavy uploaders)

- Scatter plot `down_score` backfill no longer retries indefinitely on failure. Tracks `{lastAttemptAt, failureCount}` per user in `localStorage`; skips if `failureCount ≥ 3` within a 24h cooldown. HTTP 429 is _not_ counted (rate-limiter already backs off). 17 unit tests cover the threshold / cooldown / HTTP-status logic.

### Minor features & fixes

- **Created Tags sort control**: The Created Tags widget gains a segmented control to sort by creation date (default) or alias post count, with alias-aware tag links opening the consequent tag's search page.
- **Scatter plot mobile layout fix**: Downvote filter bar moved below the rating buttons to avoid overlap on narrow viewports.

### Internal

- **42 files changed** across the quality initiative, +7,706 / −3,489 lines.
- **153 tests pass**, architecture fitness tests enforced (dependency direction `core/ → ui/ → apps/`, no `[key: string]: any`, no raw `fetch()`).
- **Build**: 526 kB → 544 kB (+18 kB: mostly CSS variables, shared utilities, and type boundaries).

---

## v9.0.1: Repository Migration

No functional changes. The project now lives in its own repository at
[AkaringoP/Danbooru-Insights](https://github.com/AkaringoP/Danbooru-Insights),
split out of the original [AkaringoP/JavaScripts](https://github.com/AkaringoP/JavaScripts)
monorepo with its full git history preserved via `git subtree split`.

- `@updateURL` / `@downloadURL` point at the new repository's `build`
  branch. Existing installations will receive this patch once through
  the old URL and then self-migrate to the new update endpoint on the
  next check.
- `homepageURL` and the dashboard footer link now point at the new
  repository.
- README install link updated.

---

## v9.0.0: Mobile Support, Scatter Plot Overhaul & Schema Migration

### Mobile Compatibility

- **Fullscreen Modal**: UserAnalyticsApp and TagAnalyticsApp dashboards now fill the viewport on mobile (`100dvh` so the URL bar no longer leaks the page beneath).
- **Responsive Layout**: Pie chart + legend stack vertically; summary cards collapse to one column; top posts, trending thumbnails, scatter plot toggle/filter, and tag analytics header all reflow under 768 px. TagAnalytics rankings switch to a horizontal scroll-snap swipe.
- **Touch Interactions** (2-step pattern: tap → tooltip → action):
  - **CalHeatmap cells**: tap or drag shows tooltip with date + count, tooltip tap navigates to `/posts`.
  - **D3 pie chart**: same 2-step pattern, slice enlarges on touch with viewport-clamped tooltip.
  - **Tag cloud**: 1st tap highlights word + shows tooltip, 2nd tap navigates. Desktop hover suppressed on touch. Invisible stroke widens hit area.
  - **Scatter plot**: drag selection disabled on touch; year tap zoom retained.
  - **Monthly bar chart**: milestone stars no longer navigate (tap-through to bar's month query).
- **Modal Close Behaviors**: Browser back button closes the modal via `history.pushState/popstate` (both apps); X button and Escape route through `history.back()` for state sync. UserAnalyticsApp gains Escape key support (was TagAnalytics-only). TagAnalytics modal restructured so the X button stays sticky during scroll.
- **Milestone cards** in TagAnalytics rebuilt with absolute thumbnail positioning to avoid flex `min-content` overflow on narrow viewports.
- **Tag cloud font size** and SVG `overflow: hidden` tuned for narrow viewports.

### Scatter Plot Enhancements

- **Tag Count mode Y=10 click**: The "10" tick is rendered red bold and is clickable. Clicking it shows a tooltip with two counts (`gentags:<10` / `tagcount:<10`) and deep links to the corresponding `/posts` queries. Points with t < 10 are highlighted in black on hover/active.
- **Score mode downvote filter**: Four mutually-exclusive toggle buttons (`>0`, `>2`, `>5`, `>10`) above the chart. The filter applies to both the rendered points and the drag-selection popover so the count and list always agree.
- **Post hover preview card**: Hovering a post in the scatter popover or the GrassApp approval popover now shows a small floating card with thumbnail, score, fav count, rating, and first artist/copyright/character tag. 100 ms debounce + in-memory cache. Disabled on touch devices.
- **Drag selection persistence**: The selection rectangle stays visible while the popover is open (used to vanish immediately on mouseup) and is hidden on any re-render or popover close.
- **Deleted/banned posts in popover list**: shown as gray dots with a "Deleted" / "Banned" tooltip.
- **Effort scatter mode removed**: The previous attempt at correlating tag effort with score did not surface meaningful insight and was rolled back.

### Milestones

- **Next Milestone Card**: Both UserAnalyticsApp and TagAnalyticsApp now show an extra "next milestone" placeholder card at the end of the milestones grid, with the upcoming milestone label, "X remaining", and a progress bar measured against the previous milestone. Respects the active step selector mode in UserAnalyticsApp.

### Database Schema (v9 → v10)

- **New `user_stats` table**: caches `gentags_lt_10` and `tagcount_lt_10` counts per user with a 24 h expiry, used by the scatter plot Y=10 click feature.
- **`posts` table** gains four new fields: `up_score`, `down_score`, `is_deleted`, `is_banned`. Sync requests now use `only=...,up_score,down_score,is_deleted,is_banned,...` and `score` is stored as `up_score + down_score`.
- **Silent backfill** runs the next time the dashboard opens for any user with cached posts that predate these fields. It uses cursor pagination over `id:>X order:id status:any` so deleted/banned posts are included, fetches only the new fields, and merges them into existing records. Disables the downvote filter buttons with a "updating XX%" indicator until complete.

### GrassApp

- **Width restoration fix**: Long-standing issue where the saved grass width / xOffset was clobbered on every dashboard open. The `renderGraph()` column wrapper used to force `mainContainer.style.width = '100%'` after `applyConstraints()` had already set the px value. Removing those two lines lets `applyConstraints` win, and a `ResizeObserver` re-applies once the wrapper has finished its initial layout pass so a 0-width first frame can no longer clamp the saved width down to 300 px.

### Internal

- **Centralized version constant**: New `src/version.ts` exports `APP_VERSION`, `APP_REPO_URL`, `APP_AUTHOR`. `vite.config.ts` imports the version instead of hardcoding it, so future bumps only touch one file.
- **Dashboard credit footer**: Both apps append a small centered credit line at the bottom of the dashboard with the version (linking to the GitHub repo) and author. Shared via `src/ui/dashboard-footer.ts`.
- **Per-theme grass palette memory**: Grass palette selection is now remembered per theme instead of resetting to default on theme switch. Uses a `grassIndexByTheme` map with legacy `grassIndex` migration.

---

## v8.1.0: Cross-Tab Rate Coordination

- **TabCoordinator**: Uses `BroadcastChannel` to track active tabs and divides the rate budget (RPS, concurrency) equally among them, preventing 429 errors when the user has multiple Danbooru tabs open.
- **Global 429 Backoff**: On a 429 response, all requests pause for 5 s and the backoff is broadcast to other tabs via TabCoordinator.
- **Single shared RateLimitedFetch** per tab instead of independent instances per app class.
- **Dynamic rate reconfiguration**: `RateLimitedFetch.updateLimits()` for runtime changes and `setBackoff()` for cross-tab backoff propagation.

Closes #5.

---

## v8.0.5: Skip Error Pages

- **Hotfix**: Detect non-Danbooru pages (nginx 429 / 502) by checking `document.body.classList`. Error pages have a bare `<body>` with no classes, which previously caused `ProfileContext` to misparse the error title as a username.
- `injectGlobalStyles()` is now called after the guard so CSS is not injected on error pages.

---

## v8.0.4: User History Timeline Discoverability

- **Slim always-visible scrollbar** (8 px) on the User History timeline via `::-webkit-scrollbar` and `scrollbar-width: thin`. Works on Chrome/Firefox where a custom scrollbar style disables overlay auto-hide. Hovering darkens the thumb.
- **Bottom fade gradient** as a fallback for Safari/macOS where overlay scrollbars auto-hide regardless of custom styles. Only shown when the `has-overflow` class is set via JS after measuring `scrollHeight`.

---

## v8.0.3: Member(Blue) 2-Tag Query Limit Compatibility

- **Fix**: Gender and Translation Untagged count queries used 4–6 tags, exceeding the Member(Blue) 2-tag search limit and failing silently on those accounts.
- Decompose Gender into parallel single-tag fetches (summed) and compute Translation Untagged via inclusion-exclusion over 6 subqueries (all ≤ 2 tags).
- Click navigation URLs are kept aligned with the conceptual count query via `DistributionItem.originalTag`, so Gold+ users see unchanged behavior while Member users get consistent error pages on over-limit categories instead of missing data.

---

## v8.0.2: Commentary/Translation Pie Chart Click Fix

- **Fix**: Commentary and Translation pie chart click navigation was using the wrong tag for some categories.

---

## v8.0.1: Firefox Pie Chart Pointer Events Fix

- **Fix**: Firefox breaks SVG pointer events inside CSS 3D-transformed containers (`perspective + rotateX`), making pie chart hover tooltips and click navigation completely non-functional.
- Detect Firefox via `navigator.userAgent` and skip the 3D perspective, `rotateX`, `preserve-3d`, and shadow layer on Firefox. Use a simple `scale(1.05)` hover instead.
- Chrome/Safari/Edge: unchanged (3D tilt effect preserved).

---

## v8.0.0: New Widgets, Theme System Overhaul & UX Improvements

### New Widgets

- **Tag Cloud**: d3-cloud word cloud visualizing user's most-used tags across 4 categories (General/Artist/Copyright/Character). Log-scale font sizing, crossfade tab transitions, layout caching. General tags selected by Cosine similarity for user-characteristic results.
- **Created Tags**: Discovers general tags created by the user via NNTBot forum report parsing. Auto-detects previous usernames, shows current status (Active/Aliased/Deprecated/Empty) with alias post counts. Lazy-loaded with progress indicator.

### Pie Chart Enhancements

- **Gender Tab**: Girl/Boy/Other/No Humans distribution via OR queries.
- **Commentary Tab**: Commentary/Requested/Untagged distribution.
- **Translation Tab**: Translated/Requested/Untagged distribution.
- **2-Row Tab Layout**: Top row (Copy, Char, Fav_Copy, Status, Rate, Cmnt, Tran), bottom row (Gender, Boobs, Hair_L, Hair_C).
- **Tab Tooltips**: Hover for full name (e.g., "Copy" → "Copyright").
- **Thumbnail Fix**: `enrichThumbnails()` now awaited: thumbnails fully loaded before dashboard opens.

### Theme System

- **3 New Themes**: Lavender (Light), Monokai (Dark), Ember (Dark gradient). Sunset removed.
- **Grass Color Picker**: 4 selectable grass palettes per theme (48 total). Flyout UI appears on theme icon click. d3-scale-chromatic inspired palettes (Viridis, Inferno, Plasma, etc.).
- **Live Preview**: CalHeatmap destroy+repaint on theme/grass change with scroll position preserved.
- **ThemeChanged Event**: Cross-component reactivity for instant color updates.

### Scatter Plot

- **Drag Range Display**: Shows date range, score/tag count range, and post count during drag selection. Dark tooltip above selection box, debounced (50ms).
- **Crosshair Cursor**: Visual indication of drag capability.

### Milestones

- **Repdigit Option**: Milestones at repdigit numbers (11, 111, 222, ..., 9999, 11111+).
- **Every 10k Option**: For large uploaders.

### Architecture & Quality

- **Architecture Fitness Tests** (5): Dependency direction enforcement, `[key: string]: any` ban, raw `fetch()` ban. Found and fixed 2 existing raw fetch violations.
- **Git Pre-commit Hook**: Auto-runs `npm run build` on DanbooruInsights changes.
- **Rate Limit Fix**: `enrichThumbnails` concurrency reduced from 3 to 2 to prevent 429 errors.
- **Settings Popover**: Moved to `document.body` (position:fixed) for correct z-index stacking. Scroll-anchored to settings button.
- **Hourly Panel Sync**: Follows heatmap container position on resize/move.
- **Bug Fix**: `has:comments` → `has:commentary` in TagAnalytics commentary pie chart.

### Stats

- **112 automated tests** (up from 86)
- **12 themes** with 48 grass color options
- **~15,000 lines of TypeScript**

---

## v7.x: Architecture Refinement & Incremental Features

### v7.5.0

- **Pie Chart**: Added Gender, Commentary, Translation tabs. 2-row tab layout. Title tooltips on hover.
- **Scatter Plot**: Drag range display (date + score/tag count + post count), crosshair cursor.
- **Milestones**: Repdigit (111, 222, ...) and Every 10k options.
- **Bug Fix**: TagAnalytics `has:comments` → `has:commentary`.

### v7.4.0

- **Created Tags Widget**: NNTBot forum report parsing to discover tags created by user.
- Auto-detect previous usernames via `user_name_change_requests` API.
- Optimized alias checking: only post_count=0 tags + parallel (concurrency 5).
- Lazy loading with real-time progress indicator.

### v7.3.0

- **Tag Cloud Widget**: d3-cloud word cloud with 4 category tabs (General/Artist/Copyright/Character).
- Log-scale font sizing, crossfade transitions, layout caching.
- General tags selected by Cosine similarity for user-characteristic results.

### v7.2.2

- **Architecture Separation (Phase 5)**: Split monolithic TagAnalyticsApp and UserAnalyticsApp into data/charts/app modules.
- **Type Safety**: Added core interfaces (TagCloudItem, CreatedTagItem, PostRecord, etc.), removed `[key: string]: any` index signatures.
- **Code Cleanup**: Extracted shared utilities, centralized magic numbers, added debug logging to empty catch blocks.
- **Test Coverage**: 86 tests (up from 55).

### v7.0.0

> Developer release, no user-facing changes. Functionally identical to v6.5.2.

- **TypeScript Rewrite**: Migrated the entire codebase (~12,000 lines) from a single JavaScript file to 13 TypeScript modules with full type annotations.
- **Build System**: Introduced Vite + vite-plugin-monkey for bundling and `tsc` for type checking, replacing the hand-edited single file workflow.
- **Test Suite**: Added 55 automated unit tests (Vitest) covering `config`, `settings`, `rate-limiter`, `utils`, `analytics-data-manager`, and `main`.
- **Module Architecture**: Codebase split into `config`, `styles`, `types`, `utils`, `core/*`, `ui/*`, and `apps/*`.

---

## v6.x: Tag Analytics & Architecture Overhaul

### v6.5.2

- **Fix**: Extracted `isTopLevelTag()` as a shared utility, replacing duplicated inline implication-check logic in `TagAnalyticsApp` and `AnalyticsDataManager`.
- **Fix**: Corrected copyright tag filtering to properly exclude sub-tags via `isTopLevelTag()`.

### v6.5

- **3-Pane Animated Summary Card**: Redesigned the Tag Analytics Summary Card: Profile Info, Key Milestones (progress rings), and D3.js Pie Charts with hover states.
- **Streak Duration**: Summary card now calculates and displays the user's maximum contribution streak.
- **Dynamic Username Colors**: Username in Dashboard Header and Ranking Columns is colored by Danbooru level tier.
- **CSS Architecture**: Consolidated all inline `<style>` strings into a single injected `GLOBAL_CSS` stylesheet. Renamed all internal CSS classes with `.di-` namespace prefix.

### v6.4

- **UI**: Removed Bubble Chart for a cleaner dashboard.
- **Performance**: Optimized thumbnail logic to prioritize WebP format; reduced storage/API overhead.
- **Fix**: Corrected monthly chart date range; added random post refresh button; added link button to Recent Popular post.

### v6.3

- **UI**: Refactored pie chart tabs into pill-shaped buttons.
- **Feature**: Added dropdown menu for Most/Recent Popular and Random posts.
- **Performance**: Implemented strict rate limiting (6 req/s) using Token Bucket algorithm.
- **Fix**: Improved thumbnail loading with video support and quality priority.

### v6.2

- **UI**: Dynamic level-tier colors for usernames in ranking lists.
- **Fix**: Corrected hourly uploads distribution rendering.
- **Feature**: Enabled commentary support for small tags; refined dashboard layout.

### v6.1

- **Feature**: Added resizable and movable layout to GrassApp with per-user IndexedDB storage.
- **Fix**: Fixed duplicate data rendering in UserAnalyticsApp during refresh.
- **Compatibility**: Added support for other Danbooru-compatible boorus and subdomains.

### v6.0

- **TagAnalyticsApp**: Full analytics support for any Tag, Artist, Copyright, or Character: historical trends, rankings, and milestones.
- **Enhanced Progress Tracking**: Real-time, descriptive loading indicators replacing generic messages.
- **Unified Architecture**: Single entry point (`main`), shared `Database`, optimized `SettingsManager`.
- **Smart Button Injection**: Improved analytics button injection across all page layouts.

---

## v5.x: Advanced Analytics

### v5.3

- **Approvals Overhaul**: Migrated to `/post_approvals.json` with server-side filtering for a massive speed improvement.
- **Fix**: Fixed critical fetching bugs (missing `creator_id`, empty current-year data).
- **UX**: Improved loading progress indicators; restored click interactions; added GJS-compliant JSDoc.

### v5.2

- **Stability**: Enhanced sync reliability for large datasets.
- **Performance**: Refined thumbnail selection logic.

### v5.1

- **Feature**: Bubble Chart visualizing Jaccard Similarity vs. Frequency for character tags.
- **Feature**: Added Hair Length and Hair Color analysis tabs to Pie Chart.
- **UX**: Improved Pie Chart interactivity (popup overlay, search navigation).
- **Refactor**: Codebase aligned to Google JavaScript Style Guide with JSDoc.

### v5.0

- **Advanced Approvals Tracking**: Tracks exact Post IDs for approval actions with a paginated "Detail View".
- **Hourly Activity Analysis**: Visualizes contribution intensity by hour of day (00:00–23:00) with a dynamic heatmap.

---

## v4.x: Analytics Dashboard

### v4.5

- **Fix**: Resolved new year / January 1st edge cases in GrassApp date calculation.

### v4.4

- **Feature**: Refined Milestone tracking, Monthly Activity chart, and Post Performance analytics.

### v4.2

- Incremental fixes and UX improvements.

### v4.0

- **Rebrand**: Renamed from _Danbooru Grass_ to _Danbooru Insights_.
- **Analytics Dashboard**: Comprehensive dashboard with Tag Distribution, Milestones, and Top Posts.
- **Scatter Plot**: Visualized post scores over time with interactive filtering and zoom.
- **Enhanced Sync**: Background processing and progress indicators.
- **UI/UX**: Refined popovers, smart positioning, and improved modal interactions.

---

## v3.x: Themes & Settings

- **Advanced Theme Customization**: 6 color themes including gradient options.
- **Settings System**: Custom contribution thresholds and visual editors.
- **Performance**: Parallel batch fetching and optimized rendering.
- **Robustness**: Improved DOM independence and error handling.

---

## v2.0: Core Implementation

- **Core Implementation**: Rebuilt using `d3.v7` and `cal-heatmap`.
- **Local Database**: Integrated `Dexie.js` for IndexedDB storage.
