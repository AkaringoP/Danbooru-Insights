// @vitest-environment jsdom
import {afterEach, describe, expect, it} from 'vitest';
import {chartRequestUrl, viewerUserId} from '../src/core/chart-request';

describe('the request not to be drawn', () => {
  it("is Danbooru's DMail form to the author, filled in", () => {
    const url = new URL(chartRequestUrl('hide'), 'https://danbooru.donmai.us');
    expect(url.pathname).toBe('/dmails/new');
    // The attributes DmailPolicy permits for a new DMail.
    expect([...url.searchParams.keys()]).toEqual([
      'dmail[to_id]',
      'dmail[title]',
      'dmail[body]',
    ]);
    expect(url.searchParams.get('dmail[to_id]')).toBe('701499');
    expect(url.searchParams.get('dmail[title]')).toBe(
      'DanbooruInsights: leave me out of Uploader Type',
    );
    expect(url.searchParams.get('dmail[body]')).toContain(
      "Please do not draw my account on other people's Uploader Type charts",
    );
  });

  it('has a form of its own to be drawn again', () => {
    const url = new URL(chartRequestUrl('show'), 'https://danbooru.donmai.us');
    expect(url.searchParams.get('dmail[title]')).toBe(
      'DanbooruInsights: draw me in Uploader Type again',
    );
    expect(url.searchParams.get('dmail[body]')).toContain('again');
  });
});

describe('the viewer', () => {
  afterEach(() => document.body.removeAttribute('data-current-user-id'));

  it('is the logged-in account of the page', () => {
    document.body.setAttribute('data-current-user-id', '42');
    expect(viewerUserId()).toBe(42);
  });

  it('is nobody when logged out', () => {
    expect(viewerUserId()).toBeNull();
    for (const value of ['null', '', '0', 'abc']) {
      document.body.setAttribute('data-current-user-id', value);
      expect(viewerUserId()).toBeNull();
    }
  });
});
