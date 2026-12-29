# Shared working standards

How code, documents and commits are written across these repositories, and how to
keep it that way without watching for it. The rules came out of
[Danbooru Insights](https://github.com/AkaringoP/Danbooru-Insights), where they
are tested on every commit. This page stands alone: a repository with one script
and no build can follow it as well.

| You want to | Go to |
|---|---|
| Take the standards into a repository | [Adopting them](#adopting-them) |
| Know what the rules are | [The rules](#the-rules) |
| Have a machine check them | [The check](#the-check) |
| Clean up a repository that breaks them | [Cleaning up what is there](#cleaning-up-what-is-there) |

## Why

A reader decides in a minute whether anybody stands behind a repository. What
costs it their trust is seldom the code itself: comments that repeat the code,
numbers of a task list nobody else can see, an emoji before every heading, the
same small helper in nine files, a guide too long to be read. Each of these also
costs the next change, whoever makes it.

Two principles hold the rest together:

- **Say why, not what.** The code says what. Git says when and who.
- **A rule a machine can check is checked by a machine.** The others are few
  enough to remember.

## Adopting them

1. Copy the block under [For CLAUDE.md](#for-claudemd) into the repository's
   `CLAUDE.md` and drop what does not apply.
2. Fill in the two lists that differ by project: the emoji that are controls or
   states there, and the scopes of the commit subjects.
3. Save [the check](#the-check) as `scripts/check-writing.mjs`.
4. Run `node scripts/check-writing.mjs --init`. It writes down how much of each
   kind every file holds now, so that a new one fails and the old ones wait.
5. Run the check where a commit cannot miss it: the pre-commit hook, the tests or
   the CI, whichever the repository has. All three are not needed.
6. Clean up later, one kind at a time, and run `--init` after each. When the last
   count is gone, delete `writing-budget.json`: the rules are plain bans from then on.

A session working on several repositories can be told in one sentence: "Follow
`docs/shared-standards.md` of Danbooru-Insights in this repository."

## The rules

"Checked" says whether the script below finds it.

### Comments

| Rule | Checked |
|---|---|
| A comment says why the code is as it is now. Not what the next line does, how it used to work, when it changed or who decided. | |
| A trap already met is told as a present fact: "a null count is not 0: the server gives it when counting takes too long". | |
| No numbers of an internal task list (`T-12`): a reader cannot look them up. Write the reason instead. | yes |
| No release numbers, unless the code handles data that release wrote. | yes |
| No commented-out code. Git keeps it. | |
| A `catch` that swallows an error says why that is safe, in a sentence. "ignore" is no reason. | an empty one |

### Code

- **One helper, one place.** Search before writing a small one. The same helper
  in two files is moved to a shared module, never copied to a third.
- **No suppression to get past a tool.** A lint rule that is wrong for a line is
  switched off on that line, with the reason beside it.
- **An unknown value is unknown.** A number that did not come is not 0, and a
  list that failed to load is not an empty one. The user sees which it is.

### Words

- **No em dash**, in code, comments, documents, commits or pull requests. A
  comma, a colon, brackets or a full stop says it. The lone mark for an unknown
  value in a table or a legend is the one exception. (Checked.)
- **An emoji in an interface is a control or a state.** Before a title, a label
  or a list item it says nothing: write the word. The list of allowed ones is in
  the project's `CLAUDE.md`. (Checked.)
- **Plain sentences.** Nothing "comprehensive", "robust" or "seamless", no
  capitals for urgency, no summary that repeats the page.

### Documents

- **Pages, not walls**: headings by subject, short paragraphs, a table for
  parallel facts.
- **No counts that go out of date** in a README: tests, files, lines.
- **A README is for a visitor**: what it does, how to install it, how to use it,
  where the rest is. How to work on it goes on a page of its own.
- **A decision goes in one table** (date, decision, reason), `docs/decisions.md`
  or a section where there is no `docs/`. A page about a feature says how it is;
  the table keeps that something else was considered.
- **Every link leads somewhere.** (Checked, for links inside the repository.)
- Facts about an outside service carry their source and the day they were checked.

### CLAUDE.md

It is loaded for every change, so it holds what every change needs and nothing
else: about 1,500 words at most, less for a single script.

| It holds | It does not hold |
|---|---|
| How to work, the writing rules, the code rules | How one feature works: a page in `docs/` |
| The commands and which must pass | Why a feature is so: the decisions table |
| Branches and releases | What changed when: the CHANGELOG |
| A table "before changing this, read that" | Tasks and plans: local files, not tracked |

A rule for some files only goes in `.claude/rules/<name>.md`. With `paths:` in its
front matter it loads when one of those files is touched, not before:

```markdown
---
paths:
  - "src/db/**"
---
```

### Commits, pull requests, releases

- The subject is `type(scope): what changed`. The types are `feat`, `fix`,
  `docs`, `refactor`, `test`, `chore`. The scopes are a short fixed list in the
  project's `CLAUDE.md`, or none.
- One change a commit. The body says why, when the subject does not.
- **The use of AI is stated, not hidden**: Claude's co-author line stays on the
  commits, and the README has a sentence about it.
- A pull request says what a user or the next developer will notice, then how it
  was checked. What was not checked is said too.
- Small fixes of one day go out as one release, unless one of them stops people
  from using the project.
- A CHANGELOG entry says what a user sees. Internal work is a line, or nothing.

### Being done

A change is done when the project's checks pass, not when it looks right. A
failing check is fixed at its cause: no skipped test, no raised limit, no
exception to get past it. A limit that a change left room under is lowered with
it, so that the count never climbs back.

## For CLAUDE.md

```markdown
## Writing rules

They follow the [shared standards](https://github.com/AkaringoP/Danbooru-Insights/blob/main/docs/shared-standards.md).
`node scripts/check-writing.mjs` checks the ones marked (checked).

- **A comment says why the code is as it is now.** Not what the next line does, how it used to work, when it changed or who decided.
- **No internal task numbers and no release numbers in comments** (checked).
- **No commented-out code.** Git keeps it.
- **A `catch` that swallows an error says why that is safe**, in a sentence.
- **No em dash** (checked). A comma, a colon, brackets or a full stop.
- **Emoji in the interface only where they are a control or a state** (checked): <the project's list>.
- **Search before writing a helper.** Two files never define the same one.
- **Documents are pages, not walls.** No counts that go out of date. A decision goes in the decisions table with its reason.
- **Commit subjects** are `type(scope): what changed`, the scope one of: <the project's list>. One change a commit. Claude's co-author line stays.
- **A failing check is fixed at its cause**: no skipped test, no raised limit, no suppression.
```

## The check

Node alone, no packages, well under a second for a few hundred files. It reads what
git tracks. The three constants at the top are the project's.

Comments are told from code by line, not by a parser, so a comment after code
counts only when ` // ` starts it. Emoji and release numbers are not looked for in
tests. A project with TypeScript and a test runner can
do it exactly:
[`test/guards/writing-rules.test.ts`](https://github.com/AkaringoP/Danbooru-Insights/blob/main/test/guards/writing-rules.test.ts)
is the same check on the syntax tree, and finds helpers defined twice too.

```js
// Checks the writing rules that can be counted.
//   node scripts/check-writing.mjs          fails on anything over the budget
//   node scripts/check-writing.mjs --init   writes the counts of now as the budget
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';

/** Buttons and states of this project's interface. */
const ALLOWED_EMOJI = '⚙🔄🗑🔒⚠★✓';
/** Generated files, others' work and records kept as they were written. */
const NOT_CHECKED = [/(^|\/)(dist|archives|node_modules)\//, /\.min\.js$/];
/** The letters before the numbers of this project's task lists (not `R`: R-18). */
const TASK_PREFIXES = 'T|G|D';

const BUDGET = 'writing-budget.json';
const REMEDY = {
  emDash: 'use a comma, a colon, brackets or a full stop',
  taskNumber: 'say the reason instead of the number',
  release: 'say how it is now; the CHANGELOG holds when it changed',
  emoji: 'write the word; only controls and states carry an emoji',
  emptyCatch: 'say why the error may be ignored',
  brokenLink: 'point the link at a file that exists',
};

const count = (text, re) => [...text.matchAll(re)].length;

/** The lines of a source, told apart: comments, and code without them. */
function split(text) {
  const comments = [];
  const code = [];
  for (const line of text.split('\n')) {
    const [, before, after = ''] = /^(.*?)(?:(?:^|\s)\/\/\s(.*))?$/.exec(line);
    if (/^\s*(\/\/|\/?\*)/.test(line)) comments.push(line);
    else {
      code.push(before);
      comments.push(after);
    }
  }
  return {comments: comments.join('\n'), code: code.join('\n')};
}

function brokenLinks(file, text) {
  const links = text.replace(/`{3}[^]*?`{3}/g, '')
    .matchAll(/\]\((?!\w+:|#|\/)([^)#\s]+)/g);
  return [...links].filter(([, to]) =>
    !existsSync(path.join(path.dirname(file), decodeURI(to)))).length;
}

function countsOf(file) {
  const text = readFileSync(file, 'utf8');
  const emDash = count(text.replace(/(['"`>|]\s*)\u2014(?=\s*['"`<|])/g, ''), /\u2014/g);
  if (file.endsWith('.md')) return {emDash, brokenLink: brokenLinks(file, text)};
  const {comments, code} = split(text);
  const inTest = /(^|\/)tests?\//.test(file);
  const task = new RegExp(`(?<![\\w-])(?:${TASK_PREFIXES})-\\d+\\b(?!\\s*-?\\d)`, 'g');
  const emoji = [...code.matchAll(/\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f|[\u2605\u2713]/gu)]
    .filter(([e]) => !ALLOWED_EMOJI.includes(e.replace('\ufe0f', '')));
  return {
    emDash,
    taskNumber: count(comments, task),
    release: inTest ? 0 : count(comments, /\bv\d+\.\d+(?:\.\d+)?\b/g),
    emoji: inTest ? 0 : emoji.length,
    emptyCatch: count(text, /catch\s*(?:\([^)]*\)\s*)?\{\s*\}/g),
  };
}

const files = execFileSync('git', ['ls-files', '-z', '*.md', '*.js', '*.mjs', '*.ts'], {encoding: 'utf8'})
  .split('\0')
  .filter(f => f && existsSync(f) && !NOT_CHECKED.some(re => re.test(f)));

const now = {};
for (const file of files) {
  for (const [kind, n] of Object.entries(countsOf(file))) {
    if (n > 0) (now[kind] ??= {})[file] = n;
  }
}

if (process.argv.includes('--init')) {
  writeFileSync(BUDGET, JSON.stringify(now, null, 2) + '\n');
  for (const [kind, by] of Object.entries(now)) {
    const total = Object.values(by).reduce((a, b) => a + b, 0);
    console.log(`${kind}: ${total} in ${Object.keys(by).length} files`);
  }
  process.exit();
}

const budget = existsSync(BUDGET) ? JSON.parse(readFileSync(BUDGET, 'utf8')) : {};
const wrong = [];
for (const [kind, remedy] of Object.entries(REMEDY)) {
  const names = new Set([...Object.keys(now[kind] ?? {}), ...Object.keys(budget[kind] ?? {})]);
  for (const file of names) {
    const n = now[kind]?.[file] ?? 0;
    const most = budget[kind]?.[file] ?? 0;
    if (n > most) wrong.push(`${file}: ${kind} ${n}, at most ${most}: ${remedy}`);
    if (n < most) wrong.push(`${file}: ${kind} is down to ${n}: lower ${most} in ${BUDGET}`);
  }
}
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
console.log(`Writing rules: ${files.length} files, nothing over.`);
```

For a repository without a build, a hook of two lines runs it:

```sh
#!/bin/sh
node scripts/check-writing.mjs
```

Save it as `.githooks/pre-commit`, make it executable, and run
`git config core.hooksPath .githooks` once in each clone. A clone without the hook
is caught by the same command in the CI.

## Cleaning up what is there

The order that worked, each step a commit of its own:

1. **The check first**, with the budget of now. Whatever comes in meanwhile
   already follows the rules.
2. **Duplicate helpers** into one module. It is a change of code: the tests decide.
3. **Comments and documents**: em dashes, task numbers, history. Prove that only
   comments changed: build before and after with the comments stripped and compare.
4. **The interface**: emoji and words. A user sees it, so ask first, look at every
   screen, and write it in the CHANGELOG and the manual.
5. **CLAUDE.md** last: move each feature to its page, the decisions to their table,
   and leave the table of where to look. Check that nothing was lost by searching
   the pages for the names and numbers of the old text.

Three things to know before starting:

- **Do not replace the em dash by one sign everywhere.** Some want a colon, some a
  comma or brackets, some a new sentence: read each line.
- **Leave the past alone**: old commit messages, old releases, records of finished
  work. Rewriting them costs a forced push and gains nothing.
- **What the count does not see matters most**: a comment that only repeats the
  code passes every check. Read the files you touch.
