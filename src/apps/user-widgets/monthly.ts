/**
 * Monthly Activity: uploads per month, with level changes and milestones.
 */
import {renderHistoryChart} from '../user-analytics-charts';
import type {UserWidgetDef} from './shared/context';

export const monthlyWidget: UserWidgetDef = {
  id: 'monthly',
  title: 'Monthly Activity',
  icon: '📅',
  width: 'full',
  async mount(host, ctx) {
    await renderHistoryChart(
      host,
      ctx.dataManager,
      {targetUser: ctx.user},
      ctx.data.milestones1k,
      ctx.data.levelChanges,
    );
  },
};
