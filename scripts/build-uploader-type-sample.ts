#!/usr/bin/env node
// Writes the uploaders Uploader Type compares with, from the upload archive.
//
// Usage:
//   node scripts/build-uploader-type-sample.ts --archive <dir>
//     --not-drawn <file | https URL | none>
//     [--out src/core/uploader-type-sample.ts]
//
// `--not-drawn` (or the environment's `DI_NOT_DRAWN`) is the list of the
// uploaders who asked not to be drawn on other people's charts: a user id a
// line. It is kept outside the repository, which is public and would name
// them (a secret Gist's raw URL, or a file), and the script does not run
// without it: a sample written without the list would draw them again.
// `none` says there is no list. A Gist's address is the one without a
// revision (`…/raw/<file name>`): the Raw button's, with 40 characters after
// `/raw/`, stays at that revision and is refused. No message repeats the
// value given, and an empty list is refused as an answer that went wrong.
//
// `<dir>` is a checkout of the `upload-archive` branch
// (scripts/collect-uploads.ts). It counts the archive's latest 365 days, and
// asks Danbooru, paced as the collector is, for what the archive lacks: the
// characters and artists that are not rare (about 80 requests) and the user
// levels of the uploaders compared. The file it writes holds their ids; the
// widget draws some of them at each open and asks for their names. Run
// `npm run fix` after it.

import {execFile} from 'node:child_process';
import {readdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs, promisify} from 'node:util';
import {gunzipSync} from 'node:zlib';

import {
  RARE_ARTIST_POSTS,
  RARE_POSTS,
} from '../src/core/uploader-type-rules.ts';
import {getJson, newSession, ORIGIN, type Session} from './collector/client.ts';
import {type DayFile, dayFilePosts} from './collector/day-file.ts';
import {
  compareUploaders,
  countPosts,
  type Measured,
  notDrawnSource,
  parseNotDrawn,
  percentiles,
  type Tally,
  twoFigures,
} from './collector/type-sample.ts';

const DAYS = 365;
/** As the widget's own lock: `UPLOADER_TYPE_MIN_UPLOADS`. */
const MIN_UPLOADS = 200;
const PAGE_SIZE = 1000;
const CHARACTER = 4;
const ARTIST = 1;

/** The archive's day files, oldest first. */
async function dayFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const folder of await readdir(dir, {withFileTypes: true})) {
    if (!/^\d{4}$/.test(folder.name)) continue;
    for (const name of await readdir(join(dir, folder.name))) {
      if (name.endsWith('.json.gz')) files.push(join(dir, folder.name, name));
    }
  }
  return files.sort();
}

/** The names of a category's tags with `posts` posts or more. */
async function tagsWith(session: Session, category: number, posts: number) {
  const names = new Set<string>();
  let after = 0;
  for (;;) {
    const query = new URLSearchParams({
      'search[category]': `${category}`,
      'search[post_count]': `>=${posts}`,
      only: 'id,name',
      limit: `${PAGE_SIZE}`,
      page: `a${after}`,
    });
    const page = (await getJson(
      session,
      `${ORIGIN}/tags.json?${query}`,
    )) as Array<{id: number; name: string}>;
    for (const tag of page) names.add(tag.name);
    if (page.length < PAGE_SIZE) return names;
    after = Math.max(...page.map(tag => tag.id));
  }
}

async function levelsOf(session: Session, users: Measured[]) {
  const levels = new Map<number, string>();
  const ids = [...new Set(users.map(user => user.id))];
  for (let i = 0; i < ids.length; i += 100) {
    const query = new URLSearchParams({
      'search[id]': ids.slice(i, i + 100).join(','),
      only: 'id,level_string',
      limit: '100',
    });
    const page = (await getJson(
      session,
      `${ORIGIN}/users.json?${query}`,
    )) as Array<{id: number; level_string: string}>;
    for (const user of page) levels.set(user.id, user.level_string);
  }
  return levels;
}

const three = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The uploaders (user ids) who asked not to be shown: counted among the
 * others, never drawn. Read before anything else, so that a list that cannot
 * be had ends the run at once. Where it is kept is not printed: a secret
 * Gist's address is all that keeps it.
 */
async function notDrawn(raw: string | undefined): Promise<Set<number>> {
  const source = notDrawnSource(raw);
  if (source.kind === 'none') return new Set();
  let text: string;
  if (source.kind === 'file') {
    try {
      text = await readFile(source.path, 'utf8');
    } catch (error) {
      // Not the path: an address written wrongly is read as one.
      const code = (error as {code?: unknown}).code;
      throw new Error(
        `The not-drawn list's file could not be read (${String(code)})`,
      );
    }
    return parseNotDrawn(text);
  }
  try {
    const {stdout} = await promisify(execFile)('curl', [
      '--silent',
      '--show-error',
      '--fail',
      '--location',
      '--max-time',
      '30',
      source.url,
    ]);
    text = stdout;
  } catch (error) {
    // curl's own message would name the address.
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      'The not-drawn list could not be read: ' +
        reason.split(source.url).join('…'),
    );
  }
  return parseNotDrawn(text);
}

/**
 * The options. `parseArgs`' own message repeats the argument it stumbled
 * on, which may be the list's address (a space after `--not-drawn=`).
 */
function options() {
  try {
    return parseArgs({
      options: {
        archive: {type: 'string'},
        'not-drawn': {type: 'string', default: process.env.DI_NOT_DRAWN},
        out: {type: 'string', default: 'src/core/uploader-type-sample.ts'},
      },
    }).values;
  } catch (error) {
    const code = (error as {code?: unknown}).code;
    throw new Error(
      `The options could not be read (${String(code)}). Usage: --archive ` +
        '<dir> --not-drawn <file | https URL | none> [--out <file>]',
    );
  }
}

async function main(): Promise<void> {
  const values = options();
  if (!values.archive) throw new Error('--archive <dir> is required');
  const hidden = await notDrawn(values['not-drawn']);
  const files = (await dayFiles(values.archive)).slice(-DAYS);
  const session = newSession();
  const known = {
    characters: await tagsWith(session, CHARACTER, RARE_POSTS),
    artists: await tagsWith(session, ARTIST, RARE_ARTIST_POSTS),
  };
  console.log(
    `${known.characters.size} characters and ${known.artists.size} artists ` +
      'are not rare',
  );

  const tally: Tally = new Map();
  const days: string[] = [];
  for (const path of files) {
    const file = JSON.parse(
      gunzipSync(await readFile(path)).toString(),
    ) as DayFile;
    days.push(file.day);
    countPosts(tally, dayFilePosts(file), known);
  }
  // A year of days in a row: a folder of the archive left out, or a day
  // missing in it, would pass for a year of another length.
  const span =
    (Date.parse(days.at(-1) ?? '') - Date.parse(days[0] ?? '')) / 86_400_000;
  if (days.length !== DAYS || span !== DAYS - 1) {
    throw new Error(
      `The archive's latest ${DAYS} files are ${days.length} days from ` +
        `${days[0]} to ${days.at(-1)}: not ${DAYS} days in a row`,
    );
  }
  const compared = compareUploaders(tally, MIN_UPLOADS);
  const levels = await levelsOf(session, [
    ...compared.works,
    ...compared.original,
  ]);

  const unknown = [...compared.works, ...compared.original].filter(
    user => !levels.has(user.id),
  ).length;
  if (unknown > 0) {
    console.warn(`${unknown} uploaders without a level: written as Member`);
  }

  const plane = (name: 'works' | 'original') => ({
    uploaders: compared[name].length,
    focus: percentiles(compared[name].map(user => three(user.focus))),
    rare: percentiles(compared[name].map(user => three(user.rare))),
    entries: compared[name]
      .filter(user => !hidden.has(user.id))
      .map(user => [
        user.id,
        twoFigures(user.uploads),
        three(user.focus),
        three(user.rare),
        levels.get(user.id) ?? 'Member',
      ])
      .sort(
        (a, b) => Number(a[1]) - Number(b[1]) || Number(a[2]) - Number(b[2]),
      ),
  });
  const sample = {
    period: {from: days[0], to: days.at(-1), minUploads: MIN_UPLOADS},
    uploads: percentiles(compared.uploads).map(twoFigures),
    works: plane('works'),
    original: plane('original'),
  };
  await writeFile(
    values.out,
    '// Written by scripts/build-uploader-type-sample.ts: do not edit.\n' +
      "import type {UploaderTypeSampleData} from './uploader-type-rules';\n\n" +
      'export const UPLOADER_TYPE_SAMPLE: UploaderTypeSampleData = ' +
      `${JSON.stringify(sample)};\n`,
  );
  console.log(
    `${files.length} days, ${tally.size} uploaders, ` +
      `${compared.uploads.length} with ${MIN_UPLOADS} uploads or more ` +
      `(${compared.works.length} and ${compared.original.length} on the ` +
      `planes), ${session.requests} requests`,
  );
  const left = new Set(
    [...compared.works, ...compared.original]
      .filter(user => hidden.has(user.id))
      .map(user => user.id),
  );
  console.log(
    `${hidden.size} uploaders asked not to be drawn, ${left.size} of them ` +
      'among those compared',
  );
}

await main();
