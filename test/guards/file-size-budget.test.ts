import * as fs from 'fs';
import * as path from 'path';
import {describe, expect, it} from 'vitest';

/**
 * A ratchet on file length: a source file may pass {@link LIMIT} lines only
 * when it is listed in `file-size-budget.json`, and then only up to the
 * number there. A file that shrinks must lower its number, so a split is
 * never grown back. The stylesheet and the generated sample are data, not
 * code to be split, and are not counted.
 */

const LIMIT = 1500;
/** How far under its number a listed file may be before it must be lowered. */
const SLACK = 100;
const NOT_COUNTED = ['styles.ts', 'core/uploader-type-sample.ts'];

const SRC = path.resolve(__dirname, '../../src');
const budget: Record<string, number> = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'file-size-budget.json'), 'utf8'),
);

const lines = new Map(
  (fs.readdirSync(SRC, {recursive: true}) as string[])
    .map(f => f.split(path.sep).join('/'))
    .filter(f => f.endsWith('.ts') && !NOT_COUNTED.includes(f))
    .map(f => [
      f,
      fs.readFileSync(path.join(SRC, f), 'utf8').trimEnd().split('\n').length,
    ]),
);

describe('file size budget', () => {
  it('reads the sources', () => {
    expect(lines.size).toBeGreaterThan(100);
    for (const f of NOT_COUNTED) {
      expect(fs.existsSync(path.join(SRC, f)), f).toBe(true);
    }
  });

  it('holds every file under its number', () => {
    const over = [...lines]
      .filter(([f, n]) => n > (budget[f] ?? LIMIT))
      .map(([f, n]) => `${f}: ${n} lines, at most ${budget[f] ?? LIMIT}`);
    expect(over, 'split the file, or move code out of it').toEqual([]);
  });

  it('has no number higher than it needs to be', () => {
    const loose = Object.entries(budget)
      .map(([f, max]) => ({f, max, n: lines.get(f)}))
      .filter(({max, n}) => !n || n <= LIMIT || max - n > SLACK)
      .map(({f, max, n}) => `${f}: ${n ?? 'gone'}, listed as ${max}`);
    expect(loose, 'lower or drop them in file-size-budget.json').toEqual([]);
  });
});
