/**
 * Monthly Activity: uploads per month, with level changes and milestones.
 */
import {renderHistoryChart} from './monthly-render';
import type {UserWidgetDef} from './shared/context';

export const monthlyWidget: UserWidgetDef = {
  id: 'monthly',
  title: 'Monthly Activity',
  icon: '📅',
  width: 'full',
  needs: ['milestones1k', 'levelChanges'],
  async mount(host, ctx) {
    await renderHistoryChart(
      host,
      ctx.dataManager,
      {targetUser: ctx.user},
      ctx.resource('milestones1k').data,
      ctx.resource('levelChanges').data,
      ctx.signal,
    );
  },
};
