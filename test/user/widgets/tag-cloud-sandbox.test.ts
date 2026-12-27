// @vitest-environment jsdom
/**
 * In a sandbox (`src/page-context.ts`) d3-cloud adds itself to `window.d3`,
 * an object apart from the d3 the script has.
 */
import {afterEach, expect, it, vi} from 'vitest';
import {renderTagCloudWidget} from '../../../src/ui/tag-cloud-widget';

type D3Window = Window & {d3?: unknown};

afterEach(() => {
  delete (window as D3Window).d3;
  document.body.innerHTML = '';
});

function draw(): HTMLElement {
  window.matchMedia = vi.fn(() => ({matches: false})) as never;
  const box = document.createElement('div');
  document.body.append(box);
  renderTagCloudWidget(box, {
    initialData: [{name: 'smile', tagName: 'smile', frequency: 0.5, count: 5}],
    fetchData: async () => [],
    userName: 'x',
    categories: [{id: 0, label: 'Gen', color: '#000'}],
  } as never);
  return box;
}

it('finds the layout on the window', () => {
  const start = vi.fn();
  const layout: unknown = new Proxy(
    {},
    {get: (_, name) => (name === 'start' ? start : () => layout)},
  );
  (window as D3Window).d3 = {layout: {cloud: () => layout}};
  draw();
  expect(start).toHaveBeenCalledTimes(1);
});

it('says so when the library is nowhere', () => {
  expect(draw().textContent).toContain('d3-cloud library not loaded');
});
