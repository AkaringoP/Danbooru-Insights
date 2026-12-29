// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {fadeIn, motionMs, prefersReducedMotion} from '../../src/ui/motion';

function stubReduce(reduce: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)',
    })),
  );
}

describe('motion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps durations when the viewer has not asked for less motion', () => {
    stubReduce(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(motionMs(200)).toBe(200);
  });

  it('makes durations 0 when the viewer asked for less motion', () => {
    stubReduce(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(motionMs(200)).toBe(0);
  });

  it('keeps durations without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
    expect(motionMs(150)).toBe(150);
  });

  describe('fadeIn', () => {
    const element = () => {
      const el = document.createElement('div');
      el.animate = vi.fn() as never;
      return el;
    };

    it('fades the new content in, from nothing to itself', () => {
      stubReduce(false);
      const el = element();
      fadeIn(el);
      expect(el.animate).toHaveBeenCalledWith(
        [{opacity: 0}, {opacity: 1}],
        expect.objectContaining({duration: 160}),
      );
    });

    it('does nothing for a viewer who asked for less motion', () => {
      stubReduce(true);
      const el = element();
      fadeIn(el);
      expect(el.animate).not.toHaveBeenCalled();
    });

    it('does nothing where there are no Web Animations', () => {
      stubReduce(false);
      expect(() => fadeIn(document.createElement('div'))).not.toThrow();
    });
  });
});
