import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  createResourceStore,
  ResourceLoadError,
  type ResourceDefs,
} from '../../../src/apps/dashboard-resources';
import type {ProgressState} from '../../../src/apps/progress-tracker';

interface Values {
  a: number;
  b: number;
  sum: number;
  broken: number;
  dependent: number;
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => (resolve = r));
  return {promise, resolve};
}

function makeDefs(overrides: Partial<ResourceDefs<Values>> = {}) {
  const calls = {a: 0, b: 0, sum: 0};
  const defs: ResourceDefs<Values> = {
    a: {
      label: 'a value',
      load: async () => {
        calls.a++;
        return 1;
      },
    },
    b: {
      label: 'b value',
      load: async rc => {
        calls.b++;
        rc.sub('counting');
        return 2;
      },
    },
    sum: {
      label: 'the sum',
      load: async rc => {
        calls.sum++;
        return (await rc.need('a')) + (await rc.need('b'));
      },
    },
    broken: {
      label: 'broken value',
      load: async () => {
        throw new Error('boom');
      },
    },
    dependent: {
      label: 'dependent value',
      load: async rc => (await rc.need('broken')) + 1,
    },
    ...overrides,
  };
  return {defs, calls};
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('createResourceStore', () => {
  it('makes a resource once, however many ask for it', async () => {
    const {defs, calls} = makeDefs();
    const store = createResourceStore(defs);
    await store.load([
      ['pie', ['a', 'sum']],
      ['glance', ['a']],
    ]);
    expect(calls).toEqual({a: 1, b: 1, sum: 1});
    expect(store.value('sum')).toBe(3);
  });

  it('traces who asked for each resource, dependencies included', async () => {
    const {defs} = makeDefs();
    const store = createResourceStore(defs);
    await store.load([
      ['pie', ['sum']],
      ['glance', ['a']],
    ]);
    const byKey = Object.fromEntries(store.trace().map(t => [t.key, t]));
    expect(byKey.sum.requestedBy).toEqual(['pie']);
    expect([...byKey.a.requestedBy].sort()).toEqual(['glance', 'resource:sum']);
    expect(byKey.b.requestedBy).toEqual(['resource:sum']);
    for (const t of store.trace()) {
      expect(t.state).toBe('done');
      expect(t.ms).toBeGreaterThanOrEqual(0);
    }
  });

  it('builds nothing that is not asked for', async () => {
    const {defs, calls} = makeDefs();
    const store = createResourceStore(defs);
    await store.load([['uploads', ['b']]]);
    expect(calls).toEqual({a: 0, b: 1, sum: 0});
    expect(store.peek('a')).toBeUndefined();
    expect(store.peek('b')).toBe(2);
    expect(() => store.value('a')).toThrow(/never asked for/);
  });

  it('refuses to read a resource still loading', () => {
    const gate = deferred<number>();
    const {defs} = makeDefs({a: {label: 'a value', load: () => gate.promise}});
    const store = createResourceStore(defs);
    void store.get('a', 'pie');
    expect(() => store.value('a')).toThrow(/loading/);
    gate.resolve(1);
  });

  it('logs a failure with its askers and what was still loading', async () => {
    const gate = deferred<number>();
    const {defs} = makeDefs({a: {label: 'a value', load: () => gate.promise}});
    const store = createResourceStore(defs, {label: 'Loading', name: 'test'});
    const loading = store.load([
      ['pie', ['broken', 'a']],
      ['glance', ['broken']],
    ]);
    // The failure is logged when it happens, before the rest ends.
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    const [message, meta] = warn.mock.calls[0] as [string, never];
    expect(message).toContain('Resource broken (broken value) failed');
    expect(meta).toMatchObject({
      requestedBy: ['pie', 'glance'],
      stillLoading: ['a value'],
    });
    gate.resolve(1);
    await expect(loading).rejects.toBeInstanceOf(ResourceLoadError);
  });

  it('waits for every resource before it rejects, and names the failed ones', async () => {
    const {defs} = makeDefs();
    const store = createResourceStore(defs);
    const error = await store
      .load([['pie', ['dependent', 'sum']]])
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ResourceLoadError);
    expect((error as ResourceLoadError).failed.sort()).toEqual([
      'broken',
      'dependent',
    ]);
    expect(store.value('sum')).toBe(3);
    const dependent = store.trace().find(t => t.key === 'dependent');
    expect(dependent?.error).toBe('dependent needs broken, which failed');
  });

  it('warns once for a root failure, not again for what depended on it', async () => {
    const {defs} = makeDefs();
    const store = createResourceStore(defs);
    await store.load([['pie', ['dependent']]]).catch(() => {});
    const resourceWarnings = warn.mock.calls.filter(([m]: unknown[]) =>
      String(m).includes('Resource '),
    );
    expect(resourceWarnings).toHaveLength(1);
    expect(String(resourceWarnings[0][0])).toContain('broken');
  });

  it('reports each resource as a step, with the one at work in the detail', async () => {
    const states: ProgressState[] = [];
    const {defs} = makeDefs();
    const store = createResourceStore(defs, {
      label: 'Loading dashboard',
      report: s => states.push(s),
    });
    await store.load([['pie', ['sum']]]);
    // Nothing asked for yet: no count.
    expect(states[0]).toEqual({label: 'Loading dashboard', detail: ''});
    expect(states.at(-1)?.label).toBe('Loading dashboard · 3 / 3');
    expect(states.map(s => s.detail)).toContain('b value: counting');
    expect(states.some(s => /Waiting for the sum/.test(s.detail ?? ''))).toBe(
      true,
    );
  });

  it('names three resources at work and counts the rest', async () => {
    const states: ProgressState[] = [];
    const gate = deferred<number>();
    const slow = {label: '', load: () => gate.promise};
    const {defs} = makeDefs({
      a: {...slow, label: 'one'},
      b: {...slow, label: 'two'},
      sum: {...slow, label: 'three'},
      dependent: {...slow, label: 'four'},
      broken: {...slow, label: 'five'},
    });
    const store = createResourceStore(defs, {
      label: 'Loading',
      report: s => states.push(s),
    });
    const loading = store.load([
      ['x', ['a', 'b', 'sum', 'dependent', 'broken']],
    ]);
    await vi.waitFor(() =>
      expect(states.map(s => s.detail)).toContain(
        'Waiting for one, two, three and 2 more',
      ),
    );
    gate.resolve(1);
    await loading;
  });

  it('stops driving the spinner once the load has ended', async () => {
    const report = vi.fn();
    const {defs} = makeDefs();
    const store = createResourceStore(defs, {label: 'Loading', report});
    await store.load([['pie', ['a']]]);
    report.mockClear();
    await store.get('b', 'pie-tab');
    expect(report).not.toHaveBeenCalled();
  });
});
