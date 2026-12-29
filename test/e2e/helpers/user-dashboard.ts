import {expect, type Page} from '@playwright/test';
import {buildSeedPosts, SEED_NOW} from '../fixtures/dashboard-seed';
import {mockDanbooru, type MockDanbooru} from './mock-danbooru';

/** A window that shows a desktop's whole dashboard without scrolling. */
export const WHOLE_DASHBOARD = {width: 1280, height: 4800};

/**
 * Opening the populated user dashboard (harness/user-analytics-full.html)
 * for the specs that look at it: the screenshots
 * (`user-analytics-full.spec.ts`) and the accessibility scan
 * (`a11y.spec.ts`). The specs set the zone and locale themselves
 * (`test.use({timezoneId: 'UTC', locale: 'en-US'})`).
 */

export const CONTENT = '#danbooru-grass-modal-content';
/** Where in its 15 s cycle the upload card shows each of its panes. */
export const UPLOAD_CARD_PANE_MS = {
  totals: 0,
  'last-year': 6000,
  habits: 11_500,
};

export interface OpenOptions {
  theme?: 'dark';
  /** The profile's heading and status line, the dashboard left closed. */
  profile?: boolean;
  /** Rows a fields version behind, so the dashboard runs the backfill. */
  backfill?: boolean;
  /** The clock's start, an ISO time (default `SEED_NOW`); the rows are
   * then synced an hour before it. */
  time?: string;
  /** The viewer is the account itself, not somebody else. */
  own?: boolean;
  /** Nothing stored: a press on 📊 syncs before the report opens. */
  unsynced?: boolean;
}

/**
 * Loads the harness and waits until the dashboard has drawn and gone
 * quiet. Returns the mock's record of what was asked.
 */
export async function openDashboard(
  page: Page,
  options: OpenOptions = {},
): Promise<{mock: MockDanbooru; errors: string[]}> {
  const errors: string[] = [];
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', err => errors.push(String(err)));

  await page.clock.install({time: new Date(options.time ?? SEED_NOW)});
  await page.addInitScript(() => {
    Math.random = () => 0.5;
  });
  const mock = await mockDanbooru(page, buildSeedPosts());
  await fixVersion(page);

  const params = new URLSearchParams();
  if (options.theme) params.set('theme', options.theme);
  if (options.profile) params.set('profile', '');
  if (options.backfill) params.set('backfill', '');
  if (options.time) params.set('moved', '');
  if (options.own) params.set('own', '');
  if (options.unsynced) params.set('unsynced', '');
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

/** The version the pictures were taken with. It need not follow the script's. */
const PICTURED_VERSION = '10.6.3';

/**
 * Serves the script with a version that stays the same, so that the footer
 * does not change every picture of the whole dashboard with each release.
 */
async function fixVersion(page: Page): Promise<void> {
  await page.route('**/src/version.ts*', async route => {
    const response = await route.fetch();
    const body = await response.text();
    const fixed = body.replace(
      /(APP_VERSION = )(['"])[^'"]+\2/,
      `$1$2${PICTURED_VERSION}$2`,
    );
    expect(fixed, 'version.ts names no version').toContain(PICTURED_VERSION);
    await route.fulfill({response, body: fixed});
  });
}

/** Waits until the open dashboard has drawn and gone quiet. */
export async function dashboardDrawn(page: Page): Promise<void> {
  // Every widget is in: the last one drawn is the scatter plot, and the
  // tag cloud lays its words out after its data arrives.
  await expect(page.locator(`${CONTENT} .di-dashboard-footer`)).toHaveCount(1);
  await expect(page.locator('.di-tag-cloud-word').first()).toBeVisible();
  // Signature Characters asks for its post counts after it is mounted.
  await expect(
    page.locator('[data-widget="signature"] .di-sig-frame[aria-busy]'),
  ).toHaveCount(0);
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
export async function pinUploadCard(page: Page, ms: number): Promise<void> {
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

export function expectCleanRun(mock: MockDanbooru, errors: string[]): void {
  expect(mock.unhandled, 'requests the mock has no answer for').toEqual([]);
  expect(errors, 'console errors').toEqual([]);
}

/**
 * Waits until the pie has stopped turning into the tab chosen: the slices
 * of the tab before are gone, and those drawn keep their shape.
 */
export async function pieSettled(page: Page): Promise<void> {
  const pie = page.locator(`${CONTENT} [data-widget="pie"] svg.di-pie-svg`);
  let before = '';
  await expect
    .poll(async () => {
      const now = await pie
        .locator('path')
        .evaluateAll(paths =>
          paths
            .map(
              path => `${path.getAttribute('class')} ${path.getAttribute('d')}`,
            )
            .join('|'),
        );
      const still = now === before && !/(^|\|)di-pie-slice /.test(now);
      before = now;
      return still && now !== '';
    })
    .toBe(true);
}
