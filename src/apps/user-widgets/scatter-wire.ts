/**
 * The scatter plot's controls: its mode, median, downvote and rating buttons, the
 * line at ten tags and the update of the stored posts.
 */
import type {ScatterDataPoint} from '../../types';
import type {ChartContext} from './shared/chart-context';
import {createLogger} from '../../core/logger';
import {replaceArrayContents} from '../../utils';
import {bodyOffset} from '../../ui/popover-utils';
import {nextRatingSelection} from './shared/ratings';
import {
  type ScatterPlotOptions,
  type ScatterMode,
  type ScatterState,
  downvotesMissing,
} from './scatter-state';
import {type ScatterDom, paintScatterToggle} from './scatter-dom';
import {countUnderTenTags} from './scatter-scale';

const log = createLogger('Scatter');

function updateDownvoteButtonStyles(
  state: ScatterState,
  dom: ScatterDom,
): void {
  dom.downvoteButtons.forEach(btn => {
    const t = parseInt(btn.dataset.threshold ?? '0');
    const isActive = state.activeDownvoteFilter === t;
    const isDisabled = state.backfillInProgress || state.backfillFailed;
    btn.disabled = isDisabled;
    btn.style.opacity = isDisabled ? '0.5' : '1';
    btn.style.cursor = isDisabled ? 'not-allowed' : 'pointer';
    paintScatterToggle(btn, isActive);
    btn.style.borderColor = isActive
      ? 'var(--di-btn-active-bg, #005ac3)'
      : 'var(--di-border-input, #ddd)';
    btn.title = isDisabled
      ? state.backfillFailed
        ? 'Downvote data unavailable (fetch failed)'
        : 'Waiting for the stored posts to be updated…'
      : `Show only uploads with more than ${t} downvote${t === 1 ? '' : 's'}`;
  });
}

export function updateDownvoteVisibility(
  state: ScatterState,
  dom: ScatterDom,
): void {
  dom.downvoteContainer.style.display =
    state.mode === 'score' ? 'flex' : 'none';
}

export function wireModeToggle(
  state: ScatterState,
  dom: ScatterDom,
  rerender: () => void,
  clearYThreshold: () => void,
): void {
  dom.toggleButtons.forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.mode as ScatterMode;
      if (state.mode === id) return;
      state.mode = id;
      dom.toggleButtons.forEach(b =>
        paintScatterToggle(b, b.dataset.mode === id),
      );
      // Reset downvote filter when leaving Score mode
      if (id !== 'score' && state.activeDownvoteFilter !== null) {
        state.activeDownvoteFilter = null;
        updateDownvoteButtonStyles(state, dom);
      }
      updateDownvoteVisibility(state, dom);
      // Y-grid threshold's stepY/maxVal differ between modes: drop it.
      clearYThreshold();
      rerender();
    };
  });
}

export function wireBandToggle(
  state: ScatterState,
  dom: ScatterDom,
  rerender: () => void,
): void {
  dom.bandButton.onclick = () => {
    state.showBand = !state.showBand;
    dom.bandButton.setAttribute('aria-pressed', String(state.showBand));
    rerender();
  };
}

export function wireDownvoteFilter(
  state: ScatterState,
  dom: ScatterDom,
  rerender: () => void,
): void {
  dom.downvoteButtons.forEach(btn => {
    btn.onclick = () => {
      if (btn.disabled) return;
      const t = parseInt(btn.dataset.threshold ?? '0');
      // Toggle: same → off, different → switch
      if (state.activeDownvoteFilter === t) {
        state.activeDownvoteFilter = null;
      } else {
        state.activeDownvoteFilter = t;
      }
      updateDownvoteButtonStyles(state, dom);
      rerender();
    };
  });
  // Initial style application (mirrors the pre-decomposition call right
  // after the forEach setup).
  updateDownvoteButtonStyles(state, dom);
}

export function wireRatingFilter(
  state: ScatterState,
  dom: ScatterDom,
  rerender: () => void,
): void {
  // With every rating on, a click keeps that one alone; the next clicks
  // add or drop others, and dropping the last turns all four back on.
  dom.ratingButtons.forEach(({key, root}) => {
    root.onclick = () => {
      state.activeRatingFilters = nextRatingSelection(
        state.activeRatingFilters,
        key,
      );
      dom.ratingButtons.forEach(b => {
        const on = state.activeRatingFilters[b.key];
        b.root.setAttribute('aria-pressed', String(on));
        b.circle.style.background = on
          ? b.color
          : 'var(--di-rating-off, #e0e0e0)';
        b.circle.style.opacity = on ? '1' : '0.7';
      });
      rerender();
    };
  });
}

export function wireYearReset(
  state: ScatterState,
  dom: ScatterDom,
  rerender: () => void,
  clearYThreshold: () => void,
): void {
  dom.resetBtn.onclick = () => {
    state.selectedYear = null;
    dom.resetBtn.style.display = 'none';
    dom.yearLabel.style.display = 'none';
    clearYThreshold();
    rerender();
  };
}

export function wireY10Tooltip(
  state: ScatterState,
  dom: ScatterDom,
  options: ScatterPlotOptions,
  context: ChartContext,
  scatterData: ScatterDataPoint[],
  rerender: () => void,
): void {
  const closeY10Tooltip = () => {
    dom.y10Tooltip.style.display = 'none';
    state.y10Highlight = false;
    rerender();
  };

  dom.lifetime.listen(document, 'click', e => {
    if (dom.y10Tooltip.style.display === 'none') return;
    if (e.target === dom.y10Hit || dom.y10Tooltip.contains(e.target as Node))
      return;
    closeY10Tooltip();
  });

  // Hover: highlight points with < 10 tags in black (only while tooltip is hidden).
  const highlight = (on: boolean) => () => {
    if (dom.y10Tooltip.style.display !== 'none') return;
    state.y10Highlight = on;
    rerender();
  };
  // The keyboard focus highlights the points as the hover does.
  dom.y10Hit.addEventListener('mouseenter', highlight(true));
  dom.y10Hit.addEventListener('mouseleave', highlight(false));
  dom.y10Hit.addEventListener('focus', highlight(true));
  dom.y10Hit.addEventListener('blur', highlight(false));

  // Opened from the keyboard, the tooltip holds the focus: Tab moves
  // between its links, Escape closes it and gives the focus back.
  dom.y10Tooltip.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeY10Tooltip();
      dom.y10Hit.focus();
      return;
    }
    if (e.key !== 'Tab') return;
    const links = Array.from(dom.y10Tooltip.querySelectorAll('a'));
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (links.length === 0 || at < 0) return;
    e.preventDefault();
    const next = (at + (e.shiftKey ? -1 : 1) + links.length) % links.length;
    links[next].focus();
  });

  dom.y10Hit.onclick = e => {
    e.stopPropagation();
    if (!options.userStats) return;
    // Activate highlight mode while tooltip is visible
    state.y10Highlight = true;
    rerender();
    // With a year opened the box is about that year, as the dots are: its
    // numbers are counted from the points, and its searches carry the year.
    const year = state.selectedYear;
    const counts = year
      ? countUnderTenTags(scatterData, state.scale)
      : {
          general: options.userStats.gentags_lt_10,
          total: options.userStats.tagcount_lt_10,
        };
    const userName = context.targetUser?.normalizedName ?? '';
    const dates = year ? ` date:${year}-01-01..${year}-12-31` : '';
    const search = (term: string) =>
      `/posts?tags=${encodeURIComponent(`user:${userName} ${term}${dates}`)}`;
    const shown = (count: number | null) =>
      count === null ? '—' : count.toLocaleString('en-US');
    dom.y10Tooltip.innerHTML = `
      <div class="di-scatter-y10-title">Uploads with &lt; 10 tags${year ? ` in ${year}` : ''}</div>
      <div class="di-scatter-y10-row di-scatter-y10-row--spaced">
        <span class="di-scatter-y10-label">General &lt; 10:</span>
        <a href="${search('gentags:<10')}" target="_blank" class="di-scatter-y10-link">${shown(counts.general)} →</a>
      </div>
      <div class="di-scatter-y10-row">
        <span class="di-scatter-y10-label">Total &lt; 10:</span>
        <a href="${search('tagcount:<10')}" target="_blank" class="di-scatter-y10-link">${shown(counts.total)} →</a>
      </div>
    `;
    const rect = dom.y10Hit.getBoundingClientRect();
    dom.y10Tooltip.style.display = 'block';
    // Position to the right of the hit area, vertically centered
    const at = bodyOffset();
    dom.y10Tooltip.style.left = `${rect.right + at.left + 8}px`;
    dom.y10Tooltip.style.top = `${rect.top + at.top + rect.height / 2 - dom.y10Tooltip.offsetHeight / 2}px`;
    // Viewport clamp
    const tt = dom.y10Tooltip.getBoundingClientRect();
    if (tt.right > window.innerWidth - 8) {
      dom.y10Tooltip.style.left = `${rect.left + at.left - tt.width - 8}px`;
    }
    if (tt.top < 8) dom.y10Tooltip.style.top = `${at.top + 8}px`;
    // A click from the keyboard (Enter / Space) has no click count.
    if (e.detail === 0) dom.y10Tooltip.querySelector('a')?.focus();
  };
}

export function wireBackfillUi(
  state: ScatterState,
  dom: ScatterDom,
  options: ScatterPlotOptions,
  scatterData: ScatterDataPoint[],
  rerender: () => void,
): void {
  if (!options.needsBackfill || !options.runBackfill) return;

  const progressLabel = document.createElement('span');
  progressLabel.className = 'di-scatter-progress';
  progressLabel.textContent = 'updating…';
  dom.downvoteContainer.appendChild(progressLabel);

  options
    .runBackfill((cur, total) => {
      if (total > 0) {
        const pct = Math.round((cur / total) * 100);
        progressLabel.textContent = `${pct}%`;
      }
    })
    .then(async () => {
      state.backfillInProgress = false;
      progressLabel.remove();
      updateDownvoteButtonStyles(state, dom);
      // Refresh scatter data so the new dn fields are visible
      if (options.refreshScatterData) {
        try {
          const fresh = await options.refreshScatterData();
          // In place: the chart's closures hold this array. One entry per
          // upload, so no push(...fresh) (see replaceArrayContents).
          replaceArrayContents(scatterData, fresh);
          rerender();
        } catch (e) {
          log.warn('Refresh after backfill failed', {error: e});
        }
      }
    })
    .catch(e => {
      log.warn('Backfill failed', {error: e});
      state.backfillInProgress = false;
      state.backfillFailed = downvotesMissing(scatterData);
      progressLabel.textContent = 'update failed';
      progressLabel.title =
        'Stored posts could not be updated; it tries again later.';
      updateDownvoteButtonStyles(state, dom);
    });
}
