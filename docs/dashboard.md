# User dashboard

The user dashboard on a profile page is a list of widget definitions, not one render function. This page covers how the widgets and their data resources work, what a failure shows, the layout editor, and each widget. Paths such as `apps/x.ts` mean `src/apps/x.ts`; `user-widgets/` is `apps/user-widgets/`.

## Widgets

### Definitions and mounting

`apps/dashboard-widget.ts` holds the generic part:

- `WidgetDef`: id, title, `full` / `half` width, an optional upload `lock`, and `mount(host, ctx)`.
- `createWidgetLifetime`: one AbortController, giving `ctx.listen` / `ctx.signal`.
- `mountWidgets`: draws the list.

What `mountWidgets` does:

- The widgets go in a `.di-widget-list` of their own, so the footer stays after them.
- Consecutive half widgets share a grid row.
- A locked widget is not drawn.
- Each widget gets a lifetime of its own, ended when it is hidden or the dashboard goes.
- Mounts run in order, a promise awaited before the next. One that throws is logged (`Widget <id> failed to mount`) while the rest still mount.

The returned dashboard passes NSFW changes on, and is destroyed by the next open. It takes a new list with `setWidgets`: widgets are released, prepared (the app loads the new widget's resources and schedules their revalidates) and mounted, and the others are moved, not redrawn.

### Files and rules

- `apps/user-widgets/registry.ts` lists the thirteen widgets in their default order.
- Each has a definition file (`pie.ts`) and, when it is large, its renderer beside it (`pie-render.ts`, `pie-helpers.ts`).
- What several widgets use lives in `user-widgets/shared/` (`context.ts`: `UserWidgetContext`, the dashboard's backfill handle).
- A test keeps a widget's files from importing another widget's (see [Testing](testing.md)).
- A listener on `window` / `document` goes through `ctx.listen` (or the pie's / scatter's `signal`), never a module-scoped slot.

### The fields backfill

The fields backfill belongs to the dashboard. The scatter starts it and shows its progress.

Without a scatter (switched off, locked or without points), it starts after the last mount, and a line under the dashboard header's subtitle shows its progress (`.di-dash-backfill`, `role="status"`, `ui/backfill-status.ts`). The line goes when the backfill ends, and is kept with a note when it fails.

## Data resources

A widget says what data it reads (`needs`: keys of `UserResources` in `apps/user-analytics-data.ts`) and reads it with `ctx.resource(key)`. There are 23 named resources: summary stats, status counts, copyright distribution, copyright thumbnails, …

`apps/dashboard-resources.ts` is the generic store:

- Each resource is loaded once per open.
- A resource asks for another with `rc.need(key)`.
- Only what the unlocked widgets ask for is loaded, plus the dashboard's own `syncStats`, `total` and `needsBackfill`.

Pie thumbnails are their own resources (`copyrightThumbs`, `characterThumbs`, `artistThumbs`, each filled by `enrichDeferredThumbnails`), so the counts and At a glance do not wait for them. The one row scan per open stays on the open's manager (`getRowSnapshot`).

### Loading and traces

- The spinner counts resources (`Preparing the dashboard · done / total`) and names the ones still loading. Before the first one is asked for it says `Counting uploads…`: the pre-check of the stored rows against Danbooru's total.
- Every resource keeps a trace: who asked, state, ms, error.
- A failed resource is always a console warning naming it, who asked and what was still loading.
- A load that failed ends with the whole trace.
- Dev builds log each start and finish at debug (`di.debug.enabled`), plus an info summary with the slowest five.

## Failures

An empty list that a loader answers after a failed run is not "none". `AnalyticsDataManager` marks the statistic (`loadFailed(cacheKey)`, cleared by the next `saveStats`). The pie, the tag cloud and Created Tags then draw `loadFailedView` (`ui/load-failed.ts`: "Could not load …", Try again) in place of the empty message.

| What failed | What the viewer sees |
| --- | --- |
| The dashboard's resources or Quick Sync | The spinner is replaced by a view that says so, with a Try again |
| A tag analysis | It says so beside the button and hands the button back |
| A widget's mount throws, or its resources fail when it is switched on later | "Could not load <title>." in its own place, with a Try again |
| A Grass year | It says so in the heatmap's place (`renderError`, `#danbooru-grass-error`) |
| The level changes | User History keeps what it has and adds "Level changes could not be loaded."; the level lines of Monthly Activity and Post Performance are not drawn. Changes saved before are used instead when there are any |
| A week's or a best post of Popular Posts | "Could not load the post." with a Try again |

The widget's Try again (`showFailure` in `dashboard-widget.ts`) mounts it afresh with a new lifetime.

Trap: a failed Grass year leaves the rest of the card, so that `renderGraph` can draw into it again. Do not empty `#danbooru-grass-container`.

## The viewer's layout

### What is saved

`core/dashboard-layout.ts` keeps which widgets are shown and in what order, once for every profile, in localStorage `di.dashboard.layout` (`{v: 1, order, hidden, seen}`). Nothing saved means the default order (`registry.ts`) with every widget on.

A saved layout is merged with the code's list each time it is read (`resolveLayout`):

- An id the code no longer has is dropped.
- A widget the saved order lacks (one a release added) is shown at its default place, right after the nearest widget before it in the default order.
- `fresh` lists the ids not in `seen`, for the editor's NEW mark.
- Locks are never saved.

The app reads the layout once per open (`widgetsInLayout`) and both loads and mounts only that list, so a hidden widget's resources are not loaded.

### Rows

The half / full pairing (`arrangeHosts`) applies to any order. Every row of half widgets goes to one column at 768px and below (the mobile rules), wherever the layout puts it.

The rows stay separate grids, not one CSS grid. In one, `auto-fit` would make three columns on a wide screen.

The space between widgets is the list's (`.di-widget-list`, `styles.ts`), so it is the same in any order: 15px between cards, and 30px over a title. A widget gives itself no margin above or below, and its card takes the look every card shares (the rule that begins with `.di-card`). One that has drawn nothing takes no space.

## The layout editor

### Opening and saving

The editor (`ui/dashboard-layout-editor.ts`) is a popover on `<body>` (`#di-layout-editor`). The 🧩 on the profile's status line opens it, right after ⚙ (`.di-status-layout-btn`, with a red dot while `fresh` is not empty). Escape closes it.

It sits outside the dashboard on purpose: the layout is set before an open, so the open loads only the widgets shown. A button in the dashboard would load every widget first.

- Opening it saves the layout with every id `seen`.
- Every change is saved at once and applies at the next open.
- Every widget host carries `data-widget="<id>"`.

### Rows of the list

- Each widget has a switch and a drag handle (≡). Below them are "Reset to default" (default order, all on) and Done. After a reset the button is "Undo reset", which brings back the order and the switches it replaced, until something else is changed.
- The rows come in two groups, "Shown · N" and "Hidden · N" (the latter left out while empty).
- A widget switched off moves to the second group, without a handle. Switched on, it goes back to its place in the order (the order keeps hidden ids where they were).
- A widget locked for the account shows 🔒 and its lock message in place of its switch, and can still be moved. It is never drawn on the dashboard.
- The lock goes by the status line's upload count; there is none before its first check.

Trap: the rows are built once and moved, never rebuilt. A rebuilt list detaches the button just clicked, and the outside-click check then closes the popover.

### Dragging and keys

`ui/layout-editor-drag.ts` uses Pointer Events (taken from Personal Favorite Pages). A shown widget is dragged by its handle with a mouse, a finger or a pen, among the shown ones, the hidden keeping their places in the order.

- The row follows the pointer, the others slide aside, and it settles in 150 ms through `motionMs`.
- The page scrolls near the window's edges.
- Escape or a cancelled pointer slides it home.
- `touch-action: none` is on the handle alone, so the rest of a row still scrolls.
- ↑ ↓ on a focused handle move it a place (`aria-keyshortcuts`).
- A drag starting closes the card.

### The map

Beside the list, from a 600px window up, stands a map of the dashboard (`ui/layout-editor-map.ts`, `aria-hidden`).

- It shows each widget that will be drawn (not the hidden or locked ones) as its example picture cut to its shape.
- They are arranged as `arrangeHosts` arranges the hosts: two halves to a row, a half without a partner across the row, a row as tall as its taller widget.
- Heights are in proportion, from `apps/user-widgets/shared/previews/heights.ts`.
- The row under the mouse or a keyboard focus marks its block. The focus is `:focus-visible`, so not the first switch the editor focuses on opening.

### Widget cards

Each row has a card (`ui/layout-editor-preview.ts`, `#di-layout-preview`) with the widget's `description` and an example picture (`preview.light` / `preview.dark` in its `UserWidgetDef`). The picture is a WebP bundled as a data URL through Vite's `?inline`, because Danbooru's CSP allows images only from itself, its CDN, `data:` and `blob:`.

The card is inside the editor, `position: fixed`: beside it (narrowed to the room there, down to 300px) or, on a narrow screen, by the row.

Each row has an ⓘ before its handle (`.di-layout-editor-info`, `aria-expanded`). It is the card's only way in, so a mouse on its way to a switch or a handle opens nothing.

| Action on the ⓘ | Effect |
| --- | --- |
| Click or tap | Opens the card and keeps it; a second closes it; another row's ⓘ moves it |
| Click elsewhere in the editor | Closes the card and still acts |
| Mouse resting 300 ms | Opens it; another ⓘ's then opens at once |
| Mouse leaving the ⓘ | Closes it after 150 ms, unless a click opened it |
| Keyboard focus | Opens it at once |

The row's controls carry `aria-describedby` while the card is open. On a touch screen, while a card is open, a tap on a row (switch, name or handle) only closes it, switching and moving nothing (the name is the switch's label).

### Changes from another tab

A change saved in another tab reaches this one through the browser's `storage` event (`watchDashboardLayout`, one listener for the page):

- An editor open here closes, since its rows are the old layout.
- The 🧩's dot is redrawn.
- A dashboard on screen follows at once through `setWidgets`: widgets switched on load and mount, those switched off go, the rest move.
- A closed dashboard is left alone (the next open reads the layout).
- One still loading compares the layout again once mounted.

## The widgets

In default order (`registry.ts`). The id is the key in the saved layout.

| id | Title | Width | Locked under |
| --- | --- | --- | --- |
| `glance` | At a glance | `full` | |
| `uploads` | Uploads | `half` | |
| `history` | User History | `half` | |
| `pie` | Distribution | `half` | |
| `popular` | Popular Posts | `half` | |
| `milestones` | Milestones | `full` | |
| `monthly` | Monthly Activity | `full` | |
| `tasteTimeline` | Taste Timeline | `full` | |
| `signature` | Signature Characters | `full` | |
| `uploaderType` | Uploader Type | `full` | 200 uploads |
| `createdTags` | Created Tags | `full` | |
| `tagCloud` | Tag Cloud | `full` | 100 uploads |
| `scatter` | Post Performance | `full` | 300 uploads |

## At a glance

### Three lengths

The dashboard's card has an arrow at its top right that chooses the length. The choice is the viewer's, for every profile, kept in localStorage `di.glance.detail` (`core/glance-detail.ts`) and applied at once, sending nothing. It is the fourth argument of `buildProfileSummary`, `SummaryDetail`. The preview popover's summary has one length whatever the choice is.

| Level | What it says |
| --- | --- |
| **Brief** | One line: since when, the main copyrights and character, the counts by status, and the pace only when it is a warning (no uploads lately, slowed down) |
| **Standard** (the default) | The card's normal text |
| **Detailed** | Standard plus three things, and no copyright or character |

What Detailed adds:

- **Artists**: the artists in the breadth and the one with the most uploads ("…, 1,900 characters and 1,200 artists, most often by X (3%)"). `artistBreadth` reads the rows' artist tags, so this needs fields version 4.
- **Rhythm**: "active on 62% of days (about 4.3 uploads on an active day)", the days with an upload out of those from the first upload to the latest (`uploadRhythm`; 300 uploads and 30 days at least).
- **Week and season**, written whether or not they stand out: "29% on weekends, most often on Thursdays (15%), most active in autumn (Sep–Nov, 26%)" (`weekShares`, `seasonShares`). A clear lean keeps Standard's words.

Detailed also puts an empty line between its two lines, which are paragraphs by then (`ProfileSummary.spaced`).

### The length menu

- The button is `button.di-ps-detail-btn`, `aria-haspopup="menu"`, its label naming the level chosen. It is 24px (36px on a touch screen), with margins that keep the head as tall as its label, so the card and the widgets below stay where they are.
- The list is `.di-ps-detail-menu`, `role="menu"`, three `menuitemradio` buttons with the chosen level ticked. It opens with the focus on that one.
- ↑ ↓ Home End move. A choice, Escape, a press elsewhere or a focus that leaves closes it. Escape stops there, the dashboard staying open.
- The code is `SummaryDetailMenu` / `detailMenu` in `ui/profile-summary-view.ts`, modelled on Personal Favorite Pages' selection menu.

Trap: a press on the arrow or an item does not move the focus (`mousedown` prevented). Safari focuses no pressed button, and the list would close before the click.

### Tag cards

Each copyright or character link of At a glance (the dashboard card and the preview popover's) opens a card of the tag's uploaders (`ui/tag-rank-card.ts`, `#di-tag-rank-card`, `role="tooltip"`). The link carries `data-di-rank-tag` and `aria-describedby`.

- A mouse resting 300 ms opens it, a keyboard focus at once, a phone's first tap. The second tap, on the link or on the card, follows the link.
- Leaving both link and card closes it after 150 ms, as do Escape, a scroll and a tap elsewhere. Escape stops at the card: the dashboard or the pinned popover it is in stays open.
- In the popover the card goes inside it, so the pointer on the card keeps it open.

It shows the user's share of the tag's posts (`/tags.json` `search[name]`) and the uploader ranking from one report: `search[group]=uploader`, `search[group_limit]=200` (Danbooru's most), `<tag> status:any`, 2005 to tomorrow.

Lines shown (`selectRankLines`, `core/tag-uploader-rank.ts`):

| Where the user ranks | Lines |
| --- | --- |
| In the top ten | The top ten |
| Lower, within the 200 | The top three, a gap, and the user with three above and two below |
| Outside the 200 | The top three, the last three and the user |

A report row has a name only (`User#pretty_name`), so the user is found by name. The user's posts come from the report, else the pies' count, else one `user:X <tag>` count.

Each tag is asked once per page within the count TTL. A failed report says so and is asked again. A logged-out viewer is sent no report, and the card says the rankings need a login.

## Uploads

The upload count with its daily average and busiest day, the last year's count and upload habits, taking turns every few seconds (`uploads.ts`). The card's panes under reduced motion are covered in [Styling](styling.md).

## User History

When the user joined, their first and 100th uploads, and every level change since (`history.ts`). Its timeline takes the height its row has: see [Styling](styling.md).

## Distribution

Pie charts of the uploads by copyright, character, artist, favourite copyright, source site, status, rating, commentary, translation, gender and hair (`pie.ts`, `pie-render.ts`, `pie-sweep.ts`, `pie-helpers.ts`). Where the numbers come from: [Counting](counting.md) and [sync strategies](../.claude/rules/sync-strategies.md).

### Changing tab

The slices turn into the new tab's, as the tag dashboard's pie does (500 ms): one that stays moves to its new angles, a new one opens from the top, one that goes closes and is removed. The legend crossfades (350 ms) over the chart's place, which its copy holds unseen.

- Only a render of another tab than the one on screen sweeps. The first chart of the dashboard, a count that arrives for the tab shown and the sub-chart under a legend row are drawn at once.
- A slice that is closing (`closeSlices`, `pie-sweep.ts`) is no slice to the code that looks for them (it loses `danbooru-grass-pie-path`) and takes no pointer: a hover on it would start a transition of its own and leave it on the chart.
- A tab opened for the first time shows "Loading…" and then opens every slice from the top.

### A copyright's or a character's own parts

A mouse on a legend row (a first tap on a touch screen) turns the pie into that tag's own parts, and a box beside it names them with their slices' colours. The other rows of the legend dim, since their colours are not the pie's now.

### Others

In the Copyright and Character tabs a click on Others, the slice or its name, searches the user's posts with none of the tags drawn: `user:X -a -b …` (`shared/others-search.ts`, Taste Timeline's too).

- Ten tags and `user:` are over the limit of a viewer below Gold, for whom Others is a plain name (`fitsViewerTagLimit`).
- The search can find more posts than Others counts. A post of two of the tags is in both their counts, and Others is what the counts leave of the uploads.
- The other tabs' Others is not searched.

## Popular Posts

The card (`popular-render.ts`) shows one post at a time: Popular this week (the first shown), Most popular of all, or a Random post.

- Each is by rating, with one G / S / Q / E choice for all three, G at first.
- Q and E are shown while NSFW is on, and give way to G when it goes off.
- 🔄 asks for another random post of the rating shown only.
- A week's or a best post whose request failed is drawn as in [Failures](#failures): Try again asks for that choice's posts once more (`askAgain`). A random post that failed says that 🔄 tries again.
- A rating without a post says, for example, "No Sensitive uploads in the last 7 days."
- The week's ↗ searches `user:X order:score age:<1w rating:<r>`.
- The artist, copyright and character tags, five of each at most, are written as Danbooru writes them (`blue_archive`) and wear their category's colour. Each opens `/posts` for that tag alone, without the user's name (`ui/post-tag-lines.ts`, the tag dashboard's card too).

`getTopPostsByType`, `getRecentPopularPosts` and `getRandomPosts` each answer `PostsByRating` (`{g, s, q, e, failed?}`), with one request a rating and two counted terms:

- `user:X order:score rating:<r> status:active`, with `age:<1w` for the week.
- `/posts/random.json?tags=user:X rating:<r> status:active`, a 404 meaning none.

A `recent_popular_posts` value saved as SFW / NSFW (G or S, Q or E) is not drawn: the resource asks anew.

## Milestones

The first upload and every milestone after it (every 1k, 2.5k, 5k, 10k or repdigit), with its date and score (`milestones.ts`, `milestones-render.ts`).

Folded, the cards show their first row. The grid's height is that row's, read from the layout, and **Show more** is there whenever a card stands on a later row: how many fit a row follows the window's width, and a row's height the page's line height, so neither is a fixed number. A `ResizeObserver` reads them again, since the dashboard is drawn before it is shown.

## Monthly Activity

### Rating switches

G / S / Q / E switches sit in the chart's head (`aria-pressed`, not saved), as the scatter plot's.

- With all four on, the bars are the month's total. The month whose tooltip is shown (hover, a tap, a keyboard focus) is drawn cut by rating, its tooltip giving all four counts.
- A click keeps that rating alone, the next clicks add or drop others, and turning the last one off turns all four back on (`nextRatingSelection` in `user-widgets/shared/ratings.ts`, which the scatter's switches use too).
- While some are off, each month's bar is the chosen ratings stacked, General at the bottom, in the Rating pie's colours, on the total's scale (the axis does not move), and the tooltip adds their counts.

`getMonthlyStats` counts the ratings in the open's one row scan (`MonthlyStatEntry.ratings`). The segments are drawn once and a click only moves them, so it sends nothing.

The move takes 300 ms (a d3 transition through `motionMs`, none under reduced motion). A rating turned off shrinks to nothing where it sits, one turned on grows there, and the ones above slide. On leaving all four on, the segments start as the whole bar and the others shrink away. Going back, they grow to the whole bar before the plain bar returns.

Deleted / not deleted was left out on purpose: on a large account the deleted share is too thin to read as a segment.

### The running total

A line over the bars (`.di-monthly-total-line`, in `--di-history-total`, the tag dashboard's Post History colour) has an axis of its own fixed at the right (`.di-monthly-total-axis`, `aria-hidden`).

- The axis top is a round number cut in as many steps as the bars' grid has lines (`totalAxisMax`), so its labels sit on the grid.
- Labels are written short (`compactCount`: "2.5k").
- A key before the switches reads "Cumulative".
- With some ratings off it is the running total of the ratings chosen, on the same axis, moved over 300 ms through `motionMs`.
- A month's tooltip adds "Cumulative: N" (of the ratings shown), a dot marks that month on the line, and a month's `aria-label` gives its total.
- The milestone stars stay at the chart's top, on the tag dashboard too.

The key is the line's switch (`button.di-monthly-total-key`, `aria-pressed`, on at first, not saved). Off, the line and its axis fade out over 250 ms (the axis keeps its room, so the months do not move) and the tooltip leaves the total out.

The [tag dashboard](tag-dashboard.md)'s Post History has the same switch (`button.di-history-total-btn`; the choice outlives a redraw, `TagHistoryView`). There too the strip above turns grey, and the milestone stars stay in their rows at the top, line or not.

### The whole period in a strip

While the months do not fit the card and scroll, a strip at the card's top shows the whole period (`ui/period-strip.ts`, shared with the tag dashboard's Post History): the running total as an area, some years, and a frame on the months in view. Pressing or dragging on it scrolls the chart there.

- It is `aria-hidden`: the chart under it holds everything it shows.
- It follows the ratings chosen as the line does, on the same scale, and turns grey with the running total off.
- It is drawn for the scroll box's width and again when that changes (a `ResizeObserver`). A period that fits has none.

## Taste Timeline

### What it shows

`tasteTimeline`, full width, after Monthly Activity. One column a year (the first four characters of `created_at`, the account's zone, as the monthly chart), filled to 100% with the shares of the copyrights (or, by a switch, the characters) that were some year's top three, with Others above them. It needs two years with uploads.

Each column is stacked by its own year, the most uploaded at the bottom, so the order can differ from year to year. The legend keeps one order, and a tag keeps its colour.

- The copyright / character switch moves each column's boundary from the old kind's height to the new one's, a column after another, over 450 ms through `motionMs`.
- A legend item marks its series and dims the rest while a mouse is on it or its link has a keyboard focus. On a touch screen a first tap marks it and a second follows the link.
- Others is a link too for a viewer whose tag limit takes the search ([Others](#others)). Every link of the legend is of all the years, whichever is chosen.
- The line beside the switch is short ("Uploads by copyright · any year's top 3") so that both fit a phone.

### Compare years

A switch at the top right of the frame (`shared/switch.ts`, used by Uploader Type's "Color all" too; `input.di-switch`). It is off at first, not saved, and kept over a change of kind.

- Each column is as tall as its year's uploads, which are written over it, on an axis of uploads. The shares written in a column stay those of its year.
- `uploadsAxis` (`shared/axis.ts`, the monthly chart's too) takes, of 3 to 5 round steps, those that leave the least room over the tallest.
- A marked series also gives its uploads of each year, over its segment (`.di-taste-marked-count`, 0 for a year without it, Others too). The years' totals are away meanwhile, and another series' share under the number is hidden (`makeRoomForCounts`).
- Only the plot's contents are drawn again, the columns growing or shrinking from where they were (`morphColumns`). The switch keeps the focus, and nothing is sent.

### The year's detail

The latest year is chosen at first; the year buttons under the columns (`aria-pressed`) choose another. That redraws only the detail: the blue marker behind the year (`.di-taste-year-marker`) slides over in 300 ms, and the detail comes in from the side the year lies on.

The detail describes the year by the kind its tab shows alone:

- Its uploads, and how many different tags of the kind they have (a costume or a sub-series counts as a tag of its own).
- Its top three.
- From the second year on, "Up from <the year before>" (`TasteKind.rising`).
- Its best-scored upload.

"Up from" lists the tags among the year's ten most uploaded whose share of the uploads clearly rose: by five points or more, or by one or more and at least doubled (`roseClearly`, `core/taste-timeline.ts`). Three at most, the largest rise first, each with its share then and now ("12.5% → 23.9%"). The part is left out of a year without one.

Two other measures do not work here. On a large account every one of a year's top ten had an upload before, so "first uploaded that year" finds nothing; listing what fell, with where its share went, repeats the rises.

### Shares

- Shares are written to one decimal (`sharePercent`). A whole number is exact, so a share short of all the uploads reads 99.9% at most and a small one `<0.1%`.
- A bar under 38px drops the decimal.
- A year's shares can pass 100% together, a crossover counting for each of its works. So the year's detail writes each tag's uploads before its share (`66 (100%)`).

### Data

`core/taste-timeline.ts` counts years × tags in the open's one row scan (`createYearTagCounter`) and picks the tags (`buildTasteKind`):

- A year's ten most used are checked.
- A tag that implies another is left out as the pies leave it, with the same implication cache.
- At most eight are drawn, by their highest share of a year.

`getTasteTimeline` is null under the local pies' conditions (a sync under way, a gap, rows before fields version 2), and the widget then says so.

While the dashboard's fields backfill runs, the note says the stored posts are being updated, and the widget is drawn again when it ends (At a glance is not). It makes no request but implication lookups the pies have not made, and its resource waits for the pies' when they are loading.

### Arrival in a saved layout

A saved layout that has not seen the widget shows it at its default place, with NEW in the editor and the 🧩's dot. An e2e test checks this.

## Signature Characters

`signature`, full width: see [Signature Characters](signature-characters.md).

## Uploader Type

`uploaderType`, full width, locked under 200 uploads: see [Uploader Type](uploader-type.md).

## Created Tags

The tags this user created, from NNTBot's tag reports, loaded when asked (`created-tags.ts`, `created-tags-render.ts`). A failed load is drawn as in [Failures](#failures).

A report names the updaters of a tag as links to their profiles. A row is the user's when one of the links has their id: a former name can be another account's today, and a short name is part of longer ones. Without an id on the page the whole name is compared. The reports themselves are found by name, the former names included.

An empty tag may have been aliased, its posts now under another name. When that could not be checked, the tag says "Not checked" with "?" for its posts, and the list is not cached, so the next load asks again.

## Tag Cloud

The tags this user uploads more often than Danbooru as a whole does, larger the more they stand out, by category: general, artist, copyright, character (`tag-cloud.ts`). It is locked under 100 uploads. A failed load is drawn as in [Failures](#failures).

## Post Performance

Every upload as a dot by date and score (or general tag count), coloured by rating, with rating and downvote filters (`scatter.ts` and the `scatter-*.ts` files). It is locked under 300 uploads. It starts the fields backfill and shows its progress.

### Under the plot

A line in the canvas's blank bottom (`.di-scatter-foot`) says what the plot answers to ("Drag to list uploads. Click a year to zoom in."; on a touch screen, where a finger scrolls the page, "Tap a year to zoom in.") and names the dashed lines drawn: Joined, Level change, and the day votes were opened to everyone, each only when it is in view. With a year opened the way back and the year stand before the hint.

The count beside the ratings is of what is shown. While a rating, a downvote filter or a marked threshold leaves some out, it says out of how many: "950 of 8,000 uploads" (`shownCount`).

### The line at ten tags

In Tag Count mode the red 10 on the axis opens a box with the uploads under ten tags, by general tags and by tags in all, each a link to its search. Without a year opened the numbers are the account's (`userStats`). With one opened they are that year's, counted from the points (`countUnderTenTags`), and the searches carry `date:<year>-01-01..<year>-12-31`. The count by all tags is the unknown mark when a row of the year was stored before that count was kept.

### Median band

Over the points are drawn the median of each month's visible points (score, or general tag count in Tag Count mode) as a line, and their middle half (Q1 to Q3) as a shaded band, in `--di-link`.

- Months are used while at most 60 are in view, quarters beyond (`bandPeriodFor`; the browser's calendar, as the axis).
- A period with fewer than 10 points breaks the band.
- It follows the rating and downvote filters and the year zoom, and sends nothing (`user-widgets/scatter-bands.ts`, pure).
- A **Median** switch after Score / Tag Count (`aria-pressed`, on at first, not saved) hides it.
