/**
 * Created Tags: the tags the account created, loaded when asked for.
 */
import {renderCreatedTagsWidget} from './created-tags-render';
import type {UserWidgetDef} from './shared/context';

export const createdTagsWidget: UserWidgetDef = {
  id: 'createdTags',
  title: 'Created Tags',
  icon: '🆕',
  width: 'full',
  // Loads nothing until the viewer asks.
  needs: [],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    renderCreatedTagsWidget(host, ctx.dataManager, ctx.user);
  },
};
