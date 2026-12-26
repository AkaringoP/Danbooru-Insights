import {isAnonymousViewer} from '../search-terms';
import {defaultReportTo} from '../monthly-report';
import {loadTagRankCard, type TagRankCardData} from '../tag-uploader-rank';
import {
  loadProfileCard,
  PROFILE_CARD_RULE,
  type ProfileCardData,
  type ProfileCardOptions,
} from '../profile-card';
import {accountIanaZone} from '../account-time-zone';
import {createLogger} from '../logger';
import {getCountCacheTtlMs} from '../settings';
import {getTopLevelFlags} from '../top-level-tags';
import {copyrightsOfCharacter, pickSignaturePictures} from '../signature-tags';
import type {TargetUser, DistributionItem} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The preview popover's profile card and the tag rank cards.
 */

const log = createLogger('Analytics');

/**
 * The At a glance tag card of `tag` (v10): the tag's uploader ranking
 * (one report, `group_limit=200`; none for a logged-out viewer) and its
 * post count (`/tags.json`), cached for the page within the count TTL.
 * The user's own posts of the tag come from the report, else from
 * `knownUserPosts` (the local rows), else from one `user:<name> <tag>`
 * count (2 terms).
 */
export function getTagRankCard(
  manager: AnalyticsDataManager,
  userName: string,
  tag: string,
  knownUserPosts: number | null,
): Promise<TagRankCardData> {
  return loadTagRankCard(
    tag,
    userName,
    {
      fetchJson: async url => {
        const resp = await manager.rateLimiter.fetch(url, {
          headers: {Accept: 'application/json'},
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      },
      countUserPosts: () =>
        manager.fetchRemoteCount(`user:${userName.replace(/ /g, '_')} ${tag}`),
    },
    {
      anonymous: isAnonymousViewer(),
      knownUserPosts,
      to: defaultReportTo(),
      ttlMs: getCountCacheTtlMs(),
    },
  );
}

/**
 * The preview popover's profile card (v10 stage 4, `core/profile-card.ts`):
 * from the synced rows when they qualify for the local pies (one request,
 * the picture's), else from two reports for a logged-in viewer, else
 * from four counts with no monthly line. The top character and copyright
 * are the pies' when cached. Kept in piestats `profile_card` for the count
 * TTL; a card with a lost part is not kept.
 * @param total The user's uploads (the profile's count).
 */
export async function getProfileCard(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  total: number,
  forceRefresh: boolean,
): Promise<ProfileCardData> {
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'profile_card';
  const cached = await keptProfileCard(manager, uploaderId, forceRefresh);
  if (cached) return cached;

  const local =
    uploaderId && (await manager.getLocalDistributions(uploaderId))
      ? await manager.getRowSnapshot(uploaderId)
      : null;
  const known = await cachedTopTags(manager, uploaderId);
  // Undefined: its post counts were lost, so the card is not kept.
  const signature = local
    ? await manager.signatureCharacter(uploaderId, local.signature)
    : null;
  const counts = manager.countBatch();
  const card = await loadProfileCard(
    userInfo.name.replace(/ /g, '_'),
    total,
    {
      fetchJson: async url => {
        const resp = await manager.rateLimiter.fetch(url, {
          headers: {Accept: 'application/json'},
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      },
      count: tags => counts.lookup(tags),
      topLevel: names =>
        getTopLevelFlags(manager.rateLimiter, manager.db, names),
      formsOf: async tag => (await manager.formsOf([tag])).get(tag),
    },
    {
      local: local
        ? {
            local: local.local,
            days: local.days,
            best: local.candidates,
            copyrightsOf: tag => copyrightsOfCharacter(local.signature, tag),
            picturesOf: async tag =>
              pickSignaturePictures(
                local.signature,
                'character',
                tag,
                (await manager.formsOf([tag])).get(tag),
                {live: true},
              ),
          }
        : null,
      known,
      signature: signature ?? null,
      anonymous: isAnonymousViewer(),
      to: defaultReportTo(),
      now: new Date(),
      zone: accountIanaZone(),
    },
  );
  if (card.partial || signature === undefined) {
    log.warn('Profile card partial, not cached', {user: userInfo.name});
  } else if (uploaderId) {
    await manager.saveStats(cacheKey, uploaderId, card);
  }
  return card;
}

/** The cached pies' first character and copyright, for the profile card. */
async function cachedTopTags(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<ProfileCardOptions['known']> {
  const topOf = async (key: string): Promise<DistributionItem | null> => {
    if (!uploaderId) return null;
    const items = (await manager.getStats(key, uploaderId)) as
      | DistributionItem[]
      | null;
    return items?.find(i => !i.isOther && i.tagName) ?? null;
  };
  const [character, copyright] = await Promise.all([
    topOf('character_dist'),
    topOf('copyright_dist'),
  ]);
  return {
    character: character?.tagName ?? null,
    copyright: copyright?.tagName ?? null,
    copyrightCount: copyright?.count,
  };
}

/** The kept profile card, when it can stand for a new one. */
async function keptProfileCard(
  manager: AnalyticsDataManager,
  uploaderId: number,
  forceRefresh: boolean,
): Promise<ProfileCardData | null> {
  const cached = await manager.tryGetCachedStats<ProfileCardData>(
    'profile_card',
    uploaderId,
    forceRefresh,
    getCountCacheTtlMs(),
  );
  if (!cached) return null;
  // A card made by another rule (an older version's) is made again.
  if (cached.rule !== PROFILE_CARD_RULE) return null;
  // A card made while logged out has no monthly line ("needs a login"):
  // not shown to a viewer who has logged in since.
  if (cached.trend.state === 'locked' && !isAnonymousViewer()) return null;
  return cached;
}
