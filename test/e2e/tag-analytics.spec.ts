import {expect, test} from '@playwright/test';
import {buildSeedPosts, SEED_NOW} from './fixtures/dashboard-seed';
import {mockDanbooru} from './helpers/mock-danbooru';

/**
 * The tag dashboard's window. It has no pictures of its own; what is
 * measured here is what a unit test cannot see, where things stand.
 */

// Danbooru's own rules for a button (`common/buttons.scss`): the harness
// loads none of its stylesheet.
const DANBOORU_BUTTONS = `
  button { border-radius: 3px; padding: 0.25em 1em; }
  button:not(:disabled):hover { box-shadow: 0 0 2px rgb(255, 0, 0); }
`;

const TAG = {
  id: 1,
  name: 'shiroko_(blue_archive)',
  post_count: 421,
  category: 4,
  is_deprecated: false,
  created_at: '2021-02-04T00:00:00.000+00:00',
  updated_at: '2021-02-04T00:00:00.000+00:00',
};

const SCREENS = [
  {name: 'a desktop', viewport: {width: 1280, height: 900}, hasTouch: false},
  {name: 'a tablet', viewport: {width: 1000, height: 1200}, hasTouch: true},
  {name: 'a phone', viewport: {width: 390, height: 800}, hasTouch: true},
];

for (const {name, viewport, hasTouch} of SCREENS) {
  test.describe(`on ${name}`, () => {
    test.use({viewport, hasTouch, isMobile: hasTouch});

    test('the close button covers no control of the header', async ({page}) => {
      await page.clock.install({time: new Date(SEED_NOW)});
      await mockDanbooru(page, buildSeedPosts());
      // The mock knows a tag by its post count only; the page needs the rest.
      await page.route('**/tags.json*', route => route.fulfill({json: [TAG]}));
      await page.goto('/test/e2e/harness/tag-analytics.html');
      await page.evaluate(css => {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.prepend(style);
      }, DANBOORU_BUTTONS);

      await page.locator('#tag-analytics-btn').click();
      const controls = page.locator('.di-tag-header-controls button');
      await expect(controls).toHaveCount(3);
      const close = page.locator('#tag-analytics-close');
      const x = await close.boundingBox();
      if (!x) throw new Error('no close button');
      expect(x.width).toBeLessThanOrEqual(44);
      for (const control of await controls.all()) {
        const box = await control.boundingBox();
        if (!box) throw new Error('a control is not drawn');
        const beside = box.x + box.width <= x.x || box.x >= x.x + x.width;
        const under = box.y >= x.y + x.height;
        expect(beside || under, 'the close button is over it').toBe(true);
      }
      await close.hover();
      await expect(close).toHaveCSS('box-shadow', 'none');
    });
  });
}
