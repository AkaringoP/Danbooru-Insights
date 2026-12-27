// @vitest-environment jsdom
import {describe, expect, it, vi} from 'vitest';
import {createTwoStepTap} from '../../src/ui/two-step-tap';

describe('resetOnScroll', () => {
  it('resets when a box scrolls, not only the window, until destroyed', () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    const onReset = vi.fn();
    const tap = createTwoStepTap<string>({
      insideElements: () => [box],
      onFirstTap: () => {},
      onSecondTap: () => {},
      onReset,
      resetOnScroll: true,
    });
    tap.tap('a');
    // A scroll event does not bubble: the dashboard's box scrolls.
    box.dispatchEvent(new Event('scroll'));
    expect(onReset).toHaveBeenCalledTimes(1);

    tap.tap('a');
    tap.destroy();
    box.dispatchEvent(new Event('scroll'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
