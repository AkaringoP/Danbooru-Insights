import {loadFailedView} from './load-failed';
import * as d3 from 'd3';
import {createLogger} from '../core/logger';
import {bodyOffset, createBodyTooltip} from './popover-utils';
import {characterLabel, escapeHtml} from '../utils';
import type {D3Any, TagCloudItem} from '../types';
import {
  isTouchDevice,
  createTwoStepTap,
  tapAgainHint,
  type TwoStepTapController,
} from './two-step-tap';

const log = createLogger('TagCloud');

/** Category configuration for a tag cloud tab. */
interface TagCloudCategory {
  /** Danbooru category ID (0=General, 1=Artist, 3=Copyright, 4=Character). */
  id: number;
  /** Display label for the tab button. */
  label: string;
  /** CSS color for the tag text. */
  color: string;
}

/** Options for rendering the tag cloud widget. */
export interface TagCloudOptions {
  /** Pre-fetched data for the initial tab (General). */
  /** The first category's tags; null when they could not be loaded. */
  initialData: TagCloudItem[] | null;
  /** Callback to fetch data for a given category ID. */
  fetchData: (categoryId: number) => Promise<TagCloudItem[]>;
  /** Normalized username for building search URLs. */
  userName: string;
  /** Available category tabs. */
  categories: TagCloudCategory[];
}

/** Danbooru's number for character tags, whose names take capitals. */
const CHARACTER_CATEGORY = 4;
const CLOUD_HEIGHT = 320;
const TOP_WEIGHT_PERCENTILE = 0.2;
/** Longest stretch of word placing at a time. */
const LAYOUT_SLICE_MS = 16;
const TRANSITION_MS = 350;

/**
 * Computes font sizes for tag cloud items using log-scale relative mapping.
 */
export function computeFontSizes(
  items: TagCloudItem[],
  minFont = 11,
  maxFont = 38,
): {
  text: string;
  tagName: string;
  frequency: number;
  count: number;
  size: number;
  bold: boolean;
}[] {
  if (items.length === 0) return [];

  const freqs = items.map(d => d.frequency);
  const minFreq = Math.min(...freqs);
  const maxFreq = Math.max(...freqs);
  const logMin = Math.log(minFreq);
  const logMax = Math.log(maxFreq);
  const logRange = logMax - logMin;
  const boldThreshold = Math.ceil(items.length * TOP_WEIGHT_PERCENTILE);

  return items.map((item, i) => ({
    text: item.name,
    tagName: item.tagName,
    frequency: item.frequency,
    count: item.count,
    size:
      logRange > 0
        ? minFont +
          ((Math.log(item.frequency) - logMin) / logRange) * (maxFont - minFont)
        : (minFont + maxFont) / 2,
    bold: i < boldThreshold,
  }));
}

const uploads = (n: number): string => (n === 1 ? 'upload' : 'uploads');

/** A word's tooltip: the tag, its share and its uploads. */
function wordTooltipHtml(d: D3Any): string {
  return `<strong>${escapeHtml(d.text)}</strong> — ${(d.frequency * 100).toFixed(1)}% · ${d.count.toLocaleString()} ${uploads(d.count)}`;
}

/** What a screen reader says for a word: the tooltip's text. */
function wordLabel(d: D3Any): string {
  return `${d.text}, ${(d.frequency * 100).toFixed(1)}%, ${d.count.toLocaleString()} ${uploads(d.count)}`;
}

/**
 * Moves the cloud's one Tab stop by an arrow key, Home or End: the words
 * in their order (the most used first), wrapping at either end.
 */
function moveWordFocus(
  words: SVGTextElement[],
  current: SVGTextElement,
  event: KeyboardEvent,
): void {
  const i = words.indexOf(current);
  const last = words.length - 1;
  const target: Record<string, number> = {
    ArrowRight: i === last ? 0 : i + 1,
    ArrowDown: i === last ? 0 : i + 1,
    ArrowLeft: i === 0 ? last : i - 1,
    ArrowUp: i === 0 ? last : i - 1,
    Home: 0,
    End: last,
  };
  const next = words[target[event.key] ?? -1];
  if (!next) return;
  event.preventDefault();
  current.setAttribute('tabindex', '-1');
  next.setAttribute('tabindex', '0');
  next.focus();
}

/**
 * Renders a tag cloud widget with category tabs and crossfade transitions.
 */
// T-26 baseline: 292 LOC. Tag layout + category tabs + tooltip + crossfade
// + per-tag click routing all live in the widget body. Decomposition
// candidate; parallel to other large widget functions. Not in Phase 5c
// scope.
// eslint-disable-next-line max-lines-per-function
export function renderTagCloudWidget(
  container: HTMLElement,
  options: TagCloudOptions,
): void {
  const {initialData, fetchData, userName, categories} = options;
  const isMobile = window.innerWidth <= 768;
  const MIN_FONT = isMobile ? 10 : 11;
  const MAX_FONT = isMobile ? 26 : 38;
  const isTouch = isTouchDevice();

  // Closure state
  const cloudData: Record<number, TagCloudItem[]> = {};
  const layoutCache: Record<number, D3Any[]> = {};
  let currentTab = categories[0]?.id ?? 0;

  // Seed initial data
  if (initialData) cloudData[currentTab] = initialData;

  // Build DOM structure
  container.classList.add('di-tag-cloud-card');

  const header = document.createElement('div');
  header.className = 'di-tag-cloud-header';

  const title = document.createElement('div');
  title.className = 'di-tag-cloud-title';
  title.textContent = '🏷️ Tag Cloud';

  const tabsDiv = document.createElement('div');
  tabsDiv.className = 'di-tag-cloud-tabs';

  for (const cat of categories) {
    const btn = document.createElement('button');
    btn.className = 'di-pie-tab';
    btn.dataset.catId = String(cat.id);
    btn.textContent = cat.label;
    if (cat.id === currentTab) btn.classList.add('active');
    btn.setAttribute('aria-pressed', String(cat.id === currentTab));
    tabsDiv.appendChild(btn);
  }

  header.appendChild(title);
  header.appendChild(tabsDiv);
  container.appendChild(header);

  // Cloud container: position relative so SVGs can stack for crossfade
  const cloudContainer = document.createElement('div');
  cloudContainer.className = 'di-tag-cloud-container di-tag-cloud-stage';
  cloudContainer.style.minHeight = `${CLOUD_HEIGHT}px`;
  container.appendChild(cloudContainer);

  // Mobile tap tooltip (created once; separate from desktop hover tooltip).
  // On touch, the tooltip itself is the navigation target — pointer-events
  // and cursor reflect that. Aligned with pie chart and CalHeatmap UX:
  // tag tap toggles tooltip, tooltip tap navigates.
  const cloudTooltip = createBodyTooltip('di-tag-cloud-mobile-tooltip');
  cloudTooltip.style.pointerEvents = isTouch ? 'auto' : 'none';
  cloudTooltip.style.cursor = isTouch ? 'pointer' : 'default';
  cloudTooltip.style.zIndex = '99999';

  // Desktop hover tooltip
  const tooltip = d3.select<HTMLDivElement, unknown>(
    createBodyTooltip('di-tag-cloud-tooltip'),
  );

  // Two-step tap controller for mobile. UX:
  //   - Tap a tag → 1st tap shows tooltip + highlight, 2nd tap opens its search.
  //   - Tap the tooltip itself → opens the search too.
  let tapController: TwoStepTapController<string> | null = null;
  if (isTouch) {
    const resetCloudVisuals = () => {
      cloudTooltip.style.opacity = '0';
      d3.select(cloudContainer)
        .selectAll<SVGTextElement, D3Any>('text')
        .style('opacity', 1)
        .style('font-size', d => `${d.size}px`);
    };
    tapController = createTwoStepTap<string>({
      insideElements: () => [cloudContainer.querySelector('svg'), cloudTooltip],
      onFirstTap: () => {
        // Visual updates handled inline in the click handler (needs d3 `this` context)
      },
      onSecondTap: tagName => {
        openTagSearch(tagName);
        resetCloudVisuals();
      },
      onReset: resetCloudVisuals,
      resetOnScroll: true,
      isEqual: (a, b) => a === b,
    });
    cloudTooltip.addEventListener('click', () => {
      tapController?.navigateActive();
    });
  }

  const openTagSearch = (tagName: string) => {
    const query = `user:${userName} ${tagName}`;
    window.open(`/posts?tags=${encodeURIComponent(query)}`, '_blank');
  };

  const getCurrentColor = (): string => {
    return categories.find(c => c.id === currentTab)?.color ?? '#0075f8';
  };

  /**
   * Creates an SVG with placed words and returns the wrapper div.
   */
  const createCloudSvg = (
    placedWords: D3Any[],
    width: number,
    color: string,
    startOpacity: string,
  ): HTMLDivElement => {
    const wrapper = document.createElement('div');
    wrapper.className = 'di-tag-cloud-layer';
    wrapper.style.cssText = `opacity:${startOpacity};transition:opacity ${TRANSITION_MS}ms ease;`;

    const svg = d3
      .select(wrapper)
      .append('svg')
      .attr('width', width)
      .attr('height', CLOUD_HEIGHT)
      .attr('class', 'di-tag-cloud-svg')
      .attr('role', 'group')
      .attr('aria-label', 'Tag cloud: the arrow keys move between tags');

    const g = svg
      .append('g')
      .attr('transform', `translate(${width / 2},${CLOUD_HEIGHT / 2})`);

    // The hover's highlight and tooltip, which a keyboard focus draws too.
    const highlight = (el: SVGTextElement, d: D3Any) => {
      g.selectAll('text').style('opacity', 0.25);
      d3.select(el)
        .style('opacity', 1)
        .style('font-size', `${d.size * 1.08}px`);
    };
    const unhighlight = (el: SVGTextElement, d: D3Any) => {
      g.selectAll('text').style('opacity', 1);
      d3.select(el).style('font-size', `${d.size}px`);
      tooltip.style('opacity', '0');
    };
    const showTooltip = (d: D3Any, left: number, top: number) => {
      tooltip
        .html(wordTooltipHtml(d))
        .style('left', `${left}px`)
        .style('top', `${top}px`)
        .style('opacity', '1');
    };
    // Set while a word holds a keyboard focus, so a blur after a tap
    // (touch) or a click leaves the touch tooltip's highlight alone.
    let keyFocused = false;

    const words = g
      .selectAll<SVGTextElement, D3Any>('text')
      .data(placedWords)
      .join('text')
      .attr(
        'class',
        isTouch
          ? 'di-tag-cloud-word di-tag-cloud-glyph di-tag-cloud-glyph--touch'
          : 'di-tag-cloud-word di-tag-cloud-glyph',
      )
      .style('font-size', (d: D3Any) => `${d.size}px`)
      .style('font-weight', (d: D3Any) => (d.bold ? '700' : '500'))
      .style('fill', color)
      .attr('text-anchor', 'middle')
      .attr(
        'transform',
        (d: D3Any) => `translate(${d.x},${d.y})rotate(${d.rotate || 0})`,
      )
      // One Tab stop for the cloud: the arrow keys move it between words.
      .attr('tabindex', (_d: D3Any, i: number) => (i === 0 ? 0 : -1))
      .attr('role', 'link')
      .attr('aria-label', (d: D3Any) => wordLabel(d))
      .text((d: D3Any) => d.text)
      // A click or a tap must not focus the word: Chrome draws a focus ring
      // on any focused SVG element, and the ring stayed after the click.
      // Only the keyboard moves the focus here.
      .on('mousedown', (event: MouseEvent) => event.preventDefault())
      .on(
        'mouseover',
        function (this: SVGTextElement, event: MouseEvent, d: D3Any) {
          if (isTouch) return;
          highlight(this, d);
          const at = bodyOffset();
          showTooltip(
            d,
            event.clientX + at.left + 15,
            event.clientY + at.top + 15,
          );
        },
      )
      .on('mousemove', (event: MouseEvent) => {
        if (isTouch) return;
        const at = bodyOffset();
        tooltip
          .style('left', `${event.clientX + at.left + 15}px`)
          .style('top', `${event.clientY + at.top + 15}px`);
      })
      .on(
        'mouseout',
        function (this: SVGTextElement, _event: MouseEvent, d: D3Any) {
          if (isTouch) return;
          unhighlight(this, d);
        },
      )
      .on(
        'focus',
        function (this: SVGTextElement, _event: FocusEvent, d: D3Any) {
          // A tap or a click focuses the word too; only a keyboard focus
          // draws the hover.
          if (!this.matches(':focus-visible')) return;
          keyFocused = true;
          highlight(this, d);
          const rect = this.getBoundingClientRect();
          const at = bodyOffset();
          showTooltip(d, rect.left + at.left, rect.bottom + at.top + 8);
        },
      )
      .on(
        'blur',
        function (this: SVGTextElement, _event: FocusEvent, d: D3Any) {
          if (!keyFocused) return;
          keyFocused = false;
          unhighlight(this, d);
        },
      )
      .on(
        'keydown',
        function (this: SVGTextElement, event: KeyboardEvent, d: D3Any) {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) openTagSearch(d.tagName);
            return;
          }
          moveWordFocus(words.nodes(), this, event);
        },
      )
      .on(
        'click',
        function (this: SVGTextElement, _event: MouseEvent, d: D3Any) {
          if (tapController) {
            const tagName = d.tagName as string;
            // 2nd tap on the same tag: its search opened (onSecondTap).
            if (tapController.tap(tagName)) return;
            // 1st tap or switch to a different tag → show tooltip + highlight.
            g.selectAll<SVGTextElement, D3Any>('text')
              .style('opacity', 0.2)
              .style('font-size', wd => `${wd.size}px`);
            d3.select(this)
              .style('opacity', 1)
              .style('font-size', `${d.size * 1.08}px`);
            cloudTooltip.innerHTML = wordTooltipHtml(d);
            cloudTooltip.append(tapAgainHint());
            cloudTooltip.style.opacity = '1';
            const rect = this.getBoundingClientRect();
            const at = bodyOffset();
            cloudTooltip.style.left = `${rect.left + at.left + rect.width / 2 - cloudTooltip.offsetWidth / 2}px`;
            cloudTooltip.style.top = `${rect.top + at.top - cloudTooltip.offsetHeight - 8}px`;
            return;
          }
          // Desktop: navigate directly
          openTagSearch(d.tagName);
        },
      );

    return wrapper;
  };

  /**
   * Crossfade transition: fade out old content, fade in new SVG simultaneously.
   */
  const crossfadeTo = (placedWords: D3Any[], width: number, color: string) => {
    const oldChildren = Array.from(cloudContainer.children) as HTMLElement[];

    const newWrapper = createCloudSvg(placedWords, width, color, '0');
    cloudContainer.appendChild(newWrapper);

    requestAnimationFrame(() => {
      for (const el of oldChildren) {
        el.style.transition = `opacity ${TRANSITION_MS}ms ease`;
        el.style.opacity = '0';
      }
      newWrapper.style.opacity = '1';

      setTimeout(() => {
        for (const el of oldChildren) {
          if (el.parentNode === cloudContainer) cloudContainer.removeChild(el);
        }
      }, TRANSITION_MS);
    });
  };

  let layoutRun: {start(): void; stop(): void} | null = null;

  /**
   * Ensures layout is computed and renders with the given transition mode.
   */
  const computeAndRender = (data: TagCloudItem[], crossfade: boolean) => {
    // A layout under way is for a tab no longer shown.
    layoutRun?.stop();
    layoutRun = null;
    if (data.length === 0) {
      cloudContainer.innerHTML =
        '<div class="di-tag-cloud-error di-tag-cloud-error--sm">No tags to show here</div>';
      return;
    }
    const width = Math.max(container.clientWidth - 30, 300);
    const color = getCurrentColor();

    // Use cached layout
    if (layoutCache[currentTab]) {
      if (crossfade) {
        crossfadeTo(layoutCache[currentTab], width, color);
      } else {
        cloudContainer.innerHTML = '';
        const wrapper = createCloudSvg(
          layoutCache[currentTab],
          width,
          color,
          '1',
        );
        cloudContainer.appendChild(wrapper);
      }
      return;
    }

    // Compute layout
    const words = computeFontSizes(data, MIN_FONT, MAX_FONT);
    // d3-cloud adds itself to `window.d3`, which in a sandbox
    // (page-context.ts) is not the d3 the script has.
    const cloud = ((d3 as D3Any).layout ?? (window as D3Any).d3?.layout)?.cloud;
    if (!cloud) {
      cloudContainer.innerHTML =
        '<div class="di-tag-cloud-error">d3-cloud library not loaded</div>';
      return;
    }

    const tab = currentTab;
    layoutRun = cloud()
      // Placing the words takes a phone 250 ms and more: in slices, so that
      // the page can scroll and answer between them.
      .timeInterval(LAYOUT_SLICE_MS)
      .size([width, CLOUD_HEIGHT])
      .words(
        words.map(w => ({
          ...w,
          text: tab === CHARACTER_CATEGORY ? characterLabel(w.text) : w.text,
        })),
      )
      .padding(4)
      .rotate(() => 0)
      .font('sans-serif')
      .fontSize((d: D3Any) => d.size)
      .on('end', (placedWords: D3Any[]) => {
        layoutCache[tab] = placedWords;
        // The first slice may end it before `layoutRun` is set.
        if (tab !== currentTab) return;
        if (crossfade) {
          crossfadeTo(placedWords, width, color);
        } else {
          cloudContainer.innerHTML = '';
          const wrapper = createCloudSvg(placedWords, width, color, '1');
          cloudContainer.appendChild(wrapper);
        }
      });
    layoutRun!.start();
  };

  /**
   * Loads data for a tab and renders.
   */
  const loadTab = async (categoryId: number, crossfade: boolean) => {
    if (cloudData[categoryId]) {
      computeAndRender(cloudData[categoryId], crossfade);
      return;
    }

    // Show loading with crossfade
    const oldChildren = Array.from(cloudContainer.children) as HTMLElement[];
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'di-tag-cloud-layer di-tag-cloud-layer--loading';
    loadingDiv.style.cssText = `opacity:0;transition:opacity ${TRANSITION_MS}ms ease;`;
    loadingDiv.innerHTML =
      '<span class="di-tag-cloud-loading-text">Loading...</span>';
    cloudContainer.appendChild(loadingDiv);

    requestAnimationFrame(() => {
      for (const el of oldChildren) {
        el.style.transition = `opacity ${TRANSITION_MS}ms ease`;
        el.style.opacity = '0';
      }
      loadingDiv.style.opacity = '1';
      setTimeout(() => {
        for (const el of oldChildren) {
          if (el.parentNode === cloudContainer) cloudContainer.removeChild(el);
        }
      }, TRANSITION_MS);
    });

    try {
      const data = await fetchData(categoryId);
      cloudData[categoryId] = data;
      if (currentTab === categoryId) {
        computeAndRender(data, true);
      }
    } catch (e) {
      log.debug('Tag cloud tab load failed', {error: e});
      if (currentTab === categoryId) {
        cloudContainer.replaceChildren(
          loadFailedView('these tags', () => void loadTab(categoryId, false)),
        );
      }
    }
  };

  // Tab click handler
  tabsDiv.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest(
      '.di-pie-tab',
    ) as HTMLElement | null;
    if (!btn || !btn.dataset.catId) return;

    const catId = parseInt(btn.dataset.catId);
    if (catId === currentTab) return;

    currentTab = catId;

    // Reset mobile tooltip state on tab switch
    if (tapController) tapController.reset();

    tabsDiv.querySelectorAll('.di-pie-tab').forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');

    void loadTab(catId, true);
  });

  // Initial render (no animation)
  void loadTab(currentTab, false);
}
