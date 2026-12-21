/**
 * Milestones: the posts at round numbers of the account's uploads.
 */
import {renderMilestonesWidget} from './milestones-render';
import type {UserWidgetDef} from './shared/context';
import milestonesDark from './shared/previews/milestones-dark.webp?inline';
import milestonesLight from './shared/previews/milestones-light.webp?inline';

export const milestonesWidget: UserWidgetDef = {
  id: 'milestones',
  title: 'Milestones',
  icon: '🏆',
  description:
    'The first upload and every milestone after it (every 1k, 2.5k, 5k, 10k or repdigit), with its date and score.',
  preview: {light: milestonesLight, dark: milestonesDark},
  width: 'full',
  // Reads its milestones itself, at the step the viewer picks.
  needs: [],
  mount(host, ctx) {
    host.classList.add('di-milestones-host');
    return renderMilestonesWidget(
      host,
      ctx.db,
      ctx.dataManager,
      {targetUser: ctx.user},
      ctx.nsfwEnabled(),
    );
  },
};
