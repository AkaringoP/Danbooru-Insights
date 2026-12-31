import {devices, expect, test, type Locator, type Page} from '@playwright/test';
import {
  CONTENT,
  dashboardDrawn,
  expectCleanRun,
  openDashboard,
  pieSettled,
  pinUploadCard,
  UPLOAD_CARD_PANE_MS,
  WHOLE_DASHBOARD,
} from './helpers/user-dashboard';
import {betweenDots, dotsOf} from '../helpers/between-dots';
import {SEED_NOW} from './fixtures/dashboard-seed';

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

/** The 120 dots drawn at random, and the similar uploaders not among them. */
async function dotsDrawn(widget: Locator): Promise<void> {
  const dots = widget.locator('.di-utype-dot');
  await expect(dots.nth(119)).toBeAttached();
  const drawn = await dots.count();
  expect(drawn).toBeGreaterThanOrEqual(120);
  expect(drawn).toBeLessThanOrEqual(125);
}

test.describe('UserAnalyticsApp populated dashboard', () => {
  test('desktop, light: the dashboard and each pie tab', async ({page}) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);

    await expect.soft(page).toHaveScreenshot('dashboard-light.png', EXACT);

    // Every pie tab but the one it opens on (Boobs shows with NSFW only),
    // with the legend's name that says the tab has drawn: a tab counts its
    // slices when first opened and shows "Loading…" meanwhile.
    const tabs: Array<[mode: string, legend: string]> = [
      ['character', 'Characters'],
      ['artist', 'Artists'],
      ['fav_copyright', 'Favorite copyrights'],
      ['status', 'Status'],
      ['rating', 'Ratings'],
      ['commentary', 'Commentary'],
      ['translation', 'Translation'],
      ['source', 'Sources'],
      ['gender', 'Gender'],
      ['hair_length', 'Hair length'],
      ['hair_color', 'Hair color'],
    ];
    for (const [mode, legend] of tabs) {
      await page.locator(`.di-pie-tab[data-mode="${mode}"]`).click();
      await expect(
        page.locator(`.di-pie-legend[aria-label="${legend}"]`),
      ).toBeVisible({timeout: 15_000});
      await expect
        .soft(page)
        .toHaveScreenshot(`dashboard-pie-${mode.replace('_', '-')}.png`, {
          ...EXACT,
          clip: await blockAround(page, '.pie-content'),
        });
    }

    expectCleanRun(mock, errors);
  });

  test('desktop, light: the other states of each widget', async ({page}) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);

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

    await page.getByText('Show more', {exact: true}).click();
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

    const cloud = page
      .locator('.di-tag-cloud-container')
      .locator('xpath=../..');
    await cloud.getByText('Character', {exact: true}).click();
    await expect(
      cloud.locator('.di-tag-cloud-word', {hasText: 'Hatsune Miku'}),
    ).toBeVisible();
    await expect
      .soft(page)
      .toHaveScreenshot('dashboard-tag-cloud-character.png', {
        ...EXACT,
        clip: await blockAround(page, '.di-tag-cloud-container'),
      });

    // With the widgets above opened, the last one ends below the window.
    await page.setViewportSize({...WHOLE_DASHBOARD, height: 5000});
    await page.getByRole('button', {name: 'Tag Count'}).click();
    await expect.soft(page).toHaveScreenshot('dashboard-scatter-tags.png', {
      ...EXACT,
      clip: await blockAround(page, '.dashboard-widget'),
    });

    // The monthly chart by rating: S alone, then Q and E added on it.
    for (const name of ['S: Sensitive', 'Q: Questionable', 'E: Explicit']) {
      await page.locator(`.di-monthly-rating[aria-label="${name}"]`).click();
    }
    await expect.soft(page).toHaveScreenshot('dashboard-monthly-rating.png', {
      ...EXACT,
      clip: await blockAround(page, '.di-monthly-chart'),
    });

    expectCleanRun(mock, errors);
  });

  test('desktop, light, NSFW on: the dashboard and the extra pie tab', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);

    await page.locator('#user-analytics-nsfw-toggle').check();
    await expect(
      page.locator('.di-pie-tab[data-mode="breasts"]'),
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
    await pinUploadCard(page, UPLOAD_CARD_PANE_MS.totals);
    await expect.soft(page).toHaveScreenshot('dashboard-light-nsfw.png', EXACT);

    await page.locator('.di-pie-tab[data-mode="breasts"]').click();
    await expect(
      page.locator('.di-pie-legend[aria-label="Breasts"]'),
    ).toBeVisible({timeout: 15_000});
    await expect.soft(page).toHaveScreenshot('dashboard-pie-breasts.png', {
      ...EXACT,
      clip: await blockAround(page, '.pie-content'),
    });

    expectCleanRun(mock, errors);
  });

  test("desktop, light: an At a glance tag's card of its top uploaders", async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);
    const link = page.locator(`${CONTENT} .di-ps-card a[data-di-rank-tag]`);
    const card = page.locator('#di-tag-rank-card');
    // Signature Characters has asked for its lead tag's ranking already.
    const reportsSent = () =>
      mock.requests.filter(r => r.startsWith('/reports/posts.json'));
    const before = reportsSent().length;
    await link.first().hover();
    await expect(card.locator('.di-trc-rows')).toBeVisible();
    await expect(link.first()).toHaveAttribute(
      'aria-describedby',
      'di-tag-rank-card',
    );
    await expect.soft(card).toHaveScreenshot('glance-tag-card.png', EXACT);

    // Away and back: the card comes from the page's cache.
    await page.mouse.move(5, 5);
    await expect(card).toHaveCount(0);
    await link.first().hover();
    await expect(card.locator('.di-trc-rows')).toBeVisible();
    const reports = reportsSent().slice(before);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('search[group_limit]=200');

    // A keyboard focus opens it at once; Escape closes it.
    await page.mouse.move(5, 5);
    await expect(card).toHaveCount(0);
    await link.first().focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(card.locator('.di-trc-rows')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);

    expectCleanRun(mock, errors);
  });

  test('At a glance says as much as its menu asks, and keeps the choice', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);
    const card = page.locator(`${CONTENT} .di-ps-card`);
    const menu = card.locator('button.di-ps-detail-btn');
    const list = card.locator('.di-ps-detail-menu');
    const choose = async (level: string) => {
      await menu.click();
      await list.getByRole('menuitemradio', {name: level}).click();
      await expect(list).toBeHidden();
    };
    const text = card.locator('.di-ps-text');
    await expect(menu).toHaveAccessibleName(
      'How much At a glance says: Standard',
    );
    await expect(list).toBeHidden();
    await expect(text.locator('br')).toHaveCount(1);
    await expect(text).not.toContainText('artists');
    const sent = mock.requests.length;

    await choose('Detailed');
    await expect(text).toContainText(
      'across 24 copyrights, 25 characters and 6 artists, most often',
    );
    await expect(text).toContainText(
      /active on \d+% of days \(about [\d.]+ uploads on an active day\)/,
    );
    await expect(text).toContainText(/\d+% on weekends, most often on \w+days/);
    await expect(text).toContainText(/most active in \w+ \(/);
    // Its two lines are paragraphs: an empty line between them.
    await expect(text.locator('br')).toHaveCount(2);
    // The copyrights and characters named are the standard card's.
    await expect(card.locator('a[data-di-rank-tag]')).toHaveCount(2);

    await choose('Brief');
    await expect(text.locator('br')).toHaveCount(0);
    await expect(text).toContainText('Uploading since');
    await expect(text).toContainText('deleted');
    await expect(text).not.toContainText('copyrights');
    await expect(text).not.toContainText('streak');
    // A level is another wording of what the open already holds. (The
    // change catch-up may still be walking its pages behind the dashboard.)
    expect(
      mock.requests.slice(sent).filter(r => !r.includes('order:change')),
    ).toEqual([]);

    // Escape closes the list and leaves the dashboard open.
    await menu.click();
    await expect(
      list.getByRole('menuitemradio', {name: 'Brief'}),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(menu).toBeFocused();
    await expect(card).toBeVisible();

    // The next open starts from the level chosen.
    await page.goto('/test/e2e/harness/user-analytics-full.html');
    await page.waitForSelector('body[data-harness-ready]', {state: 'attached'});
    await dashboardDrawn(page);
    await expect(menu).toHaveAccessibleName('How much At a glance says: Brief');
    await expect(text.locator('br')).toHaveCount(0);

    expectCleanRun(mock, errors);
  });

  test('desktop, light: Signature Characters, its lists, tabs and map', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);
    const widget = page.locator(`${CONTENT} [data-widget="signature"]`);

    // The first by uploads × share leads (the most uploaded, 421 of 2,300,
    // is second), with the user's place among its uploaders from the tag's
    // report.
    await expect(widget.locator('.di-sig-lead')).toHaveText(
      'of everything Danbooru has of Houshou Marine was uploaded by fixture_user.',
    );
    await expect(widget.locator('.di-sig-facts')).toContainText(
      '319 of 1,050 posts',
    );
    await expect(widget.locator('.di-sig-facts')).toContainText(
      'uploader of the character',
    );
    // The post counts of the three kinds' tags came in one request.
    // (Uploader Type asks for the characters with few uploads.)
    const sizes = () =>
      mock.requests.filter(
        r =>
          r.startsWith('/tags.json?search[name_comma]') &&
          r.includes('shiroko_(blue_archive)'),
      );
    expect(sizes()).toHaveLength(1);

    // Three rows of a list, all of them in a window over the dashboard.
    const rows = widget.locator('.di-sig-list').first().locator('.di-sig-row');
    await expect(rows).toHaveCount(3);
    // Danbooru's own hover rule for buttons (the harness loads none of its
    // stylesheet) must not repaint ours: a phone keeps the hover after a tap.
    await page.addStyleTag({
      content:
        'button:not(:disabled):hover, button:not(:disabled):active {' +
        ' background-color: rgb(255, 0, 0); box-shadow: 0 0 2px rgb(255, 0, 0); }',
    });
    const more = widget.getByRole('button', {name: 'Show all 11'});
    const resting = await more.evaluate(el => getComputedStyle(el).background);
    await more.hover();
    expect(await more.evaluate(el => el.matches(':hover'))).toBe(true);
    expect(await more.evaluate(el => getComputedStyle(el).background)).toBe(
      resting,
    );
    expect(await more.evaluate(el => getComputedStyle(el).boxShadow)).toBe(
      'none',
    );

    const dialog = page.getByRole('dialog', {name: 'Signature characters'});
    const card = page.locator('#di-tag-rank-card');
    const dashboard = page.locator(CONTENT);
    await more.click();
    await expect(dialog.locator('.di-sig-row')).toHaveCount(11);
    // A row's tag opens the tag's uploaders, as At a glance's do, over the
    // window; Escape closes the card, then the window, not the dashboard.
    await dialog.locator('a[data-di-rank-tag]').nth(3).hover();
    await expect(card.locator('.di-trc-rows')).toBeVisible();
    expect(
      await card.evaluate(el => {
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + 20, box.y + 12);
        return el.contains(hit);
      }),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(dashboard).toBeVisible();
    // So do a click outside it and the browser's back.
    await more.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await more.click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(dashboard).toBeVisible();

    await rows.nth(1).locator('a[data-di-rank-tag]').hover();
    await expect(card.locator('.di-trc-rows')).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(card).toHaveCount(0);

    // The other kinds, from the same counts; a dot of the map says its tag.
    await widget.getByRole('button', {name: 'Copyright'}).click();
    await expect(widget.locator('.di-sig-list-title').first()).toHaveText(
      'Signature copyrights · 9',
    );
    // A part of a series is left to the series it implies.
    await expect(widget.locator('.di-sig-map-key')).toContainText(
      'The 19 copyrights with 20+ uploads',
    );
    // `original` is listed by the rule of the others, and here it leads.
    await expect(rows.first()).toHaveText(/original10%1,703 of 16,561/);
    // A tag of more than 1,000 posts is listed at less than 10% of them.
    await expect(rows.nth(2)).toHaveText(/fate \(series\)9\.6%881 of 9,163/);
    // Its dot is the listed one with the most posts.
    const largest = await widget
      .locator('.di-sig-dot--on')
      .evaluateAll(dots => {
        const cx = (dot: Element) => Number(dot.getAttribute('cx'));
        const right = dots.reduce((a, b) => (cx(b) > cx(a) ? b : a));
        return right.getAttribute('data-dot');
      });
    await widget.locator(`.di-sig-dot[data-dot="${largest}"]`).hover();
    await expect(widget.locator('.di-sig-tip')).toHaveText(
      /original.*1,703 of 16,561 posts · 10%/,
    );
    await expect
      .soft(widget)
      .toHaveScreenshot('signature-copyright.png', EXACT);
    await widget.getByRole('button', {name: 'Artist'}).click();
    await expect(widget.locator('.di-sig-lead')).toContainText(
      'of everything Danbooru has by fixture artist c',
    );
    expect(sizes()).toHaveLength(1);
    expectCleanRun(mock, errors);
  });

  test('only Monthly Activity scrolls sideways on a desktop', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);
    // A box two pixels too narrow for what it holds has a scrollbar under
    // it. Only the sizes tell, since a headless browser draws none.
    const sideways = () =>
      page.evaluate(
        content =>
          [...document.querySelectorAll(`${content} *`)]
            .filter(
              el =>
                el.scrollWidth > el.clientWidth &&
                /auto|scroll/.test(getComputedStyle(el).overflowX),
            )
            .map(el => el.className),
        CONTENT,
      );
    for (const width of [1280, 1017, 800]) {
      await page.setViewportSize({width, height: 5000});
      await expect
        .poll(sideways, {message: `${width}px wide`})
        .toEqual(['scroll-wrapper di-monthly-scroll']);
    }
    expectCleanRun(mock, errors);
  });

  test('Taste Timeline compares the years, each as tall as its uploads', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);
    const widget = page.locator('[data-widget="tasteTimeline"]');
    const toggle = widget.getByRole('switch', {name: 'Compare years'});
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeFocused();
    await expect(widget.locator('.di-taste-total')).toHaveCount(5);
    await toggle.blur();
    await page.waitForTimeout(1200);
    await expect.soft(widget).toHaveScreenshot('taste-compared.png', EXACT);

    // A legend item gives its uploads of each year, in the totals' place.
    await widget.locator('.di-taste-legend li').nth(1).hover();
    await expect(
      widget.locator('.di-taste-marked-count.di-taste-on'),
    ).toHaveCount(5);
    await page.waitForTimeout(400);
    await expect(widget.locator('.di-taste-total').first()).toHaveCSS(
      'opacity',
      '0',
    );
    await expect.soft(widget).toHaveScreenshot('taste-marked.png', EXACT);
    expectCleanRun(mock, errors);
  });

  test("Uploader Type offers the account itself Danbooru's DMail form", async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    // Somebody else's dashboard: nothing to ask for.
    const other = await openDashboard(page);
    const widget = page.locator('[data-widget="uploaderType"]');
    await dotsDrawn(widget);
    await expect(widget.locator('.di-utype-ask')).toHaveCount(0);
    expect(other.errors).toEqual([]);

    // The account's own: a form to the author, filled in, in a new tab. The
    // script itself sends nothing.
    const {mock, errors} = await openDashboard(page, {own: true});
    await dotsDrawn(widget);
    const link = widget.locator('.di-utype-ask a');
    await expect(link).toHaveText(['Ask by DMail']);
    await expect(link).toHaveAttribute('target', '_blank');
    const url = new URL(
      (await link.getAttribute('href'))!,
      'https://danbooru.donmai.us',
    );
    expect(url.pathname).toBe('/dmails/new');
    expect(url.searchParams.get('dmail[to_id]')).toBe('701499');
    expect(url.searchParams.get('dmail[title]')).toBe(
      'DanbooruInsights: leave me out of Uploader Type',
    );
    expect(mock.requests.filter(r => r.includes('dmail'))).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('desktop, light: Uploader Type, its words and its dots', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page);
    const widget = page.locator('[data-widget="uploaderType"]');
    await expect(widget.locator('.di-utype-big')).toHaveText('Curator');
    const axes = widget.locator('.di-utype-axis');
    await expect(axes).toHaveCount(2);
    await expect(axes.nth(0)).toContainText(
      '33% of the franchise uploads are of blue archive',
    );
    await dotsDrawn(widget);
    // The dot nearest to the mouse says whose it is and its numbers.
    const tip = widget.locator('.di-utype-tip');
    await expect(tip).toBeHidden();
    // The nearest uploaders of the type are listed, named by the one
    // request for names, each a link; a mouse on one shows its dot.
    const similar = widget.locator('.di-utype-similar-user');
    await expect(similar).not.toHaveCount(0);
    await expect(similar.first()).toHaveText(/^uploader \d+$/);
    await expect(similar.first()).toHaveAttribute('href', /^\/users\/\d+$/);
    expect(
      mock.requests.filter(url => url.includes('/users.json?')),
    ).toHaveLength(1);
    await similar.first().hover();
    await expect(tip).toHaveText(/^uploader \d+/);
    await expect(widget.locator('.di-utype-dot--near')).toHaveCount(1);
    await widget.locator('.di-utype-dot').last().hover({force: true});
    await expect(tip).toHaveText(
      /^uploader \d+\s*\w+ · \w+\s*About [\d,]+ uploads that year\s*\S+ of one copyright\s*\S+ with a rare character$/,
    );
    // A click opens the profile, in a tab of its own.
    const id = /^uploader (\d+)/.exec((await tip.innerText()).trim())![1];
    await page
      .context()
      .route('**/users/*', route => route.fulfill({body: 'a profile'}));
    const opened = page.context().waitForEvent('page');
    await page.mouse.down();
    await page.mouse.up();
    const profile = await opened;
    await profile.waitForURL(new RegExp(`/users/${id}$`));
    await profile.close();
    // The original works have a plane of their own, by their artists: the
    // other tab shows it, and sends nothing.
    const tabs = widget.locator('.di-utype-tabs button');
    await expect(tabs).toHaveText(['Franchise · 75%', 'Original · 25%']);
    // Once the dashboard's own requests are through (its catch-up on changed
    // posts runs after the paint, a page after another).
    let sent = -1;
    while (sent !== mock.requests.length) {
      sent = mock.requests.length;
      await page.waitForTimeout(700);
    }
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(tabs.nth(1)).toBeFocused();
    await expect(widget.locator('.di-utype-big')).toHaveText('Devotee');
    await expect(axes.nth(0)).toContainText(
      '46% of the original uploads are by fixture artist a',
    );
    await dotsDrawn(widget);
    await widget.locator('.di-utype-dot').first().hover({force: true});
    await expect(tip).toHaveText(
      /by one artist\s*\S+ by a little-known artist$/,
    );
    // The switch colours the other quarters and their dots too, and back.
    const quarter = widget.locator('.di-utype-quarter').first();
    const dot = widget.locator('.di-utype-dot:not(.di-utype-dot--same)').last();
    const all = widget.getByRole('switch', {name: 'Color all'});
    await expect(quarter).toHaveCSS('fill-opacity', '0');
    await all.click();
    await expect(all).toBeChecked();
    await expect(quarter).toHaveCSS('fill-opacity', '0.16');
    await expect(dot).toHaveCSS('fill-opacity', '0.9');
    await all.press('Space');
    await expect(quarter).toHaveCSS('fill-opacity', '0');
    await expect(dot).toHaveCSS('fill-opacity', '0.22');
    // A level of the key marks its dots and, to a mouse that rests, says
    // how many of its uploaders are drawn; a click keeps it, by keyboard too.
    const level = widget.locator('.di-utype-key-item').first();
    const name = (await level.innerText()).trim();
    const marked = widget.locator('.di-utype-dot--pick');
    await expect(marked).toHaveCount(0);
    await level.hover();
    await expect(marked).not.toHaveCount(0);
    await expect(marked.first()).toHaveCSS('fill-opacity', '0.9');
    await expect(
      widget.locator('.di-utype-dot:not(.di-utype-dot--pick)').first(),
    ).toHaveCSS('fill-opacity', '0.08');
    const count = await marked.count();
    await expect(widget.locator('.di-utype-key-tip')).toHaveText(
      new RegExp(`^${name}: ${count} of \\d+ shown on this chart$`),
    );
    await widget.locator('.di-utype-big').hover();
    await expect(marked).toHaveCount(0);
    await expect(widget.locator('.di-utype-key-tip')).toBeHidden();
    await level.focus();
    await level.press('Enter');
    await expect(level).toHaveAttribute('aria-pressed', 'true');
    await all.focus();
    await expect(marked).toHaveCount(count);
    await level.press('Enter');
    await all.focus();
    await expect(marked).toHaveCount(0);
    expect(mock.requests.slice(sent)).toEqual([]);
    await widget.locator('.di-utype-big').hover();
    await expect(tip).toBeHidden();
    expectCleanRun(mock, errors);
  });

  test('desktop, dark: the dashboard', async ({page}) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {theme: 'dark'});
    await expect.soft(page).toHaveScreenshot('dashboard-dark.png', EXACT);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp seasonal backdrop', () => {
  const WINDOW = '#danbooru-grass-modal-window';

  /** The window's top: the header with its drawing and the first widgets. */
  async function shootTop(page: Page, name: string): Promise<void> {
    const box = await page.locator(WINDOW).boundingBox();
    if (!box) throw new Error('no dashboard window');
    // The pieces stand still under reduced motion, so the picture holds.
    // Paper cuts are set straight: Chromium smooths a tilted edge a little
    // differently from run to run.
    await page.addStyleTag({
      content: '.di-season-piece--confetti { rotate: none !important; }',
    });
    await pinUploadCard(page, UPLOAD_CARD_PANE_MS.totals);
    await expect.soft(page).toHaveScreenshot(name, {
      ...EXACT,
      clip: {x: box.x, y: box.y, width: box.width, height: 560},
    });
  }

  test('Christmas, light: the window takes its colour, the widgets keep theirs', async ({
    page,
  }) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      time: '2026-12-20T12:00:00Z',
    });
    const win = page.locator(WINDOW);
    await expect(win).toHaveAttribute('data-di-season', 'christmas');
    await expect(page.locator('.di-siteday-link')).toBeHidden();
    expect(await win.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(
      'rgb(241, 246, 242)',
    );
    // A widget's card is as white as without a season.
    expect(
      await page
        .locator(`${CONTENT} .di-ps-card`)
        .evaluate(el => getComputedStyle(el).backgroundColor),
    ).toBe('rgb(255, 255, 255)');
    await expect(
      win.locator(':scope > .di-season-fall .di-season-lane'),
    ).toHaveCount(78);
    // 39 in the margins, 39 across the middle behind the widgets.
    // Reduced motion: the pieces rest, scattered down the window.
    expect(
      await win
        .locator('.di-season-lane')
        .evaluateAll(list =>
          list.map(el => getComputedStyle(el).animationName),
        ),
    ).toEqual(Array(78).fill('none'));
    await shootTop(page, 'season-christmas.png');
    expectCleanRun(mock, errors);
  });

  test('cherry blossoms, dark', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      theme: 'dark',
      time: '2027-03-30T12:00:00Z',
    });
    await expect(page.locator(WINDOW)).toHaveAttribute(
      'data-di-season',
      'sakura',
    );
    await shootTop(page, 'season-sakura-dark.png');
    expectCleanRun(mock, errors);
  });

  test("the user's join day, light: a cake, flags and confetti", async ({
    page,
  }) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize(WHOLE_DASHBOARD);
    // Five years after the seed user joined.
    const {mock, errors} = await openDashboard(page, {
      time: '2027-01-01T12:00:00Z',
    });
    await expect(page.locator(WINDOW)).toHaveAttribute(
      'data-di-season',
      'joinday',
    );
    await shootTop(page, 'season-joinday.png');
    expectCleanRun(mock, errors);
  });

  test("Danbooru's birthday, dark: a staring blob, then a laughing one", async ({
    page,
  }) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      theme: 'dark',
      profile: true,
      time: '2027-05-24T12:00:00Z',
    });
    const win = page.locator(WINDOW);
    const toggle = (show: boolean) =>
      page.evaluate(
        on =>
          (
            window as unknown as {
              __diUserAnalyticsApp: {toggleModal(show: boolean): void};
            }
          ).__diUserAnalyticsApp.toggleModal(on),
        show,
      );
    await toggle(true);
    // Asked again while it is open: still the first open.
    await toggle(true);
    await expect(win).toHaveAttribute('data-di-season', 'siteday');
    await expect(win).toHaveAttribute('data-di-guest', 'woah');
    await dashboardDrawn(page);
    await shootTop(page, 'season-siteday-dark.png');

    // The box opens post #1 in a new tab.
    const box = page.locator('.di-siteday-link');
    await page
      .context()
      .route('**/posts/1', route => route.fulfill({body: 'post #1'}));
    const opened = page.waitForEvent('popup');
    await box.click();
    const post = await opened;
    await expect(post).toHaveURL(/\/posts\/1$/);
    await post.close();
    await expect(box).toHaveAccessibleName(/first post/);

    // Closed and opened again the same day.
    await toggle(false);
    await expect(win).toBeHidden();
    await toggle(true);
    await expect(win).toHaveAttribute('data-di-guest', 'cheer');
    await dashboardDrawn(page);
    await shootTop(page, 'season-siteday-again-dark.png');

    // A narrower window has no room beside the title: only the flags stay.
    const layers = () =>
      page
        .locator('#danbooru-grass-modal-content')
        .evaluate(el => getComputedStyle(el).backgroundImage);
    expect(await layers()).toMatch(/^url\(.*url\(/);
    await page.setViewportSize({...WHOLE_DASHBOARD, width: 1120});
    expect(await layers()).toMatch(/^none, url\(/);
    await expect(box).toBeHidden();
    expectCleanRun(mock, errors);
  });

  test('the ⚙ switch takes the backdrop off and on; the pieces fall', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      profile: true,
      time: '2026-10-25T12:00:00Z',
    });
    const win = page.locator(WINDOW);
    await expect(win).toHaveAttribute('data-di-season', 'halloween');

    const settings = page.locator('#danbooru-grass-sync-settings');
    const toggle = settings.locator('#seasonal-backdrop-toggle');
    const save = settings.getByRole('button', {name: 'Save'});
    const setSwitch = async (on: boolean) => {
      await page.locator('span[title="Dashboard settings"]').click();
      await expect(toggle).toBeChecked({checked: !on});
      await expect(save).toBeDisabled();
      await toggle.setChecked(on);
      await save.click();
      await expect(settings).toHaveCount(0);
    };
    await setSwitch(false);
    await expect(win).not.toHaveAttribute('data-di-season');
    await expect(win.locator('.di-season-fall')).toHaveCount(0);
    await setSwitch(true);
    await expect(win).toHaveAttribute('data-di-season', 'halloween');

    // Open, the pieces fall down the margins.
    await page.evaluate(() =>
      (
        window as unknown as {
          __diUserAnalyticsApp: {toggleModal(show: boolean): void};
        }
      ).__diUserAnalyticsApp.toggleModal(true),
    );
    await dashboardDrawn(page);
    const piece = win.locator('.di-season-piece').first();
    const y = () => piece.evaluate(el => el.getBoundingClientRect().y);
    const before = await y();
    await page.waitForTimeout(300);
    expect(await y()).not.toBe(before);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp dashboard layout editor', () => {
  test('desktop, light: the editor from the status line, and the dashboard it sets', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {profile: true});

    await page.getByRole('button', {name: 'Choose dashboard widgets'}).click();
    const editor = page.getByRole('dialog', {name: 'Dashboard widgets'});
    await expect(editor).toBeVisible();
    await expect.soft(editor).toHaveScreenshot('layout-editor.png', EXACT);

    // Distribution off; Post Performance dragged from last to first.
    await editor.locator('li[data-id="pie"]').getByRole('switch').uncheck();
    const handle = (await editor
      .getByRole('button', {name: 'Move Post Performance'})
      .boundingBox())!;
    const first = (await editor.locator('li[data-id]').first().boundingBox())!;
    await page.mouse.move(
      handle.x + handle.width / 2,
      handle.y + handle.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, first.y + 2, {
      steps: 12,
    });
    // Lifted and following the pointer, the order not saved yet.
    await expect(
      editor.locator('li[data-id="scatter"].di-layout-editor-row--dragging'),
    ).toHaveCount(1);
    await page.mouse.up();
    const shownIds = () =>
      editor
        .locator('ol')
        .first()
        .locator('li[data-id]')
        .evaluateAll(rows => rows.map(r => (r as HTMLElement).dataset.id));
    await expect.poll(shownIds).toContain('scatter');
    await expect.poll(async () => (await shownIds())[0]).toBe('scatter');
    // ↓ on the handle moves it back a place and ↑ to the top again.
    const keys = editor.getByRole('button', {name: 'Move Post Performance'});
    await keys.press('ArrowDown');
    expect((await shownIds())[1]).toBe('scatter');
    await keys.press('ArrowUp');
    expect((await shownIds())[0]).toBe('scatter');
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
    await page.setViewportSize(WHOLE_DASHBOARD);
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

test.describe('UserAnalyticsApp a widget a release adds', () => {
  test('arrives at its default place, marked NEW until the editor is opened', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    // A layout saved before Taste Timeline and Signature Characters
    // existed: every other widget seen, Milestones hidden.
    const before = [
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
    await page.addInitScript(ids => {
      if (localStorage.getItem('di.dashboard.layout')) return;
      localStorage.setItem(
        'di.dashboard.layout',
        JSON.stringify({v: 1, order: ids, hidden: ['milestones'], seen: ids}),
      );
    }, before);
    const {mock, errors} = await openDashboard(page, {profile: true});

    const button = page.getByRole('button', {name: 'Choose dashboard widgets'});
    await expect(button.locator('.di-status-layout-dot')).toHaveCount(1);
    await button.click();
    const editor = page.getByRole('dialog', {name: 'Dashboard widgets'});
    const row = editor.locator('li[data-id="tasteTimeline"]');
    await expect(row.locator('.di-layout-editor-new')).toHaveText('NEW');
    await expect(row.getByRole('switch')).toBeChecked();
    await editor.getByRole('button', {name: 'Done'}).click();
    await expect(button.locator('.di-status-layout-dot')).toHaveCount(0);

    await page.evaluate(() =>
      (
        window as unknown as {
          __diUserAnalyticsApp: {toggleModal(show: boolean): void};
        }
      ).__diUserAnalyticsApp.toggleModal(true),
    );
    await dashboardDrawn(page);
    const drawn = await page.$$eval('[data-widget]', hosts =>
      hosts.map(h => h.getAttribute('data-widget')),
    );
    expect(drawn).toEqual([
      'glance',
      'uploads',
      'history',
      'pie',
      'popular',
      'monthly',
      'tasteTimeline',
      'signature',
      'uploaderType',
      'createdTags',
      'tagCloud',
      'scatter',
    ]);
    expectCleanRun(mock, errors);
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

test.describe('UserAnalyticsApp Artist pie of synced rows', () => {
  test('opens whole: its thumbnails came with the dashboard', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const asked: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.endsWith('.json')) {
        asked.push(url.pathname + decodeURIComponent(url.search));
      }
    });
    const pictures = () =>
      asked.filter(u => /tags=id:\d[\d,]*&.*preview_file_url/.test(u)).length;
    const {mock, errors} = await openDashboard(page);
    const opened = pictures();
    expect(opened).toBeGreaterThan(0);
    asked.length = 0;

    await page.click('.di-pie-tab[data-mode="artist"]');
    // First: the tab before may still be fading out beside it.
    await expect(page.locator('.di-pie-legend').first()).toHaveAttribute(
      'aria-label',
      'Artists',
    );
    await expect(page.locator('.di-pie-legend-count').first()).toHaveText(
      /^[\d.]+%$/,
    );
    await page.waitForLoadState('networkidle');
    // The change catch-up may still be reading its own pages.
    expect(asked.filter(u => !u.includes('order:change'))).toEqual([]);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp backfill without a scatter plot', () => {
  test('the header line shows its progress, then goes', async ({page}) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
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
    // Post Performance off, and every text the header line shows kept.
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
    // The update goes at the rate limiter's pace: about as long as a wait's
    // default limit on a machine with nothing else to do.
    await expect(page.locator('.di-dash-backfill')).toBeHidden({
      timeout: 15_000,
    });
    const texts = await page.evaluate(
      () => (window as unknown as {__backfillTexts: string[]}).__backfillTexts,
    );
    expect(texts[0]).toBe('Updating stored posts…');
    expect(texts[texts.length - 1]).toBe('Updating stored posts · 100%');
    expectCleanRun(mock, errors);
  });

  test('the Artist tab draws estimates, then the counts', async ({page}) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      backfill: true,
      profile: true,
    });
    // The update stays unfinished and the artists' counts wait.
    let release = () => {};
    const counted = new Promise<void>(resolve => (release = resolve));
    await page.route(
      url =>
        (url.pathname === '/posts.json' &&
          decodeURIComponent(url.search).includes('status:any id:')) ||
        (url.pathname === '/counts/posts.json' &&
          /user:\S+[ +]fixture_artist_/.test(decodeURIComponent(url.search))),
      async route => {
        await counted;
        await route.fallback();
      },
    );
    await page.evaluate(() =>
      (
        window as unknown as {
          __diUserAnalyticsApp: {toggleModal(show: boolean): void};
        }
      ).__diUserAnalyticsApp.toggleModal(true),
    );
    await page.click('.di-pie-tab[data-mode="artist"]');
    const shares = page.locator('.di-pie-legend-count');
    await expect(page.locator('.di-pie-legend').first()).toHaveAttribute(
      'aria-label',
      'Artists',
    );
    await expect(shares.first()).toContainText('≈');
    await expect(page.locator('.di-pie-updating-badge')).toContainText(
      'Counting · 0%',
    );
    release();
    await expect(shares.first()).not.toContainText('≈', {timeout: 30_000});
    await expect(page.locator('.di-pie-updating-badge')).toBeHidden();
    expectCleanRun(mock, errors);
  });

  test('the Source tab shows the update, then draws its pie', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      backfill: true,
      profile: true,
    });
    // The backfill's pages come slowly, so the tab is open while it runs.
    await page.route(
      url =>
        url.pathname === '/posts.json' &&
        decodeURIComponent(url.search).includes('status:any id:'),
      async route => {
        await new Promise(resolve => setTimeout(resolve, 250));
        await route.fallback();
      },
    );
    await page.evaluate(() =>
      (
        window as unknown as {
          __diUserAnalyticsApp: {toggleModal(show: boolean): void};
        }
      ).__diUserAnalyticsApp.toggleModal(true),
    );
    await page.click('.di-pie-tab[data-mode="source"]');
    await expect(page.locator('.di-pie-message')).toContainText(
      'Waiting for the stored posts to be updated with their sources',
    );
    await expect(page.locator('.di-pie-message-progress')).toContainText(
      /Updating stored posts · \d+%/,
    );
    await expect(page.locator('.di-pie-legend')).toHaveAttribute(
      'aria-label',
      'Sources',
      {timeout: 20_000},
    );
    expectCleanRun(mock, errors);
  });
});

/**
 * The buttons, menus and number fields in `root` that are lower than the
 * 36px a finger gets, by class and size. A checkbox is left out: its label,
 * which is taller, takes the tap.
 */
function underAFinger(root: Locator): Promise<string[]> {
  return root.evaluate(el =>
    [
      ...el.querySelectorAll<HTMLElement>(
        'button, select, input[type="number"]',
      ),
    ]
      .map(e => ({e, box: e.getBoundingClientRect()}))
      .filter(({box}) => box.height > 0 && box.height < 35.5)
      .map(({e, box}) => `${e.className} ${Math.round(box.height)}px`),
  );
}

test.describe('UserAnalyticsApp populated dashboard on a phone', () => {
  // A touch screen that cannot hover, which is what the script's phone
  // layout keys on, at a phone's width.
  const {
    viewport: _viewport,
    defaultBrowserType: _browser,
    ...phone
  } = devices['Pixel 7'];
  test.use({...phone, viewport: {width: 412, height: 7000}});

  test('light: the dashboard', async ({page}) => {
    const {mock, errors} = await openDashboard(page);
    await expect.soft(page).toHaveScreenshot('dashboard-phone.png', EXACT);
    expectCleanRun(mock, errors);
  });

  test('every button and menu is a finger high', async ({page}) => {
    const {mock, errors} = await openDashboard(page);
    expect(await underAFinger(page.locator(CONTENT))).toEqual([]);
    expectCleanRun(mock, errors);
  });

  test('Signature Characters keeps its map behind a button', async ({page}) => {
    const {mock, errors} = await openDashboard(page);
    const widget = page.locator(`${CONTENT} [data-widget="signature"]`);
    // The shares stand in one column whatever the counts beside them, and
    // the counts fit theirs.
    await widget.getByRole('button', {name: 'Show all 11'}).tap();
    const dialog = page.getByRole('dialog', {name: 'Signature characters'});
    await expect(dialog.locator('.di-sig-row')).toHaveCount(11);
    const inside = await dialog.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= document.documentElement.clientWidth;
    });
    expect(inside).toBe(true);
    await dialog.getByRole('button', {name: 'Close'}).tap();
    await expect(dialog).toHaveCount(0);
    const columns = await widget.evaluate(el => {
      const shown = (selector: string) =>
        [...el.querySelectorAll<HTMLElement>(selector)].filter(
          e => e.offsetWidth > 0,
        );
      return {
        ends: shown('.di-sig-pct').map(e =>
          Math.round(e.getBoundingClientRect().right),
        ),
        cut: shown('.di-sig-of').filter(e => e.scrollWidth > e.clientWidth)
          .length,
      };
    });
    expect(columns.ends.length).toBeGreaterThan(4);
    expect(new Set(columns.ends).size).toBe(1);
    expect(columns.cut).toBe(0);

    const map = widget.locator('.di-sig-map-box');
    await expect(map).toBeHidden();
    const toggle = widget.getByRole('button', {name: 'Show the map'});
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.tap();
    await expect(map).toBeVisible();
    await expect(
      widget.getByRole('button', {name: 'Hide the map'}),
    ).toHaveAttribute('aria-expanded', 'true');
    // The map is as wide as the widget, not wider.
    const overflow = await widget.evaluate(
      el => el.scrollWidth - el.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // The key's swatches are in the dots' colours.
    const colours = await widget.evaluate(el => {
      const read = (selector: string, prop: 'fill' | 'backgroundColor') =>
        getComputedStyle(el.querySelector(selector)!)[prop];
      return [
        read('.di-sig-swatch--on', 'backgroundColor') ===
          read('.di-sig-dot--on', 'fill'),
        read('.di-sig-swatch--off', 'backgroundColor') ===
          read('.di-sig-dot:not(.di-sig-dot--on)', 'fill'),
      ];
    });
    expect(colours).toEqual([true, true]);
    await widget.locator('.di-sig-dot--on').last().tap();
    await expect(widget.locator('.di-sig-tip')).toContainText('Houshou Marine');
    expectCleanRun(mock, errors);
  });

  test("a pie slice's picture opens its post, the rest of the tooltip the search", async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page);
    await page
      .context()
      .route(/\/posts(\/\d+\?q=|\?tags=)/, route =>
        route.fulfill({contentType: 'text/html', body: 'posts'}),
      );
    const pie = page.locator(`${CONTENT} [data-widget="pie"]`);
    await pie.getByRole('button', {name: 'Character', exact: true}).tap();
    // A pie drawn again (its revalidate) closes the tooltip.
    await page.waitForLoadState('networkidle');
    await pieSettled(page);
    const slice = pie.locator('.danbooru-grass-pie-path').first();
    await slice.scrollIntoViewIfNeeded();
    // A point well inside the slice: its box's middle is not on a tilted
    // wedge, and its edge moves while the chart settles after a tap.
    const spot = await slice.evaluate(path => {
      const box = path.getBoundingClientRect();
      const hits: Array<{x: number; y: number}> = [];
      for (let y = box.top + 2; y < box.bottom; y += 3) {
        for (let x = box.left + 2; x < box.right; x += 3) {
          if (document.elementFromPoint(x, y) === path) hits.push({x, y});
        }
      }
      const mid = (pick: (p: {x: number; y: number}) => number) =>
        hits.reduce((sum, p) => sum + pick(p), 0) / hits.length;
      const centre = {x: mid(p => p.x), y: mid(p => p.y)};
      const far = (p: {x: number; y: number}) =>
        (p.x - centre.x) ** 2 + (p.y - centre.y) ** 2;
      return hits.sort((a, b) => far(a) - far(b))[0] ?? null;
    });
    expect(spot).not.toBeNull();
    const {x, y} = spot!;
    const tapSlice = async () => {
      await expect
        .poll(() =>
          slice.evaluate(
            (path, at) => document.elementFromPoint(at.x, at.y) === path,
            {x, y},
          ),
        )
        .toBe(true);
      await page.touchscreen.tap(x, y);
    };
    const tooltip = page.locator('.danbooru-grass-pie-tooltip');
    for (const [target, address] of [
      [
        '.di-pie-tip-thumb',
        /\/posts\/\d+\?q=user%3A\S+order%3Ascore\+rating%3Ag$/,
      ],
      ['.di-pie-tip-label', /\/posts\?tags=/],
    ] as const) {
      await tapSlice();
      await expect(tooltip).toHaveCSS('opacity', '1');
      await expect(tooltip.locator('.di-tap-hint')).toHaveText(
        'Tap to search, or the picture for its post',
      );
      const opened = page.waitForEvent('popup', {timeout: 5000});
      await tooltip.locator(target).tap();
      const tab = await opened;
      await tab.waitForURL(address);
      await tab.close();
      await page.bringToFront();
      await expect(tooltip).toHaveCSS('opacity', '0');
    }
    expectCleanRun(mock, errors);
  });

  test("an At a glance tag's first tap opens its card, a tap elsewhere closes it", async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page);
    const link = page
      .locator(`${CONTENT} .di-ps-card a[data-di-rank-tag]`)
      .first();
    const url = page.url();
    await link.tap();
    await expect(page.locator('#di-tag-rank-card .di-trc-rows')).toBeVisible();
    expect(page.url()).toBe(url);
    await page.locator(`${CONTENT} .di-ps-label`).tap();
    await expect(page.locator('#di-tag-rank-card')).toHaveCount(0);

    // "Tap again to open": on the card, or on the link itself.
    const href = await link.evaluate(a => (a as HTMLAnchorElement).href);
    await page
      .context()
      .route('**/posts?tags=**', route =>
        route.fulfill({contentType: 'text/html', body: 'posts'}),
      );
    for (const target of [
      page.locator('#di-tag-rank-card .di-tap-hint'),
      link,
    ]) {
      await link.tap();
      await expect(
        page.locator('#di-tag-rank-card .di-trc-rows'),
      ).toBeVisible();
      const opened = page.waitForEvent('popup', {timeout: 5000});
      await target.tap();
      const tab = await opened;
      await tab.waitForURL(href);
      await tab.close();
      await page.locator(`${CONTENT} .di-ps-label`).tap();
      await expect(page.locator('#di-tag-rank-card')).toHaveCount(0);
    }
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp layout editor widget cards', () => {
  test('desktop: a mouse resting on an ⓘ opens its card with its picture', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 900});
    const {mock, errors} = await openDashboard(page, {profile: true});
    await page.getByRole('button', {name: 'Choose dashboard widgets'}).click();
    const editor = page.getByRole('dialog', {name: 'Dashboard widgets'});
    const card = page.locator('#di-layout-preview');

    // The rest of the row opens nothing.
    await editor.locator('li[data-id="pie"] .di-layout-editor-name').hover();
    await page.waitForTimeout(500);
    await expect(card).toBeHidden();

    await editor.getByRole('button', {name: 'About Distribution'}).hover();
    await expect(card).toBeVisible();
    await expect(card).toContainText('Pie charts of the uploads');
    const picture = card.locator('img');
    await expect(picture).toHaveJSProperty('complete', true);
    expect(
      await picture.evaluate(img => (img as HTMLImageElement).naturalWidth),
    ).toBe(400);
    // Beside the editor (narrowed to the room there), inside the window.
    const at = (await card.boundingBox())!;
    const box = (await editor.boundingBox())!;
    expect(at.x + at.width <= box.x || at.x >= box.x + box.width).toBe(true);
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + at.width).toBeLessThanOrEqual(1280);
    expect(at.y + at.height).toBeLessThanOrEqual(900);

    // Another ⓘ's card follows at once; leaving the ⓘ closes it.
    const scatter = editor.getByRole('button', {
      name: 'About Post Performance',
    });
    await scatter.hover();
    await expect(card).toContainText('Every upload as a dot');
    await editor
      .locator('li[data-id="scatter"] .di-layout-editor-name')
      .hover();
    await expect(card).toBeHidden();

    // A click keeps it while the mouse goes on to the handle; a press
    // there closes it, and its keys still move the widget.
    await scatter.click();
    await expect(card).toBeVisible();
    const move = editor.getByRole('button', {name: 'Move Post Performance'});
    await move.click();
    await expect(card).toBeHidden();
    await move.press('ArrowUp');
    expect(
      await editor
        .locator('li[data-id]')
        .evaluateAll(rows => rows.map(r => (r as HTMLElement).dataset.id))
        .then(ids => ids.indexOf('scatter')),
    ).toBe(11);
    await expect(editor).toBeVisible();
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp Uploader Type on a phone', () => {
  const {defaultBrowserType: _browser, ...phone} = devices['Pixel 7'];
  test.use({...phone, viewport: {width: 412, height: 7000}});

  test('a tap among dots lists them; a press elsewhere or a scroll closes it', async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page);
    // Opened whole; from here on a phone's screen, which scrolls it.
    await page.setViewportSize({width: 412, height: 839});
    const widget = page.locator('[data-widget="uploaderType"]');
    const chart = widget.locator('.di-utype-chart');
    await dotsDrawn(widget);
    await chart.evaluate(el => el.scrollIntoView({block: 'center'}));
    const box = (await chart.boundingBox())!;
    const spot = betweenDots(await chart.evaluate(dotsOf));
    const tap = () => page.touchscreen.tap(box.x + spot.x, box.y + spot.y);
    const tip = widget.locator('.di-utype-tip');
    const rows = tip.getByRole('link');
    await tap();
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(/^\d uploaders here\./);
    expect(await rows.count()).toBeGreaterThan(1);
    await expect(rows.first()).toHaveText(
      /^uploader \d+ \w+ · \w+\s*About [\d,]+ uploads that year\s*\S+ of one copyright · \S+ with a rare character$/,
    );
    // Whole on the screen, and each row large enough for a finger.
    const at = (await tip.boundingBox())!;
    const {width, height} = page.viewportSize()!;
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + at.width).toBeLessThanOrEqual(width);
    expect(at.y).toBeGreaterThanOrEqual(0);
    expect(at.y + at.height).toBeLessThanOrEqual(height);
    expect((await rows.first().boundingBox())!.height).toBeGreaterThan(43);

    // A press elsewhere closes it.
    await widget.locator('.di-utype-big').dispatchEvent('pointerdown');
    await expect(tip).toBeHidden();
    // So does a scroll of the dashboard.
    await tap();
    await expect(tip).toBeVisible();
    await chart.evaluate(el => el.scrollIntoView({block: 'start'}));
    await expect(tip).toBeHidden();
    await chart.evaluate(el => el.scrollIntoView({block: 'center'}));
    await expect(tip).toBeHidden();

    // A row opens its profile, in a tab of its own.
    await tap();
    const url = await rows.nth(1).getAttribute('href');
    await page
      .context()
      .route('**/users/*', route => route.fulfill({body: 'a profile'}));
    const opened = page.context().waitForEvent('page');
    await rows.nth(1).tap();
    const profile = await opened;
    await profile.waitForURL(new RegExp(`${url}$`));
    await profile.close();
    expectCleanRun(mock, errors);
  });

  test('a level kept from the key is let go by a tap elsewhere, not by a scroll or a tap on a dot', async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page);
    await page.setViewportSize({width: 412, height: 839});
    const widget = page.locator('[data-widget="uploaderType"]');
    const chart = widget.locator('.di-utype-chart');
    await dotsDrawn(widget);
    const level = widget.locator('button.di-utype-key-item').first();
    const marked = widget.locator('.di-utype-dot--pick');
    await level.scrollIntoViewIfNeeded();
    await level.tap();
    await expect(level).toHaveAttribute('aria-pressed', 'true');
    const count = await marked.count();
    expect(count).toBeGreaterThan(0);

    // The scroll up to the chart keeps it, and so does a tap on a dot of
    // the level, which names it.
    await chart.evaluate(el => el.scrollIntoView({block: 'center'}));
    await expect(marked).toHaveCount(count);
    const box = (await chart.boundingBox())!;
    const dot = await marked.first().evaluate(el => ({
      x: Number(el.getAttribute('cx')),
      y: Number(el.getAttribute('cy')),
    }));
    await page.touchscreen.tap(box.x + dot.x, box.y + dot.y);
    await expect(widget.locator('.di-utype-tip')).toBeVisible();
    await expect(marked).toHaveCount(count);
    await expect(level).toHaveAttribute('aria-pressed', 'true');

    // A tap anywhere else: the chart as it was drawn.
    await widget.locator('.di-utype-big').tap();
    await expect(marked).toHaveCount(0);
    await expect(level).toHaveAttribute('aria-pressed', 'false');
    await expect(chart).not.toHaveClass(/di-utype-chart--pick/);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp layout editor widget cards on a phone', () => {
  const {defaultBrowserType: _browser, ...phone} = devices['Pixel 7'];
  test.use({...phone});

  test('an ⓘ opens the card, a tap on it closes it, the editor fits', async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page, {profile: true});
    await page.getByRole('button', {name: 'Choose dashboard widgets'}).click();
    const editor = page.getByRole('dialog', {name: 'Dashboard widgets'});
    const box = (await editor.boundingBox())!;
    const width = await page.evaluate(
      () => document.documentElement.clientWidth,
    );
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await underAFinger(editor)).toEqual([]);

    const info = editor.getByRole('button', {name: 'About Post Performance'});
    await info.click();
    const card = page.locator('#di-layout-preview');
    await expect(card).toBeVisible();
    await expect(info).toHaveAttribute('aria-expanded', 'true');
    const at = (await card.boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + at.width).toBeLessThanOrEqual(width);

    await card.click();
    await expect(card).toBeHidden();
    await expect(editor).toBeVisible();
    await expect(info).toHaveAttribute('aria-expanded', 'false');

    // While the card is open, a tap on a row's name or handle only closes
    // it: the widget stays on and in its place.
    const row = editor.locator('li[data-id="scatter"]');
    const order = () =>
      editor
        .locator('li[data-id]')
        .evaluateAll(rows => rows.map(r => (r as HTMLElement).dataset.id));
    const before = await order();
    await info.click();
    await expect(card).toBeVisible();
    await row.locator('.di-layout-editor-name').click();
    await expect(card).toBeHidden();
    await expect(row.getByRole('switch')).toBeChecked();
    await info.click();
    await row.getByRole('button', {name: 'Move Post Performance'}).click();
    await expect(card).toBeHidden();
    expect(await order()).toEqual(before);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp status line moved by another script', () => {
  test('keeps its size and font out of the heading', async ({page}) => {
    const {mock, errors} = await openDashboard(page, {profile: true});
    // Danbooru's own rules for the heading and the page's text.
    await page.addStyleTag({
      content: `:root { --header-font: serif; }
        body { font: 14px monospace; }
        h1 { font: bold 28px/1.5em var(--header-font); }`,
    });
    const line = page.locator('.di-profile-status');
    const before = (await line.boundingBox())!;

    // As Danbooru Profile Customizer 2.3.1 does (`adoptInsights`).
    await page.evaluate(() => {
      const h1 = document.querySelector('h1')!;
      const stats = h1.querySelector<HTMLElement>(
        'span[style*="inline-flex"]',
      )!;
      const slot = document.createElement('div');
      slot.id = 'slot';
      slot.style.fontSize = getComputedStyle(h1).fontSize;
      Object.assign(stats.style, {
        margin: '0',
        transformOrigin: 'left top',
        transform: 'scale(1.7)',
      });
      slot.append(stats);
      h1.after(slot);
    });

    const after = (await line.boundingBox())!;
    // The ⚙ and 🧩 hang from the count's text, so the width is the font's.
    expect(after.width).toBeCloseTo(before.width, 0);
    // The slot's line height is not the heading's: a few px less at most.
    expect(after.height).toBeLessThanOrEqual(before.height);
    const slot = (await page.locator('#slot').boundingBox())!;
    expect(after.y + after.height).toBeLessThanOrEqual(
      slot.y + slot.height + 0.5,
    );
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp sync from the status line', () => {
  test('📊 syncs first: the line says each stage, its buttons away meanwhile', async ({
    page,
  }) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    const {mock, errors} = await openDashboard(page, {
      profile: true,
      unsynced: true,
    });
    // The pages come slowly enough for the line to be read between them.
    await page.route(/\/posts\.json\?/, async route => {
      const tags = new URL(route.request().url()).searchParams.get('tags');
      if (tags?.includes('order:id')) {
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      await route.fallback();
    });
    const line = page.locator('[id$="-header-status"]');
    await expect(line).toContainText('Not synced yet');

    await page.locator('.di-analytics-entry-btn').click();
    await expect(line).toContainText(
      /Syncing uploads · [\d,]+ \/ 8,000 \(\d+%\)/,
    );
    await expect(line).toContainText('Fetching posts…');
    const gear = page.getByRole('button', {
      name: 'Dashboard settings',
      exact: true,
    });
    await expect(gear).toBeHidden();

    await expect(line).toContainText('Preparing the dashboard', {
      timeout: 30_000,
    });
    // The report opens whole, and the line ends on the count.
    await dashboardDrawn(page);
    await expect(line).toContainText('Synced: 8,000 / 8,000');
    await expect(gear).toBeVisible();
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp sync settings on a phone', () => {
  const {defaultBrowserType: _browser, ...phone} = devices['Pixel 7'];
  test.use({...phone});

  test('the ⚙ popover opens below the ⚙, inside the screen', async ({page}) => {
    const {mock, errors} = await openDashboard(page, {profile: true});
    const gear = page.getByRole('button', {
      name: 'Dashboard settings',
      exact: true,
    });
    await gear.click();
    const settings = page.getByRole('dialog', {name: 'Settings'});
    await expect(settings).toBeVisible();
    const box = (await settings.boundingBox())!;
    const at = (await gear.boundingBox())!;
    const width = await page.evaluate(
      () => document.documentElement.clientWidth,
    );
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThan(at.y + at.height);
    expect(await underAFinger(settings)).toEqual([]);
    expectCleanRun(mock, errors);
  });
});

test.describe('UserAnalyticsApp update notice', () => {
  test('the ⚙ offers a newer version the author announced', async ({page}) => {
    // What the check of the forum topic keeps: a version above the
    // running one, and the post that announced it.
    await page.addInitScript(at => {
      localStorage.setItem(
        'di.update.check',
        JSON.stringify({at, version: '99.1.0'}),
      );
    }, Date.parse(SEED_NOW));
    const {mock, errors} = await openDashboard(page, {profile: true});
    const gear = page.getByRole('button', {
      name: 'Dashboard settings (version 99.1.0 is available)',
    });
    await expect(gear.locator('.di-update-dot')).toBeVisible();
    await gear.click();
    const version = page
      .getByRole('dialog', {name: 'Settings'})
      .getByRole('group', {name: 'Version'});
    const install = version.getByRole('link', {name: 'Install 99.1.0'});
    await expect(install).toHaveAttribute(
      'href',
      /^https:\/\/github\.com\/.+\/danbooruinsights\.user\.js$/,
    );
    await expect(install).toHaveAttribute('target', '_blank');
    await expect(
      version.getByRole('link', {name: "What's new"}),
    ).toHaveAttribute('href', /\/blob\/main\/CHANGELOG\.md#v99\.1\.0$/);
    await expect(version.locator('.di-update-newest')).toHaveText('99.1.0');
    // Checked just now, so the ⚙ asks nothing; "Check again" does.
    const asked = () =>
      mock.requests.filter(r => r.includes('/forum_posts/')).length;
    expect(asked()).toBe(0);
    const again = version.getByRole('button', {name: 'Check again'});
    const place = await again.boundingBox();
    await again.click();
    // The post does not name it now: withdrawn, nothing to install. The
    // buttons stay where they were, Install disabled.
    await expect(version).toContainText('You have the newest version.');
    await expect(version.getByRole('link')).toHaveText('Up to date');
    await expect(version.getByRole('link')).not.toHaveAttribute('href');
    expect(await again.boundingBox()).toEqual(place);
    expect(asked()).toBe(1);
    expectCleanRun(mock, errors);
  });

  test('without a newer version the ⚙ has no dot, only the version', async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page, {profile: true});
    const gear = page.getByRole('button', {
      name: 'Dashboard settings',
      exact: true,
    });
    await expect(gear.locator('.di-update-dot')).toHaveCount(0);
    await gear.click();
    const version = page
      .getByRole('dialog', {name: 'Settings'})
      .getByRole('group', {name: 'Version'});
    // Opening the ⚙ asks, and both versions are written.
    await expect(version).toContainText('You have the newest version.');
    const mine = await version.locator('.di-update-current').innerText();
    expect(mine).toMatch(/^\d+\.\d+\.\d+$/);
    await expect(version.locator('.di-update-newest')).toHaveText(mine);
    await expect(version.locator('a[href]')).toHaveCount(0);
    expectCleanRun(mock, errors);
  });
});

/**
 * Records what the status line and the preview popover hold at each change
 * of the page, as `window.seen`: a loading note or the line, and the popover
 * closed, open and still loading, or open and whole.
 */
async function watchOpening(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as {seen: string[]}).seen = seen;
    const look = () => {
      const note = document.querySelector('.di-status-note');
      const popover = document.querySelector<HTMLElement>(
        '.di-preview-popover',
      );
      const open = !!popover && popover.style.display === 'block';
      const waiting = popover?.querySelector(
        '.di-preview-skeleton, .di-activity-loading, ' +
          '.di-pcard[data-state="loading"]',
      );
      const state = `${note ? 'note' : 'line'}:${
        open ? (waiting ? 'loading' : 'whole') : 'closed'
      }`;
      if (seen.at(-1) !== state) seen.push(state);
    };
    new MutationObserver(look).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  });
}

/** What {@link watchOpening} saw. */
const seenOpening = (page: Page) =>
  page.evaluate(() => (window as unknown as {seen: string[]}).seen);

test.describe('UserAnalyticsApp preview popover on a phone', () => {
  const {defaultBrowserType: _browser, ...phone} = devices['Pixel 7'];
  test.use({...phone});

  const entry = (page: Page) =>
    page.evaluate(() => JSON.stringify(history.state));

  /** The profile, made long and with a link at the bottom, the card open. */
  async function openCard(page: Page) {
    const {mock, errors} = await openDashboard(page, {profile: true});
    await page.evaluate(() => {
      document.body.style.minHeight = '4000px';
      const link = document.createElement('a');
      link.id = 'elsewhere';
      link.href = '/elsewhere';
      link.textContent = 'elsewhere';
      link.style.cssText = 'position:fixed;left:0;bottom:0;z-index:99999';
      document.body.append(link);
    });
    const url = page.url();
    const length = await page.evaluate(() => history.length);
    const before = await entry(page);
    const popover = page.locator('.di-preview-popover');
    const open = async () => {
      await page.getByRole('button', {name: 'Open the preview'}).tap();
      await expect(popover).toBeVisible();
      await expect(popover.locator('.di-pcard')).toHaveAttribute(
        'data-state',
        'ready',
      );
    };
    await open();
    return {mock, errors, url, length, before, popover, open};
  }

  test('a tap says on the status line that it loads, then opens whole', async ({
    page,
  }) => {
    const {mock, errors} = await openDashboard(page, {profile: true});
    await watchOpening(page);
    const line = page.locator('[id$="-header-status"]');
    const before = await line.textContent();
    await page.getByRole('button', {name: 'Open the preview'}).tap();
    const popover = page.locator('.di-preview-popover');
    await expect(popover).toBeVisible();
    await expect(popover.locator('.di-pcard')).toHaveAttribute(
      'data-state',
      'ready',
    );
    await expect(popover.locator('a.di-preview-cell').first()).toBeVisible();
    // The note while it loaded, never an open popover still loading.
    expect(await seenOpening(page)).toEqual(['note:closed', 'line:whole']);
    // The line is back, its buttons with it.
    expect(await line.textContent()).toBe(before);
    await expect(
      page.getByRole('button', {name: 'Open the preview'}),
    ).toBeVisible();
    expectCleanRun(mock, errors);
  });

  test('back closes the card, fading, and leaves the page where it is', async ({
    page,
  }) => {
    const {mock, errors, url, before, popover, open} = await openCard(page);
    await page.evaluate(() => window.scrollTo(0, 500));
    await page.evaluate(() => history.back());
    await expect(popover).toHaveClass(/di-preview-popover--fading/);
    await expect(popover).toBeHidden();
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.scrollY)).toBe(500);
    // The page restores its scroll again once it is left and come back to.
    await expect
      .poll(() => page.evaluate(() => history.scrollRestoration))
      .toBe('auto');

    // Opened again, a tap outside closes it and takes its entry along.
    await page.evaluate(() => window.scrollTo(0, 0));
    await open();
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.evaluate(() => document.body.click());
    await expect(popover).toHaveClass(/di-preview-popover--fading/);
    await expect(popover).toBeHidden();
    await expect.poll(() => entry(page)).toBe(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(400);
    expectCleanRun(mock, errors);
  });

  test('📊 from the open card: one back press leads to the page', async ({
    page,
  }) => {
    const {mock, errors, url, length, before, popover} = await openCard(page);
    await page.locator('.di-analytics-entry-btn').tap();
    const dashboard = page.locator('#danbooru-grass-modal-overlay');
    await expect(dashboard).toHaveClass(/visible/);
    await expect(popover).toBeHidden();
    // One entry, the card's taken over; the dashboard is not closed by it.
    expect(await page.evaluate(() => history.length)).toBe(length + 1);
    await page.waitForTimeout(500);
    await expect(dashboard).toHaveClass(/visible/);
    await page.evaluate(() => history.back());
    await expect(dashboard).toBeHidden();
    expect(page.url()).toBe(url);
    expect(await entry(page)).toBe(before);
    expectCleanRun(mock, errors);
  });

  test('a link tapped outside the card is followed', async ({page}) => {
    await openCard(page);
    await page.route('**/elsewhere', async route => {
      await new Promise(resolve => setTimeout(resolve, 200));
      await route.fulfill({contentType: 'text/html', body: 'elsewhere'});
    });
    await page.locator('#elsewhere').tap();
    await page.waitForURL(/\/elsewhere$/);
    await page.waitForTimeout(300);
    expect(page.url()).toMatch(/\/elsewhere$/);
  });
});

test.describe('UserAnalyticsApp preview popover profile card', () => {
  test('a mouse resting on 📊: the status line says it loads, then it opens whole', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 1200});
    const {mock, errors} = await openDashboard(page, {profile: true});
    await watchOpening(page);
    const line = page.locator('[id$="-header-status"]');
    const before = await line.textContent();
    // A desktop's default: no 📋 on the line.
    await expect(
      page.getByRole('button', {name: 'Open the preview'}),
    ).toHaveCount(0);
    await page.hover('.di-analytics-entry-btn');
    const popover = page.locator('.di-preview-popover');
    await expect(popover).toBeVisible();
    await expect(popover.locator('a.di-preview-cell').first()).toBeVisible();
    expect(await seenOpening(page)).toEqual(['note:closed', 'line:whole']);
    expect(await line.textContent()).toBe(before);
    await expect(
      page.getByRole('button', {name: 'Dashboard settings', exact: true}),
    ).toBeVisible();
    // Not pinned: it goes when the mouse does.
    await page.mouse.move(5, 900);
    await expect(popover).toBeHidden();
    expectCleanRun(mock, errors);
  });

  test('set to the button in ⚙: a 📋 opens it, and a mouse on 📊 opens nothing', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 1200});
    const {mock, errors} = await openDashboard(page, {profile: true});
    const line = page.locator('[id$="-header-status"]');
    const before = await line.textContent();
    await page
      .getByRole('button', {name: 'Dashboard settings', exact: true})
      .click();
    const settings = page.getByRole('dialog', {name: 'Settings'});
    const choice = settings.getByLabel('Open the preview');
    await expect(choice).toHaveValue('hover');
    await choice.selectOption('button');
    await settings.getByRole('button', {name: 'Save'}).click();
    await expect(settings).toHaveCount(0);

    // The line is drawn again with its 📋, at once.
    const mini = page.getByRole('button', {name: 'Open the preview'});
    await expect(mini).toBeVisible();
    expect(before).not.toContain('📋');
    expect(await line.textContent()).toContain('📋');
    await watchOpening(page);
    await page.hover('.di-analytics-entry-btn');
    await page.waitForTimeout(800);
    const popover = page.locator('.di-preview-popover');
    await expect(popover).toHaveCount(0);
    expect(await seenOpening(page)).toEqual([]);

    await mini.click();
    await expect(popover).toBeVisible();
    await expect(popover.locator('a.di-preview-cell').first()).toBeVisible();
    expect(await seenOpening(page)).toEqual(['note:closed', 'line:whole']);
    // Pinned: it stays when the mouse goes elsewhere, and Escape closes it.
    await page.mouse.move(5, 900);
    await page.waitForTimeout(800);
    await expect(popover).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();

    // The choice is kept for the next page load.
    expect(
      await page.evaluate(() =>
        Object.values({...localStorage}).some(v =>
          v.includes('"previewOpen":"button"'),
        ),
      ),
    ).toBe(true);
    expectCleanRun(mock, errors);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: the card of a synced user, from its rows`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1280, height: 1200});
      const {mock, errors} = await openDashboard(page, {
        profile: true,
        ...(theme === 'dark' ? {theme} : {}),
      });
      const before = mock.requests.length;
      await page.hover('.di-analytics-entry-btn');
      const card = page.locator('.di-pcard');
      await expect(card).toHaveAttribute('data-state', 'ready');
      await expect(card.locator('.di-pcard-art--shown')).toHaveCount(1);
      await expect(card.locator('.di-sparkline')).toHaveCount(1);
      await page.waitForLoadState('networkidle');
      await expect.soft(card).toHaveScreenshot(`profile-card-${theme}.png`, {
        ...EXACT,
        // The picture fades in over 300 ms.
        animations: 'disabled',
      });

      // The rows give the counts, the top tags and the months: no report,
      // count or related-tag search for the card.
      const sent = mock.requests.slice(before).map(decodeURIComponent);
      expect(sent.filter(u => u.includes('search[group]=rating'))).toEqual([]);
      expect(sent.filter(u => u.startsWith('/related_tag.json'))).toEqual([]);
      expect(sent.filter(u => u.includes('order:score rating:g'))).toEqual([]);
      expectCleanRun(mock, errors);
    });
  }

  for (const [name, width] of [
    ['desktop', 416],
    ['phone', 320],
  ] as const) {
    test(`the badges of every tier, and their notes: ${name}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: name === 'phone' ? 390 : 800,
        height: 1480,
      });
      // Still: a chip on a layer of its own rounds its corners by a hair
      // otherwise, depending on when the picture is taken.
      await page.emulateMedia({reducedMotion: 'reduce'});
      const {errors} = await openDashboard(page, {profile: true});
      // The seeded user has none: the card is drawn for users who do.
      await page.evaluate(async cardWidth => {
        const {createProfileCard} = await import(
          '/src/ui/profile-card-view.ts' as string
        );
        const PICTURE =
          'data:image/svg+xml,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#c88"/></svg>',
          );
        const box = document.createElement('div');
        box.id = 'badges';
        box.style.cssText =
          'position:fixed;inset:0;z-index:99999;padding:10px;background:#1b1c2e;';
        document.body.append(box);
        // The last one self-made: most of a major character's posts.
        const SELF_MADE = {uploads: 7_400, posts: 10_900, characters: 100};
        for (const n of [5, 10, 20, 30, 50, 70, 100, 0]) {
          const card = createProfileCard({
            name: 'fixture_user',
            searchName: 'fixture_user',
            total: 20_000,
            nextMilestone: 25_000,
          });
          card.el.style.width = `${cardWidth}px`;
          card.fill({
            character: 'example_character',
            // Major from emerald on.
            signature: n
              ? {uploads: n * 100, posts: n * 250, characters: n}
              : SELF_MADE,
            // All four badges on the fullest cards.
            ...(n === 0 || n === 100
              ? {original: {uploads: 9_000, total: 20_000}}
              : {}),
            copyright: 'series',
            copyrightUploads: null,
            background: {postId: 1, url: PICTURE},
            trend: {
              state: 'ready',
              months: [3, 8, 5, 12].map((count, i) => ({
                date: `2026-0${i + 1}-01`,
                count,
                cumulative: 0,
              })),
            },
            ratings: {g: 50, s: 30, q: 15, e: 5},
            base: 100,
            source: 'local',
            partial: false,
          });
          box.append(card.el);
        }
      }, width);
      const box = page.locator('#badges');
      await expect(box.locator('.di-badge')).toHaveCount(22);
      await expect(
        box.locator('.di-badge--selfmade .di-badge-chip'),
      ).toHaveText('Self-made');
      await expect(box.locator('.di-pcard-art--shown')).toHaveCount(8);
      await expect.soft(box).toHaveScreenshot(`profile-badges-${name}.png`, {
        ...EXACT,
        animations: 'disabled',
      });

      // A keyboard reaches each; its note stays inside the card.
      const card = box.locator('.di-pcard').last();
      await card.locator('.di-pcard-tag').last().focus();
      await page.keyboard.press('Tab');
      const note = card.locator('.di-badge-note').first();
      await expect(note).toBeVisible();
      const [inner, outer] = [
        (await note.boundingBox())!,
        (await card.boundingBox())!,
      ];
      expect(inner.x).toBeGreaterThan(outer.x);
      expect(inner.x + inner.width).toBeLessThan(outer.x + outer.width);
      expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height);
      // And clear of the badges it is about.
      const row = (await card.locator('.di-badges').boundingBox())!;
      expect(inner.y).toBeGreaterThanOrEqual(row.y + row.height - 1);
      expect(errors).toEqual([]);
    });
  }
});
