// @vitest-environment jsdom
/**
 * How the created tags are gathered: the reports under every name the user
 * had, what the tags are now, and where the aliased ones went. The cache is a
 * real IndexedDB (fake-indexeddb).
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {Database} from '../../../src/core/database';
import type {RateLimitedFetch} from '../../../src/core/rate-limiter';
import type {TargetUser} from '../../../src/types';

const USER = {id: '42', name: 'Painter'} as TargetUser;

interface Tag {
  name: string;
  post_count: number;
  is_deprecated?: boolean;
}

/** What Danbooru has. */
let formerNames: Array<{original_name: string | null}>;
let reports: Array<{body: string; created_at?: string}>;
let tags: Tag[];
let aliases: Record<string, string>;
/** The paths that fail, with what each does in place of its answer. */
let broken: Record<string, () => {status: number; body: unknown}>;
let asked: URL[];
let db: Database;

/** The accounts of the reports. Painter was Sketcher before. */
const IDS: Record<string, number> = {Painter: 42, Sketcher: 42, Other: 7};

/** One row of a report's table: a tag and who put it on posts. */
const row = (tag: string, ...names: string[]) =>
  `[tr]
[td][[${tag}]] "»":[/posts?tags=x] [/td]
[td]${names.map(name => `"${name}":[/users/${IDS[name]}]`).join(', ')}[/td]
[/tr]`;

const report = (day: string, ...rows: string[]) => ({
  body: `h4. Daily Report (${day})\n\nh5. New General Tags\n${rows.join('\n')}\nh5. Repopulated General Tags`,
  created_at: '2026-01-01T00:00:00.000-05:00',
});

function answer(url: URL): {status: number; body: unknown} {
  const search = (key: string) => url.searchParams.get(`search[${key}]`) ?? '';
  const failure = broken[url.pathname];
  if (failure) return failure();
  let body: unknown;
  switch (url.pathname) {
    case '/user_name_change_requests.json':
      body = formerNames;
      break;
    case '/forum_posts.json': {
      // The full text search finds the reports that name the user.
      const name = search('body_matches').replace('tag report ', '');
      body = reports.filter(r => r.body.includes(`"${name}"`));
      break;
    }
    case '/tags.json': {
      const names = search('name_comma').split(',');
      body = tags.filter(t => names.includes(t.name));
      break;
    }
    case '/tag_aliases.json': {
      const target = aliases[search('antecedent_name')];
      body = target ? [{consequent_name: target}] : [];
      break;
    }
    default:
      throw new Error(`Not expected: ${url.pathname}`);
  }
  return {status: 200, body};
}

const limiter = {
  fetch: async (path: string) => {
    const url = new URL(path, 'https://danbooru.donmai.us');
    asked.push(url);
    const {status, body} = answer(url);
    return {ok: status === 200, status, json: async () => body};
  },
} as unknown as RateLimitedFetch;

const load = (user = USER, onProgress?: (message: string) => void) =>
  new AnalyticsDataManager(db, limiter).getCreatedTags(user, onProgress);

/** The values one path was asked for, by its search field. */
const askedFor = (pathname: string, field: string) =>
  asked
    .filter(url => url.pathname === pathname)
    .map(url => url.searchParams.get(`search[${field}]`));

const refused = () => ({status: 500, body: {success: false}});
const unanswered = () => {
  throw new Error('offline');
};

beforeEach(() => {
  db = new Database();
  formerNames = [];
  reports = [];
  tags = [];
  aliases = {};
  broken = {};
  asked = [];
  localStorage.clear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  db.close();
  await Dexie.delete('DanbooruGrassDB');
});

describe('the list', () => {
  it('has what each tag is now, the most used first', async () => {
    reports = [
      report('2026-03-02', row('small hat', 'Painter')),
      report('2026-03-01', row('tall boots', 'Painter'), row('cape', 'Other')),
    ];
    tags = [
      {name: 'small_hat', post_count: 4, is_deprecated: true},
      {name: 'tall_boots', post_count: 90},
      {name: 'cape', post_count: 500},
    ];

    expect(await load()).toEqual([
      {
        tagName: 'tall_boots',
        displayName: 'tall boots',
        postCount: 90,
        isDeprecated: false,
        aliasedTo: null,
        reportDate: '2026-03-01',
      },
      {
        tagName: 'small_hat',
        displayName: 'small hat',
        postCount: 4,
        isDeprecated: true,
        aliasedTo: null,
        reportDate: '2026-03-02',
      },
    ]);
    // Neither tag is empty, so no alias is asked for.
    expect(askedFor('/tag_aliases.json', 'antecedent_name')).toEqual([]);
  });

  it('is empty without a report, and asks for no tag', async () => {
    expect(await load()).toEqual([]);
    expect(askedFor('/tags.json', 'name_comma')).toEqual([]);
  });

  it('asks nothing for a user without a name', async () => {
    expect(await load({id: '42', name: ''} as TargetUser)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("takes the post's day when the report names none", async () => {
    const undated = report('2026-03-01', row('cape', 'Painter'));
    undated.body = undated.body.replace(' (2026-03-01)', '');
    reports = [undated];

    expect((await load())[0].reportDate).toBe('2026-01-01');
  });

  it('asks for the tags a hundred at a time', async () => {
    const names = Array.from({length: 101}, (_, i) => `tag ${i}`);
    reports = [report('2026-03-01', ...names.map(n => row(n, 'Painter')))];
    tags = names.map((n, i) => ({
      name: n.replace(' ', '_'),
      post_count: i + 1,
    }));

    const items = await load();

    expect(
      askedFor('/tags.json', 'name_comma').map(s => s?.split(',').length),
    ).toEqual([100, 1]);
    expect(items).toHaveLength(101);
    expect(items[0]).toMatchObject({tagName: 'tag_100', postCount: 101});
  });
});

describe('the names the user had', () => {
  it('are searched too, each once', async () => {
    formerNames = [
      {original_name: 'Sketcher'},
      {original_name: 'Painter'},
      {original_name: 'Sketcher'},
      {original_name: null},
    ];
    reports = [
      report('2026-03-01', row('cape', 'Painter')),
      report('2020-05-05', row('old hat', 'Sketcher')),
    ];

    const items = await load();

    expect(askedFor('/user_name_change_requests.json', 'user_id')).toEqual([
      '42',
    ]);
    expect(askedFor('/forum_posts.json', 'body_matches')).toEqual([
      'tag report Painter',
      'tag report Sketcher',
    ]);
    expect(items.map(i => i.tagName).sort()).toEqual(['cape', 'old_hat']);
  });

  it('list a tag once that was reported under two of them', async () => {
    formerNames = [{original_name: 'Sketcher'}];
    reports = [report('2026-03-01', row('cape', 'Painter', 'Sketcher'))];

    expect(await load()).toHaveLength(1);
  });

  it.each([
    ['refused', refused],
    ['not answered', unanswered],
  ])('leave the current one when they are %s', async (_, failure) => {
    broken['/user_name_change_requests.json'] = failure;
    reports = [report('2026-03-01', row('cape', 'Painter'))];

    expect((await load()).map(i => i.tagName)).toEqual(['cape']);
  });
});

describe('an empty tag', () => {
  beforeEach(() => {
    reports = [
      report('2026-03-01', row('red cape', 'Painter'), row('hood', 'Painter')),
    ];
  });

  it('that was aliased has the name and the count of the other tag', async () => {
    tags = [
      {name: 'red_cape', post_count: 0},
      {name: 'hood', post_count: 7},
      {name: 'cape', post_count: 500},
    ];
    aliases = {red_cape: 'cape'};

    expect(await load()).toMatchObject([
      {tagName: 'red_cape', postCount: 500, aliasedTo: 'cape'},
      {tagName: 'hood', postCount: 7, aliasedTo: null},
    ]);
    expect(askedFor('/tag_aliases.json', 'antecedent_name')).toEqual([
      'red_cape',
    ]);
  });

  it('stays in the list when it has no alias or no longer exists', async () => {
    tags = [{name: 'hood', post_count: 0}];

    expect(await load()).toMatchObject([
      {tagName: 'red_cape', postCount: 0, aliasedTo: null},
      {tagName: 'hood', postCount: 0, aliasedTo: null},
    ]);
    expect(askedFor('/tag_aliases.json', 'antecedent_name').sort()).toEqual([
      'hood',
      'red_cape',
    ]);
  });

  it.each([
    ['refused', refused],
    ['not answered', unanswered],
  ])(
    'has no known number of posts while its alias is %s, and is asked again',
    async (_, failure) => {
      tags = [
        {name: 'red_cape', post_count: 0},
        {name: 'hood', post_count: 7},
        {name: 'cape', post_count: 500},
      ];
      aliases = {red_cape: 'cape'};
      broken['/tag_aliases.json'] = failure;

      expect(await load()).toMatchObject([
        {tagName: 'hood', postCount: 7},
        {tagName: 'red_cape', postCount: null, aliasedTo: null},
      ]);
      expect(await db.piestats.count()).toBe(0);

      broken = {};
      expect(await load()).toMatchObject([
        {tagName: 'red_cape', postCount: 500, aliasedTo: 'cape'},
        {tagName: 'hood', postCount: 7},
      ]);
      expect(await db.piestats.count()).toBe(1);
    },
  );
});

describe('the progress', () => {
  it('tells each step', async () => {
    formerNames = [{original_name: 'Sketcher'}];
    reports = [report('2026-03-01', row('red cape', 'Painter'))];
    aliases = {red_cape: 'cape'};
    const said: string[] = [];

    await load(USER, message => said.push(message));

    expect(said).toEqual([
      'Checking previous usernames…',
      'Searching reports for Painter… (1/2)',
      'Searching reports for Sketcher… (2/2)',
      'Found 1 tag. Fetching current status…',
      'Fetching tag status… (1/1)',
      'Checking aliases for 1 empty tag…',
      'Checking aliases… (1/1)',
      'Fetching aliased tag counts…',
      'Finalizing…',
    ]);
  });
});

describe('the cache', () => {
  beforeEach(() => {
    reports = [report('2026-03-01', row('cape', 'Painter'))];
    tags = [{name: 'cape', post_count: 5}];
  });

  it('answers the next time without a request', async () => {
    const first = await load();
    asked = [];

    expect(await load()).toEqual(first);
    expect(asked).toEqual([]);
  });

  it('is left once it is older than the counts are kept', async () => {
    await load();
    const later = Date.now() + 11 * 60_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    tags = [{name: 'cape', post_count: 6}];

    expect((await load())[0].postCount).toBe(6);
  });

  it('is not used for a user without an id, nor are the former names', async () => {
    const nameless = {id: null, name: 'Painter'} as unknown as TargetUser;

    await load(nameless);
    await load(nameless);

    expect(askedFor('/user_name_change_requests.json', 'user_id')).toEqual([]);
    expect(askedFor('/forum_posts.json', 'body_matches')).toHaveLength(2);
    expect(await db.piestats.count()).toBe(0);
  });
});

describe('a failure', () => {
  beforeEach(() => {
    reports = [report('2026-03-01', row('cape', 'Painter'))];
    tags = [{name: 'cape', post_count: 5}];
  });

  it.each([
    ['the reports are refused', '/forum_posts.json', refused, 'HTTP 500'],
    ['the tags are refused', '/tags.json', refused, 'HTTP 500'],
    [
      'the reply is not a list',
      '/tags.json',
      () => ({status: 200, body: {success: false}}),
      'The reply is not a list',
    ],
  ])(
    'is told when %s, and the next load asks again',
    async (_, path, failure, message) => {
      broken[path] = failure;

      await expect(load()).rejects.toThrow(message);
      expect(await db.piestats.count()).toBe(0);

      broken = {};
      expect(await load()).toHaveLength(1);
    },
  );
});
