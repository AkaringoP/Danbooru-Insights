/**
 * Uploads card: an animated card cycling through three panes — all-time
 * totals, the last year, upload habits — with a play / pause button.
 */
import type {UserResources} from '../user-analytics-data';
import type {UserWidgetDef} from './shared/context';
import {daysSince} from './shared/dates';
import uploadsDark from './shared/previews/uploads-dark.webp?inline';
import uploadsLight from './shared/previews/uploads-light.webp?inline';

/** What the card shows: the local count and the summary of the rows. */
interface UploadsInput {
  stats: UserResources['syncStats'];
  summaryStats: UserResources['summaryStats'];
}

/** The bordered column of detail lines beside a pane's number. */
function detailColumn(lines: string): string {
  return `
       <div class="di-detail-column">
           ${lines}
       </div>
    `;
}

function muted(text: string): string {
  return `<span class="di-card-muted">${text}</span>`;
}

function allTimeDetails(data: UploadsInput, daysSinceFirst: number): string {
  const {stats, summaryStats} = data;
  let avgUploads: number | string = 0;
  if (daysSinceFirst > 0) {
    avgUploads = (stats.count / daysSinceFirst).toFixed(2);
  }
  return detailColumn(`<div>📈 <strong>Average:</strong> ${avgUploads} uploads / day</div>
           <div>🔥 <strong>Max:</strong> ${summaryStats.maxUploads.toLocaleString('en-US')} uploads ${muted(`(${summaryStats.maxDate})`)}</div>`);
}

function lastYearDetails(data: UploadsInput, daysSinceFirst: number): string {
  const {count1Year, maxUploads1Year, maxDate1Year} = data.summaryStats;
  let avgUploads1Year: number | string = 0;
  const days = Math.min(daysSinceFirst, 365);
  if (days > 0) {
    avgUploads1Year = ((count1Year || 0) / days).toFixed(2);
  }
  return detailColumn(`<div>📈 <strong>Average:</strong> ${avgUploads1Year} uploads / day</div>
           <div>🔥 <strong>Max:</strong> ${(maxUploads1Year || 0).toLocaleString('en-US')} uploads ${muted(`(${maxDate1Year || 'N/A'})`)}</div>`);
}

function habitsDetails(data: UploadsInput, daysSinceFirst: number): string {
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
      ? ` ${muted(`(${maxStreakStart} – ${maxStreakEnd})`)}`
      : '';

  return detailColumn(`<div>🏃‍♂️ <strong>Max Streak:</strong> ${maxStreak.toLocaleString('en-US')} day${maxStreak === 1 ? '' : 's'}${streakPeriod}</div>
           <div>🌟 <strong>Active Ratio:</strong> ${activeRatio}% ${muted(`(${activeDays.toLocaleString('en-US')} / ${daysSinceFirst.toLocaleString('en-US')} days)`)}</div>
           <div>🎯 <strong>Active Avg:</strong> ${activeAvg} uploads / day</div>`);
}

/**
 * One sliding pane: its label, an optional big number and the details.
 * `slot` (a, b or c) picks the pane's keyframes in styles.ts.
 */
function pane(
  slot: 'a' | 'b' | 'c',
  label: string,
  value: string | null,
  details: string,
): string {
  const number =
    value === null ? '' : `<div class="di-uploads-number">${value}</div>`;
  const detailClass =
    value === null
      ? 'di-card-detail di-uploads-detail--bare'
      : 'di-card-detail';
  return `
                     <div class="di-upload-card-pane di-upload-card-pane--${slot}">
                        <div class="di-card-label">${label}</div>
                        <div class="di-upload-card-inner">
                            ${number}
                            <div class="${detailClass}">${details}</div>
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
  data: UploadsInput,
  today: Date,
): void {
  const daysSinceFirst = daysSince(data.summaryStats.firstUploadDate, today);
  const count1Year = data.summaryStats.count1Year || 0;

  card.id = 'danbooru-insights-upload-card';
  card.classList.add(
    'di-widget-card',
    'di-widget-card--row',
    'di-uploads-card',
  );
  card.innerHTML = `
                 <div class="di-card-icon di-uploads-icon">🖼️</div>

                 <div class="di-uploads-stack">
                     ${pane('a', 'TOTAL UPLOADS', data.stats.count.toLocaleString(), allTimeDetails(data, daysSinceFirst))}
                     ${pane('b', 'LAST 12 MONTHS', count1Year.toLocaleString(), lastYearDetails(data, daysSinceFirst))}
                     ${pane('c', 'UPLOAD HABITS', null, habitsDetails(data, daysSinceFirst))}
                 </div>

                 <button id="analytics-upload-btn-play-pause" class="di-play-pause-btn" title="Pause Animation">${PAUSE_ICON}</button>
      `;
  wirePlayPause(card);
}

export const uploadsWidget: UserWidgetDef = {
  id: 'uploads',
  title: 'Uploads',
  icon: '🖼️',
  description:
    "The upload count with its daily average and busiest day, the last year's count and upload habits, taking turns every few seconds.",
  preview: {light: uploadsLight, dark: uploadsDark},
  width: 'half',
  needs: ['syncStats', 'summaryStats'],
  mount(host, ctx) {
    const data = {
      stats: ctx.resource('syncStats'),
      summaryStats: ctx.resource('summaryStats'),
    };
    renderUploadsCard(host, data, new Date());
  },
};
