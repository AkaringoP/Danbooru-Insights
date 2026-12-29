/**
 * Each widget's height in CSS px on a 1280px-wide dashboard (the seeded
 * e2e account), for the layout editor's map. Written by
 * `npm run previews:update` (test/e2e/widget-previews.spec.ts).
 */
export const PREVIEW_HEIGHTS: Readonly<Record<string, number>> = {
  glance: 120,
  uploads: 145,
  history: 145,
  pie: 299,
  popular: 299,
  milestones: 157,
  monthly: 323,
  tasteTimeline: 474,
  signature: 965,
  uploaderType: 708,
  createdTags: 185,
  tagCloud: 413,
  scatter: 384,
};
