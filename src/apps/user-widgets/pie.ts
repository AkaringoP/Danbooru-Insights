/**
 * Distribution pie: eleven tabs (copyright first), each loaded when opened.
 */
import {renderPieWidget} from '../user-analytics-charts';
import type {UserWidgetDef} from './shared/context';

export const pieWidget: UserWidgetDef = {
  id: 'pie',
  title: 'Distribution',
  icon: '🥧',
  width: 'half',
  mount(host, ctx) {
    host.style.background = 'var(--di-bg, #fff)';
    host.style.border = '1px solid var(--di-border-light, #eee)';
    host.style.borderRadius = '8px';
    host.style.padding = '15px';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    host.style.color = 'var(--di-text-muted, #888)';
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
