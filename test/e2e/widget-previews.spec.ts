import {expect, test} from '@playwright/test';
import {writeFileSync} from 'fs';
import {dirname, join} from 'path';
import {fileURLToPath} from 'url';
import {openDashboard, WHOLE_DASHBOARD} from './helpers/user-dashboard';

/**
 * Makes the example pictures the layout editor shows beside each widget
 * (`src/apps/user-widgets/shared/previews/<id>-<theme>.webp`), from the
 * populated harness: the seeded fixture account, no real user's data.
 * Runs only as `npm run previews:update` (DI_UPDATE_PREVIEWS=1); run it
 * after changing how a widget looks, and look at the pictures it wrote.
 *
 * Each widget is captured at twice its size and drawn down to
 * PREVIEW_WIDTH by the browser, then encoded as WebP there too (canvas
 * `toDataURL`), so no image library is needed. A full-width widget is
 * shown whole, smaller; At a glance only its left part (its text would be
 * too small to read whole). The light run also writes each widget's height
 * (`heights.ts`), which the editor's map of the dashboard is drawn from.
 */
const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../src/apps/user-widgets/shared/previews',
);
const PREVIEW_WIDTH = 400;
const QUALITY = 0.75;
/** CSS px of the widget kept from its left edge; the rest is whole. */
const CROP_WIDTH: Record<string, number> = {glance: 560};

const HEADER = `/**
 * Each widget's height in CSS px on a 1280px-wide dashboard (the seeded
 * e2e account), for the layout editor's map. Written by
 * \`npm run previews:update\` (test/e2e/widget-previews.spec.ts).
 */
export const PREVIEW_HEIGHTS: Readonly<Record<string, number>> = {
`;

test.use({timezoneId: 'UTC', locale: 'en-US', deviceScaleFactor: 2});
test.skip(
  !process.env.DI_UPDATE_PREVIEWS,
  'writes the editor previews: npm run previews:update',
);

for (const theme of ['light', 'dark'] as const) {
  test(`widget previews, ${theme}`, async ({page}) => {
    await page.setViewportSize(WHOLE_DASHBOARD);
    await openDashboard(page, theme === 'dark' ? {theme: 'dark'} : {});
    const ids = await page
      .locator('[data-widget]')
      .evaluateAll(list => list.map(el => (el as HTMLElement).dataset.widget!));
    expect(ids.length).toBeGreaterThanOrEqual(10);
    const heights: string[] = [];
    const files = new Map<string, Buffer>();
    for (const id of ids) {
      const host = page.locator(`[data-widget="${id}"]`);
      const box = (await host.boundingBox())!;
      heights.push(`  ${id}: ${Math.round(box.height)},`);
      const width = Math.min(box.width, CROP_WIDTH[id] ?? box.width);
      const png = await page.screenshot({
        clip: {x: box.x, y: box.y, width, height: box.height},
      });
      const webp = await page.evaluate(
        async ({src, outWidth, quality}) => {
          const img = new Image();
          img.src = src;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = outWidth;
          canvas.height = Math.round((img.height * outWidth) / img.width);
          const g = canvas.getContext('2d')!;
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/webp', quality);
        },
        {
          src: `data:image/png;base64,${png.toString('base64')}`,
          outWidth: PREVIEW_WIDTH,
          quality: QUALITY,
        },
      );
      expect(webp.startsWith('data:image/webp;base64,')).toBe(true);
      files.set(
        `${id}-${theme}.webp`,
        Buffer.from(webp.split(',')[1], 'base64'),
      );
    }
    // Written once every picture is taken: the dev server reloads the page
    // when a module it serves (these are imported) changes.
    for (const [name, data] of files) writeFileSync(join(OUT, name), data);
    if (theme === 'light')
      writeFileSync(
        join(OUT, 'heights.ts'),
        HEADER + heights.join('\n') + '\n};\n',
      );
  });
}
