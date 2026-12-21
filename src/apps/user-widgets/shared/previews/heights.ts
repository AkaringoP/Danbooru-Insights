/**
 * Each widget's height in CSS px on a 1280px-wide dashboard (the seeded
 * e2e account), for the layout editor's map. Written by
 * `npm run previews:update` (test/e2e/widget-previews.spec.ts).
 */
export const PREVIEW_HEIGHTS: Readonly<Record<string, number>> = {
  glance: 97,
  uploads: 138,
  history: 138,
  pie: 298,
  popular: 298,
  milestones: 152,
  monthly: 255,
  tasteTimeline: 456,
  createdTags: 149,
  tagCloud: 378,
  scatter: 381,
};
