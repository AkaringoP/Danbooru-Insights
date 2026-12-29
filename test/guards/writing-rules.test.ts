import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import {describe, expect, it} from 'vitest';

/**
 * The writing rules of CLAUDE.md that can be counted. Nothing of these may
 * stand in a file but what {@link ALLOWED} says, with its reason:
 *
 * - `emDash`: an em dash anywhere in a source, a test, a script or a
 *   document. The lone mark for an unknown value, quoted, is not counted.
 * - `taskNumber`: a number of an internal task list (a letter or two, a
 *   hyphen, digits), which a reader of the code cannot look up.
 * - `release`: a release number in a comment of `src/`.
 * - `emoji`: an emoji in a string of `src/` that is neither a button nor a
 *   state ({@link ALLOWED_EMOJI}).
 *
 * A helper defined twice and a link of a document that leads nowhere are
 * refused too.
 */

const ROOT = path.resolve(__dirname, '../..');

type Kind = 'emDash' | 'taskNumber' | 'release' | 'emoji';
const ALLOWED: Record<Kind, Record<string, number>> = {
  emDash: {
    // The forum post's own lines, as the author writes them.
    'test/common/update-check.test.ts': 5,
    // The mark for an unknown value, inside a legend's text.
    'test/tag/tag-analytics-lost-counts.test.ts': 1,
  },
  taskNumber: {},
  release: {},
  emoji: {},
};

/** The buttons, then the marks of a state. */
const ALLOWED_EMOJI = new Set([...'📊⚙🧩📋🔄🗑❔👎', ...'🔒⚠★✓']);

/** Records of finished or future work, kept as they were written. */
const NOT_COUNTED = ['docs/audit-remediation.md', 'docs/recap-plan.md'];

/** This file and its self-test name what the rules forbid. */
const SELF = 'test/guards/writing-rules.test.ts';

function filesUnder(dir: string, ext: string): string[] {
  return (fs.readdirSync(path.join(ROOT, dir), {recursive: true}) as string[])
    .map(f => `${dir}/${f.split(path.sep).join('/')}`)
    .filter(f => f.endsWith(ext));
}

const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const sources = filesUnder('src', '.ts');
const code = [
  ...sources,
  ...filesUnder('test', '.ts'),
  ...filesUnder('scripts', '.ts'),
].filter(f => f !== SELF);
const documents = [
  ...fs
    .readdirSync(ROOT)
    .filter(f => /^(README|CHANGELOG|CLAUDE)\.md$/.test(f)),
  ...filesUnder('docs', '.md'),
  ...filesUnder('.claude/rules', '.md'),
].filter(f => !NOT_COUNTED.includes(f));

const count = (text: string, re: RegExp) => [...text.matchAll(re)].length;

function countEmDashes(text: string): number {
  return count(text.replace(/(['"`])\u2014\1/g, ''), /\u2014/g);
}

/** `M-19 39` is an SVG path, not a number of ours. */
function countTaskNumbers(text: string): number {
  return count(text, /(?<![\w-])(?:T|G|R|DA|M|L|MM|H|N|D|V)-\d+\b(?!\s*-?\d)/g);
}

const EMOJI = /\p{Extended_Pictographic}|[\u2605\u2713]/gu;

function countEmoji(text: string): number {
  return [...text.matchAll(EMOJI)].filter(
    m =>
      !ALLOWED_EMOJI.has(m[0]) &&
      !/[\u00a9\u00ae\u2122\u2194-\u21aa\u25b6]/.test(m[0]),
  ).length;
}

/** The comments of a source, and the text of its string literals. */
function partsOf(text: string): {comments: string; strings: string} {
  const file = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
  const strings: string[] = [];
  const comments = new Map<number, string>();
  const visit = (node: ts.Node) => {
    const ranges = [
      ...(ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []),
      ...(ts.getTrailingCommentRanges(text, node.getEnd()) ?? []),
    ];
    // Inside a template a `//` is text (an address), never a comment.
    const inTemplate =
      ts.isTemplateSpan(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      (node.parent && ts.isTemplateSpan(node.parent));
    if (!inTemplate) {
      for (const r of ranges) comments.set(r.pos, text.slice(r.pos, r.end));
    }
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      strings.push(node.text);
    }
    node.getChildren(file).forEach(visit);
  };
  visit(file);
  return {
    comments: [...comments.values()].join('\n'),
    strings: strings.join('\n'),
  };
}

const parts = new Map(sources.map(f => [f, partsOf(read(f))]));

function countAll(files: string[], of: (file: string) => number) {
  return Object.fromEntries(
    files.map(f => [f, of(f)] as const).filter(([, n]) => n > 0),
  );
}

const counts: Record<Kind, Record<string, number>> = {
  emDash: countAll([...code, ...documents], f => countEmDashes(read(f))),
  taskNumber: countAll(code, f => countTaskNumbers(read(f))),
  release: countAll(sources, f =>
    count(parts.get(f)!.comments, /\bv\d+\.\d+(?:\.\d+)?\b/g),
  ),
  emoji: countAll(sources, f => countEmoji(parts.get(f)!.strings)),
};

const REMEDY: Record<Kind, string> = {
  emDash: 'use a comma, a colon, brackets or a full stop',
  taskNumber: 'say the reason instead of the number',
  release: 'say how it is now; the CHANGELOG holds when it changed',
  emoji: 'write the word; only buttons and states carry an emoji',
};

/** The top-level functions of a file, arrows too, by name with their body. */
function topLevelFunctions(file: string): Array<{name: string; body: string}> {
  const source = ts.createSourceFile(
    file,
    read(file),
    ts.ScriptTarget.Latest,
    true,
  );
  const out: Array<{name: string; body: string}> = [];
  const add = (name: string, fn: ts.FunctionLikeDeclaration) =>
    out.push({name, body: fn.body?.getText().replace(/\s+/g, ' ') ?? ''});
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement)) {
      add(statement.name?.text ?? '', statement);
    } else if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (d.initializer && ts.isArrowFunction(d.initializer)) {
          add(d.name.getText(), d.initializer);
        }
      }
    }
  }
  return out;
}

describe('writing rules', () => {
  it('counts what it says it counts (self-test)', () => {
    expect(countEmDashes('a \u2014 b\u2014c')).toBe(2);
    expect(countEmDashes("n === null ? '\u2014' : n")).toBe(0);
    expect(countTaskNumbers('(T-403, audit DA-13) UTF-8 SHA-1 x-1')).toBe(2);
    expect(countTaskNumbers('M-19 39l47-2-3-5')).toBe(0);
    expect(countEmoji('🚀 1st upload')).toBe(1);
    expect(countEmoji('📊 ⚙️ 🔒 ★ ↗')).toBe(0);
    const {comments, strings} = partsOf(
      "// one v1.2\nconst a = `https://x/${b /* two */}//c`; // three\nf('d');",
    );
    expect(comments).toMatch(/one[^]*three/);
    expect(comments).not.toContain('//c');
    expect(strings).toBe('https://x/\n//c\nd');
  });

  it('reads the files', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(code.length).toBeGreaterThan(sources.length + 100);
    expect(documents).toContain('CLAUDE.md');
    expect(documents.length).toBeGreaterThan(6);
    for (const f of NOT_COUNTED) {
      expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
    }
  });

  it.each(Object.keys(REMEDY) as Kind[])(
    '%s: no file over its number',
    kind => {
      const over = Object.entries(counts[kind])
        .filter(([f, n]) => n > (ALLOWED[kind][f] ?? 0))
        .map(([f, n]) => `${f}: ${n}, at most ${ALLOWED[kind][f] ?? 0}`);
      expect(over, REMEDY[kind]).toEqual([]);
    },
  );

  it.each(Object.keys(REMEDY) as Kind[])('%s: every number is tight', kind => {
    const loose = Object.entries(ALLOWED[kind])
      .filter(([f, n]) => (counts[kind][f] ?? 0) < n)
      .map(([f, n]) => `${f}: listed as ${n}, now ${counts[kind][f] ?? 0}`);
    expect(loose, 'lower or drop them in ALLOWED').toEqual([]);
  });

  it('links to nothing that is not there', () => {
    // The CHANGELOG is a record: its links are of the release they stand in.
    const pages = documents.filter(f => f !== 'CHANGELOG.md');
    const links = pages.flatMap(f =>
      [...read(f).matchAll(/\]\((?!https?:|#)([^)#\s]+)(#[^)]*)?\)/g)].map(
        m => ({from: f, to: path.join(path.dirname(f), m[1])}),
      ),
    );
    const broken = links
      .filter(l => !fs.existsSync(path.join(ROOT, l.to)))
      .map(l => `${l.from}: ${l.to}`);
    expect(links.length).toBeGreaterThan(50);
    expect(broken).toEqual([]);
  });

  it('defines no helper twice', () => {
    const byBody = new Map<string, string[]>();
    for (const f of sources) {
      for (const {name, body} of topLevelFunctions(f)) {
        if (body.length < 20) continue;
        byBody.set(body, [...(byBody.get(body) ?? []), `${f} ${name}`]);
      }
    }
    const twice = [...byBody.values()].filter(at => at.length > 1);
    expect(byBody.size).toBeGreaterThan(500);
    expect(twice, 'import the one that is there').toEqual([]);
  });
});
