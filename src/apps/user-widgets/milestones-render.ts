import {AnalyticsDataManager} from '../../core/analytics-data-manager';
import {milestoneIntervals, milestoneLabel} from '../../core/milestone-steps';
import {getBestThumbnailUrl} from '../../utils';
import type {MilestoneEntry} from '../../types';
import type {ChartContext} from './shared/chart-context';

// ============================================================
// MILESTONES WIDGET
// ============================================================

/** The folded grid's height before its first layout. */
const FOLDED_HEIGHT = '110px';

/**
 * The fold of the cards and its button. Folded, the grid is as tall as its
 * first row; how many cards that is follows the window's width and the
 * page's line height, so both the height and whether a button is needed are
 * read from the layout.
 * @return The observer that reads the layout again, to disconnect at the
 *     next drawing.
 */
function wireFold(
  container: HTMLElement,
  open: boolean,
  onToggle: (open: boolean) => void,
): ResizeObserver | null {
  const btn = container.querySelector('.di-milestones-toggle') as HTMLElement;
  const grid = container.querySelector('.di-milestones-grid') as HTMLElement;
  let expanded = open;
  const fit = () => {
    grid.classList.toggle('di-milestone-collapsed', !expanded);
    const row = (grid.firstElementChild as HTMLElement | null)?.offsetHeight;
    const folded = row ? `${row}px` : FOLDED_HEIGHT;
    grid.style.maxHeight = expanded ? `${grid.scrollHeight}px` : folded;
    // Against the row, not the grid's height of the moment: that one is
    // still on its way while the fold moves.
    const hides = !!row && grid.scrollHeight > row + 1;
    btn.style.display = expanded || hides ? 'block' : 'none';
    btn.textContent = expanded ? 'Show less' : 'Show more';
  };
  btn.onclick = () => {
    expanded = !expanded;
    onToggle(expanded);
    fit();
  };
  fit();
  // The dashboard is drawn before it is shown: the first layout comes
  // later, and a turned phone or a resized window changes the row.
  if (typeof ResizeObserver === 'undefined') return null;
  const layout = new ResizeObserver(fit);
  layout.observe(grid);
  return layout;
}

/**
 * Renders the milestones widget with step selector.
 * @param container The element to render into.
 * @param context The chart context providing user information.
 * @param initialNsfwEnabled Whether NSFW content is currently enabled.
 * @returns NSFW update callback (re-renders milestones on change).
 */
export async function renderMilestonesWidget(
  container: HTMLElement,
  dataManager: AnalyticsDataManager,
  context: ChartContext,
  initialNsfwEnabled: boolean,
): Promise<{onNsfwChange: (enabled: boolean) => Promise<void>}> {
  let isNsfwEnabled = initialNsfwEnabled;
  let currentMilestoneStep: 'auto' | 'repdigit' | number = 'auto';
  let isMilestoneExpanded = false;
  let layout: ResizeObserver | null = null;

  const renderMilestones = async () => {
    const milestones = await dataManager.getMilestones(
      context.targetUser,
      isNsfwEnabled,
      currentMilestoneStep,
    );
    // Local DB count: same source `getMilestones` uses internally to build
    // its target sequence. Avoids an extra API call.
    const uploaderId = parseInt(context.targetUser?.id ?? '0');
    const totalPosts = uploaderId ? await dataManager.rowCount(uploaderId) : 0;
    const nextTarget = dataManager.getNextMilestone(
      totalPosts,
      currentMilestoneStep,
    );

    let msHtml = '<div class="di-section-head">';
    msHtml += '<h3 class="di-section-title">Milestones</h3>';
    msHtml += '<div class="di-milestones-controls">';

    const steps: Array<[value: 'auto' | 'repdigit' | number, name: string]> = [
      ['auto', 'Auto'],
      ...milestoneIntervals(totalPosts).map((step): [number, string] => [
        step,
        `Every ${milestoneLabel(step)}`,
      ]),
      ['repdigit', 'Repeated digits'],
    ];
    msHtml +=
      '<select id="analytics-milestone-step" class="di-milestones-step" aria-label="Milestone interval">';
    for (const [value, name] of steps) {
      msHtml += `<option value="${value}"${value === currentMilestoneStep ? ' selected' : ''}>${name}</option>`;
    }
    msHtml += '</select>';

    msHtml +=
      '<button id="analytics-milestone-toggle" class="di-milestones-toggle" style="background:none; display:none;">Show more</button>';
    msHtml += '</div>';
    msHtml += '</div>';

    if (milestones.length === 0) {
      container.innerHTML =
        msHtml + '<div class="di-milestones-empty">No milestones found.</div>';
      const sel = container.querySelector(
        '#analytics-milestone-step',
      ) as HTMLSelectElement;
      if (sel) {
        sel.onchange = e => {
          const v = (e.target as HTMLSelectElement).value;
          currentMilestoneStep =
            v === 'auto' ? 'auto' : v === 'repdigit' ? 'repdigit' : parseInt(v);
          void renderMilestones();
        };
      }
      return;
    }

    const containerId = 'analytics-milestone-container';
    msHtml += `<div id="${containerId}" class="di-milestone-collapsed di-milestones-grid">`;

    milestones.forEach((m: MilestoneEntry) => {
      const p = m.post;
      const isSafe = p.rating === 's' || p.rating === 'g';
      const thumbUrl = getBestThumbnailUrl(p);
      const showThumb = isNsfwEnabled || isSafe;

      msHtml += `
      <a href="/posts/${p.id}" target="_blank" class="di-hover-scale di-milestones-card">
         <div>
             <div class="di-milestones-id">#${p.id}</div>
             <div class="di-milestones-type">${milestoneLabel(m.milestone)}</div>
             <div class="di-milestones-date">${String(p.created_at).slice(0, 10)}</div>
             <div class="di-milestones-score">Score: ${p.score}</div>
         </div>
         ${showThumb && thumbUrl ? `<div class="di-milestones-thumb"><img src="${thumbUrl}" class="di-milestones-thumb-img" alt=""></div>` : ''}
      </a>
    `;
    });

    // Append the "next milestone" placeholder card (always last in the grid).
    //
    // Progress calculation uses **option A**: prev = the last reached
    // milestone's index from the actually fetched `milestones` array. This
    // is the simplest and works for every realistic case (verified for
    // total=720 across all modes).
    //
    // **Option C** (alternative, not used): compute prev as "the milestone
    // immediately before next in the theoretical sequence" via a pure
    // helper like `getPrevMilestone(total, mode)`. The two options produce
    // identical results in practice: they only diverge in pathological
    // cases where a milestone post failed to fetch from the DB. Switch to
    // option C only if we ever decouple the progress card from the fetched
    // post list (e.g. show the placeholder before milestones load).
    if (nextTarget !== null && nextTarget > totalPosts) {
      const remaining = nextTarget - totalPosts;
      const prevTarget =
        milestones.length > 0 ? milestones[milestones.length - 1].milestone : 0;
      const span = nextTarget - prevTarget;
      const progressPct =
        span > 0
          ? Math.max(0, Math.min(100, ((totalPosts - prevTarget) / span) * 100))
          : 0;
      const nextLabel = milestoneLabel(nextTarget);

      msHtml += `
      <div class="di-next-milestone-card di-milestones-next">
         <div>
             <div class="di-milestones-next-label">Next</div>
             <div class="di-milestones-next-value">${nextLabel}</div>
             <div class="di-milestones-next-remaining">${remaining.toLocaleString()} remaining</div>
         </div>
         <div class="di-milestones-next-progress">
             <div class="di-milestones-next-track">
                 <div class="di-milestones-next-fill" style="width:${progressPct.toFixed(1)}%;"></div>
             </div>
             <div class="di-milestones-next-pct">${progressPct.toFixed(0)}%</div>
         </div>
      </div>
    `;
    }
    msHtml += '</div>';
    container.innerHTML = msHtml;

    const stepSelect = container.querySelector(
      '#analytics-milestone-step',
    ) as HTMLSelectElement;
    if (stepSelect) {
      stepSelect.onchange = e => {
        const v = (e.target as HTMLSelectElement).value;
        currentMilestoneStep =
          v === 'auto' ? 'auto' : v === 'repdigit' ? 'repdigit' : parseInt(v);
        void renderMilestones();
      };
    }

    layout?.disconnect();
    layout = wireFold(container, isMilestoneExpanded, open => {
      isMilestoneExpanded = open;
    });
  };

  await renderMilestones();

  return {
    onNsfwChange: async (enabled: boolean) => {
      isNsfwEnabled = enabled;
      await renderMilestones();
    },
  };
}
