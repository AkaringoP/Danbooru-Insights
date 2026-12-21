/**
 * "At a glance" card over every synced upload (scope `lifetime`).
 */
import {createLogger} from '../../core/logger';
import {buildProfileSummary} from '../../core/profile-summary';
import {
  mountProfileSummaryCard,
  updateProfileSummaryCard,
} from '../../ui/profile-summary-view';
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
  const build = () => buildProfileSummary(current, Date.now(), 'lifetime');
  try {
    if (!mountProfileSummaryCard(parent, build())) return;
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
    try {
      updateProfileSummaryCard(parent, build());
    } catch (err: unknown) {
      log.warn('At a glance card failed to update', {error: err});
    }
  });
}

export const glanceWidget: UserWidgetDef = {
  id: 'glance',
  title: 'At a glance',
  icon: '🔎',
  description:
    "A short summary of all of this user's uploads: the main copyrights and characters, how many were deleted, banned or are pending, tagging, pace and streaks.",
  preview: {light: glanceLight, dark: glanceDark},
  width: 'full',
  needs: ['glance'],
  mount(host, ctx) {
    wireSummaryCard(host, ctx.resource('glance'), ctx.listen);
  },
};
