/**
 * Each widget's height in CSS px on a 1280px-wide dashboard (the seeded
 * e2e account), for the layout editor's map. Written by
 * `npm run previews:update` (test/e2e/widget-previews.spec.ts).
 */
export const PREVIEW_HEIGHTS: Readonly<Record<string, number>> = {
  glance: 114,
  uploads: 139,
  history: 139,
  pie: 298,
  popular: 298,
  milestones: 151,
  monthly: 252,
  tasteTimeline: 453,
  signature: 948,
  uploaderType: 730,
  createdTags: 149,
  tagCloud: 378,
  scatter: 378,
};
