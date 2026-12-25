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

import {mkdir, readdir, rename, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {parseArgs} from 'node:util';
import {gzipSync} from 'node:zlib';

import {
  getJson,
  MIN_INTERVAL_MS,
  newSession,
  ORIGIN,
  type Session,
  StopRun,
  USER_AGENT,
} from './collector/client.ts';
import {
  type ApiPost,
  COLLECT_POST_FIELDS,
  dayFilePath,
  daySearch,
  judgeReading,
  latestCollectableDay,
  missingDays,
  toDayFile,
} from './collector/day-file.ts';

const PAGE_SIZE = 200;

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

/**
 * The day's posts and Danbooru's own count of them. Fewer posts than it
 * counts is a wrong answer (a short page that was no last page): the day is
 * read once more, and a second short reading ends the run with nothing
 * written, so that the day is not taken for read. Without a count the posts
 * are written unchecked, with a warning, and no posts at all end the run.
 */
async function readDay(session: Session, day: string) {
  for (let reading = 1; ; reading++) {
    const startedAt = Date.now();
    const posts = await fetchDayPosts(session, day);
    const readTo = new Date().toISOString();
    const count = await fetchDayCount(session, day);
    const worth = judgeReading(posts.length, count);
    if (worth === 'empty') {
      throw new StopRun(`${day}: no posts, and no count from Danbooru`);
    }
    if (worth === 'unchecked') {
      console.warn(
        `  ${day}: Danbooru gave no count, the ${posts.length} posts are ` +
          'not checked against it',
      );
    }
    if (worth !== 'short') return {posts, count, readTo, startedAt};
    const short = `${day}: ${posts.length} posts where Danbooru counts ${count}`;
    if (reading === 2) throw new StopRun(short);
    console.warn(`  ${short}: reading the day again`);
  }
}

async function collectDay(session: Session, outDir: string, day: string) {
  const before = session.requests;
  const {posts, count, readTo, startedAt} = await readDay(session, day);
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

/** The longest a run may be told to go on for: the job ends at 350 minutes. */
const MAX_MINUTES = 300;

/**
 * An option that is a number above 0. A mistyped one must not pass as
 * `NaN`, which every comparison lets through: no pause, no time limit.
 */
function positive(name: string, text: string | undefined, unset: number) {
  if (text === undefined || text === '') return unset;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`--${name} takes a number above 0, not "${text}"`);
  }
  return value;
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
  const lagDays = positive('lag-days', values['lag-days'], 7);
  const newest = latestCollectableDay(new Date(), lagDays);
  return {
    outDir: values.out,
    from: values.from,
    to: values.to && values.to < newest ? values.to : newest,
    maxDays: Math.ceil(positive('max-days', values['max-days'], Infinity)),
    maxMs:
      Math.min(
        MAX_MINUTES,
        positive('max-minutes', values['max-minutes'], MAX_MINUTES),
      ) * 60_000,
    intervalMs: Math.max(
      MIN_INTERVAL_MS,
      positive('interval-ms', values['interval-ms'], MIN_INTERVAL_MS),
    ),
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
  const session = newSession(options.intervalMs, options.userAgent);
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
