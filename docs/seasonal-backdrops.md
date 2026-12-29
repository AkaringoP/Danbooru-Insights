# Seasonal and birthday backdrops

This page covers the dashboards' two-week seasonal backdrops and one-day birthday backdrops. The code is in `core/seasons.ts`, `ui/seasonal-backdrop.ts` and `ui/birthday-art.ts` (`core/x.ts` means `src/core/x.ts`).

## Seasons

Four two-week seasons are a data list, `SEASONS` in `core/seasons.ts`. The days are those of the viewer's account time zone (`currentSeason`).

| Season | Days | Falling pieces |
|---|---|---|
| Cherry blossoms | 03-25–04-07 | petals |
| Summer fireworks | 08-01–08-14 | sparks, on dark only |
| Halloween | 10-18–10-31 | leaves |
| Christmas | 12-12–12-25 | snow |

During a season, `applyDashboardTheme` also calls `applySeasonalBackdrop` (`ui/seasonal-backdrop.ts`). Grass is not affected.

## What it draws

- The dashboard window gets `data-di-season`.
- A drawing sits at the top right of its content: a CSS background (an SVG data URL), scrolling with the content.
- The drawing is hidden where it would lie under the header's words: at a browser width of 1120px and below on the user dashboard, 1000px on the tag dashboard.
- A layer of falling pieces (`.di-season-fall`) lies behind everything, in the side gutters.
- On the user dashboard the pieces also fall across the middle (as many again, `MIDDLE_SHARE`), behind the opaque widget cards, so they show in the header and between the widgets.

### Depth of the fall

The pieces are at three distances (`DEPTHS`). Each piece takes one of them by the season's fixed draw, about a third each.

| Distance | Size (of a near one) | Lane duration | Class |
|---|---|---|---|
| Near | 1 | the lane's own | |
| Middle | 0.7 | 1.3 times as long | `.di-season-lane--mid` |
| Far | 0.45 | 1.7 times as long | `.di-season-lane--far` |

The middle and far pieces are also fainter and slower.

## Colours

- The window takes the season's colour (`--di-season-bg`, light and dark each). The widgets keep the light / dark theme's.
- Light seasons darken the muted text to `#6b6b6b` for contrast.
- The tag dashboard's window takes the colour too, with a smaller drawing and the pieces in its margins only. Every text there that sits on the window itself passes AA on each season's colour.
- **Trap:** only a bordered card may paint `--di-bg` on the window. The section heads and the header stand on the season's colour itself.

## Setting and motion

- Both dashboards' ⚙ popovers carry a **Seasonal backdrop** checkbox, on by default (`seasonalBackdrop` in the settings). `bindDashboardThemeChoice` in `ui/theme-palette.ts` binds it with the theme select.
- The popovers are built from `numberSettingHtml` / `settingsGroupHtml` in `ui/popover-utils.ts`: groups under a heading, each setting with its name, its input with a unit, and a hint.
- Under reduced motion the pieces stand still.

## Birthdays

Two one-day backdrops stand beside the seasons (`currentSeason(now, joined)`). A birthday goes before a season, and the user's before Danbooru's. They start at the first anniversary. A 29 February date is kept on the 28th in an ordinary year.

| Backdrop | Day | Where | Drawing |
|---|---|---|---|
| `joinday` | The user's join day | User dashboard | A partying blob in a 本日の主役 sash and a birthday cake |
| `siteday` | Danbooru's, the day of post #1 | Both dashboards | The logo's box in the same sash, and a blob beside it |

- Post #1 is of 2005-05-23 23:35 US Eastern, so its day is 23 May in the Americas and 24 May east of them, as Danbooru's own party hat on it reads it (`PostsHelper#is_danbirthday?`).
- The join date is the profile page's (`YYYY-MM-DD`, already the viewer's zone), kept on the dashboard window as `data-di-joined`. One the page did not give reads as today, which is no anniversary.

### Danbooru's day

- The blob stares at the box on the first open of the day in this browser, whichever dashboard, and laughs on the later ones.
- `greetSiteDay` keeps the year greeted in `di.siteday.greeted`. `data-di-guest` on the window holds the blob for that open.
- The box opens post #1 in a new tab, by a link both headers carry (`siteDayLinkHtml`).
- **Trap:** the link is laid over the drawing on that day only, so a moved box moves `.di-siteday-link` too.

### Garland and confetti

Both birthdays hang a line of flags across the window's top and drop confetti (`.di-season-piece--confetti`). The garland is `--di-season-garland`, a second background layer repeated along the top, smaller on the tag dashboard and at 768px and below. It stays where a narrow window drops the drawing.

## The drawings and their licence

- The drawings are in `ui/birthday-art.ts`.
- The sash's words are glyph outlines, since a viewer's machine may lack a Japanese font.
- The blobs are Blobmoji's: the join day's is its partying face, mirrored, simplified and given the sash, and Danbooru's day's is drawn after its 😮 and 😄, turned to the box.
- Blobmoji is under the Apache License 2.0, with a copy in `third_party/blobmoji/`. README's Credits name it, the sash's font and Danbooru's logo.
- **Do not draw after Google's Emoji Kitchen blob:** those stickers (Gboard, 2021) have no open licence.

## Testing

The e2e harness takes a clock start (`time` in `openDashboard`'s options), which adds `?moved` so the sync stamp follows the clock. A test whose pixels must not follow the run day pins the clock outside the seasons and the birthdays. See [Testing](testing.md).
