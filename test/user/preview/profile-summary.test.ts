import {describe, expect, it} from 'vitest';
import {
  buildProfileSummary,
  danbooruPostToWindowPoint,
  deriveActivity,
  formatPct,
  formatYearMonth,
  newestPoints,
  scatterPointToWindowPoint,
  userSearchUrl,
} from '../../../src/core/profile-summary';
import type {
  ProfileSummary,
  ProfileSummaryInput,
  WindowPoint,
} from '../../../src/types';

const NOW = Date.UTC(2026, 9, 18, 12, 0, 0);
const H = 3_600_000;
const D = 24 * H;

/** A healthy upload; `ageMs` back from NOW. */
function pt(id: number, ageMs: number, over: Partial<WindowPoint> = {}) {
  return {
    id,
    ts: NOW - ageMs,
    del: false,
    ban: false,
    pending: false,
    flagged: false,
    score: 5,
    gentags: 20,
    rating: 's',
    copyrights: ['blue_archive'],
    characters: ['hoshino_(blue_archive)'],
    ...over,
  } as WindowPoint;
}

/** 200 live uploads, newest first, one every 6h (index 0 = 6h old). */
function win(mod: (i: number) => Partial<WindowPoint> = () => ({})) {
  return Array.from({length: 200}, (_, i) =>
    pt(10_000 - i, (i + 1) * 6 * H, mod(i)),
  );
}

/** 400 older uploads, one per day, 51–450 days old. */
function earlier(mod: (i: number) => Partial<WindowPoint> = () => ({})) {
  return Array.from({length: 400}, (_, i) => pt(400 - i, (51 + i) * D, mod(i)));
}

function input(over: Partial<ProfileSummaryInput> = {}): ProfileSummaryInput {
  const window = over.window ?? win();
  return {
    userName: 'tester',
    firstUploadDate: new Date(Date.UTC(2021, 2, 21)),
    total: 1000,
    lifetimeDeleted: 2,
    copyrightTop: ['blue_archive', 'arknights'],
    characterTop: ['hoshino_(blue_archive)'],
    lifetimePoints: [...earlier(), ...window],
    window,
    ...over,
  };
}

const text = (s: ProfileSummary, line: number) =>
  (s.lines[line] ?? []).map(p => p.text).join('');
const line1 = (i: ProfileSummaryInput) => text(buildProfileSummary(i, NOW), 0);
const line2 = (i: ProfileSummaryInput) => text(buildProfileSummary(i, NOW), 1);
const flagIds = (i: ProfileSummaryInput) => {
  const s = buildProfileSummary(i, NOW);
  return [
    ...s.lines[0].filter(p => p.href && p.severity).map(p => p.href),
    ...s.overflow.map(f => f.id),
  ];
};
/** Window where indices in [from, from+n) get `over` (default: old ones). */
const some = (n: number, over: Partial<WindowPoint>, from = 50) =>
  win(i => (i >= from && i < from + n ? over : {}));

describe('formatting helpers', () => {
  it('formats percentages with one decimal under 1%', () => {
    expect(formatPct(0)).toBe('0%');
    expect(formatPct(0.002)).toBe('0.2%');
    expect(formatPct(0.1)).toBe('10%');
    expect(formatPct(0.235)).toBe('24%');
  });

  it('formats the anchor month in UTC', () => {
    expect(formatYearMonth(new Date(Date.UTC(2021, 2, 1)))).toBe('2021-03');
    expect(formatYearMonth(new Date('2019-12-31T23:30:00Z'))).toBe('2019-12');
  });

  it('encodes user search links', () => {
    expect(userSearchUrl('a_b', 'gentags:<10')).toBe(
      `/posts?tags=${encodeURIComponent('user:a_b gentags:<10')}`,
    );
  });

  it('maps scatter points, leaving live-only fields unknown', () => {
    const p = scatterPointToWindowPoint({
      id: 7,
      d: 100,
      s: -2,
      t: 4,
      r: 'e',
      del: true,
      ban: false,
    });
    expect(p).toEqual({
      id: 7,
      ts: 100,
      del: true,
      ban: false,
      score: -2,
      gentags: 4,
      rating: 'e',
    });
    expect(p.pending).toBeUndefined();
    expect(p.copyrights).toBeUndefined();
  });

  it('picks the newest points by id', () => {
    const pts = [pt(1, D), pt(3, D), pt(2, D)];
    expect(newestPoints(pts, 2).map(p => p.id)).toEqual([3, 2]);
  });
});

describe('line 1 — anchor + recent health', () => {
  it('reports a clean window against the lifetime deletion rate', () => {
    expect(line1(input())).toBe(
      'Uploading since 2021-03. Last 200 uploads are clean — none deleted ' +
        '(around their lifetime 0.2%), none banned, none pending, all tagged ' +
        '(avg 20 general tags).',
    );
  });

  it('drops the anchor when the first upload is unknown', () => {
    expect(line1(input({firstUploadDate: null}))).toMatch(/^Last 200 uploads/);
  });

  it('keeps only the anchor for an empty window', () => {
    expect(line1(input({window: []}))).toBe('Uploading since 2021-03.');
  });

  it('omits fields the local fallback cannot know', () => {
    const local = win(() => ({pending: undefined, flagged: undefined}));
    expect(line1(input({window: local}))).toBe(
      'Uploading since 2021-03. Last 200 uploads are clean — none deleted ' +
        '(around their lifetime 0.2%), none banned, all tagged ' +
        '(avg 20 general tags).',
    );
  });

  it('skips the deletion ratio when most rows predate the backfill', () => {
    const w = win(i => (i < 101 ? {del: undefined} : {}));
    expect(line1(input({window: w}))).not.toMatch(/deleted/);
  });

  it('flags deletions from 10% (warn) and 23% (bad)', () => {
    expect(flagIds(input({window: some(19, {del: true})}))).toEqual([]);
    const warn = buildProfileSummary(
      input({window: some(20, {del: true})}),
      NOW,
    );
    const part = warn.lines[0].find(p => p.href && p.severity);
    expect(part?.severity).toBe('warn');
    expect(part?.text).toBe('20 deleted (10%, above their lifetime 0.2%)');
    expect(part?.href).toBe(userSearchUrl('tester', 'status:deleted'));
    const bad = (n: number) =>
      buildProfileSummary(
        input({window: some(n, {del: true})}),
        NOW,
      ).lines[0].find(p => p.href && p.severity)?.severity;
    expect(bad(45)).toBe('warn');
    expect(bad(46)).toBe('bad');
  });

  it('flags deletions inside the 3-day moderation period', () => {
    // index 11 is 72h old (outside), index 10 is 66h old (inside).
    expect(flagIds(input({window: some(1, {del: true}, 11)}))).toEqual([]);
    const s = buildProfileSummary(
      input({window: some(1, {del: true}, 10)}),
      NOW,
    );
    expect(text(s, 0)).toContain('1 deleted within 3 days of upload');
  });

  it('flags essentially-untagged uploads from 5%', () => {
    expect(line1(input({window: some(9, {gentags: 3})}))).toContain(
      '9 under-tagged',
    );
    const s = buildProfileSummary(input({window: some(10, {gentags: 3})}), NOW);
    const part = s.lines[0].find(p => p.href && p.severity);
    expect(part).toMatchObject({
      severity: 'bad',
      text: '10 still essentially untagged',
      href: userSearchUrl('tester', 'gentags:<=3'),
    });
    expect(line1(input({window: some(10, {gentags: 4})}))).toContain('clean');
  });

  it('gives fresh uploads a 15-minute tagging grace period', () => {
    const fresh = Array.from({length: 10}, (_, i) =>
      pt(20_000 + i, 5 * 60_000, {gentags: 0}),
    );
    const w = [...fresh, ...win().slice(0, 190)];
    expect(line1(input({window: w}))).toContain('all tagged');
  });

  it('ignores deleted uploads when judging tagging', () => {
    const w = some(10, {gentags: 0, del: true}, 60);
    expect(flagIds(input({window: w}))).not.toContain(
      userSearchUrl('tester', 'gentags:<=3'),
    );
  });

  it('grades under-tagging at 20% (warn) and 50% (bad)', () => {
    const sev = (n: number) =>
      buildProfileSummary(
        input({window: some(n, {gentags: 8}, 0)}),
        NOW,
      ).lines[0].find(p => p.href && p.severity)?.severity;
    expect(sev(39)).toBeUndefined();
    expect(sev(40)).toBe('warn');
    expect(sev(99)).toBe('warn');
    expect(sev(100)).toBe('bad');
  });

  it('moves under-tagged to overflow when untagged is shown', () => {
    const w = win(i => (i < 60 ? {gentags: i < 20 ? 1 : 8} : {}));
    const s = buildProfileSummary(input({window: w}), NOW);
    const inline = s.lines[0].filter(p => p.severity).map(p => p.text);
    expect(inline.join('|')).not.toMatch(/under-tagged/);
    expect(s.overflow.map(f => f.id)).toContain('undertagged-recent');
  });

  it('flags thinner tagging than the earlier baseline', () => {
    expect(line1(input({window: win(() => ({gentags: 15}))}))).toContain(
      'clean',
    );
    expect(line1(input({window: win(() => ({gentags: 14}))}))).toContain(
      'tagging thinner than before (20 → 14 general tags per upload)',
    );
  });

  it('flags heavy downvotes from 10%', () => {
    expect(line1(input({window: some(19, {score: -3})}))).toContain('clean');
    expect(line1(input({window: some(20, {score: -3})}))).toContain(
      '10% heavily downvoted',
    );
    expect(line1(input({window: some(20, {score: -2})}))).toContain('clean');
  });

  it('keeps pending as info inside a clean report', () => {
    expect(line1(input({window: some(3, {pending: true}, 0)}))).toContain(
      'Last 200 uploads are clean — none deleted (around their lifetime ' +
        '0.2%), none banned, 3 pending (2%), all tagged',
    );
  });

  it('lists the status breakdown, then the two most severe other flags', () => {
    const w = win(i => {
      if (i >= 50 && i < 100) return {del: true};
      if (i >= 100 && i < 120) return {gentags: 1};
      if (i >= 120 && i < 145) return {score: -5};
      if (i >= 145 && i < 147) return {flagged: true};
      return {};
    });
    const s = buildProfileSummary(input({window: w}), NOW);
    expect(text(s, 0)).toBe(
      'Uploading since 2021-03. In the last 200 uploads: 50 deleted (25%, ' +
        'above their lifetime 0.2%), none banned, none pending; 20 still ' +
        'essentially untagged; 13% heavily downvoted (+1 more).',
    );
    expect(s.overflow.map(f => f.id)).toEqual(['flagged-recent']);
  });

  it('reports banned and flagged uploads with links', () => {
    const w = win(i =>
      i === 60 ? {ban: true} : i === 61 ? {flagged: true} : {},
    );
    const parts = buildProfileSummary(input({window: w}), NOW).lines[0];
    expect(parts.find(p => p.text === '1 banned (0.5%)')?.href).toBe(
      userSearchUrl('tester', 'status:banned'),
    );
    expect(parts.find(p => p.text === '1 currently flagged')).toBeDefined();
  });
});

describe('tones', () => {
  const tones = (i: ProfileSummaryInput) =>
    Object.fromEntries(
      buildProfileSummary(i, NOW)
        .lines.flat()
        .filter(p => p.severity)
        .map(p => [p.text, p.severity]),
    );

  it('marks a clean report and a faster pace/streak as good', () => {
    const t = tones(input());
    expect(t['Last 200 uploads are clean']).toBe('good');
    expect(Object.entries(t).filter(([, v]) => v === 'good')).toHaveLength(3);
  });

  it('marks a slowdown and weaker reception as warn', () => {
    const w = win(() => ({score: 1})).map(p => ({...p, ts: p.ts - 40 * D}));
    const t = tones(input({window: w, lifetimePoints: [...earlier(), ...w]}));
    expect(t['No uploads in the last 30 days']).toBe('warn');
    expect(t['scoring below their usual (median 1 vs 5)']).toBe('warn');
  });

  it('leaves rating drift and focus untoned', () => {
    const t = tones(input({window: win(() => ({rating: 'e'}))}));
    expect(t['more explicit lately']).toBeUndefined();
    expect(t['blue archive']).toBeUndefined();
  });
});

describe('line 2 — recent vs usual', () => {
  it('describes pace, streak and steady focus by default', () => {
    expect(line2(input())).toMatch(
      /^Uploading at about 2\.\d× their 12-month pace over the last 30 days, on a \d+-day streak; still centred on blue archive\.$/,
    );
  });

  it('links the focus series to a user search', () => {
    const s = buildProfileSummary(input(), NOW);
    expect(s.lines[1].find(p => p.text === 'blue archive')?.href).toBe(
      userSearchUrl('tester', 'blue_archive'),
    );
  });

  it('tags focus links with their Danbooru category', () => {
    const w = win(i =>
      i < 120
        ? {
            copyrights: ['wuthering_waves'],
            characters: ['camellya_(wuthering_waves)'],
          }
        : {},
    );
    const links = buildProfileSummary(input({window: w}), NOW)
      .lines[1].filter(p => p.href)
      .map(p => [p.text, p.category]);
    expect(links).toEqual([
      ['blue archive', 'copyright'],
      ['wuthering waves', 'copyright'],
      ['Camellya (wuthering waves)', 'character'],
    ]);
  });

  it('reports dormancy instead of pace', () => {
    const w = win().map(p => ({...p, ts: p.ts - 300 * D}));
    const life = earlier().map(p => ({...p, ts: p.ts - 300 * D}));
    const out = line2(input({window: w, lifetimePoints: [...life, ...w]}));
    // Newest upload: 300 days + 6h before 2026-10-18 → 2025-12-22.
    expect(out).toBe(
      'No uploads since 2025-12; still centred on blue archive.',
    );
  });

  it('reports a stopped month', () => {
    const w = win().map(p => ({...p, ts: p.ts - 40 * D}));
    expect(
      line2(input({window: w, lifetimePoints: [...earlier(), ...w]})),
    ).toMatch(/^No uploads in the last 30 days; /);
  });

  it('skips pace for young accounts', () => {
    const a = deriveActivity(
      input({firstUploadDate: new Date(NOW - 60 * D)}),
      NOW,
    );
    expect(a.pace30).toBeNull();
  });

  it('describes a shift away from the lifetime top series', () => {
    const w = win(i =>
      i < 120
        ? {
            copyrights: ['wuthering_waves'],
            characters: ['camellya_(wuthering_waves)'],
          }
        : {},
    );
    expect(line2(input({window: w}))).toContain(
      'lately shifted from blue archive to wuthering waves (60% of recent ' +
        'uploads) (mostly Camellya (wuthering waves))',
    );
  });

  it('stays quiet about a weak shift', () => {
    const w = win(i =>
      i < 50 ? {copyrights: ['wuthering_waves']} : {copyrights: [`s${i}`]},
    );
    expect(line2(input({window: w}))).not.toMatch(/shifted|centred|spread/);
  });

  it('describes spread-out recent uploads', () => {
    const w = win(i => ({copyrights: [`series_${i}`]}));
    expect(line2(input({window: w}))).toContain(
      'spread across 200 copyrights lately',
    );
  });

  it('names new series not in the lifetime top', () => {
    const w = win(i =>
      i < 40
        ? {copyrights: ['genshin_impact']}
        : i < 60
          ? {copyrights: ['arknights']}
          : {},
    );
    expect(line2(input({window: w}))).toContain(
      'still centred on blue archive, branching into genshin impact',
    );
  });

  it('compares settled scores to the earlier median', () => {
    expect(line2(input({window: win(() => ({score: 3}))}))).not.toMatch(
      /scoring/,
    );
    // Exactly half the earlier median is the boundary.
    expect(line2(input({window: win(() => ({score: 2.5}))}))).toContain(
      'scoring below their usual (median 2.5 vs 5)',
    );
    expect(line2(input({window: win(() => ({score: 10}))}))).toContain(
      'scoring above their usual (median 10 vs 5)',
    );
  });

  it('notes a rating drift when reception is unchanged', () => {
    const e = (n: number) => win(i => (i < n ? {rating: 'e'} : {}));
    expect(line2(input({window: e(39)}))).not.toMatch(/explicit/);
    expect(line2(input({window: e(40)}))).toContain('more explicit lately');
  });

  it('drops focus clauses when the window lacks tag strings', () => {
    const w = win(() => ({copyrights: undefined, characters: undefined}));
    expect(line2(input({window: w}))).not.toMatch(/centred|series/);
  });

  it('mentions a current streak from 7 days', () => {
    // One upload per day ending today; too few uploads for pace or focus.
    const days = (n: number) =>
      Array.from({length: n}, (_, k) => pt(100 - k, H + k * D));
    const run = (n: number) =>
      buildProfileSummary(
        input({window: days(n), lifetimePoints: days(n)}),
        NOW,
      );
    expect(text(run(7), 1)).toBe('On a 7-day streak.');
    expect(run(6).lines.length).toBe(1);
  });

  it('omits line 2 when nothing differs', () => {
    const w = win(() => ({copyrights: undefined}));
    const s = buildProfileSummary(
      input({window: w, firstUploadDate: new Date(NOW - 60 * D)}),
      NOW,
    );
    // Young account (no pace) but a streak still qualifies; strip it too.
    const sparse = w.filter((_, i) => i % 8 === 0);
    const s2 = buildProfileSummary(
      input({
        window: sparse,
        lifetimePoints: sparse,
        firstUploadDate: new Date(NOW - 60 * D),
      }),
      NOW,
    );
    expect(s.lines.length).toBe(2);
    expect(s2.lines.length).toBe(1);
  });
});

describe('lifetime scope (dashboard card)', () => {
  const life = (i: ProfileSummaryInput, line: number) =>
    text(buildProfileSummary(i, NOW, 'lifetime'), line);

  it('judges every synced upload with the remote status counts', () => {
    expect(
      life(input({lifetimeStatus: {pending: 0, flagged: 0, banned: 0}}), 0),
    ).toBe(
      'Uploading since 2021-03. All 1,000 uploads are clean — 2 deleted ' +
        '(0.2%), none banned, none pending, all tagged (avg 20 general tags).',
    );
    expect(
      life(input({lifetimeStatus: {pending: 3, flagged: 0, banned: 285}}), 0),
    ).toContain('2 deleted (0.2%), 285 banned (28%), 3 pending (0.3%)');
  });

  it('grades the lifetime deletion rate without a self-comparison', () => {
    const out = life(input({lifetimeDeleted: 150}), 0);
    expect(out).toContain('Across all 1,000 uploads: 150 deleted (15%),');
    expect(out).not.toMatch(/their lifetime/);
  });

  it('counts tagging problems across all synced uploads', () => {
    const old = earlier(i => (i < 30 ? {gentags: 1} : {}));
    const w = win();
    const i = input({window: w, lifetimePoints: [...old, ...w]});
    expect(life(i, 0)).toContain('30 still essentially untagged');
    // The recent view only sees the clean newest 200.
    expect(text(buildProfileSummary(i, NOW, 'recent'), 0)).toContain('clean');
  });

  it('describes the yearly arc instead of recent focus', () => {
    const peak = Array.from({length: 1000}, (_, k) =>
      pt(-k, NOW - Date.UTC(2024, 5, 1) + k * 1000),
    );
    const w = win();
    const i = input({window: w, lifetimePoints: [...peak, ...earlier(), ...w]});
    const out = life(i, 1);
    expect(out).toContain(
      'busiest in 2024 (1,000 uploads); the last 12 months reached 52% of that',
    );
    expect(out).not.toMatch(/centred/);
    expect(text(buildProfileSummary(i, NOW, 'recent'), 1)).toContain(
      'still centred on blue archive',
    );
  });

  it('flags a new high and names the subject of reception drift', () => {
    const out = life(input({window: win(() => ({score: 2.5}))}), 1);
    expect(out).toContain('the last 12 months are their busiest yet');
    expect(out).toContain('recent uploads scoring below their usual');
  });
});

describe('lifetime focus (dashboard line 1)', () => {
  const focus = (
    copyright: Array<[string, number]>,
    character: Array<[string, number]> = [],
  ) => ({
    lifetimeFocus: {
      copyright: copyright.map(([tag, count]) => ({tag, count})),
      character: character.map(([tag, count]) => ({tag, count})),
    },
  });
  const line1 = (over: Partial<ProfileSummaryInput>) =>
    buildProfileSummary(input(over), NOW, 'lifetime').lines[0];
  const head = (over: Partial<ProfileSummaryInput>) => {
    const t = line1(over)
      .map(p => p.text)
      .join('');
    return t.slice(0, t.indexOf('.') + 1);
  };

  it('names the main series, a strong second and the top character', () => {
    const over = focus(
      [
        ['idolmaster', 310],
        ['blue_archive', 100],
      ],
      [['hoshino_(blue_archive)', 100]],
    );
    expect(head(over)).toBe(
      'Uploading since 2021-03, mainly idolmaster (31%) and blue archive ' +
        '(10%), above all Hoshino (blue archive) (10%).',
    );
    const links = line1(over).filter(p => p.category);
    expect(links.map(p => [p.href, p.category])).toEqual([
      [
        '/posts?tags=' + encodeURIComponent('user:tester idolmaster'),
        'copyright',
      ],
      [
        '/posts?tags=' + encodeURIComponent('user:tester blue_archive'),
        'copyright',
      ],
      [
        '/posts?tags=' +
          encodeURIComponent('user:tester hoshino_(blue_archive)'),
        'character',
      ],
    ]);
  });

  it('drops a second series or character under 10%', () => {
    const over = focus(
      [
        ['idolmaster', 150],
        ['blue_archive', 99],
      ],
      [['x', 99]],
    );
    expect(head(over)).toBe(
      'Uploading since 2021-03, mainly idolmaster (15%).',
    );
  });

  it('calls a top series under 15% spread', () => {
    expect(head(focus([['touhou', 149]]))).toBe(
      'Uploading since 2021-03, spread across many copyrights (top: touhou 15%).',
    );
  });

  it('stays out of the recent (popover) view', () => {
    const t = buildProfileSummary(input(focus([['idolmaster', 310]])), NOW)
      .lines[0].map(p => p.text)
      .join('');
    expect(t).toMatch(/^Uploading since 2021-03\. /);
  });
});

describe('very large accounts (DA-05)', () => {
  // Spreading a per-post array into Math.min/max throws RangeError past
  // ~124k elements (Chrome, Node), which made the card vanish for big
  // uploaders. 150k is past that limit in every engine.
  const BIG = 150_000;

  it('derives activity from 150k uploads without a RangeError', () => {
    const lifetimePoints = Array.from({length: BIG}, (_, i) =>
      pt(i + 1, (i + 1) * H),
    );
    const a = deriveActivity(
      input({firstUploadDate: null, lifetimePoints, window: []}),
      NOW,
    );
    expect(a.lastUpload).toBe(NOW - H);
    expect(a.count30).toBe(30 * 24);
  });

  it('builds the whole summary for 150k uploads', () => {
    const lifetimePoints = Array.from({length: BIG}, (_, i) =>
      pt(i + 1, (i + 1) * H),
    );
    expect(() =>
      buildProfileSummary(
        input({firstUploadDate: null, lifetimePoints}),
        NOW,
        'lifetime',
      ),
    ).not.toThrow();
  });
});

describe('lifetime habits (dashboard, v10)', () => {
  const life = (i: ProfileSummaryInput, line: number) =>
    text(buildProfileSummary(i, NOW, 'lifetime'), line);
  const weekendDays = Array.from({length: 400}, (_, i) =>
    // 2024-01-06 is a Saturday: every other upload on a Saturday.
    i % 2
      ? new Date(Date.UTC(2024, 0, 6 + 7 * (i % 40))).toISOString().slice(0, 10)
      : new Date(Date.UTC(2024, 0, 8 + 7 * (i % 40)))
          .toISOString()
          .slice(0, 10),
  );

  it('adds the breadth to the focus on line 1', () => {
    const s = buildProfileSummary(
      input({
        lifetimeFocus: {
          copyright: [{tag: 'blue_archive', count: 600}],
          character: [],
        },
        breadth: {copyrights: 404, characters: 1912},
      }),
      NOW,
      'lifetime',
    );
    const t = text(s, 0);
    expect(t).toContain(
      'mainly blue archive (60%), across about 400 copyrights and 1,900 characters.',
    );
    const part = s.lines[0].find(p => p.text.startsWith('across'));
    expect(part?.title).toMatch(/sub-series/);
  });

  it('leaves breadth out of the popover and when the rows cannot tell', () => {
    const b = {copyrights: 404, characters: 1912};
    expect(line1(input({breadth: b}))).not.toContain('across about');
    expect(life(input({breadth: null}), 0)).not.toContain('across about');
    // A small number is exact: no "about".
    expect(
      life(input({breadth: {copyrights: 24, characters: 250}}), 0),
    ).toContain('across 24 copyrights and about 250 characters');
    expect(
      life(input({breadth: {copyrights: 2, characters: 5}}), 0),
    ).not.toContain('across about');
  });

  it('adds the taste shift and the weekly lean to line 2', () => {
    const y = (year: number, tag: string) => ({
      year: String(year),
      posts: 100,
      top: {tag, count: 60},
    });
    const t = life(
      input({
        yearLeaders: [
          y(2021, 'touhou'),
          y(2022, 'touhou'),
          y(2023, 'blue_archive'),
          y(2024, 'blue_archive'),
        ],
        uploadDays: weekendDays,
      }),
      1,
    );
    expect(t).toContain(
      'their top copyright went from touhou (2021–2022) to blue archive (since 2023)',
    );
    expect(t).toContain('50% on weekends');
  });

  it('leaves the habits out of the popover', () => {
    const t = line2(input({uploadDays: weekendDays}));
    expect(t).not.toContain('weekends');
  });
});

describe('how much the dashboard card says', () => {
  const focusInput = {
    lifetimeFocus: {
      copyright: [{tag: 'blue_archive', count: 600}],
      character: [],
    },
    breadth: {
      copyrights: 404,
      characters: 1912,
      artists: 1240,
      topArtist: {tag: 'some_artist', count: 30},
    },
  };
  // 400 uploads, two a day on every second day from 2024-01-01 (a Monday):
  // no weekday and no season stands out.
  const evenDays = Array.from({length: 400}, (_, i) =>
    new Date(Date.UTC(2024, 0, 1 + 2 * Math.floor(i / 2)))
      .toISOString()
      .slice(0, 10),
  );
  const build = (
    detail: 'brief' | 'standard' | 'detailed' | undefined,
    extra: Partial<ProfileSummaryInput> = {},
  ) =>
    buildProfileSummary(
      input({...focusInput, uploadDays: evenDays, ...extra}),
      NOW,
      'lifetime',
      detail,
    );

  it('is the standard card when no level is given', () => {
    expect(build(undefined)).toEqual(build('standard'));
    // Only the detailed card's lines are paragraphs.
    expect(build('standard').spaced).toBeUndefined();
    expect(build('brief').spaced).toBeUndefined();
    expect(build('detailed').spaced).toBe(true);
    const standard = text(build('standard'), 0) + text(build('standard'), 1);
    expect(standard).not.toContain('artists');
    expect(standard).not.toContain('active on');
    expect(standard).not.toContain('weekends');
  });

  it('brief is one line: since when, the focus and the status counts', () => {
    const s = build('brief');
    expect(s.lines).toHaveLength(1);
    const t = text(s, 0);
    expect(t).toMatch(
      /^Uploading since 2021-03, mainly blue archive \(60%\)\. /,
    );
    expect(t).toContain('deleted');
    expect(t).toContain('banned');
    expect(t).not.toContain('across about');
    expect(t).not.toContain('general tags');
    expect(t).not.toContain('more)');
    expect(s.overflow).toEqual([]);
  });

  it('brief keeps a warning about the pace on its line', () => {
    // Nothing for 200 days: a warning.
    const old = Array.from({length: 40}, (_, i) =>
      pt(i + 1, (200 + i) * 24 * H),
    );
    const s = build('brief', {lifetimePoints: old, window: []});
    expect(s.lines).toHaveLength(1);
    expect(text(s, 0)).toMatch(/No uploads since \d{4}-\d{2}\.$/);
  });

  it('detailed adds the artists to the breadth, with the most uploaded', () => {
    const s = build('detailed');
    expect(text(s, 0)).toContain(
      'across about 400 copyrights, 1,900 characters and 1,200 artists, most often by some artist (3%).',
    );
    const link = s.lines[0].find(p => p.text === 'some artist');
    expect(link?.href).toBe(userSearchUrl('tester', 'some_artist'));
    // An artist is no copyright or character: no tag card.
    expect(link?.tag).toBeUndefined();
  });

  it('detailed leaves the artists out when the rows do not hold them', () => {
    const s = build('detailed', {
      breadth: {copyrights: 404, characters: 1912},
    });
    expect(text(s, 0)).toContain(
      'across about 400 copyrights and 1,900 characters.',
    );
  });

  it('detailed writes one character and one artist in the singular', () => {
    const s = build('detailed', {
      breadth: {
        copyrights: 5,
        characters: 1,
        artists: 1,
        topArtist: {tag: 'some_artist', count: 30},
      },
    });
    expect(text(s, 0)).toContain(
      'across 5 copyrights, 1 character and 1 artist,',
    );
  });

  it('detailed does not write days short of all as 100%', () => {
    // 399 of 400 days.
    const days = Array.from({length: 400}, (_, i) =>
      new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
    ).filter((_, i) => i !== 200);
    expect(text(build('detailed', {uploadDays: days}), 1)).toContain(
      'active on 99% of days',
    );
    const every = Array.from({length: 400}, (_, i) =>
      new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
    );
    expect(text(build('detailed', {uploadDays: every}), 1)).toContain(
      'active on 100% of days',
    );
  });

  it('detailed writes the rhythm and the week whether or not they stand out', () => {
    const t = text(build('detailed'), 1);
    // 200 active days of the 399 from the first to the last.
    expect(t).toContain(
      'active on 50% of days (about 2.0 uploads on an active day)',
    );
    expect(t).toMatch(/\d+% on weekends, most often on \w+days \(\d+%\)/);
  });

  it('detailed keeps a clear lean as the standard card words it', () => {
    const saturdays = Array.from({length: 400}, (_, i) =>
      new Date(Date.UTC(2024, 0, 6 + 7 * (i % 40))).toISOString().slice(0, 10),
    );
    const t = text(build('detailed', {uploadDays: saturdays}), 1);
    expect(t).toContain('100% on weekends');
    expect(t).not.toContain('most often on');
  });

  it('the popover has one length whatever the level', () => {
    const i = input({...focusInput, uploadDays: evenDays});
    expect(buildProfileSummary(i, NOW, 'recent', 'detailed')).toEqual(
      buildProfileSummary(i, NOW, 'recent'),
    );
    expect(buildProfileSummary(i, NOW, 'recent', 'brief')).toEqual(
      buildProfileSummary(i, NOW, 'recent'),
    );
  });
});

describe('sources (v10)', () => {
  const life = (i: ProfileSummaryInput) =>
    text(buildProfileSummary(i, NOW, 'lifetime'), 1);
  const tally = (
    sites: Array<[string, number, string]>,
    other = 0,
    none = 0,
  ) => {
    const named = sites.reduce((acc, [, n]) => acc + n, 0);
    return {
      sites: sites.map(([site, count, domain]) => ({
        site,
        count,
        domain,
        domains: [domain],
      })),
      other,
      none,
      total: named + other + none,
    };
  };
  const pixivTwitter = tally(
    [
      ['Pixiv', 620, 'pixiv.net'],
      ['Twitter', 250, 'twimg.com'],
    ],
    100,
    30,
  );

  it('names the leading sites on the dashboard, linked to their search', () => {
    const s = buildProfileSummary(
      input({sources: {life: pixivTwitter, lately: null}}),
      NOW,
      'lifetime',
    );
    expect(text(s, 1)).toContain(
      'sourced mostly from Pixiv (62%), then Twitter (25%)',
    );
    const link = s.lines[1].find(p => p.text === 'Pixiv');
    expect(link?.href).toBe(userSearchUrl('tester', 'source:*pixiv.net*'));
    // Not a tag: no tag card.
    expect(link?.tag).toBeUndefined();
  });

  it('adds the site that leads the last 12 months when it differs', () => {
    const lately = tally([
      ['Twitter', 58, 'twimg.com'],
      ['Pixiv', 30, 'pixiv.net'],
    ]);
    lately.other = 12;
    lately.total = 100;
    expect(life(input({sources: {life: pixivTwitter, lately}}))).toContain(
      'then Twitter (25%), lately Twitter (58% of the last 12 months)',
    );
    // Too few lately, or the same leader: nothing more.
    const few = {...lately, total: 20};
    expect(
      life(input({sources: {life: pixivTwitter, lately: few}})),
    ).not.toContain('lately');
  });

  it('says so when most uploads have no source, and nothing when unclear', () => {
    expect(
      life(
        input({
          sources: {
            life: tally([['Pixiv', 20, 'pixiv.net']], 10, 70),
            lately: null,
          },
        }),
      ),
    ).toContain('mostly posted without a source (70%)');
    const spread = tally(
      [
        ['Pixiv', 20, 'pixiv.net'],
        ['Twitter', 20, 'twimg.com'],
      ],
      60,
    );
    expect(life(input({sources: {life: spread, lately: null}}))).not.toContain(
      'sourced',
    );
    expect(life(input({sources: null}))).not.toContain('sourced');
  });

  it("keeps a live post's source host on its window point", () => {
    const post = {
      id: 1,
      created_at: '2026-01-01T00:00:00Z',
      uploader_id: 2,
      rating: 'g',
    };
    expect(
      danbooruPostToWindowPoint({...post, source: 'https://www.pixiv.net/a'})
        .src,
    ).toBe('pixiv.net');
    // A cached window from before `source` was asked: unknown, not "none".
    expect(danbooruPostToWindowPoint(post).src).toBeUndefined();
  });

  it('compares the popover window with the usual sources', () => {
    const fromX = win(i => ({src: i < 150 ? 'pbs.twimg.com' : 'pixiv.net'}));
    expect(
      line2(
        input({window: fromX, sources: {life: pixivTwitter, lately: null}}),
      ),
    ).toContain(
      'lately sourced from Twitter (75%) rather than Pixiv (usually 62%)',
    );
    const fromPixiv = win(() => ({src: 'i.pximg.net'}));
    expect(
      line2(
        input({window: fromPixiv, sources: {life: pixivTwitter, lately: null}}),
      ),
    ).toContain('still sourced mostly from Pixiv (100%)');
    // No usual sources (never counted): the window alone.
    expect(line2(input({window: fromPixiv}))).toContain(
      'sourced mostly from Pixiv (100%)',
    );
    // A cached window without sources says nothing.
    expect(line2(input())).not.toContain('sourced');
  });
});
