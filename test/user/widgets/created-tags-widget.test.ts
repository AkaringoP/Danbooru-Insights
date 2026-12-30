// @vitest-environment jsdom
import {describe, expect, it, vi} from 'vitest';
import {renderCreatedTagsWidget} from '../../../src/apps/user-widgets/created-tags-render';
import {renderTagCloudWidget} from '../../../src/ui/tag-cloud-widget';
import type {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import type {CreatedTagItem, TargetUser} from '../../../src/types';

const USER = {name: 'fixture_user', id: '42'} as unknown as TargetUser;

describe('a load that failed is not "none"', () => {
  it('Created Tags says it failed and asks again', async () => {
    const getCreatedTags = vi
      .fn()
      .mockRejectedValueOnce(new Error('HTTP 500'))
      .mockResolvedValueOnce([]);
    const host = document.createElement('div');
    renderCreatedTagsWidget(
      host,
      {getCreatedTags} as unknown as AnalyticsDataManager,
      USER,
    );
    // Lazy: it loads when asked to, or by itself.
    host.querySelector<HTMLElement>('button')?.click();
    await vi.waitFor(() =>
      expect(host.textContent).toContain('Could not load'),
    );
    host.querySelector<HTMLElement>('.di-load-failed-retry')!.click();
    await vi.waitFor(() => expect(getCreatedTags).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(host.textContent).not.toContain('Could not load'),
    );
  });

  it('the tag cloud says it failed and asks again', async () => {
    window.matchMedia = (() => ({
      matches: false,
    })) as unknown as typeof window.matchMedia;
    const fetchData = vi
      .fn()
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValueOnce([]);
    const host = document.createElement('div');
    renderTagCloudWidget(host, {
      initialData: null,
      fetchData,
      userName: 'fixture_user',
      categories: [{id: 0, label: 'General', color: '#009be6'}],
    });
    // Nothing came with the dashboard: the widget asks by itself first.
    await vi.waitFor(() =>
      expect(host.textContent).toContain('Could not load'),
    );
    host.querySelector<HTMLElement>('.di-load-failed-retry')!.click();
    await vi.waitFor(() =>
      expect(host.textContent).toContain('No tags to show here'),
    );
    expect(fetchData).toHaveBeenCalledWith(0);
  });
});

describe('the table of created tags', () => {
  const tag = (
    tagName: string,
    postCount: number | null,
    reportDate: string,
    more: Partial<CreatedTagItem> = {},
  ): CreatedTagItem => ({
    tagName,
    displayName: tagName.replace(/_/g, ' '),
    postCount,
    reportDate,
    isDeprecated: false,
    aliasedTo: null,
    ...more,
  });

  async function setUp(items: CreatedTagItem[]) {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const getCreatedTags = vi.fn(
      async (_user: TargetUser, onProgress: (msg: string) => void) => {
        onProgress('Reading page 2');
        progress.push(
          document.getElementById('di-created-tags-progress')!.textContent!,
        );
        return items;
      },
    );
    const progress: string[] = [];
    renderCreatedTagsWidget(
      host,
      {getCreatedTags} as unknown as AnalyticsDataManager,
      USER,
    );
    expect(getCreatedTags).not.toHaveBeenCalled();
    host.querySelector<HTMLElement>('#di-load-created-tags')!.click();
    await vi.waitFor(() =>
      expect(
        host.querySelector('table, .di-created-tags-message'),
      ).not.toBeNull(),
    );
    const column = (n: number) =>
      [...host.querySelectorAll('tbody tr')].map(
        r => (r as HTMLTableRowElement).cells[n].textContent,
      );
    const sort = (mode: string) =>
      host.querySelector<HTMLElement>(`[data-sort="${mode}"]`)!;
    return {host, progress, column, sort};
  }

  const three = () => [
    tag('b_tag', 1234, '2024-01-03'),
    tag('c_tag', 5, '2024-01-01'),
    tag('a_tag', 99, '2024-01-02'),
  ];

  it('is sorted by posts, the most first, with their number', async () => {
    const {host, column, progress} = await setUp(three());
    expect(progress).toEqual(['Reading page 2']);
    expect(host.textContent).toContain('Created Tags · 3');
    expect(column(0)).toEqual(['b tag', 'a tag', 'c tag']);
    expect(column(1)).toEqual(['1,234', '99', '5']);
    expect(column(3)).toEqual(['2024-01-03', '2024-01-02', '2024-01-01']);
    expect(host.querySelector('.di-created-tags-pager')).toBeNull();
  });

  it('sorts by the column clicked, the other way round on a second', async () => {
    const {column, sort} = await setUp(three());
    sort('name').click();
    expect(column(0)).toEqual(['a tag', 'b tag', 'c tag']);
    expect(sort('name').textContent).toContain('▲');
    sort('name').click();
    expect(column(0)).toEqual(['c tag', 'b tag', 'a tag']);
    expect(sort('name').textContent).toContain('▼');
    sort('date').click();
    expect(column(0)).toEqual(['b tag', 'a tag', 'c tag']);
    sort('posts').dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab'}));
    expect(sort('date').className).toContain('di-cts-th--active');
    sort('date').dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(column(0)).toEqual(['c tag', 'a tag', 'b tag']);
  });

  it('says what became of each, an alias linking to its target', async () => {
    const {host, column} = await setUp([
      tag('live', 4, '2024-01-01'),
      tag('old', 3, '2024-01-01', {isDeprecated: true}),
      tag('moved', 2, '2024-01-01', {aliasedTo: 'new_<name>'}),
      tag('gone', 0, '2024-01-01'),
    ]);
    expect(column(2)).toEqual([
      'Active',
      'Deprecated',
      'Alias of new <name>',
      'Empty',
    ]);
    const links = [...host.querySelectorAll('tbody tr:nth-child(3) a')];
    expect(links.map(a => a.getAttribute('href'))).toEqual([
      '/wiki_pages/new_%3Cname%3E',
      '/wiki_pages/new_%3Cname%3E',
    ]);
  });

  it('does not call a tag empty whose alias could not be checked', async () => {
    const {column, sort} = await setUp([
      tag('unsure', null, '2024-01-01'),
      tag('gone', 0, '2024-01-01'),
      tag('live', 4, '2024-01-01'),
    ]);
    expect(column(0)).toEqual(['live', 'gone', 'unsure']);
    expect(column(1)).toEqual(['4', '0', '?']);
    expect(column(2)).toEqual(['Active', 'Empty', 'Not checked']);
    sort('posts').click();
    expect(column(0)).toEqual(['unsure', 'gone', 'live']);
  });

  it('comes in pages of twenty, a new sort starting at the first', async () => {
    const {host, column, sort} = await setUp(
      Array.from({length: 45}, (_, i) =>
        tag(`t${String(i).padStart(2, '0')}`, i, '2024-01-01'),
      ),
    );
    const pages = () => [...host.querySelectorAll<HTMLElement>('[data-page]')];
    expect(pages().map(p => p.textContent)).toEqual(['1', '2', '3']);
    expect(column(0)).toHaveLength(20);
    pages()[2].click();
    expect(column(0)).toEqual(['t04', 't03', 't02', 't01', 't00']);
    expect(pages()[2].getAttribute('aria-current')).toBe('page');
    sort('name').click();
    expect(column(0)[0]).toBe('t00');
    expect(pages()[0].getAttribute('aria-current')).toBe('page');
  });

  it('says so when the reports name none', async () => {
    const {host} = await setUp([]);
    expect(host.textContent).toContain(
      'No created tags found in NNTBot reports.',
    );
  });
});
