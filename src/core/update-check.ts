/**
 * Whether a newer version of the script has been announced.
 *
 * Danbooru's CSP lets the page fetch from Danbooru alone, and the script
 * has no `GM_*` grant, so GitHub cannot be asked. The author announces a
 * release in the script's forum topic ("Pushed Version 10.0.0 …"), which
 * the page can read: the highest version in the author's own posts there
 * is the latest announced. A release that is not announced there is not
 * noticed (the userscript manager's own update check still installs it).
 *
 * One request a day for each browser (`di.update.check` in localStorage,
 * claimed before it is sent, so two tabs do not both ask). What is kept is
 * the version announced, compared with the running one when read: once
 * the update is installed the notice is gone without another request.
 */
import {createLogger} from './logger';
import type {RateLimitedFetch} from './rate-limiter';
import {APP_AUTHOR_ID, APP_FORUM_TOPIC_ID, APP_VERSION} from '../version';

const log = createLogger('UpdateCheck');

declare const __SCRIPT_URL__: string;

/** Where the userscript manager installs the script from. */
export const SCRIPT_INSTALL_URL: string = __SCRIPT_URL__;

const STORAGE_KEY = 'di.update.check';
const DAY_MS = 24 * 60 * 60 * 1000;
/** A check that failed is tried again after an hour, not a day. */
const RETRY_MS = 60 * 60 * 1000;
/** The page's own requests go first. */
const START_DELAY_MS = 4000;
/** The author's newest posts in the topic that are read. */
const POSTS_READ = 20;

type VersionParts = [number, number, number];

/** A newer version than the running one, and the post that announced it. */
export interface AvailableUpdate {
  version: string;
  /** The forum post to read about it. */
  postId: number;
}

interface StoredCheck {
  /** When the last check was claimed. */
  at: number;
  version?: string;
  postId?: number;
}

interface ForumPostRow {
  id?: unknown;
  creator_id?: unknown;
  body?: unknown;
}

/** `10.2.0` as numbers, or null for anything else. */
function parseVersion(text: string): VersionParts | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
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
 * The versions a post names as a release: "Version 10.2.0" or "v10.2.0",
 * at a sentence's end too. A bare number (a library's, a browser's) is not
 * one, nor a number of four parts.
 */
export function versionsNamed(body: string): string[] {
  const found: string[] = [];
  const pattern =
    /(?:\bversion\s+|\bv)(\d{1,3}\.\d{1,3}\.\d{1,3})(?!\d|\.\d)/gi;
  for (const m of body.matchAll(pattern)) found.push(m[1]);
  return found;
}

/**
 * The highest version the author's posts name, and the newest of those
 * posts that names it (the posts come newest first). Posts by anybody
 * else are not read, whatever the search returned.
 */
export function latestAnnounced(
  posts: readonly ForumPostRow[],
  authorId: number,
): AvailableUpdate | null {
  let best: AvailableUpdate | null = null;
  for (const post of posts) {
    if (post.creator_id !== authorId || typeof post.id !== 'number') continue;
    if (typeof post.body !== 'string') continue;
    for (const version of versionsNamed(post.body)) {
      if (!best || compareVersions(version, best.version) > 0) {
        best = {version, postId: post.id};
      }
    }
  }
  return best;
}

function readStored(): StoredCheck | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredCheck> | null;
    if (!value || typeof value.at !== 'number') return null;
    const stored: StoredCheck = {at: value.at};
    if (
      typeof value.version === 'string' &&
      parseVersion(value.version) &&
      typeof value.postId === 'number'
    ) {
      stored.version = value.version;
      stored.postId = value.postId;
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
 * The announced version that is newer than the running one, from the last
 * check; null when there is none or nothing was checked yet.
 */
export function availableUpdate(): AvailableUpdate | null {
  const stored = readStored();
  if (!stored?.version || stored.postId === undefined) return null;
  return compareVersions(stored.version, APP_VERSION) > 0
    ? {version: stored.version, postId: stored.postId}
    : null;
}

/** Whether a check has ever come back (so "up to date" can be said). */
export function updateCheckKnown(): boolean {
  return readStored()?.version !== undefined;
}

const listeners = new Set<() => void>();

/** Calls `listener` each time a check comes back; returns its removal. */
export function onUpdateChecked(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The search for the author's newest posts in the script's topic. */
export function updateCheckUrl(): string {
  return (
    `/forum_posts.json?search[topic_id]=${APP_FORUM_TOPIC_ID}` +
    `&search[creator_id]=${APP_AUTHOR_ID}&limit=${POSTS_READ}` +
    '&only=id,creator_id,body'
  );
}

/**
 * Asks the forum topic now and keeps the answer. A failure keeps what was
 * known and lets the next page try again after an hour.
 */
export async function checkForUpdate(
  rateLimiter: RateLimitedFetch,
  now: number = Date.now(),
): Promise<void> {
  const before = readStored();
  // Claimed first: another tab opened meanwhile does not ask too.
  writeStored({...before, at: now});
  try {
    const resp = await rateLimiter.fetch(updateCheckUrl());
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const posts: unknown = await resp.json();
    if (!Array.isArray(posts)) throw new Error('The reply is not a list');
    const latest = latestAnnounced(posts as ForumPostRow[], APP_AUTHOR_ID);
    // No version named at all is an answer too: nothing newer is known.
    writeStored(
      latest
        ? {at: now, version: latest.version, postId: latest.postId}
        : {at: now, version: APP_VERSION, postId: 0},
    );
    for (const listener of listeners) listener();
  } catch (e) {
    log.warn('Update check failed', {error: e});
    writeStored({...before, at: now - DAY_MS + RETRY_MS});
  }
}

/** Whether the last check is a day old (or there was none). */
export function updateCheckDue(now: number = Date.now()): boolean {
  const stored = readStored();
  if (!stored) return true;
  const age = now - stored.at;
  return age < 0 || age >= DAY_MS;
}

/**
 * Checks once a day, a few seconds after the page's own requests started,
 * behind them in the limiter's queue.
 */
export function scheduleUpdateCheck(rateLimiter: RateLimitedFetch): void {
  if (!updateCheckDue()) return;
  setTimeout(() => {
    // Another tab may have asked meanwhile.
    if (!updateCheckDue()) return;
    void checkForUpdate(rateLimiter.group(2).limiter);
  }, START_DELAY_MS);
}
