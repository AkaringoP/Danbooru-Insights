# Update notice

This page covers the **Version** group of the ⚙ popovers and how a new release is found. The code is in `ui/update-notice.ts` and `core/update-check.ts` (`core/x.ts` means `src/core/x.ts`).

## What the viewer sees

Both dashboards' ⚙ popovers end with a **Version** group (`updateNoticeGroup`), put before the Cancel / Save row.

- **Your version** and **Newest version** are on a line each. It shows "…" while the first check runs and "Unknown" when none came back.
- When the running version is ahead of the list, it stands for both.
- **Install X** and **Check again** are equal halves of one row. Each is one element throughout, so the focus stays and nothing moves.
- **Check again** is `aria-disabled` while a check runs.
- While there is nothing newer, **Install** is a link without an address, `aria-disabled`, reading "Up to date", or "Install" when no check has told.
- Under them, only after a check that failed: "Could not check just now. Try again later."

What else a check says is read out only (`role="status"`, `.di-update-state--read`), since the buttons show it: "Version X is available.", "You have the newest version.", "Checking…".

## When a newer version exists

- Install (`a.di-update-install`) opens the script's own install address in a new tab, where the userscript manager asks to install.
- That address is `SCRIPT_INSTALL_URL`: the header's `@downloadURL`, given to the code as `__SCRIPT_URL__` by `vite.config.ts` from `scriptInstallUrl` in `version.ts`.
- Beside "Newest version" stands **What's new**: the release's section of the CHANGELOG on GitHub's `main` (`releaseNotesUrl`).
- The ⚙ carries a red dot and says so in its label (`markUpdateOn`, `.di-update-dot`). A check that comes back later marks the ⚙ on screen.

Each release's heading in the CHANGELOG has `<a id="v10.2.0"></a>` above it, an anchor of the version alone. The heading's own anchor ends with a title that an older copy of the script cannot know. A test asks this anchor of the current version.

## Where the newest version comes from

It cannot be asked from GitHub: Danbooru's CSP lets the page fetch from Danbooru alone, and the script has no `GM_*` grant. It is read from Danbooru instead (`core/update-check.ts`).

- The source is the first post of the script's forum topic (`APP_FORUM_POST_ID`, 417969, the author's introduction). The post's `id` and `creator_id` are checked.
- The post has a **Latest edits** section, which the author brings up to date with each release (a line per release starting "Version 10.0.0").
- The highest version named there is the latest (`sectionOf`, `latestListed`). "Version X.Y.Z" and "vX.Y.Z" count, two parts are read as X.Y.0, and a bare number is not a version.
- Without that heading, the **Versions** list below it is read.
- A post with neither leaves the version unknown (no "Up to date").

**A release shows as an update only once it is written under Latest edits in that post.** A version written there before it is released would show too.

## Requests and storage

One request every five minutes at most for each browser (`CHECK_MS`): `/forum_posts/417969.json?only=id,creator_id,body`. Once a day is too slow.

| When a check happens | Detail |
|---|---|
| Four seconds after a profile or tag page starts | Behind the page's own requests (`rateLimiter.group(2)`) |
| As a ⚙ opens (`checkOnOpen`) | Joins a check under way, and asks at once after one that failed |
| Every press of Check again | Reads the real post |

- `di.update.check` in localStorage is claimed before the request is sent.
- A failure keeps what was known.
- What is kept is the version read, compared with the running one when read, so the notice is gone once the update is installed.
- Only the version's digits are used, never the post's text.

## Trying it on a phone

A test build (`__TEST_BUILD__`, the dev variant, not in a release) opened at `/profile#di_update_test` takes 99.1.0 as just listed. Check again reads the real version.

## Related

The popovers' Cancel is Danbooru's red-4 on the dark theme, for contrast (the colour before it measured 3.8:1).
