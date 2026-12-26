/**
 * The scatter plot under the pointer: the zoom into a year, the box dragged over
 * points and the list of the uploads in it.
 */
import type {ScatterDataPoint} from '../../types';
import {attachPostHoverCard, hidePostHoverCard} from '../../ui/post-hover-card';
import {isTouchDevice} from '../../ui/two-step-tap';
import {localDateString} from '../../utils';
import {RATING_COLORS, type RatingKey} from './shared/ratings';
import type {
  ScatterPlotOptions,
  ScatterRating,
  ScatterState,
} from './scatter-state';
import type {ScatterDom} from './scatter-dom';
import {uploadsText} from './scatter-scale';

export function wireYearZoom(
  state: ScatterState,
  dom: ScatterDom,
  rerender: () => void,
  clearYThreshold: () => void,
): void {
  // Click Listener for Year Zoom
  dom.canvas.addEventListener('click', e => {
    if (Date.now() - state.lastDragEndTime < 100) return;

    const rect = dom.canvasContainer.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const axisY = state.scale.padT + state.scale.drawH;
    if (y > axisY && y < axisY + 40 && !state.selectedYear) {
      const t =
        ((x - state.scale.padL) / state.scale.drawW) * state.scale.timeRange +
        state.scale.minDate;
      const clickedDate = new Date(t);
      const clickedYear = clickedDate.getFullYear();

      if (
        clickedYear >= new Date(state.scale.minDate).getFullYear() &&
        clickedYear <= new Date(state.scale.maxDate).getFullYear()
      ) {
        clearYThreshold();
        state.selectedYear = clickedYear;
        rerender();
      }
    }
  });

  // Hover Effect for Year Labels
  dom.canvas.addEventListener('mousemove', e => {
    if (state.dragStart) return;

    const rect = dom.canvasContainer.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    let isHand = false;
    const axisY = state.scale.padT + state.scale.drawH;
    if (y > axisY && y < axisY + 40 && !state.selectedYear) {
      const t =
        ((x - state.scale.padL) / state.scale.drawW) * state.scale.timeRange +
        state.scale.minDate;
      const hoveredYear = new Date(t).getFullYear();
      if (
        hoveredYear >= new Date(state.scale.minDate).getFullYear() &&
        hoveredYear <= new Date(state.scale.maxDate).getFullYear()
      ) {
        isHand = true;
      }
    }

    dom.canvas.style.cursor = isHand ? 'pointer' : 'crosshair';
  });
}

export function wireDragSelection(
  state: ScatterState,
  dom: ScatterDom,
  scatterData: ScatterDataPoint[],
  showPopover: ShowPopoverFn,
  clearYThreshold: () => void,
): void {
  const isTouch = isTouchDevice();

  // Crosshair cursor for canvas
  dom.canvas.style.cursor = isTouch ? 'default' : 'crosshair';

  if (isTouch) return;

  dom.canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    state.ignoreNextClick = false;

    const rect = dom.canvasContainer.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (
      x < state.scale.padL ||
      x > state.scale.padL + state.scale.drawW ||
      y < state.scale.padT ||
      y > state.scale.padT + state.scale.drawH
    )
      return;

    state.dragStart = {x, y};
    dom.selectionDiv.style.left = x + 'px';
    dom.selectionDiv.style.top = y + 'px';
    dom.selectionDiv.style.width = '0px';
    dom.selectionDiv.style.height = '0px';
    dom.selectionDiv.style.display = 'block';
  });

  // Debounced range label updater
  let rangeLabelTimer: ReturnType<typeof setTimeout> | null = null;
  const updateRangeLabel = (x1: number, x2: number, y1: number, y2: number) => {
    if (rangeLabelTimer) clearTimeout(rangeLabelTimer);
    rangeLabelTimer = setTimeout(() => {
      const xMin =
        ((Math.min(x1, x2) - state.scale.padL) / state.scale.drawW) *
          state.scale.timeRange +
        state.scale.minDate;
      const xMax =
        ((Math.max(x1, x2) - state.scale.padL) / state.scale.drawW) *
          state.scale.timeRange +
        state.scale.minDate;
      const valMin =
        ((state.scale.padT + state.scale.drawH - Math.max(y1, y2)) /
          state.scale.drawH) *
        state.scale.maxVal;
      const valMax =
        ((state.scale.padT + state.scale.drawH - Math.min(y1, y2)) /
          state.scale.drawH) *
        state.scale.maxVal;

      // Count posts in selection (must respect the same filters as the rendered view)
      const dvSel =
        state.scale.mode === 'score' ? state.activeDownvoteFilter : null;
      const count = scatterData.filter(d => {
        if (!state.activeRatingFilters[d.r as ScatterRating]) return false;
        if (dvSel !== null) {
          if (d.dn === undefined) return false;
          if (-d.dn <= dvSel) return false;
        }
        const yVal = state.scale.mode === 'tags' ? d.t || 0 : d.s;
        return d.d >= xMin && d.d <= xMax && yVal >= valMin && yVal <= valMax;
      }).length;

      const d1 = localDateString(new Date(xMin));
      const d2 = localDateString(new Date(xMax));
      const valLabel = state.scale.mode === 'tags' ? 'Tags' : 'Score';
      dom.rangeLabel.innerHTML = `${d1} – ${d2}<br>${valLabel}: ${Math.round(valMin)} – ${Math.round(valMax)} · ${uploadsText(count)}`;
      dom.rangeLabel.style.display = 'block';
    }, 50);
  };

  dom.lifetime.listen(window, 'mousemove', e => {
    if (!state.dragStart) return;
    const rect = dom.canvasContainer.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    const rL = state.scale.padL;
    const rT = state.scale.padT;
    const rW = state.scale.drawW;

    const currentX = Math.max(rL, Math.min(rL + rW, mx));
    const currentY = Math.max(rT, Math.min(rect.height, my));

    const x = Math.min(state.dragStart.x, currentX);
    const y = Math.min(state.dragStart.y, currentY);
    const w = Math.abs(currentX - state.dragStart.x);
    const h = Math.abs(currentY - state.dragStart.y);

    dom.selectionDiv.style.left = x + 'px';
    dom.selectionDiv.style.top = y + 'px';
    dom.selectionDiv.style.width = w + 'px';
    dom.selectionDiv.style.height = h + 'px';

    updateRangeLabel(state.dragStart.x, currentX, state.dragStart.y, currentY);
  });

  dom.lifetime.listen(window, 'mouseup', e => {
    if (!state.dragStart) return;
    const ds = state.dragStart;
    state.dragStart = null;
    dom.rangeLabel.style.display = 'none';
    if (rangeLabelTimer) {
      clearTimeout(rangeLabelTimer);
      rangeLabelTimer = null;
    }

    const rect = dom.canvasContainer.getBoundingClientRect();
    const endX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const endY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    if (Math.abs(endX - ds.x) >= 5 || Math.abs(endY - ds.y) >= 5) {
      state.ignoreNextClick = true;
      state.lastDragEndTime = Date.now();
      clearYThreshold();
    }

    // A click (not a drag) → hide the selection box
    if (Math.abs(endX - ds.x) < 5 && Math.abs(endY - ds.y) < 5) {
      dom.selectionDiv.style.display = 'none';
      return;
    }

    const x1 = Math.min(ds.x, endX);
    const x2 = Math.max(ds.x, endX);
    const y1 = Math.min(ds.y, endY);
    const y2 = Math.max(ds.y, endY);

    const xMin =
      ((x1 - state.scale.padL) / state.scale.drawW) * state.scale.timeRange +
      state.scale.minDate;
    const xMax =
      ((x2 - state.scale.padL) / state.scale.drawW) * state.scale.timeRange +
      state.scale.minDate;

    const valMin =
      ((state.scale.padT + state.scale.drawH - y2) / state.scale.drawH) *
      state.scale.maxVal;
    const valMax =
      ((state.scale.padT + state.scale.drawH - y1) / state.scale.drawH) *
      state.scale.maxVal;

    const dvRes =
      state.scale.mode === 'score' ? state.activeDownvoteFilter : null;
    const result = scatterData.filter(d => {
      if (!state.activeRatingFilters[d.r as ScatterRating]) return false;
      if (dvRes !== null) {
        if (d.dn === undefined) return false;
        if (-d.dn <= dvRes) return false;
      }
      const yVal = state.scale.mode === 'tags' ? d.t || 0 : d.s;
      return d.d >= xMin && d.d <= xMax && yVal >= valMin && yVal <= valMax;
    });

    if (result.length === 0) {
      dom.selectionDiv.style.display = 'none';
      return;
    }

    const sortedList = result.sort((a, b) => {
      const vA = state.scale.mode === 'tags' ? a.t || 0 : a.s;
      const vB = state.scale.mode === 'tags' ? b.t || 0 : b.s;
      return vB - vA;
    });

    let aDMin = Infinity,
      aDMax = -Infinity;
    let aVMin = Infinity,
      aVMax = -Infinity;

    sortedList.forEach(d => {
      if (d.d < aDMin) aDMin = d.d;
      if (d.d > aDMax) aDMax = d.d;

      const v = state.scale.mode === 'tags' ? d.t || 0 : d.s;
      if (v < aVMin) aVMin = v;
      if (v > aVMax) aVMax = v;
    });

    showPopover(e.clientX, e.clientY, sortedList, aDMin, aDMax, aVMin, aVMax);
  });
}

type ShowPopoverFn = (
  mx: number,
  my: number,
  items: ScatterDataPoint[],
  dMin: number,
  dMax: number,
  sMin: number,
  sMax: number,
) => void;

export function createScatterPopover(
  state: ScatterState,
  dom: ScatterDom,
  options: ScatterPlotOptions,
): ShowPopoverFn {
  const close = () => {
    dom.popover.style.display = 'none';
    dom.selectionDiv.style.display = 'none';
    hidePostHoverCard();
  };

  // Escape closes the list and only it. Caught on the way down (capture):
  // the dashboard's own Escape listens on the document and would close the
  // dashboard under it.
  dom.lifetime.listen(
    window,
    'keydown',
    e => {
      if (e.key !== 'Escape' || dom.popover.style.display === 'none') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    },
    {capture: true},
  );

  // Document-level mousedown handler to dismiss popover when clicking outside
  dom.lifetime.listen(document, 'mousedown', e => {
    if (
      dom.popover.style.display !== 'none' &&
      !dom.popover.contains(e.target as Node)
    ) {
      close();
    }
  });

  return (mx, my, items, dMin, dMax, sMin, sMax) => {
    const xLabel = `${localDateString(new Date(dMin))} – ${localDateString(new Date(dMax))}`;
    const sm1 = Math.floor(sMin);
    const sm2 = Math.ceil(sMax);
    const totalCount = items.length;
    const isTags = state.scale.mode === 'tags';
    let visibleLimit = 50;

    const renderItems = (start: number, limit: number) => {
      let chunkHtml = '';
      const slice = items.slice(start, start + limit);

      slice.forEach((it: ScatterDataPoint) => {
        const itDate = localDateString(new Date(it.d));
        const val = isTags ? it.t || 0 : it.s;
        // Deleted or banned posts show a gray dot regardless of rating
        const isRemoved = it.del === true || it.ban === true;
        const color = isRemoved
          ? '#9ca3af'
          : (RATING_COLORS[it.r as RatingKey] ?? '#ccc');

        const statusTitle =
          it.ban === true ? 'Banned' : it.del === true ? 'Deleted' : '';
        const titleAttr = statusTitle ? ` title="${statusTitle}"` : '';

        chunkHtml += `
         <div class="pop-item di-scatter-pop-item" data-id="${it.id}">
           <div${titleAttr} class="di-scatter-pop-dot" style="background: ${color};"></div>
           <span class="di-scatter-pop-id">#${it.id}</span>
           <span class="di-scatter-pop-date">${itDate}</span>
           <span class="di-scatter-pop-val">${val}</span>
         </div>
       `;
      });
      return chunkHtml;
    };

    const headerHtml = `
     <div class="di-scatter-pop-head">
       <div class="di-scatter-pop-head-col">
          <span class="di-scatter-pop-range">${xLabel}</span>
          <span class="di-scatter-pop-sub">${isTags ? 'Tag Count' : 'Score'}: ${sm1} – ${sm2}</span>
       </div>
       <div class="di-scatter-pop-head-side">
         <span id="pop-count-label" class="di-scatter-pop-count">${Math.min(visibleLimit, totalCount)} / ${uploadsText(totalCount)}</span>
         <button id="scatter-pop-close" class="di-scatter-pop-close" aria-label="Close" style="background:none;">&times;</button>
       </div>
     </div>
     <div id="pop-list-container" class="di-scatter-pop-list">
       ${renderItems(0, visibleLimit)}
     </div>
     <div id="pop-load-more" class="di-scatter-pop-more" style="display: ${totalCount > visibleLimit ? 'block' : 'none'};">
        <button id="btn-load-more" class="di-scatter-pop-more-btn" style="background: var(--di-bg-tertiary, #f0f0f0);">Load More (+50)</button>
     </div>
   `;

    dom.popover.innerHTML = headerHtml;

    const attachEvents = (parent: Element | null) => {
      if (!parent) return;
      parent.querySelectorAll('.pop-item').forEach(el => {
        const htmlEl = el as HTMLElement;
        htmlEl.onmouseover = () =>
          (htmlEl.style.backgroundColor = 'var(--di-bg-tertiary, #f0f0f0)');
        htmlEl.onmouseout = () =>
          (htmlEl.style.backgroundColor = 'transparent');
        htmlEl.onclick = () =>
          window.open(`/posts/${htmlEl.dataset.id}`, '_blank');
        // Hover preview card (debounced + cached, desktop only).
        // Position the card next to the popover, not the small list item,
        // so it doesn't overlap the list.
        if (options.fetchPostDetails) {
          const postId = parseInt(htmlEl.dataset.id ?? '0');
          if (postId)
            attachPostHoverCard(
              htmlEl,
              postId,
              options.fetchPostDetails,
              dom.popover,
            );
        }
      });
    };

    attachEvents(dom.popover.querySelector('#pop-list-container'));

    const closeBtn = dom.popover.querySelector(
      '#scatter-pop-close',
    ) as HTMLElement;
    if (closeBtn) {
      closeBtn.onclick = e => {
        e.stopPropagation();
        close();
      };
    }

    const loadMoreContainer = dom.popover.querySelector(
      '#pop-load-more',
    ) as HTMLElement;
    const loadMoreBtn = dom.popover.querySelector(
      '#btn-load-more',
    ) as HTMLElement;
    const listContainer = dom.popover.querySelector(
      '#pop-list-container',
    ) as HTMLElement;
    const popCountLabel = dom.popover.querySelector(
      '#pop-count-label',
    ) as HTMLElement;

    if (loadMoreBtn) {
      loadMoreBtn.onclick = () => {
        const start = visibleLimit;
        visibleLimit += 50;
        const newHtml = renderItems(start, 50);

        listContainer.insertAdjacentHTML('beforeend', newHtml);
        attachEvents(listContainer);

        popCountLabel.textContent = `${Math.min(visibleLimit, totalCount)} / ${uploadsText(totalCount)}`;

        if (visibleLimit >= totalCount) {
          loadMoreContainer.style.display = 'none';
        }
      };
    }

    // Sync dashboard theme from the scatter's ancestor container
    const themedAncestor = dom.wrapper.closest('[data-di-theme]');
    if (themedAncestor?.getAttribute('data-di-theme') === 'dark') {
      dom.popover.setAttribute('data-di-theme', 'dark');
    } else {
      dom.popover.removeAttribute('data-di-theme');
    }

    dom.popover.style.display = 'flex';
    const pH = dom.popover.offsetHeight || 300;

    let posX = mx + 15;
    let posY = my + 15;

    if (posX + 320 > window.innerWidth) posX = window.innerWidth - 320 - 10;
    if (posX < 10) posX = 10;

    if (posY + pH > window.innerHeight) posY = window.innerHeight - pH - 10;
    if (posY < 10) posY = 10;

    dom.popover.style.left = posX + 'px';
    dom.popover.style.top = posY + 'px';
  };
}
