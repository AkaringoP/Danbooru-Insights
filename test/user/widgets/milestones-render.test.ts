/**
 * @vitest-environment jsdom
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {renderMilestonesWidget} from '../../../src/apps/user-widgets/milestones-render';
import type {MilestoneEntry, TargetUser} from '../../../src/types';

const milestone = (n: number, rating = 'g', thumb = true) =>
  ({
    milestone: n,
    post: {
      id: n * 10,
      rating,
      score: n + 5,
      created_at: '2020-05-06T07:08:09.000-05:00',
      preview_file_url: thumb ? `https://cdn.donmai.us/${n}.jpg` : undefined,
    },
  }) as unknown as MilestoneEntry;

async function setUp({
  list = [milestone(1), milestone(100)],
  total = 150,
  next = 200 as number | null,
  nsfw = false,
  user = {id: '42', name: 'a'} as TargetUser,
} = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const manager = {
    getMilestones: vi.fn(async () => list),
    rowCount: vi.fn(async () => total),
    getNextMilestone: vi.fn(() => next),
  };
  const widget = await renderMilestonesWidget(
    host,
    manager as unknown as AnalyticsDataManager,
    {targetUser: user},
    nsfw,
  );
  const $ = (selector: string) => host.querySelector<HTMLElement>(selector);
  const choose = async (value: string) => {
    const select = $('select') as HTMLSelectElement;
    select.value = value;
    const calls = manager.getMilestones.mock.calls.length;
    select.dispatchEvent(new Event('change'));
    await vi.waitFor(() =>
      expect(manager.getNextMilestone).toHaveBeenCalledTimes(calls + 1),
    );
    await Promise.resolve();
  };
  return {host, manager, widget, $, choose};
}

describe('the milestones widget', () => {
  beforeEach(() => document.body.replaceChildren());

  it('draws a card for each: post, day, score, picture', async () => {
    const {host} = await setUp();
    const cards = [...host.querySelectorAll('a')];
    expect(cards.map(c => c.getAttribute('href'))).toEqual([
      '/posts/10',
      '/posts/1000',
    ]);
    expect(cards[1].querySelector('.di-milestones-type')!.textContent).toBe(
      '100',
    );
    expect(cards[1].querySelector('.di-milestones-date')!.textContent).toBe(
      '2020-05-06',
    );
    expect(cards[1].querySelector('.di-milestones-score')!.textContent).toBe(
      'Score: 105',
    );
    expect(cards[1].querySelector('img')!.src).toBe(
      'https://cdn.donmai.us/100.jpg',
    );
  });

  it('shows how far the next one is, from the last reached', async () => {
    const {$} = await setUp({total: 175, next: 200});
    expect($('.di-milestones-next-value')!.textContent).toBe('200');
    expect($('.di-milestones-next-remaining')!.textContent).toBe(
      '25 remaining',
    );
    expect($('.di-milestones-next-pct')!.textContent).toBe('75%');
    expect($('.di-milestones-next-fill')!.style.width).toBe('75%');
  });

  it('has no next card without a next milestone', async () => {
    const {$} = await setUp({next: null});
    expect($('.di-next-milestone-card')).toBeNull();
  });

  it('hides the pictures of questionable posts until NSFW is on', async () => {
    const list = [
      milestone(1, 'q'),
      milestone(2, 's'),
      milestone(3, 'g', false),
    ];
    const {host, widget, manager} = await setUp({list});
    const pictures = () => [...host.querySelectorAll('img')].map(i => i.src);
    expect(pictures()).toEqual(['https://cdn.donmai.us/2.jpg']);
    await widget.onNsfwChange(true);
    expect(pictures()).toEqual([
      'https://cdn.donmai.us/1.jpg',
      'https://cdn.donmai.us/2.jpg',
    ]);
    expect(manager.getMilestones).toHaveBeenLastCalledWith(
      expect.objectContaining({id: '42'}),
      true,
      'auto',
    );
  });

  it('asks again for the interval chosen, and keeps it chosen', async () => {
    const {manager, choose, $} = await setUp();
    for (const [value, step] of [
      ['2500', 2500],
      ['repdigit', 'repdigit'],
      ['auto', 'auto'],
    ] as const) {
      await choose(value);
      expect(manager.getMilestones).toHaveBeenLastCalledWith(
        expect.anything(),
        false,
        step,
      );
      expect(manager.getNextMilestone).toHaveBeenLastCalledWith(150, step);
      expect(($('select') as HTMLSelectElement).value).toBe(value);
    }
  });

  it('offers the wide intervals once the uploads are there', async () => {
    const offered = async (total: number) => {
      const {host} = await setUp({total});
      return [...host.querySelectorAll('option')].map(o => o.textContent);
    };
    const always = ['Every 1k', 'Every 2.5k', 'Every 5k', 'Every 10k'];
    expect(await offered(150)).toEqual(['Auto', ...always, 'Repdigit']);
    expect(await offered(500000)).toEqual(['Auto', ...always, 'Repdigit']);
    expect(await offered(500001)).toEqual([
      'Auto',
      ...always,
      'Every 25k',
      'Repdigit',
    ]);
    expect(await offered(1000001)).toEqual([
      'Auto',
      ...always,
      'Every 25k',
      'Every 50k',
      'Repdigit',
    ]);
  });

  it('says so when there are none, the interval still a choice', async () => {
    const {host, manager, choose} = await setUp({list: []});
    expect(host.textContent).toContain('No milestones found.');
    await choose('1000');
    expect(manager.getMilestones).toHaveBeenLastCalledWith(
      expect.anything(),
      false,
      1000,
    );
    await choose('repdigit');
    expect(manager.getMilestones).toHaveBeenLastCalledWith(
      expect.anything(),
      false,
      'repdigit',
    );
  });

  it('counts nothing for a user without an id', async () => {
    const {manager} = await setUp({
      user: {id: null, name: 'a'} as unknown as TargetUser,
    });
    expect(manager.rowCount).not.toHaveBeenCalled();
    expect(manager.getNextMilestone).toHaveBeenCalledWith(0, 'auto');
  });

  describe('Show More', () => {
    const many = (n: number) => Array.from({length: n}, (_, i) => milestone(i));

    it('stays away with six or fewer', async () => {
      const {$} = await setUp({list: many(6)});
      expect($('#analytics-milestone-toggle')!.style.display).toBe('none');
    });

    it('opens and closes the rest, and stays open when redrawn', async () => {
      const {$, widget} = await setUp({list: many(7)});
      const btn = () => $('#analytics-milestone-toggle')!;
      const grid = () => $('#analytics-milestone-container')!;
      const collapsed = () =>
        grid().classList.contains('di-milestone-collapsed');
      expect(btn().style.display).toBe('block');
      expect([btn().textContent, collapsed()]).toEqual(['Show More', true]);
      expect(grid().style.maxHeight).toBe('110px');
      btn().click();
      expect([btn().textContent, collapsed()]).toEqual(['Show Less', false]);
      await widget.onNsfwChange(true);
      expect([btn().textContent, collapsed()]).toEqual(['Show Less', false]);
      btn().click();
      expect([btn().textContent, collapsed()]).toEqual(['Show More', true]);
      expect(grid().style.maxHeight).toBe('110px');
    });
  });
});
