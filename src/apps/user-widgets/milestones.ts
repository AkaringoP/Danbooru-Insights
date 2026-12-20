/**
 * Milestones: the posts at round numbers of the account's uploads.
 */
import {renderMilestonesWidget} from '../user-analytics-charts';
import type {UserWidgetDef} from './shared/context';

export const milestonesWidget: UserWidgetDef = {
  id: 'milestones',
  title: 'Milestones',
  icon: '🏆',
  width: 'full',
  mount(host, ctx) {
    host.style.marginTop = '20px';
    return renderMilestonesWidget(
      host,
      ctx.db,
      ctx.dataManager,
      {targetUser: ctx.user},
      ctx.nsfwEnabled(),
    );
  },
};
