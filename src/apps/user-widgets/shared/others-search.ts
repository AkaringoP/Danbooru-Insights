import {fitsViewerTagLimit} from '../../../core/search-terms';

/**
 * The search for a chart's Others: the user's posts with none of `tags`, the
 * ones drawn, or null when it is over the viewer's tag limit (below Gold it
 * nearly always is). `terms` narrows it further.
 *
 * It can find more posts than Others counts. A post with two of the tags is
 * in both their counts, so what they leave of the uploads comes out smaller.
 */
export function othersSearch(
  userName: string,
  tags: readonly string[],
  terms = '',
): string | null {
  const query = [`user:${userName}`, ...tags.map(tag => `-${tag}`), terms]
    .filter(Boolean)
    .join(' ');
  return fitsViewerTagLimit(query) ? query : null;
}
