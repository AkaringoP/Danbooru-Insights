/**
 * Single source of truth for the userscript version. Imported by both
 * `vite.config.ts` (to fill the `@version` field in the userscript header)
 * and the runtime UI (the dashboard footer credit line).
 *
 * Bump this when releasing a new version — nothing else needs to change.
 */
export const APP_VERSION = '10.2.2';

/** GitHub repository URL shown next to the version in the dashboard footer. */
export const APP_REPO_URL = 'https://github.com/AkaringoP/Danbooru-Insights';

/** Author credit shown in the dashboard footer. */
export const APP_AUTHOR = 'AkaringoP';

/** The author's Danbooru user id. */
export const APP_AUTHOR_ID = 701499;

/** Author's Danbooru profile URL. */
export const APP_AUTHOR_URL = `https://danbooru.donmai.us/users/${APP_AUTHOR_ID}`;

/**
 * The first post of the script's forum topic on Danbooru (topic 34968),
 * the author's introduction: its "Latest edits" section names the newest
 * release, which the update notice reads (`core/update-check.ts`).
 */
export const APP_FORUM_POST_ID = 417969;

/**
 * Where the script is installed from: the `build` branch's file, or the
 * `testbuild` one for a development build. Also the header's `@updateURL`
 * and `@downloadURL` (`vite.config.ts`).
 */
export function scriptInstallUrl(dev: boolean): string {
  const branch = dev ? 'testbuild' : 'build';
  return `https://github.com/AkaringoP/Danbooru-Insights/raw/${branch}/danbooruinsights.user.js`;
}
