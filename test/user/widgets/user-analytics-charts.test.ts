// @vitest-environment jsdom

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';

// d3 itself is unused on the "empty data" / scaffolding-only paths exercised
// here. Mock it out so renderPieWidget's transitive `import * as d3` does
// not try to evaluate D3's module-level globals against JSDOM. The actual
// chart-rendering D3 path is covered by the Playwright baseline.
vi.mock('d3', () => ({}));
vi.mock('../../../src/ui/popover-utils', async () => {
  const actual = await vi.importActual<
    typeof import('../../../src/ui/popover-utils')
  >('../../../src/ui/popover-utils');
  return {
    ...actual,
    // Avoid attaching a real tooltip to document.body across tests.
    createBodyTooltip: vi.fn(() => document.createElement('div')),
  };
});

import {
  processSlices,
  renderPieLegend,
  renderPieWidget,
} from '../../../src/apps/user-widgets/pie-render';
import {renderHistoryChart} from '../../../src/apps/user-widgets/monthly-render';
import {
  compactCount,
  totalAxisMax,
} from '../../../src/apps/user-widgets/shared/axis';
import type {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import type {MilestoneEntry, TargetUser} from '../../../src/types';

const TARGET_USER: TargetUser = {
  name: 'fixture_user',
  normalizedName: 'fixture_user',
  id: '42',
  created_at: '2020-01-01T00:00:00Z',
  joinDate: new Date('2020-01-01T00:00:00Z'),
  level_string: 'Member',
};

/** Stub data manager: every fetch method resolves to an empty array so any
 *  async loadTab() call settles cleanly without surfacing as an unhandled
 *  rejection in the test runner. */
function makeStubDataManager(): AnalyticsDataManager {
  const noop = vi.fn(async () => []);
  return {
    getCharacterDistribution: noop,
    getCopyrightDistribution: noop,
    getFavCopyrightDistribution: noop,
    getArtistDistribution: noop,
    getStatusDistribution: noop,
    getRatingDistribution: noop,
    getBreastsDistribution: noop,
    getHairLengthDistribution: noop,
    getHairColorDistribution: noop,
    getGenderDistribution: noop,
    getCommentaryDistribution: noop,
    getTranslationDistribution: noop,
    enrichDeferredThumbnails: vi.fn(async () => {}),
    loadFailed: () => false,
  } as unknown as AnalyticsDataManager;
}

function makeContainer(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('renderPieWidget - initial scaffolding', () => {
  it('injects the 13-tab DOM structure into the container', () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );

    const tabs = container.querySelectorAll('.di-pie-tab');
    expect(tabs.length).toBe(13);

    const modes = Array.from(tabs).map(t => t.getAttribute('data-mode'));
    expect(modes).toEqual([
      'copyright',
      'character',
      'artist',
      'fav_copyright',
      'status',
      'rating',
      'commentary',
      'translation',
      'source',
      'gender',
      'breasts',
      'hair_length',
      'hair_color',
    ]);

    expect(container.querySelector('.pie-content')).not.toBeNull();
  });

  it('hides the breasts tab when initial NSFW is disabled', () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );
    const boobBtn = container.querySelector(
      '.di-pie-tab[data-mode="breasts"]',
    ) as HTMLElement;
    expect(boobBtn.style.display).toBe('none');
  });

  it('shows the breasts tab when initial NSFW is enabled', () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {},
      true,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );
    const boobBtn = container.querySelector(
      '.di-pie-tab[data-mode="breasts"]',
    ) as HTMLElement;
    expect(boobBtn.style.display).toBe('block');
  });
});

describe('renderPieWidget - empty/loading branches', () => {
  it('renders the "Nothing to show here" message when the active tab has an empty array', async () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {copyright: []},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );

    // loadTab('copyright') runs synchronously inside the constructor because
    // pieData['copyright'] is already present (empty array is truthy enough
    // for the gate); renderPieContent's data.length===0 branch fires.
    const pieContent = container.querySelector('.pie-content') as HTMLElement;
    expect(pieContent.textContent).toContain('Nothing to show here');
  });

  it('says a chart that failed could not be loaded, and asks again', async () => {
    const container = makeContainer();
    const dm = makeStubDataManager();
    const load = vi.fn(async () => []);
    dm.getRatingDistribution = load;
    dm.loadFailed = key => key === 'rating_dist';
    renderPieWidget(
      container,
      {copyright: []},
      false,
      dm,
      {targetUser: TARGET_USER},
      null,
    );
    const pieContent = container.querySelector('.pie-content') as HTMLElement;
    expect(pieContent.textContent).toContain('Nothing to show here');

    container
      .querySelector<HTMLElement>('.di-pie-tab[data-mode="rating"]')!
      .click();
    await vi.waitFor(() =>
      expect(pieContent.textContent).toContain('Could not load this chart'),
    );
    expect(load).toHaveBeenCalledTimes(1);
    pieContent.querySelector<HTMLElement>('.di-load-failed-retry')!.click();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });

  it('says the Source tab waits for the stored sources when it is empty', () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {copyright: [], source: []},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );
    (
      container.querySelector('.di-pie-tab[data-mode="source"]') as HTMLElement
    ).click();
    const pieContent = container.querySelector('.pie-content') as HTMLElement;
    expect(pieContent.textContent).toContain(
      'Waiting for the stored posts to be updated with their sources',
    );
  });

  it('shows the stored posts update on the Source tab, then asks again', async () => {
    const container = makeContainer();
    const dm = makeStubDataManager();
    const sources = [
      {name: 'Pixiv', count: 9, frequency: 0, thumb: '', isOther: false},
    ];
    const getSource = vi.fn(async () => sources);
    (dm as unknown as {getSourceDistribution: unknown}).getSourceDistribution =
      getSource;
    const pie = renderPieWidget(
      container,
      {copyright: [], source: []},
      false,
      dm,
      {targetUser: TARGET_USER},
      null,
    );
    (
      container.querySelector('.di-pie-tab[data-mode="source"]') as HTMLElement
    ).click();
    pie.onStoredPostsProgress(1, 4);
    const pieContent = container.querySelector('.pie-content') as HTMLElement;
    expect(pieContent.textContent).toContain('Updating stored posts · 25%');
    pie.onStoredPostsProgress(3, 4);
    expect(pieContent.textContent).toContain('Updating stored posts · 75%');

    pie.onStoredPostsUpdated();
    await vi.waitFor(() => expect(getSource).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(
        container.querySelector('.di-pie-content')?.textContent,
      ).not.toContain('Waiting for'),
    );
  });

  it('shows how far the Fav_Copy and Artist counts are while they run', async () => {
    for (const tab of ['fav_copyright', 'artist'] as const) {
      document.body.innerHTML = '';
      const container = makeContainer();
      const dm = makeStubDataManager();
      let finish: (v: unknown[]) => void = () => {};
      let report: (done: number, total: number) => void = () => {};
      const method =
        tab === 'artist'
          ? 'getArtistDistribution'
          : 'getFavCopyrightDistribution';
      (dm as unknown as Record<string, unknown>)[method] = vi.fn(
        (
          _u: unknown,
          _f: unknown,
          _s: unknown,
          onProgress: (d: number, t: number) => void,
        ) => {
          report = onProgress;
          return new Promise(resolve => (finish = resolve));
        },
      );
      renderPieWidget(
        container,
        {copyright: []},
        false,
        dm,
        {targetUser: TARGET_USER},
        null,
      );
      (
        container.querySelector(
          `.di-pie-tab[data-mode="${tab}"]`,
        ) as HTMLElement
      ).click();
      await vi.waitFor(() => expect(dm[method]).toHaveBeenCalled());
      const content = container.querySelector('.pie-content') as HTMLElement;
      report(0, 10);
      expect(content.textContent).toContain('Counting · 0%');
      report(4, 10);
      expect(content.textContent, tab).toContain('Counting · 40%');
      finish([]);
      await vi.waitFor(() =>
        expect(content.textContent).toContain('Nothing to show here'),
      );
    }
  });

  it('draws the Artist estimates at once and counts on in the badge', async () => {
    const container = makeContainer();
    const dm = makeStubDataManager();
    let finish: (v: unknown[]) => void = () => {};
    let report: (done: number, total: number) => void = () => {};
    let estimate: (items: unknown[]) => void = () => {};
    // Zero counts stay on the pre-d3 path ("Nothing to show here").
    const row = (name: string) => ({
      name,
      tagName: name,
      count: 0,
      frequency: 0,
      thumb: null,
      isOther: false,
    });
    dm.getArtistDistribution = vi.fn(
      (_u, _f, _s, onProgress, onEstimate) =>
        new Promise(resolve => {
          report = onProgress as typeof report;
          estimate = onEstimate as typeof estimate;
          finish = resolve as typeof finish;
        }),
    ) as unknown as typeof dm.getArtistDistribution;
    renderPieWidget(
      container,
      {copyright: []},
      false,
      dm,
      {targetUser: TARGET_USER},
      null,
    );
    const tab = (mode: string) =>
      container.querySelector(
        `.di-pie-tab[data-mode="${mode}"]`,
      ) as HTMLElement;
    const badge = container.querySelector('.di-pie-updating-badge');
    const active = () => badge?.classList.contains('is-active');
    tab('artist').click();
    await vi.waitFor(() => expect(dm.getArtistDistribution).toHaveBeenCalled());

    estimate([row('a')]);
    expect(container.querySelector('.di-pie-loading')).toBeNull();
    report(4, 10);
    expect(active()).toBe(true);
    expect(badge?.textContent).toContain('Counting · 40%');
    // The badge is the Artist tab's alone.
    tab('copyright').click();
    expect(active()).toBe(false);
    tab('artist').click();
    expect(active()).toBe(true);

    finish([row('a')]);
    await vi.waitFor(() => expect(active()).toBe(false));
    expect(badge?.textContent).toContain('Updating…');
  });

  it("asks for the prepared Artist pie's thumbnails when its tab opens", async () => {
    const container = makeContainer();
    const dm = makeStubDataManager();
    renderPieWidget(
      container,
      {copyright: [], artist: []},
      false,
      dm,
      {targetUser: TARGET_USER},
      null,
    );
    expect(dm.enrichDeferredThumbnails).not.toHaveBeenCalled();
    (
      container.querySelector('.di-pie-tab[data-mode="artist"]') as HTMLElement
    ).click();
    await vi.waitFor(() =>
      expect(dm.enrichDeferredThumbnails).toHaveBeenCalledWith(
        'artist_dist',
        TARGET_USER,
      ),
    );
    expect(dm.getArtistDistribution).not.toHaveBeenCalled();
  });

  it('keeps the placeholder "Loading..." message until loadTab resolves', async () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );
    const pieContent = container.querySelector('.pie-content') as HTMLElement;
    // Synchronously after construction, before the async loadTab resolves.
    expect(pieContent.textContent?.trim()).toMatch(/Loading/);
  });
});

describe('renderPieWidget - onNsfwChange callback', () => {
  it('shows/hides the breasts tab on subsequent NSFW changes', () => {
    const container = makeContainer();
    const {onNsfwChange} = renderPieWidget(
      container,
      {},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );

    const boobBtn = container.querySelector(
      '.di-pie-tab[data-mode="breasts"]',
    ) as HTMLElement;
    expect(boobBtn.style.display).toBe('none');

    onNsfwChange(true);
    expect(boobBtn.style.display).toBe('block');

    onNsfwChange(false);
    expect(boobBtn.style.display).toBe('none');
  });
});

describe('renderPieWidget - DanbooruInsights:DataUpdated subscription', () => {
  it('live-patches the active tab: re-renders from a matching DataUpdated event', async () => {
    // The live-patch handler replaces pieData[tab] with the event's fresh data
    // and re-renders the active tab, so a background revalidate lands on the
    // open dashboard without a reopen. d3 is mocked, so we stay on the pre-d3 path by sending a zero-count row: renderPieContent
    // short-circuits to "Nothing to show here" in place of the failure, proving
    // the fresh data was ingested and the active tab re-rendered.
    const container = makeContainer();
    const dm = makeStubDataManager();
    let failed = true;
    dm.loadFailed = () => failed;
    renderPieWidget(container, {}, false, dm, {targetUser: TARGET_USER}, null);

    const pieContent = container.querySelector('.pie-content') as HTMLElement;
    // Let the initial loadTab (stub → [], a failed one) settle first, so it
    // doesn't clobber the event below.
    await vi.waitFor(() =>
      expect(pieContent.textContent).toContain('Could not load this chart'),
    );
    failed = false;

    window.dispatchEvent(
      new CustomEvent('DanbooruInsights:DataUpdated', {
        detail: {
          contentType: 'copyright_dist', // default active tab
          data: [
            {
              name: 'Hatsune Miku',
              tagName: 'hatsune_miku',
              count: 0,
              frequency: 0,
              thumb: 'https://example.com/miku.webp',
              isOther: false,
            },
          ],
        },
      }),
    );

    await vi.waitFor(() =>
      expect(pieContent.textContent).toContain('Nothing to show here'),
    );
  });

  it('ignores DataUpdated events for unknown contentTypes', () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      {copyright: []},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );
    // Should not throw / do anything for a contentType the pie doesn't map.
    expect(() =>
      window.dispatchEvent(
        new CustomEvent('DanbooruInsights:DataUpdated', {
          detail: {contentType: 'created_tags', data: [{name: 'x', count: 1}]},
        }),
      ),
    ).not.toThrow();
  });
});

describe('renderPieWidget - tab click handler', () => {
  it('updates the active-tab style when a non-NSFW tab is clicked', async () => {
    const container = makeContainer();
    renderPieWidget(
      container,
      // Pre-load empty arrays so loadTab takes the "no fetch needed" path
      // and renderPieContent short-circuits on data.length===0: it keeps the
      // test off the d3 render path (which is covered by the Playwright
      // baseline). Without these the tab click would resolve loadTab via
      // the stub data manager and reach the d3 call sites mocked as {}.
      {copyright: [], character: []},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );

    const charBtn = container.querySelector(
      '.di-pie-tab[data-mode="character"]',
    ) as HTMLElement;
    const copyBtn = container.querySelector(
      '.di-pie-tab[data-mode="copyright"]',
    ) as HTMLElement;

    // Sanity: copyright is the initial active tab and carries the dark
    // background updatePieTabs assigns.
    expect(copyBtn.style.background).toContain('di-btn-active-bg');
    expect(charBtn.style.background).toContain('di-bg-tertiary');

    charBtn.click();
    // Yield so the click handler's synchronous updatePieTabs() and
    // loadTab() chain run.
    await Promise.resolve();

    expect(charBtn.style.background).toContain('di-btn-active-bg');
    expect(copyBtn.style.background).toContain('di-bg-tertiary');
  });
});

describe('renderPieWidget: lazy-revalidate event contract', () => {
  /**
   * The pie and the app talk over three CustomEvents. Both endpoints are
   * plain strings (the tab name, the piestats cacheKey, the event name),
   * so TypeScript cannot catch a rename on one side. The app's half
   * (schedulePieRevalidate) is covered in user-analytics-app.test.ts; this
   * pins the pie's half so the pair cannot drift apart silently.
   */
  function mountPie(): HTMLElement {
    const container = makeContainer();
    renderPieWidget(
      container,
      {},
      false,
      makeStubDataManager(),
      {targetUser: TARGET_USER},
      null,
    );
    return container;
  }

  function clickTab(container: HTMLElement, mode: string): void {
    const tab = container.querySelector(
      `.di-pie-tab[data-mode="${mode}"]`,
    ) as HTMLElement;
    expect(tab, `tab "${mode}" should exist`).not.toBeNull();
    tab.click();
  }

  it('announces a tab switch with the piestats cacheKey, not the tab name', async () => {
    // schedulePieRevalidate looks the starter up by cacheKey ('copyright_dist'),
    // so emitting the bare tab name would silently match nothing and that
    // tab would never revalidate.
    const container = mountPie();
    const seen: string[] = [];
    const onActivated = (e: Event) => {
      seen.push((e as CustomEvent).detail?.contentType);
    };
    window.addEventListener('DanbooruInsights:PieTabActivated', onActivated);

    clickTab(container, 'character');
    clickTab(container, 'status');

    window.removeEventListener('DanbooruInsights:PieTabActivated', onActivated);
    expect(seen).toEqual(['character_dist', 'status_dist']);
  });

  it('does not re-announce the tab already showing', async () => {
    // The pie opens on copyright; clicking it is not a switch, and firing
    // anyway would burn the app's fire-once starter for no reason.
    const container = mountPie();
    const onActivated = vi.fn();
    window.addEventListener('DanbooruInsights:PieTabActivated', onActivated);

    clickTab(container, 'copyright');

    window.removeEventListener('DanbooruInsights:PieTabActivated', onActivated);
    expect(onActivated).not.toHaveBeenCalled();
  });

  it('shows the Updating badge only while the visible tab is refreshing', async () => {
    const container = mountPie();
    const badge = container.querySelector(
      '.di-pie-updating-badge',
    ) as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.classList.contains('is-active')).toBe(false);

    const refreshing = (contentType: string, active: boolean) =>
      window.dispatchEvent(
        new CustomEvent('DanbooruInsights:PieTabRefreshing', {
          detail: {contentType, active},
        }),
      );

    // A background refresh of a tab the user is not looking at must stay
    // invisible, otherwise the badge claims the shown counts are pending.
    refreshing('character_dist', true);
    expect(badge.classList.contains('is-active')).toBe(false);

    refreshing('copyright_dist', true);
    expect(badge.classList.contains('is-active')).toBe(true);

    refreshing('copyright_dist', false);
    expect(badge.classList.contains('is-active')).toBe(false);
  });

  it('carries the badge over when switching to a tab still refreshing', async () => {
    const container = mountPie();
    const badge = container.querySelector(
      '.di-pie-updating-badge',
    ) as HTMLElement;

    window.dispatchEvent(
      new CustomEvent('DanbooruInsights:PieTabRefreshing', {
        detail: {contentType: 'character_dist', active: true},
      }),
    );
    expect(badge.classList.contains('is-active')).toBe(false);

    // Switching to it must adopt its in-flight state; the refresh started
    // before the switch and no further event is coming until it settles.
    clickTab(container, 'character');
    expect(badge.classList.contains('is-active')).toBe(true);
  });

  it('ignores refresh events for content types the pie does not show', () => {
    const container = mountPie();
    const badge = container.querySelector(
      '.di-pie-updating-badge',
    ) as HTMLElement;

    expect(() =>
      window.dispatchEvent(
        new CustomEvent('DanbooruInsights:PieTabRefreshing', {
          detail: {contentType: 'tag_cloud_general', active: true},
        }),
      ),
    ).not.toThrow();
    expect(badge.classList.contains('is-active')).toBe(false);
  });
});

describe('renderPieWidget: lazy tab loading', () => {
  // On a cold cache six tabs arrive without data and load when opened.
  // Hair_L / Hair_C had no branch in the on-open fetcher and silently
  // rendered "Nothing to show here".
  const FETCHER_BY_TAB: Record<string, keyof AnalyticsDataManager> = {
    character: 'getCharacterDistribution',
    fav_copyright: 'getFavCopyrightDistribution',
    artist: 'getArtistDistribution',
    source: 'getSourceDistribution',
    status: 'getStatusDistribution',
    rating: 'getRatingDistribution',
    breasts: 'getBreastsDistribution',
    hair_length: 'getHairLengthDistribution',
    hair_color: 'getHairColorDistribution',
    gender: 'getGenderDistribution',
    commentary: 'getCommentaryDistribution',
    translation: 'getTranslationDistribution',
  };

  it('every tab without preloaded data fetches its own distribution on open', async () => {
    const dm = Object.fromEntries(
      Object.values(FETCHER_BY_TAB).map(m => [m, vi.fn(async () => [])]),
    ) as unknown as AnalyticsDataManager;
    dm.loadFailed = () => false;
    const container = makeContainer();
    renderPieWidget(
      container,
      {copyright: []},
      true,
      dm,
      {targetUser: TARGET_USER},
      null,
    );

    const tabs = Array.from(
      container.querySelectorAll<HTMLElement>('.di-pie-tab'),
    )
      .map(b => b.getAttribute('data-mode') ?? '')
      .filter(mode => mode !== 'copyright');
    // Every rendered tab is covered by this table, so a new tab without a
    // fetch branch fails here too.
    expect(tabs.sort()).toEqual(Object.keys(FETCHER_BY_TAB).sort());

    for (const mode of tabs) {
      (
        container.querySelector(
          `.di-pie-tab[data-mode="${mode}"]`,
        ) as HTMLElement
      ).click();
      await Promise.resolve();
      await Promise.resolve();
      const fetcher = dm[FETCHER_BY_TAB[mode]] as ReturnType<typeof vi.fn>;
      expect(fetcher, `tab ${mode}`).toHaveBeenCalledTimes(1);
    }
  });
});

describe('pie legend: unknown slices', () => {
  // A count the server would not give (422 over the viewer's tag limit, a
  // null) is an `unknown` slice: "—" in the legend, not a 0.0% that reads
  // as "none", and no share of the pie.
  const DATA = [
    {name: 'Commentary', tagName: 'commentary', count: 30},
    {name: 'Requested', tagName: 'commentary_request', count: 10},
    {name: 'Untagged', tagName: 'untagged_commentary', count: 0, unknown: true},
  ].map(d => ({...d, frequency: 0, thumb: null, isOther: false}));

  it('carries the flag into the slice details', () => {
    const slices = processSlices(DATA, 'commentary');
    expect(slices[2].details).toMatchObject({kind: 'tag', unknown: true});
    expect(slices[2].value).toBe(0);
  });

  it('shows "—" with an explanation instead of a percentage', () => {
    const legendDiv = document.createElement('div');
    renderPieLegend({
      legendDiv,
      processedData: processSlices(DATA, 'commentary'),
      currentPieTab: 'commentary',
      pctFor: label => (label === 'Commentary' ? '75.0%' : '25.0%'),
      normalizedName: 'fixture_user',
    });

    const rows = Array.from(
      legendDiv.querySelectorAll<HTMLElement>('.di-pie-legend-count'),
    );
    expect(rows.map(r => r.textContent)).toEqual(['75.0%', '25.0%', '—']);
    expect(rows[2].title).toMatch(/^Unknown/);
  });
});

describe('pie legend: a row under the mouse', () => {
  const sub = (tagName: string, count: number) => ({
    name: tagName,
    tagName,
    count,
    frequency: 0.1,
    thumb: null,
    isOther: false,
  });

  it('stands out of the others while its own chart is shown', () => {
    vi.useFakeTimers();
    const legendDiv = document.createElement('div');
    document.body.append(legendDiv);
    renderPieLegend({
      legendDiv,
      processedData: processSlices(
        [
          {
            ...sub('fate', 300),
            subTags: [
              {...sub('fate/a', 200), share: 0.67},
              {...sub('fate/b', 90), share: 0.3},
            ],
          },
          sub('touhou', 200),
        ],
        'copyright',
      ),
      currentPieTab: 'copyright',
      pctFor: () => '50.0%',
      normalizedName: 'fixture_user',
    });
    const shown = () =>
      Array.from(legendDiv.querySelectorAll('.di-pie-legend-row'), row =>
        row.classList.contains('di-pie-legend-row--shown'),
      );
    const rows = legendDiv.querySelectorAll('.di-pie-legend-row');
    rows[0].dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(200);
    expect(shown()).toEqual([true, false]);
    rows[1].dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(200);
    expect(shown()).toEqual([false, true]);
    legendDiv.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(200);
    expect(shown()).toEqual([false, false]);
    legendDiv.remove();
    vi.useRealTimers();
  });
});

describe('pie legend: Others', () => {
  const DATA = [
    {name: 'fate', tagName: 'fate', count: 300, isOther: false},
    {name: 'touhou', tagName: 'touhou', count: 200, isOther: false},
    {name: 'original', tagName: 'original', count: 100, isOther: false},
    {name: 'Others', tagName: '', count: 50, isOther: true},
  ].map(d => ({...d, frequency: 0.2, thumb: null}));
  const others = (tab: string) => {
    const legendDiv = document.createElement('div');
    renderPieLegend({
      legendDiv,
      processedData: processSlices(DATA, tab),
      currentPieTab: tab,
      pctFor: () => '25.0%',
      normalizedName: 'fixture_user',
    });
    return legendDiv.lastElementChild!.querySelector('a');
  };
  afterEach(() => document.body.removeAttribute('data-current-user-level'));

  it('is a search without the tags drawn, from Gold', () => {
    document.body.dataset.currentUserLevel = '30';
    for (const tab of ['copyright', 'character']) {
      expect(decodeURIComponent(others(tab)!.getAttribute('href')!)).toBe(
        '/posts?tags=user:fixture_user -fate -touhou -original',
      );
    }
    expect(others('artist')).toBeNull();
  });

  it('is a plain name for a Member', () => {
    document.body.dataset.currentUserLevel = '20';
    expect(others('copyright')).toBeNull();
  });
});

describe('pie legend: Fav_Copy estimated slices (v10)', () => {
  const DATA = [
    {name: 'fate', tagName: 'fate', count: 300},
    {name: 'touhou', tagName: 'touhou', count: 200, estimated: true},
  ].map(d => ({...d, frequency: 0.2, thumb: null, isOther: false}));

  it('marks the estimate with "≈" and explains it', () => {
    const legendDiv = document.createElement('div');
    renderPieLegend({
      legendDiv,
      processedData: processSlices(DATA, 'fav_copyright'),
      currentPieTab: 'fav_copyright',
      pctFor: label => (label === 'fate' ? '60.0%' : '40.0%'),
      normalizedName: 'fixture_user',
    });
    const rows = Array.from(
      legendDiv.querySelectorAll<HTMLElement>('.di-pie-legend-count'),
    );
    expect(rows.map(r => r.textContent)).toEqual(['60.0%', '≈40.0%']);
    expect(rows[0].title).toBe('300');
    expect(rows[1].title).toMatch(/^≈200\. Estimated from a sample/);
  });

  it('has no sub-series hover rows', () => {
    const legendDiv = document.createElement('div');
    renderPieLegend({
      legendDiv,
      processedData: processSlices(DATA, 'fav_copyright'),
      currentPieTab: 'fav_copyright',
      pctFor: () => '50.0%',
      normalizedName: 'fixture_user',
    });
    expect(legendDiv.querySelector('[data-di-subtag-idx]')).toBeNull();
  });
});

describe('renderHistoryChart - month column click (CSP-safe)', () => {
  // Danbooru's CSP (2026-11-11) blocks inline `onclick` attributes, so the
  // month → search link must come from a real listener.
  const MONTHLY = [
    {
      date: '2024-01',
      count: 3,
      label: 'Jan 2024',
      ratings: {g: 2, s: 1, q: 0, e: 0},
    },
    {
      date: '2024-02',
      count: 5,
      label: 'Feb 2024',
      ratings: {g: 1, s: 1, q: 1, e: 2},
    },
  ];
  const STAR: MilestoneEntry = {
    milestone: 1,
    post: {
      id: 777,
      created_at: '2024-02-15T12:00:00Z',
      uploader_id: 42,
      rating: 'g',
    },
  };

  let lifetime: AbortController;
  // isTouchDevice() asks `(hover: none)`; jsdom has no matchMedia.
  // Reduced motion too: d3 is mocked out here, so the rating segments must
  // move at once, as they do for a viewer who asked for less motion.
  function setTouch(touch: boolean) {
    window.matchMedia = ((query: string) => ({
      matches:
        (touch && query === '(hover: none)') ||
        query === '(prefers-reduced-motion: reduce)',
    })) as unknown as typeof window.matchMedia;
  }

  async function renderChart(milestones: MilestoneEntry[] = []) {
    const dm = {
      getMonthlyStats: vi.fn(async () => MONTHLY),
    } as unknown as AnalyticsDataManager;
    const container = makeContainer();
    document.body.appendChild(container);
    await renderHistoryChart(
      container,
      dm,
      {targetUser: TARGET_USER},
      milestones,
      [],
      lifetime.signal,
    );
    return container;
  }

  it('leaves no tooltip behind when the widget went while its months loaded', async () => {
    setTouch(true);
    let serve: (months: typeof MONTHLY) => void = () => {};
    const dm = {
      getMonthlyStats: vi.fn(
        () => new Promise<typeof MONTHLY>(resolve => (serve = resolve)),
      ),
    } as unknown as AnalyticsDataManager;
    const container = makeContainer();
    document.body.appendChild(container);
    const drawn = renderHistoryChart(
      container,
      dm,
      {targetUser: TARGET_USER},
      [],
      [],
      lifetime.signal,
    );
    // Hidden in the layout editor, or the dashboard closed, mid-load.
    lifetime.abort();
    serve(MONTHLY);
    await drawn;
    expect(document.querySelector('.di-monthly-tooltip')).toBeNull();
  });

  const tooltip = () =>
    document.querySelector<HTMLElement>('.di-monthly-tooltip');
  const shown = () =>
    tooltip()?.classList.contains('di-monthly-tooltip--shown') ?? false;

  beforeEach(() => {
    lifetime = new AbortController();
    setTouch(false);
  });

  afterEach(() => {
    lifetime.abort();
    delete (window as {matchMedia?: unknown}).matchMedia;
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('renders no inline event handler attributes', async () => {
    const container = await renderChart([STAR]);
    const withHandler = Array.from(container.querySelectorAll('*')).filter(el =>
      Array.from(el.attributes).some(a => /^on/i.test(a.name)),
    );
    expect(withHandler).toEqual([]);
  });

  it('opens the clicked month search in a new tab', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await renderChart();
    const columns = container.querySelectorAll('.month-column');
    expect(columns.length).toBe(2);

    columns[0]
      .querySelector('.column-overlay')!
      .dispatchEvent(new MouseEvent('click', {bubbles: true}));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      '/posts?tags=user:fixture_user+date:2024-01-01...2024-02-01',
      '_blank',
    );
  });

  it('has the whole period in a strip while the months scroll', async () => {
    const fits = await renderChart();
    expect(fits.querySelector('.di-period-strip')).toBeNull();
    const width = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockReturnValue(400);
    const container = await renderChart();
    width.mockRestore();
    const strip = container.querySelector('.di-monthly-card > svg')!;
    expect(strip.getAttribute('class')).toBe('di-period-strip');
    expect(strip.getAttribute('width')).toBe(String(45 + 400 + 40));
    expect(strip.querySelector('.di-period-strip-year')?.textContent).toBe(
      '2024',
    );
    // Half of the 800px drawing shows, and the frame moves with it.
    const frame = strip.querySelector('.di-period-strip-window')!;
    expect(frame.getAttribute('width')).toBe('200');
    const scroller = container.querySelector('.di-monthly-scroll')!;
    scroller.scrollLeft = 400;
    scroller.dispatchEvent(new Event('scroll'));
    expect(frame.getAttribute('x')).toBe('245');
  });

  it("the strip follows the ratings chosen, like the total's line", async () => {
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const width = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockReturnValue(400);
    const container = await renderChart();
    width.mockRestore();
    const line = container.querySelector('.di-period-strip-line')!;
    const all = line.getAttribute('d');
    const ratings =
      container.querySelectorAll<HTMLElement>('.di-monthly-rating');
    ratings[3].click();
    expect(line.getAttribute('d')).not.toBe(all);
    ratings[3].click();
    expect(line.getAttribute('d')).toBe(all);
    vi.unstubAllGlobals();
  });

  it('opens the ratings shown only', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await renderChart();
    container.querySelectorAll<HTMLElement>('.di-monthly-rating')[2].click();
    container
      .querySelector('.column-overlay')!
      .dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(open).toHaveBeenCalledWith(
      '/posts?tags=user:fixture_user+date:2024-01-01...2024-02-01+rating:q',
      '_blank',
    );
  });

  it('does not open a month search when a milestone star is clicked', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await renderChart([STAR]);
    const star = Array.from(container.querySelectorAll('svg text')).find(t =>
      t.textContent?.includes('★'),
    );
    expect(star).toBeDefined();

    star!.dispatchEvent(new MouseEvent('click', {bubbles: true}));

    expect(open).not.toHaveBeenCalled();
  });

  it('shows the total with every rating on, and picks ratings by click', async () => {
    const container = await renderChart();
    const chart = container.querySelector<HTMLElement>('.di-monthly-chart')!;
    const buttons = Array.from(
      container.querySelectorAll<HTMLElement>('.di-monthly-rating'),
    );
    const pressed = () =>
      buttons.map(b => b.getAttribute('aria-pressed')).join(',');
    expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual([
      'G: General',
      'S: Sensitive',
      'Q: Questionable',
      'E: Explicit',
    ]);
    expect(pressed()).toBe('true,true,true,true');
    expect(chart.classList.contains('di-monthly-chart--rating')).toBe(false);

    // With all on, a click keeps that rating alone.
    buttons[3].click();
    expect(pressed()).toBe('false,false,false,true');
    expect(chart.classList.contains('di-monthly-chart--rating')).toBe(true);
    // The next clicks add others…
    buttons[0].click();
    expect(pressed()).toBe('true,false,false,true');
    // …or drop them; dropping the last turns all four back on.
    buttons[0].click();
    buttons[3].click();
    expect(pressed()).toBe('true,true,true,true');
    expect(chart.classList.contains('di-monthly-chart--rating')).toBe(false);
  });

  it('stacks the ratings shown, General at the bottom, on the same scale', async () => {
    const container = await renderChart();
    const [jan, feb] = Array.from(container.querySelectorAll('.month-column'));
    const febSegs = Array.from(
      feb.querySelectorAll<SVGRectElement>('.di-monthly-segs rect'),
    );
    expect(febSegs.map(r => r.getAttribute('fill'))).toEqual([
      '#28a745',
      '#fd7e14',
      '#8250df',
      '#dc3545',
    ]);
    // A rating with no uploads draws nothing.
    expect(jan.querySelectorAll('.di-monthly-segs rect')).toHaveLength(2);

    const bar = feb.querySelector('.monthly-bar')!;
    const base =
      Number(bar.getAttribute('y')) + Number(bar.getAttribute('height'));
    const h = (r: Element) => Number(r.getAttribute('height'));
    const y = (r: Element) => Number(r.getAttribute('y'));
    // Feb: G 1, S 1, Q 1, E 2 of 5: E is two fifths of the bar.
    expect(h(febSegs[3])).toBeCloseTo(
      (Number(bar.getAttribute('height')) * 2) / 5,
      6,
    );

    const buttons =
      container.querySelectorAll<HTMLElement>('.di-monthly-rating');
    buttons[3].click(); // E alone: from the base.
    expect(y(febSegs[3])).toBeCloseTo(base - h(febSegs[3]), 6);
    // The ratings turned off lie flat where they would sit.
    expect(febSegs.map(h)).toEqual([0, 0, 0, h(febSegs[3])]);
    expect(h(febSegs[3])).toBeGreaterThan(0);
    buttons[0].click(); // G and E: G at the bottom, E on it.
    expect(y(febSegs[0])).toBeCloseTo(base - h(febSegs[0]), 6);
    expect(y(febSegs[3])).toBeCloseTo(y(febSegs[0]) - h(febSegs[3]), 6);
  });

  it("adds the shown ratings' counts to the tooltip", async () => {
    const container = await renderChart();
    const overlay = container.querySelectorAll('.column-overlay')[1];
    overlay.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    // With all four on, all four (the month is drawn cut by rating).
    expect(tooltip()!.textContent).toBe(
      'Feb 2024: 5 uploadsG 1 · S 1 · Q 1 · E 2Cumulative: 8',
    );
    expect(
      overlay
        .closest('.month-column')!
        .classList.contains('di-monthly-column--active'),
    ).toBe(true);

    overlay.dispatchEvent(new MouseEvent('mouseout', {bubbles: true}));
    const buttons =
      container.querySelectorAll<HTMLElement>('.di-monthly-rating');
    buttons[0].click();
    buttons[3].click();
    overlay.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    expect(tooltip()!.textContent).toBe(
      'Feb 2024: 5 uploadsG 1 · E 2Cumulative: 5',
    );
  });

  it('names every month and makes the latest the Tab stop', async () => {
    const container = await renderChart();
    const columns = Array.from(container.querySelectorAll('.month-column'));
    expect(columns.map(c => c.getAttribute('aria-label'))).toEqual([
      'Jan 2024: 3 uploads, 3 in total',
      'Feb 2024: 5 uploads, 8 in total',
    ]);
    expect(columns.map(c => c.getAttribute('tabindex'))).toEqual(['-1', '0']);
    expect(container.querySelector('.month-column title')).toBeNull();
  });

  it('shows the month on hover and hides it on leaving', async () => {
    const container = await renderChart();
    const overlay = container.querySelector('.column-overlay')!;
    overlay.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    expect(shown()).toBe(true);
    expect(tooltip()!.textContent).toBe(
      'Jan 2024: 3 uploadsG 2 · S 1 · Q 0 · E 0Cumulative: 3',
    );
    overlay.dispatchEvent(
      new MouseEvent('mouseout', {bubbles: true, relatedTarget: container}),
    );
    expect(shown()).toBe(false);
  });

  it('moves between months by arrow key and opens one by Enter', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await renderChart();
    const columns = container.querySelectorAll('.month-column');
    const key = (el: Element, k: string) =>
      el.dispatchEvent(new KeyboardEvent('keydown', {key: k, bubbles: true}));
    key(columns[1], 'ArrowLeft');
    expect(columns[0].getAttribute('tabindex')).toBe('0');
    expect(columns[1].getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(columns[0]);
    key(columns[0], 'ArrowLeft'); // the first month stays
    expect(document.activeElement).toBe(columns[0]);
    key(columns[0], 'Enter');
    expect(open).toHaveBeenCalledWith(
      '/posts?tags=user:fixture_user+date:2024-01-01...2024-02-01',
      '_blank',
    );
  });

  it('on touch, a tap shows the month and a tap on the tooltip opens it', async () => {
    setTouch(true);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await renderChart();
    const overlay = container.querySelector('.column-overlay')!;
    overlay.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(open).not.toHaveBeenCalled();
    expect(shown()).toBe(true);
    expect(tooltip()!.textContent).toBe(
      'Jan 2024: 3 uploadsG 2 · S 1 · Q 0 · E 0Cumulative: 3Tap again to open',
    );

    tooltip()!.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(open).toHaveBeenCalledWith(
      '/posts?tags=user:fixture_user+date:2024-01-01...2024-02-01',
      '_blank',
    );
    expect(shown()).toBe(false);
  });

  it('on touch, a second tap on the month opens it', async () => {
    setTouch(true);
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const container = await renderChart();
    const overlay = container.querySelector('.column-overlay')!;
    overlay.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    overlay.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(open).toHaveBeenCalledTimes(1);
    expect(shown()).toBe(false);
  });

  it('takes its tooltip away when the widget goes', async () => {
    await renderChart();
    expect(tooltip()).not.toBeNull();
    lifetime.abort();
    expect(tooltip()).toBeNull();
  });

  describe('running total', () => {
    // 3 then 8 uploads: an axis to 8 in the grid's four steps, over the
    // 155px between the base line (175) and the top.
    const BASE = 175;
    const PER_POST = 155 / 8;
    const points = (container: HTMLElement) =>
      (
        container.querySelector('.di-monthly-total-line')!.getAttribute('d') ??
        ''
      )
        .split(/[ML]/)
        .filter(Boolean)
        .map(pair => pair.split(',').map(Number));

    it('draws a line through each month, on an axis of its own', async () => {
      const container = await renderChart();
      const line = points(container);
      expect(line).toHaveLength(2);
      expect(line[0][1]).toBeCloseTo(BASE - 3 * PER_POST, 6);
      expect(line[1][1]).toBeCloseTo(BASE - 8 * PER_POST, 6);
      // Each point over the middle of its month.
      const columns = container.querySelectorAll('.month-column');
      expect(line.map(p => p[0])).toEqual(
        Array.from(columns, c => Number(c.getAttribute('data-cx'))),
      );
      const labels = Array.from(
        container.querySelectorAll('.di-monthly-total-axis text'),
        t => t.textContent,
      );
      expect(labels).toEqual(['0', '2', '4', '6', '8']);
      expect(
        container.querySelector('.di-monthly-total-key')?.textContent,
      ).toBe('Cumulative');
    });

    it('is switched off and on by its key, the tooltip with it', async () => {
      const container = await renderChart();
      const key = container.querySelector<HTMLButtonElement>(
        'button.di-monthly-total-key',
      )!;
      const chart = container.querySelector('.di-monthly-chart')!;
      const overlay = container.querySelectorAll('.column-overlay')[1];
      const point = () => {
        overlay.dispatchEvent(new MouseEvent('mouseout', {bubbles: true}));
        overlay.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
        return tooltip()!.textContent;
      };
      const dot = container.querySelector('.di-monthly-total-dot')!;
      expect(key.getAttribute('aria-pressed')).toBe('true');
      expect(point()).toContain('Cumulative: 8');

      key.click();
      expect(key.getAttribute('aria-pressed')).toBe('false');
      // The class fades the line and its axis; both stay in place.
      expect(chart.classList).toContain('di-monthly-chart--no-total');
      expect(container.querySelector('.di-monthly-total-axis')).not.toBeNull();
      expect(point()).not.toContain('Cumulative');
      expect(dot.classList).not.toContain('di-monthly-total-dot--shown');

      key.click();
      expect(chart.classList).not.toContain('di-monthly-chart--no-total');
      expect(point()).toContain('Cumulative: 8');
    });

    it('follows the ratings chosen, on the same axis', async () => {
      const container = await renderChart();
      const buttons =
        container.querySelectorAll<HTMLElement>('.di-monthly-rating');
      buttons[3].click(); // E alone: none in January, 2 by February.
      const line = points(container);
      expect(line[0][1]).toBeCloseTo(BASE, 6);
      expect(line[1][1]).toBeCloseTo(BASE - 2 * PER_POST, 6);
      buttons[3].click(); // Back to all four.
      expect(points(container)[1][1]).toBeCloseTo(BASE - 8 * PER_POST, 6);
    });

    it('marks the month shown on the line', async () => {
      const container = await renderChart();
      const dot = container.querySelector('.di-monthly-total-dot')!;
      const overlay = container.querySelectorAll('.column-overlay')[0];
      overlay.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      expect(dot.classList.contains('di-monthly-total-dot--shown')).toBe(true);
      expect(Number(dot.getAttribute('cy'))).toBeCloseTo(
        BASE - 3 * PER_POST,
        6,
      );
      overlay.dispatchEvent(new MouseEvent('mouseout', {bubbles: true}));
      expect(dot.classList.contains('di-monthly-total-dot--shown')).toBe(false);
    });
  });
});

describe('totalAxisMax / compactCount', () => {
  it('ends the axis on a round number cut in whole steps', () => {
    expect(totalAxisMax(8000, 4)).toBe(8000);
    expect(totalAxisMax(8001, 4)).toBe(10_000);
    expect(totalAxisMax(46_000, 4)).toBe(80_000);
    expect(totalAxisMax(46_000, 10)).toBe(50_000);
    expect(totalAxisMax(900, 4)).toBe(1000);
    // Whole uploads: no 2.5 steps under 10, and never below one a step.
    expect(totalAxisMax(9, 4)).toBe(20);
    expect(totalAxisMax(3, 4)).toBe(4);
    expect(totalAxisMax(0, 4)).toBe(4);
  });

  it('writes large totals short', () => {
    expect(compactCount(0)).toBe('0');
    expect(compactCount(950)).toBe('950');
    expect(compactCount(2500)).toBe('2.5k');
    expect(compactCount(12_000)).toBe('12k');
    expect(compactCount(1_250_000)).toBe('1.25M');
  });
});
