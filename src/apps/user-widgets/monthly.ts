/**
 * Monthly Activity: uploads per month, with level changes and milestones.
 */
import {renderHistoryChart} from './monthly-render';
import type {UserWidgetDef} from './shared/context';
import monthlyDark from './shared/previews/monthly-dark.webp?inline';
import monthlyLight from './shared/previews/monthly-light.webp?inline';

export const monthlyWidget: UserWidgetDef = {
  id: 'monthly',
  title: 'Monthly Activity',
  icon: '📅',
  description:
    "Uploads per month, with a star on each milestone's month. A month opens its posts.",
  preview: {light: monthlyLight, dark: monthlyDark},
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
