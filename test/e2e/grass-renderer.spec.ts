import {expect, test} from '@playwright/test';
import type {GraphRenderer} from '../../src/ui/graph-renderer';

/**
 * Visual regression baseline for GraphRenderer.injectSkeleton +
 * GraphRenderer.renderGraph (src/ui/graph-renderer.ts).
 *
 * The CalHeatmap dependency is a window-global loaded via @require in
 * production. JSDOM has no equivalent, so test/grass/graph-renderer.test.ts
 * stubs it out for fast smoke coverage. The Playwright spec below
 * exercises the *real* CalHeatmap library so a change to the renderer
 * cannot quietly break the SVG output.
 *
 * Fixture seeds 2024 (a fixed past year) so the heatmap is anchored
 * deterministically, and every 3rd day carries a varying value to
 * exercise all four threshold buckets.
 */
test.describe('GraphRenderer.renderGraph', () => {
  test('initial 2024 heatmap matches baseline screenshot', async ({page}) => {
    await page.setViewportSize({width: 1200, height: 400});

    const consoleErrors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/test/e2e/harness/grass-renderer.html');

    await expect(page.locator('body')).toHaveAttribute(
      'data-harness-ready',
      'grass-renderer',
      {timeout: 15_000},
    );

    const harnessError = await page
      .locator('body')
      .getAttribute('data-harness-error');
    expect(
      harnessError,
      `harness failed to mount graph-renderer: ${harnessError}`,
    ).toBeNull();

    const container = page.locator('#danbooru-grass-container');
    await expect(container).toBeVisible();

    // Structural assertions: CalHeatmap renders per-month groups as
    // .ch-domain. Twelve months → twelve groups.
    await expect(container.locator('.ch-domain')).toHaveCount(12);
    await expect(container.locator('h2')).toContainText('contributions in');

    await expect(container).toHaveScreenshot('grass-renderer-2024.png');

    const ourErrors = consoleErrors.filter(
      e => e.includes('/src/') || e.includes('graph-renderer'),
    );
    expect(
      ourErrors,
      `harness produced console errors: ${ourErrors.join(' | ')}`,
    ).toEqual([]);
  });

  test('a failed load, then Retry, draws the graph', async ({page}) => {
    await page.goto('/test/e2e/harness/grass-renderer.html');
    await expect(page.locator('body')).toHaveAttribute(
      'data-harness-ready',
      'grass-renderer',
      {timeout: 15_000},
    );
    const card = page.locator('#danbooru-grass-container');
    const before = (await card.boundingBox())!;
    await page.evaluate(() => {
      const gr = (window as unknown as {__diGraphRenderer: GraphRenderer})
        .__diGraphRenderer;
      const daily = {'2024-01-01': 3, '2024-06-01': 5};
      gr.renderError('HTTP 500', () => {
        const none = () => {};
        void gr.renderGraph(
          {daily, hourly: []},
          2024,
          'uploads',
          'fixture_user',
          [2024],
          none,
          none,
          true,
        );
      });
    });
    await expect(page.getByRole('alert')).toContainText('HTTP 500');
    await expect(page.locator('#cal-heatmap')).toBeHidden();
    // The metric menu's row, the footer and the handles are still there.
    await expect(page.locator('#danbooru-grass-footer')).toBeVisible();

    await page.getByRole('button', {name: 'Retry'}).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(card.locator('.ch-domain')).toHaveCount(12);
    await expect(card.locator('h2')).toContainText('8 contributions in');
    await expect
      .poll(async () => (await card.boundingBox())!.width)
      .toBe(before.width);
  });

  for (const width of [320, 360]) {
    test(`the hours stay inside their frame on a ${width}px phone`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 800});
      await page.goto('/test/e2e/harness/grass-renderer.html');
      await expect(page.locator('body')).toHaveAttribute(
        'data-harness-ready',
        'grass-renderer',
        {timeout: 15_000},
      );
      const right = (selector: string) =>
        page
          .locator(selector)
          .last()
          .evaluate(e => e.getBoundingClientRect().right);
      const frame = await right('#danbooru-grass-summary-grid-wrapper');
      expect(frame).toBeLessThan(await right('#danbooru-grass-panel'));
      expect(await right('.large-grass-cell')).toBeLessThan(frame);
    });
  }

  test("on a phone, the last days' tooltip stays inside the screen", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: {width: 412, height: 800},
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/test/e2e/harness/grass-renderer.html');
    await expect(page.locator('body')).toHaveAttribute(
      'data-harness-ready',
      'grass-renderer',
      {timeout: 15_000},
    );
    const days = page.locator('#cal-heatmap .ch-subdomain-bg');
    const tooltip = page.locator('#danbooru-grass-tooltip');
    // The cells take taps a moment after the graph is drawn.
    await expect(tooltip).toHaveCSS('cursor', 'pointer');
    // The last day, then the one before it: the tooltip is measured at the
    // place the tap before left it. Only its place is read: headless
    // Chromium follows a tap with a mouse move to the page's corner, which
    // hides the tooltip and leaves it where it is.
    for (const [fromEnd, day] of [
      [-1, '2024-12-31'],
      [-2, '2024-12-30'],
    ] as const) {
      const spot = await days.nth(fromEnd).evaluate(cell => {
        const box = document.getElementById('cal-heatmap-scroll')!;
        // The graph leaves a scroll alone once the viewer has touched it.
        box.dispatchEvent(new Event('touchstart'));
        box.scrollTo({left: box.scrollWidth, behavior: 'instant'});
        const rect = cell.getBoundingClientRect();
        return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
      });
      // Nearer to the edge than half a tooltip: the case under test.
      expect(spot.x).toBeGreaterThan(412 - 50);
      await page.touchscreen.tap(spot.x, spot.y);
      await expect(tooltip).toContainText(day);
      const box = (await tooltip.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(5);
      expect(box.x + box.width).toBeLessThanOrEqual(412 - 5 + 0.5);
      // One line, not wrapped by the edge it was measured at.
      expect(box.height).toBeLessThan(40);
    }
    await context.close();
  });

  test("on a phone, the graph's legend is spaced as the hours' and ends with the graph", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: {width: 393, height: 800},
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.goto('/test/e2e/harness/grass-renderer.html');
    await expect(page.locator('body')).toHaveAttribute(
      'data-harness-ready',
      'grass-renderer',
      {timeout: 15_000},
    );
    await expect(page.locator('.di-grass-legend--touch')).toHaveCount(1);
    /** The painted squares' lefts from the first one's, less their padding. */
    const squares = (selector: string) =>
      page.locator(selector).evaluateAll(cells => {
        const lefts = cells.map(
          cell =>
            cell.getBoundingClientRect().left +
            parseFloat(getComputedStyle(cell).paddingLeft),
        );
        return lefts.map(left => Math.round(left - lefts[0]));
      });
    const hours = await squares('#danbooru-grass-summary-legend > div');
    expect(hours).toHaveLength(5);
    expect(await squares('#danbooru-grass-legend > div')).toEqual(hours);
    const right = (selector: string) =>
      page
        .locator(selector)
        .last()
        .evaluate(e => e.getBoundingClientRect().right);
    expect(await right('#danbooru-grass-legend > span')).toBeCloseTo(
      await right('#cal-heatmap-scroll'),
      0,
    );
    await context.close();
  });
});
