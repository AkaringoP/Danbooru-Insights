/**
 * Uploads card: an animated card cycling through three panes — all-time
 * totals, the last year, upload habits — with a play / pause button.
 */
import type {DashboardData} from '../user-analytics-data';
import type {UserWidgetDef} from './shared/context';
import {daysSince} from './shared/dates';

/** The bordered column of detail lines beside a pane's number. */
function detailColumn(lines: string): string {
  return `
       <div style="display:flex; flex-direction:column; gap:4px; border-left:2px solid var(--di-border-light, #eee); padding-left:12px;">
           ${lines}
       </div>
    `;
}

function muted(text: string): string {
  return `<span style="color:var(--di-text-muted, #888);">${text}</span>`;
}

function allTimeDetails(data: DashboardData, daysSinceFirst: number): string {
  const {stats, summaryStats} = data;
  let avgUploads: number | string = 0;
  if (daysSinceFirst > 0) {
    avgUploads = (stats.count / daysSinceFirst).toFixed(2);
  }
  return detailColumn(`<div>📈 <strong>Average:</strong> ${avgUploads} posts / day</div>
           <div>🔥 <strong>Max:</strong> ${summaryStats.maxUploads} posts ${muted(`(${summaryStats.maxDate})`)}</div>`);
}

function lastYearDetails(data: DashboardData, daysSinceFirst: number): string {
  const {count1Year, maxUploads1Year, maxDate1Year} = data.summaryStats;
  let avgUploads1Year: number | string = 0;
  const days = Math.min(daysSinceFirst, 365);
  if (days > 0) {
    avgUploads1Year = ((count1Year || 0) / days).toFixed(2);
  }
  return detailColumn(`<div>📈 <strong>Average:</strong> ${avgUploads1Year} posts / day</div>
           <div>🔥 <strong>Max:</strong> ${maxUploads1Year || 0} posts ${muted(`(${maxDate1Year || 'N/A'})`)}</div>`);
}

function habitsDetails(data: DashboardData, daysSinceFirst: number): string {
  const {stats, summaryStats} = data;
  const {maxStreak, maxStreakStart, maxStreakEnd, activeDays} = summaryStats;
  let activeRatio = '0.0';
  if (daysSinceFirst > 0) {
    activeRatio = ((activeDays / daysSinceFirst) * 100).toFixed(1);
  } else if (activeDays > 0) {
    activeRatio = '100.0';
  }

  let activeAvg = '0.0';
  if (activeDays > 0) {
    activeAvg = (stats.count / activeDays).toFixed(1);
  }

  const streakPeriod =
    maxStreakStart && maxStreakEnd
      ? ` ${muted(`(${maxStreakStart} ~ ${maxStreakEnd})`)}`
      : '';

  return detailColumn(`<div>🏃‍♂️ <strong>Max Streak:</strong> ${maxStreak} days${streakPeriod}</div>
           <div>🌟 <strong>Active Ratio:</strong> ${activeRatio}% ${muted(`(${activeDays}/${daysSinceFirst.toLocaleString()} days)`)}</div>
           <div>🎯 <strong>Active Avg:</strong> ${activeAvg} posts/day</div>`);
}

/** One sliding pane: its label, an optional big number and the details. */
function pane(
  animation: string,
  label: string,
  value: string | null,
  details: string,
): string {
  const number =
    value === null
      ? ''
      : `<div style="font-size:1.5em; font-weight:bold; color:var(--di-text, #333);">${value}</div>`;
  const detailStyle =
    value === null
      ? 'font-size:0.85em; color:var(--di-text-secondary, #666); margin-left: -12px;'
      : 'font-size:0.85em; color:var(--di-text-secondary, #666);';
  return `
                     <div class="di-upload-card-pane" style="grid-area: 1 / 1; animation-name: ${animation};">
                        <div style="font-size:0.85em; color:var(--di-text-secondary, #666); text-transform:uppercase; letter-spacing:0.5px;">${label}</div>
                        <div class="di-upload-card-inner" style="display:flex; align-items:center; gap:12px;">
                            ${number}
                            <div style="${detailStyle}">${details}</div>
                        </div>
                     </div>`;
}

const PAUSE_ICON = `
                     <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                         <rect x="5" y="4" width="4" height="16"></rect>
                         <rect x="15" y="4" width="4" height="16"></rect>
                     </svg>
                  `;
const PLAY_ICON = `
                     <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                         <polygon points="5 3 19 12 5 21 5 3"></polygon>
                     </svg>
                  `;

/** The play / pause button stops and restarts the panes' animation. */
function wirePlayPause(card: HTMLElement): void {
  const button = card.querySelector<HTMLElement>(
    '#analytics-upload-btn-play-pause',
  );
  if (!button) return;
  let isPaused = false;
  button.addEventListener('click', () => {
    isPaused = !isPaused;
    card.classList.toggle('paused', isPaused);
    button.title = isPaused ? 'Play Animation' : 'Pause Animation';
    button.innerHTML = isPaused ? PLAY_ICON : PAUSE_ICON;
  });
}

/** Draws the card into `card`, its grid cell. */
function renderUploadsCard(
  card: HTMLElement,
  data: DashboardData,
  today: Date,
): void {
  const daysSinceFirst = daysSince(data.summaryStats.firstUploadDate, today);
  const count1Year = data.summaryStats.count1Year || 0;

  card.id = 'danbooru-insights-upload-card';
  card.style.cssText =
    'background:var(--di-bg, #fff); border:1px solid var(--di-border-light, #eee); border-radius:8px; padding:15px; display:flex; align-items:flex-start; overflow:hidden; position:relative; min-height:106px;';
  card.innerHTML = `
                 <div style="font-size:2em; margin-right:15px; margin-top:5px; flex-shrink:0;">🖼️</div>

                 <div style="position:relative; flex-grow:1; display:grid; height:100%;">
                     ${pane('di-slide-in-out-a', 'TOTAL UPLOADS', data.stats.count.toLocaleString(), allTimeDetails(data, daysSinceFirst))}
                     ${pane('di-slide-in-out-b', 'LAST 1 YEAR', count1Year.toLocaleString(), lastYearDetails(data, daysSinceFirst))}
                     ${pane('di-slide-in-out-c', 'UPLOAD HABITS', null, habitsDetails(data, daysSinceFirst))}
                 </div>

                 <button id="analytics-upload-btn-play-pause" class="di-play-pause-btn" title="Pause Animation">${PAUSE_ICON}</button>
      `;
  wirePlayPause(card);
}

export const uploadsWidget: UserWidgetDef = {
  id: 'uploads',
  title: 'Uploads',
  icon: '🖼️',
  width: 'half',
  mount(host, ctx) {
    renderUploadsCard(host, ctx.data, new Date());
  },
};
