import {afterEach, describe, expect, it, vi} from 'vitest';
import {createCachedFetcher} from '../../../src/ui/cached-fetcher';

afterEach(() => vi.useRealTimers());

describe('createCachedFetcher', () => {
  it('answers from what it has until the time is over', async () => {
    vi.useFakeTimers();
    let n = 0;
    const fetcher = createCachedFetcher(async () => ++n, {ttlMs: 1000});
    expect(fetcher.peekFresh()).toBeNull();
    expect(await fetcher.get()).toBe(1);
    expect(await fetcher.get()).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(fetcher.peekFresh()).toBeNull();
    expect(await fetcher.get()).toBe(2);
  });

  it('asks once for two callers, and keeps no value it is told not to', async () => {
    const fetch = vi.fn(async () => [] as number[]);
    const fetcher = createCachedFetcher(fetch, {
      ttlMs: 1000,
      isCacheable: v => v.length > 0,
    });
    await Promise.all([fetcher.get(), fetcher.get()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetcher.peekFresh()).toBeNull();
  });

  it('drops what it has when the data behind it changes', async () => {
    let version = 1;
    const fetcher = createCachedFetcher(async () => `of ${version}`, {
      ttlMs: 1000,
      version: () => version,
    });
    expect(await fetcher.get()).toBe('of 1');
    version = 2;
    expect(fetcher.peekFresh()).toBeNull();
    expect(await fetcher.get()).toBe('of 2');
  });

  it('neither joins nor keeps a fetch from before the change', async () => {
    let version = 1;
    const answers: Array<(v: string) => void> = [];
    const fetcher = createCachedFetcher(
      () => new Promise<string>(resolve => answers.push(resolve)),
      {ttlMs: 1000, version: () => version},
    );
    const before = fetcher.get();
    version = 2;
    const after = fetcher.get();
    answers[1]('new');
    expect(await after).toBe('new');
    answers[0]('old');
    expect(await before).toBe('old');
    expect(fetcher.peekFresh()).toBe('new');
  });
});
