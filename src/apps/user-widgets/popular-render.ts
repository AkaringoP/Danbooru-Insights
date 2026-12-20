import {createLogger} from '../../core/logger';
import {AnalyticsDataManager} from '../../core/analytics-data-manager';

const log = createLogger('UserAnalyticsCharts');
import {escapeHtml, getBestThumbnailUrl} from '../../utils';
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
};
type TopPostsBySfw = {sfw: DanbooruPost | null; nsfw: DanbooruPost | null};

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
  const topPostGroups: Record<string, TopPostsByRating | TopPostsBySfw | null> =
    {
      most: topPosts,
      recent: recentPopularPosts,
      random:
        randomPosts && !(randomPosts instanceof Promise) ? randomPosts : null,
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
      ? (group as Record<string, DanbooruPost | null>)[tabKey]
      : null;
    const contentDiv = container.querySelector(
      '.top-post-content',
    ) as HTMLElement | null;
    if (!contentDiv) return;

    if (!data) {
      contentDiv.innerHTML =
        '<div style="color:var(--di-text-muted, #888); padding:20px 0;">No posts found or loading...</div>';
      return;
    }

    const thumbUrl = getBestThumbnailUrl(data);
    const dateStr = data.created_at
      ? new Date(data.created_at).toISOString().split('T')[0]
      : 'N/A';
    const link = `/posts/${data.id}`;
    const ratingMap: Record<string, string> = {
      g: 'General',
      s: 'Sensitive',
      q: 'Questionable',
      e: 'Explicit',
    };
    const ratingLabel = ratingMap[data.rating] || data.rating;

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
        currentWidgetMode === 'recent' ? 'inline-block' : 'none';

      const normalizedName = context.targetUser.normalizedName;
      const ratingTag = currentSfwTab === 'sfw' ? 'is:sfw' : 'is:nsfw';
      const searchQuery = `user:${normalizedName} order:score age:<1w ${ratingTag}`;

      searchLinkBtn.onclick = () => {
        window.open(`/posts?tags=${encodeURIComponent(searchQuery)}`, '_blank');
      };
    }

    const createTagLine = (label: string, icon: string, tags: string) => {
      if (!tags) return '';
      const tagList = tags.replace(/_/g, ' ');
      const displayTags =
        label === 'Char' && tags.split(' ').length > 5
          ? tagList.split(' ').slice(0, 5).join(', ') + '...'
          : tagList;
      return `<div>${icon} <strong>${label}:</strong> ${escapeHtml(displayTags)}</div>`;
    };

    const artistLine = createTagLine(
      'Artist',
      '🎨',
      data.tag_string_artist ?? '',
    );
    const copyrightLine = createTagLine(
      'Copy',
      '©️',
      data.tag_string_copyright ?? '',
    );
    const charLine = createTagLine(
      'Char',
      '👤',
      data.tag_string_character ?? '',
    );

    contentDiv.innerHTML = `
      <div class="di-top-post-layout" style="display:flex; gap:15px; align-items:flex-start;">
          <a class="di-top-post-thumb" href="${link}" target="_blank" style="display:block; width:150px; height:150px; flex-shrink:0; background:var(--di-bg-tertiary, #f0f0f0); border-radius:4px; overflow:hidden; position:relative;">
              <img src="${thumbUrl}" style="width:100%; height:100%; object-fit:cover;" alt="#${data.id}">
          </a>
          <div style="flex:1;">
              <div style="font-weight:bold; font-size:1.1em; color:var(--di-link, #007bff); margin-bottom:4px;">
                  <a href="${link}" target="_blank" style="text-decoration:none; color:inherit;">Post #${data.id}</a>
              </div>
              <div style="font-size:0.9em; color:var(--di-text-secondary, #666); line-height:1.5;">
                  📅 ${dateStr}<br>
                  ❤️ Score: <strong>${data.score}</strong><br>
                  ⭐ Favs: <strong>${data.fav_count || '?'}</strong><br>
                  🤔 Rating: <strong>${ratingLabel}</strong>

                  <div style="margin-top:8px; border-top:1px solid var(--di-border-light, #eee); padding-top:6px;">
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
      btn.style.background = isActive
        ? 'var(--di-link, #007bff)'
        : 'var(--di-bg-tertiary, #f0f0f0)';
      btn.style.color = isActive
        ? 'var(--di-bg, #fff)'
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

  container.style.padding = '15px';
  container.innerHTML = `
     <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <div style="font-size:0.85em; color:var(--di-chart-axis-secondary, #666); letter-spacing:0.5px; display:flex; align-items:center; gap:5px;">
           <select id="analytics-top-post-select" style="border:none; background:transparent; font-weight:bold; color:var(--di-chart-axis-secondary, #666); cursor:pointer; text-transform:uppercase; font-size:1em; outline:none;">
              <option value="recent">🔥 Recent Popular Post</option>
              <option value="most">🏆 Most Popular Post</option>
              <option value="random">🎲 Random Post</option>
           </select>
            <button id="analytics-random-refresh" style="display:none; border:none; background:transparent; cursor:pointer; font-size:1.2em; padding:0 4px; margin-left:5px; filter: grayscale(100%); opacity: 0.6;" title="Load New Random Post">
                 🔄
             </button>
            <button id="analytics-more-post-link" style="border:none; background:transparent; cursor:pointer; font-size:1.1em; padding:0 4px; margin-left:2px; filter: grayscale(100%); opacity: 0.6;" title="See more posts">
                 ↗️
             </button>
         </div>
        <div id="top-post-tabs-sfwnsfw" style="display:flex; gap:0px; border:1px solid var(--di-border-input, #ddd); border-radius:6px; overflow:hidden;">
           <button class="top-post-tab" data-mode="sfw" style="border:none; background:var(--di-link, #007bff); color:var(--di-bg, #fff); padding:2px 8px; font-size:11px; cursor:pointer; transition: background 0.5s, color 0.5s;">SFW</button>
           <button class="top-post-tab" id="analytics-top-nsfw-btn" data-mode="nsfw" style="border:none; border-left:1px solid var(--di-border-input, #ddd); background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); padding:2px 8px; font-size:11px; cursor:pointer; transition: background 0.5s, color 0.5s; display: ${isNsfwEnabled ? 'inline-block' : 'none'};">NSFW</button>
        </div>
        <div id="top-post-tabs-gsqe" style="display:none; gap:0px; border:1px solid var(--di-border-input, #ddd); border-radius:6px; overflow:hidden;">
           <button class="top-post-tab" data-mode="g" style="border:none; background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); padding:2px 8px; font-size:11px; cursor:pointer; transition: background 0.5s, color 0.5s;">G</button>
           <button class="top-post-tab" data-mode="s" style="border:none; border-left:1px solid var(--di-border-input, #ddd); background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); padding:2px 8px; font-size:11px; cursor:pointer; transition: background 0.5s, color 0.5s;">S</button>
           <button class="top-post-tab" id="analytics-top-q-btn" data-mode="q" style="border:none; border-left:1px solid var(--di-border-input, #ddd); background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); padding:2px 8px; font-size:11px; cursor:pointer; transition: background 0.5s, color 0.5s; display: ${isNsfwEnabled ? 'inline-block' : 'none'};">Q</button>
           <button class="top-post-tab" id="analytics-top-e-btn" data-mode="e" style="border:none; border-left:1px solid var(--di-border-input, #ddd); background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); padding:2px 8px; font-size:11px; cursor:pointer; transition: background 0.5s, color 0.5s; display: ${isNsfwEnabled ? 'inline-block' : 'none'};">E</button>
        </div>
     </div>
     <div class="top-post-content">
         <div style="color:var(--di-chart-axis-secondary, #666); font-size:0.9em;">Loading stats...</div>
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
