/**
 * Danbooru's search tag limit, mirrored on the client.
 *
 * A post search (and, since 2026-11-05, `/counts/posts.json`) may use at
 * most N terms, where N follows the *viewer*: anonymous 2, Member 3, Gold and
 * above unlimited (`User#tag_query_limit`, danbooru `production`). Over it
 * the server answers 422. Counting the terms first lets a caller skip a
 * request that cannot succeed. See `.claude/rules/api-endpoints.md`,
 * "Search tag limit".
 */

/**
 * Metatags that never count toward the limit (`PostQuery::UNLIMITED_METATAGS`
 * in `app/logical/post_query.rb`, danbooru `540eeb8c`). `status:`, `is:`,
 * `parent:` and `child:` are free but for some values ({@link COUNTED_VALUES}).
 * Every other metatag — `user:`, `order:`, `has:`, `fav:`, `ordfav:`,
 * `source:`, `upvote:`, `gentags:` … — costs one term, like a tag name.
 */
const UNLIMITED_METATAGS = new Set([
  'rating',
  'limit',
  'id',
  'date',
  'age',
  'filesize',
  'filetype',
  'md5',
  'width',
  'height',
  'duration',
  'mpixels',
  'ratio',
  'score',
  'upvotes',
  'downvotes',
  'favcount',
  'embedded',
  'tagcount',
  'pixiv_id',
  'pixiv',
]);

/** `AutocompleteService::POST_STATUSES`. */
const POST_STATUSES = new Set([
  'active',
  'deleted',
  'pending',
  'flagged',
  'appealed',
  'banned',
  'modqueue',
  'unmoderated',
]);

/**
 * Metatags free but for these values, which need a subquery and count
 * (`PostQuery#is_free_metatag?`).
 */
const COUNTED_VALUES = new Map<string, ReadonlySet<string>>([
  ['status', new Set(['appealed', 'modqueue', 'unmoderated'])],
  ['is', new Set(['appealed', 'modqueue', 'unmoderated', 'wiki_image'])],
  ['parent', POST_STATUSES],
  ['child', POST_STATUSES],
]);

/** Whether a metatag costs nothing (`PostQuery#is_free_metatag?`). */
function isFreeMetatag(name: string, value: string): boolean {
  const counted = COUNTED_VALUES.get(name);
  if (counted) return !counted.has(value.toLowerCase());
  return UNLIMITED_METATAGS.has(name);
}

/**
 * Terms a query costs against the limit: one per tag name (a repeated one
 * again), wildcard, `~` OR term, `-` negation and non-free metatag.
 */
export function countSearchTerms(query: string): number {
  let terms = 0;
  for (const raw of query.split(/\s+/)) {
    const token = raw.replace(/^[-~]+/, '');
    if (!token) continue;
    const metatag = /^([a-z_]+):(.*)$/i.exec(token);
    if (metatag && isFreeMetatag(metatag[1].toLowerCase(), metatag[2])) {
      continue;
    }
    terms++;
  }
  return terms;
}

/**
 * The viewer's limit, from `<body data-current-user-level>` (0 anonymous,
 * 20 Member, 30 Gold). Infinity when the level cannot be read: a request
 * the server refuses costs one 422, a request skipped wrongly costs data.
 */
export function viewerTagLimit(): number {
  const level = viewerLevel();
  if (level === null) return Infinity;
  if (level >= 30) return Infinity;
  return level <= 0 ? 2 : 3;
}

/** `<body data-current-user-level>`, or null when it cannot be read. */
function viewerLevel(): number | null {
  if (typeof document === 'undefined' || !document.body) return null;
  const level = Number.parseInt(
    document.body.dataset.currentUserLevel ?? '',
    10,
  );
  return Number.isFinite(level) ? level : null;
}

/**
 * Whether the viewer is logged out (level 0). Such a viewer is sent no
 * report: `/reports/posts.json` needs a login (`ReportPolicy#show?`, 403).
 */
export function isAnonymousViewer(): boolean {
  const level = viewerLevel();
  return level !== null && level <= 0;
}

/** Whether the viewer may run `query` without a 422. */
export function fitsViewerTagLimit(query: string): boolean {
  return countSearchTerms(query) <= viewerTagLimit();
}
