/**
 * Where and how the script runs: what a report needs to tell one set-up from
 * another (issue 83, where the script ran in Firefox's sandbox and nothing in
 * the report said so).
 *
 * Like the rest of dev/, this imports nothing from core/, ui/ or apps/, and
 * reads the libraries by their names, as the apps do.
 */
import {isSandboxed, pageFetch} from '../page-context';

type Loose = Record<string, unknown>;

// A userscript manager gives these to the script, under `@grant none` too.
declare const GM_info: unknown;
declare const GM: unknown;
// The `@require`d libraries.
declare const d3: unknown;
declare const CalHeatmap: unknown;
declare const Dexie: unknown;

export type Line = [label: string, value: string];

function asObject(value: unknown): Loose | null {
  return (typeof value === 'object' || typeof value === 'function') && value
    ? (value as Loose)
    : null;
}

function managerInfo(): Loose | null {
  try {
    if (typeof GM_info !== 'undefined') return asObject(GM_info);
  } catch {
    /* not given */
  }
  try {
    if (typeof GM !== 'undefined') return asObject(asObject(GM)?.info);
  } catch {
    /* not given */
  }
  return null;
}

/** The userscript manager and how it says it runs the script. */
export function scriptManagerLines(): Line[] {
  const info = managerInfo();
  if (!info) return [['Script manager', 'unknown (it gives no GM_info)']];
  const lines: Line[] = [
    [
      'Script manager',
      `${String(info.scriptHandler ?? 'unknown')} ${String(info.version ?? '')}`.trim(),
    ],
  ];
  // Tampermonkey's and Violentmonkey's names for where a script is run.
  for (const [label, key] of [
    ['Sandbox mode', 'sandboxMode'],
    ['Inject into', 'injectInto'],
  ]) {
    if (typeof info[key] === 'string') lines.push([label, String(info[key])]);
  }
  const grants = asObject(info.script)?.grant;
  if (Array.isArray(grants)) {
    lines.push(['Granted', grants.map(String).join(', ') || 'none']);
  }
  return lines;
}

function own(read: () => unknown): Loose | null {
  try {
    return asObject(read());
  } catch {
    return null;
  }
}

function onWindow(name: string): Loose | null {
  return own(() => (window as unknown as Loose)[name]);
}

/** One library: its version when it has one, and where it was found. */
function library(
  label: string,
  mine: Loose | null,
  pages: Loose | null,
  version?: string,
): string {
  const found = mine ?? pages;
  if (!found) return `${label} MISSING`;
  const v = version && typeof found[version] === 'string' ? found[version] : '';
  const name = v ? `${label} ${String(v)}` : label;
  return mine ? name : `${name} (on the page's window only)`;
}

/**
 * The libraries the header `@require`s. In a sandbox they are the script's
 * own globals and not on `window`; d3-cloud alone adds itself to `window.d3`.
 */
export function libraryLine(): string {
  const mine = own(() => (typeof d3 === 'undefined' ? null : d3));
  const pages = onWindow('d3');
  const cloudOf = (lib: Loose | null) => asObject(asObject(lib?.layout)?.cloud);
  return [
    library('d3', mine, pages, 'version'),
    library('d3-cloud', cloudOf(mine), cloudOf(pages)),
    library(
      'cal-heatmap',
      own(() => (typeof CalHeatmap === 'undefined' ? null : CalHeatmap)),
      onWindow('CalHeatmap'),
    ),
    library(
      'Dexie',
      own(() => (typeof Dexie === 'undefined' ? null : Dexie)),
      onWindow('Dexie'),
      'semVer',
    ),
  ].join(', ');
}

/** Whether the page was served to a logged-in viewer; null when unreadable. */
function viewerLoggedIn(): boolean | null {
  const level = Number.parseInt(
    document.body?.dataset.currentUserLevel ?? '',
    10,
  );
  return Number.isNaN(level) ? null : level > 0;
}

export function viewerLine(): string {
  const loggedIn = viewerLoggedIn();
  if (loggedIn === null) return 'unknown (the page does not say)';
  return loggedIn
    ? `logged in (level ${document.body.dataset.currentUserLevel})`
    : 'logged out';
}

/**
 * Whether Danbooru counted a request against a user: its rate limit header
 * lists the buckets it used, `users/<id>` among them for a login
 * (`RateLimiter.build`, danbooru `f7128f8`). Null when the header is absent
 * or unreadable.
 */
export function sentWithLogin(rateLimitHeader: string | null): boolean | null {
  if (!rateLimitHeader) return null;
  try {
    const limits = asObject(JSON.parse(rateLimitHeader))?.limits;
    const keys = Object.keys(asObject(limits) ?? {});
    return keys.length ? keys.some(k => k.startsWith('users/')) : null;
  } catch {
    return null;
  }
}

function loginWords(sent: boolean | null, loggedIn: boolean | null): string {
  if (sent === null) return 'the answer does not say whether with the login';
  if (sent) return 'sent with the login';
  return loggedIn
    ? 'sent WITHOUT the login, though the page is logged in'
    : 'sent logged out';
}

/**
 * One count through the path every request of the script takes: does it go
 * out, and as the viewer the page was served to?
 */
export async function requestLine(): Promise<string> {
  const started = performance.now();
  try {
    const resp = await pageFetch('/counts/posts.json?tags=id%3A1', {
      headers: {Accept: 'application/json'},
    });
    const ms = Math.round(performance.now() - started);
    const challenge = resp.headers.get('cf-mitigated')
      ? ' (Cloudflare challenge)'
      : '';
    const who = loginWords(
      sentWithLogin(resp.headers.get('x-rate-limit')),
      viewerLoggedIn(),
    );
    return `HTTP ${resp.status}${challenge} in ${ms} ms, ${who}`;
  } catch (e) {
    const err = e as Error;
    return `FAILED (${err?.name ?? 'Error'}: ${err?.message ?? String(e)})`;
  }
}

function megabytes(bytes: number | undefined): string {
  if (bytes === undefined) return '?';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(1)} MB`;
}

/** The origin's storage: kept by the browser or not, and how full. */
export async function storageLine(): Promise<string> {
  const storage = navigator.storage;
  if (!storage?.estimate) return 'not reported by this browser';
  try {
    const [persisted, estimate] = await Promise.all([
      storage.persisted ? storage.persisted() : undefined,
      storage.estimate(),
    ]);
    const kept = persisted === undefined ? 'unknown' : persisted ? 'yes' : 'no';
    return `${megabytes(estimate.usage)} of ${megabytes(estimate.quota)} used, persistent: ${kept}`;
  } catch {
    return 'could not be read';
  }
}

/** The lock that keeps two tabs from syncing one user (`core/sync-lock.ts`). */
export function locksLine(): string {
  if (!('locks' in navigator) || !navigator.locks) return 'not in this browser';
  return isSandboxed() ? 'not used in the sandbox' : 'available';
}

function isYear(part: string): boolean {
  return part.length === 4 && Number(part) >= 2005 && Number(part) <= 2100;
}

/**
 * The script's localStorage keys, without naming the other profiles the
 * viewer opened: a report is pasted into a public issue. A key of one of
 * `ownIds` is written whole; the keys of other users are counted by pattern.
 */
export function storageKeyLines(
  entries: Array<[key: string, value: string]>,
  ownIds: string[],
): Line[] {
  const lines: Line[] = [];
  const others = new Map<string, number>();
  for (const [key, value] of [...entries].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const parts = key.split(/[_.:]/).filter(part => /^\d+$/.test(part));
    // Beside one of the own ids a number that reads as a year is one
    // (`di.grass.dec.<user>.uploads.2026`); alone it may be a user's id.
    const own = parts.some(part => ownIds.includes(part));
    const ids = parts.filter(part => !(own && isYear(part)));
    if (ids.some(id => !ownIds.includes(id))) {
      const pattern = key.replace(/(^|[_.:])\d+(?=$|[_.:])/g, '$1<id>');
      others.set(pattern, (others.get(pattern) ?? 0) + 1);
      continue;
    }
    lines.push([
      `  ${key}`,
      value.length > 60 ? `${value.slice(0, 60)}...` : value,
    ]);
  }
  for (const [pattern, count] of others) {
    lines.push([
      `  ${pattern}`,
      `${count} other ${count === 1 ? 'user' : 'users'}`,
    ]);
  }
  return lines;
}
