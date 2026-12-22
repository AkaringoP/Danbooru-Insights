// @vitest-environment jsdom
import {describe, expect, it, vi} from 'vitest';
import {renderCreatedTagsWidget} from '../src/apps/user-widgets/created-tags-render';
import {renderTagCloudWidget} from '../src/ui/tag-cloud-widget';
import type {AnalyticsDataManager} from '../src/core/analytics-data-manager';
import type {TargetUser} from '../src/types';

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
