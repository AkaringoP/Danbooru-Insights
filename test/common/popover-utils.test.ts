// @vitest-environment jsdom

import {afterEach, describe, it, expect, vi} from 'vitest';
import {
  bodyOffset,
  calcTooltipPositionAbove,
  calcTooltipPositionByPointer,
  fitPopoverHeight,
  placePopoverBeside,
} from '../../src/ui/popover-utils';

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

describe('calcTooltipPositionAbove', () => {
  it('stands over the target, centred, with an 8px gap', () => {
    const el = anchorWithRect({left: 300, top: 200, width: 20});
    expect(calcTooltipPositionAbove(el, 100, 30)).toEqual({
      top: 200 - 30 - 8,
      left: 310 - 50,
    });
  });

  it('keeps 8px from the viewport edges', () => {
    // jsdom window.innerWidth defaults to 1024.
    const left = anchorWithRect({left: 0, top: 100, width: 10});
    expect(calcTooltipPositionAbove(left, 100, 30).left).toBe(8);
    const right = anchorWithRect({left: 1015, top: 100, width: 10});
    expect(calcTooltipPositionAbove(right, 100, 30).left).toBe(1024 - 108);
  });
});

// The graph's tooltip: on a phone, a tap on the last week's days left half
// of it past the screen's right edge.
describe('calcTooltipPositionByPointer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stands to the right of the pointer where there is room', () => {
    expect(
      calcTooltipPositionByPointer({pageX: 100, pageY: 200}, 90, 50),
    ).toEqual({left: 110, top: 172});
  });

  it('goes above and centred when the right side is short', () => {
    // jsdom window.innerWidth defaults to 1024.
    expect(
      calcTooltipPositionByPointer({pageX: 960, pageY: 200}, 90, 50),
    ).toEqual({left: 915, top: 135});
  });

  it('keeps 5px from the right edge, the left edge and the top', () => {
    expect(
      calcTooltipPositionByPointer({pageX: 1015, pageY: 200}, 90, 50).left,
    ).toBe(1024 - 90 - 5);
    expect(
      calcTooltipPositionByPointer({pageX: 20, pageY: 200}, 1200, 50).left,
    ).toBe(5);
    expect(
      calcTooltipPositionByPointer({pageX: 100, pageY: 10}, 90, 50).top,
    ).toBe(5);
  });

  it('counts the page scroll on both axes', () => {
    vi.stubGlobal('scrollX', 300);
    vi.stubGlobal('scrollY', 1000);
    expect(
      calcTooltipPositionByPointer({pageX: 1315, pageY: 1010}, 90, 50),
    ).toEqual({left: 300 + 1024 - 90 - 5, top: 1005});
  });
});

/**
 * A dashboard holds the page still by fixing `<body>` at minus the scroll
 * (`core/scroll-lock.ts`). A tooltip on `<body>` is then placed from the
 * body's box, and the window's scroll reads 0.
 */
describe('bodyOffset', () => {
  const realRect = document.body.getBoundingClientRect;
  afterEach(() => {
    document.body.style.position = '';
    document.body.getBoundingClientRect = realRect;
    vi.unstubAllGlobals();
  });
  /** The page as the scroll lock leaves it, opened `scrolled` px down. */
  const lockAt = (scrolled: number) => {
    document.body.style.position = 'fixed';
    document.body.getBoundingClientRect = () =>
      ({left: 0, top: -scrolled, right: 1024, bottom: 2000}) as DOMRect;
  };

  it('is the page scroll while the body is not positioned', () => {
    vi.stubGlobal('pageYOffset', 300);
    vi.stubGlobal('pageXOffset', 12);
    expect(bodyOffset()).toEqual({top: 300, left: 12});
  });

  it("is the body's own displacement while the scroll lock holds it", () => {
    lockAt(300);
    expect(bodyOffset()).toEqual({top: 300, left: 0});
  });

  it('keeps a tooltip over its target in a dashboard opened 300px down', () => {
    lockAt(300);
    const month = anchorWithRect({left: 300, top: 200, width: 20});
    // In the body's coordinates: 300 below the viewport's.
    expect(calcTooltipPositionAbove(month, 100, 30)).toEqual({
      top: 200 + 300 - 30 - 8,
      left: 310 - 50,
    });
  });
});

describe('fitPopoverHeight', () => {
  /** A popover 600px tall over all, 574 of it content, 137px down. */
  function popover(): HTMLElement {
    const el = document.createElement('div');
    el.style.height = '574px';
    document.body.appendChild(el);
    Object.defineProperty(el, 'offsetHeight', {get: () => 600});
    el.getBoundingClientRect = () => ({top: 137}) as DOMRect;
    return el;
  }

  it('leaves one that fits alone', () => {
    vi.stubGlobal('innerHeight', 745);
    const el = popover();
    fitPopoverHeight(el);
    expect(el.style.maxHeight).toBe('');
    expect(el.className).toBe('');
  });

  it('lets a taller one scroll, its end 8px inside the screen', () => {
    vi.stubGlobal('innerHeight', 640);
    const el = popover();
    fitPopoverHeight(el);
    // 640 − 137 − 8, less the 26px of padding and border.
    expect(el.style.maxHeight).toBe('469px');
    expect(el.classList.contains('di-popover--scrolls')).toBe(true);
  });
});

describe('placePopoverBeside', () => {
  /** A 246px-wide popover (220 content + 12px padding + 1px border). */
  function popover(): HTMLElement {
    const el = document.createElement('div');
    el.style.width = '220px';
    el.style.padding = '12px';
    document.body.appendChild(el);
    Object.defineProperty(el, 'offsetWidth', {get: () => 246});
    Object.defineProperty(el, 'clientWidth', {get: () => 244});
    return el;
  }
  function viewport(width: number) {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: width,
      configurable: true,
    });
  }

  it('stays to the right of the anchor when it fits', () => {
    viewport(1280);
    const el = popover();
    placePopoverBeside(el, anchorWithRect({top: 40, right: 300, bottom: 60}));
    expect(el.style.top).toBe('40px');
    expect(el.style.left).toBe('310px');
    expect(el.style.width).toBe('220px');
  });

  it('goes below the anchor, inside a phone screen, when the right is short', () => {
    viewport(412);
    const el = popover();
    placePopoverBeside(
      el,
      anchorWithRect({left: 250, top: 40, right: 270, bottom: 60}),
    );
    expect(el.style.top).toBe('68px');
    // 412 − 246 − 8: its right edge 8px inside the screen.
    expect(el.style.left).toBe('158px');
    expect(el.style.width).toBe('220px');
  });

  it('narrows to the screen when wider than it', () => {
    viewport(240);
    const el = popover();
    placePopoverBeside(
      el,
      anchorWithRect({left: 100, top: 40, right: 120, bottom: 60}),
    );
    expect(el.style.left).toBe('8px');
    // 240 − 16 margins − 26 frame.
    expect(el.style.width).toBe('198px');
  });
});
