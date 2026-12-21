// @vitest-environment jsdom

import {describe, it, expect} from 'vitest';
import {
  calcTooltipPositionAbove,
  placePopoverBeside,
} from '../src/ui/popover-utils';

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
