import * as d3 from 'd3';
import {createLogger} from '../../core/logger';
import {AnalyticsDataManager} from '../../core/analytics-data-manager';
import {bodyOffset, createBodyTooltip} from '../../ui/popover-utils';
import {motionMs} from '../../ui/motion';
import {
  cancelSubtagTooltipHide,
  hideSubtagTooltip,
  isSubtagTooltipVisible,
  showSubtagTooltip,
  type SubtagTooltipItem,
} from '../../ui/subtag-breakdown-tooltip';

const log = createLogger('UserAnalyticsCharts');
import {characterLabel, escapeHtml} from '../../utils';
import {
  buildSearchQuery,
  computePercentages,
  pickFittingPosition,
  safeColor,
  pictureUrl,
  safeThumbUrl,
} from './pie-helpers';
import type {D3Any, DistributionItem, TargetUser} from '../../types';
import {
  isTouchDevice,
  createTwoStepTap,
  tapAgainHint,
  TapTracker,
  type TwoStepTapController,
} from '../../ui/two-step-tap';
import type {PieDetails, PieSlice} from '../user-analytics-data';
import type {ChartContext} from './shared/chart-context';
import {RATING_COLORS, RATING_LABELS} from './shared/ratings';
import {STATUS_COLORS} from './shared/status-colors';
import {loadFailedView} from '../../ui/load-failed';

/**
 * Union type for pie chart tab data. The `status` and `rating` tabs return
 * different shapes from getStatusDistribution/getRatingDistribution —
 * those don't include `frequency`, `thumb`, or `isOther`. All other tabs
 * return full `DistributionItem`s.
 */
type PieTabItem =
  | DistributionItem
  | {
      name?: string;
      rating?: string;
      count: number;
      label?: string;
      isOther?: boolean;
      color?: string;
      frequency?: number;
      thumb?: string | null;
    };

// ============================================================
// PIE CHART WIDGET
// ============================================================

/**
 * SVG/wrapper size in px. Sized larger than the visible chart so arcHover
 * (1.2× outer radius) and the 3D rotateX(40deg) perspective have room to
 * extend without bleeding into the legend or the mobile sticky header.
 *
 * Visible chart diameter = PIE_RADIUS * 2 = 140 px (unchanged from before).
 * Hover headroom = PIE_SVG_SIZE / 2 - PIE_RADIUS * 1.2 = 110 - 84 = 26 px.
 */
const PIE_SVG_SIZE = 220;
const PIE_RADIUS = 70;

// ============================================================
// PIE WIDGET — MODULE-LEVEL CONSTANTS
// ============================================================

/** Default 16-color palette used when the source data does not provide a
 *  custom color (hair_color does; status uses STATUS_COLORS instead). */
const PIE_PALETTE = [
  '#e91e63',
  '#9c27b0',
  '#673ab7',
  '#3f51b5',
  '#2196f3',
  '#03a9f4',
  '#00bcd4',
  '#009688',
  '#4caf50',
  '#8bc34a',
  '#cddc39',
  '#ffeb3b',
  '#ffc107',
  '#ff9800',
  '#ff5722',
  '#795548',
];
/** The Status pie's colours, by status (`processSlices`). */
/** Per-tab legend header. Falls back to 'DIST.' for unknown tabs. */
const LEGEND_TITLES: Record<string, string> = {
  copyright: 'COPYRIGHTS',
  character: 'CHARACTERS',
  fav_copyright: 'FAVORITE COPYRIGHTS',
  artist: 'ARTISTS',
  source: 'SOURCES',
  status: 'STATUS',
  rating: 'RATINGS',
  hair_length: 'HAIR LENGTH',
  hair_color: 'HAIR COLOR',
  breasts: 'BREASTS',
  gender: 'GENDER',
  commentary: 'COMMENTARY',
  translation: 'TRANSLATION',
};
/**
 * The Source tab while the stored posts lack their sources: counted from
 * them only, it waits for a sync or the fields backfill to add them.
 */
const SOURCE_WAITING_MESSAGE =
  'Waiting for the stored posts to be updated with their sources.';
/** Under it when that update stopped short in this open. */
const SOURCE_UPDATE_FAILED_MESSAGE =
  'The update could not finish; it is tried again later.';
/** The stored posts' update as the Source tab's wait shows it. */
type SourcesUpdate = number | 'failed' | null;
/** What the pie widget's caller can tell it after it is drawn. */
export interface PieWidgetHandle {
  onNsfwChange: (enabled: boolean) => void;
  /** The update of the stored posts (the fields backfill) moved on. */
  onStoredPostsProgress: (current: number, total: number) => void;
  /** That update ended well: an empty Source tab is asked again. */
  onStoredPostsUpdated: () => void;
  /** That update stopped short: a waiting Source tab says so. */
  onStoredPostsFailed: () => void;
}

/**
 * The Source tab before the stored posts hold their sources, with the
 * update's progress while it runs (the tab is drawn again when it ends).
 */
function sourceWaitingHtml(update: SourcesUpdate): string {
  const text =
    update === null
      ? ''
      : update === 'failed'
        ? SOURCE_UPDATE_FAILED_MESSAGE
        : `Updating stored posts · ${Math.floor(update)}%`;
  const line = text ? `<div class="di-pie-message-progress">${text}</div>` : '';
  return `<div class="di-pie-message">${SOURCE_WAITING_MESSAGE}${line}</div>`;
}
/** Legend tooltip of a slice whose count could not be had (`unknown`). */
const UNKNOWN_COUNT_TITLE =
  'Unknown: Danbooru did not return this count. The search may be over ' +
  "your account's tag limit.";
/** Legend tooltip of a slice estimated from the sample (`estimated`). */
const ESTIMATED_COUNT_TITLE =
  "Estimated from a sample: Danbooru's exact count is not back yet, or was " +
  'not returned and is asked again on a later open.';
/** Legend tooltip of a slice not counted for the viewer's tag limit (T-408). */
const LOCKED_COUNT_TITLE =
  'Locked: this count needs more search tags than your account allows ' +
  '(2 when logged out). Log in to see it.';
/** Custom categorical order for the hair_length tab (count-based sort would
 *  reorder buckets in non-intuitive ways). */
const HAIR_LENGTH_ORDER = [
  'Bald',
  'Very Short Hair',
  'Short Hair',
  'Medium Hair',
  'Long Hair',
  'Very Long Hair',
  'Absurdly Long Hair',
];

// ============================================================
// PIE WIDGET — FILE-PRIVATE HELPERS
// ============================================================

/**
 * Normalize a count-only distribution into the {frequency, value, label,
 * details} shape used by the four "ratio" tabs (breasts, gender,
 * commentary, translation). Pure — produces a new array.
 */
function preprocessFrequencyTab(data: PieTabItem[]): PieTabItem[] {
  const total = data.reduce((acc: number, c: PieTabItem) => acc + c.count, 0);
  return data.map((d: PieTabItem) => ({
    ...d,
    frequency: total > 0 ? d.count / total : 0,
    value: total > 0 ? d.count / total : 0,
    label: d.name,
    details: {...d, thumb: null},
  }));
}

/** A slice's name as read: a character's with capitals. */
function sliceLabel(name: string, tab: string): string {
  return tab === 'character' ? characterLabel(name) : name.replace(/_/g, ' ');
}

/**
 * Map a per-tab PieTabItem[] to the unified PieSlice[] shape consumed by
 * D3 (value+label+color+details). Centralizes the per-tab branching:
 * rating/status get hardcoded color+label tables, hair_color respects the
 * upstream-supplied color, everything else falls back to PIE_PALETTE.
 * Pure.
 */
export function processSlices(
  data: PieTabItem[],
  currentPieTab: string,
): PieSlice[] {
  // T-26 baseline: arrow complexity 22. Tab-specific normalization (status
  // colors, rating labels, hair_color passthrough, tag fallbacks). Pure
  // mapping; refactor would be splitting per tab — over-abstraction risk.
  // eslint-disable-next-line complexity
  return data.map((d: PieTabItem, i: number) => {
    // Widen to a single shape — the union members from PieTabItem all
    // expose these fields optionally, but the type system doesn't narrow
    // them per-tab here.
    const item = d as {
      name?: string;
      rating?: string;
      label?: string;
      tagName?: string;
      originalTag?: string;
      isOther?: boolean;
      color?: string;
      frequency?: number;
      thumb?: string | null;
      thumbPost?: number;
      thumbTerms?: string;
      count: number;
      unknown?: boolean;
      locked?: boolean;
      estimated?: boolean;
    };

    const tagDetails = (): PieDetails => ({
      kind: 'tag',
      tagName: item.tagName,
      originalTag: item.originalTag,
      isOther: item.isOther,
      count: item.count,
      unknown: item.unknown,
      locked: item.locked,
      estimated: item.estimated,
      thumb: item.thumb,
      thumbPost: item.thumbPost,
      thumbTerms: item.thumbTerms,
      color: item.color,
      frequency: item.frequency,
      name: item.name,
      // Carry sub-tag breakdown when present (Copy / Char tabs).
      // PieTabItem is a union — DistributionItem carries subTags, plain
      // tab item does not. Cast through DistributionItem since both
      // optional fields resolve to the same type at runtime.
      subTags: (item as DistributionItem).subTags,
    });

    if (
      [
        'rating',
        'status',
        'breasts',
        'hair_length',
        'hair_color',
        'gender',
        'commentary',
        'translation',
      ].includes(currentPieTab)
    ) {
      let details: PieDetails;
      if (currentPieTab === 'rating') {
        details = {
          kind: 'rating',
          rating: (item.rating ?? '') as 'g' | 's' | 'q' | 'e' | '',
          count: item.count,
          label: item.label,
          thumb: item.thumb,
        };
      } else if (currentPieTab === 'status') {
        details = {
          kind: 'status',
          name: item.name ?? '',
          count: item.count,
          label: item.label,
          thumb: item.thumb,
        };
      } else {
        details = tagDetails();
      }
      return {
        value: item.count,
        label:
          currentPieTab === 'rating'
            ? RATING_LABELS[item.rating as keyof typeof RATING_LABELS] ||
              item.rating ||
              ''
            : item.label || item.name || '',
        color:
          currentPieTab === 'rating'
            ? RATING_COLORS[item.rating as keyof typeof RATING_COLORS] || '#999'
            : currentPieTab === 'hair_color' && item.color
              ? item.color
              : item.color ||
                (currentPieTab === 'status' && item.name
                  ? STATUS_COLORS[item.name.toLowerCase()]
                  : '') ||
                (item.isOther
                  ? '#bdbdbd'
                  : PIE_PALETTE[i % PIE_PALETTE.length]),
        details,
      };
    } else {
      let sliceColor = item.isOther
        ? '#bdbdbd'
        : PIE_PALETTE[i % PIE_PALETTE.length];
      if (currentPieTab === 'hair_color' && item.color) {
        sliceColor = item.color;
      }
      // Char/Copy/Fav slice area + percentage now ride on the accurate
      // /counts/posts.json value, matching every other pie tab. The legacy
      // frequency-based slice was inconsistent with the count number shown
      // in the legend tooltip (sensei: count 1,353 but slice % computed
      // from a different sample-estimated frequency).
      return {
        value: item.count ?? 0,
        label: sliceLabel(item.name ?? '', currentPieTab),
        color: sliceColor,
        details: tagDetails(),
      };
    }
  });
}

/**
 * Toggle the chart wrapper's drop shadow. Used by sub-chart mode to hide
 * the dark disk while displaying a partial-coverage sub-breakdown (the
 * shadow bleeds through the gaps and around the edges of small slices,
 * making them read as black-tinted). No-op on Firefox builds where
 * `buildChartScaffolding` skips the shadow entirely.
 */
function setShadowVisibility(chartWrapper: HTMLElement, visible: boolean) {
  const shadow = chartWrapper.querySelector<HTMLElement>('.di-pie-shadow');
  if (shadow) shadow.style.opacity = visible ? '1' : '0';
}

/**
 * Build the slice list for the "sub-chart" view that replaces the pie
 * temporarily when a Copy/Char legend row is hovered. Pulls the
 * parent's pre-computed `subTags` (see attachSubTagBreakdowns) and
 * merges two Others sources into one row:
 *   1. applySubTagBreakdown's 95%-bucket Others (sub-sum tail)
 *   2. post-coverage Others = max(0, parent.count − Σ sub.count) — the
 *      "parent only" posts. Zero when overlap inflates the sub sum past
 *      the parent count (same post holds two sibling subs).
 *
 * When the parent has no sub data: `parentColor` provided → single
 * full-circle slice for the parent itself (lets any legend row drill in);
 * `parentColor` omitted → returns `[]`. `tab` says how the names are written.
 */
export function buildSubChartSlices(
  parent: DistributionItem,
  parentColor?: string,
  tab = '',
): PieSlice[] {
  const allSubs = parent.subTags ?? [];
  const displaySubs = allSubs.filter(s => !s.isOther);
  // Fallback to single-parent slice when there are no displayable subs
  // — covers both "no subTags at all" and "only the applySubTagBreakdown
  // Others bucket survives" (showing just an Others slice would be
  // meaningless, the parent itself is more useful).
  if (displaySubs.length === 0) {
    if (!parentColor) return [];
    const parentLabel = sliceLabel(parent.name || parent.tagName || '', tab);
    return [
      {
        value: Math.max(1, parent.count ?? 0),
        label: parentLabel,
        color: parentColor,
        details: {
          kind: 'tag',
          tagName: parent.tagName,
          name: parentLabel,
          count: parent.count ?? 0,
          isOther: false,
          thumb: null,
        },
      },
    ];
  }

  const applyOthers = allSubs.filter(s => s.isOther);
  const subSum = displaySubs.reduce((acc, s) => acc + s.count, 0);
  const applyOthersCount = applyOthers.reduce((acc, s) => acc + s.count, 0);
  const parentCount = parent.count ?? 0;
  const postCoverageOthers = Math.max(
    0,
    parentCount - subSum - applyOthersCount,
  );
  const totalOthers = applyOthersCount + postCoverageOthers;

  const slices: PieSlice[] = displaySubs.map((s, i) => ({
    value: s.count,
    label: sliceLabel(s.tagName, tab),
    color: PIE_PALETTE[i % PIE_PALETTE.length],
    details: {
      kind: 'tag',
      tagName: s.tagName,
      name: sliceLabel(s.tagName, tab),
      count: s.count,
      isOther: false,
      thumb: null,
    },
  }));

  if (totalOthers > 0) {
    slices.push({
      value: totalOthers,
      label: 'Others',
      color: '#bdbdbd',
      details: {
        kind: 'tag',
        name: 'Others',
        count: totalOthers,
        isOther: true,
        thumb: null,
      },
    });
  }

  return slices;
}

/**
 * Convert sub-chart PieSlices into the SubtagTooltipItem rows the
 * tooltip renders. Share is computed against the **parent's** count
 * (not the sub-sum) so the tooltip and chart agree on every percentage:
 * a parent like `ninjago` with one sub `dragons rising` (30 out of 212)
 * shows "14% / 30" in both places, plus an "Others 86% / 182" row that
 * matches the chart's grey slice.
 *
 * Falls back to sub-sum-base if parentCount is 0 — defensive only;
 * buildSubChartSlices already guards against that case by returning [].
 */
export function subSlicesToTooltipItems(
  slices: PieSlice[],
  parentCount: number,
  queryPrefix: string,
): SubtagTooltipItem[] {
  const base =
    parentCount > 0 ? parentCount : slices.reduce((acc, s) => acc + s.value, 0);
  // Others is non-clickable: the slice bundles both post-coverage Others
  // (parent only) and the applySubTagBreakdown long tail (subs trimmed
  // by the 95% threshold). No single Danbooru query covers both without
  // enumerating every displayed sub as `-` exclusions, which bloats the
  // URL past readability — so we ship no link rather than a partial one.
  return slices.map(s => {
    const details = s.details as {tagName?: string; isOther?: boolean};
    const isOther = !!details.isOther;
    const tagName = isOther ? 'Others' : (details.tagName ?? '');
    return {
      tagName,
      displayName: s.label,
      count: s.value,
      share: base > 0 ? s.value / base : 0,
      href: isOther
        ? ''
        : `/posts?tags=${encodeURIComponent(`${queryPrefix} ${tagName}`)}`,
      isOther,
    };
  });
}

/**
 * A legend row's share and its count's tooltip: "🔒" for a locked slice,
 * "—" for an unknown one, "≈" before an estimated one's.
 */
function legendCount(
  details: PieDetails,
  share: string,
): {pct: string; countTitle: string} {
  const tag = details.kind === 'tag' ? details : null;
  if (tag?.unknown && tag.locked) {
    return {pct: '🔒', countTitle: LOCKED_COUNT_TITLE};
  }
  if (tag?.unknown) return {pct: '—', countTitle: UNKNOWN_COUNT_TITLE};
  const count = details.count ? details.count.toLocaleString() : '';
  if (tag?.estimated) {
    return {
      pct: `≈${share}`,
      countTitle: `≈${count}. ${ESTIMATED_COUNT_TITLE}`,
    };
  }
  return {pct: share, countTitle: escapeHtml(count)};
}

/**
 * Build the tooltip body HTML for a single pie slice (thumb + label +
 * count/freq lines). Shared by the desktop mouseover handler and the
 * mobile touch handler so they stay in sync byte-for-byte.
 */
function buildSliceTooltipHtml(args: {
  details: PieDetails;
  color: string;
  label: string;
  currentPieTab: string;
  percentage: string;
}): string {
  const {details, color, label, currentPieTab, percentage} = args;
  const safeThumb = safeThumbUrl(details.thumb);
  const thumbHtml = safeThumb
    ? `
        <div class="di-pie-tip-thumb">
          <img src="${escapeHtml(safeThumb)}" class="di-pie-tip-img">
        </div>`
    : '';
  const sliceColor = safeColor(color);
  const safeLabel = escapeHtml(label);
  const isOtherSlice = details.kind === 'tag' && !!details.isOther;
  const approx = details.kind === 'tag' && details.estimated ? '≈' : '';

  if (currentPieTab === 'rating') {
    return `
          <div class="di-pie-tip-row">
            ${thumbHtml}
            <div>
              <div class="di-pie-tip-label" style="color: ${sliceColor};">${safeLabel}</div>
              <div class="di-pie-tip-line">Count: <strong class="di-pie-tip-value">${details.count.toLocaleString()}</strong></div>
              <div class="di-pie-tip-line">Ratio: <strong class="di-pie-tip-value">${percentage}</strong></div>
            </div>
          </div>
        `;
  }
  return `
          <div class="di-pie-tip-row">
            ${thumbHtml}
            <div class="di-pie-tip-text--narrow">
              <div class="di-pie-tip-label di-pie-tip-label--wrap" style="color: ${sliceColor};">${safeLabel}</div>
              <div class="di-pie-tip-line">Freq: <strong class="di-pie-tip-value">${approx}${percentage}</strong></div>
              ${!isOtherSlice ? `<div class="di-pie-tip-line">Posts: <strong class="di-pie-tip-value">${details.count ? approx + details.count.toLocaleString() : '?'}</strong></div>` : ''}
            </div>
          </div>
        `;
}

/**
 * One-time creation of the chart wrapper (sized for arcHover headroom +
 * 3D rotateX perspective), inner SVG/g, the 3D shadow overlay, and the
 * scrollable legend container with inline scrollbar styling. Returns the
 * chart wrapper so the caller can grab the d3 selection from it.
 *
 * Firefox is special-cased — it breaks SVG pointer events under
 * transform-style:preserve-3d, so we fall back to a flat hover scale.
 */
function buildChartScaffolding(
  pieContent: HTMLElement,
  isFirefox: boolean,
): HTMLElement {
  pieContent.innerHTML = '';

  const chartWrapper = document.createElement('div');
  chartWrapper.className = 'pie-chart-wrapper di-pie-chart';
  // Drawn for the eye: every slice a click opens is a link in the legend
  // beside it (the same search, pie-helpers.ts), which is the keyboard's
  // and the screen reader's way in.
  chartWrapper.setAttribute('aria-hidden', 'true');
  // Wrapper is sized larger than the visible chart (140px diameter at
  // radius 70) to give arcHover (1.2× scale) and the 3D rotateX(40deg)
  // perspective room to extend without bleeding into the legend or the
  // mobile sticky-header. See PIE_SVG_SIZE / PIE_RADIUS above.
  chartWrapper.style.width = `${PIE_SVG_SIZE}px`;
  chartWrapper.style.height = `${PIE_SVG_SIZE}px`;

  if (!isFirefox) {
    // 3D tilt effect (Chrome/Safari/Edge only — Firefox breaks SVG pointer events)
    chartWrapper.classList.add('di-pie-chart--3d');
    chartWrapper.style.transform = 'rotateX(40deg) rotateY(0deg)';
    chartWrapper.style.transition =
      'transform 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)';

    const shadow = document.createElement('div');
    // class hook for sub-mode hide (Fix I) — the shadow sits behind the
    // svg at translateZ(-10px) + blur(5px), so for sub-charts whose
    // slices don't cover the full disk (ninjago: 1 sub + Others; honkai:
    // 3 sub + tiny Others) the dark disk bleeds through the gaps and
    // around the edges, making the slice colors read as "black-ish". We
    // toggle it off during sub-chart mode and back on when exiting.
    shadow.className = 'di-pie-shadow';
    shadow.style.transform = 'translate(-50%, -50%) translateZ(-10px)';
    chartWrapper.appendChild(shadow);

    chartWrapper.addEventListener('mouseenter', () => {
      chartWrapper.style.transform = 'rotateX(0deg) scale(1.1)';
      shadow.style.transform =
        'translate(-50%, -50%) translateZ(-30px) scale(0.9)';
      shadow.style.opacity = '0.5';
    });
    chartWrapper.addEventListener('mouseleave', () => {
      chartWrapper.style.transform = 'rotateX(40deg)';
      shadow.style.transform = 'translate(-50%, -50%) translateZ(-10px)';
      shadow.style.opacity = '1';
    });
  } else {
    // Firefox: simple hover scale (no 3D)
    chartWrapper.style.transition = 'transform 0.3s ease';
    chartWrapper.addEventListener('mouseenter', () => {
      chartWrapper.style.transform = 'scale(1.05)';
    });
    chartWrapper.addEventListener('mouseleave', () => {
      chartWrapper.style.transform = 'none';
    });
  }

  pieContent.appendChild(chartWrapper);

  d3.select(chartWrapper)
    .append('svg')
    .attr('width', PIE_SVG_SIZE)
    .attr('height', PIE_SVG_SIZE)
    .attr('class', 'di-pie-svg')
    .append('g')
    .attr('transform', `translate(${PIE_SVG_SIZE / 2},${PIE_SVG_SIZE / 2})`);

  const legendDiv = document.createElement('div');
  legendDiv.className = 'danbooru-grass-legend-scroll di-pie-legend';

  const scrollbarStyle = document.createElement('style');
  scrollbarStyle.innerHTML = `
          .danbooru-grass-legend-scroll::-webkit-scrollbar { width: 6px; }
          .danbooru-grass-legend-scroll::-webkit-scrollbar-track { background: #f1f1f1; border-radius: 3px; }
          .danbooru-grass-legend-scroll::-webkit-scrollbar-thumb { background: #c1c1c1; border-radius: 3px; }
          .danbooru-grass-legend-scroll::-webkit-scrollbar-thumb:hover { background: #a8a8a8; }
       `;
  legendDiv.appendChild(scrollbarStyle);
  pieContent.appendChild(legendDiv);

  return chartWrapper;
}

/**
 * Bind the desktop D3 path join (enter/update with arc transition) and
 * the mouseover/mousemove/mouseout/click handlers driving the hover
 * tooltip. Touch devices are filtered out at the start of each handler
 * because browsers synthesize mouseover/move/out after a touchend and
 * those would clobber the touch-relative placement done by
 * bindTouchPieInteractions.
 */
function bindDesktopPieInteractions(args: {
  svg: D3Any;
  validData: PieSlice[];
  pie: D3Any;
  arc: D3Any;
  arcHover: D3Any;
  tooltip: D3Any;
  isTouch: boolean;
  currentPieTab: string;
  pctFor: (label: string) => string;
  handlePieClick: (d: d3.PieArcDatum<PieSlice>) => void;
}): void {
  const {
    svg,
    validData,
    pie,
    arc,
    arcHover,
    tooltip,
    isTouch,
    currentPieTab,
    pctFor,
    handlePieClick,
  } = args;
  svg
    .selectAll('path')
    .data(pie(validData), (d: D3Any) => d.data.label)
    .join(
      (enter: D3Any) =>
        enter
          .append('path')
          .attr('class', 'danbooru-grass-pie-path di-pie-slice')
          .attr('d', arc)
          .attr('fill', (d: D3Any) => d.data.color)
          .style('opacity', '0.9'),
      // No fill transition on update — a previous 500ms tween interpolated
      // through dark midpoints during sub-mode re-binds (e.g. blue → red
      // through near-black), making fast hover changes flash black.
      // opacity + filter are also reset because the shared 'Others' path
      // can carry stale inline values from an in-flight
      // subRowHighlight transition or a slice's own hover (whose
      // mouseout never clears `filter: drop-shadow(...)`) — without
      // resetting, the path renders dimmed or with a stale halo through
      // the fade-in of a main-pie return.
      (update: D3Any) =>
        update
          .attr('class', 'danbooru-grass-pie-path di-pie-slice')
          .attr('d', arc)
          .attr('fill', (d: D3Any) => d.data.color)
          .style('opacity', '0.9')
          .style('filter', null),
      // Explicit exit (matches default but documents the contract):
      // sub-mode rebinds the entire slice set per hover, so any path
      // whose label isn't in the new data MUST go away — otherwise the
      // svg accumulates ghost paths visible as faint slices behind the
      // active ones.
      (exit: D3Any) => exit.remove(),
    )
    .attr('stroke', 'var(--di-chart-bg, #fff)')
    .on(
      'mouseover',
      function (
        this: SVGPathElement,
        event: MouseEvent,
        d: d3.PieArcDatum<PieSlice>,
      ) {
        // Touch devices fire synthetic mouseover/mousemove/mouseout AFTER
        // touchend at the touch position. Without this guard, the synthetic
        // mouseover would overwrite handleSliceTouch's far-side tooltip
        // placement with a touch-relative one — re-introducing the right-edge
        // clipping the touch path was specifically built to avoid.
        if (isTouch) return;
        d3.select(this)
          .transition()
          .duration(motionMs(200))
          .attr(
            'd',
            (td: unknown) => arcHover(td as d3.PieArcDatum<PieSlice>) ?? '',
          )
          .style('opacity', '1')
          .style('filter', 'drop-shadow(0px 0px 8px rgba(255,255,255,0.4))');

        const html = buildSliceTooltipHtml({
          details: d.data.details,
          color: d.data.color,
          label: d.data.label,
          currentPieTab,
          percentage: pctFor(d.data.label),
        });

        // Position before opacity — otherwise the tooltip flashes at the
        // previous tap's coordinates for one paint frame (offsetWidth read
        // by other code paths forces an intermediate render at the stale
        // position). Including the cursor position here also covers the
        // gap before the first mousemove event.
        tooltip
          .html(html)
          .style('left', event.clientX + bodyOffset().left + 15 + 'px')
          .style('top', event.clientY + bodyOffset().top + 15 + 'px')
          .style('opacity', 1);
      },
    )
    .on('mousemove', (event: MouseEvent) => {
      if (isTouch) return;
      tooltip
        .style('left', event.clientX + bodyOffset().left + 15 + 'px')
        .style('top', event.clientY + bodyOffset().top + 15 + 'px');
    })
    .on('mouseout', function (this: SVGPathElement) {
      if (isTouch) return;
      d3.select(this)
        .transition()
        .duration(motionMs(200))
        .attr('d', (td: unknown) => arc(td as d3.PieArcDatum<PieSlice>) ?? '')
        .style('opacity', '0.9')
        .style('filter', 'none');
      tooltip.style('opacity', 0);
    })
    .on('click', (_event: MouseEvent, d: d3.PieArcDatum<PieSlice>) => {
      if (isTouch) return;
      handlePieClick(d);
    });
}

/** What a tap on a slice's tooltip opens, as its last line. */
function sliceTapHint(pictured: boolean): HTMLElement {
  const hint = tapAgainHint();
  if (pictured) {
    hint.textContent = 'Tap to search, or the picture for its post';
  }
  return hint;
}

/**
 * Wire up the touch-only interaction model: tap slice → preview
 * (highlight + tooltip), tap it again (or the tooltip) → navigate; a tap on
 * the tooltip's picture opens the post it is of. Uses createTwoStepTap +
 * TapTracker so synthetic click after touchend doesn't double-fire, and
 * captures the slice datum at touchstart (elementFromPoint is unreliable
 * on the 3D-rotated SVG and was silently no-op-ing many taps before
 * datum capture was added).
 */
function bindTouchPieInteractions(args: {
  container: HTMLElement;
  chartWrapper: HTMLElement;
  svg: D3Any;
  arc: D3Any;
  arcHover: D3Any;
  tooltip: D3Any;
  currentPieTab: string;
  pctFor: (label: string) => string;
  handlePieClick: (d: d3.PieArcDatum<PieSlice>) => void;
  /** Whether a slice has a search of its own (Others has none). */
  canOpen: (d: d3.PieArcDatum<PieSlice>) => boolean;
  /** The address of the post its tooltip pictures, if any. */
  pictureUrlOf: (d: d3.PieArcDatum<PieSlice>) => string | null;
  hideTooltip: () => void;
}): void {
  const {
    container,
    chartWrapper,
    svg,
    arc,
    arcHover,
    tooltip,
    currentPieTab,
    pctFor,
    handlePieClick,
    canOpen,
    pictureUrlOf,
    hideTooltip,
  } = args;

  // Reset all slices to normal appearance
  const resetSlices = () => {
    svg
      .selectAll('path.danbooru-grass-pie-path')
      .transition()
      .duration(motionMs(200))
      .attr('d', (td: unknown) => arc(td as d3.PieArcDatum<PieSlice>) ?? '')
      .style('opacity', '0.9')
      .style('filter', 'none');
  };

  // Mobile interaction model: tap slice → preview (highlight + tooltip),
  // tap the same slice again, or the tooltip → navigate.
  const pieTap: TwoStepTapController<d3.PieArcDatum<PieSlice>> =
    createTwoStepTap({
      insideElements: () => [
        tooltip.node() as Element | null,
        svg.node() as Element | null,
      ],
      onFirstTap: () => {
        // Visual updates handled in handleSliceTouch (needs touch coordinates)
      },
      onSecondTap: datum => {
        handlePieClick(datum);
        hideTooltip();
        // Same fix the tag-cloud widget needed: navigation opens the
        // post search in a new tab, so when the user comes back via
        // browser-back the SVG state is exactly what we left it as.
        // Without resetSlices() the highlighted slice stays in its
        // arcHover shape and the tap tracker has no datum, so no tap
        // will dismiss it — the chart appears frozen until a different
        // slice is touched.
        resetSlices();
      },
      onReset: () => {
        hideTooltip();
        resetSlices();
      },
      resetOnScroll: true,
      isEqual: (a, b) => a.data.label === b.data.label,
    });

  // Helper to handle a completed tap on a slice. The caller passes the
  // datum captured at touchstart (the path d3 dispatched the event from)
  // — this avoids elementFromPoint, which is unreliable on 3D-rotated
  // SVG paths and was causing many taps to silently fail. The path
  // element is looked up via d3 filter on the same datum identity.
  const handleSliceTouch = (
    event: TouchEvent,
    datum: d3.PieArcDatum<PieSlice>,
  ) => {
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch || !datum.data) return;
    // Type args on selectAll are dropped because `svg` is typed as
    // `D3Any` here — TS2347 rejects type arguments on calls whose
    // callee is `any`. The .filter callback below carries the slice
    // datum type explicitly, so the chain stays type-checked.
    const target = svg
      .selectAll('path.danbooru-grass-pie-path')
      .filter((d: d3.PieArcDatum<PieSlice>) => d === datum)
      .node();
    if (!target) return;

    // Reset all slices, then enlarge touched slice
    resetSlices();
    // The second tap opened the slice's search.
    if (pieTap.tap(datum)) return;

    d3.select(target)
      .transition()
      .duration(motionMs(200))
      .attr(
        'd',
        (td: unknown) => arcHover(td as d3.PieArcDatum<PieSlice>) ?? '',
      )
      .style('opacity', '1');

    // Show tooltip (same HTML building logic as mouseover)
    const html = buildSliceTooltipHtml({
      details: datum.data.details,
      color: datum.data.color,
      label: datum.data.label,
      currentPieTab,
      percentage: pctFor(datum.data.label),
    });

    // Update content but keep opacity at 0 — we'll flip to opacity 1
    // only after the new position is set. Without this guard, the
    // tooltip is briefly visible at the previous tap's coordinates
    // because offsetWidth/offsetHeight reads below force a render
    // before the new style.left / style.top take effect ("ghost flash").
    tooltip.html(html);
    if (canOpen(datum))
      tooltip.node()?.append(sliceTapHint(!!pictureUrlOf(datum)));

    // Pick the first candidate position that fits the tooltip's
    // natural size entirely inside (card-horizontal × wrapper-vertical
    // ∩ viewport). Tooltip width/height are NOT modified — the user
    // explicitly rejected size reduction. Edge slices on narrow cards
    // can't fit any of the four touch-relative quadrants, so we also
    // try anchoring to the card's FAR side (opposite the touch) — this
    // is the "flip across the chart" placement the user asked for. If
    // even those fail, fall back to a viewport-clamped origin;
    // horizontal page scroll is independently prevented by the body
    // scroll lock so this fallback is safe.
    const tooltipNode = tooltip.node() as HTMLElement | null;
    const tw = tooltipNode?.offsetWidth ?? 0;
    const th = tooltipNode?.offsetHeight ?? 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    // The touch and the edges in the tooltip's own coordinates (<body>'s:
    // not the page's while the dashboard holds the body in place).
    const at = bodyOffset();
    const touchX = touch.clientX + at.left;
    const touchY = touch.clientY + at.top;
    const cardRect = container.getBoundingClientRect();
    const wrapperRect = chartWrapper.getBoundingClientRect();
    const bounds = {
      minLeft: Math.max(cardRect.left + at.left + margin, at.left + margin),
      maxRight: Math.min(
        cardRect.right + at.left - margin,
        at.left + vw - margin,
      ),
      minTop: Math.max(wrapperRect.top + at.top + margin, at.top + margin),
      maxBottom: Math.min(
        wrapperRect.bottom + at.top - margin,
        at.top + vh - margin,
      ),
    };
    // Far side of the card relative to the touch — this is where the
    // tooltip goes when no touch-relative quadrant has room.
    const cardCenterDocX = cardRect.left + cardRect.width / 2 + at.left;
    const farSideLeft =
      touchX > cardCenterDocX ? bounds.minLeft : bounds.maxRight - tw;
    const candidates = [
      // Touch-relative quadrants (priority: away from modal edge).
      {left: touchX - tw - 15, top: touchY - th - 15},
      {left: touchX + 15, top: touchY - th - 15},
      {left: touchX - tw - 15, top: touchY + 15},
      {left: touchX + 15, top: touchY + 15},
      // Far-side anchors — used when an edge slice prevents any of the
      // four touch-relative candidates from fitting (typical: long
      // copyright/character label on a narrow phone). All four place
      // the tooltip at the card's opposite horizontal edge with
      // varying vertical positions, picking the one closest to the
      // touch.
      {left: farSideLeft, top: touchY - th / 2},
      {left: farSideLeft, top: touchY + 15},
      {left: farSideLeft, top: touchY - th - 15},
      {left: farSideLeft, top: bounds.maxBottom - th},
      {left: farSideLeft, top: bounds.minTop},
    ];
    const chosen = pickFittingPosition(candidates, tw, th, bounds) ?? {
      // Last-resort fallback: align to far side horizontally, clamp
      // vertically near the touch. Shouldn't trigger in practice now
      // that far-side candidates explore the full vertical range.
      left: Math.max(
        bounds.minLeft,
        Math.min(bounds.maxRight - tw, farSideLeft),
      ),
      top: Math.max(
        bounds.minTop,
        Math.min(bounds.maxBottom - th, touchY + 15),
      ),
    };
    tooltip
      .style('left', chosen.left + 'px')
      .style('top', chosen.top + 'px')
      .style('opacity', 1)
      .style('pointer-events', 'auto');
  };

  // Slice and tooltip both use TapTracker so the action only fires on
  // a completed tap (touchstart + touchend on roughly the same spot).
  // Why: showing the tooltip on `touchstart` would put it under the
  // user's finger, and the synthetic `click` browsers fire after a
  // tap would land on the tooltip and trigger navigation immediately
  // — perceived as "one tap, two actions". With end-of-tap gating and
  // no `tooltip.on('click')`, the synthetic click is harmless.
  const sliceTapTracker = new TapTracker();
  // Capture the slice datum at touchstart — we know exactly which path
  // d3 dispatched the event from. Re-querying via elementFromPoint at
  // touchend is unreliable on a 3D-rotated SVG (rotateX(40deg) moves
  // hit-test boundaries off the visible pixels and elementFromPoint
  // often returns the parent <svg> / <g> instead of the path), which
  // made a large fraction of taps silently no-op.
  let sliceTouchDatum: d3.PieArcDatum<PieSlice> | null = null;
  // Same reason as above: drop the selectAll<...> type args because
  // svg's static type is `D3Any`. The touchstart datum annotation
  // below keeps the per-event type checked.
  svg
    .selectAll('path.danbooru-grass-pie-path')
    .on('touchstart', (event: TouchEvent, datum: d3.PieArcDatum<PieSlice>) => {
      sliceTapTracker.onTouchStart(event);
      sliceTouchDatum = datum;
    })
    .on('touchmove', (event: TouchEvent) => {
      sliceTapTracker.onTouchMove(event);
    })
    .on('touchend', (event: TouchEvent) => {
      const isTap = sliceTapTracker.onTouchEnd(event);
      const datum = sliceTouchDatum;
      sliceTouchDatum = null;
      if (isTap && datum) {
        handleSliceTouch(event, datum);
      }
    });

  const tooltipTapTracker = new TapTracker();
  tooltip
    .on('touchstart', (event: TouchEvent) => {
      tooltipTapTracker.onTouchStart(event);
    })
    .on('touchmove', (event: TouchEvent) => {
      tooltipTapTracker.onTouchMove(event);
    })
    .on('touchend', (event: TouchEvent) => {
      if (!tooltipTapTracker.onTouchEnd(event)) return;
      const onPicture =
        event.target instanceof Element &&
        event.target.closest('.di-pie-tip-thumb');
      const post = onPicture && pieTap.active && pictureUrlOf(pieTap.active);
      if (!post) {
        pieTap.navigateActive();
        return;
      }
      window.open(post, '_blank', 'noopener,noreferrer');
      pieTap.reset();
    });
}

/**
 * Render the scrollable legend list. Reads the legend container's
 * existing <style> tag (preserving the scrollbar styling buildChartScaffolding
 * injected) and replaces the rest of the inner HTML with a fresh title +
 * one row per slice. Pure on processedData / pctFor.
 */
export function renderPieLegend(args: {
  legendDiv: Element;
  processedData: PieSlice[];
  currentPieTab: string;
  pctFor: (label: string) => string;
  normalizedName: string;
  /** Optional hooks for sub-chart mode (Copy/Char). v9.6+. */
  chartModeControl?: ChartModeControl;
}): void {
  const {
    legendDiv,
    processedData,
    currentPieTab,
    pctFor,
    normalizedName,
    chartModeControl,
  } = args;
  const legendTitle = LEGEND_TITLES[currentPieTab] ?? 'DIST.';
  const styleTag = legendDiv.querySelector('style')?.outerHTML ?? '';

  // Tabs that get the sub-tag breakdown tooltip (v9.6.0+; Fav_Copy left
  // out in v10, its pie has no sub-series). Other tabs render legend
  // without hover-tooltip wiring.
  const subtagTooltipEnabled =
    currentPieTab === 'copyright' || currentPieTab === 'character';
  const queryPrefix = `user:${normalizedName}`;

  const listHtml = processedData
    .map((d, idx) => {
      const {pct, countTitle} = legendCount(d.details, pctFor(d.label));
      const isOtherSlice = d.details.kind === 'tag' && !!d.details.isOther;
      let targetUrl = '#';

      if (!isOtherSlice) {
        const query = buildSearchQuery(
          d.details,
          d.label,
          normalizedName,
          currentPieTab,
        );
        if (query) {
          targetUrl = `/posts?tags=${encodeURIComponent(query)}`;
        }
      }

      const swatchColor = safeColor(d.color);
      const safeLabel = escapeHtml(d.label);
      const safeUrl = escapeHtml(targetUrl);
      // Mark every Copy/Char legend row for the post-render
      // wire-up — including Others, which needs its own mouseenter
      // handler to revert the sub-chart back to the main pie (v9.6.2+).
      // Rows with subTags get the full tooltip + chart-mode treatment;
      // rows without (e.g. `gundam` for a user with no franchise-specific
      // sub-tagging) still trigger chart-mode in single-slice fallback
      // (v9.6+). The forEach branch in renderPieLegend routes each
      // row by `slice.details.isOther`.
      const isLegendHoverRow = subtagTooltipEnabled && d.details.kind === 'tag';
      const subtagAttr = isLegendHoverRow ? ` data-di-subtag-idx="${idx}"` : '';
      return `
               <div${subtagAttr} class="di-pie-legend-row">
                  <div class="di-pie-legend-swatch" style="background:${swatchColor};"></div>
                  ${
                    isOtherSlice
                      ? `<div class="di-pie-legend-name" title="${safeLabel}">${safeLabel}</div>`
                      : `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="di-hover-underline di-pie-legend-link" title="${safeLabel}">${safeLabel}</a>`
                  }
                  <div class="di-pie-legend-count" title="${countTitle}">${pct}</div>
               </div>`;
    })
    .join('');

  legendDiv.innerHTML =
    styleTag +
    `
           <div class="di-pie-legend-title">${legendTitle}</div>
           ${listHtml}
      `;

  if (subtagTooltipEnabled) {
    wireSubtagTooltipHandlers(
      legendDiv,
      processedData,
      queryPrefix,
      currentPieTab,
      chartModeControl,
    );
  }
}

/**
 * Tracks the container-level (mouseenter/mouseleave) listeners that
 * wireSubtagTooltipHandlers attaches to each legend div, so the next
 * call can remove them cleanly. Without this, tab switches (which reuse
 * the same legendDiv element and only swap innerHTML) leave stale
 * listeners from previous tabs attached — their `scheduleExit` timers
 * fire 150ms after a cursor crosses legend → tooltip and yank the fresh
 * tooltip the user was about to read. The tooltip module's own
 * el.onmouseenter/leave is property-assigned (one slot, always latest)
 * so the asymmetry is fully on legendDiv's side.
 */
interface LegendContainerListeners {
  enter: () => void;
  leave: () => void;
}
const legendContainerListenerRegistry = new WeakMap<
  HTMLElement,
  LegendContainerListeners
>();

/**
 * Attaches desktop hover + mobile tap handlers to legend items that carry
 * a sub-tag breakdown (data-di-subtag-idx). The tooltip itself is the
 * single-instance singleton from `src/ui/subtag-breakdown-tooltip.ts`.
 *
 * Desktop: mouseenter on the legend row shows the tooltip; mouseleave
 * schedules a hide with a 120ms grace period so users can move the
 * cursor into the tooltip body to click a sub-tag. The tooltip's own
 * mouseenter cancels that pending hide.
 *
 * Mobile: a touchend → click chain delivers a single click event after
 * the touch ends. We catch the FIRST click on a legend item that has a
 * breakdown — show the tooltip, preventDefault the anchor's navigation,
 * and let createClickOutsideHandler dismiss it. A second tap on a
 * tooltip row navigates (the row is an `<a target="_blank">`).
 */
function wireSubtagTooltipHandlers(
  legendDiv: Element,
  processedData: PieSlice[],
  queryPrefix: string,
  tab: string,
  chartModeControl?: ChartModeControl,
): void {
  // Debounce gate (~120ms) shared across rows in this legend. Fast mouse
  // swipes across multiple legend rows otherwise rebind the pie 3-4
  // times in flight — visually choppy and leaves rendering artifacts
  // (faint ghost slices from partly-painted exit transitions). Only the
  // row the cursor finally rests on triggers an actual chart-mode enter.
  const ENTER_DEBOUNCE_MS = 120;
  // Grace window for the legend → tooltip cursor transit. Pending exits
  // are armed by legend-container or tooltip-body mouseleave and cancelled
  // by either's mouseenter. Without the grace, moving from a row onto the
  // (body-attached) tooltip would briefly leave both, firing exit.
  const EXIT_GRACE_MS = 150;
  let pendingEnter: ReturnType<typeof setTimeout> | null = null;
  let pendingExit: ReturnType<typeof setTimeout> | null = null;
  const cancelPendingEnter = () => {
    if (pendingEnter !== null) {
      clearTimeout(pendingEnter);
      pendingEnter = null;
    }
  };
  const cancelPendingExit = () => {
    if (pendingExit !== null) {
      clearTimeout(pendingExit);
      pendingExit = null;
    }
  };
  // Schedules the actual chart-mode + tooltip exit. Single source of truth
  // for "user is done with the legend's sub-chart hover" — fired either by
  // legend container mouseleave or by tooltip body mouseleave (via the
  // tooltip module's onPointerLeave hook). Sliding between legend rows or
  // moving cursor row → tooltip body cancels it before it fires.
  const scheduleExit = () => {
    cancelPendingExit();
    pendingExit = setTimeout(() => {
      pendingExit = null;
      hideSubtagTooltip();
      chartModeControl?.exit();
    }, EXIT_GRACE_MS);
  };

  // Container-scope listeners: the legend rectangle (not individual rows)
  // is the boundary for chart-mode. Cursor moving between rows or over
  // the gaps between them stays "inside" — chart sticks to whichever row
  // was last hovered. Only leaving the rectangle entirely schedules exit.
  // Old listeners are removed first via the registry (see registry JSDoc).
  const legendEl = legendDiv as HTMLElement;
  const prevListeners = legendContainerListenerRegistry.get(legendEl);
  if (prevListeners) {
    legendEl.removeEventListener('mouseenter', prevListeners.enter);
    legendEl.removeEventListener('mouseleave', prevListeners.leave);
  }
  const enterHandler = () => cancelPendingExit();
  const leaveHandler = () => {
    cancelPendingEnter();
    scheduleExit();
  };
  legendEl.addEventListener('mouseenter', enterHandler);
  legendEl.addEventListener('mouseleave', leaveHandler);
  legendContainerListenerRegistry.set(legendEl, {
    enter: enterHandler,
    leave: leaveHandler,
  });

  const rows = legendDiv.querySelectorAll<HTMLElement>('[data-di-subtag-idx]');
  rows.forEach(row => {
    const idx = parseInt(row.dataset['diSubtagIdx'] || '-1', 10);
    if (idx < 0 || idx >= processedData.length) return;
    const slice = processedData[idx];
    if (slice.details.kind !== 'tag') return;

    // Others row: revert to the main pie on hover. Without this, the
    // sub-chart from the previously hovered row stayed frozen on screen
    // — Others itself had no handler, and the legend container's
    // mouseleave never fires while the cursor is still inside the
    // legend rectangle. Hovering Others should look like "I'm done with
    // sub-chart mode" from the user's POV.
    if (slice.details.isOther) {
      row.addEventListener('mouseenter', () => {
        cancelPendingExit();
        cancelPendingEnter();
        hideSubtagTooltip();
        chartModeControl?.exit();
      });
      return;
    }

    const parentName = slice.label;
    const parentColor = slice.color;

    // Anchor the tooltip to the legend row's right edge. (An earlier
    // pass anchored to the inner tag-name span so the tooltip sat closer
    // to the label, but that placement straddled the percentage column
    // visually — the user preferred the cleaner right-edge anchor.)

    // Recover the underlying DistributionItem the legend row was rendered
    // from. processedData[idx].details carries the same {tagName, count,
    // subTags} fields the sub-chart builder reads, plus the kind tag the
    // type system needs.
    const parentItem: DistributionItem = {
      name: parentName,
      tagName: slice.details.tagName ?? '',
      count: slice.details.count ?? 0,
      frequency: slice.details.frequency ?? 0,
      thumb: slice.details.thumb ?? null,
      isOther: false,
      subTags: slice.details.subTags,
    };

    // Build the slice list once — chart and tooltip render the same set
    // (v9.6+). Without this, the tooltip used applySubTagBreakdown's
    // sub-sum-based shares and a parent like `ninjago` (sub `dragons
    // rising` = 30 of parent 212) would read as "dragons rising 100%"
    // while the chart sat on a big grey Others slice. Now both use
    // buildSubChartSlices, base = parent.count.
    //
    // When parentItem has no subTags, buildSubChartSlices returns [] here
    // (we don't pass parentColor — the tooltip stays hidden for such
    // rows). The chart-mode enter call below DOES pass parentColor, so
    // the chart still updates to a single-slice view.
    const subSlices = buildSubChartSlices(parentItem, undefined, tab);
    const items = subSlicesToTooltipItems(
      subSlices,
      parentItem.count,
      queryPrefix,
    );
    const hasBreakdown = items.length > 0;

    let touchUsed = false;

    const showTooltipAndChart = () => {
      if (hasBreakdown) {
        showSubtagTooltip({
          parentDisplayName: parentName,
          items,
          anchor: row,
          onShow: () => chartModeControl?.enter(parentItem, parentColor),
          // onHide no longer drives chart-mode exit — the legend container
          // (or tooltip body) mouseleave does, via scheduleExit. Replacing
          // tooltip A with tooltip B still fires A's onHide, so we'd
          // otherwise revert to the main pie between A and B. Keeping
          // chart-mode exit on the container handler means A → B is a
          // pure switch (no intermediate revert) and the row highlight
          // still resets cleanly when the old tooltip tears down.
          onHide: () => subRowHighlight.reset(),
          onPointerEnter: cancelPendingExit,
          onPointerLeave: scheduleExit,
        });
        // Wire T-51 row hover highlight after tooltip mounts (desktop only).
        // The tooltip DOM is built inside showSubtagTooltip synchronously,
        // so we can attach hover listeners on the same tick.
        if (chartModeControl && !chartModeControl.isTouch) {
          subRowHighlight.attach(items);
        }
      } else {
        // No sub breakdown — chart-only mode (single slice = parent
        // itself). Bypass the tooltip lifecycle; the legend container's
        // mouseleave handler drives the exit. Hide any tooltip the
        // previous breakdown row left visible — otherwise hovering
        // gundam (has subs) then identity_v (no subs) keeps gundam's
        // tooltip open beside identity_v's single-slice chart, which
        // reads as a stale label.
        hideSubtagTooltip();
        chartModeControl?.enter(parentItem, parentColor);
      }
    };

    // T-51: row hover highlight controller. Holds the most recently
    // highlighted slice path so we can restore it on the next row enter
    // or on tooltip hide. Desktop only — mobile skips the attach.
    const subRowHighlight = (() => {
      let highlightedTag: string | null = null;
      const reset = () => {
        if (!chartModeControl) return;
        const svg = chartModeControl.svg;
        const arc = chartModeControl.arc;
        svg
          .selectAll('path.danbooru-grass-pie-path')
          .transition()
          .duration(motionMs(150))
          .attr('d', (td: unknown) => arc(td as d3.PieArcDatum<PieSlice>) ?? '')
          .style('opacity', '0.9');
        highlightedTag = null;
      };
      const highlight = (tagName: string) => {
        if (!chartModeControl) return;
        const target = chartModeControl.findSubSliceByTag(tagName);
        if (!target) return;
        const svg = chartModeControl.svg;
        const arc = chartModeControl.arc;
        const arcHover = chartModeControl.arcHover;
        // Dim every slice, then enlarge the matched one.
        svg
          .selectAll('path.danbooru-grass-pie-path')
          .transition()
          .duration(motionMs(150))
          .attr('d', (td: unknown) => arc(td as d3.PieArcDatum<PieSlice>) ?? '')
          .style('opacity', '0.35');
        d3.select(target)
          .transition()
          .duration(motionMs(150))
          .attr(
            'd',
            (td: unknown) => arcHover(td as d3.PieArcDatum<PieSlice>) ?? '',
          )
          .style('opacity', '1');
        highlightedTag = tagName;
      };
      const attach = (rowItems: SubtagTooltipItem[]) => {
        // Hover-only DOM scan: find the tooltip element, walk its row
        // anchors, wire them. Cheaper than weaving handlers into the
        // tooltip module — the tooltip DOM is short-lived and rebuilt
        // each show so there's nothing to leak.
        const tooltipEl =
          document.querySelector<HTMLElement>('.di-subtag-tooltip');
        if (!tooltipEl) return;
        const tooltipRows = tooltipEl.querySelectorAll<HTMLElement>(
          '.di-subtag-tooltip-item',
        );
        tooltipRows.forEach((rowEl, i) => {
          const item = rowItems[i];
          if (!item || item.isOther) return;
          rowEl.addEventListener('mouseenter', () => highlight(item.tagName));
        });
        tooltipEl.addEventListener('mouseleave', () => {
          if (highlightedTag) reset();
        });
      };
      return {attach, reset};
    })();

    row.addEventListener('mouseenter', () => {
      if (touchUsed) return;
      cancelPendingExit();
      cancelPendingEnter();
      if (hasBreakdown) cancelSubtagTooltipHide();
      pendingEnter = setTimeout(() => {
        pendingEnter = null;
        showTooltipAndChart();
      }, ENTER_DEBOUNCE_MS);
    });
    row.addEventListener('mouseleave', () => {
      if (touchUsed) return;
      // Per-row leave is a no-op for chart-mode and tooltip lifecycle —
      // the legend container's mouseleave + tooltip pointer-leave hooks
      // are the sole drivers of exit (so sliding between rows or across
      // the gaps stays "in" sub-mode). Just cancel any pending enter
      // from a debounce that hasn't fired yet.
      cancelPendingEnter();
    });

    // Mobile: first tap shows tooltip (suppressing anchor navigation),
    // second tap on a tooltip row navigates. Rows without a breakdown
    // skip this entirely — the anchor's default navigation runs as
    // normal on the first tap.
    if (hasBreakdown) {
      row.addEventListener(
        'touchstart',
        () => {
          touchUsed = true;
        },
        {passive: true},
      );

      const anchorEl = row.querySelector<HTMLAnchorElement>('a[href]');
      if (anchorEl) {
        anchorEl.addEventListener('click', e => {
          if (!touchUsed) return; // desktop click → let navigation happen
          if (isSubtagTooltipVisible()) return; // tooltip open → tap navigates
          e.preventDefault();
          showTooltipAndChart();
        });
      }
    }
  });
}

/**
 * Per-tab dispatcher that fetches the distribution for `tabName` from
 * AnalyticsDataManager and applies tab-specific post-processing (status
 * color overlay; count→frequency conversion for the four ratio tabs).
 */
async function fetchDistributionForTab(
  tabName: string,
  dataManager: AnalyticsDataManager,
  user: TargetUser,
  firstUploadDate: Date | null,
  onCountProgress?: (done: number, total: number) => void,
  onEstimate?: (items: PieTabItem[]) => void,
): Promise<PieTabItem[]> {
  if (tabName === 'rating') {
    return dataManager.getRatingDistribution(user, firstUploadDate);
  }
  if (tabName === 'status') {
    return dataManager.getStatusDistribution(user, firstUploadDate);
  }
  if (tabName === 'character') {
    return dataManager.getCharacterDistribution(user);
  }
  if (tabName === 'copyright') {
    return dataManager.getCopyrightDistribution(user);
  }
  if (tabName === 'fav_copyright') {
    return dataManager.getFavCopyrightDistribution(
      user,
      false,
      null,
      onCountProgress,
    );
  }
  if (tabName === 'artist') {
    return dataManager.getArtistDistribution(
      user,
      false,
      null,
      onCountProgress,
      onEstimate,
    );
  }
  if (tabName === 'source') {
    return dataManager.getSourceDistribution(user);
  }
  if (tabName === 'breasts') {
    return preprocessFrequencyTab(
      await dataManager.getBreastsDistribution(user),
    );
  }
  if (tabName === 'gender') {
    return preprocessFrequencyTab(
      await dataManager.getGenderDistribution(user),
    );
  }
  // Hair tabs are count-based like character/copyright: no frequency
  // preprocessing (same as the initial-load and live-patch paths).
  if (tabName === 'hair_length') {
    return dataManager.getHairLengthDistribution(user);
  }
  if (tabName === 'hair_color') {
    return dataManager.getHairColorDistribution(user);
  }
  if (tabName === 'commentary') {
    return preprocessFrequencyTab(
      await dataManager.getCommentaryDistribution(user),
    );
  }
  if (tabName === 'translation') {
    return preprocessFrequencyTab(
      await dataManager.getTranslationDistribution(user),
    );
  }
  return [];
}

/**
 * Crossfade snapshot animation for tab switches. Clones the current
 * pieContent children into an absolutely-positioned overlay (so the
 * originals can re-render in place via the d3 join), then fades the
 * overlay out once loadTabFn resolves. Bails (drops the snapshot) if
 * the user has switched to a different tab while the fetch was in
 * flight.
 */
function runTabCrossfade(args: {
  pieContent: HTMLElement;
  mode: string;
  loadTab: (mode: string) => Promise<void>;
  getCurrentTab: () => string;
}): void {
  const {pieContent, mode, loadTab, getCurrentTab} = args;
  // Crossfade — same pattern the tag-cloud widget uses (350 ms opacity
  // transition between two overlapping wrappers). The current children
  // (chart wrapper + legend) are cloneNode'd into an absolutely
  // positioned snapshot that overlays the originals; the originals
  // re-render in place via d3 join behind it; once the new data is
  // ready, the snapshot fades to 0, revealing the freshly rendered
  // content underneath. Keeping d3 references on the live chart
  // wrapper means tooltip / hover bindings survive the transition.
  const TRANSITION_MS = 350;
  // Drop any in-flight snapshot from a previous rapid tab tap so we
  // don't pile up overlays.
  pieContent.querySelectorAll('.di-pie-snapshot').forEach(n => n.remove());
  const piStyles = window.getComputedStyle(pieContent);
  const snapshot = document.createElement('div');
  snapshot.className = 'di-pie-snapshot';
  // Fill the parent (pieContent) exactly — `position: absolute` +
  // 0/0/100%/100% relative to a positioned ancestor avoids any
  // bounding-rect math / containing-block ambiguity that broke
  // earlier alignment attempts. Innerlay snapshot in pieContent
  // (not the outer card) so it tracks pieContent's exact rect even
  // if the dashboard layout shifts. Trade-off: loadTab's uncached
  // path wipes pieContent.innerHTML, which removes the snapshot
  // and skips the transition for first-time tab visits — that's
  // fine because the user still sees a Loading message there.
  snapshot.style.display = piStyles.display;
  snapshot.style.flexDirection = piStyles.flexDirection;
  snapshot.style.alignItems = piStyles.alignItems;
  snapshot.style.justifyContent = piStyles.justifyContent;
  // Preserve the parent's 3D context so the cloned chart wrapper
  // keeps its rotateX(40deg) tilt during the fade.
  snapshot.style.perspective = piStyles.perspective;
  snapshot.style.transition = `opacity ${TRANSITION_MS}ms ease`;
  snapshot.style.opacity = '1';
  for (const child of Array.from(pieContent.children) as HTMLElement[]) {
    snapshot.appendChild(child.cloneNode(true) as HTMLElement);
  }
  pieContent.style.position = 'relative';
  pieContent.appendChild(snapshot);
  // Force layout commit so the browser has a "before" frame
  // (opacity:1) to interpolate from. Without this, when loadTab
  // resolves synchronously (cached tab), the microtask + RAF can
  // batch the opacity 1→0 change with the initial style and skip
  // the transition entirely.
  void snapshot.getBoundingClientRect();

  void loadTab(mode).then(() => {
    if (getCurrentTab() !== mode) {
      // User switched again before this tab finished — drop the
      // stale snapshot immediately so it doesn't sit on top of the
      // newer transition's snapshot.
      snapshot.remove();
      return;
    }
    requestAnimationFrame(() => {
      snapshot.style.opacity = '0';
      setTimeout(() => snapshot.remove(), TRANSITION_MS);
    });
  });
}

/**
 * Renders one frame of the pie chart based on the current tab. Handles the
 * "no data / loading / empty" guards, the per-tab data shaping, the
 * one-time chart scaffolding, the desktop+touch event bindings, and the
 * legend. Called by `requestRender`, the tab-click handler, and the cache
 * hit branch of `loadTab` inside renderPieWidget.
 */
// T-26 baseline: 202 LOC after v9.6 sub-chart mode lifecycle (parentTag
// token + setSubChartActive callback). Helper extraction would split the
// chart-mode closures from `applyChartData`'s captured d3 refs — defer
// until the sub-chart mode has a wider use-case demanding a refactor.
// eslint-disable-next-line max-lines-per-function
function renderPieFrame(args: {
  container: HTMLElement;
  pieData: Record<string, PieTabItem[]>;
  currentPieTab: string;
  context: ChartContext;
  handlePieClick: (d: d3.PieArcDatum<PieSlice>) => void;
  /**
   * Callback the chart calls when it enters / exits sub-chart hover
   * mode. The outer renderPieWidget uses this to suppress the lazy
   * thumb-update event's requestRender during a hover — otherwise the
   * single-slice view snaps back to the full pie mid-interaction.
   */
  setSubChartActive?: (active: boolean) => void;
  /** The stored posts' update, in % while it runs (the Source tab's wait). */
  sourcesProgress?: SourcesUpdate;
  /** Whether the tab is empty because its last load failed. */
  loadFailed: () => boolean;
  /** Loads the tab again after a failure. */
  retry: () => void;
}): void {
  const {
    container,
    pieData,
    currentPieTab,
    context,
    handlePieClick,
    setSubChartActive,
    sourcesProgress,
    loadFailed,
    retry,
  } = args;
  const isTouch = isTouchDevice();
  const contextUser = context.targetUser;
  const data = pieData[currentPieTab];
  const pieContent = container.querySelector('.pie-content') as HTMLElement;

  if (!data) {
    pieContent.innerHTML = '<div class="di-pie-message">Loading...</div>';
    return;
  }

  const showEmpty = () => {
    if (loadFailed()) {
      pieContent.replaceChildren(loadFailedView('this chart', retry));
    } else if (currentPieTab === 'source') {
      pieContent.innerHTML = sourceWaitingHtml(sourcesProgress ?? null);
    } else {
      pieContent.innerHTML =
        '<div class="di-pie-message">Nothing to show here</div>';
    }
  };
  if (data.length === 0) {
    showEmpty();
    return;
  }

  if (!contextUser.normalizedName && contextUser.name) {
    contextUser.normalizedName = contextUser.name.replace(/ /g, '_');
  }

  // Hair length has a categorical sort order — count-based ordering
  // (the default for every other tab) would reorder hair-length
  // buckets in non-intuitive ways.
  if (currentPieTab === 'hair_length') {
    data.sort(
      (a: PieTabItem, b: PieTabItem) =>
        HAIR_LENGTH_ORDER.indexOf(a.name ?? '') -
        HAIR_LENGTH_ORDER.indexOf(b.name ?? ''),
    );
  }

  pieContent.style.display = 'flex';
  pieContent.style.flexDirection = 'row';
  pieContent.style.alignItems = 'center';
  pieContent.style.justifyContent = 'space-around';

  // Firefox: skip 3D perspective — breaks SVG pointer events
  const isFirefox = navigator.userAgent.includes('Firefox');
  if (!isFirefox) {
    pieContent.style.perspective = '1000px';
  }

  const processedData = processSlices(data, currentPieTab);
  const validData = processedData.filter(
    (d: PieSlice) => Number.isFinite(d.value) && d.value > 0,
  );
  const totalValue = validData.reduce(
    (acc: number, curr: PieSlice) => acc + curr.value,
    0,
  );

  if (validData.length === 0 || totalValue === 0) {
    showEmpty();
    return;
  }

  // Largest-remainder percentages: ensures tooltip + legend agree and
  // their sum is exactly 100% (avoids 33+33+33=99 / 16.67×6=102 displays).
  // All tabs use 1 decimal for visual consistency between rating and others.
  const pctStrings = computePercentages(
    validData.map(s => s.value),
    1,
  );
  const pctByLabel = new Map<string, string>(
    validData.map((s, i) => [s.label, pctStrings[i]]),
  );
  const pctFor = (label: string) => pctByLabel.get(label) ?? '0.0%';

  let chartWrapper = pieContent.querySelector(
    '.pie-chart-wrapper',
  ) as HTMLElement | null;

  if (!chartWrapper) {
    chartWrapper = buildChartScaffolding(pieContent, isFirefox);
  }

  const svg = d3.select(chartWrapper).select('svg g');
  const pie = d3
    .pie<PieSlice>()
    .value(d => d.value)
    .sort(null);
  const arc = d3
    .arc<d3.PieArcDatum<PieSlice>>()
    .innerRadius(0)
    .outerRadius(PIE_RADIUS);
  const arcHover = d3
    .arc<d3.PieArcDatum<PieSlice>>()
    .innerRadius(0)
    .outerRadius(PIE_RADIUS * 1.2);

  // pointer-events is toggled in sync with opacity (auto when shown,
  // none when hidden) so a dismissed tooltip's stale rectangle never
  // intercepts a slice tap from underneath.
  const tooltip = d3
    .select(createBodyTooltip('danbooru-grass-pie-tooltip'))
    .classed('di-pie-tooltip', true)
    .style('cursor', isTouch ? 'pointer' : 'default');

  const hideTooltip = () => {
    tooltip.style('opacity', 0).style('pointer-events', 'none');
  };

  // Apply a slice array (default = the tab's own data, override = sub-chart
  // breakdown of one parent) to the SVG. Re-runs the d3 join + handler
  // bindings — .on() replaces existing handlers so nothing accumulates.
  // Called once for the initial render and again on sub-mode enter/exit.
  const applyChartData = (
    slicesToShow: PieSlice[],
    localPctFor: (label: string) => string,
  ) => {
    // Kill in-flight path transitions (e.g. subRowHighlight.reset()'s
    // 150ms `d`/opacity tween fired by an old tooltip's onHide) so they
    // don't overwrite our just-set attrs mid-frame.
    svg.selectAll('path').interrupt();
    bindDesktopPieInteractions({
      svg,
      validData: slicesToShow,
      pie,
      arc,
      arcHover,
      tooltip,
      isTouch,
      currentPieTab,
      pctFor: localPctFor,
      handlePieClick,
    });
    if (isTouch) {
      bindTouchPieInteractions({
        container,
        chartWrapper: chartWrapper as HTMLElement,
        svg,
        arc,
        arcHover,
        tooltip,
        currentPieTab,
        pctFor: localPctFor,
        handlePieClick,
        canOpen: d =>
          !!buildSearchQuery(
            d.data.details,
            d.data.label,
            context.targetUser.normalizedName,
            currentPieTab,
          ),
        pictureUrlOf: d =>
          pictureUrl(
            d.data.details,
            d.data.label,
            context.targetUser.normalizedName,
            currentPieTab,
          ),
        hideTooltip,
      });
    }
  };

  applyChartData(validData, pctFor);

  // Sequential fade for sub-chart enter/exit. Fade chartWrapper out, swap
  // data while invisible, fade back in. The single-frame blank at the
  // midpoint (opacity ≈ 0) is imperceptible. We extend buildChartScaffolding's
  // `transform 0.5s …` transition with opacity for the duration of the
  // fade, and restore the baseline on completion so a subsequent hover-tilt
  // isn't slowed by a lingering opacity ease.
  const SUB_CHART_TRANSITION_MS = 350;
  const FADE_HALF_MS = motionMs(SUB_CHART_TRANSITION_MS / 2);
  const baselineChartTransition = (chartWrapper as HTMLElement).style
    .transition;
  // Generation token: only the most-recent fade's cleanup restores the
  // baseline transition, and intermediate setTimeouts bail to avoid
  // applying stale data after a newer fade has taken over.
  let crossfadeGen = 0;
  const crossfadeChartTransition = (apply: () => void): void => {
    const cw = chartWrapper as HTMLElement;
    const myGen = ++crossfadeGen;
    const extendedTransition = baselineChartTransition
      ? `${baselineChartTransition}, opacity ${FADE_HALF_MS}ms ease`
      : `opacity ${FADE_HALF_MS}ms ease`;
    cw.style.transition = extendedTransition;
    cw.style.opacity = '0';
    setTimeout(() => {
      if (myGen !== crossfadeGen) return; // newer fade took over
      apply();
      // Defer the fade-in opacity flip to the next frame so apply()'s
      // d3 join (~15 path appends + forced layout) doesn't contend with
      // the transition's first-frame setup — without the rAF the browser
      // sometimes drops the first 1–2 frames of easing.
      requestAnimationFrame(() => {
        if (myGen !== crossfadeGen) return;
        void cw.getBoundingClientRect(); // force commit before opacity flip
        cw.style.opacity = '1';
      });
      setTimeout(() => {
        if (myGen === crossfadeGen) {
          cw.style.transition = baselineChartTransition;
        }
      }, FADE_HALF_MS);
    }, FADE_HALF_MS);
  };

  // Sub-chart mode (v9.6+): legend hover on Copy/Char swaps the
  // pie with the parent's sub-tag breakdown for as long as the subtag
  // tooltip is open. Re-entered with a different parent simply re-applies
  // — d3 join handles the diff. Returns slice mapping so T-51 (row hover
  // highlight) can target the right path element by sub tagName.
  // `parentTag` is the token the exit path uses to confirm it's reverting
  // its OWN mode. Without it, a fast mouse glide (gundam → identity_v)
  // would let the previous tooltip's late onHide call clobber the new
  // mode after the timer fires — gundam.onHide.exit() would run AFTER
  // identity_v has already taken over the chart, snapping back to the
  // top-level pie. Exit calls now pass their owning parent's tag; if it
  // no longer matches the active mode, the call is a no-op.
  let subChartActive: {
    tagToLabel: Map<string, string>;
    parentTag: string | undefined;
  } | null = null;
  const enterSubChartMode = (
    parent: DistributionItem,
    parentColor?: string,
  ): void => {
    // parentColor lets buildSubChartSlices fall back to a single-slice
    // view of the parent when its sub breakdown is empty — so any legend
    // row triggers chart-mode, not just rows with subTags.
    const subSlices = buildSubChartSlices(parent, parentColor, currentPieTab);
    if (subSlices.length === 0) return;
    const subPctStrings = computePercentages(
      subSlices.map(s => s.value),
      1,
    );
    const subPctByLabel = new Map<string, string>(
      subSlices.map((s, i) => [s.label, subPctStrings[i]]),
    );
    const subPctFor = (label: string) => subPctByLabel.get(label) ?? '0.0%';
    subChartActive = {
      tagToLabel: new Map(
        subSlices
          .filter(s => s.details.kind === 'tag' && !s.details.isOther)
          .map(s => [
            (s.details as {tagName?: string}).tagName ?? s.label,
            s.label,
          ]),
      ),
      parentTag: parent.tagName,
    };
    setSubChartActive?.(true);
    crossfadeChartTransition(() => {
      // Hide the chart's drop shadow while a sub-chart is showing — it
      // bleeds through the gaps when slices don't fully cover the disk
      // and washes the slice colors out to near-black.
      setShadowVisibility(chartWrapper as HTMLElement, false);
      applyChartData(subSlices, subPctFor);
    });
  };
  const exitSubChartMode = (forParentTag?: string): void => {
    if (!subChartActive) return;
    // Guard against late callers: if a different parent now owns the
    // chart mode, this exit was queued by an earlier hover and would
    // otherwise revert the user-visible mode the new hover just set.
    if (forParentTag && subChartActive.parentTag !== forParentTag) return;
    subChartActive = null;
    setSubChartActive?.(false);
    crossfadeChartTransition(() => {
      setShadowVisibility(chartWrapper as HTMLElement, true);
      applyChartData(validData, pctFor);
    });
  };
  // Slice path lookup by sub tagName — drives T-51 row hover highlight.
  const findSubSliceByTag = (tagName: string): SVGPathElement | null => {
    const label = subChartActive?.tagToLabel.get(tagName);
    if (!label) return null;
    return (
      (svg
        .selectAll('path.danbooru-grass-pie-path')
        .filter(
          (d: unknown) => (d as d3.PieArcDatum<PieSlice>).data.label === label,
        )
        .node() as SVGPathElement | null) ?? null
    );
  };

  const legendDiv = pieContent.querySelector('.danbooru-grass-legend-scroll');
  if (legendDiv) {
    renderPieLegend({
      legendDiv,
      processedData,
      currentPieTab,
      pctFor,
      normalizedName: contextUser.normalizedName ?? '',
      chartModeControl: {
        enter: enterSubChartMode,
        exit: exitSubChartMode,
        findSubSliceByTag,
        isTouch,
        svg,
        arc,
        arcHover,
      },
    });
  }
}

/**
 * Hooks the legend wire-up uses to drive the v9.6 sub-chart mode + row
 * hover highlight. Only the Copy / Char tabs supply this; the
 * other tabs pass undefined and `wireSubtagTooltipHandlers` is never
 * called for them.
 */
interface ChartModeControl {
  enter: (parent: DistributionItem, parentColor?: string) => void;
  /**
   * `forParentTag`: if supplied, the exit is ignored unless the active
   * sub-chart was entered for the same parent. Lets stale onHide
   * callbacks fire safely after a quick hover takeover.
   */
  exit: (forParentTag?: string) => void;
  /** Returns the SVG <path> for a sub tagName, or null. T-51 highlight. */
  findSubSliceByTag: (tagName: string) => SVGPathElement | null;
  isTouch: boolean;
  svg: D3Any;
  arc: D3Any;
  arcHover: D3Any;
}

// ============================================================
// PIE WIDGET — MAIN
// ============================================================

/**
 * Renders the pie chart widget with tabs (status, rating, character, copyright, etc.).
 * @param container The element to render into.
 * @param distributions Pre-fetched distribution data keyed by tab name.
 * @param initialNsfwEnabled Whether NSFW content is currently enabled.
 * @param dataManager The AnalyticsDataManager to fetch additional tab data.
 * @param context The chart context providing user information.
 * @param firstUploadDate The user's first upload date (needed for some distributions).
 * @param signal Removes the pie's window listeners when aborted (the
 *     dashboard's lifetime). Without it they go on the first event after the
 *     pie left the document.
 * @returns Cleanup/update callbacks for NSFW toggle integration.
 */
// T-26 baseline: 203 LOC (3 over budget after T-23). Body is mostly tab
// table + orchestration; further split would invent helpers without real
// payoff. Borderline — revisit if it grows.
// eslint-disable-next-line max-lines-per-function
export function renderPieWidget(
  container: HTMLElement,
  distributions: Record<string, PieTabItem[]>,
  initialNsfwEnabled: boolean,
  dataManager: AnalyticsDataManager,
  context: ChartContext,
  firstUploadDate: Date | null,
  signal?: AbortSignal,
): PieWidgetHandle {
  // Local state (closure variables)
  const pieData: Record<string, PieTabItem[]> = {...distributions};
  let currentPieTab = 'copyright';
  let renderPending = false;
  let isNsfwEnabled = initialNsfwEnabled;
  // The stored posts' update while it runs, for the Source tab's wait.
  let sourcesProgress: SourcesUpdate = null;

  // Pre-process special distributions (count-based → frequency/value).
  // Same normalization that fetchDistributionForTab applies on the lazy
  // path — kept here for tabs whose data was passed in upfront.
  for (const key of ['breasts', 'gender', 'commentary', 'translation']) {
    if (pieData[key]) {
      pieData[key] = preprocessFrequencyTab(pieData[key]);
    }
  }

  // Tracked by renderPieFrame via the setSubChartActive callback. Used
  // to suppress `requestRender` while the user is hovering a sub-chart
  // breakdown — otherwise a lazy thumbnail update event would re-run
  // renderPieFrame, rebuild the chart from the tab's full data, and
  // visibly snap the single-slice / sub-breakdown view back to the
  // top-level pie mid-hover.
  let subChartIsActive = false;
  // Set when a live-patch for the current tab arrives while a sub-chart is
  // open (so the render was skipped). Without this the count the user is
  // reading (e.g. copyright→idolmaster, which opens a sub-chart on hover)
  // never refreshes in place: the skipped render leaves pieData fresh but the
  // chart stale, and exiting the sub-chart restores renderPieFrame's *stale*
  // validData snapshot — so only a full tab switch showed the new value. On
  // sub-chart exit we now re-render from the fresh pieData instead.
  let pendingFreshRender = false;

  const requestRender = () => {
    if (renderPending) return;
    renderPending = true;
    requestAnimationFrame(() => {
      renderPieContent();
      renderPending = false;
    });
  };

  // Live-patch: a background SWR revalidate (post-paint) or a lazy thumbnail
  // fetch fires DanbooruInsights:DataUpdated carrying the tab's fresh full
  // data. We replace that tab's slice data — proportions, counts AND thumbs —
  // so a background refresh lands on the open dashboard without a reopen
  // (audit R2 follow-up). The 13 pie tabs are covered; the app dispatches for
  // status/rating/gender/commentary/translation (no thumbnails, so
  // enrichThumbnails never fires for them) and the thumb-bearing tabs get a
  // (coalesced) event from both enrichThumbnails and the app.
  const PIE_KEY_BY_CONTENT: Record<string, string> = {
    character_dist: 'character',
    copyright_dist: 'copyright',
    fav_copyright_dist: 'fav_copyright',
    artist_dist: 'artist',
    source_dist: 'source',
    breasts_dist: 'breasts',
    hair_length_dist: 'hair_length',
    hair_color_dist: 'hair_color',
    gender_dist: 'gender',
    commentary_dist: 'commentary',
    translation_dist: 'translation',
    status_dist: 'status',
    rating_dist: 'rating',
  };
  // Inverse (tab → cacheKey), used to tell the app which distribution to
  // lazily revalidate when the user switches to a tab.
  const PIE_CONTENT_BY_KEY: Record<string, string> = Object.fromEntries(
    Object.entries(PIE_KEY_BY_CONTENT).map(([content, tab]) => [tab, content]),
  );
  const onPieDataUpdate = (e: Event) => {
    if (!document.body.contains(container)) {
      window.removeEventListener(
        'DanbooruInsights:DataUpdated',
        onPieDataUpdate,
      );
      return;
    }
    const {contentType, data} = (e as CustomEvent).detail;
    const key = PIE_KEY_BY_CONTENT[contentType as string];
    if (!key || !pieData[key] || !Array.isArray(data)) return;

    // Normalize the incoming raw distribution exactly like the initial load /
    // fetchDistributionForTab does, so a live-patched tab matches the lazy
    // path (status needs its colour overlay; frequency tabs need value/pct
    // preprocessing).
    const incoming = data as PieTabItem[];
    let next: PieTabItem[];
    if (key === 'status') {
      next = incoming.map((d: PieTabItem) => ({
        ...d,
        color:
          STATUS_COLORS[
            (d as {name?: string}).name as keyof typeof STATUS_COLORS
          ] || '#888',
      }));
    } else if (
      key === 'breasts' ||
      key === 'gender' ||
      key === 'commentary' ||
      key === 'translation'
    ) {
      next = preprocessFrequencyTab(incoming);
    } else {
      next = incoming.map((d: PieTabItem) => ({...d}));
    }

    // Preserve an existing thumbnail when the fresh row lacks one — a transient
    // thumb-fetch miss on revalidate shouldn't blank an already-good thumb.
    const prevByName = new Map(
      pieData[key].map((it: PieTabItem) => [it.name, it]),
    );
    next.forEach((it: PieTabItem) => {
      if (!it.thumb) {
        const prev = prevByName.get(it.name);
        if (prev?.thumb) it.thumb = prev.thumb;
      }
    });

    pieData[key] = next;

    if (currentPieTab === key) {
      // Skip the render itself while the user is exploring a sub-chart so we
      // don't snap the view back to the top-level pie mid-hover — but remember
      // to re-render from the fresh pieData once the sub-chart is dismissed
      // (otherwise exitSubChartMode restores a stale validData snapshot and
      // the tab appears frozen until a full tab switch).
      if (subChartIsActive) {
        pendingFreshRender = true;
        return;
      }
      requestRender();
    }
  };
  window.addEventListener('DanbooruInsights:DataUpdated', onPieDataUpdate, {
    signal,
  });

  // "Updating…" badge: shown while the *current* tab's per-tag counts are
  // being revalidated in the background. The app dispatches PieTabRefreshing
  // with active:true when a tab's revalidate starts and active:false when it
  // settles (changed or not), so a briefly-stale cached count isn't mistaken
  // for the final value. Only the visible tab's state drives the badge.
  const refreshingTabs = new Set<string>();
  // Tabs drawn from estimates while their counts run, with the percent done:
  // the badge gives it, as the loading message does before anything is drawn.
  const countingTabs = new Map<string, number>();
  const updatePieUpdatingBadge = () => {
    // Resolved per call, not captured once: this runs *above* the
    // `container.innerHTML` that creates the badge, so a hoisted reference
    // would be null for the widget's whole life — and the optional chain
    // would swallow it, so the badge simply never appeared. Re-querying also
    // survives any later rebuild of the container's markup.
    const badge = container.querySelector('.di-pie-updating-badge');
    const counted = countingTabs.get(currentPieTab);
    badge?.classList.toggle(
      'is-active',
      counted !== undefined || refreshingTabs.has(currentPieTab),
    );
    const label = badge?.querySelector('.di-pie-updating-label');
    if (label) {
      label.textContent =
        counted === undefined ? 'Updating…' : `Counting · ${counted}%`;
    }
  };
  const onPieTabRefreshing = (e: Event) => {
    if (!document.body.contains(container)) {
      window.removeEventListener(
        'DanbooruInsights:PieTabRefreshing',
        onPieTabRefreshing,
      );
      return;
    }
    const {contentType, active} = (e as CustomEvent).detail;
    const tab = PIE_KEY_BY_CONTENT[contentType as string];
    if (!tab) return;
    if (active) refreshingTabs.add(tab);
    else refreshingTabs.delete(tab);
    if (tab === currentPieTab) updatePieUpdatingBadge();
  };
  window.addEventListener(
    'DanbooruInsights:PieTabRefreshing',
    onPieTabRefreshing,
    {signal},
  );

  /**
   * Handles click events on pie chart slices. Delegates the per-tab
   * URL branching to `buildSearchQuery` so the legend (which links to
   * the same target) and this handler stay in sync.
   */
  const handlePieClick = (d: d3.PieArcDatum<PieSlice>) => {
    const targetName =
      context.targetUser.normalizedName ||
      context.targetUser.name.replace(/ /g, '_') ||
      '';
    const query = buildSearchQuery(
      d.data.details,
      d.data.label,
      targetName,
      currentPieTab,
    );
    if (!query) return;
    window.open(
      `/posts?tags=${encodeURIComponent(query)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  // Thin shim around the module-level renderPieFrame helper; binds the
  // closure state (pieData / currentPieTab / context / handlePieClick) so
  // callers (requestRender, loadTab, the tab-click handler) can keep
  // calling renderPieContent() with no arguments and pick up the latest
  // tab value at call time.
  const renderPieContent = () => {
    renderPieFrame({
      container,
      pieData,
      currentPieTab,
      context,
      handlePieClick,
      sourcesProgress,
      loadFailed: () => dataManager.loadFailed(`${currentPieTab}_dist`),
      retry: () => {
        const tab = currentPieTab;
        delete pieData[tab];
        void loadTab(tab);
      },
      setSubChartActive: active => {
        subChartIsActive = active;
        // Sub-chart just closed and a live-patch arrived while it was open →
        // re-render now from the fresh pieData (supersedes exitSubChartMode's
        // stale validData restore).
        if (!active && pendingFreshRender) {
          pendingFreshRender = false;
          requestRender();
        }
      },
    });
  };

  const updatePieTabs = () => {
    const btns = container.querySelectorAll('.di-pie-tab');
    btns.forEach(btn => {
      const el = btn as HTMLElement;
      const mode = el.getAttribute('data-mode');
      el.setAttribute('aria-pressed', String(mode === currentPieTab));
      if (mode === currentPieTab) {
        el.style.background = 'var(--di-btn-active-bg, #005ac3)';
        el.style.color = 'var(--di-btn-active-text, #fff)';
        el.style.boxShadow =
          '0 1px 3px var(--di-shadow-light, rgba(0,0,0,0.1))';
      } else {
        el.style.background = 'var(--di-bg-tertiary, #f0f0f0)';
        el.style.color = 'var(--di-text-secondary, #666)';
        el.style.boxShadow = 'none';
      }
    });
  };

  // Render initial HTML structure
  container.innerHTML = `
     <div class="di-pie-frame">
         <div class="di-pie-header">
             <div class="di-pie-tabs">
                 <div class="di-pie-tabs-row">
                     <button class="di-pie-tab" data-mode="copyright" title="Uploads by copyright">Copyright</button>
                     <button class="di-pie-tab" data-mode="character" title="Uploads by character">Character</button>
                     <button class="di-pie-tab" data-mode="artist" title="Uploads by artist">Artist</button>
                     <button class="di-pie-tab" data-mode="fav_copyright" title="The user's favorites by copyright">Favorites</button>
                     <button class="di-pie-tab" data-mode="status" title="Uploads by status">Status</button>
                     <button class="di-pie-tab" data-mode="rating" title="Uploads by rating">Rating</button>
                 </div>
                 <div class="di-pie-tabs-row">
                     <button class="di-pie-tab" data-mode="commentary" title="Uploads by commentary">Commentary</button>
                     <button class="di-pie-tab" data-mode="translation" title="Uploads by translation">Translation</button>
                     <button class="di-pie-tab" data-mode="source" title="Uploads by source site">Source</button>
                     <button class="di-pie-tab" data-mode="gender" title="Uploads by gender">Gender</button>
                     <button class="di-pie-tab" data-mode="breasts" style="display:${isNsfwEnabled ? 'block' : 'none'};" title="Uploads by breast size">Breasts</button>
                     <button class="di-pie-tab" data-mode="hair_length" title="Uploads by hair length">Hair length</button>
                     <button class="di-pie-tab" data-mode="hair_color" title="Uploads by hair color">Hair color</button>
                 </div>
             </div>
             <span class="di-pie-updating-badge" title="Refreshing this tab's counts in the background">
                 <span class="di-pie-updating-spin">⟳</span><span class="di-pie-updating-label">Updating…</span>
             </span>
         </div>
         <div class="pie-content di-pie-content" style="display:flex; justify-content:center; align-items:center;">
             Loading...
         </div>
     </div>
  `;

  const loadTab = async (tabName: string) => {
    if (pieData[tabName]) {
      renderPieContent();
      // The pictures the open did not wait for: a top ten changed since the
      // stored pie.
      if (tabName === 'artist') {
        void dataManager.enrichDeferredThumbnails(
          'artist_dist',
          context.targetUser,
        );
      }
      return;
    }

    const pieContent = container.querySelector('.pie-content');
    if (pieContent)
      pieContent.innerHTML = '<div class="di-pie-loading">Loading...</div>';

    // Fav_Copy and the remote Artist tab count one search per candidate
    // at the counts lane's 1 req/s: the wait shows how far they are.
    const onCountProgress = (done: number, total: number) => {
      if (total > 0 && countingTabs.has(tabName)) {
        countingTabs.set(tabName, Math.floor((done / total) * 100));
        updatePieUpdatingBadge();
        return;
      }
      if (currentPieTab !== tabName || pieData[tabName] || total === 0) return;
      const content = container.querySelector('.pie-content');
      if (!content) return;
      let line = content.querySelector('.di-pie-message-progress');
      if (!line) {
        line = document.createElement('div');
        line.className = 'di-pie-message-progress';
        content.querySelector('.di-pie-loading')?.appendChild(line);
      }
      line.textContent = `Counting · ${Math.floor((done / total) * 100)}%`;
    };
    // The remote Artist tab knows the sample's estimates before its counts:
    // it is drawn from them at once, then again from the counts.
    const onEstimate = (items: PieTabItem[]) => {
      if (pieData[tabName] || items.length === 0) return;
      pieData[tabName] = items;
      countingTabs.set(tabName, 0);
      if (currentPieTab !== tabName) return;
      renderPieContent();
      updatePieTabs();
      updatePieUpdatingBadge();
    };
    try {
      const data = await fetchDistributionForTab(
        tabName,
        dataManager,
        context.targetUser,
        firstUploadDate,
        onCountProgress,
        onEstimate,
      );
      // A run that failed after its estimates leaves them on screen.
      if (data.length > 0 || !pieData[tabName]) pieData[tabName] = data;

      if (currentPieTab === tabName) {
        renderPieContent();
        updatePieTabs();
      }
    } catch (e) {
      log.error('Failed to load pie chart data', {error: e});
      if (currentPieTab === tabName) {
        container
          .querySelector('.pie-content')
          ?.replaceChildren(
            loadFailedView('this chart', () => void loadTab(tabName)),
          );
      }
    } finally {
      countingTabs.delete(tabName);
      updatePieUpdatingBadge();
    }
  };

  container.addEventListener('click', e => {
    if ((e.target as HTMLElement).classList.contains('di-pie-tab')) {
      const mode = (e.target as HTMLElement).getAttribute('data-mode') ?? '';
      if (mode && currentPieTab !== mode) {
        currentPieTab = mode;
        updatePieTabs();
        // Ask the app to lazily revalidate this tab's per-tag counts (fire-once
        // in schedulePieRevalidate; a no-op if already fresh or already fired).
        // The "Updating…" badge appears via the PieTabRefreshing echo while it
        // runs. Cached data stays on screen until the fresh value lands.
        const contentKey = PIE_CONTENT_BY_KEY[mode];
        if (contentKey) {
          window.dispatchEvent(
            new CustomEvent('DanbooruInsights:PieTabActivated', {
              detail: {contentType: contentKey},
            }),
          );
        }
        // Reflect the newly-selected tab's background-refresh state.
        updatePieUpdatingBadge();

        const pieContent = container.querySelector(
          '.pie-content',
        ) as HTMLElement | null;
        if (!pieContent) {
          void loadTab(mode);
          return;
        }

        runTabCrossfade({
          pieContent,
          mode,
          loadTab,
          getCurrentTab: () => currentPieTab,
        });
      }
    }
  });

  updatePieTabs();
  void loadTab(currentPieTab);

  // The Source tab waits for the update of the stored posts: it shows the
  // update's progress, and once it has ended the tab is asked again.
  const waitingForSources = () =>
    currentPieTab === 'source' && pieData.source?.length === 0;
  return {
    onStoredPostsProgress: (current: number, total: number) => {
      sourcesProgress = total > 0 ? (current / total) * 100 : 0;
      if (!waitingForSources()) return;
      const line = container.querySelector('.di-pie-message-progress');
      if (line) {
        line.textContent = `Updating stored posts · ${Math.floor(sourcesProgress)}%`;
      } else {
        renderPieContent();
      }
    },
    onStoredPostsFailed: () => {
      sourcesProgress = 'failed';
      if (waitingForSources()) renderPieContent();
    },
    onStoredPostsUpdated: () => {
      sourcesProgress = null;
      if (pieData.source?.length !== 0) return;
      delete pieData.source;
      if (currentPieTab === 'source') void loadTab('source');
    },
    onNsfwChange: (enabled: boolean) => {
      isNsfwEnabled = enabled;
      const boobsBtn = container.querySelector(
        '.di-pie-tab[data-mode="breasts"]',
      ) as HTMLElement;
      if (boobsBtn) {
        boobsBtn.style.display = isNsfwEnabled ? 'block' : 'none';
      }
      if (!isNsfwEnabled && currentPieTab === 'breasts') {
        currentPieTab = 'copyright';
        updatePieTabs();
        void loadTab('copyright');
      }
    },
  };
}
