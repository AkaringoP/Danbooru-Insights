/**
 * Each widget's height in CSS px on a 1280px-wide dashboard (the seeded
 * e2e account), for the layout editor's map. Written by
 * `npm run previews:update` (test/e2e/widget-previews.spec.ts).
 */
export const PREVIEW_HEIGHTS: Readonly<Record<string, number>> = {
  glance: 114,
  uploads: 176,
  history: 176,
  pie: 325,
  popular: 325,
  milestones: 151,
  monthly: 252,
  tasteTimeline: 453,
  createdTags: 149,
  tagCloud: 378,
  scatter: 378,
};
