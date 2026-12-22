/**
 * A made-up Danbooru account for the populated-dashboard baseline: 8000
 * uploads generated from a fixed seed, in the shape `/posts.json` returns.
 *
 * Two readers share it so they cannot disagree: the harness page
 * (`harness/user-analytics-full.html`) stores the posts as the synced rows,
 * and the mock server (`helpers/mock-danbooru.ts`) answers searches and
 * counts from the same list. No imports: Vite serves this file to the
 * browser and Playwright loads it in Node.
 *
 * Changing anything here changes every screenshot taken from it.
 */

/** The account the dashboard is opened for. */
export const SEED_USER = {
  id: 42,
  name: 'fixture_user',
  joined: '2022-01-01T00:00:00.000+00:00',
} as const;

/** The moment the test clock starts at. */
export const SEED_NOW = '2026-06-15T12:00:00.000Z';

/**
 * The logged-in account looking at the dashboard, as Danbooru describes
 * it on `<body>`: a Member (level 20, three search terms) whose time zone
 * is UTC, so a timestamp's day is the same wherever the test runs.
 */
export const SEED_VIEWER = {
  id: 7,
  name: 'fixture_viewer',
  level: 20,
  timeZone: 'UTC',
} as const;

/** A post as the mock server holds it: every field any request asks for. */
export interface SeedPost {
  id: number;
  uploader_id: number;
  created_at: string;
  updated_at: string;
  score: number;
  up_score: number;
  down_score: number;
  fav_count: number;
  rating: string;
  is_deleted: boolean;
  is_banned: boolean;
  is_pending: boolean;
  is_flagged: boolean;
  tag_count: number;
  tag_count_general: number;
  tag_string_artist: string;
  tag_string_copyright: string;
  tag_string_character: string;
  tag_string_general: string;
  tag_string_meta: string;
  /** Where the post came from (`''` for none). */
  source: string;
  /** Whether the post has an artist commentary (`has:commentary`). */
  has_commentary: boolean;
}

/**
 * Enough for months of a few hundred uploads: the monthly chart's scale
 * starts at 500, and a small account's bars would barely show.
 */
const POST_COUNT = 8000;
const FIRST_UPLOAD = Date.parse('2022-03-01T09:00:00.000Z');
const LAST_UPLOAD = Date.parse('2026-06-14T18:00:00.000Z');

/**
 * Copyright tags, the share of uploads each gets, and its characters. A
 * `trend` multiplies the weight in each year from 2022 (the account's
 * tastes move: Taste Timeline has something to draw).
 */
const COPYRIGHTS: ReadonlyArray<{
  tags: string;
  weight: number;
  characters: readonly string[];
  trend?: readonly number[];
}> = [
  {tags: 'original', weight: 250, characters: []},
  {
    tags: 'touhou',
    weight: 180,
    characters: [
      'hakurei_reimu',
      'kirisame_marisa',
      'cirno',
      'remilia_scarlet',
      'flandre_scarlet',
    ],
    trend: [1.6, 1.3, 1, 0.7, 0.6],
  },
  {
    tags: 'fate/grand_order fate_(series)',
    weight: 75,
    characters: [
      'artoria_pendragon_(fate)',
      'mash_kyrielight',
      "jeanne_d'arc_(fate)",
    ],
    trend: [0.6, 1.8, 2.2, 1, 0.6],
  },
  {
    tags: 'fate/stay_night fate_(series)',
    weight: 25,
    characters: ['artoria_pendragon_(fate)', 'tohsaka_rin'],
    trend: [1, 1.5, 1.5, 0.8, 0.5],
  },
  {
    tags: 'kantai_collection',
    weight: 90,
    characters: ['shimakaze_(kancolle)', 'kongou_(kancolle)'],
    trend: [3, 1.4, 0.5, 0.2, 0.15],
  },
  {
    tags: 'vocaloid',
    weight: 80,
    characters: ['hatsune_miku', 'kagamine_rin'],
    trend: [1.2, 1, 1, 0.9, 0.8],
  },
  {
    tags: 'blue_archive',
    weight: 80,
    characters: ['shiroko_(blue_archive)', 'hoshino_(blue_archive)'],
    trend: [0.05, 0.3, 1.4, 2.6, 3.2],
  },
  {
    tags: 'genshin_impact',
    weight: 60,
    characters: ['hu_tao_(genshin_impact)', 'ganyu_(genshin_impact)'],
    trend: [0.4, 1.6, 2.4, 1.2, 0.7],
  },
  {
    tags: 'idolmaster idolmaster_cinderella_girls',
    weight: 50,
    characters: ['shibuya_rin', 'shimamura_uzuki'],
  },
  {tags: 'pokemon', weight: 40, characters: ['pikachu', 'eevee']},
  {
    tags: 'hololive',
    weight: 40,
    characters: ['houshou_marine'],
    trend: [0.5, 1.5, 2, 1, 0.8],
  },
  {tags: 'arknights', weight: 30, characters: ['amiya_(arknights)']},
  {tags: 'azur_lane', weight: 8, characters: []},
  {tags: 'girls_und_panzer', weight: 7, characters: ['nishizumi_miho']},
  {tags: 'love_live!', weight: 6, characters: []},
  {tags: 'precure', weight: 5, characters: []},
  {tags: 'umamusume', weight: 5, characters: ['special_week_(umamusume)']},
  {tags: 'nijisanji', weight: 4, characters: []},
  {tags: 'granblue_fantasy', weight: 4, characters: []},
  {tags: 'fire_emblem', weight: 3, characters: []},
  {tags: 'final_fantasy', weight: 3, characters: []},
  {tags: 'persona', weight: 2, characters: []},
];

const ARTISTS = [
  'fixture_artist_a',
  'fixture_artist_b',
  'fixture_artist_c',
  'fixture_artist_d',
  'fixture_artist_e',
  'fixture_artist_f',
];

/** One tag of each group goes on a post that draws the group at all. */
const GENDER: ReadonlyArray<[string, number]> = [
  ['1girl', 600],
  ['2girls', 90],
  ['3girls', 25],
  ['6+girls', 10],
  ['1boy', 110],
  ['2boys', 20],
  ['1other', 15],
  ['no_humans', 50],
];
const BREASTS: ReadonlyArray<[string, number]> = [
  ['flat_chest', 60],
  ['small_breasts', 150],
  ['medium_breasts', 220],
  ['large_breasts', 260],
  ['huge_breasts', 40],
];
const HAIR_LENGTH: ReadonlyArray<[string, number]> = [
  ['short_hair', 300],
  ['medium_hair', 120],
  ['long_hair', 420],
  ['very_long_hair', 110],
  ['absurdly_long_hair', 15],
  ['bald', 8],
];
const HAIR_COLOR: ReadonlyArray<[string, number]> = [
  ['black_hair', 200],
  ['brown_hair', 180],
  ['blonde_hair', 220],
  ['pink_hair', 90],
  ['purple_hair', 70],
  ['blue_hair', 110],
  ['green_hair', 50],
  ['red_hair', 60],
  ['aqua_hair', 40],
];
const RATINGS: ReadonlyArray<[string, number]> = [
  ['g', 400],
  ['s', 400],
  ['q', 120],
  ['e', 80],
];

/** Other general tags, most used first; a post takes a run of them. */
const COMMON_GENERAL = [
  'solo',
  'looking_at_viewer',
  'smile',
  'blush',
  'open_mouth',
  'simple_background',
  'white_background',
  'skirt',
  'shirt',
  'thighhighs',
  'gloves',
  'dress',
  'bow',
  'ribbon',
  'hat',
  'navel',
  'school_uniform',
  'animal_ears',
  'twintails',
  'jewelry',
  'upper_body',
  'full_body',
  'closed_eyes',
  'sitting',
  'standing',
  'holding',
  'weapon',
  'sword',
  'wings',
  'tail',
  'barefoot',
  'outdoors',
  'sky',
  'cloud',
  'day',
  'night',
  'water',
  'flower',
  'food',
  'cat',
];

/** mulberry32: a small seeded generator, the same sequence everywhere. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(
  rnd: () => number,
  items: ReadonlyArray<T>,
  weightOf: (item: T) => number,
): T {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let at = rnd() * total;
  for (const item of items) {
    at -= weightOf(item);
    if (at < 0) return item;
  }
  return items[items.length - 1];
}

const pickPair = (rnd: () => number, pairs: ReadonlyArray<[string, number]>) =>
  pickWeighted(rnd, pairs, pair => pair[1])[0];

/** `2021-05-03T14:22:10.000+00:00`, as Danbooru writes a UTC account's. */
function danbooruTime(ms: number): string {
  return new Date(ms).toISOString().replace('Z', '+00:00');
}

function generalTagsFor(rnd: () => number): string[] {
  const tags: string[] = [];
  if (rnd() < 0.92) tags.push(pickPair(rnd, GENDER));
  if (rnd() < 0.45) tags.push(pickPair(rnd, BREASTS));
  if (rnd() < 0.8) tags.push(pickPair(rnd, HAIR_LENGTH));
  if (rnd() < 0.8) tags.push(pickPair(rnd, HAIR_COLOR));
  // A run of the common tags from a random start, so the early ones are
  // on most posts and the tag cloud gets a spread of sizes.
  const run = 2 + Math.floor(rnd() * 14);
  const from = Math.floor(rnd() * rnd() * COMMON_GENERAL.length);
  for (let i = 0; i < run; i++) {
    tags.push(COMMON_GENERAL[(from + i) % COMMON_GENERAL.length]);
  }
  return [...new Set(tags)].sort();
}

function metaTagsFor(rnd: () => number): string[] {
  const tags: string[] = [];
  if (rnd() < 0.6) tags.push('highres');
  if (rnd() < 0.15) tags.push('absurdres');
  const commentary = rnd();
  if (commentary < 0.4) tags.push('commentary');
  else if (commentary < 0.6) tags.push('commentary_request');
  const text = rnd();
  if (text < 0.05) tags.push('translated');
  else if (text < 0.09) tags.push('translation_request');
  else if (text < 0.15) tags.push('english_text');
  else if (text < 0.18) tags.push('chinese_text');
  return tags.sort();
}

/**
 * The post's source: mostly pixiv until 2025, mostly X from then (At a
 * glance's "lately"), with some Bluesky, Fanbox and Misskey, a few posts
 * without one, a few on a site Danbooru does not know and a few that are
 * not URLs. Drawn from its own generator, seeded by the id, so the other
 * fields keep the values they had before sources were seeded.
 */
function sourceFor(id: number, created: number): string {
  const r = seededRandom(id)();
  const late = created >= Date.parse('2025-01-01T00:00:00Z');
  const sites: ReadonlyArray<[number, (n: number) => string]> = [
    [late ? 0.3 : 0.6, n => `https://www.pixiv.net/artworks/${n}`],
    [
      late ? 0.04 : 0.08,
      n => `https://i.pximg.net/img-original/img/${n}_p0.png`,
    ],
    [late ? 0.45 : 0.15, n => `https://x.com/someone/status/${n}`],
    [0.05, n => `https://bsky.app/profile/someone.bsky.social/post/${n}`],
    [0.03, n => `https://someone.fanbox.cc/posts/${n}`],
    [0.02, n => `https://misskey.io/notes/${n}`],
    [0.02, n => `https://art.example.net/gallery/${n}`],
    [0.01, () => 'self-made'],
  ];
  let acc = 0;
  for (const [share, url] of sites) {
    acc += share;
    if (r < acc) return url(id * 31);
  }
  return '';
}

function buildPost(rnd: () => number, index: number, id: number): SeedPost {
  // Uploads grow denser over the years.
  const share = Math.pow((index + rnd()) / POST_COUNT, 0.7);
  const created = FIRST_UPLOAD + (LAST_UPLOAD - FIRST_UPLOAD) * share;
  const now = Date.parse(SEED_NOW);
  const updated = Math.min(now - 3_600_000, created + rnd() * 200 * 86_400_000);

  const year = new Date(created).getUTCFullYear() - 2022;
  const copyright = pickWeighted(
    rnd,
    COPYRIGHTS,
    c => c.weight * (c.trend?.[year] ?? 1),
  );
  const characters: string[] = [];
  if (copyright.characters.length > 0 && rnd() < 0.85) {
    characters.push(
      copyright.characters[Math.floor(rnd() * copyright.characters.length)],
    );
  }
  const general = generalTagsFor(rnd);
  const meta = metaTagsFor(rnd);
  const artist = ARTISTS[Math.floor(rnd() * rnd() * ARTISTS.length)];
  // A handful of barely tagged posts, for the tagging-health figures.
  const generalCount =
    rnd() < 0.03 ? Math.floor(rnd() * 10) : general.length + 8;

  const up = Math.floor(Math.exp(rnd() * 5));
  const down = rnd() < 0.2 ? -Math.floor(rnd() * 4) : 0;
  const recent = index >= POST_COUNT - 3;
  const deleted = !recent && rnd() < 0.06;
  const copyrightCount = copyright.tags.split(' ').length;

  return {
    id,
    uploader_id: SEED_USER.id,
    created_at: danbooruTime(created),
    updated_at: danbooruTime(Math.max(created, updated)),
    score: up + down,
    up_score: up,
    down_score: down,
    fav_count: Math.floor(up * 1.5),
    rating: pickPair(rnd, RATINGS),
    is_deleted: deleted,
    is_banned: !recent && rnd() < 0.01,
    is_pending: recent,
    is_flagged: !recent && !deleted && rnd() < 0.002,
    tag_count:
      generalCount + characters.length + copyrightCount + meta.length + 1,
    tag_count_general: generalCount,
    tag_string_artist: artist,
    tag_string_copyright: copyright.tags,
    tag_string_character: characters.join(' '),
    tag_string_general: general.join(' '),
    tag_string_meta: meta.join(' '),
    source: sourceFor(id, created),
    // Some commentaries carry neither tag: the Commentary pie's Untagged.
    has_commentary: meta.some(t => t.startsWith('commentary')) || rnd() < 0.1,
  };
}

/** The account's uploads, oldest first. The same list on every call. */
export function buildSeedPosts(): SeedPost[] {
  const rnd = seededRandom(20261220);
  const posts: SeedPost[] = [];
  let id = 5_100_000;
  for (let i = 0; i < POST_COUNT; i++) {
    id += 1 + Math.floor(rnd() * 800);
    posts.push(buildPost(rnd, i, id));
  }
  return posts;
}
