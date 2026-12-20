// @vitest-environment jsdom

import {describe, it, expect} from 'vitest';
import {calcTooltipPositionAbove} from '../src/ui/popover-utils';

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
