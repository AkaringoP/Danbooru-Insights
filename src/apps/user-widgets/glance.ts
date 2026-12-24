/**
 * "At a glance" card over every synced upload (scope `lifetime`).
 */
import {
  GLANCE_DETAILS,
  readGlanceDetail,
  saveGlanceDetail,
} from '../../core/glance-detail';
import {createLogger} from '../../core/logger';
import {buildProfileSummary} from '../../core/profile-summary';
import {
  mountProfileSummaryCard,
  updateProfileSummaryCard,
} from '../../ui/profile-summary-view';
import {attachTagRankCards} from '../../ui/tag-rank-card';
import type {ProfileSummaryInput} from '../../types';
import {deletedCount, statusTriple} from '../user-analytics-data';
import type {UserWidgetDef} from './shared/context';
import glanceDark from './shared/previews/glance-dark.webp?inline';
import glanceLight from './shared/previews/glance-light.webp?inline';

const log = createLogger('UserAnalytics');

/**
 * Mounts the card in `parent` and keeps it live: a status-pie revalidate
 * (lifetime deleted / pending / flagged / banned counts) re-renders it in
 * place. Any builder failure only drops the card — the dashboard keeps
 * rendering. The listener goes with the dashboard (`listen`).
 */
export function wireSummaryCard(
  parent: HTMLElement,
  input: ProfileSummaryInput,
  listen: (
    target: EventTarget,
    type: string,
    handler: (e: Event) => void,
  ) => void,
): void {
  let current = input;
  // The viewer's choice of how much the card says, for every profile.
  let detail = readGlanceDetail();
  const build = () =>
    buildProfileSummary(current, Date.now(), 'lifetime', detail);
  const redraw = (what: string) => {
    try {
      updateProfileSummaryCard(parent, build());
    } catch (err: unknown) {
      log.warn(`At a glance card failed to ${what}`, {error: err});
    }
  };
  try {
    const menu = {
      value: detail,
      options: GLANCE_DETAILS,
      change: (next: typeof detail) => {
        detail = next;
        saveGlanceDetail(next);
        redraw('change its length');
      },
    };
    if (!mountProfileSummaryCard(parent, build(), menu)) return;
  } catch (e: unknown) {
    log.warn('At a glance card failed to build', {error: e});
    return;
  }
  listen(window, 'DanbooruInsights:DataUpdated', (e: Event) => {
    const {contentType, data} = ((e as CustomEvent).detail ?? {}) as {
      contentType?: string;
      data?: unknown;
    };
    if (contentType !== 'status_dist' || !Array.isArray(data)) return;
    current = {
      ...current,
      lifetimeDeleted: deletedCount(data),
      lifetimeStatus: statusTriple(data),
    };
    redraw('update');
  });
}

export const glanceWidget: UserWidgetDef = {
  id: 'glance',
  title: 'At a glance',
  icon: '🔎',
  description:
    "A short summary of all of this user's uploads: the main copyrights and characters (hover one for its top uploaders), deletions, bans, tagging, pace and streaks.",
  preview: {light: glanceLight, dark: glanceDark},
  width: 'full',
  needs: ['glance'],
  mount(host, ctx) {
    const input = ctx.resource('glance');
    wireSummaryCard(host, input, ctx.listen);
    // The tag cards: the user's own count of a top tag is already known
    // from the pies; any other is counted only when the report lacks it.
    const known = new Map<string, number>();
    for (const t of [
      ...(input.lifetimeFocus?.copyright ?? []),
      ...(input.lifetimeFocus?.character ?? []),
    ]) {
      known.set(t.tag, t.count);
    }
    attachTagRankCards(host, {
      load: tag =>
        ctx.dataManager.getTagRankCard(
          input.userName,
          tag,
          known.get(tag) ?? null,
        ),
      signal: ctx.signal,
    });
  },
};
