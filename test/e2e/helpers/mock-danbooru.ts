/**
 * A stand-in for Danbooru's JSON API, answering from one list of posts
 * (`fixtures/dashboard-seed.ts`). The populated-dashboard specs route every
 * API request here, so the script's own data layer runs as it does on the
 * site: its searches and counts are evaluated against the posts rather
 * than replayed from recorded answers, and a refactor that asks different
 * questions still gets consistent ones back.
 *
 * It models only what the dashboard asks. A search term or an endpoint it
 * does not know is recorded in `unhandled`, which the specs assert empty —
 * a new kind of request then fails the test instead of silently reading as
 * "no results".
 */
import type {Page, Route} from '@playwright/test';
import {readFileSync} from 'fs';
import {APP_AUTHOR_ID, APP_FORUM_POST_ID} from '../../../src/version';
import {
  SEED_NOW,
  SEED_USER,
  SEED_VIEWER,
  type SeedPost,
} from '../fixtures/dashboard-seed';

/** What the mock saw, for the spec's assertions. */
export interface MockDanbooru {
  /** Path + query of every API request, in order. */
  requests: string[];
  /** Requests or search terms the mock has no answer for. */
  unhandled: string[];
}

const THUMB_HOST = 'https://cdn.donmai.us';

/** A 1×1 blue-grey PNG: every thumbnail, whatever its URL. */
const GREY_PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPYceAMAAR4AkXb' +
    'YKCEAAAAAElFTkSuQmCC',
  'base64',
);

type Predicate = (post: SeedPost) => boolean;
type Order = (a: SeedPost, b: SeedPost) => number;

interface ParsedSearch {
  matches: Predicate;
  order: Order;
}

const byIdDesc: Order = (a, b) => b.id - a.id;

const ORDERS: Record<string, Order> = {
  id: (a, b) => a.id - b.id,
  id_desc: byIdDesc,
  score: (a, b) => b.score - a.score || byIdDesc(a, b),
  change: (a, b) =>
    Date.parse(b.updated_at) - Date.parse(a.updated_at) || byIdDesc(a, b),
  favcount: (a, b) => b.fav_count - a.fav_count || byIdDesc(a, b),
};

function allTags(post: SeedPost): string[] {
  return [
    post.tag_string_artist,
    post.tag_string_copyright,
    post.tag_string_character,
    post.tag_string_general,
    post.tag_string_meta,
  ]
    .join(' ')
    .split(' ')
    .filter(Boolean);
}

/** A tag name, `*` standing for any run of characters. */
function tagPredicate(name: string): Predicate {
  if (!name.includes('*')) return post => allTags(post).includes(name);
  const pattern = new RegExp(
    '^' +
      name
        .split('*')
        .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*') +
      '$',
  );
  return post => allTags(post).some(tag => pattern.test(tag));
}

/** `5`, `>5`, `>=5`, `<5`, `<=5`, `3..9`, `3...9`, `1,2,3`. */
function numberPredicate(
  spec: string,
  valueOf: (post: SeedPost) => number,
  parse: (text: string) => number = Number,
): Predicate | null {
  const range = /^(.+?)(\.\.\.?)(.+)$/.exec(spec);
  if (range) {
    const low = parse(range[1]);
    const high = parse(range[3]);
    const open = range[2] === '...';
    return post => {
      const v = valueOf(post);
      return v >= low && (open ? v < high : v <= high);
    };
  }
  const cmp = /^(>=|<=|>|<)(.+)$/.exec(spec);
  if (cmp) {
    const bound = parse(cmp[2]);
    const ops: Record<string, (v: number) => boolean> = {
      '>': v => v > bound,
      '>=': v => v >= bound,
      '<': v => v < bound,
      '<=': v => v <= bound,
    };
    return post => ops[cmp[1]](valueOf(post));
  }
  const list = spec.split(',').map(parse);
  if (list.some(Number.isNaN)) return null;
  return post => list.includes(valueOf(post));
}

const STATUS: Record<string, Predicate> = {
  any: () => true,
  all: () => true,
  deleted: post => post.is_deleted,
  banned: post => post.is_banned,
  pending: post => post.is_pending,
  flagged: post => post.is_flagged,
  appealed: () => false,
  active: post => !post.is_deleted && !post.is_pending && !post.is_flagged,
};

/** The fixture account's favourites: every seventh of its own posts. */
const isFavourite: Predicate = post => post.id % 7 === 0;

/** Each metatag the mock reads: its value to a test, null if unreadable. */
const METATAGS: Record<string, (value: string) => Predicate | null> = {
  user: value => (value === SEED_USER.name ? () => true : () => false),
  fav: value => (value === SEED_USER.name ? isFavourite : () => false),
  ordfav: value => (value === SEED_USER.name ? isFavourite : () => false),
  status: value => STATUS[value] ?? null,
  rating: value => {
    const wanted = value.split(',').map(r => r[0]);
    return post => wanted.includes(post.rating);
  },
  id: value => numberPredicate(value, post => post.id),
  score: value => numberPredicate(value, post => post.score),
  gentags: value => numberPredicate(value, post => post.tag_count_general),
  tagcount: value => numberPredicate(value, post => post.tag_count),
  // A bare date is its midnight in the account's zone (UTC here).
  date: value =>
    numberPredicate(
      value,
      post => Date.parse(post.created_at),
      text => Date.parse(`${text}T00:00:00.000Z`),
    ),
  has: value => (value === 'commentary' ? post => post.has_commentary : null),
  is: value => {
    if (value === 'sfw') return post => 'gs'.includes(post.rating);
    if (value === 'nsfw') return post => 'qe'.includes(post.rating);
    return STATUS[value] ?? null;
  },
  age: value => agePredicate(value),
};

function metatagPredicate(name: string, value: string): Predicate | null {
  return METATAGS[name]?.(value) ?? null;
}

const AGE_UNIT_MS: Record<string, number> = {
  d: 86_400_000,
  w: 7 * 86_400_000,
  mo: 30 * 86_400_000,
  y: 365 * 86_400_000,
};

/** `age:<1w`: uploaded less than a week before the test clock's start. */
function agePredicate(spec: string): Predicate | null {
  const parts = /^(<|>)(\d+)(d|w|mo|y)$/.exec(spec);
  if (!parts) return null;
  const cutoff =
    Date.parse(SEED_NOW) - Number(parts[2]) * AGE_UNIT_MS[parts[3]];
  return parts[1] === '<'
    ? post => Date.parse(post.created_at) > cutoff
    : post => Date.parse(post.created_at) < cutoff;
}

/** Reads a search as Danbooru would, noting what it cannot read. */
function parseSearch(tags: string, unhandled: string[]): ParsedSearch {
  const required: Predicate[] = [];
  const anyOf: Predicate[] = [];
  let order: Order = byIdDesc;
  for (const term of tags.split(/\s+/).filter(Boolean)) {
    const negated = term.startsWith('-');
    const optional = term.startsWith('~');
    const body = negated || optional ? term.slice(1) : term;
    const meta = /^([a-z_]+):(.+)$/.exec(body);
    let predicate: Predicate | null;
    if (meta && meta[1] === 'order') {
      if (ORDERS[meta[2]]) order = ORDERS[meta[2]];
      else unhandled.push(`search term ${term}`);
      continue;
    } else if (meta && meta[1] === 'limit') {
      continue;
    } else if (meta) {
      // No fixture tag holds a colon, so `word:` is always a metatag.
      predicate = metatagPredicate(meta[1], meta[2]);
    } else {
      predicate = tagPredicate(body);
    }
    if (!predicate) {
      unhandled.push(`search term ${term}`);
      continue;
    }
    const found = predicate;
    if (optional) anyOf.push(found);
    else required.push(negated ? post => !found(post) : found);
  }
  return {
    matches: post =>
      required.every(p => p(post)) &&
      (anyOf.length === 0 || anyOf.some(p => p(post))),
    order,
  };
}

function thumbnails(post: SeedPost) {
  const base = `${THUMB_HOST}/fixture/${post.id}`;
  return {
    preview_file_url: `${base}-180.jpg`,
    file_url: `${base}-original.jpg`,
    large_file_url: `${base}-sample.jpg`,
    media_asset: {
      variants: [
        {
          type: '180x180',
          url: `${base}-180.jpg`,
          width: 180,
          height: 180,
          file_ext: 'jpg',
        },
        {
          type: '360x360',
          url: `${base}-360.jpg`,
          width: 360,
          height: 360,
          file_ext: 'jpg',
        },
        {
          type: '720x720',
          url: `${base}-720.webp`,
          width: 720,
          height: 720,
          file_ext: 'webp',
        },
      ],
    },
  };
}

/** The post as `/posts.json` gives it, cut down to `only` when present. */
function serializePost(post: SeedPost, only: string | null): object {
  const {has_commentary: _hasCommentary, ...fields} = post;
  const characters = post.tag_string_character.split(' ').filter(Boolean);
  const full: Record<string, unknown> = {
    ...fields,
    tag_count_character: characters.length,
    ...thumbnails(post),
  };
  if (!only) return full;
  const picked: Record<string, unknown> = {};
  for (const field of only.split(',')) {
    const name = field.replace(/\[.*$/, '');
    if (name in full) picked[name] = full[name];
  }
  return picked;
}

function searchPosts(
  posts: SeedPost[],
  params: URLSearchParams,
  unhandled: string[],
): SeedPost[] {
  const search = parseSearch(params.get('tags') ?? '', unhandled);
  const limit = Number(params.get('limit') ?? 20);
  const found = posts.filter(search.matches).sort(search.order);
  const page = params.get('page') ?? '1';
  const cursor = /^([ab])(\d+)$/.exec(page);
  if (cursor) {
    const id = Number(cursor[2]);
    return cursor[1] === 'b'
      ? found
          .filter(p => p.id < id)
          .sort(byIdDesc)
          .slice(0, limit)
      : found
          .filter(p => p.id > id)
          .sort((a, b) => a.id - b.id)
          .slice(0, limit)
          .reverse();
  }
  const start = (Number(page) - 1) * limit;
  return found.slice(start, start + limit);
}

/** Posts on the whole site, for the searches that name no account. */
const SITE_POSTS = 9_000_000;

/**
 * The site's most used general tags and the share of all posts each is
 * on. The tag cloud drops a tag the account uses no more than the site
 * does, so these must differ from the fixture account's own shares.
 */
const SITE_TOP_GENERAL: ReadonlyArray<[string, number]> = [
  ['1girl', 0.62],
  ['solo', 0.5],
  ['long_hair', 0.43],
  ['looking_at_viewer', 0.3],
  ['smile', 0.28],
  ['blush', 0.27],
  ['open_mouth', 0.22],
  ['short_hair', 0.21],
  ['simple_background', 0.18],
  ['shirt', 0.17],
  ['skirt', 0.16],
  ['blonde_hair', 0.15],
  ['white_background', 0.14],
  ['brown_hair', 0.14],
  ['black_hair', 0.14],
  ['thighhighs', 0.11],
  ['gloves', 0.11],
  ['dress', 0.1],
  ['1boy', 0.1],
  ['bow', 0.09],
];

/** Whether a search is about the whole site rather than the account. */
function isSiteWide(tags: string): boolean {
  return !/(^|\s)(user|fav|ordfav|id):/.test(tags);
}

/** `/related_tag.json`: the tags of a category on the matching posts. */
function relatedTags(
  posts: SeedPost[],
  params: URLSearchParams,
  unhandled: string[],
): object {
  const query = params.get('search[query]') ?? '';
  const category = Number(params.get('search[category]') ?? 0);
  const limit = Number(params.get('limit') ?? 25);
  const fieldOf: Record<number, (p: SeedPost) => string> = {
    0: p => p.tag_string_general,
    1: p => p.tag_string_artist,
    3: p => p.tag_string_copyright,
    4: p => p.tag_string_character,
    5: p => p.tag_string_meta,
  };
  const field = fieldOf[category];
  if (!field) {
    unhandled.push(`related_tag category ${category}`);
    return {query, related_tags: []};
  }
  if (isSiteWide(query)) {
    if (query !== 'status:any' || category !== 0) {
      unhandled.push(`site-wide related_tag ${query} (category ${category})`);
    }
    return {
      query,
      post_count: SITE_POSTS,
      related_tags: SITE_TOP_GENERAL.slice(0, limit).map(([name, share]) => ({
        tag: {name, category, post_count: Math.round(share * SITE_POSTS)},
        frequency: share,
      })),
    };
  }
  const matching = posts.filter(parseSearch(query, unhandled).matches);
  const counts = new Map<string, number>();
  for (const post of matching) {
    for (const tag of field(post).split(' ').filter(Boolean)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  const related = [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({
      tag: {name, category, post_count: siteCount(name, count)},
      frequency: matching.length > 0 ? count / matching.length : 0,
    }));
  return {query, post_count: matching.length, related_tags: related};
}

/**
 * A tag's post count on the whole site: a fixed multiple of the fixture
 * account's own count, different per tag and stable across runs.
 */
function siteCount(name: string, ownCount: number): number {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (ownCount + 1) * (20 + (hash % 400));
}

/** Tags that imply another, so the pies' top-level check has both kinds. */
const IMPLICATIONS: ReadonlyArray<[string, string]> = [
  ['fate/grand_order', 'fate_(series)'],
  ['fate/stay_night', 'fate_(series)'],
  ['idolmaster_cinderella_girls', 'idolmaster'],
];

function implications(params: URLSearchParams): object[] {
  /** The names a side is limited to, or null when it is not searched. */
  const namesOf = (side: string): string[] | null => {
    const one = params.get(`search[${side}_name_matches]`);
    const many = params.get(`search[${side}_name_comma]`);
    return one ? [one] : many ? many.split(',') : null;
  };
  const antecedents = namesOf('antecedent');
  const consequents = namesOf('consequent');
  return IMPLICATIONS.filter(
    ([antecedent, consequent]) =>
      (antecedents === null || antecedents.includes(antecedent)) &&
      (consequents === null || consequents.includes(consequent)),
  ).map(([antecedent_name, consequent_name], i) => ({
    id: i + 1,
    antecedent_name,
    consequent_name,
    status: 'active',
  }));
}

/** The account's level history, as the feedback Danbooru leaves. */
const LEVEL_FEEDBACK = [
  {
    id: 1,
    created_at: '2022-09-12T03:10:00.000+00:00',
    category: 'neutral',
    body: 'You have been promoted to a Gold level account from Member.',
  },
  {
    id: 2,
    created_at: '2024-02-03T17:45:00.000+00:00',
    category: 'neutral',
    body: 'You have been promoted to a Builder level account from Gold.',
  },
];

/**
 * General tags the account created, as NNTBot's daily forum reports list
 * them: one aliased away, one deprecated, the rest in use.
 */
const CREATED_TAGS: ReadonlyArray<{
  name: string;
  posts: number;
  reported: string;
  deprecated?: boolean;
  aliasedTo?: string;
}> = [
  {name: 'holding_lantern_(fixture)', posts: 1240, reported: '2023-04-02'},
  {name: 'striped_scarf_(fixture)', posts: 312, reported: '2023-04-02'},
  {name: 'paper_crane_(fixture)', posts: 47, reported: '2024-11-19'},
  {
    name: 'old_spelling_(fixture)',
    posts: 0,
    reported: '2024-11-19',
    aliasedTo: 'new_spelling_(fixture)',
  },
  {
    name: 'retired_idea_(fixture)',
    posts: 0,
    reported: '2025-07-08',
    deprecated: true,
  },
];

/** Post counts of the tags the created ones were aliased to. */
const ALIAS_TARGET_POSTS: Record<string, number> = {
  'new_spelling_(fixture)': 85,
};

/** One forum post per report date, in NNTBot's DText. */
function tagReports(): object[] {
  const dates = [...new Set(CREATED_TAGS.map(t => t.reported))];
  return dates.map((date, i) => {
    const rows = CREATED_TAGS.filter(t => t.reported === date)
      .map(
        t =>
          `[tr][td][[${t.name.replace(/_/g, ' ')}]] "»":[/posts?tags=${t.name}] [/td]` +
          `[td]"${SEED_USER.name}":[/users/${SEED_USER.id}][/td][/tr]`,
      )
      .join('\n');
    return {
      id: 1000 + i,
      created_at: `${date}T00:05:00.000+00:00`,
      body:
        `h4. Daily Report (${date})\n\nh5. New General Tags\n\n` +
        `[table][tbody]\n${rows}\n[/tbody][/table]\n\nh5. New Artist Tags\n`,
    };
  });
}

/**
 * Posts on all of Danbooru for the tags Signature Characters is drawn
 * from: a few the seeded account holds a large share of, a few it holds
 * almost whole, and some far too large for it to matter. Any other tag has
 * nine times the account's uploads and 1,234 more.
 */
const TAG_POSTS: Readonly<Record<string, number>> = {
  'shiroko_(blue_archive)': 2300,
  houshou_marine: 1050,
  'amiya_(arknights)': 1700,
  eevee: 180,
  tohsaka_rin: 130,
  nishizumi_miho: 61,
  'special_week_(umamusume)': 40,
  'artoria_pendragon_(fate)': 48000,
  hatsune_miku: 120000,
  hakurei_reimu: 90000,
  kirisame_marisa: 70000,
  pikachu: 2400,
  blue_archive: 7800,
  girls_und_panzer: 90,
  touhou: 950000,
  vocaloid: 180000,
  fixture_artist_a: 41000,
  fixture_artist_b: 9000,
  fixture_artist_c: 1500,
  fixture_artist_f: 118,
};

const sitePosts = (name: string, mine: number): number =>
  TAG_POSTS[name] ?? mine * 9 + 1234;

/** The seeded account's uploads per character, copyright and artist tag. */
const seedTagCounts = new WeakMap<SeedPost[], Map<string, number>>();
function seedTagCountsOf(posts: SeedPost[]): Map<string, number> {
  let counts = seedTagCounts.get(posts);
  if (!counts) {
    counts = new Map();
    for (const p of posts) {
      const tags = `${p.tag_string_character} ${p.tag_string_copyright} ${p.tag_string_artist}`;
      for (const tag of new Set(tags.split(' ').filter(Boolean))) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    seedTagCounts.set(posts, counts);
  }
  return counts;
}

function tagRecords(posts: SeedPost[], params: URLSearchParams): object[] {
  const exact = params.get('search[name]');
  if (exact !== null) {
    // At a glance's tag card: the tag's post count, site-wide.
    const mine = posts.filter(parseSearch(exact, []).matches).length;
    return [{name: exact, post_count: sitePosts(exact, mine)}];
  }
  const names = (params.get('search[name_comma]') ?? '').split(',');
  const mine = seedTagCountsOf(posts);
  return names.flatMap(name => {
    // Signature Characters: the post counts of the account's own tags.
    const uploads = mine.get(name);
    if (uploads !== undefined) {
      return [{name, post_count: sitePosts(name, uploads)}];
    }
    const created = CREATED_TAGS.find(t => t.name === name);
    if (created) {
      return [
        {
          name,
          post_count: created.posts,
          is_deprecated: created.deprecated ?? false,
        },
      ];
    }
    return name in ALIAS_TARGET_POSTS
      ? [{name, post_count: ALIAS_TARGET_POSTS[name], is_deprecated: false}]
      : [];
  });
}

function tagAliases(params: URLSearchParams): object[] {
  const name = params.get('search[antecedent_name]');
  const created = CREATED_TAGS.find(t => t.name === name && t.aliasedTo);
  return created
    ? [
        {
          antecedent_name: created.name,
          consequent_name: created.aliasedTo,
          status: 'active',
        },
      ]
    : [];
}

/** Endpoints answered with an empty list: nothing for this account. */
const EMPTY_LISTS = new Set([
  '/user_name_change_requests.json',
  '/post_versions.json',
  '/note_versions.json',
  '/wiki_page_versions.json',
  '/artist_versions.json',
  '/artist_commentary_versions.json',
  '/pool_versions.json',
  '/post_approvals.json',
  '/comments.json',
  '/post_appeals.json',
]);

type Endpoint = (
  posts: SeedPost[],
  params: URLSearchParams,
  unhandled: string[],
) => unknown;

function countPosts(
  posts: SeedPost[],
  params: URLSearchParams,
  unhandled: string[],
): object {
  const tags = params.get('tags') ?? '';
  if (isSiteWide(tags)) {
    if (tags !== 'status:any') unhandled.push(`site-wide count ${tags}`);
    return {counts: {posts: SITE_POSTS}};
  }
  const search = parseSearch(tags, unhandled);
  return {counts: {posts: posts.filter(search.matches).length}};
}

function randomPost(
  posts: SeedPost[],
  params: URLSearchParams,
  unhandled: string[],
): object {
  const found = posts.filter(
    parseSearch(params.get('tags') ?? '', unhandled).matches,
  );
  // "Random" is the middle match: the same post on every run.
  return found.length > 0
    ? serializePost(found[Math.floor(found.length / 2)], params.get('only'))
    : {success: false, error: 'ActiveRecord::RecordNotFound'};
}

/**
 * `/reports/posts.json` grouped by uploader (At a glance's tag card): the
 * seed user among made-up uploaders whose counts fall by 3% a rank from
 * twice the user's, so the user lands near rank 24. At most `group_limit`
 * rows, most first, names as `User#pretty_name` writes them.
 */
function uploaderReport(
  posts: SeedPost[],
  params: URLSearchParams,
  unhandled: string[],
): object {
  if (
    params.get('search[group]') !== 'uploader' ||
    params.get('search[period]')
  ) {
    unhandled.push(`report ${params.toString()}`);
    return [];
  }
  const tags = (params.get('search[tags]') ?? '').replace(' status:any', '');
  const mine = posts.filter(parseSearch(tags, unhandled).matches).length;
  const limit = Number(params.get('search[group_limit]') ?? 10);
  const rows = Array.from({length: 400}, (_, i) => ({
    uploader: `uploader ${i + 1}`,
    posts: Math.max(1, Math.round(mine * 2 * 0.97 ** i)),
  }));
  rows.push({uploader: SEED_USER.name.replace(/_/g, ' '), posts: mine});
  rows.sort((a, b) => b.posts - a.posts);
  return rows.slice(0, limit);
}

/** The endpoints the mock answers, by path. */
const ENDPOINTS: Record<string, Endpoint> = {
  '/counts/posts.json': countPosts,
  '/posts.json': (posts, params, unhandled) =>
    searchPosts(posts, params, unhandled).map(p =>
      serializePost(p, params.get('only')),
    ),
  '/posts/random.json': randomPost,
  '/related_tag.json': relatedTags,
  '/tag_implications.json': (_posts, params) => implications(params),
  '/forum_posts.json': (_posts, params) =>
    (params.get('search[body_matches]') ?? '').includes(SEED_USER.name)
      ? tagReports()
      : [],
  // The script's own topic, asked when a ⚙ opens: a list of old releases.
  [`/forum_posts/${APP_FORUM_POST_ID}.json`]: () => ({
    id: APP_FORUM_POST_ID,
    creator_id: APP_AUTHOR_ID,
    body: 'h4. Latest edits\n\n* Version 1.0.0',
  }),
  '/tags.json': (posts, params) => tagRecords(posts, params),
  '/reports/posts.json': uploaderReport,
  '/tag_aliases.json': (_posts, params) => tagAliases(params),
  '/user_feedbacks.json': (_posts, params) => {
    const word = (params.get('search[body_matches]') ?? '').split(' ')[0];
    return LEVEL_FEEDBACK.filter(f => f.body.includes(word));
  },
  // The uploaders Uploader Type draws.
  '/users.json': (_posts, params) =>
    (params.get('search[id]') ?? '')
      .split(',')
      .filter(Boolean)
      .map(id => ({id: Number(id), name: `uploader_${id}`})),
  [`/users/${SEED_USER.id}.json`]: posts => ({
    id: SEED_USER.id,
    name: SEED_USER.name,
    level: 32,
    level_string: 'Builder',
    created_at: SEED_USER.joined,
    post_upload_count: posts.length,
  }),
};

/** The JSON body for a request, or undefined for an unknown endpoint. */
function answer(
  posts: SeedPost[],
  url: URL,
  unhandled: string[],
): unknown | undefined {
  const endpoint = ENDPOINTS[url.pathname];
  if (endpoint) return endpoint(posts, url.searchParams, unhandled);
  return EMPTY_LISTS.has(url.pathname) ? [] : undefined;
}

/**
 * `X-Rate-Limit` for the actions Danbooru limits on their own, always
 * reporting a bucket one request short of full: the script's limiter then
 * never holds a lane back, and a pie tab of thirty counts does not take
 * thirty seconds. The action is `controller:action` and the values are
 * Danbooru's (`ApplicationController#rate_limit`, the policies'
 * `rate_limit_for_*`; danbooru `f7128f8`).
 */
const FULL_BUCKETS: Record<string, string> = {
  '/counts/posts.json': JSON.stringify({
    action: 'counts:posts',
    rate: 1,
    burst: 15,
    cost: 1,
    limits: {[`users/${SEED_VIEWER.id}`]: 14},
  }),
  '/reports/posts.json': JSON.stringify({
    action: 'reports:show',
    rate: 1 / 3,
    burst: 15,
    cost: 1,
    limits: {[`users/${SEED_VIEWER.id}`]: 14},
  }),
  '/related_tag.json': JSON.stringify({
    action: 'related_tags:show',
    rate: 1,
    burst: 30,
    cost: 1,
    limits: {[`users/${SEED_VIEWER.id}`]: 29},
  }),
};

/** Paths the dev server itself serves; everything else `.json` is API. */
function isApiRequest(url: URL): boolean {
  if (!url.pathname.endsWith('.json')) return false;
  return !/^\/(test|src|node_modules|@)/.test(url.pathname);
}

/**
 * Makes the page's modules use the `d3` global the harness loaded from the
 * CDN, as the built userscript does (`externalGlobals`). The dev server
 * otherwise gives them the npm module, which d3-cloud — a script that adds
 * `layout.cloud` to the global — never reaches, and the tag cloud throws.
 *
 * The replacement module re-exports every name of the global; the names
 * come from the same UMD build in `node_modules`.
 */
async function serveGlobalD3(page: Page): Promise<void> {
  const umd = readFileSync('node_modules/d3/dist/d3.min.js', 'utf-8');
  const names: Record<string, unknown> = {};
  new Function('exports', 'module', umd)(names, {});
  const body =
    'const g = globalThis.d3;\n' +
    [...Object.keys(names), 'layout']
      .map(name => `export const ${name} = g.${name};`)
      .join('\n');
  await page.route(/\/node_modules\/\.vite\/deps\/d3\.js/, route =>
    route.fulfill({status: 200, contentType: 'text/javascript', body}),
  );
}

/**
 * Uploader Type compares with a sample a release renews
 * (`src/core/uploader-type-sample.ts`). The pictures must not follow it, so
 * the page gets a sample that stays: that file as it was on 2026-12-24, its
 * user ids replaced by made-up ones in the same order.
 */
async function serveFixedSample(page: Page): Promise<void> {
  const sample = readFileSync(
    'test/e2e/fixtures/uploader-type-sample.json',
    'utf-8',
  );
  await page.route(/\/src\/core\/uploader-type-sample\.ts/, route =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      body: `export const UPLOADER_TYPE_SAMPLE = ${sample};`,
    }),
  );
}

/**
 * Routes the page's Danbooru API requests and thumbnail loads to the mock.
 * Call before `page.goto`.
 */
export async function mockDanbooru(
  page: Page,
  posts: SeedPost[],
): Promise<MockDanbooru> {
  const seen: MockDanbooru = {requests: [], unhandled: []};
  await serveGlobalD3(page);
  await serveFixedSample(page);

  await page.route(isApiRequest, async (route: Route) => {
    const url = new URL(route.request().url());
    seen.requests.push(url.pathname + decodeURIComponent(url.search));
    const body = answer(posts, url, seen.unhandled);
    if (body === undefined) {
      seen.unhandled.push(`endpoint ${url.pathname}${url.search}`);
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: '{}',
      });
      return;
    }
    const headers: Record<string, string> = {
      date: new Date(SEED_NOW).toUTCString(),
    };
    const bucket = FULL_BUCKETS[url.pathname];
    if (bucket) headers['x-rate-limit'] = bucket;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers,
      body: JSON.stringify(body),
    });
  });

  await page.route(`${THUMB_HOST}/**`, route =>
    route.fulfill({status: 200, contentType: 'image/png', body: GREY_PIXEL}),
  );

  return seen;
}
