/**
 * Score Distribution: one point per upload, by date and score or tag count.
 */
import {renderScatterPlot} from './scatter-render';
import {SCATTER_MIN_UPLOADS} from '../widget-gates';
import type {UserWidgetDef} from './shared/context';
import scatterDark from './shared/previews/scatter-dark.webp?inline';
import scatterLight from './shared/previews/scatter-light.webp?inline';

export const scatterWidget: UserWidgetDef = {
  id: 'scatter',
  title: 'Score Distribution',
  icon: '📊',
  description:
    "Every upload as a dot by date and score (or general tag count), coloured by rating, with each month's median and middle half as a band, and rating and downvote filters.",
  preview: {light: scatterLight, dark: scatterDark},
  width: 'full',
  lock: {
    minUploads: SCATTER_MIN_UPLOADS,
    message:
      'Score distribution unlocks at 300 uploads so the scatter plot has enough points to reveal patterns.',
  },
  needs: ['scatter', 'levelChanges', 'userStats'],
  mount(host, ctx) {
    const scatterData = ctx.resource('scatter');
    const levelChanges = ctx.resource('levelChanges').data;
    const userStats = ctx.resource('userStats');
    if (scatterData.length === 0) return;
    const backfill = ctx.backfill;
    renderScatterPlot(host, scatterData, {targetUser: ctx.user}, levelChanges, {
      userStats,
      // Shows the dashboard's backfill while it runs (the dashboard starts
      // it here or, without a scatter, after every widget is mounted).
      needsBackfill: backfill !== null,
      runBackfill: backfill
        ? onProgress => backfill.run(onProgress)
        : undefined,
      refreshScatterData: () => ctx.dataManager.getScatterData(ctx.user),
      fetchPostDetails: (postId: number) =>
        ctx.dataManager.fetchPostDetails(postId),
      signal: ctx.signal,
    });
  },
};
