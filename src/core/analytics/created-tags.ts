/**
 * The general tags a user was first to use, from NNTBot's forum reports.
 */
import {createLogger} from '../logger';
import {counted, formatCount} from '../../utils';
import {getCountCacheTtlMs} from '../settings';
import type {TargetUser, CreatedTagItem} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

/** A `/tags.json` row as Created Tags reads it. */
interface TagStatusRow {
  name: string;
  post_count?: number;
  is_deprecated?: boolean;
}

/** An account as a report's row is compared with it. */
interface ReportedUser {
  /** Null when the page did not tell it. */
  id: number | null;
  name: string;
}

/**
 * Whether a row's updaters have this account among them. By the id where it
 * is known: a name someone gave up can be another account's today. A name is
 * compared whole, since a short one is part of longer ones.
 */
function names(updaterCell: string, user: ReportedUser): boolean {
  const links = updaterCell.matchAll(/"([^"]+)":\[\/users\/(\d+)\]/g);
  return [...links].some(([, name, id]) =>
    user.id === null
      ? name.toLowerCase() === user.name.toLowerCase()
      : Number(id) === user.id,
  );
}

/**
 * Parses NNTBot forum post body to extract "New General Tags" created by a target user.
 * Exported as static for testability.
 *
 * DText format:
 *   [td][[tag name]] "»":[/posts?tags=...] [/td]
 *   [td]"Username":[/users/12345][/td]
 *
 * @param body The DText body of a forum post.
 * @param user Whose tags are wanted.
 * @param reportDate The date of the report (YYYY-MM-DD).
 * @return Array of {tagName, reportDate} for tags created by the target user.
 */
export function parseNewGeneralTags(
  body: string,
  user: ReportedUser,
  reportDate: string,
): {tagName: string; reportDate: string}[] {
  const results: {tagName: string; reportDate: string}[] = [];

  // Find "New General Tags" section
  const sectionStart = body.indexOf('New General Tags');
  if (sectionStart === -1) return results;

  // Find next section header (h4. or h5.) to limit scope
  const afterSection = body.slice(sectionStart);
  const nextSectionMatch = afterSection.slice(20).search(/\bh[45]\.\s/);
  const sectionBody =
    nextSectionMatch >= 0
      ? afterSection.slice(0, nextSectionMatch + 20)
      : afterSection;

  // Extract rows: look for [td][[tag_name]]...[/td] followed by [td]"Username":...
  // Match pairs of consecutive [tr]...[/tr] blocks
  const rowRegex = /\[td\]\[\[(.+?)\]\].*?\[\/td\]\s*\[td\](.*?)\[\/td\]/g;
  let match;
  while ((match = rowRegex.exec(sectionBody)) !== null) {
    const tagDisplay = match[1]; // e.g. "gyaru v" or "mite (idolmaster)"
    const updaterCell = match[2]; // e.g. "AkaringoP":[/users/701499]

    if (names(updaterCell, user)) {
      // Convert display name to raw tag name (spaces → underscores)
      const tagName = tagDisplay.trim().replace(/ /g, '_');
      results.push({tagName, reportDate});
    }
  }

  return results;
}

/**
 * Fetches tags created by a user from NNTBot forum reports.
 * Automatically searches previous usernames via user_name_change_requests API.
 * Results are enriched with current tag status and alias info. A list with a
 * tag whose alias could not be checked is not cached.
 *
 * @param userInfo The target user.
 * @param onProgress Optional progress callback for UI updates.
 * @return Created tag items sorted by post count descending. Rejects when
 *     Danbooru did not return the reports or the tags.
 */
// Complexity 33: a multi-stage pipeline (page fetch × implication
// batching × tag-status enrichment × NSFW filter × cache merge).
// Decomposition candidate.
// eslint-disable-next-line complexity
export async function getCreatedTags(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  onProgress?: (message: string) => void,
): Promise<CreatedTagItem[]> {
  if (!userInfo.name) return [];

  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'created_tags';

  // Check cache (count-driven: refetch when the TTL elapses so per-tag
  // counts surfaced in this widget don't lag behind Danbooru).
  if (uploaderId) {
    const cached = await manager.getStats(
      cacheKey,
      uploaderId,
      getCountCacheTtlMs(),
    );
    if (cached) return cached as CreatedTagItem[];
  }

  const report = onProgress || (() => {});
  // An error reply is not a list: thrown, so that the widget says it
  // failed instead of "no created tags", and nothing is cached.
  const fetchList = async <T>(url: string): Promise<T[]> => {
    const r = await manager.rateLimiter.fetch(url);
    if (r.ok === false) throw new Error(`HTTP ${r.status}`);
    const list: unknown = await r.json();
    if (!Array.isArray(list)) throw new Error('The reply is not a list');
    return list as T[];
  };

  try {
    // Step 0: Collect all usernames (current + previous)
    const userNames: string[] = [userInfo.name];
    if (uploaderId) {
      report('Checking previous usernames…');
      try {
        const ncUrl = `/user_name_change_requests.json?search[user_id]=${uploaderId}&limit=500`;
        const ncResp = await manager.rateLimiter
          .fetch(ncUrl)
          .then(r => r.json());
        if (Array.isArray(ncResp)) {
          for (const nc of ncResp) {
            if (nc.original_name && !userNames.includes(nc.original_name)) {
              userNames.push(nc.original_name);
            }
          }
        }
      } catch {
        // The list still holds what was reported under the current name.
        // Tags reported under an earlier one are missing from it.
      }
    }

    // Step 1: Fetch forum posts for each username
    const rawTags: {tagName: string; reportDate: string}[] = [];
    const seenTags = new Set<string>();

    for (let ni = 0; ni < userNames.length; ni++) {
      const name = userNames[ni];
      report(
        `Searching reports for ${name}… (${formatCount(ni + 1)}/${formatCount(userNames.length)})`,
      );

      const searchQuery = `tag report ${name}`;
      const url = `/forum_posts.json?search[body_matches]=${encodeURIComponent(searchQuery)}&limit=500`;
      const posts = await fetchList<{body?: string; created_at?: string}>(url);

      for (const post of posts) {
        const body: string = post.body || '';
        const dateMatch = body.match(/Daily Report \((\d{4}-\d{2}-\d{2})\)/);
        const reportDate = dateMatch
          ? dateMatch[1]
          : (post.created_at || '').slice(0, 10);

        const parsed = parseNewGeneralTags(
          body,
          {id: uploaderId || null, name},
          reportDate,
        );
        for (const tag of parsed) {
          if (!seenTags.has(tag.tagName)) {
            seenTags.add(tag.tagName);
            rawTags.push(tag);
          }
        }
      }
    }

    if (rawTags.length === 0) return [];

    report(`Found ${counted(rawTags.length, 'tag')}. Fetching current status…`);

    // Step 2: Batch fetch current tag status
    const tagNames = rawTags.map(t => t.tagName);
    const tagStatusMap = new Map<
      string,
      {postCount: number; isDeprecated: boolean}
    >();

    for (let i = 0; i < tagNames.length; i += 100) {
      const batch = tagNames.slice(i, i + 100);
      report(
        `Fetching tag status… (${formatCount(Math.min(i + 100, tagNames.length))}/${formatCount(tagNames.length)})`,
      );
      const tagsUrl = `/tags.json?search[name_comma]=${encodeURIComponent(batch.join(','))}&only=name,post_count,is_deprecated&limit=500`;
      for (const t of await fetchList<TagStatusRow>(tagsUrl)) {
        tagStatusMap.set(t.name, {
          postCount: t.post_count || 0,
          isDeprecated: t.is_deprecated || false,
        });
      }
    }

    // Step 3: Check aliases (only for post_count=0 tags: aliased tags have
    // posts moved)
    const emptyTagNames = tagNames.filter(name => {
      const status = tagStatusMap.get(name);
      return !status || status.postCount === 0;
    });

    report(
      `Checking aliases for ${counted(emptyTagNames.length, 'empty tag')}…`,
    );
    const aliasMap = new Map<string, string>();
    const aliasUnknown = new Set<string>();
    let aliasChecked = 0;

    await manager.mapConcurrent(emptyTagNames, 5, async (name: string) => {
      try {
        const aliasUrl = `/tag_aliases.json?search[antecedent_name]=${encodeURIComponent(name)}&search[status]=active&limit=1`;
        const [alias] = await fetchList<{consequent_name: string}>(aliasUrl);
        if (alias) aliasMap.set(name, alias.consequent_name);
      } catch {
        // The rest of the list stands without it: the tag is shown as one
        // whose posts are not known, and the list is not kept.
        aliasUnknown.add(name);
      }
      aliasChecked++;
      if (aliasChecked % 10 === 0 || aliasChecked === emptyTagNames.length) {
        report(
          `Checking aliases… (${formatCount(aliasChecked)}/${formatCount(emptyTagNames.length)})`,
        );
      }
      return null;
    });

    // Step 4: Fetch post counts for aliased tags (consequent tag's count)
    const aliasedNames = Array.from(aliasMap.values());
    const aliasPostCounts = new Map<string, number>();
    if (aliasedNames.length > 0) {
      report('Fetching aliased tag counts…');
      for (let i = 0; i < aliasedNames.length; i += 100) {
        const batch = aliasedNames.slice(i, i + 100);
        const tagsUrl = `/tags.json?search[name_comma]=${encodeURIComponent(batch.join(','))}&only=name,post_count&limit=500`;
        for (const t of await fetchList<TagStatusRow>(tagsUrl)) {
          aliasPostCounts.set(t.name, t.post_count || 0);
        }
      }
    }

    report('Finalizing…');

    // Step 5: Assemble results
    const items: CreatedTagItem[] = rawTags.map(raw => {
      const status = tagStatusMap.get(raw.tagName);
      const alias = aliasMap.get(raw.tagName) || null;
      // For aliased tags, show the consequent tag's post count
      let postCount: number | null = alias
        ? (aliasPostCounts.get(alias) ?? 0)
        : (status?.postCount ?? 0);
      // Its posts may all be under the name it was aliased to.
      if (aliasUnknown.has(raw.tagName)) postCount = null;
      return {
        tagName: raw.tagName,
        displayName: raw.tagName.replace(/_/g, ' '),
        postCount,
        isDeprecated: status?.isDeprecated ?? false,
        aliasedTo: alias,
        reportDate: raw.reportDate,
      };
    });

    // Sort by post count descending, the unknown ones last
    items.sort((a, b) => (b.postCount ?? -1) - (a.postCount ?? -1));

    if (uploaderId && aliasUnknown.size === 0)
      await manager.saveStats(cacheKey, uploaderId, items);
    return items;
  } catch (e: unknown) {
    log.warn('Failed to fetch created tags', {error: e});
    throw e;
  }
}
