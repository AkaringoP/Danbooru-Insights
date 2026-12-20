/**
 * Distribution pie: eleven tabs (copyright first), each loaded when opened.
 */
import {renderPieWidget} from './pie-render';
import type {UserWidgetDef} from './shared/context';

export const pieWidget: UserWidgetDef = {
  id: 'pie',
  title: 'Distribution',
  icon: '🥧',
  width: 'half',
  needs: [
    'status',
    'rating',
    'copyright',
    'character',
    'copyrightThumbs',
    'characterThumbs',
    'pieTabs',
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
    return renderPieWidget(
      host,
      distributions,
      ctx.nsfwEnabled(),
      ctx.dataManager,
      {targetUser: ctx.user},
      ctx.resource('summaryStats').firstUploadDate,
      ctx.signal,
    );
  },
};
