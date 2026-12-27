import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  RANK_GROUP_LIMIT,
  buildTagPostCountUrl,
  buildUploaderRankUrl,
  clearTagRankCache,
  loadTagRankCard,
  normalizeUserName,
  parseTagPostCount,
  parseUploaderReport,
  selectRankLines,
  type RankLine,
} from '../../../src/core/tag-uploader-rank';

const report = (n: number, me?: number) =>
  Array.from({length: n}, (_, i) => ({
    uploader: i + 1 === me ? 'Some User' : `user ${i + 1}`,
    posts: 1000 - i,
  }));

const ranks = (lines: RankLine[]) =>
  lines.map(l =>
    l.kind === 'row' ? l.row.rank : l.kind === 'gap' ? '…' : 'me',
  );

describe('tag uploader rank: requests', () => {
  it('asks the report for 200 uploaders of all time, deleted included', () => {
    const url = new URL(
      buildUploaderRankUrl('fate/grand_order', '2026-12-22'),
      'https://x',
    );
    expect(url.pathname).toBe('/reports/posts.json');
    expect(url.searchParams.get('search[tags]')).toBe(
      'fate/grand_order status:any',
    );
    expect(url.searchParams.get('search[group]')).toBe('uploader');
    expect(url.searchParams.get('search[group_limit]')).toBe(
      String(RANK_GROUP_LIMIT),
    );
    expect(url.searchParams.get('search[from]')).toBe('2005-01-01');
    expect(url.searchParams.get('search[to]')).toBe('2026-12-22');
  });

  it("reads the tag's post count", () => {
    const url = new URL(buildTagPostCountUrl('a&b'), 'https://x');
    expect(url.searchParams.get('search[name]')).toBe('a&b');
    expect(parseTagPostCount([{name: 'a&b', post_count: 42}], 'a&b')).toBe(42);
    expect(parseTagPostCount([{name: 'other', post_count: 1}], 'a&b')).toBe(
      null,
    );
    expect(parseTagPostCount({error: 1}, 'a&b')).toBe(null);
  });
});

describe('tag uploader rank: rows', () => {
  it('matches the user by name, underscores as spaces, any case', () => {
    expect(normalizeUserName('Some_User')).toBe('some user');
    const rows = parseUploaderReport(
      [
        {uploader: 'a', posts: 5},
        {uploader: 'some USER', posts: 3},
      ],
      'Some_User',
    );
    expect(rows.map(r => [r.rank, r.isUser])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('throws on a reply that is not a list', () => {
    expect(() => parseUploaderReport({error: 'x'}, 'a')).toThrow();
  });

  it('shows the top ten whole when the user is in it', () => {
    const rows = parseUploaderReport(report(200, 7), 'Some_User');
    expect(ranks(selectRankLines(rows, 'Some_User', 994))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it('shows the head and the user with three above and two below', () => {
    const rows = parseUploaderReport(report(200, 50), 'Some_User');
    expect(ranks(selectRankLines(rows, 'Some_User', 951))).toEqual([
      1,
      2,
      3,
      '…',
      47,
      48,
      49,
      50,
      51,
      52,
    ]);
    const last = parseUploaderReport(report(200, 200), 'Some_User');
    expect(ranks(selectRankLines(last, 'Some_User', 801))).toEqual([
      1,
      2,
      3,
      '…',
      197,
      198,
      199,
      200,
    ]);
  });

  it('shows the head, the tail and the user outside the list', () => {
    const rows = parseUploaderReport(report(200), 'Some_User');
    const lines = selectRankLines(rows, 'Some_User', 12);
    expect(ranks(lines)).toEqual([1, 2, 3, '…', 198, 199, 200, '…', 'me']);
    expect(lines.at(-1)).toEqual({
      kind: 'outside',
      name: 'Some User',
      posts: 12,
      limit: 200,
    });
    const short = parseUploaderReport(report(4), 'Some_User');
    expect(ranks(selectRankLines(short, 'Some_User', 0))).toEqual([
      1,
      2,
      3,
      4,
      '…',
      'me',
    ]);
    expect(ranks(selectRankLines([], 'Some_User', 0))).toEqual(['me']);
  });
});

describe('tag uploader rank: loading', () => {
  beforeEach(() => clearTagRankCache());

  const requests = (reportBody: unknown, postCount = 5000) => {
    const fetchJson = vi.fn(async (url: string) => {
      if (url.startsWith('/tags.json')) {
        return [{name: 'tag_a', post_count: postCount}];
      }
      if (reportBody instanceof Error) throw reportBody;
      return reportBody;
    });
    const countUserPosts = vi.fn(async () => 7);
    return {fetchJson, countUserPosts};
  };
  const opts = {
    anonymous: false,
    knownUserPosts: null,
    to: '2026-12-22',
    ttlMs: 60_000,
    now: 1000,
  };

  it('takes the user posts from the report and caches the tag', async () => {
    const r = requests(report(200, 20));
    const card = await loadTagRankCard('tag_a', 'Some_User', r, opts);
    expect(card.tagPosts).toBe(5000);
    expect(card.userPosts).toBe(981);
    expect(card.ranking.state).toBe('ok');
    if (card.ranking.state === 'ok') expect(card.ranking.topPosts).toBe(1000);
    await loadTagRankCard('tag_a', 'Some_User', r, opts);
    expect(r.fetchJson).toHaveBeenCalledTimes(2);
    expect(r.countUserPosts).not.toHaveBeenCalled();
    await loadTagRankCard('tag_a', 'Some_User', r, {...opts, now: 70_000});
    expect(r.fetchJson).toHaveBeenCalledTimes(4);
  });

  it('uses the local count, else one count, outside the list', async () => {
    const r = requests(report(200));
    const local = await loadTagRankCard('tag_a', 'Some_User', r, {
      ...opts,
      knownUserPosts: 3,
    });
    expect(local.userPosts).toBe(3);
    expect(r.countUserPosts).not.toHaveBeenCalled();
    const counted = await loadTagRankCard('tag_a', 'Some_User', r, opts);
    expect(counted.userPosts).toBe(7);
    expect(r.countUserPosts).toHaveBeenCalledTimes(1);
  });

  it('sends a logged-out viewer no report', async () => {
    const r = requests(report(200));
    const card = await loadTagRankCard('tag_a', 'Some_User', r, {
      ...opts,
      anonymous: true,
    });
    expect(card.ranking).toEqual({state: 'locked'});
    expect(r.fetchJson).toHaveBeenCalledTimes(1);
    expect(card.userPosts).toBe(7);
  });

  it('shows a failed report as failed and asks again next time', async () => {
    const r = requests(new Error('HTTP 500'));
    const card = await loadTagRankCard('tag_a', 'Some_User', r, opts);
    expect(card.ranking).toEqual({state: 'failed'});
    expect(card.tagPosts).toBe(5000);
    await loadTagRankCard('tag_a', 'Some_User', r, opts);
    expect(r.fetchJson).toHaveBeenCalledTimes(4);
  });
});
