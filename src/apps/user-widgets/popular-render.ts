import {createLogger} from '../../core/logger';
import {AnalyticsDataManager} from '../../core/analytics-data-manager';

const log = createLogger('UserAnalyticsCharts');
import {characterLabel, escapeHtml, getBestThumbnailUrl} from '../../utils';
import type {DanbooruPost} from '../../types';
import type {ChartContext} from './shared/chart-context';

/**
 * Real types returned by getTopPostsByType / getRecentPopularPosts / getRandomPosts.
 * These are indexed by rating key or sfw/nsfw — NOT a single DanbooruPost.
 */
type TopPostsByRating = {
  g: DanbooruPost | null;
  s: DanbooruPost | null;
  q: DanbooruPost | null;
  e: DanbooruPost | null;
  failed?: boolean;
};
type TopPostsBySfw = {
  sfw: DanbooruPost | null;
  nsfw: DanbooruPost | null;
  /** Some request failed: a `null` may be a post that was not got. */
  failed?: boolean;
};

const RATING_NAMES: Record<string, string> = {
  g: 'General',
  s: 'Sensitive',
  q: 'Questionable',
  e: 'Explicit',
};

/** Why the card has no post to show in `mode`. */
function noPostText(
  mode: string,
  tab: string,
  group: TopPostsByRating | TopPostsBySfw | null | undefined,
): string {
  if (group === undefined) return 'Loading…';
  if (!group || group.failed) {
    return mode === 'random'
      ? 'Could not load a post. 🔄 tries again.'
      : 'Could not load the post. It is asked for again when the report is next opened.';
  }
  if (mode === 'most') return `No ${RATING_NAMES[tab]} uploads.`;
  const kind = tab.toUpperCase();
  return mode === 'recent'
    ? `No ${kind} uploads in the last 7 days.`
    : `No ${kind} uploads.`;
}

// ============================================================
// TOP POSTS WIDGET
// ============================================================

/**
 * Renders the top posts widget with Most Popular / Recent / Random tabs.
 * @param container The element to render into.
 * @param topPosts Pre-fetched most popular posts grouped by rating.
 * @param recentPopularPosts Pre-fetched recent popular posts.
 * @param randomPosts Pre-fetched random posts.
 * @param initialNsfwEnabled Whether NSFW content is currently enabled.
 * @param db The database instance (for refresh).
 * @param context The chart context providing user information.
 * @returns NSFW update callbacks.
 */
// T-26 baseline: 265 LOC. Recent / most / sfw / nsfw tab matrix + post
// fetch + rotation + NSFW gating. Decomposition candidate; parallel to
// the other large user-analytics widgets but not in Phase 5c scope.
// eslint-disable-next-line max-lines-per-function
export function renderTopPostsWidget(
  container: HTMLElement,
  topPosts: TopPostsByRating | null,
  recentPopularPosts: TopPostsBySfw | null,
  randomPosts: TopPostsBySfw | Promise<TopPostsBySfw | null> | null,
  initialNsfwEnabled: boolean,
  dataManager: AnalyticsDataManager,
  context: ChartContext,
): {onNsfwChange: (enabled: boolean) => void} {
  let isNsfwEnabled = initialNsfwEnabled;

  // randomPosts is accepted as either a resolved value or a pending Promise.
  // When a Promise is passed, the widget renders without blocking on it; the
  // Random tab shows a "loading..." placeholder until it resolves, then
  // swaps in the real content. This keeps the dashboard's first paint from
  // being dominated by the random-post fetch (~1.3s per measurement).
  // `undefined` is still loading, `null` could not be loaded.
  const topPostGroups: Record<
    string,
    TopPostsByRating | TopPostsBySfw | null | undefined
  > = {
    most: topPosts,
    recent: recentPopularPosts,
    random: randomPosts instanceof Promise ? undefined : randomPosts,
  };

  if (randomPosts instanceof Promise) {
    void randomPosts.then(resolved => {
      topPostGroups.random = resolved;
      // Re-render only if the user is currently viewing the Random tab.
      if (currentWidgetMode === 'random') renderTopPostContent();
    });
  }

  let currentWidgetMode = 'recent';
  let currentMostTab = 'g';
  let currentSfwTab = 'sfw';

  // T-26 baseline: arrow complexity 16. Mode × tab × data-state matrix.
  // eslint-disable-next-line complexity
  const renderTopPostContent = () => {
    const group = topPostGroups[currentWidgetMode];
    const tabKey =
      currentWidgetMode === 'most' ? currentMostTab : currentSfwTab;
    const data = group
      ? ((group as Partial<Record<string, unknown>>)[tabKey] as
          | DanbooruPost
          | null
          | undefined)
      : null;
    const contentDiv = container.querySelector(
      '.top-post-content',
    ) as HTMLElement | null;
    if (!contentDiv) return;

    const refreshBtn = container.querySelector(
      '#analytics-random-refresh',
    ) as HTMLElement;
    if (refreshBtn) {
      refreshBtn.style.display =
        currentWidgetMode === 'random' ? 'inline-block' : 'none';
    }

    const searchLinkBtn = container.querySelector(
      '#analytics-more-post-link',
    ) as HTMLElement;
    if (searchLinkBtn) {
      searchLinkBtn.style.display =
        currentWidgetMode === 'recent' && data ? 'inline-block' : 'none';

      const normalizedName = context.targetUser.normalizedName;
      const ratingTag = currentSfwTab === 'sfw' ? 'is:sfw' : 'is:nsfw';
      const searchQuery = `user:${normalizedName} order:score age:<1w ${ratingTag}`;

      searchLinkBtn.onclick = () => {
        window.open(`/posts?tags=${encodeURIComponent(searchQuery)}`, '_blank');
      };
    }

    if (!data) {
      const empty = document.createElement('div');
      empty.className = 'di-popular-empty';
      empty.textContent = noPostText(currentWidgetMode, tabKey, group);
      contentDiv.replaceChildren(empty);
      return;
    }

    const thumbUrl = getBestThumbnailUrl(data);
    // The day as Danbooru wrote it, in the viewer's account time zone.
    const dateStr = String(data.created_at ?? '').slice(0, 10) || 'N/A';
    const link = `/posts/${data.id}`;
    const ratingLabel = RATING_NAMES[data.rating] || data.rating;

    const createTagLine = (
      label: string,
      icon: string,
      tags: string,
      write = (name: string) => name.replace(/_/g, ' '),
    ) => {
      const names = tags.split(' ').filter(Boolean);
      if (names.length === 0) return '';
      const displayTags =
        names
          .slice(0, 5)
          .map(name => write(name))
          .join(', ') + (names.length > 5 ? '…' : '');
      return `<div>${icon} <strong>${label}:</strong> ${escapeHtml(displayTags)}</div>`;
    };

    const artistLine = createTagLine(
      'Artist',
      '🎨',
      data.tag_string_artist ?? '',
    );
    const copyrightLine = createTagLine(
      'Copyright',
      '©️',
      data.tag_string_copyright ?? '',
    );
    const charLine = createTagLine(
      'Character',
      '👤',
      data.tag_string_character ?? '',
      characterLabel,
    );

    contentDiv.innerHTML = `
      <div class="di-top-post-layout di-popular-layout">
          <a class="di-top-post-thumb di-popular-thumb" href="${link}" target="_blank">
              <img class="di-popular-thumb-img" src="${thumbUrl}" alt="#${data.id}">
          </a>
          <div class="di-popular-info">
              <div class="di-popular-title">
                  <a class="di-popular-title-link" href="${link}" target="_blank">Post #${data.id}</a>
              </div>
              <div class="di-popular-details">
                  📅 ${dateStr}<br>
                  ❤️ Score: <strong>${data.score}</strong><br>
                  ⭐ Favs: <strong>${data.fav_count || '?'}</strong><br>
                  🤔 Rating: <strong>${ratingLabel}</strong>

                  <div class="di-popular-tags">
                      ${artistLine}
                      ${copyrightLine}
                      ${charLine}
                  </div>
              </div>
          </div>
      </div>
   `;
  };

  const updateTabs = () => {
    const setStyle = (btn: HTMLElement | null, isActive: boolean) => {
      if (!btn) return;
      // The chosen tab's only other sign is its colours (forced colours
      // repaint them; the rule there reads this).
      btn.setAttribute('aria-pressed', String(isActive));
      btn.style.background = isActive
        ? 'var(--di-btn-active-bg, #005ac3)'
        : 'var(--di-bg-tertiary, #f0f0f0)';
      btn.style.color = isActive
        ? 'var(--di-btn-active-text, #fff)'
        : 'var(--di-text, #333)';
    };

    const gsqeGroup = container.querySelector(
      '#top-post-tabs-gsqe',
    ) as HTMLElement | null;
    const sfwnsfwGroup = container.querySelector(
      '#top-post-tabs-sfwnsfw',
    ) as HTMLElement | null;

    if (currentWidgetMode === 'most') {
      if (gsqeGroup) gsqeGroup.style.display = 'flex';
      if (sfwnsfwGroup) sfwnsfwGroup.style.display = 'none';
      for (const mode of ['g', 's', 'q', 'e']) {
        const btn = container.querySelector(
          `button[data-mode="${mode}"]`,
        ) as HTMLElement | null;
        setStyle(btn, currentMostTab === mode);
      }
    } else {
      if (gsqeGroup) gsqeGroup.style.display = 'none';
      if (sfwnsfwGroup) sfwnsfwGroup.style.display = 'flex';
      for (const mode of ['sfw', 'nsfw']) {
        const btn = container.querySelector(
          `button[data-mode="${mode}"]`,
        ) as HTMLElement | null;
        setStyle(btn, currentSfwTab === mode);
      }
    }
  };

  container.innerHTML = `
     <div class="di-popular-header">
        <div class="di-popular-picker">
           <select id="analytics-top-post-select" class="di-popular-select" aria-label="Post to show">
              <option value="recent">🔥 Popular this week</option>
              <option value="most">🏆 Most popular of all</option>
              <option value="random">🎲 Random post</option>
           </select>
            <button id="analytics-random-refresh" class="di-popular-icon-btn di-popular-icon-btn--refresh" style="display:none; background:transparent;" title="Load New Random Post">
                 🔄
             </button>
            <button id="analytics-more-post-link" class="di-popular-icon-btn di-popular-icon-btn--link" style="background:transparent;" title="See more posts">
                 ↗️
             </button>
         </div>
        <div id="top-post-tabs-sfwnsfw" class="di-popular-tabs" style="display:flex;">
           <button class="top-post-tab di-popular-tab" data-mode="sfw" style="background:var(--di-btn-active-bg, #005ac3); color:var(--di-btn-active-text, #fff);">SFW</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" id="analytics-top-nsfw-btn" data-mode="nsfw" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); display: ${isNsfwEnabled ? 'inline-block' : 'none'};">NSFW</button>
        </div>
        <div id="top-post-tabs-gsqe" class="di-popular-tabs" style="display:none;">
           <button class="top-post-tab di-popular-tab" data-mode="g" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333);">G</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" data-mode="s" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333);">S</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" id="analytics-top-q-btn" data-mode="q" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); display: ${isNsfwEnabled ? 'inline-block' : 'none'};">Q</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" id="analytics-top-e-btn" data-mode="e" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); display: ${isNsfwEnabled ? 'inline-block' : 'none'};">E</button>
        </div>
     </div>
     <div class="top-post-content">
         <div class="di-popular-loading">Loading stats...</div>
     </div>
  `;

  const modeSelect = container.querySelector(
    '#analytics-top-post-select',
  ) as HTMLSelectElement;
  if (modeSelect) {
    modeSelect.addEventListener('change', e => {
      currentWidgetMode = (e.target as HTMLSelectElement).value;
      updateTabs();
      renderTopPostContent();
    });
  }

  const refreshBtn = container.querySelector(
    '#analytics-random-refresh',
  ) as HTMLElement;
  if (refreshBtn) {
    refreshBtn.onclick = async e => {
      e.stopPropagation();
      refreshBtn.style.transform = 'rotate(360deg)';
      setTimeout(() => (refreshBtn.style.transform = 'rotate(0deg)'), 400);

      const contentDiv = container.querySelector(
        '.top-post-content',
      ) as HTMLElement;
      contentDiv.style.opacity = '0.5';

      try {
        const newRandoms = await dataManager.getRandomPosts(context.targetUser);
        topPostGroups['random'] = newRandoms;
        renderTopPostContent();
      } catch (err) {
        log.error('Failed to refresh random post', {error: err});
      } finally {
        contentDiv.style.opacity = '1';
      }
    };
  }

  container.addEventListener('click', e => {
    if ((e.target as HTMLElement).classList.contains('top-post-tab')) {
      const mode = (e.target as HTMLElement).getAttribute('data-mode') ?? '';
      if (currentWidgetMode === 'most') {
        currentMostTab = mode || 'g';
      } else {
        currentSfwTab = mode || 'sfw';
      }
      updateTabs();
      renderTopPostContent();
    }
  });

  updateTabs();
  renderTopPostContent();

  return {
    onNsfwChange: (enabled: boolean) => {
      isNsfwEnabled = enabled;

      for (const id of [
        'analytics-top-q-btn',
        'analytics-top-e-btn',
        'analytics-top-nsfw-btn',
      ]) {
        const btn = document.getElementById(id);
        if (btn) btn.style.display = isNsfwEnabled ? 'inline-block' : 'none';
      }

      if (
        !isNsfwEnabled &&
        (currentMostTab === 'q' || currentMostTab === 'e')
      ) {
        currentMostTab = 'g';
        updateTabs();
        if (currentWidgetMode === 'most') renderTopPostContent();
      }

      if (!isNsfwEnabled && currentSfwTab === 'nsfw') {
        currentSfwTab = 'sfw';
        updateTabs();
        if (currentWidgetMode !== 'most') renderTopPostContent();
      }
    },
  };
}
