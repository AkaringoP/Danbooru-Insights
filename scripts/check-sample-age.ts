#!/usr/bin/env node
// Says how far the upload archive has moved past the Uploader Type sample.
//
// Usage:
//   node scripts/check-sample-age.ts --archive <dir> [--max-days 90]
//
// `<dir>` is a checkout of the `upload-archive` branch. The sample
// (src/core/uploader-type-sample.ts) is part of the script and is renewed
// with a release, and at the latest once the archive holds `--max-days` more
// days than it: the collector's workflow runs this after each day's
// collection and opens an issue then. Under GitHub Actions the result is
// written to the step's outputs (`stale`, `sample_to`, `archive_to`, `days`).

import {appendFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';

import {UPLOADER_TYPE_SAMPLE} from '../src/core/uploader-type-sample.ts';
import {daysFrom} from './collector/day-file.ts';

/** The archive's newest day. */
async function newestDay(dir: string): Promise<string> {
  const days: string[] = [];
  for (const folder of await readdir(dir, {withFileTypes: true})) {
    if (!/^\d{4}$/.test(folder.name)) continue;
    for (const name of await readdir(join(dir, folder.name))) {
      if (name.endsWith('.json.gz')) days.push(name.slice(0, 10));
    }
  }
  const newest = days.sort().at(-1);
  if (!newest) throw new Error(`No day files in ${dir}`);
  return newest;
}

async function main(): Promise<void> {
  const {values} = parseArgs({
    options: {
      archive: {type: 'string'},
      'max-days': {type: 'string', default: '90'},
    },
  });
  if (!values.archive) throw new Error('--archive <dir> is required');
  const sampleTo = UPLOADER_TYPE_SAMPLE.period.to;
  const archiveTo = await newestDay(values.archive);
  const days = daysFrom(sampleTo, archiveTo);
  const stale = days >= Number(values['max-days']);
  console.log(
    `The sample ends ${sampleTo}, the archive ${archiveTo}: ${days} days ` +
      `(${stale ? 'renew it' : `renewed at ${values['max-days']}`})`,
  );
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(
      process.env.GITHUB_OUTPUT,
      `stale=${stale}\nsample_to=${sampleTo}\narchive_to=${archiveTo}\n` +
        `days=${days}\n`,
    );
  }
}

await main();
