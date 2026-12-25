/**
 * Single source of truth for the userscript version. Imported by both
 * `vite.config.ts` (to fill the `@version` field in the userscript header)
 * and the runtime UI (the dashboard footer credit line).
 *
 * Bump this when releasing a new version — nothing else needs to change.
 */
export const APP_VERSION = '10.2.0';

/** GitHub repository URL shown next to the version in the dashboard footer. */
export const APP_REPO_URL = 'https://github.com/AkaringoP/Danbooru-Insights';

/** Author credit shown in the dashboard footer. */
export const APP_AUTHOR = 'AkaringoP';

/** The author's Danbooru user id. */
export const APP_AUTHOR_ID = 701499;

/** Author's Danbooru profile URL. */
export const APP_AUTHOR_URL = `https://danbooru.donmai.us/users/${APP_AUTHOR_ID}`;

/**
 * The script's forum topic on Danbooru, where the author announces each
 * release: the update notice reads the versions named there
 * (`core/update-check.ts`).
 */
export const APP_FORUM_TOPIC_ID = 34968;

/**
 * Where the script is installed from: the `build` branch's file, or the
 * `testbuild` one for a development build. Also the header's `@updateURL`
 * and `@downloadURL` (`vite.config.ts`).
 */
export function scriptInstallUrl(dev: boolean): string {
  const branch = dev ? 'testbuild' : 'build';
  return `https://github.com/AkaringoP/Danbooru-Insights/raw/${branch}/danbooruinsights.user.js`;
}
