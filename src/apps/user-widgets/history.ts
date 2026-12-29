/**
 * User History card: a scrollable timeline of the account's join date, first
 * post, round-numbered posts, level changes and latest post.
 */
import {getLevelClass, localDateString, ordinal} from '../../utils';
import type {TargetUser} from '../../types';
import type {UserResources} from '../user-analytics-data';
import type {UserWidgetDef} from './shared/context';
import {daysSince} from './shared/dates';
import historyDark from './shared/previews/history-dark.webp?inline';
import historyLight from './shared/previews/history-light.webp?inline';

/** What the timeline is built from. */
interface HistoryInput {
  total: number;
  summaryStats: UserResources['summaryStats'];
  timelineMilestones: UserResources['timeline'];
  levelChanges: UserResources['levelChanges']['data'];
  /** The level changes could not be loaded: none listed is not "none". */
  levelChangesFailed?: boolean;
}

interface TimelineEvent {
  date: Date;
  html: string;
}

/** "today", "1 day ago", "1,545 days ago". */
function daysAgo(date: Date, today: Date): string {
  const days = daysSince(date, today);
  if (days <= 0) return 'today';
  return `${days.toLocaleString('en-US')} day${days === 1 ? '' : 's'} ago`;
}

/** `<icon> <label> N days ago (YYYY-MM-DD)`. */
function eventLine(label: string, date: Date, today: Date): string {
  return `${label} ${daysAgo(date, today)} <span class="di-card-muted">(${localDateString(date)})</span>`;
}

/** Every event of the timeline, oldest first. */
export function collectTimelineEvents(
  data: HistoryInput,
  user: TargetUser,
  today: Date,
): TimelineEvent[] {
  const {total, summaryStats, timelineMilestones, levelChanges} = data;
  const {firstUploadDate, lastUploadDate} = summaryStats;
  const events: TimelineEvent[] = [];

  if (user.created_at) {
    const joinDate = new Date(user.created_at);
    events.push({
      date: joinDate,
      html: eventLine('<strong>Joined:</strong>', joinDate, today),
    });
  }

  if (firstUploadDate) {
    events.push({
      date: firstUploadDate,
      html: eventLine('<strong>1st upload:</strong>', firstUploadDate, today),
    });
  }

  // Round-numbered posts (100th, 1000th, 10000th, ...)
  for (const m of timelineMilestones) {
    const label = `${ordinal(m.index)} upload`;
    events.push({
      date: m.date,
      html: eventLine(`<strong>${label}:</strong>`, m.date, today),
    });
  }

  for (const lc of levelChanges) {
    const change = lc.isPromotion ? 'Promoted' : 'Demoted';
    const from = `<strong class="${getLevelClass(lc.fromLevel)}">${lc.fromLevel}</strong>`;
    const to = `<strong class="${getLevelClass(lc.toLevel)}">${lc.toLevel}</strong>`;
    events.push({
      date: lc.date,
      html: eventLine(
        `<strong>${change}:</strong> ${from} → ${to}`,
        lc.date,
        today,
      ),
    });
  }

  // Latest post, numbered by the total post count.
  if (lastUploadDate) {
    const latestLabel =
      total > 0 ? `${ordinal(total)} upload` : 'Latest upload';
    events.push({
      date: lastUploadDate,
      html: eventLine(
        `<strong>${latestLabel}:</strong>`,
        lastUploadDate,
        today,
      ),
    });
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime());
  return events;
}

/**
 * Toggles `.has-overflow` on the wrap so the bottom fade gradient only shows
 * when there is more below the fold, and hides it once scrolled to the
 * bottom. The timeline is as tall as its row, which the card beside it can
 * change: measured again whenever its box does.
 */
function wireOverflowFade(card: HTMLElement, signal?: AbortSignal): void {
  const timeline = card.querySelector<HTMLElement>('.di-user-history-timeline');
  const wrap = timeline?.parentElement;
  if (!timeline || !wrap) return;
  const measure = () => {
    const {scrollTop, scrollHeight, clientHeight} = timeline;
    wrap.classList.toggle('has-overflow', scrollHeight > clientHeight + 1);
    wrap.classList.toggle(
      'scrolled-to-bottom',
      scrollTop + clientHeight >= scrollHeight - 1,
    );
  };
  measure();
  timeline.addEventListener('scroll', measure);
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(measure);
  observer.observe(timeline);
  signal?.addEventListener('abort', () => observer.disconnect(), {once: true});
}

/** Draws the card into `card`, its grid cell. */
export function renderHistoryCard(
  card: HTMLElement,
  data: HistoryInput,
  user: TargetUser,
  today: Date,
  signal?: AbortSignal,
): void {
  const rows = collectTimelineEvents(data, user, today)
    .map(ev => `<div class="di-timeline-row">${ev.html}</div>`)
    .join('');
  // Without it the card reads as the history of an account that was never
  // promoted, and the level lines of the charts are missing for no reason.
  const lost = data.levelChangesFailed
    ? '<div class="di-timeline-row di-card-muted">Level changes could not be loaded.</div>'
    : '';

  // A scrollable timeline, as tall as its row of the dashboard allows.
  // Overflowing rows are made discoverable two ways:
  //   1. `di-user-history-timeline`: slim custom scrollbar (Chrome/Firefox).
  //   2. `di-user-history-wrap` + `has-overflow` class: bottom fade gradient
  //      for macOS Safari where overlay scrollbars auto-hide regardless of
  //      custom ::-webkit-scrollbar styles.
  card.classList.add(
    'di-widget-card',
    'di-widget-card--row',
    'di-history-host',
  );
  card.innerHTML = `
             <div class="di-card-body">
                <div class="di-card-label">User History</div>
                <div class="di-card-detail">
       <div class="di-user-history-wrap">
         <div class="di-detail-column di-user-history-timeline" tabindex="0" role="group" aria-label="User history">
             ${rows}${lost}
         </div>
       </div>
    </div>
             </div>
       `;
  wireOverflowFade(card, signal);
}

export const historyWidget: UserWidgetDef = {
  id: 'history',
  title: 'User History',
  description:
    'When the user joined, their first and 100th uploads, and every level change since.',
  preview: {light: historyLight, dark: historyDark},
  width: 'half',
  needs: ['total', 'summaryStats', 'timeline', 'levelChanges'],
  mount(host, ctx) {
    const data = {
      total: ctx.resource('total'),
      summaryStats: ctx.resource('summaryStats'),
      timelineMilestones: ctx.resource('timeline'),
      levelChanges: ctx.resource('levelChanges').data,
      levelChangesFailed: ctx.dataManager.loadFailed('level_change_history'),
    };
    renderHistoryCard(host, data, ctx.user, new Date(), ctx.signal);
  },
};
