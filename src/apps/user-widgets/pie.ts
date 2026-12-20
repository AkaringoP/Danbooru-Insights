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
  mount(host, ctx) {
    host.classList.add(
      'di-widget-card',
      'di-widget-card--column',
      'di-pie-host',
    );
    return renderPieWidget(
      host,
      ctx.data.distributions,
      ctx.nsfwEnabled(),
      ctx.dataManager,
      {targetUser: ctx.user},
      ctx.data.summaryStats.firstUploadDate,
      ctx.signal,
    );
  },
};
