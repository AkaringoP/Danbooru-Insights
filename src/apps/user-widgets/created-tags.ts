/**
 * Created Tags: the tags the account created, loaded when asked for.
 */
import {renderCreatedTagsWidget} from '../created-tags-widget';
import type {UserWidgetDef} from './shared/context';

export const createdTagsWidget: UserWidgetDef = {
  id: 'createdTags',
  title: 'Created Tags',
  icon: '🆕',
  width: 'full',
  mount(host, ctx) {
    host.style.marginTop = '35px';
    renderCreatedTagsWidget(host, ctx.dataManager, ctx.user);
  },
};
