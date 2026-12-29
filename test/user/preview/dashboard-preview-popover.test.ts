// @vitest-environment jsdom

import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import {
  createDashboardPreviewPopover,
  PICTURES_CAP_MS,
  READY_CAP_MS,
  RECENT_POSTS_LIMIT,
  type PreviewLoading,
} from '../../../src/ui/dashboard-preview-popover';
import {calcPopoverPositionBelow} from '../../../src/ui/popover-utils';
import {SUSPICIOUS_SCORE_MAX} from '../../../src/core/dashboard-preview';
import {getNsfwEnabled, setNsfwEnabled} from '../../../src/core/settings';
import * as twoStepTap from '../../../src/ui/two-step-tap';
import type {ActivityDistribution, PostPreview} from '../../../src/types';

const flush = () => new Promise(r => setTimeout(r, 0));

const NEVER = () => new Promise<never>(() => {});

function activityWith(
  recent: ActivityDistribution['recent'],
  counts: Partial<ActivityDistribution['counts']>,
  suspiciousPostIds: number[] = [],
): ActivityDistribution {
  return {
    recent,
    counts: {
      upload: 0,
      edit: 0,
      note: 0,
      wiki: 0,
      artist: 0,
      commentary: 0,
      pool: 0,
      forum: 0,
      approval: 0,
      comment: 0,
      appeal: 0,
      suspicious: 0,
      ...counts,
    },
    suspiciousPostIds,
    oldestAnchorByType: {},
  };
}

const samplePosts: PostPreview[] = [
  {
    id: 1,
    thumbUrl: 'http://x/1.webp',
    score: 10,
    generalTags: 5,
    rating: 'g',
    status: 'active',
  },
  {
    id: 2,
    thumbUrl: 'http://x/2.webp',
    score: 3,
    generalTags: 8,
    rating: 's',
    status: 'pending',
  },
  {
    id: 3,
    thumbUrl: '',
    score: 0,
    generalTags: 0,
    rating: 'e',
    status: 'deleted',
  },
];

/** A minimal touch event jsdom accepts (no TouchEvent ctor). Same coords so
 *  TapTracker sees no movement → a valid tap. */
function fakeTouch(type: 'touchstart' | 'touchmove' | 'touchend'): Event {
  const e = new Event(type, {bubbles: true});
  const touch = {clientX: 10, clientY: 10};
  Object.defineProperty(e, 'touches', {
    value: type === 'touchend' ? [] : [touch],
  });
  Object.defineProperty(e, 'changedTouches', {value: [touch]});
  return e;
}

/** A pointer event with a `pointerType` jsdom doesn't set on its own. */
function pointerEvent(
  type: 'pointerover' | 'pointerleave',
  pointerType: 'mouse' | 'touch' = 'mouse',
): Event {
  const e = new Event(type, {bubbles: true});
  Object.defineProperty(e, 'pointerType', {value: pointerType});
  return e;
}

function anchorWithRect(rect: Partial<DOMRect>): HTMLElement {
  const el = document.createElement('span');
  document.body.appendChild(el);
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
      ...rect,
    }) as DOMRect;
  return el;
}

describe('calcPopoverPositionBelow', () => {
  it('places the popover below the anchor with an 8px gap', () => {
    const el = anchorWithRect({left: 100, bottom: 50, width: 24});
    expect(calcPopoverPositionBelow(el, 480).top).toBe(58);
  });

  it('clamps left so a wide popover stays within the viewport', () => {
    // jsdom window.innerWidth defaults to 1024.
    const el = anchorWithRect({left: 900, bottom: 10, width: 24});
    const {left, caretLeft} = calcPopoverPositionBelow(el, 480);
    expect(left).toBe(1024 - 480 - 8); // maxLeft = 536
    expect(caretLeft).toBe(912 - 536); // caret still points at anchor centre
  });

  it('clamps the caret within the popover body', () => {
    const el = anchorWithRect({left: 0, bottom: 0, width: 0});
    expect(calcPopoverPositionBelow(el, 480).caretLeft).toBe(7);
  });

  it('keeps the requested width when the viewport has room', () => {
    const el = anchorWithRect({left: 100, bottom: 10, width: 24});
    expect(calcPopoverPositionBelow(el, 480).width).toBe(480);
  });

  it('shrinks the width on a viewport narrower than the popover', () => {
    // Phone portrait: a 440px popover on a 412px screen would spill past the
    // right edge even at left=8 (the page blocks horizontal scroll).
    const original = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      value: 412,
      configurable: true,
    });
    try {
      const el = anchorWithRect({left: 160, bottom: 10, width: 24});
      const {left, width, caretLeft} = calcPopoverPositionBelow(el, 440);
      expect(width).toBe(412 - 16);
      expect(left).toBe(8);
      expect(left + width).toBe(412 - 8);
      expect(caretLeft).toBe(172 - 8); // still points at the anchor centre
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: original,
        configurable: true,
      });
    }
  });
});

describe('calcPopoverPositionBelow: viewport width source', () => {
  afterEach(() => {
    // Drop the own-property override so the prototype getter (0) is back.
    delete (document.documentElement as {clientWidth?: number}).clientWidth;
  });

  it('sizes against clientWidth over an inflated innerWidth (mobile Chrome)', () => {
    // Measured on mobile Chrome: an overflowing popover inflates innerWidth to
    // 436 on a 412px screen; clientWidth stays at the real layout width.
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 412,
      configurable: true,
    });
    const el = anchorWithRect({left: 160, bottom: 10, width: 24});
    const {left, width} = calcPopoverPositionBelow(el, 440);
    expect(width).toBe(412 - 16); // jsdom innerWidth is 1024, ignored
    expect(left).toBe(8);
  });
});

describe('createDashboardPreviewPopover', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });
  afterEach(() => {
    // Mirror the section-B block: restore any spies and the shared NSFW flag
    // this block toggles, so state can't leak into later tests.
    vi.restoreAllMocks();
    setNsfwEnabled(false);
  });

  it('renders 10 skeleton cells immediately on show', () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: () => new Promise<PostPreview[]>(() => {}), // never resolves
    });
    pop.show();
    expect(document.querySelectorAll('.di-preview-skeleton').length).toBe(
      RECENT_POSTS_LIMIT,
    );
    expect(RECENT_POSTS_LIMIT).toBe(10);
    pop.destroy();
  });

  it('renders a cell per post with status border and post link', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
    });
    pop.show();
    await flush();

    const cells = Array.from(
      document.querySelectorAll<HTMLAnchorElement>('a.di-preview-cell'),
    );
    expect(cells).toHaveLength(3);
    expect(cells[0].getAttribute('href')).toContain('/posts/1');
    expect(cells[0].querySelector('.di-preview-label')?.textContent).toBe(
      'G ▲10 ◫5',
    );
    // Status border is on the thumbnail, not the cell wrapper.
    const thumb0 = cells[0].querySelector<HTMLElement>('.di-preview-thumb');
    const thumb1 = cells[1].querySelector<HTMLElement>('.di-preview-thumb');
    expect(thumb0?.style.borderColor).toBe('transparent'); // active
    expect(thumb1?.style.borderColor).not.toBe('transparent'); // pending
    expect(thumb1?.style.borderColor).not.toBe('');
    // deleted post with no thumb → placeholder div, not <img>
    expect(cells[2].querySelector('img')).toBeNull();
    expect(cells[2].querySelector('.di-preview-thumb--empty')).not.toBeNull();
    pop.destroy();
  });

  it('labels downvoted uploads red and uploader-under-tagged ones orange', async () => {
    const anchor = anchorWithRect({});
    const posts: PostPreview[] = [
      {
        id: 1,
        thumbUrl: 't',
        score: -5,
        generalTags: 20,
        uploaderTagCount: 30,
        rating: 'g',
        status: 'active',
      }, // heavily downvoted → red
      {
        id: 2,
        thumbUrl: 't',
        score: 99,
        generalTags: 20,
        uploaderTagCount: 3,
        rating: 'g',
        status: 'active',
      }, // uploader added few tags → orange
      {
        id: 3,
        thumbUrl: 't',
        score: 99,
        generalTags: 20,
        uploaderTagCount: 30,
        rating: 'g',
        status: 'active',
      }, // clean → no label colour
      {
        id: 4,
        thumbUrl: 't',
        score: -5,
        generalTags: 20,
        uploaderTagCount: 2,
        rating: 'g',
        status: 'active',
      }, // both: red wins over orange
    ];
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => posts,
    });
    pop.show();
    await flush();
    const cells = document.querySelectorAll<HTMLElement>('a.di-preview-cell');
    expect(cells[0].querySelector('.di-preview-label--flag')).not.toBeNull();
    expect(cells[0].querySelector('.di-preview-label--mintag')).toBeNull();
    expect(cells[1].querySelector('.di-preview-label--mintag')).not.toBeNull();
    expect(cells[1].querySelector('.di-preview-label--flag')).toBeNull();
    expect(cells[2].querySelector('.di-preview-label--flag')).toBeNull();
    expect(cells[2].querySelector('.di-preview-label--mintag')).toBeNull();
    expect(cells[3].querySelector('.di-preview-label--flag')).not.toBeNull();
    expect(cells[3].querySelector('.di-preview-label--mintag')).toBeNull();
    pop.destroy();
  });

  it('upgrades a mintagged cell to abandoned (red) via the background pass', async () => {
    const posts: PostPreview[] = [
      {
        id: 1,
        thumbUrl: 't',
        score: 99,
        generalTags: 20,
        uploaderTagCount: 2,
        rating: 'g',
        status: 'active',
      }, // mintag → orange, then abandoned → red
      {
        id: 2,
        thumbUrl: 't',
        score: 99,
        generalTags: 20,
        uploaderTagCount: 3,
        rating: 'g',
        status: 'active',
      }, // mintag → orange, NOT abandoned (stays orange)
      {
        id: 3,
        thumbUrl: 't',
        score: 99,
        generalTags: 20,
        uploaderTagCount: 30,
        rating: 'g',
        status: 'active',
      }, // clean → never inspected
    ];
    let requested: number[] = [];
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => posts,
      fetchAbandoned: async ids => {
        requested = ids;
        return new Set([1]);
      },
    });
    pop.show();
    await flush();
    await flush();
    // Only mintagged posts (1, 2) are sent to the abandoned lookup, not 3.
    expect([...requested].sort()).toEqual([1, 2]);
    const cells = document.querySelectorAll<HTMLElement>('a.di-preview-cell');
    // post 1 upgraded orange → red.
    expect(cells[0].querySelector('.di-preview-label--flag')).not.toBeNull();
    expect(cells[0].querySelector('.di-preview-label--mintag')).toBeNull();
    // post 2 stays orange (not in the abandoned set).
    expect(cells[1].querySelector('.di-preview-label--mintag')).not.toBeNull();
    expect(cells[1].querySelector('.di-preview-label--flag')).toBeNull();
    pop.destroy();
  });

  it('skips the abandoned upgrade when the popover closed before it resolved', async () => {
    let resolveAbandoned!: (s: Set<number>) => void;
    const posts: PostPreview[] = [
      {
        id: 1,
        thumbUrl: 't',
        score: 99,
        generalTags: 20,
        uploaderTagCount: 2,
        rating: 'g',
        status: 'active',
      },
    ];
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => posts,
      fetchAbandoned: () =>
        new Promise<Set<number>>(r => (resolveAbandoned = r)),
    });
    pop.show();
    await flush();
    pop.hide(); // generation bumps → a late resolve must be ignored
    resolveAbandoned(new Set([1]));
    await flush();
    // Re-open: cell 1 is mintagged (orange), NOT upgraded by the stale resolve.
    pop.show();
    await flush();
    const cell = document.querySelector<HTMLElement>('a.di-preview-cell');
    expect(cell?.querySelector('.di-preview-label--mintag')).not.toBeNull();
    expect(cell?.querySelector('.di-preview-label--flag')).toBeNull();
    pop.destroy();
  });

  it('labels both sections', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => activityWith([], {}),
    });
    pop.show();
    const labels = Array.from(
      document.querySelectorAll('.di-preview-section-label'),
    ).map(e => e.textContent);
    expect(labels).toEqual(['Recent uploads', 'Activity']);
    pop.destroy();
  });

  it('shows an empty message when there are no posts', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => [],
    });
    pop.show();
    await flush();
    expect(document.querySelector('.di-preview-msg')?.textContent).toMatch(
      /no recent/i,
    );
    pop.destroy();
  });

  it('shows an error message when the fetch rejects', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => {
        throw new Error('boom');
      },
    });
    pop.show();
    await flush();
    expect(document.querySelector('.di-preview-msg')?.textContent).toMatch(
      /could not load/i,
    );
    pop.destroy();
  });

  it('reuses a single in-flight fetch across rapid show calls', async () => {
    const anchor = anchorWithRect({});
    const fetchPosts = vi.fn(async () => samplePosts);
    const pop = createDashboardPreviewPopover({anchor, fetchPosts});
    pop.show();
    pop.show(); // second show before the first resolves
    await flush();
    expect(fetchPosts).toHaveBeenCalledTimes(1);
    pop.destroy();
  });

  it('serves cached posts without refetching on re-show within the TTL', async () => {
    const anchor = anchorWithRect({});
    const fetchPosts = vi.fn(async () => samplePosts);
    const pop = createDashboardPreviewPopover({anchor, fetchPosts});
    pop.show();
    await flush();
    expect(fetchPosts).toHaveBeenCalledTimes(1);

    pop.hide();
    pop.show(); // within 30s → cache hit: no skeleton, no refetch
    expect(document.querySelectorAll('.di-preview-skeleton')).toHaveLength(0);
    expect(document.querySelectorAll('a.di-preview-cell')).toHaveLength(3);
    expect(fetchPosts).toHaveBeenCalledTimes(1);
    pop.destroy();
  });

  it('blurs q/e thumbnails by default and the checkbox toggles the filter', async () => {
    setNsfwEnabled(false); // default: NSFW hidden → filter on
    const posts: PostPreview[] = (['g', 'q', 'e'] as const).map(
      (rating, i) => ({
        id: i + 1,
        thumbUrl: `http://x/${rating}.webp`,
        score: 1,
        generalTags: 5,
        rating,
        status: 'active',
      }),
    );
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => posts,
    });
    pop.show();
    await flush();
    const thumbs = Array.from(
      document.querySelectorAll<HTMLElement>('.di-preview-grid [data-rating]'),
    );
    const blurred = (r: string) =>
      thumbs
        .find(t => t.dataset.rating === r)!
        .classList.contains('di-preview-thumb--nsfw');
    expect(blurred('g')).toBe(false);
    expect(blurred('q')).toBe(true);
    expect(blurred('e')).toBe(true);

    // Check "NSFW" (Enable-NSFW polarity) → flag flips to show, blur clears.
    const cb = document.querySelector<HTMLInputElement>(
      '.di-preview-nsfw-toggle input',
    )!;
    expect(cb.checked).toBe(false); // NSFW disabled by default → unchecked
    cb.checked = true;
    cb.dispatchEvent(new Event('change'));
    expect(getNsfwEnabled()).toBe(true);
    expect(blurred('q')).toBe(false);
    expect(blurred('e')).toBe(false);

    pop.destroy();
    setNsfwEnabled(false); // reset for other tests
  });

  it('mirrors a dark dashboard theme onto the body-level popover', async () => {
    // 'auto' pref (default) + Danbooru's dark page theme → effective dark.
    document.body.setAttribute('data-current-user-theme', 'dark');
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
      });
      pop.show();
      const el = document.querySelector('.di-preview-popover')!;
      expect(el.getAttribute('data-di-theme')).toBe('dark');
      pop.destroy();
    } finally {
      document.body.removeAttribute('data-current-user-theme');
    }
  });

  it('drops the dark theme attr when the dashboard is light', () => {
    document.body.removeAttribute('data-current-user-theme'); // light
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
    });
    pop.show();
    const el = document.querySelector('.di-preview-popover')!;
    expect(el.getAttribute('data-di-theme')).toBeNull();
    pop.destroy();
  });

  it('re-fits width and position when the viewport resizes (rotation)', () => {
    const original = window.innerWidth;
    const setViewport = (w: number) => {
      Object.defineProperty(window, 'innerWidth', {
        value: w,
        configurable: true,
      });
      window.dispatchEvent(new Event('resize'));
    };
    try {
      // Opened in landscape: full width, pushed left to fit the right edge.
      Object.defineProperty(window, 'innerWidth', {
        value: 915,
        configurable: true,
      });
      const anchor = anchorWithRect({left: 600, bottom: 10, width: 24});
      const pop = createDashboardPreviewPopover({
        anchor,
        fetchPosts: () => new Promise<PostPreview[]>(() => {}),
      });
      pop.show({pinned: true});
      const el = document.querySelector<HTMLElement>('.di-preview-popover')!;
      expect(el.style.width).toBe('440px');
      expect(el.style.left).toBe(`${915 - 440 - 8}px`);

      // Rotate to portrait: shrinks to the viewport instead of spilling.
      setViewport(412);
      expect(el.style.width).toBe(`${412 - 16}px`);
      expect(el.style.left).toBe('8px');

      // Back to landscape: regains the full width.
      setViewport(915);
      expect(el.style.width).toBe('440px');

      // Closed: the listener is gone, a later resize leaves styles alone.
      pop.hide();
      setViewport(412);
      expect(el.style.width).toBe('440px');
      pop.destroy();
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: original,
        configurable: true,
      });
    }
  });

  it('fades out on Escape when pinned, and a pointer does not bring it back', () => {
    vi.useFakeTimers();
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
      });
      pop.show({pinned: true});
      const el = document.querySelector<HTMLElement>('.di-preview-popover')!;
      expect(el.style.display).toBe('block');
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
      expect(el.style.display).toBe('block');
      expect(el.classList.contains('di-preview-popover--fading')).toBe(true);
      // A tap's mouse events on it, while it fades.
      el.dispatchEvent(new MouseEvent('mouseenter'));
      el.dispatchEvent(new MouseEvent('mouseleave'));
      expect(el.classList.contains('di-preview-popover--fading')).toBe(true);
      vi.advanceTimersByTime(350);
      expect(el.style.display).toBe('none');
      pop.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opened again while it fades out, stays open', () => {
    vi.useFakeTimers();
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
      });
      pop.show({pinned: true});
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
      vi.advanceTimersByTime(100);
      pop.show({pinned: true});
      vi.advanceTimersByTime(1000);
      const el = document.querySelector<HTMLElement>('.di-preview-popover')!;
      expect(el.style.display).toBe('block');
      expect(el.classList.contains('di-preview-popover--fading')).toBe(false);
      pop.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lingers then fades out (not instant) when the cursor leaves (transient)', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
    });
    pop.show(); // transient (hover)
    await flush();
    const el = document.querySelector<HTMLElement>('.di-preview-popover')!;
    expect(el.style.display).toBe('block');

    vi.useFakeTimers();
    try {
      el.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true}));
      // During the grace period it stays fully visible: no fade, no hide.
      expect(el.classList.contains('di-preview-popover--fading')).toBe(false);
      expect(el.style.display).toBe('block');
      // Grace elapses → fade begins, still mounted (not display:none yet).
      vi.runOnlyPendingTimers();
      expect(el.classList.contains('di-preview-popover--fading')).toBe(true);
      expect(el.style.display).toBe('block');
      // Fade elapses → finally hidden, and the fade class is reset.
      vi.runOnlyPendingTimers();
      expect(el.style.display).toBe('none');
      expect(el.classList.contains('di-preview-popover--fading')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    pop.destroy();
  });

  it('cancels the pending fade when the cursor returns to the popover', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
    });
    pop.show();
    await flush();
    const el = document.querySelector<HTMLElement>('.di-preview-popover')!;

    vi.useFakeTimers();
    try {
      el.dispatchEvent(new MouseEvent('mouseleave', {bubbles: true}));
      vi.runOnlyPendingTimers(); // fade started
      expect(el.classList.contains('di-preview-popover--fading')).toBe(true);
      // Cursor comes back: fade aborts, popover restored.
      el.dispatchEvent(new MouseEvent('mouseenter', {bubbles: true}));
      expect(el.classList.contains('di-preview-popover--fading')).toBe(false);
      expect(el.style.display).toBe('block');
      // No pending timers remain → it does not hide on its own.
      vi.runOnlyPendingTimers();
      expect(el.style.display).toBe('block');
    } finally {
      vi.useRealTimers();
    }
    pop.destroy();
  });

  it('keepOpen() cancels a scheduled transient hide', () => {
    // The icon's mouseenter calls keepOpen() when the cursor returns during
    // the grace/fade window, so a re-hover keeps the open popover alive rather
    // than letting it close and re-load. (Controller-level counterpart to the
    // popover-element bridge tested above.)
    vi.useFakeTimers();
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: NEVER,
      });
      pop.show(); // transient
      const el = document.querySelector<HTMLElement>('.di-preview-popover')!;
      expect(el.style.display).toBe('block');
      pop.scheduleHide(); // arm grace → fade → hide
      pop.keepOpen(); // cursor back on the icon: abort it
      vi.advanceTimersByTime(5000); // well past grace + fade
      expect(el.style.display).toBe('block');
      expect(el.classList.contains('di-preview-popover--fading')).toBe(false);
      // Control: without keepOpen the same chain DOES hide.
      pop.scheduleHide();
      vi.advanceTimersByTime(5000);
      expect(el.style.display).toBe('none');
      pop.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not cache an empty posts result, re-fetching next open', async () => {
    let calls = 0;
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => {
        calls++;
        return calls === 1 ? [] : samplePosts; // 1st empty (e.g. a transient error)
      },
    });
    pop.show();
    await flush();
    expect(calls).toBe(1);
    expect(document.querySelector('.di-preview-msg')?.textContent).toMatch(
      /no recent uploads/i,
    );
    pop.hide();
    // Reopen within the 60s TTL: an empty result must NOT have been cached, so
    // it re-fetches and now shows the recovered posts (not a pinned blank).
    pop.show();
    await flush();
    expect(calls).toBe(2);
    expect(document.querySelectorAll('a.di-preview-cell')).toHaveLength(3);
    pop.destroy();
  });

  it('re-syncs the NSFW checkbox to the shared flag on each open', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
    });
    const cb = () =>
      document.querySelector<HTMLInputElement>(
        '.di-preview-nsfw-toggle input',
      )!;
    setNsfwEnabled(false);
    pop.show();
    await flush();
    expect(cb().checked).toBe(false);
    pop.hide();
    // Another component flips the shared flag while the popover is closed.
    setNsfwEnabled(true);
    pop.show();
    await flush();
    expect(cb().checked).toBe(true); // reflects the flag, not the build-time value
    pop.destroy();
  });

  it('renders the colour legend; on touch a tap toggles it open', async () => {
    vi.spyOn(twoStepTap, 'isTouchDevice').mockReturnValue(true);
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
    });
    pop.show();
    await flush();
    const icon = document.querySelector<HTMLElement>('.di-preview-legend-icon');
    expect(icon).not.toBeNull();
    // 4 status borders, 2 label colours and 2 symbols of the labels.
    const rows = [...document.querySelectorAll('.di-preview-legend-row')];
    expect(rows).toHaveLength(8);
    expect(rows.slice(6).map(r => r.textContent)).toEqual([
      '▲Score',
      '◫Number of general tags',
    ]);
    const wrap = document.querySelector<HTMLElement>(
      '.di-preview-legend-wrap',
    )!;
    icon!.click();
    expect(wrap.classList.contains('di-preview-legend-wrap--open')).toBe(true);
    icon!.click();
    expect(wrap.classList.contains('di-preview-legend-wrap--open')).toBe(false);
    pop.destroy();
  });

  it('touch: the colour legend closes on a tap elsewhere and on popover hide', async () => {
    vi.spyOn(twoStepTap, 'isTouchDevice').mockReturnValue(true);
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
    });
    pop.show({pinned: true});
    await flush();
    const wrap = document.querySelector<HTMLElement>(
      '.di-preview-legend-wrap',
    )!;
    const icon = wrap.querySelector<HTMLElement>('.di-preview-legend-icon')!;
    const isOpen = () =>
      wrap.classList.contains('di-preview-legend-wrap--open');

    icon.click();
    expect(isOpen()).toBe(true);
    // A tap elsewhere in the popover (here: the grid) closes it.
    document.querySelector<HTMLElement>('.di-preview-grid')!.click();
    expect(isOpen()).toBe(false);

    // Left open when the popover hides → closed when it shows again.
    icon.click();
    expect(isOpen()).toBe(true);
    pop.hide();
    pop.show({pinned: true});
    expect(isOpen()).toBe(false);
    pop.destroy();
  });
});

describe('createDashboardPreviewPopover: section B (activity)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    // jsdom reports `ontouchstart in window` → default to desktop so the
    // hover/click path is wired; touch tests override per-case.
    vi.spyOn(twoStepTap, 'isTouchDevice').mockReturnValue(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not build section B when fetchActivity is omitted', () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
    });
    pop.show();
    expect(document.querySelector('.di-activity-strip')).toBeNull();
    pop.destroy();
  });

  it('renders the strip + legend, splitting uploads from tag edits', async () => {
    const anchor = anchorWithRect({});
    const now = Date.now();
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () =>
        activityWith(
          [
            {type: 'upload', ts: now - 1000},
            {type: 'edit', ts: now - 2000},
            {type: 'note', ts: now - 3000},
            {type: 'upload', ts: now - 4000},
          ],
          {upload: 2, edit: 1, note: 1},
        ),
    });
    pop.show();
    await flush();

    expect(document.querySelectorAll('.di-activity-seg')).toHaveLength(4);
    const legendItems = Array.from(
      document.querySelectorAll('.di-activity-legend-item'),
    );
    // Only the types that appear, in canonical order (upload → post → note).
    expect(legendItems.map(i => i.textContent)).toEqual([
      'Uploads 2',
      'Tag edits 1',
      'Notes 1',
    ]);
    pop.destroy();
  });

  it('lays many segments out as balanced full rows (no ragged tail)', async () => {
    const anchor = anchorWithRect({});
    const now = Date.now();
    const recent = Array.from({length: 170}, (_, i) => ({
      type: 'upload' as const,
      ts: now - i * 1000,
    }));
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => activityWith(recent, {upload: 170}),
    });
    pop.show();
    await flush();

    const rows = Array.from(document.querySelectorAll('.di-activity-row'));
    expect(rows.length).toBeGreaterThan(1); // wrapped to multiple rows
    // Every segment present, and rows balanced (sizes differ by ≤ 1).
    const sizes = rows.map(r => r.querySelectorAll('.di-activity-seg').length);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(170);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    pop.destroy();
  });

  it('renders suspicious segments with the alert style + legend entry', async () => {
    const anchor = anchorWithRect({});
    const now = Date.now();
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () =>
        activityWith(
          [
            {type: 'upload', ts: now - 1000},
            {type: 'suspicious', ts: now - 2000},
          ],
          {upload: 1, suspicious: 1},
        ),
    });
    pop.show();
    await flush();
    expect(
      document.querySelectorAll('.di-activity-seg--flag').length,
    ).toBeGreaterThanOrEqual(1); // segment (and legend swatch) get the style
    const legend = Array.from(
      document.querySelectorAll('.di-activity-legend-item'),
    ).map(e => e.textContent);
    expect(legend).toContain('Suspicious 1');
    pop.destroy();
  });

  const suspiciousDist = () =>
    activityWith(
      [
        {type: 'upload', ts: Date.now() - 1000},
        {type: 'suspicious', ts: Date.now() - 2000},
      ],
      {upload: 1, suspicious: 1},
    );

  it('pairs only the Suspicious legend entry with a "?" note', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => suspiciousDist(),
    });
    pop.show();
    await flush();
    const helps = document.querySelectorAll('.di-activity-help');
    expect(helps).toHaveLength(1);
    const group = helps[0].closest('.di-activity-legend-group');
    expect(
      group?.querySelector<HTMLElement>('.di-activity-legend-item')?.dataset
        .type,
    ).toBe('suspicious');
    // Beside the item, not inside it: the item's delegated handlers use
    // closest('.di-activity-legend-item').
    expect(helps[0].closest('.di-activity-legend-item')).toBeNull();
    const note = helps[0].querySelector('.di-activity-help-pop')!.textContent;
    expect(note).toContain('deleted, flagged, tagged off-topic');
    expect(note).not.toContain('banned');
    expect(note).toContain(`${SUSPICIOUS_SCORE_MAX} or lower`);
    expect(note).toContain('Click the label');
    pop.destroy();
  });

  it('desktop: clicking the "?" does not open the suspicious list', async () => {
    const opened: string[] = [];
    const origOpen = window.open;
    window.open = ((url?: string | URL) => {
      opened.push(String(url));
      return null;
    }) as typeof window.open;
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
        fetchActivity: async () => suspiciousDist(),
        activityHref: () => '/posts?tags=id:1',
      });
      pop.show();
      await flush();
      document
        .querySelector<HTMLElement>(
          '.di-activity-help .di-preview-legend-icon',
        )!
        .click();
      expect(opened).toEqual([]);
      pop.destroy();
    } finally {
      window.open = origOpen;
    }
  });

  it('touch: a tap on the "?" toggles the note, a tap on the note closes it', async () => {
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true);
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => suspiciousDist(),
    });
    pop.show();
    await flush();
    const help = document.querySelector<HTMLElement>('.di-activity-help')!;
    const icon = help.querySelector<HTMLElement>('.di-preview-legend-icon')!;
    const note = help.querySelector<HTMLElement>('.di-activity-help-pop')!;
    expect(note.textContent).toContain('Tap the label twice');
    icon.click();
    expect(help.classList.contains('di-activity-help--open')).toBe(true);
    note.click();
    expect(help.classList.contains('di-activity-help--open')).toBe(false);
    icon.click();
    icon.click();
    expect(help.classList.contains('di-activity-help--open')).toBe(false);
    pop.destroy();
  });

  it('touch: the Suspicious note closes on a tap elsewhere and on popover hide', async () => {
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true);
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => suspiciousDist(),
    });
    pop.show({pinned: true});
    await flush();
    const help = document.querySelector<HTMLElement>('.di-activity-help')!;
    const icon = help.querySelector<HTMLElement>('.di-preview-legend-icon')!;
    const isOpen = () => help.classList.contains('di-activity-help--open');

    // Reported bug: a tap anywhere but the "?" / note left it open.
    icon.click();
    document.querySelector<HTMLElement>('.di-preview-section-label')!.click();
    expect(isOpen()).toBe(false);

    // Even a tap whose own handler stops propagation closes it (capture).
    icon.click();
    const stopper = document.querySelector<HTMLElement>('.di-activity-strip')!;
    stopper.addEventListener('click', e => e.stopPropagation());
    stopper.click();
    expect(isOpen()).toBe(false);

    // Left open when the popover hides → closed when it shows again.
    icon.click();
    expect(isOpen()).toBe(true);
    pop.hide();
    pop.show({pinned: true});
    expect(isOpen()).toBe(false);
    pop.destroy();
  });

  it('peer-highlights same-type segments on hover (mutes the rest)', async () => {
    const anchor = anchorWithRect({});
    const now = Date.now();
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () =>
        activityWith(
          [
            {type: 'upload', ts: now - 1},
            {type: 'note', ts: now - 2},
            {type: 'upload', ts: now - 3},
          ],
          {upload: 2, note: 1},
        ),
    });
    pop.show();
    await flush();
    const segs = Array.from(
      document.querySelectorAll<HTMLElement>('.di-activity-seg'),
    );
    const note = segs.find(s => s.dataset.type === 'note')!;
    note.dispatchEvent(pointerEvent('pointerover'));
    // Hovering the note seg mutes the two uploads, not the note itself.
    const muted = segs.filter(s =>
      s.classList.contains('di-activity-seg--mute'),
    );
    expect(muted.every(s => s.dataset.type !== 'note')).toBe(true);
    expect(muted.length).toBe(2);
    pop.destroy();
  });

  it('bolds the matching legend label on strip hover and on legend hover', async () => {
    const now = Date.now();
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () =>
        activityWith(
          [
            {type: 'upload', ts: now - 1},
            {type: 'note', ts: now - 2},
          ],
          {upload: 1, note: 1},
        ),
    });
    pop.show();
    await flush();
    const legendItem = (t: string) =>
      Array.from(
        document.querySelectorAll<HTMLElement>('.di-activity-legend-item'),
      ).find(i => i.dataset.type === t)!;
    const active = (t: string) =>
      legendItem(t).classList.contains('di-activity-legend-item--active');
    const strip = document.querySelector<HTMLElement>('.di-activity-strip')!;
    const legend = document.querySelector<HTMLElement>('.di-activity-legend')!;

    // Hover a strip segment → only its legend label bolds.
    strip
      .querySelector<HTMLElement>('.di-activity-seg[data-type="upload"]')!
      .dispatchEvent(pointerEvent('pointerover'));
    expect(active('upload')).toBe(true);
    expect(active('note')).toBe(false);
    strip.dispatchEvent(pointerEvent('pointerleave'));
    expect(active('upload')).toBe(false);

    // Hover the legend label itself → it bolds; pointerleave clears.
    legendItem('note').dispatchEvent(pointerEvent('pointerover'));
    expect(active('note')).toBe(true);
    legend.dispatchEvent(pointerEvent('pointerleave'));
    expect(active('note')).toBe(false);

    // Moving onto a gap inside the legend (bare container, no leave event yet)
    // also clears, otherwise the bold would stick while :hover already cleared.
    legendItem('note').dispatchEvent(pointerEvent('pointerover'));
    expect(active('note')).toBe(true);
    legend.dispatchEvent(pointerEvent('pointerover')); // target = container
    expect(active('note')).toBe(false);
    pop.destroy();
  });

  it('opens the type list page when a legend item is clicked', async () => {
    const opened: string[] = [];
    const origOpen = window.open;
    window.open = ((url?: string | URL) => {
      opened.push(String(url));
      return null;
    }) as typeof window.open;
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
        fetchActivity: async () =>
          activityWith([{type: 'upload', ts: Date.now()}], {upload: 1}),
        activityHref: t => (t === 'upload' ? '/posts?tags=user:x' : undefined),
      });
      pop.show();
      await flush();
      const item = document.querySelector<HTMLElement>(
        '.di-activity-legend-item--link',
      );
      expect(item).not.toBeNull();
      item!.click();
      expect(opened).toContain('/posts?tags=user:x');
      pop.destroy();
    } finally {
      window.open = origOpen;
    }
  });

  it('passes the distribution to activityHref (suspicious id: link-out)', async () => {
    const origOpen = window.open;
    let opened = '';
    window.open = ((url?: string | URL) => {
      opened = String(url ?? '');
      return null;
    }) as typeof window.open;
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
        fetchActivity: async () =>
          activityWith(
            [{type: 'suspicious', ts: Date.now(), postId: 42}],
            {suspicious: 1},
            [42, 99],
          ),
        // Mirrors the app: suspicious resolves its href from dist ids.
        activityHref: (type, dist) =>
          type === 'suspicious'
            ? `/posts?tags=id:${dist.suspiciousPostIds.join(',')}`
            : undefined,
      });
      pop.show();
      await flush();
      const item = document.querySelector<HTMLElement>(
        '.di-activity-legend-item--link',
      );
      expect(item).not.toBeNull();
      item!.click();
      expect(opened).toBe('/posts?tags=id:42,99');
      pop.destroy();
    } finally {
      window.open = origOpen;
    }
  });

  it('peer-highlights from the legend too (hover a legend item)', async () => {
    const anchor = anchorWithRect({});
    const now = Date.now();
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () =>
        activityWith(
          [
            {type: 'upload', ts: now - 1},
            {type: 'note', ts: now - 2},
            {type: 'upload', ts: now - 3},
          ],
          {upload: 2, note: 1},
        ),
    });
    pop.show();
    await flush();
    const noteItem = Array.from(
      document.querySelectorAll<HTMLElement>('.di-activity-legend-item'),
    ).find(i => i.dataset.type === 'note')!;
    noteItem.dispatchEvent(pointerEvent('pointerover'));
    const muted = Array.from(
      document.querySelectorAll<HTMLElement>('.di-activity-seg--mute'),
    );
    expect(muted.length).toBe(2); // the two uploads dim; the note stays lit
    expect(muted.every(s => s.dataset.type === 'upload')).toBe(true);
    pop.destroy();
  });

  it('mouse hover highlight clears on leave even on a touch-capable device', async () => {
    // Regression: a mouse machine that reports touch must still get hover +
    // leave-clear (pointer events filter touch by type, so both are wired).
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true);
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () =>
        activityWith([{type: 'upload', ts: Date.now()}], {upload: 1}),
    });
    pop.show();
    await flush();
    const legend = document.querySelector<HTMLElement>('.di-activity-legend')!;
    const item = legend.querySelector<HTMLElement>(
      '.di-activity-legend-item[data-type="upload"]',
    )!;
    item.dispatchEvent(pointerEvent('pointerover'));
    expect(item.classList.contains('di-activity-legend-item--active')).toBe(
      true,
    );
    legend.dispatchEvent(pointerEvent('pointerleave'));
    expect(item.classList.contains('di-activity-legend-item--active')).toBe(
      false,
    );
    // A touch-typed pointer is ignored by the hover handler (two-step owns it).
    item.dispatchEvent(pointerEvent('pointerover', 'touch'));
    expect(item.classList.contains('di-activity-legend-item--active')).toBe(
      false,
    );
    pop.destroy();
  });

  it('legend two-step tap on touch: first tap highlights, second opens', async () => {
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true); // override default
    const origOpen = window.open;
    let opened = '';
    window.open = ((url?: string | URL) => {
      opened = String(url ?? '');
      return null;
    }) as typeof window.open;
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
        fetchActivity: async () =>
          activityWith([{type: 'upload', ts: Date.now()}], {upload: 1}),
        activityHref: t => (t === 'upload' ? '/posts?tags=user:x' : undefined),
      });
      pop.show({pinned: true});
      await flush();
      const item = document.querySelector<HTMLElement>(
        '.di-activity-legend-item[data-type="upload"]',
      )!;
      // No desktop click handler on touch: a bare click must not navigate.
      item.click();
      expect(opened).toBe('');
      const tap = () => {
        item.dispatchEvent(fakeTouch('touchstart'));
        item.dispatchEvent(fakeTouch('touchend'));
      };
      // First tap highlights, does not navigate.
      tap();
      expect(item.classList.contains('di-activity-legend-item--active')).toBe(
        true,
      );
      expect(opened).toBe('');
      // Second tap on the same label opens the page.
      tap();
      expect(opened).toBe('/posts?tags=user:x');
      pop.destroy();
    } finally {
      window.open = origOpen;
    }
  });

  it('hybrid: a mouse leave-clear resets the touch two-step', async () => {
    vi.mocked(twoStepTap.isTouchDevice).mockReturnValue(true);
    const origOpen = window.open;
    let opened = '';
    window.open = ((url?: string | URL) => {
      opened = String(url ?? '');
      return null;
    }) as typeof window.open;
    try {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
        fetchActivity: async () =>
          activityWith([{type: 'upload', ts: Date.now()}], {upload: 1}),
        activityHref: t => (t === 'upload' ? '/posts?tags=user:x' : undefined),
      });
      pop.show({pinned: true});
      await flush();
      const legend = document.querySelector<HTMLElement>(
        '.di-activity-legend',
      )!;
      const item = legend.querySelector<HTMLElement>(
        '.di-activity-legend-item[data-type="upload"]',
      )!;
      const tap = () => {
        item.dispatchEvent(fakeTouch('touchstart'));
        item.dispatchEvent(fakeTouch('touchend'));
      };
      tap(); // first tap → highlight, controller now "armed" for a second tap
      expect(item.classList.contains('di-activity-legend-item--active')).toBe(
        true,
      );
      // A mouse leaves the legend (hybrid device). Without the reset the
      // controller would keep its active datum and the next tap would navigate.
      legend.dispatchEvent(pointerEvent('pointerleave', 'mouse'));
      expect(item.classList.contains('di-activity-legend-item--active')).toBe(
        false,
      );
      // So the next tap is a fresh FIRST tap: it re-highlights, does NOT open.
      tap();
      expect(opened).toBe('');
      expect(item.classList.contains('di-activity-legend-item--active')).toBe(
        true,
      );
      pop.destroy();
    } finally {
      window.open = origOpen;
    }
  });

  describe('an open with a place to say it is loading', () => {
    const popoverEl = () =>
      document.querySelector<HTMLElement>('.di-preview-popover');
    const shown = () => popoverEl()?.style.display === 'block';
    const activity = () =>
      activityWith([{type: 'upload', ts: Date.now()}], {upload: 1});

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('opens whole once every section has come, telling of each', async () => {
      let resolvePosts!: (p: PostPreview[]) => void;
      let resolveAct!: (d: ActivityDistribution) => void;
      const told: Array<PreviewLoading | null> = [];
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: () => new Promise<PostPreview[]>(r => (resolvePosts = r)),
        fetchActivity: () =>
          new Promise<ActivityDistribution>(r => (resolveAct = r)),
        onLoading: p => told.push(p),
      });
      pop.show({pinned: true});
      expect(shown()).toBe(false);
      expect(told).toEqual([
        {done: 0, total: 2, waiting: 'the recent uploads'},
      ]);

      resolvePosts(samplePosts);
      await vi.advanceTimersByTimeAsync(0);
      expect(told.at(-1)).toEqual({done: 1, total: 2, waiting: 'the activity'});
      expect(shown()).toBe(false);

      resolveAct(activity());
      await vi.advanceTimersByTimeAsync(0);
      expect(told.at(-1)).toEqual({done: 2, total: 2, waiting: null});
      // The thumbnails are fetched first (jsdom loads none: their cap runs).
      expect(shown()).toBe(false);
      await vi.advanceTimersByTimeAsync(PICTURES_CAP_MS);

      expect(told.at(-1)).toBeNull();
      expect(shown()).toBe(true);
      // Drawn already: no skeleton, no pulsing strip.
      expect(document.querySelectorAll('a.di-preview-cell')).toHaveLength(3);
      expect(document.querySelectorAll('.di-preview-skeleton')).toHaveLength(0);
      expect(
        document
          .querySelector('.di-activity-strip')
          ?.classList.contains('di-activity-loading'),
      ).toBe(false);
      pop.destroy();
    });

    it('opens at once when every section is fresh', async () => {
      const told: Array<PreviewLoading | null> = [];
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: async () => samplePosts,
        onLoading: p => told.push(p),
      });
      pop.show({pinned: true});
      await vi.advanceTimersByTimeAsync(PICTURES_CAP_MS);
      expect(shown()).toBe(true);
      pop.hide();
      told.length = 0;

      pop.show({pinned: true});
      expect(shown()).toBe(true);
      expect(told).toEqual([]);
      pop.destroy();
    });

    it('draws a section that failed as failed, without asking again', async () => {
      const fetchPosts = vi.fn(async (): Promise<PostPreview[]> => {
        throw new Error('HTTP 500');
      });
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts,
        onLoading: () => {},
      });
      pop.show({pinned: true});
      await vi.advanceTimersByTimeAsync(0);
      expect(shown()).toBe(true);
      expect(document.querySelector('.di-preview-msg')?.textContent).toBe(
        'Could not load the recent uploads.',
      );
      expect(fetchPosts).toHaveBeenCalledTimes(1);
      pop.destroy();
    });

    it('is given up by a hide, and by nothing else meanwhile', async () => {
      let resolvePosts!: (p: PostPreview[]) => void;
      const told: Array<PreviewLoading | null> = [];
      const visible: boolean[] = [];
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: () => new Promise<PostPreview[]>(r => (resolvePosts = r)),
        onLoading: p => told.push(p),
        onVisibleChange: v => visible.push(v),
      });
      pop.show({pinned: true});
      // A hover, or a second press, while it loads.
      pop.show();
      pop.show({pinned: true});
      pop.scheduleHide();
      await vi.advanceTimersByTimeAsync(1000);
      expect(shown()).toBe(false);
      expect(told).toHaveLength(1);

      pop.hide();
      expect(told.at(-1)).toBeNull();
      expect(visible).toEqual([true, false]);
      resolvePosts(samplePosts);
      await vi.advanceTimersByTimeAsync(READY_CAP_MS);
      expect(shown()).toBe(false);
      expect(told).toHaveLength(2);
      pop.destroy();
    });

    it('a hover loads first too, and is given up when the pointer leaves', async () => {
      let resolvePosts!: (p: PostPreview[]) => void;
      const fetchPosts = vi.fn(
        () => new Promise<PostPreview[]>(r => (resolvePosts = r)),
      );
      const told: Array<PreviewLoading | null> = [];
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts,
        onLoading: p => told.push(p),
      });
      pop.show();
      expect(shown()).toBe(false);
      expect(told).toHaveLength(1);
      // The pointer leaves: no popover later, the note gone.
      pop.scheduleHide();
      expect(told.at(-1)).toBeNull();

      // Back on the icon: the request under way is the one waited for.
      pop.show();
      expect(fetchPosts).toHaveBeenCalledTimes(1);
      resolvePosts(samplePosts);
      await vi.advanceTimersByTimeAsync(PICTURES_CAP_MS);
      expect(shown()).toBe(true);
      // A hover's popover: it closes when the pointer leaves.
      pop.scheduleHide();
      await vi.advanceTimersByTimeAsync(2000);
      expect(shown()).toBe(false);
      pop.destroy();
    });

    it('a press while a hover loads pins what opens', async () => {
      let resolvePosts!: (p: PostPreview[]) => void;
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: () => new Promise<PostPreview[]>(r => (resolvePosts = r)),
        onLoading: () => {},
      });
      pop.show();
      pop.show({pinned: true});
      // Pinned by then: the pointer leaving gives nothing up.
      pop.scheduleHide();
      resolvePosts(samplePosts);
      await vi.advanceTimersByTimeAsync(PICTURES_CAP_MS);
      expect(shown()).toBe(true);
      pop.scheduleHide();
      await vi.advanceTimersByTimeAsync(2000);
      expect(shown()).toBe(true);
      pop.destroy();
    });

    it('opens with what it has when a section takes too long', async () => {
      const told: Array<PreviewLoading | null> = [];
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: NEVER,
        fetchActivity: async () => activity(),
        onLoading: p => told.push(p),
      });
      pop.show({pinned: true});
      await vi.advanceTimersByTimeAsync(READY_CAP_MS - 1);
      expect(shown()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(shown()).toBe(true);
      expect(told.at(-1)).toBeNull();
      // The late section loads in the open popover, as on a hover.
      expect(
        document.querySelectorAll('.di-preview-skeleton').length,
      ).toBeGreaterThan(0);
      expect(
        document.querySelectorAll('.di-activity-legend-item').length,
      ).toBeGreaterThan(0);
      pop.destroy();
    });

    it('without one, opens at once and loads inside', () => {
      const pop = createDashboardPreviewPopover({
        anchor: anchorWithRect({}),
        fetchPosts: NEVER,
      });
      pop.show({pinned: true});
      expect(shown()).toBe(true);
      expect(
        document.querySelectorAll('.di-preview-skeleton').length,
      ).toBeGreaterThan(0);
      pop.destroy();
    });
  });

  it('fills section A immediately while activity is still loading (background)', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: NEVER, // never resolves
    });
    pop.show();
    await flush();
    // A rendered…
    expect(document.querySelectorAll('a.di-preview-cell')).toHaveLength(3);
    // …while B is still showing its loading state (not blocked on activity).
    const strip = document.querySelector('.di-activity-strip');
    expect(strip?.classList.contains('di-activity-loading')).toBe(true);
    pop.destroy();
  });

  it('shows an empty message when there is no activity', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => activityWith([], {}),
    });
    pop.show();
    await flush();
    expect(document.querySelector('.di-activity-empty')?.textContent).toMatch(
      /no recent activity/i,
    );
    pop.destroy();
  });

  it('shows an error message when the activity fetch rejects', async () => {
    const anchor = anchorWithRect({});
    const pop = createDashboardPreviewPopover({
      anchor,
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => {
        throw new Error('boom');
      },
    });
    pop.show();
    await flush();
    expect(document.querySelector('.di-activity-empty')?.textContent).toMatch(
      /unavailable/i,
    );
    pop.destroy();
  });

  it('says so under the legend when some feeds did not load', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => ({
        ...activityWith([{type: 'upload', ts: 1}], {upload: 1}),
        failedFeeds: 2,
      }),
    });
    pop.show();
    await flush();
    expect(document.querySelectorAll('.di-activity-seg')).toHaveLength(1);
    expect(
      document.querySelector('.di-activity-legend > .di-activity-empty')
        ?.textContent,
    ).toBe('Some feeds did not load.');
    pop.destroy();
  });

  it('does not call it no activity when the feeds that loaded were empty', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: async () => samplePosts,
      fetchActivity: async () => ({...activityWith([], {}), failedFeeds: 3}),
    });
    pop.show();
    await flush();
    expect(document.querySelector('.di-activity-empty')?.textContent).toBe(
      'Activity unavailable.',
    );
    pop.destroy();
  });
});

describe('preview popover: At a glance (last 200) section', () => {
  const summary = {
    lines: [[{text: 'Last 200 uploads are clean', severity: 'good' as const}]],
    overflow: [],
  };

  it('is omitted without fetchSummary', () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: NEVER,
    });
    pop.show();
    expect(document.querySelector('.di-preview-summary')).toBeNull();
    pop.destroy();
  });

  it('renders the summary above the recent uploads once resolved', async () => {
    const fetchSummary = vi.fn(async () => summary);
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: NEVER,
      fetchSummary,
    });
    pop.show();
    const section = document.querySelector('.di-preview-summary');
    expect(section?.nextElementSibling?.className).toBe(
      'di-preview-section-head',
    );
    expect(section?.textContent).toContain('last 200 uploads');
    expect(section?.querySelector('.di-ps-text')?.textContent).toBe(
      'Summarising recent uploads…',
    );
    await flush();
    expect(section?.querySelector('.di-ps-tone--good')?.textContent).toBe(
      'Last 200 uploads are clean',
    );
    // A quick re-open serves the cache without refetching.
    pop.hide();
    pop.show();
    expect(fetchSummary).toHaveBeenCalledTimes(1);
    pop.destroy();
  });

  it('is asked again once the synced rows have changed', async () => {
    const fetchSummary = vi.fn(async () => summary);
    let rows = 1;
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: NEVER,
      fetchSummary,
      rowsVersion: () => rows,
    });
    pop.show();
    await flush();
    pop.hide();
    rows = 2;
    pop.show();
    expect(fetchSummary).toHaveBeenCalledTimes(2);
    pop.destroy();
  });

  it('shows a fallback message when the summary fails', async () => {
    const pop = createDashboardPreviewPopover({
      anchor: anchorWithRect({}),
      fetchPosts: NEVER,
      fetchSummary: () => Promise.reject(new Error('x')),
    });
    pop.show();
    await flush();
    expect(
      document.querySelector('.di-preview-summary .di-ps-text')?.textContent,
    ).toBe('Summary unavailable.');
    pop.destroy();
  });
});

it('tells when it opens and when it has closed, once each', () => {
  const seen: boolean[] = [];
  const pop = createDashboardPreviewPopover({
    anchor: anchorWithRect({left: 10, bottom: 10, width: 24}),
    fetchPosts: async () => [],
    onVisibleChange: v => seen.push(v),
  });
  pop.hide();
  pop.show();
  pop.hide();
  pop.hide();
  expect(seen).toEqual([true, false]);
  pop.destroy();
});
