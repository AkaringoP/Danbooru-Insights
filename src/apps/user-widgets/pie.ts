/**
 * Distribution pie: thirteen tabs (copyright first). Some come loaded with the
 * dashboard (status, rating, copyright, character and, at fields version 4,
 * artist and source); the rest load when opened.
 */
import {renderPieWidget} from './pie-render';
import type {UserWidgetDef} from './shared/context';
import pieDark from './shared/previews/pie-dark.webp?inline';
import pieLight from './shared/previews/pie-light.webp?inline';

export const pieWidget: UserWidgetDef = {
  id: 'pie',
  title: 'Distribution',
  description:
    'Pie charts of the uploads by copyright, character, artist, favorite copyright, source site, status, rating, commentary, translation, gender and hair.',
  preview: {light: pieLight, dark: pieDark},
  width: 'half',
  needs: [
    'status',
    'rating',
    'copyright',
    'character',
    'copyrightThumbs',
    'characterThumbs',
    'pieTabs',
    'artistThumbs',
    'summaryStats',
  ],
  mount(host, ctx) {
    host.classList.add(
      'di-widget-card',
      'di-widget-card--column',
      'di-pie-host',
    );
    const distributions = {
      status: ctx.resource('status').data,
      rating: ctx.resource('rating').data,
      copyright: ctx.resource('copyright').data,
      character: ctx.resource('character').data,
      ...ctx.resource('pieTabs').distributions,
    };
    const pie = renderPieWidget(
      host,
      distributions,
      ctx.nsfwEnabled(),
      ctx.dataManager,
      {targetUser: ctx.user, tagColors: ctx.tagColors},
      ctx.resource('summaryStats').firstUploadDate,
      ctx.signal,
    );
    // The Source tab waits for the update of the stored posts.
    ctx.backfill?.watch(
      pie.onStoredPostsProgress,
      pie.onStoredPostsUpdated,
      ctx.signal,
      pie.onStoredPostsFailed,
    );
    return pie;
  },
};
