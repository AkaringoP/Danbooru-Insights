# Signature Characters

The pies ask what share of the user's uploads a tag is. This widget asks what share of a tag's posts on Danbooru the user uploaded.

It is the `signature` widget, full width, after Taste Timeline. The rules are in `core/signature-tags.ts` (pure); the map is `signature-map.ts`. `core/x.ts` means `src/core/x.ts`.

## Which tags are listed

| List | Uploads needed | Share of the tag's posts needed |
|---|---|---|
| **signature** | 100 | 10%, less for a tag of more than 1,000 posts |
| **mostly theirs** | 50 | 50% |

A tag that meets both is a signature tag.

For a tag of more than 1,000 posts, `signatureShare` divides the 10% by one more for each tenfold:

| Posts | Share needed |
|---|---|
| 10,000 | 5% |
| 100,000 | 3.3% |
| 1,000,000 | 2.5% |

Why this curve:

- At a flat 10% nobody held a tag such as `touhou`: a million posts take 100,000 uploads.
- The number of uploads needed still grows with the tag, so a larger tag is never the easier one.
- Halving the share with each tenfold, or asking for a fixed uploads × share, left one of the largest tags with ten holders and more in one year of the upload archive.
- The copyright `original` follows the same rule, although it is no franchise: at 1.66 million posts it takes 39,000 uploads, and in the archive's last year two uploaders held it.

## Order, counting and which tags are left out

- Both lists are in the order of the uploads times the share (`weight`). By uploads alone `producer_(idolmaster)`, at 15%, led over a character at 36%. A weighted sum of the two hangs on the most uploaded tag.
- The first tag of the first list that has one leads the widget.
- Deleted uploads count on both sides. A tag's `post_count` keeps its deleted posts (`Post#update_tag_post_counts` follows tag changes only; danbooru `f7128f8`).
- The share is clamped by `posts = max(post_count, uploads)`.
- A tag that implies another (a costume, a part of a series) is left out as the pies leave it, with the same implication cache.

## What the viewer sees

There are tabs Character / Copyright / Artist, whether or not a kind has a tag in a list: one without shows its map ("A kind with nothing listed" below). The first tab with a listed tag, or with a main character, is the one opened, else the characters. The artists need fields version 4: below it they have no tab.

From top to bottom:

1. **The lead tag:** its picture, the share large, and "NN% of everything Danbooru has of \<tag> was uploaded by \<name>". Then a bar, its uploads of its posts, the first upload's day and, for a logged-in viewer, the user's place among the tag's uploaders (from the tag's rank card report).
2. **Three totals:** the tags in each list (a list without one is left out), and the uploads with at least one listed tag, counted per upload.
3. **The two lists**, three rows each, with "Show all N".
4. **The map.**

The name in the sentence is in its level colour and is a `span`, not a link: the profile is the page under the dashboard. Uploader Type's sentence is the same. The similar uploaders and the footer's author stay links, because they lead to somebody else's page.

A character's name is written with capitals (`characterLabel`, see "Words and numbers" in [Styling](styling.md)); copyrights and artists are written as Danbooru writes them. Shares are rounded down (`sharePercent` in `utils.ts`, the rank card's too), so 100% is all of the posts.

A row's tag link opens the uploader rank card, as At a glance's links do. Inside an open dialog the card goes in the dialog, because the top layer covers the rest.

## The whole list

"Show all N" opens the list in a window over the dashboard (`ui/list-dialog.ts`). Opened in place, a list of dozens pushed the dashboard away, and closing it left the viewer below the widget.

- It is a native modal `<dialog>` put in the widget's host, so the theme and the delegated rank cards reach it.
- It scrolls inside and has a history entry of its own.
- ×, a click outside, Escape and the browser's back close it and not the dashboard.
- The click outside must also have begun outside: a drag out of the list does not close it.

## The map

The map (`signature-map.ts`, SVG, `aria-hidden`: the lists hold the same tags) shows every tag with 20 or more uploads and a known post count.

- Posts on Danbooru run across (log) and the share runs up (square root).
- The area where a tag is listed is tinted (`shareNeeded`). Its edge falls to the right of 1,000 posts, as the signature share does.
- The listed dots are blue, and the rows shown at first are numbered.
- Every mark is 3:1 or more against the frame on both themes. On the dark theme the listed dots take the link blue and their numbers the frame's colour, because the chosen-tab blue is 2.6 there.
- The dot nearest to the pointer says its tag (its edge within 12 px of a mouse, 24 of a tap). A press elsewhere or a scroll closes a finger's tip.
- An axis label that would run into the one before is left out.
- When the kind has more tags than are asked (250), the key says "the N most uploaded".
- At 768px and below the map is behind "Show the map".

## A kind with nothing listed

It says the conditions, with the shares a large tag takes, and names the closest tag: the one with the largest part of the uploads a tag of its size takes (`progress`, by the map's boundary). Uploads × share would name a very large tag with thousands of uploads and thousands more to go.

It keeps its map whatever it holds, to show what it takes and who is on the way. Beside a list the map still takes three dots (`MAP_MIN_DOTS`).

- With fewer than ten tags of 20 uploads, the map is filled up to ten with the next most uploaded ones from 5 uploads (`mapCandidates`).
- Their post counts are in the same request.
- Its key names the tinted area in place of the two dots.
- Without a dot its sizes run to 100,000 posts.

### The main character

Characters with nothing listed show the user's **main character** in the lead's place (`SignatureKindData.main`; the [profile card](profile-card.md)'s conditions, `isMain`).

It has the same picture and place among the uploaders, its share of the user's uploads ("29% of the uploads by X are of Hatsune Miku.") and a line saying what makes one and why it is not a signature one.

This is for characters only: a copyright on 15% of the uploads is nothing rare.

## Data and requests

### Uploads

They come from the open's row scan (`createSignatureScan`): each row's character, copyright and artist tags as numbers, its id, its score and whether it can picture a tag. The rows are let go after the scan.

### Post counts

- From `/tags.json?search[name_comma]`: 80 names a request, at most 250 tags a kind, the most uploaded first.
- Kept a day in piestats `signature_sizes`; only the missing ones are asked (`tagSizes`).
- A batch that failed is asked once more unless the answer cannot change. The first batch lost ends the run, what the others answered is saved all the same, and the failure is thrown.
- `/tags.json` also returns a tag with no posts left (renamed or aliased since the sync) with `post_count: 0`. That is no count: the tag is left out of the lists and the map, and a saved 0 is not trusted.
- The names asked that got no count are kept beside the counts (`none`) and not asked again that day, so that one lost request for them does not fail a call whose counts are all at hand.

### The picture

It is picked from the rows, with no search: rating g and not banned. The higher score wins, then the newer.

For a character:

- It is an upload of that character alone, of those with the fewest character tags. Costume tags share its base name, and the tags that imply it are its forms: every `rover_(wuthering_waves)` post carries `male_rover_…` or `female_rover_…` (`fetchSubTagsForParents`, the pies' own cached lookup).
- An upload with no copyright but those on half or more of its uploads goes before a crossover of the character alone.
- One with somebody else is never taken (in a `solo` one the other may be the one drawn), so a character without such an upload has no picture.

One `id:a,b,c` lookup (a free metatag) asks up to three posts, or twenty for a character. The best group with an image gives its first `solo` post, else its first. The rows do not hold `solo`, so the lookup asks the general tags.

## Loading and redrawing

- The widget loads after it is mounted (no resource: `needs` is empty), so the dashboard does not wait for its dozen requests. It shows "Counting…", then the widget, or `loadFailedView` with a Try again.
- It is null under the local pies' conditions, as Taste Timeline is.
- It is counted again when the dashboard's fields backfill ends. What is drawn stays meanwhile, and stays when that count fails. The later of two loads wins.
- The tab being read and whether the map is open are kept over a new drawing.
- `SignatureView`, one per host, holds that state, the one `resize` listener and the lead picture's lookup, which is asked once a kind.
