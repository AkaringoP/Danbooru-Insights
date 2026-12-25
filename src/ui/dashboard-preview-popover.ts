/**
 * Dashboard preview popover (ui primitive).
 *
 * Renders the popover anchored under the analytics icon. Two sections:
 * - **A — recent uploads**: a grid of the user's newest posts (thumbnail +
 *   score/tag label + status border).
 * - **B — activity distribution** (optional): a colour-coded strip of the
 *   user's most-recent 100 activities across feed types, plus a legend.
 *   Loaded in the background so it never blocks section A's render.
 *
 * Data is injected via `fetchPosts` / `fetchActivity` (apps wires them to the
 * data manager) so this module stays free of network/DB concerns.
 *
 * Two open modes (see {@link DashboardPreviewPopover.show}):
 * - **transient** (hover): auto-hides on mouseleave via the icon↔popover
 *   bridge (the caller schedules the hide on the anchor side).
 * - **pinned** (click): stays open until a click-outside, Escape or, on a
 *   touch device, the browser's back (ui/back-entry.ts); then it fades out.
 *
 * Each open reuses a result cached for {@link CACHE_TTL_MS} (avoids a
 * skeleton flash on rapid re-hover); otherwise it fetches fresh, reusing any
 * in-flight fetch. A single generation counter, bumped once per open and on
 * hide, voids stale renders for both sections if the popover re-opens or
 * closes before a fetch resolves.
 *
 * The pure DOM builders/renderers live at module scope (taking elements as
 * arguments); the factory closure owns only mutable state + lifecycle.
 */
import type {
  ActivityDistribution,
  ActivityType,
  PostPreview,
  PostPreviewStatus,
  ProfileSummary,
} from '../types';
import {renderSummaryText} from './profile-summary-view';
import {attachTagRankCards} from './tag-rank-card';
import {createProfileCard, type ProfileCardHeader} from './profile-card-view';
import type {ProfileCardData} from '../core/profile-card';
import type {TagRankCardData} from '../core/tag-uploader-rank';
import {
  ACTIVITY_COLORS,
  ACTIVITY_TYPES,
  STATUS_BORDER_COLORS,
  SUSPICIOUS_SCORE_MAX,
  SUSPICIOUS_UPLOAD_TAGS,
  balancedChunks,
  isMintagged,
  isSuspiciousUpload,
} from '../core/dashboard-preview';
import {
  applyPopoverChrome,
  calcPopoverPositionBelow,
  createClickOutsideHandler,
} from './popover-utils';
import {
  TapTracker,
  createTwoStepTap,
  isTouchDevice,
  type TwoStepTapController,
} from './two-step-tap';
import {createBackEntry} from './back-entry';
import {motionMs} from './motion';
import {resolveEffectiveDashboardTheme} from './theme-palette';
import {
  SettingsManager,
  getNsfwEnabled,
  setNsfwEnabled,
} from '../core/settings';

const POPOVER_WIDTH = 440; // 5 cols × ~80px cells (was 355 → ~63px, too dense)
// Transient dismiss is two-phase: linger fully visible for HIDE_GRACE_MS after
// the cursor leaves (a deliberate grace, not the old 200ms icon→popover bridge),
// then fade out over FADE_MS before display:none. FADE_MS must match the
// `.di-preview-popover` opacity transition in styles.ts.
const HIDE_GRACE_MS = 1000;
const FADE_MS = 350;
const CACHE_TTL_MS = 60_000; // re-hover within this window reuses the result

/** Section A recent uploads: 5 columns × 2 rows. Drives skeleton + slice. */
export const RECENT_POSTS_LIMIT = 10;
/**
 * Section B: activity segments fetched per type and merged for the strip.
 * 200 aligns with the `/posts.json` limit cap that the commentary
 * upload-coupling lookup uses — so even an all-commentary window resolves its
 * post ids in one request, never truncating the filter.
 */
export const ACTIVITY_SEGMENT_LIMIT = 200;

/**
 * Target activity segments per strip row. The strip splits its segments into
 * balanced rows of at most this many ({@link balancedChunks}) and stretches
 * each cell to fill the row, so every row reaches the right edge (no ragged
 * tail). ~80 keeps cells ~4–5px at {@link POPOVER_WIDTH} (200 → 3 full rows).
 */
const ACTIVITY_PER_ROW = 80;

/** Human-readable legend labels per activity type. */
const ACTIVITY_LABELS: Record<ActivityType, string> = {
  upload: 'Uploads',
  edit: 'Tag edits',
  note: 'Notes',
  wiki: 'Wiki',
  artist: 'Artist',
  commentary: 'Commentary',
  pool: 'Pools',
  forum: 'Forum',
  approval: 'Approvals',
  comment: 'Comments',
  appeal: 'Appeals',
  suspicious: 'Suspicious',
};

/** Element refs the factory needs to read/update after construction. */
interface PopoverRefs {
  el: HTMLElement;
  caret: HTMLElement;
  grid: HTMLElement;
  /** Section A's NSFW checkbox — re-synced on each open (shared flag, R-11). */
  nsfwToggle: HTMLInputElement;
  /** Section B strip/legend — null when no `fetchActivity` was provided. */
  strip: HTMLElement | null;
  legend: HTMLElement | null;
  /** Touch legend two-step controller (document listeners) — for disposal. */
  legendTap: TwoStepTapController<string> | null;
  /** "At a glance" text — null when no `fetchSummary` was provided. */
  summary: HTMLElement | null;
  /** The profile card's place — null when no `profileCard` was provided. */
  card: HTMLElement | null;
}

/** Relative "Xm/h/d ago" label for an activity segment's tooltip. */
function relativeTime(ts: number): string {
  const sec = Math.max(0, (Date.now() - ts) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

/** Small uppercase header that names a popover section. */
function makeSectionLabel(text: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'di-preview-section-label';
  el.textContent = text;
  return el;
}

/** Cell-title reason phrases (red/orange). Shared so the abandoned upgrade
 *  pass can swap the mintag reason for the abandoned one in place. */
const REASON_DOWNVOTED = 'heavily downvoted';
const REASON_MINTAG = 'uploader added few tags';
const REASON_ABANDONED = 'abandoned (left untagged)';

/** Section A: one grid cell linking to the post, status border on the thumb. */
function makeCell(post: PostPreview): HTMLElement {
  const cell = document.createElement('a');
  cell.className = 'di-preview-cell';
  cell.href = `${location.origin}/posts/${post.id}`;
  cell.target = '_blank';
  cell.rel = 'noopener';
  cell.dataset.postId = String(post.id); // for the abandoned upgrade pass

  // Label severity: a heavily-downvoted post (red) outranks a merely
  // under-tagged one (orange). A post can be both — red wins.
  const suspicious = isSuspiciousUpload(post);
  const mintagged = !suspicious && isMintagged(post);
  const titleParts: string[] = [];
  if (post.status !== 'active') titleParts.push(post.status);
  if (suspicious) titleParts.push(REASON_DOWNVOTED);
  else if (mintagged) titleParts.push(REASON_MINTAG);
  if (titleParts.length) cell.title = titleParts.join(' · ');

  // Status border wraps only the thumbnail, not the label below it.
  let thumb: HTMLElement;
  if (post.thumbUrl) {
    const img = document.createElement('img');
    img.className = 'di-preview-thumb';
    img.src = post.thumbUrl;
    img.loading = 'lazy';
    img.alt = `post ${post.id}`;
    thumb = img;
  } else {
    thumb = document.createElement('div');
    thumb.className = 'di-preview-thumb--empty';
  }
  thumb.style.borderColor = STATUS_BORDER_COLORS[post.status];
  thumb.dataset.rating = post.rating; // drives the NSFW blur pass (q/e)
  cell.appendChild(thumb);

  const label = document.createElement('div');
  label.className = 'di-preview-label';
  if (suspicious) label.classList.add('di-preview-label--flag');
  else if (mintagged) label.classList.add('di-preview-label--mintag');
  // rating may be '' and generalTags undefined (API omitted the field) — guard
  // both so the cell renders cleanly instead of 'UNDEFINED'/'◫undefined'.
  const ratingPart = post.rating ? `${post.rating.toUpperCase()} ` : '';
  label.textContent = `${ratingPart}▲${post.score} ◫${post.generalTags ?? '?'}`;
  cell.appendChild(label);
  return cell;
}

function renderSkeleton(grid: HTMLElement): void {
  grid.textContent = '';
  for (let i = 0; i < RECENT_POSTS_LIMIT; i++) {
    const cell = document.createElement('div');
    cell.className = 'di-preview-cell di-preview-skeleton';
    grid.appendChild(cell);
  }
}

function renderMessage(grid: HTMLElement, text: string): void {
  grid.textContent = '';
  const msg = document.createElement('div');
  msg.className = 'di-preview-msg';
  msg.textContent = text;
  grid.appendChild(msg);
}

/** Section B loading placeholder: clear + pulse the strip while its fetch runs. */
function showActivityLoading(strip: HTMLElement, legend: HTMLElement): void {
  strip.textContent = '';
  strip.classList.add('di-activity-loading');
  legend.textContent = '';
}

function renderGrid(grid: HTMLElement, posts: PostPreview[]): void {
  if (!posts.length) {
    renderMessage(grid, 'No recent uploads.');
    return;
  }
  grid.textContent = '';
  // Defensive cap so the 5-col grid stays 2 rows even if more are returned.
  for (const post of posts.slice(0, RECENT_POSTS_LIMIT)) {
    grid.appendChild(makeCell(post));
  }
  applyNsfwBlur(grid);
}

/**
 * Background upgrade: re-colours the given posts' labels from orange
 * (mintagged) to red (abandoned) and swaps the title reason in place. Run after
 * the grid renders so the red escalation pops in without blocking section A.
 */
function upgradeAbandonedCells(
  grid: HTMLElement,
  abandonedIds: Set<number>,
): void {
  abandonedIds.forEach(id => {
    const cell = grid.querySelector<HTMLElement>(
      `.di-preview-cell[data-post-id="${id}"]`,
    );
    if (!cell) return;
    const label = cell.querySelector('.di-preview-label');
    if (label) {
      label.classList.remove('di-preview-label--mintag');
      label.classList.add('di-preview-label--flag');
    }
    if (cell.title) {
      cell.title = cell.title.replace(REASON_MINTAG, REASON_ABANDONED);
    }
  });
}

/** Post ids that are mintagged (orange) and not already downvoted (red) — the
 *  candidates the abandoned pass inspects. */
function mintaggedPostIds(posts: PostPreview[]): number[] {
  return posts
    .filter(p => !isSuspiciousUpload(p) && isMintagged(p))
    .map(p => p.id);
}

/**
 * Background pass over the just-rendered grid: resolves which mintagged posts
 * are abandoned and upgrades those labels orange→red. Fire-and-forget (the grid
 * already rendered); `ctx.isCurrent` guards against a stale resolve after the
 * popover closed or reopened. A failed lookup leaves the orange labels as-is.
 */
function runAbandonedPass(
  posts: PostPreview[],
  fetchAbandoned: ((ids: number[]) => Promise<Set<number>>) | undefined,
  ctx: {isCurrent: () => boolean; getGrid: () => HTMLElement | null},
): void {
  if (!fetchAbandoned) return;
  const ids = mintaggedPostIds(posts);
  if (!ids.length) return;
  void fetchAbandoned(ids).then(
    abandoned => {
      const grid = ctx.getGrid();
      if (ctx.isCurrent() && grid) upgradeAbandonedCells(grid, abandoned);
    },
    () => {},
  );
}

/**
 * Blurs q/e thumbnails when the unified NSFW preference is off (the default).
 * Reads {@link getNsfwEnabled} live, so it reflects the current setting on
 * every render and on every toggle. Only the thumbnail blurs — the label stays
 * readable.
 */
function applyNsfwBlur(grid: HTMLElement): void {
  const blur = !getNsfwEnabled();
  grid.querySelectorAll<HTMLElement>('[data-rating]').forEach(thumb => {
    const r = thumb.dataset.rating;
    thumb.classList.toggle(
      'di-preview-thumb--nsfw',
      blur && (r === 'q' || r === 'e'),
    );
  });
}

/**
 * The "NSFW" checkbox for section A's header. Checked ⇔ NSFW shown ⇔ the
 * unified NSFW flag is *on* — the same "Enable NSFW" polarity used by
 * UserAnalyticsApp / TagAnalyticsApp, so it's the familiar behaviour. Unchecked
 * (the default) blurs q/e. Toggling re-runs the blur pass over `grid` and
 * persists the shared flag.
 */
function makeNsfwToggle(grid: HTMLElement): {
  label: HTMLElement;
  checkbox: HTMLInputElement;
} {
  const label = document.createElement('label');
  label.className = 'di-preview-nsfw-toggle';
  label.title = 'Show NSFW thumbnails (rating Q/E)';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = getNsfwEnabled();
  cb.addEventListener('change', () => {
    setNsfwEnabled(cb.checked);
    applyNsfwBlur(grid);
  });
  label.appendChild(cb);
  label.appendChild(document.createTextNode('NSFW'));
  return {label, checkbox: cb};
}

/** One legend row: a swatch + its meaning. */
function legendRow(swatch: HTMLElement, text: string): HTMLElement {
  const row = document.createElement('div');
  row.className = 'di-preview-legend-row';
  swatch.classList.add('di-preview-legend-swatch');
  row.appendChild(swatch);
  const label = document.createElement('span');
  label.textContent = text;
  row.appendChild(label);
  return row;
}

/** Swatch for a thumbnail status border (transparent box with that border). */
function borderSwatch(status: PostPreviewStatus): HTMLElement {
  const s = document.createElement('span');
  s.style.border = `2px solid ${STATUS_BORDER_COLORS[status]}`;
  return s;
}

/** Swatch for a label colour — a ■ wearing the label class (reuses its CSS). */
function labelSwatch(cls: string): HTMLElement {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = '■';
  return s;
}

/** Closers of the tap-toggled "?" tooltips, keyed by their wrap element. */
const tapTooltipClosers = new WeakMap<Element, () => void>();

/**
 * Touch behaviour for a "?" tooltip (desktop reveals it on hover/focus in
 * CSS, gated to `(hover: hover)` so a phone's sticky hover / tap focus can't
 * pin it open). A tap on `icon` toggles `openClass` on `wrap`; while open, a
 * tap anywhere else — the note itself, the rest of the popover, the page —
 * closes it. The outside-tap listener is attached only while open, in the
 * capture phase so taps whose handlers stop propagation still close it, and
 * it drops itself once `wrap` has been re-rendered away.
 * {@link closeTapTooltips} closes it from the popover's `hide()`.
 */
function attachTapTooltip(
  wrap: HTMLElement,
  icon: HTMLElement,
  openClass: string,
): void {
  let onDocClick: ((e: MouseEvent) => void) | null = null;
  const close = () => {
    wrap.classList.remove(openClass);
    if (onDocClick) {
      document.removeEventListener('click', onDocClick, true);
      onDocClick = null;
    }
  };
  icon.addEventListener('click', e => {
    e.stopPropagation();
    e.preventDefault();
    if (onDocClick) {
      close();
      return;
    }
    wrap.classList.add(openClass);
    // Added during this click's target phase, so it only sees later taps.
    onDocClick = ev => {
      if (!wrap.isConnected || !icon.contains(ev.target as Node)) close();
    };
    document.addEventListener('click', onDocClick, true);
  });
  tapTooltipClosers.set(wrap, close);
}

/** Closes every open "?" tooltip inside `root` (popover hide → no stale open). */
function closeTapTooltips(root: Element): void {
  root
    .querySelectorAll('.di-preview-legend-wrap, .di-activity-help')
    .forEach(w => tapTooltipClosers.get(w)?.());
}

/**
 * The "?" colour-legend affordance for section A's header: hovering it (or, on
 * touch, tapping it) reveals what the thumbnail border colours and label
 * colours mean. Pure CSS shows the popup on hover/focus; touch toggles a class.
 * Border swatches reuse {@link STATUS_BORDER_COLORS}; label swatches reuse the
 * `.di-preview-label--*` classes, so the legend can't drift from the real
 * colours.
 */
function makeColorLegend(): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'di-preview-legend-wrap';
  const icon = document.createElement('span');
  icon.className = 'di-preview-legend-icon';
  icon.textContent = '?';
  icon.setAttribute('role', 'button');
  icon.setAttribute('aria-label', 'What the colours mean');
  icon.tabIndex = 0;
  const pop = document.createElement('div');
  pop.className = 'di-preview-legend-pop';
  pop.appendChild(legendRow(borderSwatch('pending'), 'Pending'));
  pop.appendChild(legendRow(borderSwatch('appealed'), 'Appealed'));
  pop.appendChild(legendRow(borderSwatch('flagged'), 'Flagged'));
  pop.appendChild(legendRow(borderSwatch('deleted'), 'Deleted / banned'));
  pop.appendChild(
    legendRow(
      labelSwatch('di-preview-label--mintag'),
      'Mintagged — uploader added few tags',
    ),
  );
  pop.appendChild(
    legendRow(labelSwatch('di-preview-label--flag'), 'Downvoted / abandoned'),
  );
  wrap.appendChild(icon);
  wrap.appendChild(pop);
  // Desktop reveals on hover/focus (CSS). Touch has no hover, so a tap toggles.
  if (isTouchDevice()) {
    attachTapTooltip(wrap, icon, 'di-preview-legend-wrap--open');
  }
  return wrap;
}

/**
 * Section B: the "?" next to the Suspicious legend entry — a short note on
 * what gets re-typed as suspicious (users kept asking). Desktop reveals it on
 * hover/focus (CSS); touch has no hover, so a tap on the "?" toggles it and a
 * tap anywhere else closes it ({@link attachTapTooltip}).
 *
 * It sits *beside* the legend item, not inside it, so the item's delegated
 * handlers (`closest('.di-activity-legend-item')`: click-to-open, the touch
 * two-step, peer-highlight) never see taps on the "?". The note anchors to the
 * legend (`position: relative` there) and spans its full width just above it,
 * so it can't spill off the right edge on a phone or below the popover.
 */
function makeSuspiciousHelp(): HTMLElement {
  const touch = isTouchDevice();
  const wrap = document.createElement('span');
  wrap.className = 'di-activity-help';
  const icon = document.createElement('span');
  icon.className = 'di-preview-legend-icon';
  icon.textContent = '?';
  icon.setAttribute('role', 'button');
  icon.setAttribute('aria-label', 'What Suspicious means');
  icon.tabIndex = 0;
  const note = document.createElement('div');
  note.className = 'di-activity-help-pop';
  note.setAttribute('role', 'tooltip');
  const title = document.createElement('strong');
  title.textContent = 'Suspicious';
  note.appendChild(title);
  const tags = SUSPICIOUS_UPLOAD_TAGS.join(', ');
  note.appendChild(
    document.createTextNode(
      ` — uploads that are deleted, flagged, tagged ${tags}, or scored ` +
        `${SUSPICIOUS_SCORE_MAX} or lower, and comments scored ` +
        `${SUSPICIOUS_SCORE_MAX} or lower. Counted here instead of under ` +
        `Uploads / Comments. ${touch ? 'Tap the label twice' : 'Click the label'} ` +
        'to open those posts.',
    ),
  );
  wrap.appendChild(icon);
  wrap.appendChild(note);
  if (touch) attachTapTooltip(wrap, icon, 'di-activity-help--open');
  return wrap;
}

/**
 * Section B: appends one legend entry. The Suspicious entry is paired with its
 * "?" note in a no-wrap group so the two never land on different rows.
 */
function appendLegendItem(
  legend: HTMLElement,
  item: HTMLElement,
  type: ActivityType,
): void {
  if (type !== 'suspicious') {
    legend.appendChild(item);
    return;
  }
  const group = document.createElement('span');
  group.className = 'di-activity-legend-group';
  group.appendChild(item);
  group.appendChild(makeSuspiciousHelp());
  legend.appendChild(group);
}

/** Section B: a single muted/pulsing message row (empty or error state). */
function renderActivityMessage(
  strip: HTMLElement,
  legend: HTMLElement,
  text: string,
): void {
  strip.classList.remove('di-activity-loading');
  strip.textContent = '';
  legend.textContent = '';
  const msg = document.createElement('div');
  msg.className = 'di-activity-empty';
  msg.textContent = text;
  legend.appendChild(msg);
}

/** Section B: the colour-coded strip (newest→left) plus the per-type legend. */
function renderActivity(
  strip: HTMLElement,
  legend: HTMLElement,
  dist: ActivityDistribution,
  activityHref?: (
    type: ActivityType,
    dist: ActivityDistribution,
  ) => string | undefined,
): void {
  if (!dist.recent.length) {
    renderActivityMessage(strip, legend, 'No recent activity.');
    return;
  }
  strip.classList.remove('di-activity-loading');
  strip.textContent = '';
  legend.textContent = '';
  // recent is most-recent-first; split into balanced rows whose cells stretch
  // to fill the width, so every row reaches the right edge (newest top-left).
  for (const row of balancedChunks(dist.recent, ACTIVITY_PER_ROW)) {
    const rowEl = document.createElement('div');
    rowEl.className = 'di-activity-row';
    for (const seg of row) {
      const cell = document.createElement('div');
      cell.className = 'di-activity-seg';
      if (seg.type === 'suspicious') {
        cell.classList.add('di-activity-seg--flag');
      }
      cell.dataset.type = seg.type; // peer-highlight key (see attachStripHover)
      cell.style.background = ACTIVITY_COLORS[seg.type];
      cell.title = `${ACTIVITY_LABELS[seg.type]} · ${relativeTime(seg.ts)}`;
      rowEl.appendChild(cell);
    }
    strip.appendChild(rowEl);
  }
  for (const type of ACTIVITY_TYPES) {
    const count = dist.counts[type];
    if (!count) continue; // legend lists only types that appear
    const item = document.createElement('span');
    item.className = 'di-activity-legend-item';
    item.dataset.type = type; // peer-highlight key (legend ↔ strip)
    const swatch = document.createElement('span');
    swatch.className = 'di-activity-swatch';
    if (type === 'suspicious') swatch.classList.add('di-activity-seg--flag');
    swatch.style.background = ACTIVITY_COLORS[type];
    item.appendChild(swatch);
    // Text wrapped so the row can reserve its bold width (data-text ghost in
    // CSS) — the peer-highlight bold then never reflows the legend.
    const labelText = `${ACTIVITY_LABELS[type]} ${count}`;
    const text = document.createElement('span');
    text.className = 'di-activity-legend-item__text';
    text.dataset.text = labelText;
    const inner = document.createElement('span');
    inner.textContent = labelText;
    text.appendChild(inner);
    item.appendChild(text);
    // Opens the full Danbooru list for this type (new tab). Desktop: direct
    // click. Touch: the second tap of the legend two-step (attachLegendTwoStep)
    // reads this data-href — so a single tap can't navigate by accident.
    const href = activityHref?.(type, dist);
    if (href) {
      item.classList.add('di-activity-legend-item--link');
      item.title = `Open ${ACTIVITY_LABELS[type]} list`;
      item.dataset.href = href;
      if (!isTouchDevice()) {
        item.addEventListener('click', () =>
          window.open(href, '_blank', 'noopener'),
        );
      }
    }
    appendLegendItem(legend, item, type);
  }
}

/** Section A: render a settled posts fetch — the grid, or a load-error row. */
function renderPostsResult(
  grid: HTMLElement,
  result: PromiseSettledResult<PostPreview[]>,
): void {
  if (result.status === 'fulfilled') renderGrid(grid, result.value);
  else renderMessage(grid, 'Could not load the recent uploads.');
}

/** Section B: render a settled activity fetch — the strip, or an error row. */
function renderActivityResult(
  strip: HTMLElement,
  legend: HTMLElement,
  result: PromiseSettledResult<ActivityDistribution | null>,
  activityHref?: (
    type: ActivityType,
    dist: ActivityDistribution,
  ) => string | undefined,
): void {
  if (result.status === 'fulfilled' && result.value) {
    renderActivity(strip, legend, result.value, activityHref);
  } else {
    renderActivityMessage(strip, legend, 'Activity unavailable.');
  }
}

/**
 * Dims every strip segment whose type differs from `type` (null clears all)
 * and bolds the matching legend label, so the focused activity type's cells
 * and its legend entry highlight together.
 */
function applyPeerHighlight(
  strip: HTMLElement,
  legend: HTMLElement,
  type: string | null,
): void {
  strip.querySelectorAll<HTMLElement>('.di-activity-seg').forEach(s => {
    s.classList.toggle(
      'di-activity-seg--mute',
      type !== null && s.dataset.type !== type,
    );
  });
  legend
    .querySelectorAll<HTMLElement>('.di-activity-legend-item')
    .forEach(i => {
      i.classList.toggle(
        'di-activity-legend-item--active',
        type !== null && i.dataset.type === type,
      );
    });
}

/**
 * Wires the "peer highlight" hover interaction: hovering a strip segment *or* a
 * legend item dims every segment of a different type, so all cells of that
 * activity type light up together. Delegated on the persistent strip/legend
 * elements (survives re-renders); attached once.
 *
 * Pointer events, not mouse events: touch is filtered out by `pointerType` so
 * this can be wired on every device (touch reports `'ontouchstart' in window`
 * even on a mouse machine) without fighting the touch two-step. Mouse/pen get
 * hover + leave-clear; touch goes through {@link attachLegendTwoStep}.
 *
 * `onClear` runs alongside the leave-clear. On a hybrid device (touch + mouse)
 * a mouse pointerleave must also reset the touch two-step controller, else its
 * `active` datum survives the visual clear and the next tap reads as the
 * "second tap" and navigates unexpectedly (R-09).
 */
function attachPeerHighlight(
  strip: HTMLElement,
  legend: HTMLElement,
  onClear?: () => void,
): void {
  // Strip is tiled with ~1px gaps, so it only *sets* on a segment (clearing on
  // those gaps would flicker the dim during a sweep) — pointerleave clears it.
  strip.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const seg = (e.target as HTMLElement).closest<HTMLElement>(
      '.di-activity-seg',
    );
    if (seg && strip.contains(seg)) {
      applyPeerHighlight(strip, legend, seg.dataset.type ?? null);
    }
  });
  // Legend has wide gaps and wraps to multiple rows, so resting between labels
  // is common: pointerover onto a gap reports the bare container → clear, so
  // the bold tracks the native `:hover` underline instead of sticking.
  legend.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const item = (e.target as HTMLElement).closest<HTMLElement>(
      '.di-activity-legend-item',
    );
    const type =
      item && legend.contains(item) ? (item.dataset.type ?? null) : null;
    applyPeerHighlight(strip, legend, type);
  });
  const clear = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    applyPeerHighlight(strip, legend, null);
    onClear?.(); // reset the touch two-step too (hybrid devices — R-09)
  };
  strip.addEventListener('pointerleave', clear);
  legend.addEventListener('pointerleave', clear);
}

/**
 * Touch counterpart to {@link attachPeerHighlight}: a two-step tap on the
 * legend. First tap on a label highlights its type (same dim/bold as hover);
 * a second tap on the same label opens its Danbooru list (the `data-href` the
 * legend stores). Tapping a different label switches; tapping outside resets.
 * Returns the controller so the popover can dispose its document listeners.
 */
function attachLegendTwoStep(
  strip: HTMLElement,
  legend: HTMLElement,
): TwoStepTapController<string> {
  const controller = createTwoStepTap<string>({
    insideElements: () => [legend, strip],
    onFirstTap: type => applyPeerHighlight(strip, legend, type),
    onSecondTap: type => {
      const item = legend.querySelector<HTMLElement>(
        `.di-activity-legend-item[data-type="${type}"]`,
      );
      const href = item?.dataset.href;
      if (href) window.open(href, '_blank', 'noopener');
    },
    onReset: () => applyPeerHighlight(strip, legend, null),
    resetOnScroll: true,
  });
  const tracker = new TapTracker();
  legend.addEventListener('touchstart', e => tracker.onTouchStart(e), {
    passive: true,
  });
  legend.addEventListener('touchmove', e => tracker.onTouchMove(e), {
    passive: true,
  });
  legend.addEventListener(
    'touchend',
    e => {
      if (!tracker.onTouchEnd(e)) return; // a scroll/swipe, not a tap
      const item = (e.target as HTMLElement).closest<HTMLElement>(
        '.di-activity-legend-item',
      );
      const type = item?.dataset.type;
      if (type) controller.tap(type);
    },
    {passive: true},
  );
  return controller;
}

/**
 * Mirrors the dashboard's effective theme onto the popover element. It's
 * appended to `document.body` — outside the dashboard containers that carry
 * `data-di-theme` — so without this it would fall back to light vars on a dark
 * theme. Re-evaluated on every open so a mid-session theme switch is picked up.
 */
function syncPopoverTheme(el: HTMLElement): void {
  const dark =
    resolveEffectiveDashboardTheme(new SettingsManager().getDarkMode()) ===
    'dark';
  if (dark) el.setAttribute('data-di-theme', 'dark');
  else el.removeAttribute('data-di-theme');
}

/** Builds the popover DOM (appended to `document.body`) and returns its refs. */
function buildPopoverDom(opts: {
  hasActivity: boolean;
  hasSummary: boolean;
  hasCard: boolean;
  onEnter: () => void;
  onLeave: () => void;
}): PopoverRefs {
  const el = document.createElement('div');
  el.className = 'di-preview-popover';
  applyPopoverChrome(el, {width: `${POPOVER_WIDTH}px`, zIndex: '10001'});
  el.style.padding = '0'; // the inner body owns padding so the caret straddles
  el.style.display = 'none';

  const caret = document.createElement('div');
  caret.className = 'di-preview-caret';
  el.appendChild(caret);

  const body = document.createElement('div');
  body.className = 'di-preview-body';
  // Top: the profile card (v10 stage 4), redrawn on each open.
  let card: HTMLElement | null = null;
  if (opts.hasCard) {
    card = document.createElement('div');
    card.className = 'di-preview-card';
    body.appendChild(card);
  }
  // Then the newest-200 "At a glance" sentences (dashboard shows lifetime).
  let summary: HTMLElement | null = null;
  if (opts.hasSummary) {
    const section = document.createElement('div');
    section.className = 'di-preview-summary';
    section.appendChild(makeSectionLabel('At a glance · last 200 uploads'));
    summary = document.createElement('div');
    summary.className = 'di-ps-text';
    section.appendChild(summary);
    body.appendChild(section);
  }
  const grid = document.createElement('div');
  grid.className = 'di-preview-grid';
  // Section A header: "Recent uploads" + the NSFW blur toggle (top-right).
  const headA = document.createElement('div');
  headA.className = 'di-preview-section-head';
  headA.appendChild(makeSectionLabel('Recent uploads'));
  headA.appendChild(makeColorLegend());
  const nsfw = makeNsfwToggle(grid);
  headA.appendChild(nsfw.label);
  body.appendChild(headA);
  body.appendChild(grid);

  let strip: HTMLElement | null = null;
  let legend: HTMLElement | null = null;
  let legendTap: TwoStepTapController<string> | null = null;
  if (opts.hasActivity) {
    const section = document.createElement('div');
    section.className = 'di-activity-section';
    section.appendChild(makeSectionLabel('Activity'));
    strip = document.createElement('div');
    strip.className = 'di-activity-strip';
    legend = document.createElement('div');
    legend.className = 'di-activity-legend';
    // Highlight interaction, delegated so it survives re-renders. Mouse/pen
    // hover is always wired (pointer events ignore touch by type); touch
    // additionally gets the two-step tap. Both coexist on hybrid devices, so a
    // mouse leave-clear also resets the two-step controller (R-09); legendTap
    // is captured by closure since it's assigned just below.
    attachPeerHighlight(strip, legend, () => legendTap?.reset());
    if (isTouchDevice()) {
      legendTap = attachLegendTwoStep(strip, legend);
    }
    section.appendChild(strip);
    section.appendChild(legend);
    body.appendChild(section);
  }
  el.appendChild(body);

  // Icon↔popover bridge: keep open while the cursor is over the popover.
  el.addEventListener('mouseenter', opts.onEnter);
  el.addEventListener('mouseleave', opts.onLeave);

  document.body.appendChild(el);
  return {
    el,
    caret,
    grid,
    nsfwToggle: nsfw.checkbox,
    strip,
    legend,
    legendTap,
    summary,
    card,
  };
}

export interface DashboardPreviewPopoverOptions {
  /** The icon element the popover anchors under. */
  anchor: HTMLElement;
  /** Fetches the recent-post previews, newest first. */
  fetchPosts: () => Promise<PostPreview[]>;
  /**
   * Optional: fetches the activity distribution for section B. Omit to render
   * section A only (the strip/legend are not built).
   */
  fetchActivity?: () => Promise<ActivityDistribution>;
  /**
   * Optional: relative Danbooru URL to open when a legend item is clicked
   * (the "see the full list" target for that activity type). Receives the
   * resolved distribution so `suspicious` can link to the exact flagged posts
   * (`dist.suspiciousPostIds`). Returning undefined makes that item
   * non-clickable.
   */
  activityHref?: (
    type: ActivityType,
    dist: ActivityDistribution,
  ) => string | undefined;
  /**
   * Optional background pass: given the mintagged posts' ids, resolves the
   * subset that look "abandoned" (uploaded under-tagged, v2 well after v1).
   * Those cells upgrade from the orange mintag label to the red flag. Omit to
   * skip the escalation (the grid still shows the orange mintag labels).
   */
  fetchAbandoned?: (postIds: number[]) => Promise<Set<number>>;
  /**
   * Optional: builds the newest-200 "At a glance" summary shown at the top.
   * Omit to skip the section.
   */
  fetchSummary?: () => Promise<ProfileSummary>;
  /** Optional: told when the popover opens and when it has closed. */
  onVisibleChange?: (visible: boolean) => void;
  /**
   * Optional: a summary tag's card (its uploader ranking, v10), shown on
   * a hover, a keyboard focus or a first tap of the tag's link.
   */
  loadTagRank?: (tag: string) => Promise<TagRankCardData>;
  /**
   * Optional: the profile card at the top (v10 stage 4) — what the page
   * says, drawn at once, and the rest, loaded.
   */
  profileCard?: {
    header: () => ProfileCardHeader;
    load: () => Promise<ProfileCardData>;
  };
  /**
   * Optional: where an open says that it is loading. With it, the popover
   * opens once every section is ready, whole (or after {@link READY_CAP_MS},
   * with what it has), and is told here of each section that arrives; null
   * when it opens or the open is given up.
   */
  onLoading?: (progress: PreviewLoading | null) => void;
}

/** How far an open that loads first has come. */
export interface PreviewLoading {
  done: number;
  total: number;
  /** A section still loading ("the profile card"), or null. */
  waiting: string | null;
}

export interface DashboardPreviewPopover {
  /** Open the popover. `pinned` (click) stays open; otherwise transient. */
  show(opts?: {pinned?: boolean}): void;
  /**
   * Close immediately. `keepEntry`: the dashboard opens next and takes over
   * the history entry a touch device's pinned popover has.
   */
  hide(opts?: {keepEntry?: boolean}): void;
  /** Close after a short grace delay; no-op while pinned. */
  scheduleHide(): void;
  /**
   * Cancel a pending hide/fade and un-dim. Called when the cursor returns to
   * the *anchor* (the popover element wires this itself) so a re-hover during
   * the grace/fade window keeps the open popover alive instead of letting it
   * close and re-load (R-04).
   */
  keepOpen(): void;
  /** Remove the popover element and detach all listeners. */
  destroy(): void;
}

/** A TTL-cached, in-flight-deduped wrapper around one fetch function. */
interface CachedFetcher<T> {
  /** The cached value if still fresh, else null (for a sync, skeleton-free render). */
  peekFresh(): T | null;
  /** Resolve from a fresh cache or a deduped in-flight fetch; refreshes the cache. */
  get(): Promise<T>;
}

/**
 * Top "At a glance" section — independent of the A/B load strategy (it is
 * just text). A fresh cache renders synchronously; otherwise a placeholder
 * until the summary resolves, dropped if this open is no longer current.
 */
function loadSummary(
  fetcher: CachedFetcher<ProfileSummary>,
  box: HTMLElement,
  isCurrent: () => boolean,
  ready?: PromiseSettledResult<ProfileSummary>,
): void {
  const show = (r: PromiseSettledResult<ProfileSummary>) => {
    if (r.status === 'rejected') box.textContent = 'Summary unavailable.';
    else if (r.value.lines.length) renderSummaryText(box, r.value);
    else box.textContent = 'No recent uploads to summarise.';
  };
  const known = knownResult(fetcher, ready);
  if (known) {
    show(known);
    return;
  }
  box.textContent = 'Summarising recent uploads…';
  void settled(fetcher.get()).then(r => {
    if (isCurrent()) show(r);
  });
}

/**
 * The profile card: drawn at once from the page's facts, then filled from a
 * fresh cache at once or when the load resolves, unless this open is over.
 */
function loadCard(
  fetcher: CachedFetcher<ProfileCardData>,
  host: HTMLElement,
  header: ProfileCardHeader,
  isCurrent: () => boolean,
  ready?: PromiseSettledResult<ProfileCardData>,
): void {
  const view = createProfileCard(header);
  host.replaceChildren(view.el);
  const show = (r: PromiseSettledResult<ProfileCardData>) =>
    r.status === 'fulfilled' ? view.fill(r.value) : view.fail();
  const known = knownResult(fetcher, ready);
  if (known) {
    show(known);
    return;
  }
  void settled(fetcher.get()).then(r => {
    if (isCurrent()) show(r);
  });
}

/**
 * The two sections above the grid: the profile card and At a glance, each
 * from its own cached fetcher, dropped if the open is no longer current.
 */
function loadTopSections(
  refs: PopoverRefs,
  fetchers: {
    cardFetcher: CachedFetcher<ProfileCardData> | null;
    summaryFetcher: CachedFetcher<ProfileSummary> | null;
  },
  options: DashboardPreviewPopoverOptions,
  isCurrent: () => boolean,
  ready: ReadySections = {},
): void {
  const {cardFetcher, summaryFetcher} = fetchers;
  if (cardFetcher && refs.card && options.profileCard) {
    const header = options.profileCard.header();
    loadCard(cardFetcher, refs.card, header, isCurrent, ready.card);
  }
  if (summaryFetcher && refs.summary) {
    loadSummary(summaryFetcher, refs.summary, isCurrent, ready.summary);
  }
}

/** A promise's outcome, never a rejection. */
function settled<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
  return Promise.allSettled([promise]).then(([result]) => result);
}

/** What a section draws without waiting: what was loaded for it, or a fresh cache. */
function knownResult<T>(
  fetcher: CachedFetcher<T>,
  ready?: PromiseSettledResult<T>,
): PromiseSettledResult<T> | null {
  if (ready) return ready;
  const fresh = fetcher.peekFresh();
  return fresh === null ? null : {status: 'fulfilled', value: fresh};
}

/** How long an open waits for its sections before it opens anyway. */
export const READY_CAP_MS = 15_000;
/** How long it then waits for the pictures it is about to draw. */
export const PICTURES_CAP_MS = 2500;

/** The sections loaded before an open, each as it settled. */
interface ReadySections {
  card?: PromiseSettledResult<ProfileCardData>;
  summary?: PromiseSettledResult<ProfileSummary>;
  posts?: PromiseSettledResult<PostPreview[]>;
  activity?: PromiseSettledResult<ActivityDistribution>;
}

/** Resolves with `work`, or after `ms` without it. */
function withCap(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    void work.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Has the browser fetch the pictures, so that they are drawn at once. */
function preloadPictures(urls: string[]): Promise<void> {
  const loads = urls.map(
    url =>
      new Promise<void>(resolve => {
        const img = new Image();
        img.onload = img.onerror = () => resolve();
        img.src = url;
      }),
  );
  return withCap(Promise.all(loads), PICTURES_CAP_MS);
}

/** The pictures the loaded sections will draw. */
function picturesOf(ready: ReadySections): string[] {
  const urls: string[] = [];
  if (ready.card?.status === 'fulfilled') {
    urls.push(ready.card.value.background?.url ?? '');
  }
  if (ready.posts?.status === 'fulfilled') {
    urls.push(...ready.posts.value.map(post => post.thumbUrl));
  }
  return urls.filter(url => url !== '');
}

type PopoverFetchers = ReturnType<typeof createPopoverFetchers>;

/** Whether every section can be drawn at once, from its fresh cache. */
function allFresh(fetchers: PopoverFetchers): boolean {
  return Object.values(fetchers).every(f => !f || f.peekFresh() !== null);
}

/**
 * Loads every section before an open, telling `onProgress` of each that
 * settles. `ready` fills as they do; `all` resolves once they all have and
 * their pictures are in the browser's cache.
 */
function loadSections(
  fetchers: PopoverFetchers,
  onProgress: (progress: PreviewLoading) => void,
): {ready: ReadySections; all: Promise<void>} {
  const ready: ReadySections = {};
  const waiting = new Set<string>();
  let total = 0;
  const report = () =>
    onProgress({
      done: total - waiting.size,
      total,
      waiting: [...waiting][0] ?? null,
    });
  const load = <T>(
    name: string,
    fetcher: CachedFetcher<T> | null,
    keep: (result: PromiseSettledResult<T>) => void,
  ): Promise<void> | null => {
    if (!fetcher) return null;
    total++;
    waiting.add(name);
    return settled(fetcher.get()).then(result => {
      keep(result);
      waiting.delete(name);
      report();
    });
  };
  const jobs = [
    load('the profile card', fetchers.cardFetcher, r => (ready.card = r)),
    load('the summary', fetchers.summaryFetcher, r => (ready.summary = r)),
    load('the recent uploads', fetchers.postsFetcher, r => (ready.posts = r)),
    load('the activity', fetchers.activityFetcher, r => (ready.activity = r)),
  ];
  report();
  const all = Promise.all(jobs).then(() => preloadPictures(picturesOf(ready)));
  return {ready, all};
}

/**
 * The popover's per-section cached fetchers. An empty result is never cached
 * (an error degrades to one — see createCachedFetcher); a real empty just
 * re-fetches cheaply on the next open.
 */
function createPopoverFetchers(options: DashboardPreviewPopoverOptions) {
  const {fetchPosts, fetchActivity, fetchSummary} = options;
  return {
    postsFetcher: createCachedFetcher(
      fetchPosts,
      CACHE_TTL_MS,
      posts => posts.length > 0,
    ),
    activityFetcher: fetchActivity
      ? createCachedFetcher(
          fetchActivity,
          CACHE_TTL_MS,
          dist => dist.recent.length > 0,
        )
      : null,
    summaryFetcher: fetchSummary
      ? createCachedFetcher(fetchSummary, CACHE_TTL_MS, s => s.lines.length > 0)
      : null,
    // A card with a lost part is shown but asked again on the next open.
    cardFetcher: options.profileCard
      ? createCachedFetcher(
          options.profileCard.load,
          CACHE_TTL_MS,
          c => !c.partial,
        )
      : null,
  };
}

/**
 * Wraps `fetchFn` with a single-slot {@link ttlMs} cache and in-flight dedup —
 * the shared engine behind sections A and B so the popover's load paths don't
 * each re-implement the bookkeeping.
 *
 * `isCacheable` gates what gets stored (default: everything). Both fetch
 * methods swallow network errors into an *empty* result (`[]` / an empty
 * distribution) rather than rejecting, so without this an offline blip would
 * pin a false-empty for the full TTL — re-hover after the API recovers would
 * still show nothing (R-05). Passing `v => v.length > 0` (or the distribution
 * equivalent) means an empty result is never cached: the next open re-fetches
 * and recovers. A genuinely-empty user just re-fetches each open — cheap.
 */
function createCachedFetcher<T>(
  fetchFn: () => Promise<T>,
  ttlMs: number,
  isCacheable: (value: T) => boolean = () => true,
): CachedFetcher<T> {
  let cached: T | null = null;
  let cachedTs = 0;
  let inflight: Promise<T> | null = null;
  const isFresh = () => cached !== null && Date.now() - cachedTs < ttlMs;
  return {
    peekFresh: () => (isFresh() ? cached : null),
    get() {
      if (isFresh()) return Promise.resolve(cached as T);
      let pending = inflight;
      if (!pending) {
        pending = fetchFn();
        inflight = pending;
        const settled = pending;
        const clear = () => {
          if (inflight === settled) inflight = null;
        };
        void pending.then(clear, clear);
      }
      return pending.then(value => {
        if (isCacheable(value)) {
          cached = value;
          cachedTs = Date.now();
        }
        return value;
      });
    },
  };
}

/**
 * Idempotent start/stop wrapper around a `window` resize listener. The preview
 * popover re-runs its placement through this while open: rotating a phone
 * fires `resize`, and without it a popover opened in landscape kept its 440px
 * width after turning to portrait (spilling past the right edge again) while
 * the page reflow left the caret pointing at the icon's old spot. Browsers
 * dispatch `resize` at most once per frame and placement is a rect read +
 * three style writes, so there is no extra throttling.
 */
function createResizeWatcher(onResize: () => void): {
  start(): void;
  stop(): void;
} {
  let attached = false;
  return {
    start() {
      if (attached) return;
      attached = true;
      window.addEventListener('resize', onResize);
    },
    stop() {
      if (!attached) return;
      attached = false;
      window.removeEventListener('resize', onResize);
    },
  };
}

/**
 * The summary's tag cards, wired while the popover is shown: the card goes
 * inside the popover, so the pointer on it keeps the popover open.
 */
function createRankCardSlot(load?: (tag: string) => Promise<TagRankCardData>) {
  let handle: {destroy(): void} | null = null;
  return {
    open(refs: PopoverRefs): void {
      if (!load || !refs.summary || handle) return;
      handle = attachTagRankCards(refs.summary, {load, cardHost: refs.el});
    },
    close(): void {
      handle?.destroy();
      handle = null;
    },
  };
}

/**
 * Whether a click leaves the page (a link, a form's button): going back in
 * the history at the same time could call that off.
 */
function leavesPage(e: MouseEvent): boolean {
  if (e.defaultPrevented || !(e.target instanceof Element)) return false;
  const button = e.target.closest<HTMLButtonElement>('button, input');
  return (
    !!e.target.closest('a[href]:not([target="_blank"])') ||
    (button?.type === 'submit' && !!button.form)
  );
}

/**
 * What closes a pinned popover besides the back button: a click outside it
 * and its anchor (passed on), and Escape.
 */
function createDismissers(
  anchor: HTMLElement,
  dismiss: (e?: MouseEvent) => void,
) {
  let listening: AbortController | null = null;
  const stop = () => {
    listening?.abort();
    listening = null;
  };
  return {
    stop,
    start(popover: HTMLElement) {
      stop();
      const {signal} = (listening = new AbortController());
      // Deferred so the opening click doesn't immediately close it.
      setTimeout(() => {
        if (signal.aborted) return;
        document.addEventListener(
          'click',
          e =>
            createClickOutsideHandler(popover, () => dismiss(e), {
              ignore: anchor,
            })(e),
          {signal},
        );
      }, 0);
      document.addEventListener(
        'keydown',
        e => {
          if (e.key === 'Escape') dismiss();
        },
        {signal},
      );
    },
  };
}

export function createDashboardPreviewPopover(
  options: DashboardPreviewPopoverOptions,
): DashboardPreviewPopover {
  const {anchor, fetchActivity, activityHref, fetchAbandoned, fetchSummary} =
    options;

  let refs: PopoverRefs | null = null;
  const rankCards = createRankCardSlot(options.loadTagRank);
  let pinned = false;
  let visible = false;
  /** Dismissed and fading out: a pointer on it does not bring it back. */
  let dismissed = false;
  let generation = 0;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  /** An open is loading its sections and has not shown the popover yet. */
  let preparing = false;
  const fetchers = createPopoverFetchers(options);
  const {postsFetcher, activityFetcher, summaryFetcher, cardFetcher} = fetchers;
  const dismissers = createDismissers(anchor, e => dismiss(e));
  // Started in show(), stopped in hide(): only listens while visible.
  const viewport = createResizeWatcher(() => reposition());
  const backEntry = createBackEntry(() => dismiss());

  function cancelHideTimer(): void {
    if (hideTimer !== null) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
  }

  function hide(opts?: {keepEntry?: boolean}): void {
    cancelHideTimer();
    dismissers.stop();
    if (opts?.keepEntry) backEntry.release();
    else backEntry.drop();
    dismissed = false;
    viewport.stop();
    if (preparing) options.onLoading?.(null);
    if (visible || preparing) options.onVisibleChange?.(false);
    preparing = false;
    visible = false;
    pinned = false;
    generation++; // void any pending render
    rankCards.close();
    if (refs) {
      refs.el.style.display = 'none';
      refs.el.classList.remove('di-preview-popover--fading'); // reset for re-show
      closeTapTooltips(refs.el); // the DOM is reused: don't reopen with one up
    }
  }

  /** Cursor returned to the popover: abort a pending hide/fade and un-dim. */
  function keepOpen(): void {
    if (dismissed) return;
    cancelHideTimer();
    if (refs) refs.el.classList.remove('di-preview-popover--fading');
  }

  /** Grace elapsed: start the opacity fade, then display:none once it ends. */
  function startFadeOut(): void {
    hideTimer = null;
    if (pinned || !refs || !visible) return;
    refs.el.classList.add('di-preview-popover--fading');
    hideTimer = setTimeout(hide, motionMs(FADE_MS));
  }

  /** The viewer closes the pinned popover: it fades out at once. */
  function dismiss(e?: MouseEvent): void {
    if (dismissed || !visible) return;
    dismissers.stop();
    if (e && leavesPage(e)) backEntry.release();
    else backEntry.drop();
    rankCards.close();
    cancelHideTimer();
    pinned = false;
    dismissed = true;
    startFadeOut();
  }

  function scheduleHide(): void {
    if (pinned || dismissed) return;
    // The pointer left before a hover's open was ready: nothing to fade.
    if (preparing) {
      hide();
      return;
    }
    cancelHideTimer();
    hideTimer = setTimeout(startFadeOut, HIDE_GRACE_MS);
  }

  function reposition(): void {
    if (!refs) return;
    const pos = calcPopoverPositionBelow(anchor, POPOVER_WIDTH);
    // Narrow viewports (phone portrait) get a width shrunk to fit; the grid
    // and strip are fluid, so the content reflows instead of being clipped.
    refs.el.style.width = `${pos.width}px`;
    refs.el.style.top = `${pos.top}px`;
    refs.el.style.left = `${pos.left}px`;
    refs.caret.style.left = `${pos.caretLeft}px`;
  }

  // Background abandoned pass, bound to this open's generation (see
  // runAbandonedPass) — stale resolves after a close/reopen are dropped.
  const enhanceAbandoned = (gen: number, posts: PostPreview[]) =>
    runAbandonedPass(posts, fetchAbandoned, {
      isCurrent: () => gen === generation && visible,
      getGrid: () => refs?.grid ?? null,
    });

  function loadPosts(gen: number, ready?: ReadySections['posts']): void {
    if (!refs) return;
    const grid = refs.grid;
    const show = (result: PromiseSettledResult<PostPreview[]>) => {
      renderPostsResult(grid, result);
      if (result.status === 'fulfilled') enhanceAbandoned(gen, result.value);
    };
    // Serve a fresh cache synchronously — avoids a skeleton flash on rapid
    // re-hover. The popover only ever shows one user, so a single slot.
    const known = knownResult(postsFetcher, ready);
    if (known) {
      show(known);
      return;
    }
    renderSkeleton(grid);
    void settled(postsFetcher.get()).then(result => {
      if (gen === generation && visible) show(result);
    });
  }

  function loadActivity(gen: number, ready?: ReadySections['activity']): void {
    if (!activityFetcher || !refs || !refs.strip || !refs.legend) return;
    const {strip, legend} = refs;
    const known = knownResult(activityFetcher, ready);
    if (known) {
      renderActivityResult(strip, legend, known, activityHref);
      return;
    }
    showActivityLoading(strip, legend);
    void settled(activityFetcher.get()).then(result => {
      if (gen === generation && visible) {
        renderActivityResult(strip, legend, result, activityHref);
      }
    });
  }

  /**
   * An open with somewhere to say it is loading: the sections are loaded
   * first and the popover opens whole. A section still out at
   * {@link READY_CAP_MS} loads in the open popover. A hover's open is given
   * up when the pointer leaves (`scheduleHide`); what it asked for stays
   * asked, so the next one is the quicker.
   */
  async function openWhenReady(toPin: boolean): Promise<void> {
    preparing = true;
    pinned = toPin;
    cancelHideTimer();
    const gen = ++generation;
    options.onVisibleChange?.(true);
    const {ready, all} = loadSections(fetchers, progress => {
      if (preparing && gen === generation) options.onLoading?.(progress);
    });
    await withCap(all, READY_CAP_MS);
    if (!preparing || gen !== generation) return;
    preparing = false;
    options.onLoading?.(null);
    open(pinned, ready);
  }

  function show(opts?: {pinned?: boolean}): void {
    const toPin = opts?.pinned ?? false;
    // An open is on its way: a press pins the one a hover began.
    if (preparing) {
      pinned ||= toPin;
      return;
    }
    if (!visible && options.onLoading && !allFresh(fetchers)) {
      void openWhenReady(toPin);
      return;
    }
    open(toPin);
  }

  function open(toPin: boolean, ready: ReadySections = {}): void {
    pinned = toPin;
    if (!refs) {
      refs = buildPopoverDom({
        hasActivity: !!fetchActivity,
        hasSummary: !!fetchSummary,
        hasCard: !!cardFetcher,
        onEnter: keepOpen,
        onLeave: scheduleHide,
      });
    }
    refs.el.classList.remove('di-preview-popover--fading'); // crisp re-show
    syncPopoverTheme(refs.el);
    // The NSFW flag is shared, so another component may have flipped it since
    // this popover was built. The blur itself is already live (applyNsfwBlur
    // reads the flag per render), but the checkbox could be stale (R-11).
    refs.nsfwToggle.checked = getNsfwEnabled();
    refs.el.style.display = 'block';
    visible = true;
    dismissed = false;
    if (pinned && isTouchDevice()) backEntry.take();
    options.onVisibleChange?.(true);
    cancelHideTimer();
    // One generation per open guards stale renders for both sections.
    const gen = ++generation;
    reposition();
    viewport.start();
    if (pinned) dismissers.start(refs.el);
    else dismissers.stop();
    rankCards.open(refs);
    const isCurrent = () => gen === generation && visible;
    loadTopSections(
      refs,
      {cardFetcher, summaryFetcher},
      options,
      isCurrent,
      ready,
    );
    loadPosts(gen, ready.posts);
    loadActivity(gen, ready.activity);
  }

  function destroy(): void {
    hide();
    if (refs) {
      refs.legendTap?.destroy(); // drop the touch controller's document listeners
      refs.el.remove();
      refs = null;
    }
  }

  return {show, hide, scheduleHide, keepOpen, destroy};
}
