/**
 * Whether a newer version of the script has been released.
 *
 * Danbooru's CSP lets the page fetch from Danbooru alone, and the script
 * has no `GM_*` grant, so GitHub cannot be asked. The page can read the
 * forum, though: the first post of the script's topic, the author's
 * introduction, ends with "Latest edits" (the newest release) and
 * "Versions" (all of them), which the author brings up to date with each
 * release. The highest version under "Latest edits" is the latest; a
 * release not written there is not noticed (the userscript manager's own
 * update check still installs it).
 *
 * One request every five minutes at most for each browser (`di.update.check`
 * in localStorage, claimed before it is sent, so two tabs do not both ask),
 * sent by a page that starts or a ⚙ that opens once the last answer is that
 * old, and one more for each press on "Check again". What is kept is the
 * version read, compared with the running one when shown: once the update
 * is installed the notice is gone without another request.
 */
import {createLogger} from './logger';
import type {RateLimitedFetch} from './rate-limiter';
import {
  APP_AUTHOR_ID,
  APP_FORUM_POST_ID,
  APP_REPO_URL,
  APP_VERSION,
} from '../version';

const log = createLogger('UpdateCheck');

declare const __SCRIPT_URL__: string;
/** False in a release: what it guards is left out of the bundle. */
declare const __TEST_BUILD__: boolean;

/** Where the userscript manager installs the script from. */
export const SCRIPT_INSTALL_URL: string = __SCRIPT_URL__;

const STORAGE_KEY = 'di.update.check';
/** The post is read again once the last check is this old. */
const CHECK_MS = 5 * 60 * 1000;
/** The page's own requests go first. */
const START_DELAY_MS = 4000;
/** The sections of the post that list releases, the one to read first. */
const RELEASE_HEADINGS = ['latest edits', 'versions'];

type VersionParts = [number, number, number];

/** A newer version than the running one. */
export interface AvailableUpdate {
  version: string;
}

/**
 * The release's section of the CHANGELOG on GitHub. The section carries an
 * anchor of the version alone (`<a id="v10.2.0">`), since its heading ends
 * with a title this older copy cannot know; without one the page opens at
 * its top, where the newest release is.
 */
export function releaseNotesUrl(version: string): string {
  return `${APP_REPO_URL}/blob/main/CHANGELOG.md#v${version}`;
}

interface StoredCheck {
  /** When the last check was claimed. */
  at: number;
  /** The latest version the post listed; none when it listed none. */
  version?: string;
}

interface ForumPostRow {
  id?: unknown;
  creator_id?: unknown;
  body?: unknown;
}

/** `10.2.0` or `10.2` as numbers, or null for anything else. */
function parseVersion(text: string): VersionParts | null {
  const m = /^(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?$/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

/** Above 0 when `a` is the newer version, below when `b` is. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * The versions a text names as a release, each in three parts: "Version
 * 10.2.0", "Version 6.5" or "v10.2.0", at a sentence's end too. A bare
 * number (a library's, a browser's) is not one, nor a number of four
 * parts.
 */
export function versionsNamed(body: string): string[] {
  const found: string[] = [];
  const pattern =
    /(?:\bversion\s+|\bv)(\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)(?!\d|\.\d)/gi;
  for (const m of body.matchAll(pattern)) {
    const parts = parseVersion(m[1]);
    if (parts) found.push(parts.join('.'));
  }
  return found;
}

/**
 * The text under a heading of the post (`h4. Latest edits`), up to the
 * next heading; null when the post has no such heading.
 */
export function sectionOf(body: string, title: string): string | null {
  const lines = body.split(/\r?\n/);
  const heading = /^h[1-6]\.\s*(.*?)\s*$/i;
  const start = lines.findIndex(
    line => heading.exec(line)?.[1].toLowerCase() === title,
  );
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(line => heading.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/**
 * The latest release the author's post lists: the highest version under
 * "Latest edits", or under "Versions" when the post has no such section.
 * Null for another post, somebody else's, or one that lists none.
 */
export function latestListed(post: ForumPostRow): string | null {
  if (post.id !== APP_FORUM_POST_ID || post.creator_id !== APP_AUTHOR_ID) {
    return null;
  }
  if (typeof post.body !== 'string') return null;
  for (const title of RELEASE_HEADINGS) {
    const section = sectionOf(post.body, title);
    if (section === null) continue;
    let best: string | null = null;
    for (const version of versionsNamed(section)) {
      if (!best || compareVersions(version, best) > 0) best = version;
    }
    if (best) return best;
  }
  return null;
}

function readStored(): StoredCheck | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredCheck> | null;
    if (!value || typeof value.at !== 'number') return null;
    const stored: StoredCheck = {at: value.at};
    if (typeof value.version === 'string' && parseVersion(value.version)) {
      stored.version = value.version;
    }
    return stored;
  } catch {
    return null;
  }
}

function writeStored(check: StoredCheck): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(check));
  } catch {
    // Storage unavailable: the next page asks again.
  }
}

/**
 * The listed version that is newer than the running one, from the last
 * check; null when there is none or nothing was checked yet.
 */
export function availableUpdate(): AvailableUpdate | null {
  const stored = readStored();
  if (!stored?.version) return null;
  return compareVersions(stored.version, APP_VERSION) > 0
    ? {version: stored.version}
    : null;
}

/**
 * The newest version known: the listed one, or the running one when it is
 * ahead of the list (a release the post does not name yet). Null while
 * nothing was read.
 */
export function newestVersion(): string | null {
  const listed = readStored()?.version;
  if (!listed) return null;
  return compareVersions(listed, APP_VERSION) > 0 ? listed : APP_VERSION;
}

/** The check under way, one at a time in a tab. */
let running: Promise<void> | null = null;
let failed = false;

/** Whether the last check this page made did not come back with a post. */
export function updateCheckFailed(): boolean {
  return failed;
}

const listeners = new Set<() => void>();

/** Calls `listener` each time a check ends; returns its removal. */
export function onUpdateChecked(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The author's post that lists the releases. */
export function updateCheckUrl(): string {
  return `/forum_posts/${APP_FORUM_POST_ID}.json?only=id,creator_id,body`;
}

/**
 * Reads the post now and keeps the answer; a call while a check runs joins
 * it. A failure keeps what was known.
 */
export function checkForUpdate(
  rateLimiter: RateLimitedFetch,
  now: number = Date.now(),
): Promise<void> {
  running ??= askForUpdate(rateLimiter, now).finally(() => {
    running = null;
    for (const listener of listeners) listener();
  });
  return running;
}

async function askForUpdate(
  rateLimiter: RateLimitedFetch,
  now: number,
): Promise<void> {
  const before = readStored();
  // Claimed first: another tab opened meanwhile does not ask too.
  writeStored({...before, at: now});
  try {
    const resp = await rateLimiter.fetch(updateCheckUrl());
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const post: unknown = await resp.json();
    if (!post || typeof post !== 'object' || Array.isArray(post)) {
      throw new Error('The reply is not a post');
    }
    const latest = latestListed(post as ForumPostRow);
    if (latest) {
      writeStored({at: now, version: latest});
    } else {
      // The post no longer lists a release where it is looked for: nothing
      // is known, which is not the same as being up to date.
      log.warn('The release post lists no version');
      writeStored({at: now});
    }
    failed = false;
  } catch (e) {
    log.warn('Update check failed', {error: e});
    failed = true;
    writeStored({...before, at: now});
  }
}

/** Whether the last check is five minutes old (or there was none). */
export function updateCheckDue(now: number = Date.now()): boolean {
  const stored = readStored();
  if (!stored) return true;
  const since = now - stored.at;
  return since < 0 || since >= CHECK_MS;
}

/**
 * The check a viewer opening a ⚙ waits for: the one under way, a new one
 * when the last one is five minutes old or failed, else null.
 */
export function checkOnOpen(
  rateLimiter: RateLimitedFetch,
  now: number = Date.now(),
): Promise<void> | null {
  if (running) return running;
  return failed || updateCheckDue(now)
    ? checkForUpdate(rateLimiter, now)
    : null;
}

/**
 * Checks when the last check is five minutes old, a few seconds after the page's own requests started,
 * behind them in the limiter's queue.
 */
export function scheduleUpdateCheck(rateLimiter: RateLimitedFetch): void {
  // The notice can be tried on a phone, which has no console: a test build
  // opened at this address takes a newer version as just listed.
  if (__TEST_BUILD__ && window.location.hash === '#di_update_test') {
    writeStored({at: Date.now(), version: '99.1.0'});
  }
  if (!updateCheckDue()) return;
  setTimeout(() => {
    // Another tab may have asked meanwhile.
    if (!updateCheckDue()) return;
    void checkForUpdate(rateLimiter.group(2).limiter);
  }, START_DELAY_MS);
}
