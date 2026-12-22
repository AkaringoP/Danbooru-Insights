/**
 * Popular posts: the most popular, recent popular and a random post, by
 * rating.
 */
import {renderTopPostsWidget} from './popular-render';
import type {UserWidgetDef} from './shared/context';
import popularDark from './shared/previews/popular-dark.webp?inline';
import popularLight from './shared/previews/popular-light.webp?inline';

export const popularWidget: UserWidgetDef = {
  id: 'popular',
  title: 'Popular Posts',
  icon: '🏆',
  description:
    'One post at a time: the most popular recent upload, the most popular of all, or a random one.',
  preview: {light: popularLight, dark: popularDark},
  width: 'half',
  needs: ['topPosts', 'recentPopular', 'randomPosts'],
  mount(host, ctx) {
    host.classList.add('di-widget-card', 'di-widget-card--column');
    // Random posts come as a promise: the widget draws now with a
    // placeholder and swaps the post in when it arrives, which keeps Random
    // (the only uncached source) off the blocking path.
    return renderTopPostsWidget(
      host,
      ctx.resource('topPosts').data,
      ctx.resource('recentPopular').data,
      ctx.resource('randomPosts').promise,
      ctx.nsfwEnabled(),
      ctx.dataManager,
      {targetUser: ctx.user},
    );
  },
};
