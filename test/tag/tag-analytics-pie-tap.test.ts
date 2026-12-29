// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {TagAnalyticsChartRenderer} from '../../src/apps/tag-analytics-charts';
import {STATUS_COLORS} from '../../src/core/status-colors';
import type {TagAnalyticsMeta} from '../../src/types';

const META = {
  name: 'touhou',
  category: 3,
  statusCounts: {active: 80, deleted: 20},
  characterCounts: {hakurei_reimu: 300, others: 50},
} as unknown as TagAnalyticsMeta;

beforeEach(() => {
  // A phone, with reduced motion so that nothing waits for a transition.
  window.matchMedia = ((query: string) => ({
    matches:
      query === '(hover: none)' || query === '(prefers-reduced-motion: reduce)',
  })) as unknown as typeof window.matchMedia;
  document.body.innerHTML =
    '<div id="status-pie-chart"></div><div id="status-pie-legend"></div>';
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const fire = (el: Element, ...types: string[]) =>
  types.forEach(t => el.dispatchEvent(new MouseEvent(t, {bubbles: true})));
const tooltip = () => document.querySelector<HTMLElement>('.tag-pie-tooltip')!;
const slices = () =>
  Array.from(document.querySelectorAll('#status-pie-chart path'));

describe('the tag pie on a phone', () => {
  it('shows a slice on the first tap and opens it on the second', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    new TagAnalyticsChartRenderer().renderPieChart('status', META);

    fire(slices()[0], 'mouseover', 'click');
    expect(open).not.toHaveBeenCalled();
    expect(tooltip().textContent).toContain('Active: 80 (80%)');
    expect(tooltip().textContent).toContain('Tap again to open');

    fire(slices()[0], 'click');
    expect(open).toHaveBeenCalledTimes(1);
    expect(decodeURIComponent(String(open.mock.calls[0][0]))).toContain(
      'touhou status:active',
    );
  });

  it('shows the count on a tap on a legend row, and opens it on the second', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    new TagAnalyticsChartRenderer().renderPieChart('character', META);
    const [name, others] = document.querySelectorAll('.di-tag-pie-name');
    const share = document.querySelector('.di-tag-pie-share')!;
    const tap = (cell: Element) => {
      const click = new MouseEvent('click', {bubbles: true, cancelable: true});
      cell.dispatchEvent(click);
      // The row's link does not open by itself.
      expect(click.defaultPrevented).toBe(true);
    };
    tap(name);
    expect(tooltip().textContent).toContain('Hakurei Reimu: ≈300');
    expect(tooltip().textContent).toContain('Tap again to open');
    await vi.waitFor(() => expect(tooltip().style.opacity).toBe('1'));
    expect(open).not.toHaveBeenCalled();
    tap(share);
    expect(open).toHaveBeenCalledTimes(1);
    tap(others);
    expect(tooltip().textContent).toContain('Others: ≈50');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens nothing for Others, nor the slice tapped before it', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    new TagAnalyticsChartRenderer().renderPieChart('character', META);
    fire(slices()[0], 'mouseover', 'click');
    fire(slices()[1], 'mouseover', 'click', 'click');
    tooltip().click();
    expect(open).not.toHaveBeenCalled();
    expect(tooltip().textContent).toContain('Others');
  });

  it('marks estimates, and counted slices not', () => {
    const legend = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('.di-tag-pie-share'),
        b => [b.textContent, b.title.split('.')[0]],
      );
    const charts = new TagAnalyticsChartRenderer();
    charts.renderPieChart('character', META);
    expect(legend()).toEqual([
      ['≈85.7%', '≈300 posts'],
      ['≈14.3%', '≈50 posts'],
    ]);
    charts.renderPieChart('character', {
      ...META,
      relatedCountsExact: {character: true},
    });
    expect(legend()).toEqual([
      ['85.7%', '300 posts'],
      ['14.3%', '50 posts'],
    ]);
  });

  it('gives each slice its share of the whole', () => {
    new TagAnalyticsChartRenderer().renderPieChart('status', {
      ...META,
      statusCounts: {active: 19_990, deleted: 9, flagged: 1},
    });
    const shares = Array.from(
      document.querySelectorAll('#status-pie-legend b'),
      b => b.textContent,
    );
    expect(shares).toEqual(['100.0%', '<0.1%', '<0.1%']);
  });

  it('takes the colours of the user dashboard for the statuses', () => {
    new TagAnalyticsChartRenderer().renderPieChart('status', META);
    const swatch = document.querySelector<HTMLElement>('#status-pie-legend i')!;
    const probe = document.createElement('i');
    probe.style.color = STATUS_COLORS.active;
    expect(swatch.style.backgroundColor).toBe(probe.style.color);
  });
});
