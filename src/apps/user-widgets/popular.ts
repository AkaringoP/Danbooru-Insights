/**
 * Popular posts: the most popular, recent popular and a random post, by
 * rating.
 */
import {renderTopPostsWidget} from '../user-analytics-charts';
import type {UserWidgetDef} from './shared/context';

export const popularWidget: UserWidgetDef = {
  id: 'popular',
  title: 'Popular Posts',
  icon: '🏆',
  width: 'half',
  mount(host, ctx) {
    host.style.background = 'var(--di-bg, #fff)';
    host.style.border = '1px solid var(--di-border-light, #eee)';
    host.style.borderRadius = '8px';
    host.style.padding = '15px';
    host.style.display = 'flex';
    host.style.flexDirection = 'column';
    // Random posts come as a promise: the widget draws now with a
    // placeholder and swaps the post in when it arrives, which keeps Random
    // (the only uncached source) off the blocking path.
    return renderTopPostsWidget(
      host,
      ctx.data.topPosts,
      ctx.data.recentPopularPosts,
      ctx.data.randomPostsPromise,
      ctx.nsfwEnabled(),
      ctx.dataManager,
      {targetUser: ctx.user},
    );
  },
};
