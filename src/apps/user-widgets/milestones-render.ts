import {AnalyticsDataManager} from '../../core/analytics-data-manager';
import {getBestThumbnailUrl} from '../../utils';
import type {Database} from '../../core/database';
import type {MilestoneEntry} from '../../types';
import type {ChartContext} from './shared/chart-context';

// ============================================================
// MILESTONES WIDGET
// ============================================================

/**
 * Renders the milestones widget with step selector.
 * @param container The element to render into.
 * @param db The database instance.
 * @param context The chart context providing user information.
 * @param initialNsfwEnabled Whether NSFW content is currently enabled.
 * @returns NSFW update callback (re-renders milestones on change).
 */
export async function renderMilestonesWidget(
  container: HTMLElement,
  db: Database,
  dataManager: AnalyticsDataManager,
  context: ChartContext,
  initialNsfwEnabled: boolean,
): Promise<{onNsfwChange: (enabled: boolean) => Promise<void>}> {
  let isNsfwEnabled = initialNsfwEnabled;
  let currentMilestoneStep: 'auto' | 'repdigit' | number = 'auto';
  let isMilestoneExpanded = false;

  // T-26 baseline: arrow complexity 26. Step modes (auto/repdigit/N) ×
  // expand state × per-milestone post hydration × NSFW gating.
  // eslint-disable-next-line complexity
  const renderMilestones = async () => {
    const milestones = await dataManager.getMilestones(
      context.targetUser,
      isNsfwEnabled,
      currentMilestoneStep,
    );
    // Local DB count — same source `getMilestones` uses internally to build
    // its target sequence. Avoids an extra API call.
    const uploaderId = parseInt(context.targetUser?.id ?? '0');
    const totalPosts = uploaderId
      ? await db.posts.where('uploader_id').equals(uploaderId).count()
      : 0;
    const nextTarget = dataManager.getNextMilestone(
      totalPosts,
      currentMilestoneStep,
    );

    let msHtml =
      '<div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--di-border-light, #eee); padding-bottom:8px; margin-bottom:10px;">';
    msHtml +=
      '<h3 style="color:var(--di-text, #333); margin:0;">🏆 Milestones</h3>';
    msHtml += '<div style="display:flex; align-items:center; gap:10px;">';

    msHtml += `<select id="analytics-milestone-step" style="border:1px solid var(--di-border-input, #ddd); border-radius:4px; padding:2px 4px; font-size:0.85em; color:var(--di-text-secondary, #666); background-color:var(--di-bg-tertiary, #f0f0f0);">
      <option value="auto" ${currentMilestoneStep === 'auto' ? 'selected' : ''}>Auto</option>
      <option value="1000" ${currentMilestoneStep === 1000 || String(currentMilestoneStep) === '1000' ? 'selected' : ''}>Every 1k</option>
      <option value="2500" ${currentMilestoneStep === 2500 || String(currentMilestoneStep) === '2500' ? 'selected' : ''}>Every 2.5k</option>
      <option value="5000" ${currentMilestoneStep === 5000 || String(currentMilestoneStep) === '5000' ? 'selected' : ''}>Every 5k</option>
      <option value="10000" ${currentMilestoneStep === 10000 || String(currentMilestoneStep) === '10000' ? 'selected' : ''}>Every 10k</option>
      <option value="repdigit" ${currentMilestoneStep === 'repdigit' ? 'selected' : ''}>Repdigit</option>
    </select>`;

    msHtml +=
      '<button id="analytics-milestone-toggle" style="background:none; border:none; color:var(--di-link, #007bff); cursor:pointer; font-size:0.9em; display:none;">Show More</button>';
    msHtml += '</div>';
    msHtml += '</div>';

    if (milestones.length === 0) {
      container.innerHTML =
        msHtml +
        '<div style="color:var(--di-text-muted, #888); font-size:0.9em;">No milestones found.</div>';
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
    msHtml += `<div id="${containerId}" class="di-milestone-collapsed" style="display:grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap:10px; max-height:110px; overflow:hidden; transition: max-height 0.3s ease;">`;

    milestones.forEach((m: MilestoneEntry) => {
      const p = m.post;
      const isSafe = p.rating === 's' || p.rating === 'g';
      const thumbUrl = getBestThumbnailUrl(p);
      const showThumb = isNsfwEnabled || isSafe;

      msHtml += `
      <a href="/posts/${p.id}" target="_blank" class="di-hover-scale" style="
         display:flex; justify-content:space-between; align-items:center; text-decoration:none; color:inherit;
         background:var(--di-chart-bg, #fff); border:1px solid var(--di-border-light, #eee); border-radius:6px; padding:10px;
      ">
         <div>
             <div style="font-size:0.8em; color:var(--di-text-muted, #888); letter-spacing:0.5px;">#${p.id}</div>
             <div style="font-size:1.1em; font-weight:bold; color:var(--di-link, #007bff); margin-top:4px;">${m.type}</div>
             <div style="font-size:0.8em; color:var(--di-text-secondary, #666); margin-top:2px;">${new Date(p.created_at).toLocaleDateString()}</div>
             <div style="font-size:0.75em; color:var(--di-text-faint, #999); margin-top:4px;">Score: ${p.score}</div>
         </div>
         ${showThumb && thumbUrl ? `<div style="width:60px; height:60px; margin-left:10px; flex-shrink:0; background:var(--di-bg-tertiary, #f0f0f0); border-radius:4px; overflow:hidden; display:flex; align-items:center; justify-content:center;"><img src="${thumbUrl}" style="width:100%; height:100%; object-fit:cover;"></div>` : ''}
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
    // identical results in practice — they only diverge in pathological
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
      const nextLabel =
        nextTarget === 1
          ? 'First'
          : nextTarget >= 1000 && nextTarget % 1000 === 0
            ? `${nextTarget / 1000} k`
            : nextTarget.toLocaleString();

      msHtml += `
      <div class="di-next-milestone-card" style="
         display:flex; flex-direction:column; justify-content:space-between;
         background:var(--di-bg-tertiary, #f0f0f0); border:1px dashed var(--di-border-input, #ddd); border-radius:6px; padding:10px;
         color:var(--di-text-secondary, #666);
      ">
         <div>
             <div style="font-size:0.7em; color:var(--di-text-muted, #888); letter-spacing:0.5px; text-transform:uppercase;">Next</div>
             <div style="font-size:1.1em; font-weight:bold; color:var(--di-text-secondary, #666); margin-top:4px;">${nextLabel}</div>
             <div style="font-size:0.8em; color:var(--di-chart-axis-secondary, #666); margin-top:6px;">${remaining.toLocaleString()} remaining</div>
         </div>
         <div style="margin-top:8px;">
             <div style="height:6px; background:var(--di-border-light, #eee); border-radius:3px; overflow:hidden;">
                 <div style="width:${progressPct.toFixed(1)}%; height:100%; background:var(--di-link, #007bff);"></div>
             </div>
             <div style="font-size:0.7em; color:var(--di-text-muted, #888); margin-top:3px; text-align:right;">${progressPct.toFixed(0)}%</div>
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

    if (milestones.length > 6) {
      const btn = container.querySelector(
        '#analytics-milestone-toggle',
      ) as HTMLElement;
      const milestoneContainer = container.querySelector(
        `#${containerId}`,
      ) as HTMLElement;
      btn.style.display = 'block';

      if (isMilestoneExpanded) {
        milestoneContainer.classList.remove('di-milestone-collapsed');
        milestoneContainer.style.maxHeight =
          milestoneContainer.scrollHeight + 'px';
        btn.textContent = 'Show Less';
      }

      btn.onclick = () => {
        isMilestoneExpanded = !isMilestoneExpanded;
        if (isMilestoneExpanded) {
          milestoneContainer.classList.remove('di-milestone-collapsed');
          milestoneContainer.style.maxHeight =
            milestoneContainer.scrollHeight + 'px';
          btn.textContent = 'Show Less';
        } else {
          milestoneContainer.classList.add('di-milestone-collapsed');
          milestoneContainer.style.maxHeight = '110px';
          btn.textContent = 'Show More';
        }
      };
    }
  };

  await renderMilestones();

  return {
    onNsfwChange: async (enabled: boolean) => {
      isNsfwEnabled = enabled;
      await renderMilestones();
    },
  };
}
