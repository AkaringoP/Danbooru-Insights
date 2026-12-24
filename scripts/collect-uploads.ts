#!/usr/bin/env node
// Collects Danbooru's uploads into the upload archive, one file a UTC day.
//
// Usage:
//   node scripts/collect-uploads.ts --out <dir> --from 2025-12-01
//     [--to <day>] [--lag-days 7] [--max-days <n>] [--max-minutes <n>]
//     [--interval-ms 1000] [--user-agent <text>] [--dry-run]
//
// It keeps the posts that are neither deleted nor banned when it reads
// them, and reads every day from `--from` to `--to` (default: the newest day at
// least `--lag-days` old) that `<dir>` does not hold yet, oldest first, and
// writes `<dir>/<Recap year>/<day>.json.gz` (scripts/collector/day-file.ts).
// A day is written whole or not at all, so a run that stops is continued
// by running it again. A day is read once: what changes on a post later is
// not followed, and the file says when it was read.
//
// Requests go out one at a time with a pause after each answer, never
// shorter than a second, and a refusal slows the run down and then ends it
// (scripts/collector/pacing.ts). They are made with the system's curl, as
// the Upload Bounty collector's are: Danbooru's edge is known to refuse
// Node's own client on some requests.

import {execFile} from 'node:child_process';
import {mkdir, readdir, rename, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {parseArgs, promisify} from 'node:util';
import {gzipSync} from 'node:zlib';

import {
  type ApiPost,
  COLLECT_POST_FIELDS,
  dayFilePath,
  daySearch,
  latestCollectableDay,
  missingDays,
  toDayFile,
} from './collector/day-file.ts';
import {
  decide,
  DEFAULT_PACING,
  initialPacing,
  type PacingConfig,
  type PacingState,
  type ResponseInfo,
} from './collector/pacing.ts';

const ORIGIN = 'https://danbooru.donmai.us';
const PAGE_SIZE = 200;
const REQUEST_TIMEOUT_S = 30;
const MIN_INTERVAL_MS = 1000;
// Names the collector and where its code is, so Danbooru's operators can
// tell whose requests these are.
const USER_AGENT =
  'DanbooruInsights-collector/1 (github.com/AkaringoP/Danbooru-Insights)';
const HEADER_FORMAT =
  '\n%{http_code}\n%header{retry-after}\n%header{cf-mitigated}\n%header{x-rate-limit}';

const run = promisify(execFile);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Ends the run: Danbooru refused, or a request kept failing. */
class StopRun extends Error {}

interface Session {
  config: PacingConfig;
  pacing: PacingState;
  userAgent: string;
  /** No request starts before this time (ms since the epoch). */
  nextAt: number;
  requests: number;
}

async function curl(url: string, userAgent: string) {
  const args = ['-sS', '-g', '--compressed', '-m', `${REQUEST_TIMEOUT_S}`];
  args.push('-A', userAgent, '-w', HEADER_FORMAT, url);
  try {
    const {stdout} = await run('curl', args, {maxBuffer: 256 * 1024 * 1024});
    const lines = stdout.split('\n');
    const [status, retryAfter, cfMitigated, rateLimit] = lines.slice(-4);
    const info: ResponseInfo = {
      status: Number(status) || 0,
      retryAfter: retryAfter || undefined,
      cfMitigated: cfMitigated || undefined,
      rateLimit: rateLimit || undefined,
    };
    return {info, body: lines.slice(0, -4).join('\n')};
  } catch {
    return {info: {status: 0} as ResponseInfo, body: ''};
  }
}

/** One GET, paced and retried. Returns the parsed JSON of a 200. */
async function getJson(session: Session, url: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    await sleep(Math.max(0, session.nextAt - Date.now()));
    const {info, body} = await curl(url, session.userAgent);
    session.requests++;
    const {decision, state} = decide(
      info,
      attempt,
      session.pacing,
      session.config,
    );
    session.pacing = state;
    if (decision.kind === 'stop') throw new StopRun(decision.why);
    session.nextAt = Date.now() + decision.waitMs;
    if (decision.kind === 'ok') return JSON.parse(body);
    const seconds = Math.round(decision.waitMs / 1000);
    console.warn(`  ${decision.why}: waiting ${seconds} s (try ${attempt})`);
  }
}

function postsUrl(day: string, beforeId: number | null): string {
  const query = new URLSearchParams({
    tags: daySearch(day),
    limit: `${PAGE_SIZE}`,
    only: COLLECT_POST_FIELDS.join(','),
  });
  if (beforeId !== null) query.set('page', `b${beforeId}`);
  return `${ORIGIN}/posts.json?${query}`;
}

/** Every post of the day, newest first, a page at a time. */
async function fetchDayPosts(session: Session, day: string) {
  const posts: ApiPost[] = [];
  let beforeId: number | null = null;
  for (;;) {
    const page = (await getJson(session, postsUrl(day, beforeId))) as ApiPost[];
    if (!Array.isArray(page)) throw new StopRun('a page that is not a list');
    posts.push(...page);
    if (page.length < PAGE_SIZE) return posts;
    beforeId = Math.min(...page.map(post => post.id));
  }
}

/** Danbooru's own count of the day, null when it gave none. */
async function fetchDayCount(session: Session, day: string) {
  const query = new URLSearchParams({tags: daySearch(day)});
  const url = `${ORIGIN}/counts/posts.json?${query}`;
  const reply = (await getJson(session, url)) as {counts?: {posts?: unknown}};
  const count = reply.counts?.posts;
  return typeof count === 'number' ? count : null;
}

async function collectDay(session: Session, outDir: string, day: string) {
  const startedAt = Date.now();
  const before = session.requests;
  const posts = await fetchDayPosts(session, day);
  const readTo = new Date().toISOString();
  const count = await fetchDayCount(session, day);
  const readFrom = new Date(startedAt).toISOString();
  const file = toDayFile(day, posts, {readFrom, readTo, count});
  const path = join(outDir, dayFilePath(day));
  await mkdir(dirname(path), {recursive: true});
  const bytes = gzipSync(JSON.stringify(file), {level: 9});
  await writeFile(`${path}.tmp`, bytes);
  await rename(`${path}.tmp`, path);
  const seconds = Math.round((Date.now() - startedAt) / 1000);
  const mismatch =
    count !== null && count !== file.total ? ` (count says ${count})` : '';
  console.log(
    `${day}: ${file.id.length} of ${file.total} posts kept${mismatch}, ` +
      `${session.requests - before} requests, ${seconds} s, ` +
      `${Math.round(bytes.length / 1024)} KB`,
  );
}

/** The days `<outDir>` already holds, whatever folder they are in. */
async function storedDays(outDir: string): Promise<Set<string>> {
  const days = new Set<string>();
  const folders = await readdir(outDir, {withFileTypes: true}).catch(() => []);
  for (const folder of folders.filter(entry => entry.isDirectory())) {
    for (const name of await readdir(join(outDir, folder.name))) {
      const match = /^(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(name);
      if (match) days.add(match[1]);
    }
  }
  return days;
}

function readOptions() {
  const {values} = parseArgs({
    options: {
      out: {type: 'string'},
      from: {type: 'string'},
      to: {type: 'string'},
      'lag-days': {type: 'string', default: '7'},
      'max-days': {type: 'string'},
      'max-minutes': {type: 'string'},
      'interval-ms': {type: 'string', default: `${MIN_INTERVAL_MS}`},
      'user-agent': {type: 'string', default: USER_AGENT},
      'dry-run': {type: 'boolean', default: false},
    },
  });
  if (!values.out || !values.from) {
    throw new Error('--out <dir> and --from <YYYY-MM-DD> are required');
  }
  const newest = latestCollectableDay(new Date(), Number(values['lag-days']));
  return {
    outDir: values.out,
    from: values.from,
    to: values.to && values.to < newest ? values.to : newest,
    maxDays: Number(values['max-days'] ?? Infinity),
    maxMs: Number(values['max-minutes'] ?? Infinity) * 60_000,
    intervalMs: Math.max(MIN_INTERVAL_MS, Number(values['interval-ms'])),
    userAgent: values['user-agent'],
    dryRun: values['dry-run'],
  };
}

async function main(): Promise<number> {
  const options = readOptions();
  const have = await storedDays(options.outDir);
  const days = missingDays(options.from, options.to, have).slice(
    0,
    options.maxDays,
  );
  console.log(
    `${days.length} days to read, ${options.from} to ${options.to}, ` +
      `one request every ${options.intervalMs} ms at most`,
  );
  if (options.dryRun) {
    console.log(days.join(' '));
    return 0;
  }
  const config = {...DEFAULT_PACING, intervalMs: options.intervalMs};
  const session: Session = {
    config,
    pacing: initialPacing(config),
    userAgent: options.userAgent,
    nextAt: 0,
    requests: 0,
  };
  const startedAt = Date.now();
  let done = 0;
  try {
    for (const day of days) {
      if (Date.now() - startedAt > options.maxMs) {
        console.log('Out of time: the next run continues from here.');
        break;
      }
      await collectDay(session, options.outDir, day);
      done++;
    }
  } catch (error) {
    if (!(error instanceof StopRun)) throw error;
    console.error(`Stopped: ${error.message}. The next run continues.`);
    return 1;
  } finally {
    const {refusals} = session.pacing;
    console.log(
      `${done} of ${days.length} days, ${session.requests} requests, ` +
        `${refusals} refusals`,
    );
  }
  return 0;
}

process.exitCode = await main();
