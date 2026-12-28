import AxeBuilder from '@axe-core/playwright';
import {devices, expect, test, type Page} from '@playwright/test';
import {readFileSync} from 'fs';
import {dirname, join} from 'path';
import {fileURLToPath} from 'url';
import {
  dashboardDrawn,
  expectCleanRun,
  openDashboard,
  pinUploadCard,
  UPLOAD_CARD_PANE_MS,
} from './helpers/user-dashboard';
import {SEED_NOW} from './fixtures/dashboard-seed';

/**
 * An accessibility ratchet on the user dashboard and the profile's status
 * line, in the populated harness (harness/user-analytics-full.html).
 *
 * Each scan runs axe-core (every rule of its default set: WCAG 2.x A and
 * AA and its best practices) over one root and counts the failing nodes
 * per rule. `a11y-baseline.json` holds today's counts, scan by scan: a
 * count above its number fails (a rule missing from the file allows 0),
 * and so does a count below it, so a fix lowers the file and the count
 * never climbs back. A failure prints the scan's current counts.
 *
 * `pointer-only` is not an axe rule: it counts elements drawn as clickable
 * (`cursor: pointer`) that a keyboard cannot reach: not a link, button,
 * form control or `[tabindex]` itself, nor inside a link, button or form
 * control, nor a `<label>` (it forwards to its control). A focusable
 * scroll box does not count for the bars or words inside it. Nor does a
 * drawing hidden from assistive tech (`aria-hidden="true"`) because its
 * clicks are links beside it (the pie and its legend). axe has no rule
 * for a `<span>` or an SVG shape with a click handler.
 *
 * axe's `incomplete` results (mostly text over an image or a gradient,
 * whose contrast it cannot measure) are not counted.
 */
test.use({timezoneId: 'UTC', locale: 'en-US'});

type Counts = Record<string, number>;

const BASELINE: Record<string, Counts> = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'a11y-baseline.json'),
    'utf-8',
  ),
);

const OVERLAY = '#danbooru-grass-modal-overlay';

/** axe's failing nodes per rule, and `pointer-only`, under `root`. */
async function scan(page: Page, root: string): Promise<Counts> {
  const result = await new AxeBuilder({page}).include(root).analyze();
  const counts: Counts = {};
  for (const v of result.violations) counts[v.id] = v.nodes.length;
  const pointerOnly = await page.evaluate(countPointerOnly, root);
  if (pointerOnly > 0) counts['pointer-only'] = pointerOnly;
  return counts;
}

/** Runs in the page: see `pointer-only` above. */
function countPointerOnly(root: string): number {
  const focusable = 'a[href], button, select, input, textarea, [tabindex]';
  const control = 'a[href], button, select, input, textarea';
  const isPointer = (el: Element) => getComputedStyle(el).cursor === 'pointer';
  const top = document.querySelector(root);
  if (!top) throw new Error(`no ${root}`);
  let n = 0;
  for (const el of [top, ...Array.from(top.querySelectorAll('*'))]) {
    if (!isPointer(el) || el.matches('label')) continue;
    if (el.matches(focusable) || el.closest(control)) continue;
    if (el.closest('[aria-hidden="true"]')) continue;
    // A child of a clickable element inherits its cursor: count the
    // outermost one only.
    if (el.parentElement && isPointer(el.parentElement)) continue;
    n++;
  }
  return n;
}

/** Fails when `counts` differ from the scan's baseline, either way. */
function expectBaseline(name: string, counts: Counts): void {
  const limits = BASELINE[name] ?? {};
  const rules = new Set([...Object.keys(limits), ...Object.keys(counts)]);
  const diff = [...rules]
    .sort()
    .filter(rule => (counts[rule] ?? 0) !== (limits[rule] ?? 0))
    .map(
      rule =>
        `${rule}: baseline ${limits[rule] ?? 0}, now ${counts[rule] ?? 0}`,
    );
  const sorted = Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
  );
  expect(
    diff,
    `${name}: counts differ from a11y-baseline.json. A rise is a new ` +
      'issue to fix; a drop means a fix landed: set the baseline to ' +
      `${JSON.stringify(sorted)}`,
  ).toEqual([]);
}

test.describe('accessibility of the user dashboard', () => {
  test('desktop, light: the dashboard, then every widget opened', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page);
    expectBaseline('dashboard', await scan(page, OVERLAY));

    // What a click adds: the created tags, the milestones' full list and
    // the scatter plot's tag-count mode.
    await page.getByRole('button', {name: 'Load Created Tags'}).click();
    await expect(page.locator('.di-created-tags-load-hint')).toHaveCount(0);
    await page.locator('#analytics-milestone-toggle').click();
    await page.getByRole('button', {name: 'Tag Count'}).click();
    await page.waitForLoadState('networkidle');
    expectBaseline('dashboard-opened', await scan(page, OVERLAY));
    expectCleanRun(mock, errors);
  });

  // What a press opens in the widgets added after v10.0: At a glance's
  // menu, Signature Characters' whole list and Uploader Type's other plane
  // with a level marked and every quarter coloured.
  for (const theme of [undefined, 'dark'] as const) {
    test(`desktop, ${theme ?? 'light'}: the newer widgets opened`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1280, height: 5200});
      const {mock, errors} = await openDashboard(page, {theme});
      const name = (what: string) => `${what}${theme ? `-${theme}` : ''}`;

      const utype = page.locator('[data-widget="uploaderType"]');
      await expect(utype.locator('.di-utype-dot').first()).toBeVisible();
      await utype.locator('.di-utype-tabs button').nth(1).click();
      await utype.locator('input.di-switch').check();
      await utype.locator('button.di-utype-key-item').first().click();
      await expect(utype.locator('.di-utype-dot--pick').first()).toBeVisible();
      await utype.locator('.di-utype-similar-user').first().hover();
      await expect(utype.locator('.di-utype-tip')).toBeVisible();
      await page.waitForTimeout(500);
      expectBaseline(
        name('uploader-type-opened'),
        await scan(page, '[data-widget="uploaderType"]'),
      );

      const taste = page.locator('[data-widget="tasteTimeline"]');
      await taste.getByRole('switch', {name: 'Compare years'}).check();
      await expect(taste.locator('.di-taste-total').first()).toBeVisible();
      await page.waitForTimeout(1200);
      expectBaseline(
        name('taste-compared'),
        await scan(page, '[data-widget="tasteTimeline"]'),
      );

      const menu = page.locator('button.di-ps-detail-btn');
      await menu.click();
      await expect(page.locator('.di-ps-detail-menu')).toBeVisible();
      expectBaseline(
        name('glance-menu'),
        await scan(page, '[data-widget="glance"]'),
      );
      await page.keyboard.press('Escape');

      const signature = page.locator('[data-widget="signature"]');
      await signature
        .getByRole('button', {name: /^Show all/})
        .first()
        .click();
      await expect(signature.locator('dialog')).toBeVisible();
      expectBaseline(
        name('signature-list'),
        await scan(page, '[data-widget="signature"] dialog'),
      );
      await page.keyboard.press('Escape');
      await expect(signature.locator('dialog')).toHaveCount(0);
      expectCleanRun(mock, errors);
    });
  }

  test('desktop, dark: the dashboard', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page, {theme: 'dark'});
    expectBaseline('dashboard-dark', await scan(page, OVERLAY));
    expectCleanRun(mock, errors);
  });

  for (const {theme, season, time} of [
    {theme: undefined, season: 'christmas', time: '2026-12-20T12:00:00Z'},
    {theme: 'dark', season: 'christmas', time: '2026-12-20T12:00:00Z'},
    // The day the seed user joined, five years on.
    {theme: undefined, season: 'joinday', time: '2027-01-01T12:00:00Z'},
    {theme: 'dark', season: 'joinday', time: '2027-01-01T12:00:00Z'},
    // Danbooru's, whose box is a link.
    {theme: undefined, season: 'siteday', time: '2027-05-24T12:00:00Z'},
  ] as const) {
    test(`${season}, ${theme ?? 'light'}: the dashboard on its backdrop`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1280, height: 4600});
      const {mock, errors} = await openDashboard(page, {
        theme,
        time,
      });
      await expect(
        page.locator('#danbooru-grass-modal-window'),
      ).toHaveAttribute('data-di-season', season);
      expectBaseline(
        theme ? 'dashboard-season-dark' : 'dashboard-season',
        await scan(page, OVERLAY),
      );
      expectCleanRun(mock, errors);
    });
  }

  test.describe('on a phone', () => {
    // As the phone screenshot: a touch screen that cannot hover.
    const {
      viewport: _viewport,
      defaultBrowserType: _browser,
      ...phone
    } = devices['Pixel 7'];
    test.use({...phone, viewport: {width: 412, height: 7000}});

    test('the dashboard', async ({page}) => {
      const {mock, errors} = await openDashboard(page);
      expectBaseline('dashboard-phone', await scan(page, OVERLAY));
      expectCleanRun(mock, errors);
    });
  });

  test('the status line, the layout editor and the sync settings', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page, {profile: true});

    // The harness's <h1> stands in for Danbooru's; scan only what the
    // script adds to it.
    await page
      .locator('.di-analytics-entry-btn')
      .evaluate(btn => btn.parentElement?.setAttribute('data-a11y-root', ''));
    expectBaseline('status-line', await scan(page, '[data-a11y-root]'));

    await page.getByRole('button', {name: 'Choose dashboard widgets'}).click();
    await expect(
      page.getByRole('dialog', {name: 'Dashboard widgets'}),
    ).toBeVisible();
    expectBaseline('layout-editor', await scan(page, '#di-layout-editor'));
    await page.keyboard.press('Escape');

    await page.locator('span[title="Settings"]').click();
    await expect(page.locator('#danbooru-grass-sync-settings')).toBeVisible();
    expectBaseline(
      'sync-settings',
      await scan(page, '#danbooru-grass-sync-settings'),
    );

    expectCleanRun(mock, errors);
  });

  for (const theme of [undefined, 'dark'] as const) {
    test(`the sync settings with a newer version announced, ${theme ?? 'light'}`, async ({
      page,
    }) => {
      await page.addInitScript(at => {
        localStorage.setItem(
          'di.update.check',
          JSON.stringify({at, version: '99.1.0'}),
        );
      }, Date.parse(SEED_NOW));
      const {mock, errors} = await openDashboard(page, {profile: true, theme});
      await page.locator('span[title^="Settings"]').click();
      await expect(page.locator('a.di-update-install')).toBeVisible();
      expectBaseline(
        `sync-settings-update${theme ? '-dark' : ''}`,
        await scan(page, '#danbooru-grass-sync-settings'),
      );
      expectCleanRun(mock, errors);
    });
  }

  test('the toasts, one of each kind and one with a button', async ({page}) => {
    await openDashboard(page, {profile: true});
    await page.evaluate(async () => {
      const url = '/src/ui/toast.ts';
      const {showToast} = await import(/* @vite-ignore */ url);
      showToast({type: 'error', message: 'Could not clear the report.'});
      showToast({type: 'warn', message: 'Sync incomplete.'});
      showToast({type: 'info', message: 'The report is being prepared.'});
      showToast({
        type: 'success',
        message: 'Thresholds tuned for this profile.',
        actions: [{label: 'Undo', onClick: () => {}}],
      });
    });
    await page.clock.runFor(400);
    const toasts = page.locator('.di-toast');
    await expect(toasts).toHaveCount(4);
    // Slid in: a faded toast's colours are not the ones to measure.
    for (const toast of await toasts.all()) {
      await expect(toast).toHaveCSS('opacity', '1');
    }
    expectBaseline('toasts', await scan(page, '.di-toast-container'));
    const sizes = await page.locator('.di-toast button').evaluateAll(buttons =>
      buttons.map(b => {
        const {width, height} = b.getBoundingClientRect();
        return Math.min(width, height);
      }),
    );
    expect(sizes).toHaveLength(5);
    // WCAG 2.5.8: 24 by 24 at least.
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24);
  });

  test('a suggestion under the graph', async ({page}) => {
    await page.goto('/test/e2e/harness/grass-renderer.html');
    await expect(page.locator('body')).toHaveAttribute(
      'data-harness-ready',
      'grass-renderer',
      {timeout: 15_000},
    );
    const card = page.locator('#danbooru-grass-container');
    const before = (await card.boundingBox())!;
    await page.evaluate(async () => {
      const url = '/src/ui/grass-notice.ts';
      const {showGrassNotice} = await import(/* @vite-ignore */ url);
      showGrassNotice({
        message:
          "This user's activity doesn't fit the current thresholds well. Tune for this profile?",
        actions: [
          {label: 'Apply', onClick: () => {}},
          {label: 'Dismiss', onClick: () => {}},
        ],
      });
    });
    const notice = page.locator('#danbooru-grass-notice');
    await expect(notice).toBeVisible();
    expectBaseline('grass-notice', await scan(page, '#danbooru-grass-notice'));

    // Inside the card, which grows downwards only.
    const after = (await card.boundingBox())!;
    const box = (await notice.boundingBox())!;
    expect(after.width).toBe(before.width);
    expect(after.y).toBe(before.y);
    expect(box.x).toBeGreaterThanOrEqual(after.x);
    expect(box.x + box.width).toBeLessThanOrEqual(after.x + after.width);
    expect(box.y + box.height).toBeLessThanOrEqual(after.y + after.height);

    await page.getByRole('button', {name: 'Dismiss'}).click();
    await expect(notice).toHaveCount(0);
  });

  test('the preview popover and its profile card', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 1200});
    const {mock, errors} = await openDashboard(page, {profile: true});
    await page.hover('.di-analytics-entry-btn');
    await expect(page.locator('.di-pcard')).toHaveAttribute(
      'data-state',
      'ready',
    );
    await page.waitForLoadState('networkidle');
    expectBaseline('profile-card', await scan(page, '.di-pcard'));
    expectCleanRun(mock, errors);
  });

  test('a keyboard opens the report and the sync settings, and gets back', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page, {profile: true});
    const report = page.locator('.di-analytics-entry-btn');
    const gear = page.getByRole('button', {name: 'Settings', exact: true});

    // Tab reaches 📊 from the top of the page.
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      if (await report.evaluate(el => el === document.activeElement)) break;
    }
    await expect(report).toBeFocused();

    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', {name: 'User analytics report'});
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeFocused();
    await dashboardDrawn(page);

    // Shift+Tab from the window goes round to its last control, and Tab
    // from there comes back to its first: the close button.
    await page.keyboard.press('Shift+Tab');
    expect(
      await dialog.evaluate(el => el.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', {name: 'Close'})).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(report).toBeFocused();

    // ⚙ is the next stop; its popover takes the focus and gives it back.
    await page.keyboard.press('Tab');
    await expect(gear).toBeFocused();
    await page.keyboard.press('Enter');
    const settings = page.getByRole('dialog', {name: 'Settings'});
    await expect(settings).toBeVisible();
    await expect(settings.locator('#sync-thresh-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await expect(gear).toBeFocused();
    expectCleanRun(mock, errors);
  });

  test('the scatter plot by keyboard', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page);
    const count = page.locator('.di-scatter-count');
    const all = await count.textContent();

    // A rating is a switch: with all four on, Space keeps that one alone;
    // turning the last one off turns all four back on.
    const rating = page.locator('.di-scatter-rating[aria-label="G: General"]');
    const other = page.locator('.di-scatter-rating[aria-label="S: Sensitive"]');
    await rating.focus();
    await expect(rating).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(rating).toHaveAttribute('aria-pressed', 'true');
    await expect(other).toHaveAttribute('aria-pressed', 'false');
    await expect(count).not.toHaveText(all ?? '');
    await page.keyboard.press('Space');
    await expect(rating).toHaveAttribute('aria-pressed', 'true');
    await expect(other).toHaveAttribute('aria-pressed', 'true');
    await expect(count).toHaveText(all ?? '');

    // A grid label's focus counts the posts above it, as the hover does,
    // and keeps the focus through the redraw.
    const hit = page.getByRole('link', {name: /^Uploads with score >= /});
    await hit.first().focus();
    await expect(count).not.toHaveText(all ?? '');
    await expect(hit.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(hit.nth(1)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(count).toHaveText(all ?? '');

    // Tag Count mode: Enter on the line at 10 opens its tooltip with the
    // focus on its first link; Tab stays in it, Escape gives it back.
    await page.getByRole('button', {name: 'Tag Count'}).click();
    const y10 = page.getByRole('button', {
      name: 'Uploads with fewer than 10 tags',
    });
    await y10.focus();
    await page.keyboard.press('Enter');
    const tip = page.getByRole('dialog', {
      name: 'Uploads with fewer than 10 tags',
    });
    await expect(tip).toBeVisible();
    const links = tip.getByRole('link');
    await expect(links.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(links.nth(1)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(links.first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await expect(y10).toBeFocused();
    // The dashboard stays open: Escape closed the tooltip only.
    await expect(page.locator(OVERLAY)).toBeVisible();
    expectCleanRun(mock, errors);
  });

  test('the tag cloud by keyboard', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page);
    const cloud = page.getByRole('group', {name: /^Tag cloud/});
    const words = cloud.getByRole('link');
    const tooltip = page.locator('.di-tag-cloud-tooltip');
    // One Tab stop: the first word, the most used.
    await expect(cloud.locator('[tabindex="0"]')).toHaveCount(1);
    // Tab from the cloud's last category reaches it.
    await page.locator('.di-tag-cloud-tabs button').last().focus();
    await page.keyboard.press('Tab');
    await expect(words.first()).toBeFocused();
    // Its focus draws the hover: the tooltip with the tag's numbers.
    const first = await words.first().textContent();
    await expect(tooltip).toHaveCSS('opacity', '1');
    await expect(tooltip).toContainText(first ?? '');

    // The arrows move the stop, wrapping at either end.
    await page.keyboard.press('ArrowRight');
    await expect(words.nth(1)).toBeFocused();
    await expect(words.nth(1)).toHaveAttribute('tabindex', '0');
    await expect(words.first()).toHaveAttribute('tabindex', '-1');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(words.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(words.first()).toBeFocused();

    // Enter opens the tag's search, as a click does.
    const name = (await words.first().getAttribute('aria-label')) ?? '';
    expect(name).toContain(first ?? '');
    await page.evaluate(() => {
      const opened: string[] = [];
      Object.assign(window, {opened});
      window.open = (url?: string | URL) => {
        opened.push(String(url));
        return null;
      };
    });
    await page.keyboard.press('Enter');
    const opened = await page.evaluate(
      () => (window as unknown as {opened: string[]}).opened,
    );
    expect(opened).toHaveLength(1);
    const query = decodeURIComponent(opened[0].replace('/posts?tags=', ''));
    expect(query).toMatch(/^user:\S+ \S+$/);
    expect(query.split(' ')[1]).toBe(first?.replace(/ /g, '_'));

    // Tab leaves the cloud; the tooltip goes with the focus.
    await words.first().focus();
    await page.keyboard.press('Tab');
    await expect(words.first()).not.toBeFocused();
    await expect(tooltip).toHaveCSS('opacity', '0');
    expectCleanRun(mock, errors);
  });

  test('the monthly chart by keyboard', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page);
    const chart = page.getByRole('group', {name: 'Monthly activity chart'});
    const months = chart.locator('.month-column');
    const tooltip = page.locator('.di-monthly-tooltip');
    // One Tab stop: the latest month, where the chart opens.
    await expect(chart.locator('[tabindex="0"]')).toHaveCount(1);
    await expect(months.last()).toHaveAttribute('tabindex', '0');
    await months.last().focus();
    await expect(tooltip).toHaveCSS('opacity', '1');
    // The month and its uploads, its four ratings' counts, then the running
    // total its label ends with ("…, 8,000 in total").
    const tipOf = (label: string | null) => {
      const [, head, total] =
        /^(.*), ([\d,]+) in total$/.exec(label ?? '') ?? [];
      const month = (head ?? '')
        .replace(': ', ' — ')
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(
        `^${month}G [\\d,]+ · S [\\d,]+ · Q [\\d,]+ · E [\\d,]+Cumulative: ${total}$`,
      );
    };
    await expect(tooltip).toHaveText(
      tipOf(await months.last().getAttribute('aria-label')),
    );
    // With every rating on, the month shown is the one bar cut by rating.
    await expect(months.last().locator('.di-monthly-segs')).toBeVisible();
    await expect(months.nth(-2).locator('.di-monthly-segs')).toBeHidden();

    // The arrows move the stop and the tooltip with it; the chart scrolls.
    const box = page.locator('.di-monthly-scroll');
    const scrolled = await box.evaluate(el => el.scrollLeft);
    await page.keyboard.press('Home');
    await expect(months.first()).toBeFocused();
    await expect(tooltip).toHaveText(
      tipOf(await months.first().getAttribute('aria-label')),
    );
    expect(await box.evaluate(el => el.scrollLeft)).toBeLessThan(scrolled);
    await page.keyboard.press('ArrowRight');
    await expect(months.nth(1)).toBeFocused();
    await expect(months.first()).toHaveAttribute('tabindex', '-1');

    // Enter opens the month's search, as a click does.
    await page.evaluate(() => {
      const opened: string[] = [];
      Object.assign(window, {opened});
      window.open = (url?: string | URL) => {
        opened.push(String(url));
        return null;
      };
    });
    await page.keyboard.press('Enter');
    const opened = await page.evaluate(
      () => (window as unknown as {opened: string[]}).opened,
    );
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^\/posts\?tags=user:\S+\+date:\S+$/);

    // Tab leaves the chart; the tooltip goes with the focus.
    await page.keyboard.press('Tab');
    await expect(tooltip).toHaveCSS('opacity', '0');
    expectCleanRun(mock, errors);
  });

  test('reduced motion: everything ends at once but the spinners and the card', async ({
    page,
  }) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page);

    // No transition or animation inside the dashboard lasts longer than
    // 0.01ms, except the upload card's panes, which still take turns, and
    // the spinners, which still turn.
    const slow = await page.evaluate(root => {
      const seconds = (value: string): number =>
        Math.max(
          ...value
            .split(',')
            .map(v =>
              v.trim().endsWith('ms') ? parseFloat(v) / 1000 : parseFloat(v),
            ),
        );
      const found: string[] = [];
      for (const el of document.querySelectorAll(`${root}, ${root} *`)) {
        if (el.matches('.di-upload-card-pane, .di-pie-updating-spin')) {
          continue;
        }
        for (const pseudo of [null, '::before', '::after']) {
          const style = getComputedStyle(el, pseudo);
          const t = seconds(style.transitionDuration);
          const a =
            style.animationName === 'none'
              ? 0
              : seconds(style.animationDuration);
          if (t > 0.00001 || a > 0.00001) {
            found.push(`${el.tagName}.${el.className}${pseudo ?? ''}`);
          }
        }
      }
      return found;
    }, OVERLAY);
    expect(slow).toEqual([]);

    // The panes swap without sliding: one shown at a time, never moved.
    const panes = page.locator('.di-upload-card-pane');
    const state = (): Promise<string[]> =>
      panes.evaluateAll(list =>
        list.map(el => {
          const style = getComputedStyle(el);
          return `${style.animationName} ${style.opacity} ${style.transform}`;
        }),
      );
    expect(await state()).toEqual([
      'di-swap-a 1 none',
      'di-swap-b 0 none',
      'di-swap-c 0 none',
    ]);
    await pinUploadCard(page, UPLOAD_CARD_PANE_MS['last-year']);
    expect(await state()).toEqual([
      'di-swap-a 0 none',
      'di-swap-b 1 none',
      'di-swap-c 0 none',
    ]);
    await pinUploadCard(page, UPLOAD_CARD_PANE_MS.habits);
    expect(await state()).toEqual([
      'di-swap-a 0 none',
      'di-swap-b 0 none',
      'di-swap-c 1 none',
    ]);

    // The loading spinner keeps turning.
    const spinner = await page.evaluate(() => {
      const el = document.createElement('div');
      el.className = 'di-spinner';
      document.querySelector('#danbooru-grass-modal-overlay')?.appendChild(el);
      const style = getComputedStyle(el);
      const out = `${style.animationDuration} ${style.animationIterationCount}`;
      el.remove();
      return out;
    });
    expect(spinner).toBe('1s infinite');
    expectCleanRun(mock, errors);
  });

  test('forced colours: selected tabs and colour keys still show', async ({
    page,
  }) => {
    await page.emulateMedia({forcedColors: 'active'});
    await page.setViewportSize({width: 1280, height: 4600});
    const {mock, errors} = await openDashboard(page);
    const background = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll(list =>
          list.map(el => getComputedStyle(el).backgroundColor),
        );

    // One tab of each group is pressed, and it alone is filled.
    for (const group of [
      '.di-pie-tabs .di-pie-tab',
      '.di-tag-cloud-tabs .di-pie-tab',
      '.di-scatter-toggle-btn[data-mode]',
    ]) {
      const tabs = page.locator(group);
      await expect(page.locator(`${group}[aria-pressed="true"]`)).toHaveCount(
        1,
      );
      await expect(tabs.first()).toHaveAttribute('aria-pressed', 'true');
      const [pressed, ...rest] = await background(`${group}:visible`);
      expect(
        rest.every(c => c !== pressed),
        group,
      ).toBe(true);
    }

    // The median band's switch, on at first, is filled like a pressed tab
    // and loses it when turned off.
    const band = page.getByRole('button', {name: 'Median'});
    await expect(band).toHaveAttribute('aria-pressed', 'true');
    const [bandOn] = await background('button.di-scatter-band-btn');
    await band.click();
    await expect(band).toHaveAttribute('aria-pressed', 'false');
    await expect
      .poll(async () => (await background('button.di-scatter-band-btn'))[0])
      .not.toBe(bandOn);

    // A downvote filter is pressed once picked, and filled like a tab.
    const downvote = page.locator('button.di-scatter-downvote-btn');
    await downvote.nth(1).click();
    await expect(downvote.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(downvote.first()).toHaveAttribute('aria-pressed', 'false');
    // (Polled: the button's background has a transition.)
    await expect
      .poll(async () => {
        const [off, on] = await background('button.di-scatter-downvote-btn');
        return on !== off;
      })
      .toBe(true);

    // The colour keys keep their colours, as the chart beside them does:
    // painted over, they would all be the one system background.
    const keys = await background(
      '.di-pie-legend-swatch, .di-scatter-rating-dot, .di-monthly-rating-dot',
    );
    expect(keys.length).toBeGreaterThan(4);
    expect(new Set(keys).size).toBeGreaterThan(4);
    expectCleanRun(mock, errors);
  });
});
