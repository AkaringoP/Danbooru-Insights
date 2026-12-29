/**
 * Taste Timeline: the copyrights and characters this account uploaded most,
 * year by year.
 */
import type {UserWidgetDef} from './shared/context';
import tasteTimelineDark from './shared/previews/tasteTimeline-dark.webp?inline';
import tasteTimelineLight from './shared/previews/tasteTimeline-light.webp?inline';
import {renderTasteTimeline} from './taste-timeline-render';

export const tasteTimelineWidget: UserWidgetDef = {
  id: 'tasteTimeline',
  title: 'Taste Timeline',
  description:
    "Each year's uploads split by the copyrights, or the characters, that led some year. A year shows its top three and its best-scored upload.",
  preview: {light: tasteTimelineLight, dark: tasteTimelineDark},
  width: 'full',
  needs: ['tasteTimeline'],
  mount(host, ctx) {
    host.classList.add('di-widget-spaced');
    const options = {
      userName: ctx.user.normalizedName,
      signal: ctx.signal,
      tagColors: ctx.tagColors,
      listen: (
        target: EventTarget,
        type: string,
        handler: (e: Event) => void,
      ) => ctx.listen(target, type, handler),
      fetchPostDetails: (postId: number) =>
        ctx.dataManager.fetchPostDetails(postId),
    };
    const data = ctx.resource('tasteTimeline');
    renderTasteTimeline(host, data, {
      ...options,
      updating: !data && !!ctx.backfill,
    });
    if (data || !ctx.backfill) return;
    // Rows the update of the stored posts has yet to reach: once it has
    // ended they can be counted, and the widget is drawn again. After a
    // failed update it no longer says it is under way.
    const redraw = (updating: boolean) =>
      renderTasteTimeline(host, null, {...options, updating});
    ctx.backfill.watch(
      () => {},
      () => {
        void ctx.dataManager
          .getTasteTimeline(ctx.user)
          .then(fresh => {
            if (ctx.signal.aborted) return;
            renderTasteTimeline(host, fresh, options);
          })
          .catch(() => redraw(false));
      },
      ctx.signal,
      () => redraw(false),
    );
  },
};
