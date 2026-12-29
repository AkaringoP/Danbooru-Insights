/**
 * Shared chrome utilities for body-attached popovers.
 *
 * These were extracted from inline implementations that lived in two app
 * orchestration files plus two ui/ popovers. The position formula and the
 * click-outside listener shape were near-identical across sites; the only
 * meaningful per-site differences are (a) which neighbouring elements
 * should be treated as "inside" (the toggle button, sibling popovers) and
 * (b) which event to listen on (`click` vs `mousedown`). Both are exposed
 * as caller-provided knobs so each call site keeps its native behaviour.
 *
 * No external imports: this module only consumes DOM APIs.
 */

/**
 * What to add to a viewport coordinate (a `getBoundingClientRect` edge, a
 * pointer's `clientX` / `clientY`) for the `left` / `top` of an absolutely
 * positioned child of `<body>`.
 *
 * Normally the page's scroll: such a child is placed from the page's
 * origin. While a dashboard is open the body is `position: fixed` with
 * `top: -<the scroll at the open>` (`core/scroll-lock.ts`): the body's own
 * box is then what the child is placed from, and the window's scroll reads
 * 0, so a tooltip placed by the scroll stood that many px above its
 * target (a dashboard opened by itself after a sync, the profile scrolled
 * meanwhile). A positioned body is measured instead, whatever positioned
 * it. Every position on `<body>` that can show over a dashboard goes
 * through here, pointer positions included (`pageX` is `clientX` plus the
 * window's scroll, wrong in the same way).
 */
export function bodyOffset(): {top: number; left: number} {
  const body = document.body;
  const position = getComputedStyle(body).position;
  if (position && position !== 'static') {
    const rect = body.getBoundingClientRect();
    // `0 - x`, not `-x`: an unmoved edge gives 0, never -0.
    return {
      top: 0 - rect.top - body.clientTop,
      left: 0 - rect.left - body.clientLeft,
    };
  }
  return {
    top: window.pageYOffset || document.documentElement.scrollTop,
    left: window.pageXOffset || document.documentElement.scrollLeft,
  };
}

/**
 * Document-coordinate position for a popover anchored to the right edge
 * of `target`, with a 10px gap. The returned `top`/`left` already include
 * page scroll offset, so they can be assigned directly to `style.top` /
 * `style.left`.
 */
export function calcPopoverPosition(target: Element): {
  top: number;
  left: number;
} {
  const rect = target.getBoundingClientRect();
  const {top: scrollTop, left: scrollLeft} = bodyOffset();
  return {
    top: rect.top + scrollTop,
    left: rect.right + scrollLeft + 10,
  };
}

/**
 * Places a popover already in the document to the right of `target`
 * ({@link calcPopoverPosition}) when it fits in the window there, and
 * otherwise below it, clamped to the window and narrowed to it when wider
 * ({@link calcPopoverPositionBelow}): the settings popovers open by a ⚙
 * that sits halfway across a phone's screen, and to its right they ran
 * past the edge, where the page does not scroll. Reads the popover's
 * width as drawn (padding and border included) and sets its `top`,
 * `left` and, when narrowed, `width` (content-box: the frame taken off).
 */
export function placePopoverBeside(popover: HTMLElement, target: Element) {
  const outer = popover.offsetWidth;
  const beside = calcPopoverPosition(target);
  const viewportWidth =
    document.documentElement.clientWidth || window.innerWidth;
  const scrollLeft = bodyOffset().left;
  if (beside.left - scrollLeft + outer <= viewportWidth - 8) {
    popover.style.top = `${beside.top}px`;
    popover.style.left = `${beside.left}px`;
    return;
  }
  const below = calcPopoverPositionBelow(target, outer);
  popover.style.top = `${below.top}px`;
  popover.style.left = `${below.left}px`;
  if (below.width < outer) {
    // Border (offset − client width) and padding come on top of `width`.
    const style = getComputedStyle(popover);
    const frame =
      outer -
      popover.clientWidth +
      (parseFloat(style.paddingLeft) || 0) +
      (parseFloat(style.paddingRight) || 0);
    popover.style.width = `${Math.max(0, below.width - frame)}px`;
  }
}

/**
 * Keeps a placed popover's end on the screen: one taller than the room under
 * its top scrolls inside. For a popover over an open dashboard, where the
 * page behind does not scroll and what runs past the edge is out of reach.
 */
export function fitPopoverHeight(popover: HTMLElement) {
  const room = window.innerHeight - popover.getBoundingClientRect().top - 8;
  const outer = popover.offsetHeight;
  if (outer <= room) return;
  // Content-box: the padding and border come on top of `max-height`.
  const frame = outer - (parseFloat(getComputedStyle(popover).height) || outer);
  popover.style.maxHeight = `${Math.max(0, room - frame)}px`;
  popover.classList.add('di-popover--scrolls');
}

/**
 * Document-coordinate position for a popover placed **below** `target`
 * with an 8px gap, **horizontally centred** in the viewport. Used for
 * touch / narrow-viewport layouts where the right-edge placement from
 * `calcPopoverPosition` spills past the viewport edge (the page disables
 * horizontal scrolling on mobile, so the spill is unreachable).
 *
 * `popoverWidth` is the popover's measured width (after CSS clamps): the
 * caller is expected to do an initial paint at opacity:0, then read
 * `el.getBoundingClientRect().width` to pass it in. `left` is clamped to a
 * minimum of 8px from the viewport's left edge so very wide popovers on
 * very narrow screens still have a visible side margin.
 */
export function calcPopoverPositionBelowCentered(
  target: Element,
  popoverWidth: number,
): {top: number; left: number} {
  const rect = target.getBoundingClientRect();
  const {top: scrollTop, left: scrollLeft} = bodyOffset();
  const centeredLeft = (window.innerWidth - popoverWidth) / 2;
  return {
    top: rect.bottom + scrollTop + 8,
    left: scrollLeft + Math.max(8, centeredLeft),
  };
}

/**
 * Document-coordinate position for a popover placed **below** `target`
 * (8px gap), left-aligned to the target but clamped so a `popoverWidth`-wide
 * popover stays within the viewport (8px side margins). Used by the
 * dashboard preview popover, which mimics Danbooru's native user card
 * (below the anchor with an upward caret).
 *
 * On a viewport narrower than `popoverWidth` + margins (phones in portrait:
 * a 440px popover on a ~412px screen) no `left` keeps the popover inside, so
 * the width itself is shrunk to the viewport minus the margins. The clamped
 * value comes back as `width`; callers assign it to `style.width` so the
 * element matches the geometry the caret was computed against.
 *
 * The viewport width is `documentElement.clientWidth`, not `innerWidth`. On
 * mobile Chrome a popover that is wider than the screen for even one frame
 * (it opens at its full width, before this runs) makes the browser widen
 * the layout to show it, and `innerWidth` then reports the inflated width
 * (436 on a 412px phone, measured). Sizing against that keeps the popover
 * too wide, so the inflation never goes away. `clientWidth` is the layout
 * viewport (and excludes a desktop scrollbar); `innerWidth` is only the
 * fallback where it reads 0 (jsdom).
 *
 * Also returns `caretLeft`: the x-offset **within the popover** for an
 * upward caret pointing at the target's horizontal centre, clamped so the
 * caret stays inside the popover body.
 */
export function calcPopoverPositionBelow(
  target: Element,
  popoverWidth: number,
): {top: number; left: number; caretLeft: number; width: number} {
  const rect = target.getBoundingClientRect();
  const {top: scrollTop, left: scrollLeft} = bodyOffset();

  const viewportWidth =
    document.documentElement.clientWidth || window.innerWidth;
  const margin = 8;
  const caretHalf = 7; // half the caret's visual width
  const width = Math.max(
    2 * caretHalf,
    Math.min(popoverWidth, viewportWidth - 2 * margin),
  );
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const viewportLeft = Math.min(Math.max(margin, rect.left), maxLeft);
  const top = rect.bottom + scrollTop + margin;
  const left = viewportLeft + scrollLeft;

  const anchorCenter = rect.left + rect.width / 2;
  const caretLeft = Math.min(
    Math.max(caretHalf, anchorCenter - viewportLeft),
    width - caretHalf,
  );

  return {top, left, caretLeft, width};
}

/**
 * Document-coordinate position for a tooltip placed **above** `target`
 * (8px gap) and centred on it, clamped so a `width`-wide tooltip keeps 8px
 * from either side of the viewport. `width` and `height` are the tooltip's
 * measured size. Used by the user dashboard's monthly chart, whose tooltip
 * stands over the month's bar.
 */
export function calcTooltipPositionAbove(
  target: Element,
  width: number,
  height: number,
): {top: number; left: number} {
  const rect = target.getBoundingClientRect();
  const {top: scrollTop, left: scrollLeft} = bodyOffset();
  const viewportWidth =
    document.documentElement.clientWidth || window.innerWidth;
  const margin = 8;
  const centred = rect.left + rect.width / 2 - width / 2;
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  return {
    top: rect.top + scrollTop - height - margin,
    left: Math.min(Math.max(margin, centred), maxLeft) + scrollLeft,
  };
}

/**
 * Document-coordinate position for a tooltip beside a pointer (a mouse or a
 * finger, whose `pageX` / `pageY` are document coordinates): to its right
 * where there is room, otherwise above it and centred on it, kept 5px from
 * either side of the window and from its top. The graph's right-most days
 * are closer to a phone's edge than half a tooltip, so centring alone cut
 * it off there.
 */
export function calcTooltipPositionByPointer(
  pointer: {pageX: number; pageY: number},
  width: number,
  height: number,
): {top: number; left: number} {
  const viewportWidth =
    document.documentElement.clientWidth || window.innerWidth;
  const margin = 5;
  const minTop = window.scrollY + margin;
  const minLeft = window.scrollX + margin;
  const right = window.scrollX + viewportWidth;
  const beside = pointer.pageX + 10;
  if (beside + width <= right - 20) {
    return {top: Math.max(minTop, pointer.pageY - 28), left: beside};
  }
  const centred = pointer.pageX - width / 2;
  return {
    top: Math.max(minTop, pointer.pageY - height - 15),
    left: Math.max(minLeft, Math.min(centred, right - width - margin)),
  };
}

export interface ClickOutsideOptions {
  /**
   * Elements (in addition to `container`) whose clicks should NOT trigger
   * `onClose`. Typically the toggle button that opened the popover, or a
   * sibling popover that should share the same outside region. A single
   * element or an array.
   */
  ignore?: Element | Element[] | null;
}

/**
 * Builds (but does not attach) a `(MouseEvent) => void` handler that
 * invokes `onClose` when the click target is outside `container` and any
 * `ignore` elements. The caller is responsible for `document.addEventListener`
 * and `document.removeEventListener`.
 *
 * Why the caller manages attachment: the existing inline sites do this in
 * different ways: some defer with `setTimeout(0)` to avoid an immediate
 * self-close from the opening click, some use a longer delay (100ms),
 * some use `mousedown` instead of `click`. Centralising attachment would
 * force a single policy and break those nuances.
 */
export function createClickOutsideHandler(
  container: Element,
  onClose: () => void,
  options: ClickOutsideOptions = {},
): (e: MouseEvent) => void {
  const ignore = options.ignore;
  const ignoreList: Element[] = !ignore
    ? []
    : Array.isArray(ignore)
      ? ignore
      : [ignore];

  return (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (!target) return;
    if (container.contains(target)) return;
    for (const el of ignoreList) {
      if (el.contains(target)) return;
    }
    onClose();
  };
}

export interface PopoverChromeOptions {
  /** CSS width for the popover. Default '220px'. */
  width?: string;
  /** CSS z-index. Default '10001'. */
  zIndex?: string;
}

/**
 * Applies the standard di-popover chrome (position, background, border,
 * shadow, padding, font, color, width, z-index) directly on the element's
 * style. The two existing popovers (showSyncSettingsPopover and
 * showSettingsPopover) differed only in `width` and `zIndex`; those are
 * the exposed knobs. Callers still own placement (top/left) via
 * `calcPopoverPosition`.
 */
export function applyPopoverChrome(
  popover: HTMLElement,
  options: PopoverChromeOptions = {},
): void {
  popover.style.position = 'absolute';
  popover.style.zIndex = options.zIndex ?? '10001';
  popover.style.background = 'var(--di-bg, #fff)';
  popover.style.border = '1px solid var(--di-border, #e1e4e8)';
  popover.style.borderRadius = '6px';
  popover.style.padding = '12px';
  popover.style.boxShadow =
    '0 2px 10px var(--di-shadow-light, rgba(0,0,0,0.1))';
  popover.style.fontSize = '11px';
  popover.style.color = 'var(--di-text, #333)';
  popover.style.width = options.width ?? '220px';
}

/** One number a settings popover asks for. */
export interface NumberSetting {
  /** The input's id. */
  id: string;
  label: string;
  value: number;
  min: number;
  /** What the number counts, written after the input. */
  unit: string;
  /** What it does, in a sentence. */
  hint: string;
}

/** A number setting: its name, the input with its unit, and what it does. */
export function numberSettingHtml(setting: NumberSetting): string {
  const {id, label, value, min, unit, hint} = setting;
  return `
  <div class="di-setting">
    <div class="di-setting-row">
      <label class="di-setting-label" for="${id}">${label}</label>
      <span class="di-setting-value">
        <input type="number" id="${id}" class="di-setting-input" aria-describedby="${id}-hint" value="${value}" min="${min}" step="1">
        ${unit}
      </span>
    </div>
    <div class="di-setting-hint" id="${id}-hint">${hint}</div>
  </div>`;
}

/** Settings of one kind, under their heading. */
export function settingsGroupHtml(title: string, body: string): string {
  return `
  <div class="di-setting-group" role="group" aria-label="${title}">
    <div class="di-setting-heading" aria-hidden="true">${title}</div>
    ${body}
  </div>`;
}

/** The count refresh interval, the same setting in both popovers. */
export function countRefreshSettingHtml(minutes: number): string {
  return numberSettingHtml({
    id: 'count-ttl-input',
    label: 'Refresh counts after',
    value: minutes,
    min: 1,
    unit: 'minutes',
    hint: 'Opening the dashboard asks Danbooru again for post counts older than this.',
  });
}

/**
 * The dashboard's look, the same group in both settings popovers.
 *
 * Callers read/write `#dark-mode-select` and `#seasonal-backdrop-toggle`
 * directly: both are part of the deferred Save/Cancel commit batch in
 * both popovers, so a shared "bind change → setDarkMode" helper would be
 * wrong: changes must only apply when the user clicks Save.
 */
export const DASHBOARD_THEME_SELECT_HTML = settingsGroupHtml(
  'Display',
  `
    <div class="di-setting">
      <label class="di-setting-label" for="dark-mode-select">Dashboard theme</label>
      <select id="dark-mode-select" class="di-setting-select">
        <option value="auto">Auto (follow Danbooru)</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </div>
    <div class="di-setting">
      <label class="di-season-toggle">
        <input type="checkbox" id="seasonal-backdrop-toggle" aria-describedby="seasonal-backdrop-hint">
        Seasonal backdrop
      </label>
      <div class="di-setting-hint" id="seasonal-backdrop-hint">Two weeks each: cherry blossoms, summer fireworks, Halloween, Christmas. One day each: the user's join day and Danbooru's birthday.</div>
    </div>`,
);

/**
 * How a desktop opens the profile's preview popover (`#preview-open-select`,
 * a `PreviewOpenMode`), part of the Save / Cancel batch as the rest. A touch
 * screen is not asked: it has the 📋 alone.
 */
export const PREVIEW_OPEN_SELECT_HTML = settingsGroupHtml(
  'Preview',
  `
    <div class="di-setting">
      <label class="di-setting-label" for="preview-open-select">Open the preview</label>
      <select id="preview-open-select" class="di-setting-select" aria-describedby="preview-open-hint">
        <option value="hover">By resting the mouse on 📊</option>
        <option value="button">By a 📋 button</option>
      </select>
      <div class="di-setting-hint" id="preview-open-hint">Either way it loads first, the status line saying how far it is, and opens whole. Opened by the button, it stays until you close it.</div>
    </div>`,
);

/**
 * Idempotent body-attached tooltip element. Sets the four technical base
 * styles (position:absolute, opacity:0, pointer-events:none, max z-index)
 * that every existing d3 tooltip site assigns identically; visual styles
 * (background/color/padding/etc.) stay caller-owned because they vary
 * per chart family (pie vs area vs tag cloud).
 *
 * Reuses the existing element if one with `className` is already in the
 * body, which matches the idempotency of d3's
 * `selectAll(...).data([0]).join('div')` without coupling this module to d3.
 */
export function createBodyTooltip(className: string): HTMLDivElement {
  const existing = document.body.querySelector<HTMLDivElement>(`.${className}`);
  if (existing) return existing;
  const tooltip = document.createElement('div');
  tooltip.className = className;
  tooltip.style.position = 'absolute';
  tooltip.style.opacity = '0';
  tooltip.style.pointerEvents = 'none';
  tooltip.style.zIndex = '2147483647';
  document.body.appendChild(tooltip);
  return tooltip;
}
