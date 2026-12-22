/**
 * Created Tags: the tags the account created, loaded when asked for.
 */
import {renderCreatedTagsWidget} from './created-tags-render';
import type {UserWidgetDef} from './shared/context';
import createdTagsDark from './shared/previews/createdTags-dark.webp?inline';
import createdTagsLight from './shared/previews/createdTags-light.webp?inline';

export const createdTagsWidget: UserWidgetDef = {
  id: 'createdTags',
  title: 'Created Tags',
  icon: '🆕',
  description:
    "The tags this user created, from NNTBot's tag reports. Loaded when asked.",
  preview: {light: createdTagsLight, dark: createdTagsDark},
  width: 'full',
  // Loads nothing until the viewer asks.
  needs: [],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    renderCreatedTagsWidget(host, ctx.dataManager, ctx.user);
  },
};
