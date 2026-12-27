// @vitest-environment jsdom
/** The tag cloud places its words in slices; a tab can change meanwhile. */
import {beforeEach, expect, it, vi} from 'vitest';

interface FakeRun {
  words: Array<Record<string, unknown>>;
  slice: number;
  started: boolean;
  stopped: boolean;
  end(): void;
}
const runs: FakeRun[] = [];

vi.mock('d3', async importOriginal => {
  const real = await importOriginal<Record<string, unknown>>();
  const cloud = () => {
    let onEnd: (words: unknown[]) => void = () => {};
    const run: FakeRun = {
      words: [],
      slice: Infinity,
      started: false,
      stopped: false,
      end: () => onEnd(run.words.map(w => ({...w, x: 0, y: 0, rotate: 0}))),
    };
    runs.push(run);
    const self: Record<string, (...args: never[]) => unknown> = {
      timeInterval: (ms: number) => ((run.slice = ms), self),
      words: (w: FakeRun['words']) => ((run.words = w), self),
      on: (_: string, fn: typeof onEnd) => ((onEnd = fn), self),
      start: () => ((run.started = true), self),
      stop: () => ((run.stopped = true), self),
    };
    for (const k of ['size', 'padding', 'rotate', 'font', 'fontSize']) {
      self[k] = () => self;
    }
    return self;
  };
  return {...real, layout: {cloud}};
});

import {renderTagCloudWidget} from '../../../src/ui/tag-cloud-widget';

beforeEach(() => {
  runs.length = 0;
  document.body.innerHTML = '';
  window.matchMedia = vi.fn(() => ({matches: false})) as never;
});

it('drops the layout of a tab left before it was done', async () => {
  const item = (name: string) => ({
    name,
    tagName: name,
    frequency: 0.5,
    count: 5,
  });
  const box = document.createElement('div');
  document.body.append(box);
  renderTagCloudWidget(box, {
    initialData: [item('general')],
    fetchData: async () => [item('artist')],
    userName: 'x',
    categories: [
      {id: 0, label: 'Gen', color: '#000'},
      {id: 1, label: 'Art', color: '#000'},
    ],
  } as never);
  expect(runs).toHaveLength(1);
  expect(runs[0]).toMatchObject({started: true, stopped: false});
  // Not one long stretch.
  expect(runs[0].slice).toBeLessThan(50);

  box.querySelectorAll<HTMLElement>('.di-pie-tab')[1].click();
  await vi.waitFor(() => expect(runs).toHaveLength(2));
  expect(runs[0].stopped).toBe(true);
  // A last slice that ends all the same draws nothing under the new tab.
  runs[0].end();
  expect(box.textContent).not.toContain('general');

  runs[1].end();
  expect(box.textContent).toContain('artist');
});
