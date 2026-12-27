/**
 * The preview popover's profile card and the tag rank cards.
 */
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
import type {RowSnapshot} from './row-scan';
import type {TargetUser, DistributionItem} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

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
 * TTL, while the rows and the uploads are those it was made from
 * (`cardRowsMark`), so that it and the dashboard give the same numbers
 * whichever was opened first; a card with a lost part is not kept.
 * @param total The user's uploads (the profile's count).
 * @param syncsFirst Whether the dashboard would sync before it opens, with
 *     so many uploads stored: the card then counts the missing ones in.
 */
export async function getProfileCard(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  total: number,
  syncsFirst: (stored: number, total: number) => boolean = () => false,
): Promise<ProfileCardData> {
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = 'profile_card';
  // Read before the rows: a sync that ends meanwhile leaves the card marked old.
  const madeFrom = uploaderId
    ? await manager.cardRowsMark(uploaderId, total)
    : '';
  const cached = await keptProfileCard(manager, uploaderId, madeFrom);
  if (cached) return cached;

  const {local, behind} = await cardRows(manager, userInfo, total, syncsFirst);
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
  if (card.partial || signature === undefined || behind) {
    log.warn('Profile card partial, not cached', {user: userInfo.name});
  } else if (uploaderId) {
    await manager.saveStats(cacheKey, uploaderId, {...card, madeFrom});
  }
  return card;
}

/**
 * The scan the card is counted from, null when the rows do not qualify: the
 * dashboard's own or, when it would sync first, one with the uploads the rows
 * lack. `behind`: those could not be fetched, so the card is of the rows alone.
 */
async function cardRows(
  manager: AnalyticsDataManager,
  user: TargetUser,
  total: number,
  syncsFirst: (stored: number, total: number) => boolean,
): Promise<{local: RowSnapshot | null; behind: boolean}> {
  const uploaderId = parseInt(user.id || '0');
  if (!uploaderId || !(await manager.getLocalDistributions(uploaderId))) {
    return {local: null, behind: false};
  }
  const stored = await manager.getRowSnapshot(uploaderId);
  const missing = total - stored.local.rows;
  if (missing <= 0 || !syncsFirst(stored.local.rows, total)) {
    return {local: stored, behind: false};
  }
  try {
    const current = await manager.scanWithNewUploads(user, uploaderId, missing);
    return {local: current ?? stored, behind: false};
  } catch (error: unknown) {
    log.warn('New uploads not counted in the profile card', {missing, error});
    return {local: stored, behind: true};
  }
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
  madeFrom: string,
): Promise<ProfileCardData | null> {
  const cached = await manager.tryGetCachedStats<ProfileCardData>(
    'profile_card',
    uploaderId,
    false,
    getCountCacheTtlMs(),
  );
  if (!cached) return null;
  // A card made by another rule (an older version's) is made again.
  if (cached.rule !== PROFILE_CARD_RULE) return null;
  // So is one of other rows, or of before an upload.
  if (cached.madeFrom !== madeFrom) return null;
  // A card made while logged out has no monthly line ("needs a login"):
  // not shown to a viewer who has logged in since.
  if (cached.trend.state === 'locked' && !isAnonymousViewer()) return null;
  return cached;
}
