// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {motionMs, prefersReducedMotion} from '../../src/ui/motion';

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
});
