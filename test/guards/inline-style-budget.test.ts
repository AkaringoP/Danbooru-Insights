import * as fs from 'fs';
import * as path from 'path';
import {describe, expect, it} from 'vitest';

/**
 * A ratchet on literal inline styles: each file may hold at most the
 * number of literal CSS declarations written inline that it holds today
 * (`inline-style-budget.json`). A new fixed value belongs in a `di-` class
 * in `src/styles.ts`; a file that loses some must lower its budget, so the
 * count never climbs back.
 *
 * A declaration counts when its value is written out in the source:
 * `el.style.color = '#888'`, each `prop: value` of a `cssText` string or
 * an HTML `style="…"` attribute, `.style('fill', '#888')` (d3) and
 * `setProperty('color', '#888')`. A value computed at run time (`${…}`, a
 * variable) is not counted, nor is a reset to `''`. `src/styles.ts` is the
 * stylesheet itself and is not scanned.
 */

const SRC = path.resolve(__dirname, '../../src');
const budget: Record<string, number> = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'inline-style-budget.json'), 'utf8'),
);

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSources(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function relFromSrc(file: string): string {
  return path.relative(SRC, file).split(path.sep).join('/');
}

/** Literal `prop: value` declarations in a CSS text; `${…}` ones are not. */
function literalDeclarations(css: string): number {
  return css
    .split(';')
    .filter(decl => /^\s*[a-z-]+\s*:/i.test(decl) && !decl.includes('${'))
    .length;
}

/**
 * Reads the string literals concatenated with `+` from `start` (the first
 * non-space character after `=`), and returns their text joined.
 */
function readConcatenatedLiterals(text: string, start: number): string {
  let i = start;
  let joined = '';
  for (;;) {
    while (/\s/.test(text[i] ?? '')) i++;
    const quote = text[i];
    if (quote !== "'" && quote !== '"' && quote !== '`') break;
    let j = i + 1;
    while (j < text.length && text[j] !== quote) j += text[j] === '\\' ? 2 : 1;
    joined += text.slice(i + 1, j) + ';';
    i = j + 1;
    while (/\s/.test(text[i] ?? '')) i++;
    if (text[i] !== '+') break;
    i++;
  }
  return joined;
}

function countLiteralInlineStyles(text: string): number {
  let count = 0;
  // el.style.prop = 'value' (not cssText, not a reset to '')
  for (const m of text.matchAll(
    /\.style\.(?!cssText\b)[a-zA-Z]+\s*=\s*(['"])((?:(?!\1).)*)\1/g,
  )) {
    if (m[2] !== '') count++;
  }
  // el.style.cssText = '…' + '…'
  for (const m of text.matchAll(/\.style\.cssText\s*\+?=\s*/g)) {
    count += literalDeclarations(
      readConcatenatedLiterals(text, (m.index ?? 0) + m[0].length),
    );
  }
  // style="…" / style='…' in HTML strings
  for (const m of text.matchAll(/\bstyle=(["'])([^"']*)\1/g)) {
    count += literalDeclarations(m[2]);
  }
  // d3 .style('prop', 'value' | number) and setProperty('prop', 'value')
  for (const m of text.matchAll(
    /\.(?:style|setProperty)\(\s*['"][\w-]+['"]\s*,\s*(?:(['"])((?:(?!\1).)*)\1|-?\d)/g,
  )) {
    if (m[2] !== '') count++;
  }
  return count;
}

function currentCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of listSources(SRC)) {
    const rel = relFromSrc(file);
    if (rel === 'styles.ts') continue;
    const n = countLiteralInlineStyles(fs.readFileSync(file, 'utf8'));
    if (n > 0) counts[rel] = n;
  }
  return counts;
}

describe('inline style budget', () => {
  it('counts each kind of literal inline style (self-test)', () => {
    expect(countLiteralInlineStyles("el.style.color = '#888';")).toBe(1);
    expect(countLiteralInlineStyles("el.style.color = '';")).toBe(0);
    expect(countLiteralInlineStyles('el.style.color = color;')).toBe(0);
    expect(
      countLiteralInlineStyles(
        "el.style.cssText =\n  'color: red; margin: 0;' +\n  ' padding: 1px;';",
      ),
    ).toBe(3);
    expect(
      countLiteralInlineStyles(
        '`<div style="font-size:2em; width:${w}px; margin:0">`',
      ),
    ).toBe(2);
    expect(
      countLiteralInlineStyles(
        "sel.style('fill', '#888').style('opacity', 0.5).style('x', fn);",
      ),
    ).toBe(2);
    expect(
      countLiteralInlineStyles("el.style.setProperty('--di-x', '4px');"),
    ).toBe(1);
  });

  it('scans a non-zero number of files', () => {
    expect(listSources(SRC).length).toBeGreaterThan(50);
    expect(Object.keys(currentCounts()).length).toBeGreaterThan(10);
  });

  it('no file holds more literal inline styles than its budget', () => {
    const counts = currentCounts();
    const limits = budget;
    const over = Object.entries(counts)
      .filter(([file, n]) => n > (limits[file] ?? 0))
      .map(
        ([file, n]) =>
          `${file}: ${n} > ${limits[file] ?? 0} (move the new values to a di- class in src/styles.ts)`,
      );
    expect(over).toEqual([]);
  });

  it('every budget is tight (lower it when a file loses inline styles)', () => {
    const counts = currentCounts();
    const loose = Object.entries(budget)
      .filter(([file, n]) => (counts[file] ?? 0) < n)
      .map(
        ([file, n]) =>
          `${file}: budget ${n}, now ${counts[file] ?? 0} (set it to ${counts[file] ?? 0}, or remove the entry at 0)`,
      );
    expect(loose).toEqual([]);
  });
});
