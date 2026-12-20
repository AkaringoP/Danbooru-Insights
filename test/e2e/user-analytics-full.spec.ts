import {devices, expect, test, type Page} from '@playwright/test';
import {buildSeedPosts, SEED_NOW} from './fixtures/dashboard-seed';
import {mockDanbooru, type MockDanbooru} from './helpers/mock-danbooru';

/**
 * Visual baseline for the whole user dashboard, drawn from a synced
 * account (harness/user-analytics-full.html).
 *
 * The other dashboard specs cover the zero-uploads view and one pie in
 * isolation; this one is the net under any rework of the widgets
 * themselves. Everything the pixels depend on is pinned: the rows and the
 * API answers come from one seeded fixture, the clock starts at a fixed
 * moment, `Math.random` is constant (d3-cloud places words with it), and
 * the browser's zone and locale are set, and the upload card's endless
 * slide animation is held at a chosen moment. The screenshots therefore
 * allow no differing pixel beyond rendering noise (see `EXACT`): a
 * structural refactor must reproduce them, and an intended visual change
 * shows up as a diff to look at before `npm run test:e2e:update`.
 */
test.use({timezoneId: 'UTC', locale: 'en-US'});

const CONTENT = '#danbooru-grass-modal-content';
/**
 * No pixel may differ by more than rendering noise. Chromium draws a few
 * dozen pixels on rounded corners one of two ways from run to run, 4/255
 * apart at most (measured over eleven runs of unchanged code); `threshold`
 * 0.02 passes a brightness difference up to about 5/255 and nothing above
 * it. The default, 0.2, passes up to about 53/255: a light grey border
 * moving on a white card goes unnoticed. Checked by making `.di-ps-card`'s
 * corner radius 9px instead of 8px: the dark dashboard fails (8 pixels),
 * the light one does not (its border is 17/255 from the card, and the
 * comparison leaves out pixels it takes for anti-aliasing). Do not raise
 * it to quiet a failure; look at the diff. `animations: 'allow'` because
 * the default cancels an endless CSS animation, which leaves the upload
 * card's three panes drawn over each other; `pinUploadCard` holds them
 * instead.
 */
const EXACT = {
  maxDiffPixels: 0,
  maxDiffPixelRatio: 0,
  threshold: 0.02,
  animations: 'allow',
} as const;

/** Where in its 15 s cycle the upload card shows each of its panes. */
const UPLOAD_CARD_PANE_MS = {totals: 0, 'last-year': 6000, habits: 11_500};

interface OpenOptions {
  theme?: 'dark';
  /** The profile's heading and status line, the dashboard left closed. */
  profile?: boolean;
  /** Rows a fields version behind, so the dashboard runs the backfill. */
  backfill?: boolean;
}

/**
 * Loads the harness and waits until the dashboard has drawn and gone
 * quiet. Returns the mock's record of what was asked.
 */
async function openDashboard(
  page: Page,
  options: OpenOptions = {},
): Promise<{mock: MockDanbooru; errors: string[]}> {
  const errors: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(String(err)));

  await page.clock.install({time: new Date(SEED_NOW)});
  await page.addInitScript(() => {
    Math.random = () => 0.5;
  });
  const mock = await mockDanbooru(page, buildSeedPosts());

  const params = new URLSearchParams();
  if (options.theme) params.set('theme', options.theme);
  if (options.profile) params.set('profile', '');
  if (options.backfill) params.set('backfill', '');
  const query = params.size > 0 ? `?${params}` : '';
  await page.goto(`/test/e2e/harness/user-analytics-full.html${query}`);
  // `attached`, not visible: the open modal locks the body's scrolling,
  // which leaves <body> itself with no box.
  await page.waitForSelector('body[data-harness-ready]', {
    state: 'attached',
    timeout: 20_000,
  });
  expect(
    await page.locator('body').getAttribute('data-harness-error'),
    'harness failed to draw the dashboard',
  ).toBeNull();
  if (!options.profile) await dashboardDrawn(page);
  return {mock, errors};
}

/** Waits until the open dashboard has drawn and gone quiet. */
async function dashboardDrawn(page: Page): Promise<void> {
  // Every widget is in: the last one drawn is the scatter plot, and the
  // tag cloud lays its words out after its data arrives.
  await expect(page.locator(`${CONTENT} .di-dashboard-footer`)).toHaveCount(1);
  await expect(page.locator('.di-tag-cloud-word').first()).toBeVisible();
  await page.waitForLoadState('networkidle');

  // The viewport is tall enough for the whole dashboard; a screenshot of
  // a scrolled box would silently leave the rest out.
  const overflow = await page
    .locator(CONTENT)
    .evaluate(el => el.scrollHeight - el.clientHeight);
  expect(overflow, 'dashboard taller than the viewport').toBeLessThanOrEqual(0);

  await pinUploadCard(page, UPLOAD_CARD_PANE_MS.totals);
}

/** Stops the upload card's pane animation at `ms` into its cycle. */
async function pinUploadCard(page: Page, ms: number): Promise<void> {
  await page.evaluate(at => {
    for (const animation of document.getAnimations()) {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (target?.classList.contains('di-upload-card-pane')) {
        animation.pause();
        animation.currentTime = at;
      }
    }
  }, ms);
}

/**
 * The top-level block of the dashboard's widget list (`.di-widget-list`: a
 * widget, or a row of two) that holds `anchor`, as a clip rectangle. The
 * widgets have no ids of their own, so a state of one widget is photographed
 * as the block around something inside it.
 */
async function blockAround(page: Page, anchor: string) {
  const read = () =>
    page.evaluate(
      ([content, selector]) => {
        const root = document.querySelector(content);
        let el = root?.querySelector(selector) ?? null;
        while (el && !el.parentElement?.classList.contains('di-widget-list')) {
          el = el.parentElement;
        }
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {x: r.x, y: r.y, width: r.width, height: r.height};
      },
      [CONTENT, anchor],
    );
  // A block that is still opening or closing has no size to cut at yet:
  // read until two readings a moment apart agree.
  let box = await read();
  for (let i = 0; i < 50; i++) {
    await page.waitForTimeout(100);
    const next = await read();
    if (JSON.stringify(next) === JSON.stringify(box)) break;
    box = next;
  }
  expect(box, `no dashboard block around ${anchor}`).not.toBeNull();
  const {x, y, width, height} = box!;
  return {
    x: Math.floor(x),
    y: Math.floor(y),
    width: Math.ceil(width),
    height: Math.ceil(height),
  };
}

function expectCleanRun(mock: MockDanbooru, errors: string[]): void {
  expect(mock.unhandled, 'requests the mock has no answer for').toEqual([]);
  expect(errors, 'console errors').toEqual([]);
}

test.describe('UserAnalyticsApp populated dashboard', () => {
  test('desktop, light: the dashboard and each widget state', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 2500});
    const {mock, errors} = await openDashboard(page);

    await expect.soft(page).toHaveScreenshot('dashboard-light.png', EXACT);

    // Every pie tab but the one it opens on (Boobs shows with NSFW only),
    // with the legend title that says the tab has drawn: a tab counts its
    // slices when first opened and shows "Loading..." meanwhile.
    const tabs: Array<[mode: string, legendTitle: string]> = [
      ['character', 'CHARACTERS'],
      ['fav_copyright', 'FAVORITE COPYRIGHTS'],
      ['status', 'STATUS'],
      ['rating', 'RATINGS'],
      ['commentary', 'COMMENTARY'],
      ['translation', 'TRANSLATION'],
      ['gender', 'GENDER'],
      ['hair_length', 'HAIR LENGTH'],
      ['hair_color', 'HAIR COLOR'],
    ];
    for (const [mode, legendTitle] of tabs) {
      await page.locator(`.di-pie-tab[data-mode="${mode}"]`).click();
      await expect(page.locator('.pie-content')).toContainText(legendTitle, {
        timeout: 15_000,
      });
      await expect
        .soft(page)
        .toHaveScreenshot(`dashboard-pie-${mode.replace('_', '-')}.png`, {
          ...EXACT,
          clip: await blockAround(page, '.pie-content'),
        });
    }

    // The other two panes of the upload card.
    for (const pane of ['last-year', 'habits'] as const) {
      await pinUploadCard(page, UPLOAD_CARD_PANE_MS[pane]);
      await expect
        .soft(page)
        .toHaveScreenshot(`dashboard-upload-card-${pane}.png`, {
          ...EXACT,
          clip: await blockAround(page, '#danbooru-insights-upload-card'),
        });
    }

    for (const mode of ['most', 'random']) {
      await page.locator('#analytics-top-post-select').selectOption(mode);
      await expect
        .soft(page)
        .toHaveScreenshot(`dashboard-top-post-${mode}.png`, {
          ...EXACT,
          clip: await blockAround(page, '#analytics-top-post-select'),
        });
    }

    await page.getByText('Show More', {exact: true}).click();
    await expect.soft(page).toHaveScreenshot('dashboard-milestones-open.png', {
      ...EXACT,
      clip: await blockAround(page, '#analytics-milestone-container'),
    });

    await page.getByRole('button', {name: 'Load Created Tags'}).click();
    await expect(page.getByText('holding lantern (fixture)')).toBeVisible();
    await expect.soft(page).toHaveScreenshot('dashboard-created-tags.png', {
      ...EXACT,
      clip: await blockAround(page, '.di-created-tags-wrap'),
    });

    const cloud = page.locator('.di-tag-cloud-container').locator('xpath=..');
    await cloud.getByText('Char', {exact: true}).click();
    await expect(
      cloud.locator('.di-tag-cloud-word', {hasText: 'hatsune miku'}),
    ).toBeVisible();
    await expect
      .soft(page)
      .toHaveScreenshot('dashboard-tag-cloud-character.png', {
        ...EXACT,
        clip: await blockAround(page, '.di-tag-cloud-container'),
      });

    await page.getByRole('button', {name: 'Tag Count'}).click();
    await expect.soft(page).toHaveScreenshot('dashboard-scatter-tags.png', {
      ...EXACT,
      clip: await blockAround(page, '.dashboard-widget'),
    });

    expectCleanRun(mock, errors);
  });

  test('desktop, light, NSFW on: the dashboard and the extra pie tab', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 2500});
    const {mock, errors} = await openDashboard(page);

    await page.locator('#user-analytics-nsfw-toggle').check();
    await expect(
      page.locator('.di-pie-tab[data-mode="breasts"]'),
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
    await pinUploadCard(page, UPLOAD_CARD_PANE_MS.totals);
    await expect.soft(page).toHaveScreenshot('dashboard-light-nsfw.png', EXACT);

    await page.locator('.di-pie-tab[data-mode="breasts"]').click();
    await expect(page.locator('.pie-content')).toContainText('BREASTS', {
      timeout: 15_000,
    });
    await expect.soft(page).toHaveScreenshot('dashboard-pie-breasts.png', {
      ...EXACT,
      clip: await blockAround(page, '.pie-content'),
    });

    expectCleanRun(mock, errors);
  });

  test('desktop, dark: the dashboard', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 2500});
    const {mock, errors} = await openDashboard(page, {theme: 'dark'});
    await expect.soft(page).toHaveScreenshot('dashboard-dark.png', EXACT);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp dashboard layout editor', () => {
  test('desktop, light: the editor from the status line, and the dashboard it sets', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 2500});
    const {mock, errors} = await openDashboard(page, {profile: true});

    await page.getByRole('button', {name: 'Choose dashboard widgets'}).click();
    const editor = page.getByRole('dialog', {name: 'Dashboard widgets'});
    await expect(editor).toBeVisible();
    await expect.soft(editor).toHaveScreenshot('layout-editor.png', EXACT);

    // Distribution off; Score Distribution moved from last to first.
    await editor.locator('li[data-id="pie"]').getByRole('switch').uncheck();
    const up = editor.getByRole('button', {name: 'Move Score Distribution up'});
    while (await up.isEnabled()) await up.click();
    await editor.getByRole('button', {name: 'Done'}).click();
    await expect(editor).toHaveCount(0);

    const saved = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('di.dashboard.layout') ?? 'null'),
    );
    expect(saved.order[0]).toBe('scatter');
    expect(saved.hidden).toEqual(['pie']);

    // The dashboard opens as set, the pie not drawn.
    await page.evaluate(() =>
      (
        window as unknown as {
          __diUserAnalyticsApp: {toggleModal(show: boolean): void};
        }
      ).__diUserAnalyticsApp.toggleModal(true),
    );
    await dashboardDrawn(page);
    await expect(page.locator('.pie-content')).toHaveCount(0);
    await expect
      .soft(page)
      .toHaveScreenshot('dashboard-layout-changed.png', EXACT);
    expectCleanRun(mock, errors);
  });

  test('a dashboard open in another tab follows the editor', async ({
    context,
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 2500});
    const {mock, errors} = await openDashboard(page);
    await expect(page.locator('.pie-content')).toHaveCount(1);
    const blockClasses = () =>
      page.$$eval('.di-widget-list > *', blocks =>
        blocks.map(b => b.className),
      );
    const before = await blockClasses();

    // The editor in a second tab of the same browser.
    const other = await context.newPage();
    const second = await openDashboard(other, {profile: true});
    await other.getByRole('button', {name: 'Choose dashboard widgets'}).click();
    const editor = other.getByRole('dialog', {name: 'Dashboard widgets'});
    const pieSwitch = editor.locator('li[data-id="pie"]').getByRole('switch');

    // Off there: the pie leaves the open dashboard here, nothing reloads.
    await pieSwitch.uncheck();
    await expect(page.locator('.pie-content')).toHaveCount(0);
    await expect(page.locator(`${CONTENT} .di-dashboard-footer`)).toHaveCount(
      1,
    );

    // On again: it loads and mounts in its place.
    await pieSwitch.check();
    await expect(page.locator('.pie-content')).toHaveCount(1);
    await page.waitForLoadState('networkidle');
    expect(await blockClasses()).toEqual(before);

    expectCleanRun(mock, errors);
    expectCleanRun(second.mock, second.errors);
  });
});

test.describe('UserAnalyticsApp dashboard between phone and desktop', () => {
  test('every half row is one column at 720px, in a moved layout too', async ({
    page,
  }) => {
    await page.setViewportSize({width: 720, height: 9000});
    // Distribution and Popular Posts first: their row is the first, the
    // upload card's the second.
    const order = [
      'glance',
      'pie',
      'popular',
      'uploads',
      'history',
      'milestones',
      'monthly',
      'createdTags',
      'tagCloud',
      'scatter',
    ];
    await page.addInitScript(ids => {
      localStorage.setItem(
        'di.dashboard.layout',
        JSON.stringify({v: 1, order: ids, hidden: [], seen: ids}),
      );
    }, order);
    const {mock, errors} = await openDashboard(page);
    // How many columns each row draws: its widgets' distinct left edges.
    const columns = await page.$$eval('.di-widget-row', rows => {
      const counts: number[] = [];
      for (const row of rows) {
        const lefts = new Set<number>();
        for (const widget of Array.from(row.children)) {
          lefts.add(Math.round(widget.getBoundingClientRect().x));
        }
        counts.push(lefts.size);
      }
      return counts;
    });
    expect(columns).toEqual([1, 1]);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp backfill without a scatter plot', () => {
  test('the header line shows its progress, then goes', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 2500});
    const order = [
      'glance',
      'uploads',
      'history',
      'pie',
      'popular',
      'milestones',
      'monthly',
      'createdTags',
      'tagCloud',
      'scatter',
    ];
    // Score Distribution off, and every text the header line shows kept.
    await page.addInitScript(ids => {
      localStorage.setItem(
        'di.dashboard.layout',
        JSON.stringify({v: 1, order: ids, hidden: ['scatter'], seen: ids}),
      );
      const seen: string[] = [];
      (window as unknown as {__backfillTexts: string[]}).__backfillTexts = seen;
      new MutationObserver(() => {
        const line = document.querySelector('.di-dash-backfill');
        const text = line && !(line as HTMLElement).hidden && line.textContent;
        if (text && seen[seen.length - 1] !== text) seen.push(text);
      }).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    }, order);
    const {mock, errors} = await openDashboard(page, {backfill: true});
    await expect(page.locator('.di-scatter-progress')).toHaveCount(0);
    await expect(page.locator('.di-dash-backfill')).toBeHidden();
    const texts = await page.evaluate(
      () => (window as unknown as {__backfillTexts: string[]}).__backfillTexts,
    );
    expect(texts[0]).toBe('Updating stored posts…');
    expect(texts[texts.length - 1]).toBe('Updating stored posts · 100%');
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp populated dashboard on a phone', () => {
  // A touch screen that cannot hover, which is what the script's phone
  // layout keys on, at a phone's width.
  const {
    viewport: _viewport,
    defaultBrowserType: _browser,
    ...phone
  } = devices['Pixel 7'];
  test.use({...phone, viewport: {width: 412, height: 4600}});

  test('light: the dashboard', async ({page}) => {
    const {mock, errors} = await openDashboard(page);
    await expect.soft(page).toHaveScreenshot('dashboard-phone.png', EXACT);
    expectCleanRun(mock, errors);
  });
});
