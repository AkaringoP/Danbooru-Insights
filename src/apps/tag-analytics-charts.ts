import * as d3 from 'd3';
import {createLogger} from '../core/logger';
import {isAnonymousViewer} from '../core/search-terms';
import {
  bodyOffset,
  calcTooltipPositionByPointer,
  createBodyTooltip,
} from '../ui/popover-utils';
import {fadeIn, motionMs} from '../ui/motion';
import {
  createTwoStepTap,
  isTouchDevice,
  tapAgainHint,
  type TwoStepTapController,
} from '../ui/two-step-tap';
import {milestoneLabel} from '../core/milestone-steps';
import {accountDayOf} from '../core/monthly-report';
import {
  characterLabel,
  counted,
  escapeHtml,
  getLevelClass,
  getBestThumbnailUrl,
  tenthsPercent,
} from '../utils';
import {el} from '../ui/dom';
import {THUMB_FALLBACK_CLASS, installThumbFallback} from '../ui/thumb-fallback';

import {
  commentaryCountQueries,
  lockedCountKeys,
  translationCountQueries,
} from './tag-analytics-data';

import {RATING_COLORS, RATING_LABELS} from './user-widgets/shared/ratings';
import {STATUS_COLORS} from '../core/status-colors';
import {
  renderTagHistoryChart,
  type TagHistoryChart,
  type TagHistoryView,
} from './tag-history-chart';

const log = createLogger('TagAnalyticsCharts');
import type {
  D3Any,
  TagAnalyticsMeta,
  MilestoneEntry,
  HistoryEntry,
  RankingSlot,
  UserRanking,
} from '../types';

/** Slice keys double as the search suffix their click opens. */
const COMMENTARY_UNTAGGED = 'has:commentary -commentary -commentary_request';
const TRANSLATION_UNTAGGED =
  '*_text -english_text -translation_request -translated';

/** Legend tooltip of a slice whose count could not be had. */
export const UNKNOWN_COUNT_TITLE =
  'Unknown: Danbooru did not return this count.';
/** Legend tooltip of a slice the viewer's search tag limit keeps from being counted. */
const LOCKED_COUNT_TITLE =
  'Locked: this count needs a 3-tag search, over your search tag limit. ' +
  'Log in to see it.';
/** Legend tooltip of a count estimated from `/related_tag.json`. */
const ESTIMATED_COUNT_TITLE = "Estimated from Danbooru's sample of the tag.";
/** In place of a pie whose every slice is locked. */
const LOCKED_PIE_MESSAGE =
  '🔒 Locked: these counts need 3-tag searches, over your search tag ' +
  'limit. Log in to see them.';

const SLICE_NAMES: Record<string, Record<string, string>> = {
  rating: RATING_LABELS,
  commentary: {
    commentary: 'Commentary',
    commentary_request: 'Requested',
    [COMMENTARY_UNTAGGED]: 'Untagged',
  },
  translation: {
    translated: 'Translated',
    translation_request: 'Requested',
    [TRANSLATION_UNTAGGED]: 'Untagged',
  },
};

/**
 * Which slices of the commentary / translation pie each key of
 * `commentaryCounts` / `translationCounts` feeds.
 */
const SLICES_BY_COUNT: Record<string, Record<string, string[]>> = {
  commentary: {
    total: [COMMENTARY_UNTAGGED],
    translated: ['commentary', COMMENTARY_UNTAGGED],
    requested: ['commentary_request', COMMENTARY_UNTAGGED],
  },
  translation: {
    translated: ['translated'],
    requested: ['translation_request'],
    untagged: [TRANSLATION_UNTAGGED],
  },
};

/** One slice of a tag-page pie, before it is drawn. */
export interface PieSlice {
  key: string;
  name: string;
  /** `null`: the count could not be had: listed, not drawn. */
  count: number | null;
  /** The viewer's search tag limit kept the count from being asked. */
  locked: boolean;
}

const countOrNull = (v: number | null | undefined): number | null =>
  typeof v === 'number' && !Number.isNaN(v) ? v : null;

/** The counts a pie draws, by slice key; null when the report has none. */
function pieCounts(
  type: string,
  tagData: TagAnalyticsMeta,
): Record<string, number | null | undefined> | null {
  if (type === 'status') return tagData.statusCounts;
  if (type === 'rating') return tagData.ratingCounts;
  if (type === 'copyright') return tagData.copyrightCounts ?? null;
  if (type === 'character') return tagData.characterCounts ?? null;
  if (type === 'commentary') {
    const c = tagData.commentaryCounts ?? {};
    const total = countOrNull(c.total);
    const translated = countOrNull(c.translated);
    const requested = countOrNull(c.requested);
    const untagged =
      total === null || translated === null || requested === null
        ? null
        : Math.max(0, total - translated - requested);
    return {
      commentary: translated,
      commentary_request: requested,
      [COMMENTARY_UNTAGGED]: untagged,
    };
  }
  if (type === 'translation') {
    // Keys mirror the search the click opens (as the user side's
    // `untagged_translation`), so the click handler passes them through.
    const tr = tagData.translationCounts ?? {};
    return {
      translated: tr.translated,
      translation_request: tr.requested,
      [TRANSLATION_UNTAGGED]: tr.untagged,
    };
  }
  return null;
}

/** The search a slice opens (Others has none). */
function sliceQuery(type: string, tagName: string, key: string): string {
  const term = type === 'status' || type === 'rating' ? `${type}:${key}` : key;
  return `${tagName} ${term}`;
}

/**
 * Whether a pie's counts are still `/related_tag.json`'s estimates: the
 * Copyright and Character pies until their tab was opened and every count
 * came back (`relatedCountsExact`).
 */
function isEstimatedPie(type: string, tagData: TagAnalyticsMeta): boolean {
  if (type !== 'copyright' && type !== 'character') return false;
  return !tagData.relatedCountsExact?.[type];
}

/** Slices of the commentary or translation pie the viewer cannot count. */
function lockedSlices(type: string, tagName: string): Set<string> {
  const feeds = SLICES_BY_COUNT[type];
  if (!feeds) return new Set();
  const queries =
    type === 'commentary'
      ? commentaryCountQueries(tagName)
      : translationCountQueries(tagName);
  return new Set([...lockedCountKeys(queries)].flatMap(k => feeds[k] ?? []));
}

function sliceName(type: string, key: string): string {
  if (key === 'others') return 'Others';
  if (type === 'status') return key.charAt(0).toUpperCase() + key.slice(1);
  const names = SLICE_NAMES[type];
  if (names) return names[key] ?? key;
  if (type === 'character') return characterLabel(key);
  return key.replace(/_/g, ' ');
}

/**
 * The slices of a tag-page pie: known counts above 0 by size, then the
 * unknown ones (listed with "—", or "🔒" when the viewer's tag limit
 * kept them from being asked, and drawn with no share), then "others".
 * Null when the report has no counts for this pie.
 */
export function buildPieSlices(
  type: string,
  tagData: TagAnalyticsMeta,
): PieSlice[] | null {
  const counts = pieCounts(type, tagData);
  if (!counts) return null;
  const locked = lockedSlices(type, tagData.name);
  const rank = (s: PieSlice) =>
    s.key === 'others' ? 2 : s.count === null ? 1 : 0;
  return Object.entries(counts)
    .map(([key, raw]): PieSlice => {
      const count = countOrNull(raw);
      return {
        key,
        name: sliceName(type, key),
        count,
        locked: count === null && locked.has(key),
      };
    })
    .filter(s => s.count === null || s.count > 0)
    .sort((a, b) => rank(a) - rank(b) || (b.count ?? 0) - (a.count ?? 0));
}

/** In place of a report ranking a logged-out viewer did not get. */
const RANKING_FAILED_ANONYMOUS =
  "🔒 Danbooru's rankings need a login. Log in to see this one.";
/** In place of a report ranking a logged-in viewer did not get. */
const RANKING_FAILED =
  'Danbooru could not return this ranking. It is fetched again on the ' +
  'next analysis.';

/** In place of the First 100 rankings when the first posts did not come. */
const FIRST_POSTS_FAILED =
  'Danbooru did not return the first posts. They are fetched again on ' +
  'the next analysis.';

/** Why a ranking has no list: its report failed, or the first posts did. */
export type RankingFailure = 'report' | 'posts';

/**
 * Why the `role` ranking for `period` has nothing to show, or null when it
 * came. The First 100 lists are counted from the tag's first posts: every
 * post has an uploader, so no uploader there on a tag that has posts means
 * the posts did not come, for the approvers' list too.
 */
export function rankingFailed(
  tagData: TagAnalyticsMeta,
  role: 'uploader' | 'approver',
  period: 'All' | 'Year' | 'First',
): RankingFailure | null {
  if (period === 'First') {
    const firstUploaders = tagData.rankings?.uploader?.first100;
    return tagData.post_count > 0 && !firstUploaders?.length ? 'posts' : null;
  }
  const slot: RankingSlot = `${role}${period}`;
  return tagData.rankingsFailed?.includes(slot) ? 'report' : null;
}

/** The sentence in place of a ranking's list. */
function emptyRankingText(failed: RankingFailure | null): string {
  if (failed === 'posts') return FIRST_POSTS_FAILED;
  if (failed === 'report') {
    return isAnonymousViewer() ? RANKING_FAILED_ANONYMOUS : RANKING_FAILED;
  }
  return 'No Data';
}

/**
 * What the legend writes of a slice, and says when hovered: its share, or
 * its count when another's is unknown, since the whole is unknown then.
 */
function sliceValue(
  slice: PieSlice,
  total: number | null,
  estimated: boolean,
): {text: string; title: string} {
  if (slice.count === null) {
    return slice.locked
      ? {text: '🔒', title: LOCKED_COUNT_TITLE}
      : {text: '—', title: UNKNOWN_COUNT_TITLE};
  }
  const about = estimated ? '≈' : '';
  const posts = `${about}${counted(slice.count, 'post')}`;
  return {
    text:
      about +
      (total
        ? tenthsPercent(slice.count / total)
        : slice.count.toLocaleString()),
    title: estimated ? `${posts}. ${ESTIMATED_COUNT_TITLE}` : posts,
  };
}

/** The pie's legend, three cells a slice: swatch, name and share. */
function pieLegend(
  slices: PieSlice[],
  opts: {
    color: (key: string) => string;
    estimated: boolean;
    href: (key: string) => string;
    /** Ties a drawn slice's name and share to it. */
    bind: (key: string, name: HTMLElement, share: HTMLElement) => void;
  },
): HTMLElement[] {
  const total = slices.some(s => s.count === null)
    ? null
    : slices.reduce((sum, s) => sum + (s.count ?? 0), 0);
  return slices.flatMap(s => {
    const swatch = el('i', 'di-tag-pie-swatch');
    swatch.style.backgroundColor = opts.color(s.key);

    const name = el('a', 'di-tag-pie-name', s.name);
    if (s.key !== 'others') {
      name.href = opts.href(s.key);
      name.target = '_blank';
      name.classList.add('di-hover-text-primary');
    }

    const {text, title} = sliceValue(s, total, opts.estimated);
    const share = el('b', 'di-tag-pie-share', text);
    share.title = title;
    // A drawn slice's tooltip has the whole name.
    if (s.count === null) name.title = s.name;
    else opts.bind(s.key, name, share);
    return [swatch, name, share];
  });
}

/** The colours of a pie's slices: a kind's own, or one a tag in turn. */
function pieColors(type: string): (key: string) => string {
  const fixed: Record<string, Record<string, string>> = {
    status: STATUS_COLORS,
    rating: RATING_COLORS,
    commentary: {
      commentary: '#007bff',
      commentary_request: '#ffc107',
      [COMMENTARY_UNTAGGED]: '#6c757d',
    },
    translation: {
      translated: '#28a745',
      translation_request: '#ffc107',
      [TRANSLATION_UNTAGGED]: '#6c757d',
    },
  };
  const own = fixed[type];
  if (own) return key => own[key] ?? '#999';
  const inTurn = d3.scaleOrdinal(d3.schemeCategory10);
  return key => (key === 'others' ? '#888' : inTurn(key));
}

/** Puts the tooltip beside a pointer, moved in where the window would cut it. */
function placeTooltip(
  tooltip: HTMLElement,
  pointer: {pageX: number; pageY: number},
): void {
  // The page does not scroll under a dashboard: the window's coordinates
  // are the page's, and the body's offset is added to what comes out.
  const {top, left} = calcTooltipPositionByPointer(
    pointer,
    tooltip.offsetWidth,
    tooltip.offsetHeight,
  );
  tooltip.style.left = `${left + bodyOffset().left}px`;
  tooltip.style.top = `${top + bodyOffset().top}px`;
}

/** What a pie with nothing to draw shows instead. */
function emptyPieMessage(type: string, slices: PieSlice[]): string {
  if (slices.some(s => s.locked)) return LOCKED_PIE_MESSAGE;
  if (slices.length > 0) return `Could not load the ${type} counts.`;
  return `No ${type} data available.`;
}

/**
 * Chart renderer for TagAnalyticsApp.
 * Handles D3 chart rendering, milestone gallery, and ranking tables.
 */
export class TagAnalyticsChartRenderer {
  currentData: HistoryEntry[] | null;
  currentMilestones: MilestoneEntry[] | undefined;
  historyChart: TagHistoryChart | null;
  /** The history chart's switches, kept while the dashboard is redrawn. */
  private readonly historyView: TagHistoryView = {total: true};
  resizeObserver: ResizeObserver | null;
  resizeTimeout: ReturnType<typeof setTimeout> | null;
  isMilestoneExpanded: boolean;
  /** The pie's taps on a touch screen; null with a mouse. */
  private pieTap: TwoStepTapController<string> | null = null;

  constructor() {
    this.currentData = null;
    this.currentMilestones = undefined;
    this.historyChart = null;
    this.resizeObserver = null;
    this.resizeTimeout = null;
    this.isMilestoneExpanded = false;
  }

  /**
   * Disconnects resize observer, clears timeout and takes the history
   * chart's tooltip and listeners down.
   * Called when the modal is closed.
   */
  cleanup(): void {
    this.historyChart?.destroy();
    this.historyChart = null;
    this.pieTap?.destroy();
    this.pieTap = null;
    if (this.resizeTimeout) {
      clearTimeout(this.resizeTimeout);
      this.resizeTimeout = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
  }

  /**
   * Renders a D3.js pie chart for the specified data type.
   * Handles data preparation, SVG rendering, tooltips, legend generation, and click interactions.
   *
   * @param {string} type - The type of data to render ('status', 'rating', 'copyright', 'character', 'commentary').
   * @param {Object} tagData - The full tag data object containing counts and other metadata.
   */
  renderPieChart(type: string, tagData: TagAnalyticsMeta): void {
    const container = document.getElementById('status-pie-chart');
    const legendContainer = document.getElementById('status-pie-legend');
    const loading = document.getElementById('status-pie-loading');
    const wrapper = document.getElementById('status-pie-chart-wrapper');

    if (!container || !tagData) return;

    const slices = buildPieSlices(type, tagData);
    if (!slices) return;
    // Only known counts are drawn; unknown ones are listed.
    const data = slices.filter(
      (s): s is PieSlice & {count: number} => s.count !== null,
    );

    if (data.length === 0) {
      if (loading) {
        loading.style.display = 'block';
        loading.textContent = emptyPieMessage(type, slices);
      }
      if (wrapper) wrapper.style.opacity = '0';
      return;
    }

    if (loading) loading.style.display = 'none';
    if (wrapper) wrapper.style.opacity = '1';

    const width = 120;
    const height = 120;
    const radius = Math.min(width, height) / 2 - 8; // Reduced for hover space

    const estimated = isEstimatedPie(type, tagData);

    const getColor = pieColors(type);

    const pie = (d3.pie() as D3Any).value((d: D3Any) => d.count).sort(null);
    const arc = (d3.arc() as D3Any)
      .innerRadius(radius * 0.4)
      .outerRadius(radius);
    const arcHover = (d3.arc() as D3Any)
      .innerRadius(radius * 0.4)
      .outerRadius(radius * 1.1);

    // Select existing SVG or create new one
    let svg: D3Any = d3.select(container).select('svg');
    let g: D3Any;

    if (svg.empty()) {
      svg = d3
        .select(container)
        .append('svg')
        .attr('width', width)
        .attr('height', height);
      g = svg
        .append('g')
        .attr('transform', `translate(${width / 2},${height / 2})`);
    } else {
      g = svg.select('g');
    }

    // Tooltip (Global)
    const tooltip = d3
      .select(createBodyTooltip('tag-pie-tooltip'))
      .style('background', 'rgba(30, 30, 30, 0.9)')
      .style('color', '#fff')
      .style('padding', '5px 10px')
      .style('border-radius', '4px')
      .style('font-size', '11px')
      .style('box-shadow', '0 2px 5px var(--di-shadow, rgba(0,0,0,0.2))');

    const totalValue = d3.sum(data, (d: D3Any) => d.count);
    const openSlice = (key: string) => {
      window.open(
        `/posts?tags=${encodeURIComponent(sliceQuery(type, tagData.name, key))}`,
        '_blank',
      );
    };
    const arcs = pie(data);

    // JOIN

    const path = g.selectAll('path').data(arcs, (d: D3Any) => d.data.key); // Use key for stable updates

    // EXIT
    path
      .exit()
      .transition()
      .duration(motionMs(500))
      .attrTween('d', (d: D3Any) => {
        const start = d.startAngle;
        const end = d.endAngle;
        const i = d3.interpolate(start, end);
        return (t: number) => {
          // Create a temp object for arc, do NOT modify d in place
          return arc({...d, startAngle: i(t)}) || '';
        };
      })
      .remove();

    // UPDATE
    path
      .transition()
      .duration(motionMs(500))
      .attrTween('d', function (this: D3Any, d: D3Any) {
        const prev = this._current || {startAngle: 0, endAngle: 0, padAngle: 0};
        const i = d3.interpolate(prev, d);
        return (t: number) => {
          const val = i(t);
          this._current = val;
          return arc(val) || '';
        };
      })
      .attr('fill', (d: D3Any) => getColor(d.data.key));

    // ENTER
    path
      .enter()
      .append('path')
      .attr('fill', (d: D3Any) => getColor(d.data.key))
      .attr('stroke', '#fff')
      .style('stroke-width', '1px')
      .style('opacity', 0.8)
      .style('cursor', 'pointer')
      .transition()
      .duration(motionMs(500))
      .attrTween('d', function (this: D3Any, d: D3Any) {
        const i = d3.interpolate({startAngle: 0, endAngle: 0, padAngle: 0}, d);
        return (t: number) => {
          const val = i(t);
          this._current = val;
          return arc(val) || '';
        };
      });

    // A slice's resting shape and look.
    const rest = (paths: D3Any) =>
      paths
        .transition()
        .duration(motionMs(200))
        .attr('d', arc)
        .style('opacity', 0.8);
    const show = (t: D3Any) => t.style('opacity', 1);
    const hide = () => {
      tooltip.interrupt().style('opacity', 0);
      rest(g.selectAll('path'));
    };
    // A tapped slice keeps its tooltip whatever the emulated mouse does.
    const held = () => (this.pieTap?.active ?? null) !== null;

    let pointer = {pageX: 0, pageY: 0};
    const place = () => placeTooltip(tooltip.node()!, pointer);
    const follow = (event: MouseEvent) => {
      pointer = {pageX: event.clientX, pageY: event.clientY};
      place();
    };
    const point = (slice: D3Any, event: MouseEvent) => {
      if (held()) rest(g.selectAll('path'));
      slice
        .transition()
        .duration(motionMs(200))
        .attr('d', arcHover)
        .style('opacity', 1);
      const {name, count} = slice.datum().data;
      const percent = Math.round((count / totalValue) * 100);
      show(tooltip.transition().duration(motionMs(200)));
      tooltip.html(
        `<strong>${escapeHtml(name)}</strong>: ${estimated ? '≈' : ''}${count.toLocaleString()} (${percent}%)`,
      );
      follow(event);
    };
    const leave = (slice: D3Any) => {
      if (held()) return;
      rest(slice);
      tooltip.transition().duration(motionMs(200)).style('opacity', 0);
    };
    const press = (key: string) => {
      if (key === 'others') {
        // Nothing to open; its tooltip takes the tapped slice's place.
        this.pieTap?.reset();
        if (this.pieTap) show(tooltip.interrupt());
        return;
      }
      if (this.pieTap) this.pieTap.tap(key);
      else openSlice(key);
    };

    // RE-ATTACH EVENTS (Merge Enter + Update)
    g.selectAll('path')
      .on('mouseover', function (this: D3Any, event: MouseEvent) {
        point(d3.select(this), event);
      })
      .on('mousemove', follow)
      .on('mouseout', function (this: D3Any) {
        leave(d3.select(this));
      })
      .on('click', (_event: MouseEvent, d: D3Any) => press(d.data.key));
    this.bindPieTap([svg.node(), legendContainer], tooltip.node(), {
      open: openSlice,
      hide,
      place,
    });

    /** A legend row shows its slice as the slice itself does. */
    const bind = (key: string, name: HTMLElement, share: HTMLElement) => {
      const slice = g
        .selectAll('path')
        .filter((d: D3Any) => d.data.key === key);
      name.addEventListener('mouseover', e => point(slice, e));
      name.addEventListener('mousemove', follow);
      name.addEventListener('mouseout', () => leave(slice));
      if (!this.pieTap) return;
      for (const cell of [name, share]) {
        cell.addEventListener('click', e => {
          e.preventDefault();
          point(slice, e);
          press(key);
        });
      }
    };

    legendContainer?.replaceChildren(
      ...pieLegend(slices, {
        color: getColor,
        estimated,
        bind,
        href: key =>
          `/posts?tags=${encodeURIComponent(sliceQuery(type, tagData.name, key))}`,
      }),
    );
  }

  /**
   * On a touch screen the first tap on a slice or its legend row shows its
   * tooltip, a second one on it, or on the tooltip, opens its search, and a
   * tap elsewhere closes it.
   */
  private bindPieTap(
    pie: (Element | null)[],
    tooltip: HTMLElement | null,
    slices: {
      open: (key: string) => void;
      hide: () => void;
      place: () => void;
    },
  ): void {
    this.pieTap?.destroy();
    this.pieTap = null;
    if (!tooltip) return;
    tooltip.classList.remove('di-tag-pie-tappable');
    tooltip.onclick = null;
    if (!isTouchDevice()) return;
    const close = () => {
      slices.hide();
      tooltip.classList.remove('di-tag-pie-tappable');
    };
    this.pieTap = createTwoStepTap<string>({
      insideElements: () => [...pie, tooltip],
      onFirstTap: () => {
        tooltip.append(tapAgainHint());
        tooltip.classList.add('di-tag-pie-tappable');
        slices.place();
      },
      onSecondTap: key => {
        slices.open(key);
        close();
      },
      onReset: close,
      resetOnScroll: true,
    });
    tooltip.onclick = () => this.pieTap?.navigateActive();
  }

  /**
   * Renders the milestones grid.
   * @param {!Array<{milestone: number, post: ?Object}>} milestonePosts The list of milestone data.
   * @param {function(): void} onNsfwUpdate Callback to apply NSFW visibility after rendering.
   */
  renderMilestones(
    milestonePosts: MilestoneEntry[],
    onNsfwUpdate: () => void,
    nextMilestone?: {totalPosts: number; nextTarget: number},
  ): void {
    const grid = document.querySelector(
      '#tag-analytics-milestones .milestones-grid',
    );
    const toggleBtn = document.getElementById('tag-milestones-toggle');
    const loading = document.querySelector('#milestones-loading');
    if (loading) (loading as HTMLElement).style.display = 'none';
    if (!grid) return;

    installThumbFallback(grid as HTMLElement);
    grid.innerHTML = '';

    if (milestonePosts.length === 0) {
      grid.innerHTML =
        '<div style="color:var(--di-text-muted, #888); grid-column:1/-1; text-align:center;">No milestones found.</div>';
      if (toggleBtn) toggleBtn.style.display = 'none';
      return;
    }

    // Show toggle if many items
    if (toggleBtn && milestonePosts.length > 6) {
      toggleBtn.style.display = 'block';
      toggleBtn.textContent = this.isMilestoneExpanded
        ? 'Show less'
        : 'Show more';
      (grid as HTMLElement).style.maxHeight = this.isMilestoneExpanded
        ? '2000px'
        : '120px';

      toggleBtn.onclick = () => {
        this.isMilestoneExpanded = !this.isMilestoneExpanded;
        (grid as HTMLElement).style.maxHeight = this.isMilestoneExpanded
          ? '2000px'
          : '120px';
        toggleBtn.textContent = this.isMilestoneExpanded
          ? 'Show less'
          : 'Show more';
      };
    } else if (toggleBtn) {
      toggleBtn.style.display = 'none';
      (grid as HTMLElement).style.maxHeight = 'none';
    }

    milestonePosts.forEach(item => {
      const m = item.milestone;
      const p = item.post;

      const label = milestoneLabel(m);
      const dateStr = accountDayOf(p.created_at) ?? '';
      const thumbUrl = getBestThumbnailUrl(p);
      const uploaderName = p.uploader_name || `User ${p.uploader_id}`;

      const card = document.createElement('div');
      card.className = 'di-milestone-card di-nsfw-monitor';
      card.setAttribute('data-rating', p.rating);
      card.classList.add('di-hover-translate-up');

      card.innerHTML = `
            <div style="font-size: 0.8em; color: var(--di-text-muted, #888); letter-spacing: 0.3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">#${p.id}</div>
            <a href="/posts/${p.id}" target="_blank" class="di-milestone-link" style="font-weight: bold; font-size: 1.1em; color: var(--di-link, #007bff); text-decoration: none; display: block; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${label}</a>
            <div style="font-size: 0.8em; color: var(--di-text-secondary, #666); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${dateStr}</div>
            <div style="font-size: 0.75em; color: var(--di-text-muted, #888); margin-top: 4px; line-height: 1.2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                <a href="/users/${p.uploader_id}" target="_blank" class="${getLevelClass(p.uploader_level ?? null)}" style="text-decoration: none;" title="${escapeHtml(uploaderName)}">${escapeHtml(uploaderName)}</a>
            </div>
            <a href="/posts/${p.id}" target="_blank" style="position: absolute; top: 10px; right: 10px; width: 60px; height: 60px; border-radius: 4px; overflow: hidden; background: var(--di-bg-tertiary, #f0f0f0); display: block;">
                <img src="${thumbUrl}" class="${THUMB_FALLBACK_CLASS}" style="width: 100%; height: 100%; object-fit: cover;">
            </a>
        `;

      const link = card.querySelector('.di-milestone-link');
      if (link) link.classList.add('di-hover-underline');

      grid.appendChild(card);
    });

    // Append the "next milestone" placeholder card (always last in the grid).
    //
    // Progress calculation uses **option A**: lastReached = the milestone
    // value of the last entry in the fetched `milestonePosts` array. This
    // is the simplest and matches what the user sees in the grid.
    //
    // **Option C** (alternative, not used): compute lastReached as "the
    // milestone immediately before next in the theoretical sequence" via a
    // pure helper. The two options produce identical results in every
    // realistic case: they only diverge in pathological cases where a
    // milestone post failed to fetch. Switch to option C only if we ever
    // decouple the progress card from the fetched post list.
    if (nextMilestone && nextMilestone.nextTarget > nextMilestone.totalPosts) {
      const total = nextMilestone.totalPosts;
      const next = nextMilestone.nextTarget;
      const remaining = next - total;
      const lastReached =
        milestonePosts.length > 0
          ? milestonePosts[milestonePosts.length - 1].milestone
          : 0;
      const span = next - lastReached;
      const progressPct =
        span > 0
          ? Math.max(0, Math.min(100, ((total - lastReached) / span) * 100))
          : 0;

      const nextLabel = milestoneLabel(next);

      const nextCard = document.createElement('div');
      nextCard.className = 'di-tag-next-milestone';
      nextCard.innerHTML = `
        <div>
          <div style="font-size: 0.7em; color: var(--di-text-muted, #888); letter-spacing: 0.3px; text-transform: uppercase;">Next</div>
          <div style="font-weight: bold; font-size: 1.1em; color: var(--di-text-secondary, #57606a); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${nextLabel}</div>
          <div style="font-size: 0.8em; color: var(--di-chart-axis-secondary, #666); margin-top: 4px;">${remaining.toLocaleString()} remaining</div>
        </div>
        <div style="margin-top: 6px;">
          <div style="height: 6px; background: var(--di-border, #e1e4e8); border-radius: 3px; overflow: hidden;">
            <div style="width: ${progressPct.toFixed(1)}%; height: 100%; background: var(--di-link, #007bff);"></div>
          </div>
          <div style="font-size: 0.7em; color: var(--di-text-muted, #888); margin-top: 3px; text-align: right;">${progressPct.toFixed(0)}%</div>
        </div>
      `;
      grid.appendChild(nextCard);
    }

    // Apply NSFW Settings
    onNsfwUpdate();
  }

  /**
   * Draws the Post History chart: the monthly bars with the running total
   * over them (`tag-history-chart.ts`), redrawn when the dashboard's width
   * changes.
   * @param {!Array<{date: string, count: number, cumulative: number}>} data The history data.
   * @param {string} tagName The tag name used for search URL construction.
   * @param {!Array<Object>=} milestones Optional pre-calculated milestones for display.
   */
  renderHistoryCharts(
    data: HistoryEntry[],
    tagName: string,
    milestones?: MilestoneEntry[],
  ): void {
    this.currentMilestones = milestones;
    this.currentData = data.map(d => ({...d}));
    const draw = () => {
      const host = document.getElementById('history-chart-monthly');
      if (!host || !this.currentData) return;
      this.historyChart?.destroy();
      this.historyChart = renderTagHistoryChart(
        host,
        this.currentData,
        tagName,
        this.currentMilestones,
        this.historyView,
      );
      document
        .getElementById('di-history-key')
        ?.replaceChildren(this.historyChart.key);
    };
    draw();

    // Responsive Resize Handling
    if (!this.resizeObserver) {
      const modalContent = document.querySelector(
        '#tag-analytics-content',
      )?.parentElement;
      if (modalContent) {
        this.resizeObserver = new ResizeObserver(() => {
          if (this.resizeTimeout) clearTimeout(this.resizeTimeout);
          this.resizeTimeout = setTimeout(draw, 100);
        });
        this.resizeObserver.observe(modalContent);
      }
    }
  }

  renderRankingColumn(
    title: string,
    data: UserRanking[],
    role: string,
    tagName: string,
    userNames: Record<
      string,
      {name: string; level: string; id?: number | string}
    >,
    limitId: string | number | null = null,
    failed: RankingFailure | null = null,
  ): string {
    if (!data || data.length === 0) {
      // A list Danbooru did not return is not "nobody".
      const empty = emptyRankingText(failed);
      return `
          <div class="di-card-sm">
              <h4 class="di-card-label">${title}</h4>
              <div class="di-ranking-empty" style="text-align: center; color: var(--di-text-faint, #999); font-size: 0.8em; padding: 20px 8px;">${empty}</div>
          </div>`;
    }

    const maxCount = Math.max(...data.map((u: UserRanking) => u.count || 0));

    const list = data
      .slice(0, 10)
      .map((u: UserRanking, i: number) => {
        let nameHtml = 'Unknown';
        const name = u.name || `user_${u.id} `;
        // Normalize name: replace spaces with underscores for search query
        const normalizedName = name.replace(/ /g, '_');

        // Level Lookup: Check object first, then instance cache (ID -> Object), then instance cache (Name -> Object)
        const userCached = userNames[String(u.id)] || userNames[name];
        const level =
          u.level ||
          (userCached && typeof userCached === 'object'
            ? userCached.level
            : null);
        const userClass = getLevelClass(level);

        let query = '';
        if (role && tagName) {
          // user:name+tag or approver:name+tag
          // "uploader" -> "user", "approver" -> "approver"
          const queryRole = role === 'uploader' ? 'user' : role;
          query = `${queryRole}:${normalizedName} ${tagName} `;
          if (limitId) {
            query += `id:..${limitId} `;
          }
        }

        const safeName = escapeHtml(name);
        if (query) {
          nameHtml = `<a href="/posts?tags=${encodeURIComponent(query)}" target="_blank" class="di-ranking-username ${userClass}" style="text-decoration: none;">${safeName}</a>`;
        } else if (u.id) {
          // Fallback
          nameHtml = `<a href="/users/${u.id}" target="_blank" class="di-ranking-username ${userClass}" style="text-decoration: none;">${safeName}</a>`;
        } else {
          nameHtml = `<span class="di-ranking-username ${userClass}" style="cursor: default;">${safeName}</span>`;
        }

        const count = u.count || 0;
        const percentage = maxCount > 0 ? (count / maxCount) * 100 : 0;

        return `
          <div style="display: flex; justify-content: space-between; font-size: 0.85em; padding: 3px 5px; border-bottom: 1px solid var(--di-border-light, #f5f5f5); background: linear-gradient(90deg, var(--di-ranking-row-fill, rgba(0,0,0,0.06)) ${percentage}%, transparent ${percentage}%);">
              <span class="di-ranking-name" title="${safeName}">${i + 1}. ${nameHtml}</span>
              <span style="color: var(--di-chart-axis-secondary, #666); font-weight: bold;">${count.toLocaleString()}</span>
          </div>`;
      })
      .join('');

    return `
      <div class="di-card-sm">
          <h4 class="di-card-label">${title}</h4>
          <div>${list}</div>
      </div>`;
  }

  updateRankingTabs(
    role: string,
    tagData: TagAnalyticsMeta,
    userNames: Record<
      string,
      {name: string; level: string; id?: number | string}
    >,
  ): void {
    const container = document.getElementById('ranking-container');
    const rankRole = role as 'uploader' | 'approver';
    if (!container || !tagData.rankings || !tagData.rankings[rankRole]) return;

    const rData = tagData.rankings[rankRole];
    log.debug('updateRankingTabs', {hundredthPost: tagData.hundredthPost});
    const limitId = tagData.hundredthPost ? tagData.hundredthPost.id : null;

    container.innerHTML = `
          ${this.renderRankingColumn('All-time', rData.allTime, role, tagData.name, userNames, null, rankingFailed(tagData, rankRole, 'All'))}
          ${this.renderRankingColumn('Last 12 months', rData.year, role, tagData.name, userNames, null, rankingFailed(tagData, rankRole, 'Year'))}
          ${this.renderRankingColumn('First 100 posts', rData.first100, role, tagData.name, userNames, limitId, rankingFailed(tagData, rankRole, 'First'))}
`;
    fadeIn(container);
  }
}
