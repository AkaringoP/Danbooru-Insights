/**
 * v9.6.0 widget upload-count gates.
 *
 * A widget is not drawn when the target user's total upload count is below
 * its threshold, because the underlying data isn't statistically meaningful
 * at that scale (v10 stage 3: the layout editor says why, with a 🔒; until
 * then a placeholder was drawn in its place). Its data is not loaded either.
 *
 * v10 work will surface these as user-tunable settings — see
 * `docs/v10/DanbooruInsights v10: 위젯별 설정 Customizing 설계 보고서.md`.
 */
export const TAG_CLOUD_MIN_UPLOADS = 100;
export const SCATTER_MIN_UPLOADS = 300;
