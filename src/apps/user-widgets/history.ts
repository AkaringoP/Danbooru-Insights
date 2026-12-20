/**
 * User History card: a scrollable timeline of the account's join date, first
 * post, round-numbered posts, level changes and latest post.
 */
import {getLevelClass} from '../../utils';
import type {TargetUser} from '../../types';
import type {DashboardData} from '../user-analytics-data';
import type {UserWidgetDef} from './shared/context';
import {daysSince} from './shared/dates';

interface TimelineEvent {
  date: Date;
  html: string;
}

function isoDay(date: Date): string {
  return date.toISOString().split('T')[0];
}

/** `<icon> <label> N days ago (YYYY-MM-DD)`. */
function eventLine(label: string, date: Date, today: Date): string {
  return `${label} ${daysSince(date, today).toLocaleString()} days ago <span style="color:var(--di-text-muted, #888);">(${isoDay(date)})</span>`;
}

/** Every event of the timeline, oldest first. */
export function collectTimelineEvents(
  data: DashboardData,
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
      html: eventLine('🎊 <strong>Join:</strong>', joinDate, today),
    });
  }

  if (firstUploadDate) {
    events.push({
      date: firstUploadDate,
      html: eventLine('🚀 <strong>1st Post:</strong>', firstUploadDate, today),
    });
  }

  // Round-numbered posts (100th, 1000th, 10000th, ...)
  const milestoneIcons: Record<number, string> = {100: '💯'};
  for (const m of timelineMilestones) {
    const icon = milestoneIcons[m.index] ?? '🏅';
    const label = `${m.index.toLocaleString()}th Post`;
    events.push({
      date: m.date,
      html: eventLine(`${icon} <strong>${label}:</strong>`, m.date, today),
    });
  }

  for (const lc of levelChanges) {
    const icon = lc.isPromotion ? '⬆️' : '⬇️';
    const from = `<strong class="${getLevelClass(lc.fromLevel)}">${lc.fromLevel}</strong>`;
    const to = `<strong class="${getLevelClass(lc.toLevel)}">${lc.toLevel}</strong>`;
    events.push({
      date: lc.date,
      html: eventLine(`${icon} ${from} → ${to}`, lc.date, today),
    });
  }

  // Latest post, numbered by the total post count.
  if (lastUploadDate) {
    const latestLabel =
      total > 0 ? `${total.toLocaleString()}th Post` : 'Latest Post';
    events.push({
      date: lastUploadDate,
      html: eventLine(
        `📌 <strong>${latestLabel}:</strong>`,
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
 * bottom.
 */
function wireOverflowFade(card: HTMLElement): void {
  const timeline = card.querySelector<HTMLElement>('.di-user-history-timeline');
  const wrap = timeline?.parentElement;
  if (!timeline || !wrap) return;
  if (timeline.scrollHeight <= timeline.clientHeight + 1) return;
  wrap.classList.add('has-overflow');
  timeline.addEventListener('scroll', () => {
    const atBottom =
      timeline.scrollTop + timeline.clientHeight >= timeline.scrollHeight - 1;
    wrap.classList.toggle('scrolled-to-bottom', atBottom);
  });
}

/** Draws the card into `card`, its grid cell. */
export function renderHistoryCard(
  card: HTMLElement,
  data: DashboardData,
  user: TargetUser,
  today: Date,
): void {
  const rows = collectTimelineEvents(data, user, today)
    .map(
      ev =>
        `<div class="di-timeline-row" style="white-space:nowrap;">${ev.html}</div>`,
    )
    .join('');

  // A scrollable timeline, three rows visible. Overflowing rows are made
  // discoverable two ways:
  //   1. `di-user-history-timeline` — slim custom scrollbar (Chrome/Firefox).
  //   2. `di-user-history-wrap` + `has-overflow` class — bottom fade gradient
  //      for macOS Safari where overlay scrollbars auto-hide regardless of
  //      custom ::-webkit-scrollbar styles.
  card.style.cssText =
    'background:var(--di-bg, #fff); border:1px solid var(--di-border-light, #eee); border-radius:8px; padding:15px; display:flex; align-items:flex-start;';
  card.innerHTML = `
             <div style="font-size:2em; margin-right:15px; margin-top:5px;">📅</div>
             <div style="flex:1; min-width:0;">
                <div style="font-size:0.85em; color:var(--di-text-secondary, #666); text-transform:uppercase; letter-spacing:0.5px;">User History</div>
                <div style="font-size:0.85em; color:var(--di-text-secondary, #666);">
       <div class="di-user-history-wrap">
         <div class="di-user-history-timeline" style="display:flex; flex-direction:column; gap:4px; border-left:2px solid var(--di-border-light, #eee); padding-left:12px; max-height:66px; overflow-y:auto;">
             ${rows}
         </div>
       </div>
    </div>
             </div>
       `;
  wireOverflowFade(card);
}

export const historyWidget: UserWidgetDef = {
  id: 'history',
  title: 'User History',
  icon: '📅',
  width: 'half',
  mount(host, ctx) {
    renderHistoryCard(host, ctx.data, ctx.user, new Date());
  },
};
