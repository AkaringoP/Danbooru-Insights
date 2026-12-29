# Tag dashboard

The tag dashboard's look, its header, and its two widgets, Top Artists and Popular Posts, held in `apps/tag-widgets/` (`apps/x.ts` means `src/apps/x.ts`). The tag analysis itself is described in [Sync strategies](../.claude/rules/sync-strategies.md).

## The window

It looks as the user dashboard does: a grey window (`--di-window`), and white cards with a border (`.di-card` and the names beside it in `GLOBAL_CSS`). Post History is a card too.

### The header

`tag-dashboard-header.ts`. The name and the dates on the left; Enable NSFW, 🔄, ⚙ and 🗑 on the right, under the dates on a phone.

- 🔄 analyzes the tag again, however few posts are new, as a delta sync (`_updateNow`). The report on screen stays, with the progress beside its dates, until the new one takes its place; a failure leaves it there and says so.
- A dashboard closed meanwhile is not opened again: the button beside the tag's name gets the new report.
- ⚙ opens the settings and closes them, as on the user dashboard. Escape closes them first, the dashboard after.
- 🗑 is here and not in ⚙, since it deletes one tag's data and ⚙ sets every tag's.

### The pie's legend

Three columns: swatch, name and share (one decimal, "<0.1%" below that, "≈" before an estimate). The count is in the tooltip of the slice and of its row, since beside the share it cut the names short on a phone.

- A row shows its slice as the slice itself does: resting the mouse on its name, or the first tap on it. A second tap opens the search.
- With a count unknown the whole is unknown too, so the known slices show their counts in place of shares.

## The row and its life cycle

The two widgets are a row of two halves after User Rankings (`#di-tag-widget-row`, one column at 768px and below). On an artist's page Popular Posts is alone and takes the whole row.

- Each is an independent widget in `apps/tag-widgets/` with `mount…(host, options)` → `{destroy}`.
- The app ends them before each of its progressive redraws and mounts them again.
- The app keeps their data (once per analysis or open), so a redraw sends nothing.

## Top Artists

`top-artists.ts`. Shown on copyright and character pages, not on an artist's own.

It lists the ten artists with the most posts of the tag: rank / artist / posts (share of the tag's posts).

### Data and requests

1. The list is estimated first from one `/related_tag.json` (category 1, `topArtistsApprox`), leaving out `banned_artist`, `unknown_artist` and `anonymous_artist`.
2. It is then counted at once (`<tag> <artist>`, ten counts, `fetchExactRelatedCounts`) and drawn again in the counted order.

The list is kept on the report (`artistCounts`, `relatedCountsExact.artist`). A lost count leaves it unmarked, to count again. While the list is not marked exact, every count in it is written with "≈", as in the pies.

A small tag's artists are counted from its posts (`countArtistsLocally`; `tag_string_artist` is fetched with them). No report is used, so a logged-out viewer gets the widget too.

## Popular Posts

`popular-posts.ts`. It shows one post at a time.

### What the viewer sees

A menu chooses among:

- the best scored of the last month (the first shown; with none in it the menu moves on to the best of all, unless the viewer picked the month);
- the best scored of all;
- a random post ("Random post", with 🔄 for another).

Each is by rating, as the user dashboard's card:

- G / S tabs, and Q / E while the dashboard's NSFW switch is on (`aria-pressed`).
- G at first; an NSFW rating gives way to G when the switch goes off.
- On a narrow card the tabs go under the menu.
- Active posts only (`rating:<r> status:active`).
- The uploader's name is under the date, in their level's colour, a link to their profile.
- The post's artist, copyright and character tags are links to `/posts` for that tag, in their category's colour, as on the user dashboard's card (`ui/post-tag-lines.ts`).

A rating without a post says so ("No Questionable posts in the last month.").

### Data and requests

There is one `/posts.json` per choice (`popularPostQuery`: two counted terms), kept for the open. The uploader's name and level come in the same answer (`only=…,uploader[id,name,level_string]`).

### Traps

- A random post is asked as `random:1`, never `order:random`, which sorts every post of the tag and timed out on a large one (live 2026-12-22: `original`, 500 after 4 s).
- A request that failed is not a tag without posts: the card says "Could not load the post." and 🔄 asks again. `fetchPopularPost` throws, and only an empty answer moves the month on to the best of all.

## Left out

There is no related tag cloud: the pies show the copyrights and characters, and Danbooru's search page lists the related general tags.
