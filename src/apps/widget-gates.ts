/**
 * v9.6.0 widget upload-count gates.
 *
 * A widget is not drawn when the target user's total upload count is below
 * its threshold, because the underlying data isn't statistically meaningful
 * at that scale (v10 stage 3: the layout editor says why, with a 🔒; until
 * then a placeholder was drawn in its place). Its data is not loaded either.
 */
export const TAG_CLOUD_MIN_UPLOADS = 100;
export const SCATTER_MIN_UPLOADS = 300;
export const UPLOADER_TYPE_MIN_UPLOADS = 200;
