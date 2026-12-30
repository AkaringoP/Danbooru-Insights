import type {CreatedTagItem} from '../../types';
import type {AnalyticsDataManager} from '../../core/analytics-data-manager';
import type {TargetUser} from '../../types';
import {createLogger} from '../../core/logger';
import {escapeHtml} from '../../utils';
import {el, sectionHead} from '../../ui/dom';
import {loadFailedView} from '../../ui/load-failed';

const log = createLogger('CreatedTags');

/** Sort mode for the created tags table. */
type SortMode = 'posts' | 'name' | 'date';
type SortDirection = 'asc' | 'desc';

const PAGE_SIZE = 20;

/** Default sort direction when switching into a mode. */
const SORT_DEFAULT_DIR: Record<SortMode, SortDirection> = {
  posts: 'desc',
  name: 'asc',
  date: 'desc',
};

/**
 * Renders the Created Tags widget with lazy loading.
 * Shows general tags created by the user, parsed from NNTBot forum reports.
 */
export function renderCreatedTagsWidget(
  container: HTMLElement,
  dataManager: AnalyticsDataManager,
  targetUser: TargetUser,
): void {
  // Closure state
  let items: CreatedTagItem[] = [];
  let sortMode: SortMode = 'posts';
  let sortDir: SortDirection = SORT_DEFAULT_DIR.posts;
  let currentPage = 0;

  // Build DOM
  const head = sectionHead('Created Tags');
  const countSpan = el('span', 'di-section-count');
  head.querySelector('.di-section-title')?.append(countSpan);

  // Sorting is driven by per-column header arrows built in renderTable()
  // (each sortable column shows a ▲/▼ pair). No standalone sort control.

  const contentDiv = document.createElement('div');
  contentDiv.className = 'di-created-tags-wrap';
  const card = el('div', 'di-created-tags-card');
  card.append(contentDiv);
  container.append(head, card);

  const getStatusHtml = (item: CreatedTagItem): string => {
    if (item.aliasedTo) {
      const aliasDisplay = item.aliasedTo.replace(/_/g, ' ');
      const aliasHref = encodeURIComponent(item.aliasedTo);
      return `<span class="di-created-tags-status di-created-tags-status--alias">Alias of <a href="/wiki_pages/${aliasHref}" target="_blank" class="di-created-tags-alias-link">${escapeHtml(aliasDisplay)}</a></span>`;
    }
    if (item.isDeprecated) {
      return '<span class="di-created-tags-status di-created-tags-status--deprecated">Deprecated</span>';
    }
    if (item.postCount === null) {
      return '<span class="di-created-tags-status di-created-tags-status--empty" title="Danbooru did not say whether this tag was aliased to another">Not checked</span>';
    }
    if (item.postCount === 0) {
      return '<span class="di-created-tags-status di-created-tags-status--empty">Empty</span>';
    }
    return '<span class="di-created-tags-status di-created-tags-status--active">Active</span>';
  };

  const sortItems = () => {
    const dir = sortDir === 'desc' ? -1 : 1;
    if (sortMode === 'posts') {
      items.sort((a, b) => dir * ((a.postCount ?? -1) - (b.postCount ?? -1)));
    } else if (sortMode === 'name') {
      items.sort((a, b) => dir * a.displayName.localeCompare(b.displayName));
    } else if (sortMode === 'date') {
      items.sort((a, b) => dir * a.reportDate.localeCompare(b.reportDate));
    }
  };

  // A clickable column header with a SINGLE ▲/▼ arrow. The active column shows
  // its current direction (always lit); an inactive column shows the direction
  // a click would apply (its default), revealed on hover. The whole header is
  // the hit target. `rightAlign` keeps the numeric Posts column flush right.
  const sortableHeader = (
    mode: SortMode,
    label: string,
    rightAlign = false,
  ): string => {
    const isActive = sortMode === mode;
    const dir = isActive ? sortDir : SORT_DEFAULT_DIR[mode];
    const glyph = dir === 'desc' ? '▼' : '▲';
    const cls = isActive ? ' di-cts-th--active' : '';
    return (
      `<span class="di-cts-th${cls}" role="button" tabindex="0" data-sort="${mode}" ` +
      `style="justify-content:${rightAlign ? 'flex-end' : 'flex-start'};" ` +
      'title="Click to sort (again to flip direction)">' +
      // Label is a bare flex child (the gap separates it from the arrow); no
      // wrapper span: nothing would style or query it.
      `${label}` +
      `<span class="di-cts-arrow${isActive ? ' di-cts-arrow--active' : ''}">${glyph}</span>` +
      '</span>'
    );
  };

  const renderTable = () => {
    const totalPages = Math.ceil(items.length / PAGE_SIZE);
    const start = currentPage * PAGE_SIZE;
    const pageItems = items.slice(start, start + PAGE_SIZE);

    let html = `<table class="di-created-tags-table">
      <thead><tr>
        <th>${sortableHeader('name', 'Tag Name')}</th>
        <th class="di-created-tags-th-right">${sortableHeader('posts', 'Posts', true)}</th>
        <th>Status</th>
        <th>${sortableHeader('date', 'Date')}</th>
      </tr></thead>
      <tbody>`;

    for (const item of pageItems) {
      // For aliased tags, link to the alias target wiki page (the original
      // tag's wiki is empty); otherwise link to the tag's own wiki page.
      const wikiTarget = encodeURIComponent(item.aliasedTo ?? item.tagName);
      html += `<tr class="di-created-tags-row">
        <td><a href="/wiki_pages/${wikiTarget}" target="_blank" class="di-created-tags-link">${escapeHtml(item.displayName)}</a></td>
        <td class="di-created-tags-posts">${item.postCount?.toLocaleString() ?? '?'}</td>
        <td>${getStatusHtml(item)}</td>
        <td class="di-created-tags-date">${item.reportDate}</td>
      </tr>`;
    }

    html += '</tbody></table>';

    // Pagination
    if (totalPages > 1) {
      html += '<div class="di-created-tags-pager">';
      for (let i = 0; i < totalPages; i++) {
        const active = i === currentPage;
        html += `<button class="di-pie-tab di-created-tags-page-btn${active ? ' active' : ''}" data-page="${i}"${active ? ' aria-current="page"' : ''}>${i + 1}</button>`;
      }
      html += '</div>';
    }

    contentDiv.innerHTML = html;

    // Header click: same column → flip direction; other column → switch to it
    // at its default direction. Reset to page 1, re-sort, re-render (repaints
    // the active arrow). The whole header span (label + arrow) is the target.
    const applySort = (mode: SortMode) => {
      if (sortMode === mode) {
        sortDir = sortDir === 'desc' ? 'asc' : 'desc';
      } else {
        sortMode = mode;
        sortDir = SORT_DEFAULT_DIR[mode];
      }
      currentPage = 0;
      sortItems();
      renderTable();
    };
    contentDiv
      .querySelectorAll<HTMLElement>('.di-cts-th[data-sort]')
      .forEach(el => {
        const mode = el.dataset.sort as SortMode;
        el.onclick = () => applySort(mode);
        el.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            applySort(mode);
          }
        };
      });

    // Pagination click handlers
    contentDiv.querySelectorAll('[data-page]').forEach(btn => {
      (btn as HTMLElement).onclick = () => {
        currentPage = parseInt((btn as HTMLElement).dataset.page || '0');
        renderTable();
      };
    });
  };

  const loadData = async () => {
    const progressId = 'di-created-tags-progress';
    contentDiv.innerHTML = `
      <div class="di-created-tags-loading">
        <div class="di-spinner di-created-tags-spinner"></div>
        <span id="${progressId}">Loading…</span>
      </div>`;

    const progressEl = document.getElementById(progressId);
    const onProgress = (msg: string) => {
      if (progressEl) progressEl.textContent = msg;
    };

    try {
      items = await dataManager.getCreatedTags(targetUser, onProgress);
      if (items.length === 0) {
        contentDiv.innerHTML =
          '<div class="di-created-tags-message">No created tags found in NNTBot reports.</div>';
        return;
      }

      countSpan.textContent = ` · ${items.length.toLocaleString()}`;
      sortItems();
      renderTable();
    } catch (e) {
      log.debug('Created tags load failed', {error: e});
      contentDiv.replaceChildren(
        loadFailedView('the created tags', () => void loadData()),
      );
    }
  };

  // Initial state: load button
  contentDiv.innerHTML = `
    <div class="di-created-tags-load">
      <button id="di-load-created-tags" class="di-created-tags-load-btn" style="background:var(--di-card-bg, #f9f9f9);">Load Created Tags</button>
      <div class="di-created-tags-load-hint">Searches NNTBot tag reports for tags created by this user</div>
    </div>`;

  const loadBtn = contentDiv.querySelector(
    '#di-load-created-tags',
  ) as HTMLElement;
  if (loadBtn) {
    loadBtn.onmouseover = () => {
      loadBtn.style.background = 'var(--di-bg-tertiary, #f0f0f0)';
    };
    loadBtn.onmouseout = () => {
      loadBtn.style.background = 'var(--di-card-bg, #f9f9f9)';
    };
    loadBtn.onclick = () => loadData();
  }
}
