/**
 * Taste Timeline: the works and characters this account uploaded most,
 * year by year.
 */
import type {UserWidgetDef} from './shared/context';
import tasteTimelineDark from './shared/previews/tasteTimeline-dark.webp?inline';
import tasteTimelineLight from './shared/previews/tasteTimeline-light.webp?inline';
import {renderTasteTimeline} from './taste-timeline-render';

export const tasteTimelineWidget: UserWidgetDef = {
  id: 'tasteTimeline',
  title: 'Taste Timeline',
  icon: '🎭',
  description:
    "Each year's uploads split by the works, or the characters, that led some year. A year shows its top three and its best-scored upload.",
  preview: {light: tasteTimelineLight, dark: tasteTimelineDark},
  width: 'full',
  needs: ['tasteTimeline'],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    renderTasteTimeline(host, ctx.resource('tasteTimeline'), {
      userName: ctx.user.normalizedName,
      signal: ctx.signal,
      listen: (target, type, handler) => ctx.listen(target, type, handler),
      fetchPostDetails: postId => ctx.dataManager.fetchPostDetails(postId),
    });
  },
};
