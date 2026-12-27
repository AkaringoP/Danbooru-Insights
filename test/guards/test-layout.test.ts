/**
 * Every unit test lives in the folder of what it tests (docs/testing.md), so
 * that one app's tests can be run without the rest. A test left in `test/`
 * itself, or in a folder no command knows, would only run with everything.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {describe, expect, it} from 'vitest';

const TEST_DIR = path.resolve(__dirname, '..');

/** The folders of unit tests. `e2e` (Playwright) and `helpers` hold none. */
const GROUPS = [
  'guards',
  'common',
  'grass',
  'tag',
  'user/data',
  'user/dashboard',
  'user/widgets',
  'user/preview',
  'dev',
  'scripts',
];

/** Each `*.test.ts` under `test/`, as its folder and its name. */
const tests = (fs.readdirSync(TEST_DIR, {recursive: true}) as string[])
  .map(f => f.replace(/\\/g, '/'))
  .filter(f => f.endsWith('.test.ts') && !f.startsWith('e2e/'))
  .map(f => ({dir: path.posix.dirname(f), name: path.posix.basename(f)}));

describe('where the tests are', () => {
  it('finds them', () => {
    // A filter that matches nothing would pass every check below.
    expect(tests.length).toBeGreaterThan(150);
  });

  it('has each in a folder of its app, or of what the apps share', () => {
    const astray = tests
      .filter(t => !GROUPS.includes(t.dir))
      .map(t => `${t.dir}/${t.name}`);
    expect(astray, 'move them: see docs/testing.md').toEqual([]);
  });

  it('has no empty folder in its list', () => {
    const used = new Set(tests.map(t => t.dir));
    expect(GROUPS.filter(g => !used.has(g))).toEqual([]);
  });

  it('names no test twice', () => {
    // `npx vitest run <name>` then runs one file, whatever its folder.
    const seen = new Map<string, number>();
    for (const t of tests) seen.set(t.name, (seen.get(t.name) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1).map(([name]) => name)).toEqual(
      [],
    );
  });
});
