# Decisions

What was chosen where another way was open, and why, the newest first. A page
about a feature says how it is; this one keeps the choice, so that it is not
made twice by accident. A new one is a row here, with its reason. "Account" and
"user" are the one a dashboard is about; "viewer" is who runs the script.

| Date | Decision | Why |
|---|---|---|
| 2026-12-31 | The closest tag of Signature Characters is the one with the largest part of the uploads it takes, not the largest uploads × share. | A copyright with 3,752 of its 495,733 posts was named, 9,600 uploads short, over one with 75 of the 101 it takes. |
| 2026-12-31 | Signature Characters has a tab for every kind, listed tags or not; it opens on the first with something listed. | A kind's map says what it takes and what is on the way, and a listed artist hid the characters' map. |
| 2026-12-29 | The hourly chart is coloured by fifths of the busiest hour, the lowest fifth in the empty colour. | The owner's choice: it shows when someone is active, so the busy hours should stand out. A cell's tooltip has the exact count. |
| 2026-12-29 | Others opens a search in the Copyright and Character pies and in Taste Timeline, where the viewer's tag limit takes it; the timeline's is of all the years. | The owner's proposal: Gold and above have no limit, so every tag drawn can be left out. All the years, because the other names in that legend open all of theirs. |
| 2026-12-29 | The tags of both dashboards' Popular Posts keep their underscores and open `/posts` for the tag alone, not for the user's posts of it. | The owner's choice. |
| 2026-12-29 | The tag dashboard's pie legend gives a name and a share; the count is in the slice's tooltip, which a first tap opens on a touch screen and a second one follows to the search. | The counts beside the shares left the names no room on a phone. |
| 2026-12-29 | A setting that cannot be taken is said under its field, which stays marked until it is typed in again, not in a toast. | A toast is gone before the value is corrected, and does not say which field it means. |
| 2026-12-29 | The space between widgets belongs to the list, not to each widget. | Each widget had margins of its own, so the gaps changed with the order set in the layout editor. |
| 2026-12-29 | The tag dashboard has a 🔄 that analyzes the tag at once, and its 🗑 stays in the header. | A report under a day old was brought up to date only after many new posts, and 🗑 deletes one tag's data while ⚙ sets every tag's. |
| 2026-12-29 | Taste Timeline stacks each year by that year's uploads, not in the legend's order. | The owner asked for it: a year's favourite is then read off the bottom of its column. A tag is followed over the years by its colour and by marking it in the legend. |
| 2026-12-29 | A tag has one colour in the pie and in Taste Timeline, from the timeline's palette. | A copyright was light blue in one and orange in the other. The pie's old order ran through neighbouring hues that a colour blind reader could not tell apart, and most of its lighter steps cannot carry the timeline's white text. |
| 2026-12-29 | One colour a post status everywhere: Danbooru's blue, red and grey for pending, flagged and deleted, gold for banned, pink for appealed. | A deleted post was red in the pie and grey in the preview, and flagged and deleted were two reds that could not be told apart. Gold and pink were the pair that stayed apart from the rest under simulated colour blindness. |
| 2026-12-29 | The user dashboard's pie changes tab as the tag dashboard's: the slices turn, where the whole chart crossfaded. | The owner asked for the two to match, and the turning shows which slice became which. |
| 2026-12-29 | A tab that replaces a whole block fades the new content in for 160 ms; charts keep their own transitions and the scatter plot has none. | Four tabs changed their content with no sign that the click did anything, beside others that moved. |
| 2026-12-29 | The dashboard still opens only when everything is ready, all at once; the status line says in finer steps what the sync is doing. | An early window with widgets filling in was turned down. |
| 2026-12-29 | A sync says counts and a percent, never the time left. | The owner's choice. An estimate would also jump each time the rate limit pauses the fetch. |
| 2026-12-29 | A sync that stopped short is said on the status line and in the view that asks for a sync, not by a toast. | The toast was gone in 8 s and said the sync would resume by itself, while the view asked for a click. |
| 2026-12-29 | ⚙ 🧩 📋 are away from the status line during a sync, and back at its end, a failed one too. | The owner's choice, after a try with them kept: the line is then the progress alone. |
| 2026-12-29 | On a dark Danbooru page the contribution graph starts dark. A viewer who had picked Light before this was kept apart from the default sees it dark once, and picks Light again. | A white card on a dark page was the default for everyone who never opened the graph's settings, and the two cannot be told apart in what was stored. |
| 2026-12-29 | The month in progress is compared with other months by its daily average ("▼ 5% a day vs November"), and the profile card's monthly line ends at the last whole month. | Its total against a whole month's read as a fall on every day but the last. |
| 2026-12-29 | Folded, the milestones show their first row at its own height, and Show more is there whenever a card is hidden. | A fixed height and a count of cards cut cards on a phone and hid a second row on a narrow window. |
| 2026-12-29 | The interface carries an emoji only where it is a button or a state. | Emoji before titles, labels and list items decorate and say nothing. |
| 2026-12-29 | No em dash anywhere, the CHANGELOG's earlier sections included. | It is the sign most often taken for text nobody wrote. |
| 2026-12-29 | Claude's co-author line stays on every commit, and the README says how the code is written. | The use of AI is stated, not hidden. |
| 2026-12-29 | No CONTRIBUTING.md; the README has a sentence. | One person maintains the script. |
| 2026-12-29 | The version is kept out of the screenshots. | Every release rewrote five large pictures for a number in the footer. |
| 2026-12-29 | CLAUDE.md is a short guide, each feature a page in `docs/`. | At 25,000 words it was loaded whole for every change. |
| 2026-12-28 | Taste Timeline has a Compare years switch that makes each column as tall as its year's uploads. |  |
| 2026-12-28 | With the years compared, a marked series gives its uploads of each year over its segment. |  |
| 2026-12-28 | A Signature Characters kind with nothing listed keeps its map whatever it holds. | It shows what it takes and who is on the way. |
| 2026-12-28 | The count of near uploaders is not compared with the plane's middle. | It read as a count of the dots on the chart, which are a random few. |
| 2026-12-28 | What a successful or running check says is read out only, not shown. | The buttons already show it. |
| 2026-12-28 | A milestone's card names it short, "5k" and not "5,000th". |  |
| 2026-12-28 | A tag's posts and a user's uploads are marked in one set of milestone steps. |  |
| 2026-12-27 | Uploader Type says how many uploaders stand near the account, with no list of them, and the chart stays open on a phone. |  |
| 2026-12-27 | The Version group shows Your version and Newest version on a line each, after Danbooru Profile Customizer's. |  |
| 2026-12-26 | For a tag of more than 1,000 posts the signature share of 10% is divided by one more for each tenfold, chosen out of seven curves. | A flat 10% left nobody holding a tag such as `touhou`; halving or a fixed uploads × share left one of the largest tags with ten holders and more. |
| 2026-12-26 | The copyright `original` can be a signature tag under the same rule as every other copyright. | It was left out as no franchise, but at 1.66 million posts it takes 39,000 uploads and two uploaders held it in the archive's last year. |
| 2026-12-26 | Characters with nothing listed show the user's main character in the lead's place; copyrights do not. | A copyright on 15% of the uploads is nothing rare. |
| 2026-12-26 | The profile card writes, after the signature or main character, the work that character is from, not the user's most uploaded copyright. |  |
| 2026-12-26 | The profile card gets badges, up to four under its lines. |  |
| 2026-12-26 | Major is a gold crown on blue with a gold rim and a gloss, not black and gold. | Black and gold read as dated. |
| 2026-12-26 | A character of 10,000 posts or more with half or more of them uploaded by the user gets the Self-made badge in Major's place. |  |
| 2026-12-26 | Major has sparks along its edge and a still crown (one of six choices); Self-made's crown still flashes. |  |
| 2026-12-26 | The heads badge's note says "candidates for signature character", the signature character being the one the card names. |  |
| 2026-12-25 | Taste Timeline's year detail lists only the tags whose share clearly rose; the tags first uploaded that year, and what fell with where its share went, were tried and left out. | On a large account every one of a year's top ten had an upload before, and what fell repeated the rises. |
| 2026-12-25 | The account's name in the Signature Characters and Uploader Type sentences is not a link; the similar uploaders and the footer's author stay links. | The profile is the page under the dashboard; the others lead to somebody else's page. |
| 2026-12-25 | Uploader Type leaves the account's deleted and banned uploads out. | The archive the others are counted from holds neither. |
| 2026-12-25 | The widget has no link for taking back an opt-out; the wiki says how. |  |
| 2026-12-25 | Uploader Type counts the account over the sample's year, not over all time. | An account at 61% and 2% in the sample stood at 26% and 9% on its own dashboard, another type with other similar uploaders. |
| 2026-12-25 | Similar uploaders lists three at most, not five. | With their numbers the list was too long. |
| 2026-12-25 | The four type names stay, to be looked at again if readers find them odd. |  |
| 2026-12-25 | A profile card of a user without a signature character names their main character (100 uploads that are 15% or more of theirs), leaving Signature Characters' list rule untouched. | Hardly anybody reaches a signature tag's share of a character as popular as Hatsune Miku. |
| 2026-12-25 | For a user without qualifying synced rows, the profile card finds the signature character from Danbooru. | The card is often opened before any sync. |
| 2026-12-25 | A desktop opens the preview popover by a mouse resting on 📊 by default, with a setting for a 📋 button instead. |  |
| 2026-12-24 | Dots under the mouse fade to their level's colour without swelling or leaning away. |  |
| 2026-12-24 | The rare lines are 100 posts for a character and 50 for an artist. | On the first sample the middle half of the uploaders lies at 7–28% rare on the franchise plane and 12–42% on the original one. |
| 2026-11-16 | Only the cards of a single post ask for the large pictures. | A list or a sync would carry them for nothing. |
| 2026-11-15 | A per-minute request budget in the rate limiter is on hold. |  |
| 2026-11-14 | The monthly history's third way, one count a month, stays although it was never needed. | It is the only one left when the reports fail outright. |

## Without a date

| Decision | Why |
|---|---|
| Monthly Activity does not cut its bars by deleted / not deleted, on purpose. | On a large account the deleted share is too thin to read as a segment. |
| The layout editor sits outside the dashboard on purpose. | The layout is set before an open, so the open loads only the widgets shown; a button in the dashboard would load every widget first. |
| The profile card leaves out the level, join date and upload count. | They are on the profile page beside it. |
| The profile card shows a character or copyright share in place of the deleted share. | The deleted share is near 0 for almost everybody, and At a glance writes it below. |
| The card's months have no `sync_meta.timeZone` check, though the design draft named one. | A zone change moves a month's edge by hours. |
| The Original badge is plain and classic, there or not, with no tiers and no effects. |  |
| The badges have effects only, no ornaments such as gems or wings, which were drawn and taken out. |  |
| A new version is looked for every five minutes at most, not once a day. | Once a day was too slow. |
| The birthday blobs are drawn from Blobmoji and not after Google's Emoji Kitchen blob. | Those stickers have no open licence. |
| The general queue's cap (4.5 req/s, burst 1) stays although the "about 50 per 10 s" candidate it was set below is ruled out. |  |
| The tag dashboard has no related tag cloud (left out of the design draft). | The pies show the copyrights and characters, and Danbooru's search page lists the related general tags. |
| The indexes an older copy of the script puts back are left in the database. | Removing them makes that copy raise the version again on every load. |
