import {createLogger} from '../../core/logger';
import {AnalyticsDataManager} from '../../core/analytics-data-manager';
import {type PostRating, type PostsByRating} from '../../core/analytics/types';

const log = createLogger('UserAnalyticsCharts');
import {characterLabel, getBestThumbnailUrl} from '../../utils';
import type {DanbooruPost} from '../../types';
import type {ChartContext} from './shared/chart-context';
import {el} from '../../ui/dom';
import {loadFailedView} from '../../ui/load-failed';
import {fadeIn} from '../../ui/motion';

/** What the card shows: the week's best, the best of all, or a random one. */
type PostMode = 'recent' | 'most' | 'random';

/** A mode's post for each rating; a random one comes a rating at a time. */
type PostGroup = Partial<PostsByRating>;

const RATING_NAMES: Record<string, string> = {
  g: 'General',
  s: 'Sensitive',
  q: 'Questionable',
  e: 'Explicit',
};

/** Why the card has no post to show in `mode`. */
function noPostText(
  mode: PostMode,
  tab: PostRating,
  state: 'loading' | 'failed' | 'none',
): string {
  if (state === 'loading') return 'Loading…';
  // The other two modes draw their failure with a button of its own.
  if (state === 'failed') return 'Could not load a post. 🔄 tries again.';
  return mode === 'recent'
    ? `No ${RATING_NAMES[tab]} uploads in the last 7 days.`
    : `No ${RATING_NAMES[tab]} uploads.`;
}

/**
 * A category's tags, each a link to every post of the tag: the card is about
 * one user's uploads, a tag's page is not.
 */
function tagLine(
  label: 'Artist' | 'Copyright' | 'Character',
  tags = '',
  write = (name: string) => name.replace(/_/g, ' '),
): HTMLElement[] {
  const names = tags.split(' ').filter(Boolean);
  if (names.length === 0) return [];
  const line = el('div', '');
  line.append(el('strong', '', `${label}:`));
  names.slice(0, 5).forEach((name, i) => {
    const link = el(
      'a',
      `di-popular-tag di-popular-tag--${label.toLowerCase()}`,
      write(name),
    );
    link.href = `/posts?tags=${encodeURIComponent(name)}`;
    link.target = '_blank';
    line.append(i ? ', ' : ' ', link);
  });
  if (names.length > 5) line.append('…');
  return [line];
}

/** The card of one post: its picture and numbers, with room for its tags. */
function postCardHtml(data: DanbooruPost): string {
  const thumbUrl = getBestThumbnailUrl(data);
  // The day as Danbooru wrote it, in the viewer's account time zone.
  const dateStr = String(data.created_at ?? '').slice(0, 10) || 'N/A';
  const link = `/posts/${data.id}`;
  const ratingLabel = RATING_NAMES[data.rating] || data.rating;

  return `
    <div class="di-top-post-layout di-popular-layout">
        <a class="di-top-post-thumb di-popular-thumb" href="${link}" target="_blank">
            <img class="di-popular-thumb-img" src="${thumbUrl}" alt="#${data.id}">
        </a>
        <div class="di-popular-info">
            <div class="di-popular-title">
                <a class="di-popular-title-link" href="${link}" target="_blank">Post #${data.id}</a>
            </div>
            <div class="di-popular-details">
                ${dateStr}<br>
                Score: <strong>${data.score}</strong><br>
                Favs: <strong>${data.fav_count ?? '?'}</strong><br>
                Rating: <strong>${ratingLabel}</strong>

                <div class="di-popular-tags"></div>
            </div>
        </div>
    </div>
 `;
}

// ============================================================
// TOP POSTS WIDGET
// ============================================================

/**
 * Renders the top posts widget: Popular this week / Most popular of all /
 * Random post, each by rating. One G / S / Q / E choice for all three, Q
 * and E shown while NSFW is on.
 * @param container The element to render into.
 * @param topPosts Pre-fetched most popular posts by rating.
 * @param recentPopularPosts Pre-fetched recent popular posts by rating.
 * @param randomPosts Pre-fetched random posts by rating.
 * @param initialNsfwEnabled Whether NSFW content is currently enabled.
 * @param db The database instance (for refresh).
 * @param context The chart context providing user information.
 * @returns NSFW update callbacks.
 */
// Over the limit since before the rule: 265 LOC. Mode × rating tab matrix
// + post fetch + rotation + NSFW gating. Decomposition candidate, like
// the other large user-analytics widgets.
// eslint-disable-next-line max-lines-per-function
export function renderTopPostsWidget(
  container: HTMLElement,
  topPosts: PostsByRating | null,
  recentPopularPosts: PostsByRating | null,
  randomPosts: PostGroup | Promise<PostGroup | null> | null,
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
  const topPostGroups: Record<PostMode, PostGroup | null | undefined> = {
    most: topPosts,
    recent: recentPopularPosts,
    random: randomPosts instanceof Promise ? undefined : randomPosts,
  };
  /** The ratings whose random post could not be had (🔄 asks one again). */
  const randomFailed = new Set<PostRating>();
  const noteRandom = (group: PostGroup | null) => {
    randomFailed.clear();
    if (!group?.failed) return;
    for (const rating of ['g', 's', 'q', 'e'] as const) {
      if (!group[rating]) randomFailed.add(rating);
    }
  };
  if (!(randomPosts instanceof Promise)) noteRandom(randomPosts);

  if (randomPosts instanceof Promise) {
    void randomPosts.then(resolved => {
      topPostGroups.random = resolved;
      noteRandom(resolved);
      // Re-render only if the user is currently viewing the Random tab.
      if (currentWidgetMode === 'random') renderTopPostContent();
    });
  }

  let currentWidgetMode: PostMode = 'recent';
  /** The rating shown, the same for all three modes. */
  let currentTab: PostRating = 'g';

  /** Why the shown mode and rating have no post. */
  const emptyState = (): 'loading' | 'failed' | 'none' => {
    const group = topPostGroups[currentWidgetMode];
    if (group === undefined) return 'loading';
    if (!group || group[currentTab] === undefined) return 'failed';
    const failed =
      currentWidgetMode === 'random'
        ? randomFailed.has(currentTab)
        : group.failed;
    return failed ? 'failed' : 'none';
  };

  /** 🔄 shows for a random post, ↗ for the week's when there is one. */
  const syncButtons = (hasPost: boolean) => {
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
        currentWidgetMode === 'recent' && hasPost ? 'inline-block' : 'none';

      const normalizedName = context.targetUser.normalizedName;
      const searchQuery = `user:${normalizedName} order:score age:<1w rating:${currentTab}`;

      searchLinkBtn.onclick = () => {
        window.open(`/posts?tags=${encodeURIComponent(searchQuery)}`, '_blank');
      };
    }
  };

  /**
   * Asks again for the posts of a mode whose request failed. All its
   * ratings come in one request, so the whole group is replaced.
   */
  const askAgain = async (mode: PostMode) => {
    topPostGroups[mode] = undefined;
    renderTopPostContent();
    try {
      topPostGroups[mode] =
        mode === 'most'
          ? await dataManager.getTopPostsByType(context.targetUser, true)
          : await dataManager.getRecentPopularPosts(context.targetUser, true);
    } catch (err) {
      log.warn('Failed to load the popular posts again', {error: err});
      topPostGroups[mode] = null;
    }
    renderTopPostContent();
  };

  /** `swapped`: the viewer chose another post, which fades in. */
  const renderTopPostContent = (swapped = false) => {
    const data = topPostGroups[currentWidgetMode]?.[currentTab] ?? null;
    const contentDiv = container.querySelector(
      '.top-post-content',
    ) as HTMLElement | null;
    if (!contentDiv) return;
    if (swapped) fadeIn(contentDiv);

    syncButtons(!!data);

    const why = data ? null : emptyState();
    if (why === 'failed' && currentWidgetMode !== 'random') {
      contentDiv.replaceChildren(
        loadFailedView('the post', () => void askAgain(currentWidgetMode)),
      );
      return;
    }
    if (!data) {
      const empty = document.createElement('div');
      empty.className = 'di-popular-empty';
      empty.textContent = noPostText(currentWidgetMode, currentTab, why!);
      contentDiv.replaceChildren(empty);
      return;
    }

    contentDiv.innerHTML = postCardHtml(data);
    contentDiv
      .querySelector('.di-popular-tags')!
      .append(
        ...tagLine('Artist', data.tag_string_artist),
        ...tagLine('Copyright', data.tag_string_copyright),
        ...tagLine('Character', data.tag_string_character, characterLabel),
      );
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

    for (const mode of ['g', 's', 'q', 'e']) {
      const btn = container.querySelector(
        `button[data-mode="${mode}"]`,
      ) as HTMLElement | null;
      setStyle(btn, currentTab === mode);
    }
  };

  container.innerHTML = `
     <div class="di-popular-header">
        <div class="di-popular-picker">
           <select id="analytics-top-post-select" class="di-popular-select" aria-label="Post to show">
              <option value="recent">Popular this week</option>
              <option value="most">Most popular of all</option>
              <option value="random">Random post</option>
           </select>
            <button id="analytics-random-refresh" class="di-popular-icon-btn di-popular-icon-btn--refresh" style="display:none; background:transparent;" title="Another random post">
                 🔄
             </button>
            <button id="analytics-more-post-link" class="di-popular-icon-btn di-popular-icon-btn--link" style="background:transparent;" title="Open these posts as a search">
                 ↗
             </button>
         </div>
        <div id="top-post-tabs-gsqe" class="di-popular-tabs" role="group" aria-label="Rating">
           <button class="top-post-tab di-popular-tab" data-mode="g" style="background:var(--di-btn-active-bg, #005ac3); color:var(--di-btn-active-text, #fff);">G</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" data-mode="s" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333);">S</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" id="analytics-top-q-btn" data-mode="q" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); display: ${isNsfwEnabled ? 'inline-block' : 'none'};">Q</button>
           <button class="top-post-tab di-popular-tab di-popular-tab--sep" id="analytics-top-e-btn" data-mode="e" style="background:var(--di-bg-tertiary, #f0f0f0); color:var(--di-text, #333); display: ${isNsfwEnabled ? 'inline-block' : 'none'};">E</button>
        </div>
     </div>
     <div class="top-post-content">
         <div class="di-popular-loading">Loading…</div>
     </div>
  `;

  const modeSelect = container.querySelector(
    '#analytics-top-post-select',
  ) as HTMLSelectElement;
  if (modeSelect) {
    modeSelect.addEventListener('change', e => {
      currentWidgetMode = (e.target as HTMLSelectElement).value as PostMode;
      updateTabs();
      renderTopPostContent(true);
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

      // Only the rating shown: the others keep the post they have.
      const rating = currentTab;
      try {
        const asked = await dataManager.getRandomPosts(context.targetUser, [
          rating,
        ]);
        topPostGroups.random = {
          ...topPostGroups.random,
          [rating]: asked[rating] ?? null,
        };
        if (asked.failed) randomFailed.add(rating);
        else randomFailed.delete(rating);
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
      const mode = (e.target as HTMLElement).getAttribute('data-mode');
      currentTab = (mode || 'g') as PostRating;
      updateTabs();
      renderTopPostContent(true);
    }
  });

  updateTabs();
  renderTopPostContent();

  return {
    onNsfwChange: (enabled: boolean) => {
      isNsfwEnabled = enabled;

      for (const id of ['analytics-top-q-btn', 'analytics-top-e-btn']) {
        const btn = document.getElementById(id);
        if (btn) btn.style.display = isNsfwEnabled ? 'inline-block' : 'none';
      }

      if (!isNsfwEnabled && (currentTab === 'q' || currentTab === 'e')) {
        currentTab = 'g';
        updateTabs();
        renderTopPostContent();
      }
    },
  };
}
