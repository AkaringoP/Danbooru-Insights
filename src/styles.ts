/**
 * Centralized CSS styles for Danbooru Insights to prevent duplicate injection
 * and improve performance by utilizing CSS classes and pseudo-classes.
 */
/**
 * Everything we draw, as selectors: the ids and classes of our elements
 * (the dashboards and their popovers, Grass, the hover card, the layout
 * editor, the toasts). The reduced-motion rule reaches them and their
 * descendants, pseudo-elements included.
 */
const MOTION_SCOPE = `:where([id^="danbooru-"], [id^="tag-analytics"], [id^="di-"],
    [id^="scatter-"], [class^="di-"], [class*=" di-"],
    [class^="danbooru-grass"], [class*=" danbooru-grass"],
    .tag-pie-tooltip)`;
const MOTION_SCOPE_RULE = [
  '',
  '::before',
  '::after',
  ' *',
  ' *::before',
  ' *::after',
]
  .map(tail => MOTION_SCOPE + tail)
  .join(',\n');

const GLOBAL_CSS = `
    /* -- Dark Mode: CSS Variables --
       Light values are provided as var() fallbacks in each rule.
       Dark overrides are scoped to OUR container elements only, NOT on
       body or :root, to avoid triggering a full-page style recalculation
       on Danbooru's large DOM (thousands of nodes). */
    [data-di-theme="dark"] {
      --di-status-error: #ff8a8b;
      /* Danbooru's tag categories, its dark steps. */
      --di-cat-general: #009be6;
      --di-cat-artist: #ff8a8b;
      --di-cat-copyright: #c797ff;
      --di-cat-character: #35c64a;
      --di-tag-trending: #ead084;
      /* Surface */
      --di-bg: #1a1a2e;
      --di-bg-secondary: #22223a;
      --di-bg-tertiary: #2a2a44;
      --di-bg-glass: rgba(26, 26, 46, 0.95);
      --di-window: #1e1e30;

      /* Text */
      --di-text: #e0e0e0;
      --di-text-secondary: #aaaaaa;
      --di-text-muted: #888888;
      --di-text-faint: #9192a7;
      --di-text-heading: #d0d0d0;

      /* Border */
      --di-border: #3a3a55;
      --di-border-light: #2e2e48;
      --di-border-input: #444466;

      /* Interactive */
      --di-link: #58a6ff;
      --di-btn-bg: #2a2a44;
      --di-btn-text: #cccccc;
      --di-btn-active-bg: #005ac3;
      --di-btn-active-text: #ffffff;
      --di-btn-hover-bg: #3a3a55;

      /* Card */
      --di-card-bg: #22223a;

      /* Chart */
      --di-chart-bg: #1a1a2e;
      --di-chart-grid: #2e2e48;
      --di-chart-axis: #cccccc;
      --di-chart-axis-secondary: #999999;
      --di-history-total: #f06292;
      /* A month's bar on hover or focus: lighter than the bar on dark. */
      --di-chart-bar-active: #4bb4ff;
      /* Artist names (Top Artists): Danbooru's artist tag colour, red-3 on
         dark (red-6 on light, the fallback at the use site). */
      --di-artist: #ff8a8b;

      /* Scrollbar */
      --di-scrollbar-thumb: #444466;
      --di-scrollbar-thumb-hover: #555588;

      /* Shadow */
      --di-shadow: rgba(0, 0, 0, 0.5);
      --di-shadow-light: rgba(0, 0, 0, 0.3);

      /* Overlay */
      --di-overlay-bg: rgba(0, 0, 0, 0.6);

      /* Ranking row fill (% bar behind each user row): white wash on
         dark, black wash on light. Light fallback lives at the use site. */
      --di-ranking-row-fill: rgba(255, 255, 255, 0.09);

      /* Spinner */
      --di-spinner-track: #2a2a44;
      --di-spinner-accent: #58a6ff;

      /* Table */
      --di-table-row-hover: #2a2a44;
      --di-table-border: #2e2e48;

      /* Hover (fade) */
      --di-fade-end: rgba(26, 26, 46, 0.95);

      /* Input */
      --di-input-bg: #2a2a44;
    }

    /* -- Light values that differ from the fallbacks --
       Inside our own themed containers (the dashboards, their popovers, the
       hover card and the layout editor) the light theme takes Danbooru's
       palette steps that reach WCAG AA's 4.5:1 on white: blue-6 for links
       and accents, a grey of 4.6:1 for muted text. The var() fallbacks stay
       for what sits on Danbooru's own page (Grass, the status lines), whose
       theme may be dark. */
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #scatter-popover-ui, #danbooru-grass-sync-settings,
        #tag-analytics-settings-popover, #di-post-hover-card,
        #di-layout-editor, .di-preview-popover,
        #di-tag-rank-card):not([data-di-theme="dark"]) {
      --di-link: #005ac3;
      --di-accent: #005ac3;
      --di-text-muted: #757575;
      --di-text-faint: #757575;
      --di-level-admin: #c00004;
      --di-level-moderator: #006e19;
      --di-level-platinum: #686980;
      --di-level-gold: #8d4f00;
      --di-level-member: #005ac3;
    }

    /* The status lines' colours on Danbooru's page: synced green (green-6 on
       the light themes, green-4, Danbooru's dark success colour, on the
       dark), uploads still to sync orange (orange-6 / orange-3), a run under way blue (blue-6 / blue-3) and a failure red
       (red-6 / red-3). The light ones are the fallbacks where they are used.
       The mark is set by markPageTheme (ui/theme-palette.ts). */
    body[data-di-page-theme="dark"]
        :is(#danbooru-grass-modal-header-status, #tag-analytics-status) {
      --di-status-ok: #00ab2c;
      --di-status-due: #fd9200;
      --di-status-busy: #8caaff;
      --di-status-error: #ff8a8b;
    }

    /* -- Animations & Base -- */
    @keyframes di-slide-in-out-a {
        0%, 28% { transform: translateX(0); opacity: 1; }
        33% { transform: translateX(-20px); opacity: 0; }
        35%, 95% { transform: translateX(20px); opacity: 0; }
        100% { transform: translateX(0); opacity: 1; }
    }
    @keyframes di-slide-in-out-b {
        0%, 28% { transform: translateX(20px); opacity: 0; }
        33%, 61% { transform: translateX(0); opacity: 1; }
        66% { transform: translateX(-20px); opacity: 0; }
        68%, 100% { transform: translateX(20px); opacity: 0; }
    }
    @keyframes di-slide-in-out-c {
        0%, 61% { transform: translateX(20px); opacity: 0; }
        66%, 95% { transform: translateX(0); opacity: 1; }
        100% { transform: translateX(-20px); opacity: 0; }
    }

    /* As wide as its words wherever it stands: near the window's edge an
       absolute box wraps them, and would be measured narrower than it is
       drawn (graph-renderer.ts, updateGrassTooltip). */
    #danbooru-grass-tooltip {
      width: max-content;
    }

    /* -- UserAnalyticsApp Modal & Button -- */
    #danbooru-grass-modal-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      height: 100dvh;
      /* Opaque backdrop: the underlying Danbooru profile page must not
         show through. Theme-aware fallback: dark variant uses the dashboard
         background, light variant gets a solid white. */
      background: var(--di-overlay-bg, var(--di-bg, #1a1a2e));
      z-index: 10000;
      display: none;
      justify-content: center;
      align-items: center;
      opacity: 0;
      transition: opacity 0.2s ease;
    }
    #danbooru-grass-modal-overlay.visible {
      display: flex;
      opacity: 1;
    }
    /* TagAnalytics modal uses dvh for mobile URL bar handling */
    #tag-analytics-modal {
      height: 100vh !important;
      height: 100dvh !important;
    }
    #danbooru-grass-modal-window {
      width: 80%;
      max-width: 1000px;
      /* 100% height fills the overlay flex container fully: a gap
         would let the underlying page show above and below the modal on
         desktop. */
      height: 100%;
      background: var(--di-bg-glass, rgba(255, 255, 255, 0.9));
      border-radius: 12px;
      box-shadow: 0 10px 30px var(--di-shadow, rgba(0, 0, 0, 0.2));
      display: flex;
      flex-direction: column;
      position: relative;
      color: var(--di-text, #333333);
      font-family: -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
    }
    /* A <button>: the id outranks Danbooru's button rules (background,
       border, padding, the hover shadow) in every state. */
    button#danbooru-grass-modal-close {
      position: absolute;
      top: 15px;
      right: 20px;
      font-size: 24px;
      cursor: pointer;
      color: var(--di-text-secondary, #666666);
      z-index: 10;
      line-height: 1;
      font-family: inherit;
      background: none;
      border: 0;
      border-radius: 0;
      box-shadow: none;
      padding: 0;
      margin: 0;
    }
    /* The dialog takes the focus when it opens (ui/modal.ts); it is not a
       control, so no ring. */
    #danbooru-grass-modal-window:focus,
    #tag-analytics-window:focus {
      outline: none;
    }
    #danbooru-grass-modal-close:hover {
      color: var(--di-text, #333333);
    }
    #danbooru-grass-modal-content {
      padding: 40px;
      overflow-y: auto;
      flex: 1;
    }
    /* User dashboard shell (apps/user-analytics-app.ts): header, empty,
       resume-sync and quick-sync views, the stale-data bubble, the sync
       settings popover. What stays inline there: display on
       #analytics-header-controls and #analytics-main-progress (shown by
       JS), the progress bars' width and background (written while syncing),
       and the start button's background-color / color / cursor /
       box-shadow (Danbooru's button hover and disabled rules, and the JS
       that disables it). The start button names its element
       (button.di-…): Danbooru's :focus-visible (0,1,0) sets border-color
       and would beat a bare class. The number inputs name theirs
       for the same reason. */
    .di-dash-placeholder-title {
        margin-top: 0;
        color: var(--di-text, #333333);
    }
    .di-dash-placeholder-text {
        color: var(--di-text-secondary, #666666);
    }
    .di-dash-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 25px;
    }
    .di-dash-zero-header {
        margin-bottom: 25px;
    }
    /* A heading sets its own size: Danbooru's h2 is 16px, its h3 14px. */
    .di-dash-title {
        margin-top: 0;
        font-size: var(--text-xl, 21px);
        color: var(--di-text, #333333);
        margin-bottom: 4px;
    }
    .di-dash-subtitle {
        color: var(--di-text-secondary, #666666);
        margin: 0;
    }
    .di-dash-backfill {
        margin: 4px 0 0;
        font-size: var(--text-xs, 11px);
        color: var(--di-text-secondary, #666666);
    }
    .di-dash-header-controls {
        align-items: center;
    }
    .di-dash-nsfw-label {
        display: flex;
        align-items: center;
        margin-right: 15px;
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #666666);
        cursor: pointer;
        user-select: none;
    }
    input.di-dash-nsfw-checkbox {
        margin-right: 6px;
    }
    /* 🔄, ⚙ and 🗑 of the two dashboards' headers. The second selector
       outranks Danbooru's button:not(:disabled):hover. */
    button.di-dash-btn,
    button.di-dash-btn:not(:disabled):hover {
        border: 1px solid var(--di-border-input, #cccccc);
        border-radius: 6px;
        padding: 5px 8px;
        background: none;
        box-shadow: none;
        cursor: pointer;
        font-size: var(--text-md, 14px);
        line-height: 1.2;
        transition: background 0.2s;
    }
    button.di-dash-btn:not(:disabled):hover {
        background: var(--di-btn-hover-bg, #dddddd);
    }
    button.di-dash-btn:disabled {
        opacity: 0.5;
        cursor: default;
    }
    /* The status line while a pinned preview loads (ui/status-note.ts). */
    .di-status-row {
        display: flex;
        align-items: center;
    }
    .di-status-head,
    .di-status-note-head {
        font-weight: bold;
    }
    .di-status-note-sub {
        font-weight: normal;
    }
    /* A running sync has the line to itself. */
    .di-status-running .di-status-btn {
        display: none;
    }
    /* The status line's ⚙, 🧩 and 📋. */
    .di-status-btn {
        margin-left: 6px;
        font-size: 12px;
        cursor: pointer;
    }
    /* The status line's 🧩 (beside ⚙ on the profile): the
       layout editor's button. A span, as the gear is, so Danbooru's button
       rules do not reach it. */
    .di-status-layout-btn {
        position: relative;
    }
    .di-status-layout-dot {
        position: absolute;
        top: -2px;
        right: -4px;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #d73a49;
    }
    .di-dash-stale-bubble {
        position: absolute;
        top: -45px;
        right: 0px;
        background: #c00004;
        color: #ffffff;
        padding: 8px 12px;
        border-radius: 6px;
        font-size: var(--text-sm, 12px);
        z-index: 10001;
        white-space: nowrap;
        box-shadow: 0 2px 8px var(--di-shadow, rgba(0, 0, 0, 0.2));
    }
    .di-dash-stale-arrow {
        position: absolute;
        bottom: -6px;
        right: 12px;
        width: 0;
        height: 0;
        border-left: 6px solid transparent;
        border-right: 6px solid transparent;
        border-top: 6px solid #c00004;
    }
    .di-dash-empty {
        text-align: center;
        padding: 60px 20px;
        color: var(--di-text-secondary, #666666);
    }
    /* A heading sets its own colour: Danbooru's h1…h6 rule puts
       --header-color on the element, the page theme's, which need not be
       the dashboard's (a dark dashboard on a light Danbooru). */
    .di-dash-view-title {
        margin-top: 0;
        font-size: var(--text-lg, 16px);
        color: var(--di-text, #333);
    }
    .di-dash-resume {
        text-align: center;
        padding: 40px 20px;
        color: var(--di-text-secondary, #666666);
    }
    /* Danbooru gives buttons a display of its own, which would show one
       that is hidden. */
    .di-dash-resume [hidden] {
        display: none;
    }
    .di-dash-resume-note {
        font-size: var(--text-sm, 12px);
        color: var(--di-text-muted, #888888);
        margin-bottom: 30px;
    }
    button.di-dash-start-btn {
        border: none;
        background-color: var(--di-link, #007bff);
        color: white;
        cursor: pointer;
        box-shadow: 0 1px 3px var(--di-shadow-light, rgba(0,0,0,0.1));
        padding: 10px 20px;
        font-size: var(--text-lg, 16px);
        font-weight: 600;
        border-radius: 6px;
        transition: background 0.2s;
    }
    .di-dash-progress {
        margin-top: 25px;
        max-width: 400px;
        margin-left: auto;
        margin-right: auto;
    }
    .di-dash-progress-row {
        display: flex;
        justify-content: space-between;
        font-size: var(--text-sm, 12px);
        margin-bottom: 5px;
        color: var(--di-text-secondary, #666666);
    }
    .di-dash-main-track {
        width: 100%;
        height: 8px;
        background: var(--di-border-light, #eeeeee);
        border-radius: 4px;
        overflow: hidden;
    }
    .di-dash-main-bar {
        height: 100%;
        background: #2da44e;
        transition: width 0.2s, background 0.3s;
    }
    /* Amber while a 429 has the requests paused: waiting, not failing. */
    .di-dash-main-bar--waiting {
        background: #e8950c;
    }
    .di-dash-progress-count {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-secondary, #666666);
        margin-top: 5px;
        text-align: right;
    }
    .di-dash-center-view {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 100px 0;
        color: var(--di-text-secondary, #666666);
    }
    .di-dash-center-label {
        font-size: var(--text-lg, 16px);
        font-weight: 600;
        margin-top: 20px;
    }
    .di-dash-center-detail {
        font-size: var(--text-sm, 12px);
        color: var(--di-text-muted, #888888);
        margin-top: 10px;
    }
    .di-dash-center-detail--tall {
        min-height: 1.2em;
    }
    .di-dash-quick-track {
        width: 300px;
        height: 8px;
        background: var(--di-border-light, #eeeeee);
        border-radius: 4px;
        overflow: hidden;
        margin-top: 15px;
    }
    .di-dash-quick-bar {
        height: 100%;
        background: #2da44e;
        transition: width 0.2s;
    }
    /* The profile's 📊 and status line. Danbooru Profile Customizer moves
       them out of the h1 and enlarges them with an inline transform, which
       takes no room, so they lay over the card below. They keep the size
       and the font they have in the h1; !important, since the transform is
       an inline style of that script's. */
    .di-profile-status {
      transform: none !important;
      font-family: var(--header-font, inherit);
    }
    .di-analytics-entry-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-left: 10px;
      vertical-align: middle;
      cursor: pointer;
      background: transparent;
      border: none;
      padding: 4px;
      border-radius: 50%;
      transition: background 0.2s;
      font-size: 1.2em;
    }
    .di-analytics-entry-btn:hover {
      background: rgba(128,128,128,0.2);
    }
    /* Waiting for the contribution graph to load. */
    .di-analytics-entry-btn.di-grass-locked {
      opacity: 0.4;
      cursor: progress;
    }

    /* -- User History timeline: discoverability for scrollable overflow --
       Two-layer approach:
       1. Slim always-visible scrollbar (works on Chrome/Firefox where custom
          ::-webkit-scrollbar disables overlay auto-hide).
       2. Bottom fade gradient (reliable fallback for Safari/macOS where
          overlay scrollbars auto-hide regardless of custom styles).
       The fade is only shown when the has-overflow class is set via JS after
       measuring scrollHeight, so it doesn't clutter the UI when there's
       nothing to scroll. */
    /* Standard scrollbar-width/-color only where ::-webkit-scrollbar is not
       supported (Firefox). Chrome 121+ honours the standard properties when
       present and then *ignores* ::-webkit-scrollbar, falling back to macOS
       overlay scrollbars that stay hidden until you scroll. Safari/Chrome
       keep the always-visible custom bar below. */
    @supports not selector(::-webkit-scrollbar) {
      .di-user-history-timeline {
        scrollbar-width: thin;
        scrollbar-color: var(--di-scrollbar-thumb, #cccccc) transparent;
      }
    }
    .di-user-history-timeline::-webkit-scrollbar {
      width: 8px;
    }
    /* A faint rail so the scroll affordance reads even before hovering. */
    .di-user-history-timeline::-webkit-scrollbar-track {
      background: var(--di-border-light, #eeeeee);
      border-radius: 4px;
    }
    .di-user-history-timeline::-webkit-scrollbar-thumb {
      background: var(--di-scrollbar-thumb, #cccccc);
      border-radius: 4px;
    }
    .di-user-history-timeline:hover::-webkit-scrollbar-thumb {
      background: var(--di-scrollbar-thumb-hover, #999999);
    }
    .di-user-history-wrap {
      position: relative;
    }
    .di-user-history-wrap.has-overflow::after {
      content: '';
      position: absolute;
      left: 14px;
      right: 8px;
      bottom: 0;
      height: 14px;
      background: linear-gradient(to bottom, transparent 0%, var(--di-fade-end, rgba(255, 255, 255, 0.95)) 100%);
      pointer-events: none;
    }
    .di-user-history-wrap.has-overflow.scrolled-to-bottom::after {
      opacity: 0;
      transition: opacity 0.15s ease;
    }

    /* -- Spinner -- */
    .di-spinner {
        width: 50px;
        height: 50px;
        border: 5px solid var(--di-spinner-track, #f3f3f3);
        border-top: 5px solid var(--di-spinner-accent, #0969da);
        border-radius: 50%;
        animation: di-spin 1s linear infinite;
    }
    @keyframes di-spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }

    /* -- Animated Summary Card -- */
    .di-upload-card-pane {
        animation-duration: 15s;
        animation-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
        animation-iteration-count: infinite;
    }
    .di-upload-card-pane--a { animation-name: di-slide-in-out-a; }
    .di-upload-card-pane--b { animation-name: di-slide-in-out-b; }
    .di-upload-card-pane--c { animation-name: di-slide-in-out-c; }
    #danbooru-insights-upload-card.paused .di-upload-card-pane {
        animation-play-state: paused;
    }
    /* -- "At a glance" (profile-summary-view.ts): dashboard card + popover -- */
    .di-ps-card {
        display: flex;
        align-items: flex-start;
    }
    .di-ps-body {
        flex: 1;
        min-width: 0;
    }
    .di-preview-summary {
        margin-bottom: 12px;
    }
    /* The popover's base is 11px; the sentences need to read as body
       text, not a caption. */
    .di-preview-summary .di-ps-text {
        font-size: 11.5px;
        line-height: 1.45;
    }
    /* The label, and at its right the menu of how much the card says. */
    .di-ps-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    /* On the dashboard the label stands off its sentences, as the labels
       of the cards beside it. */
    .di-ps-card .di-ps-head {
        margin-bottom: 6px;
    }
    /* The arrow that opens the list of lengths. Taller than the label
       beside it: the margins keep the head, and so every widget below,
       where it was without it. */
    .di-ps-detail {
        position: relative;
        margin: -5px -4px -4px 0;
    }
    button.di-ps-detail-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: var(--di-link, #007bff);
        cursor: pointer;
    }
    /* Over Danbooru's button:not(:disabled):hover (0,2,1). */
    .di-ps-detail button.di-ps-detail-btn:hover,
    .di-ps-detail button.di-ps-detail-btn:active,
    .di-ps-detail button.di-ps-detail-btn[aria-expanded="true"] {
        background: var(--di-bg-tertiary, #f0f0f0);
        box-shadow: none;
    }
    .di-ps-detail-arrow {
        fill: none;
        stroke: currentColor;
        stroke-width: 1.6;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
    .di-ps-detail-menu {
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 3;
        display: flex;
        flex-direction: column;
        min-width: 120px;
        margin-top: 2px;
        padding: 4px 0;
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 4px;
        background: var(--di-bg-secondary, #f8f8f8);
        box-shadow: 0 4px 12px var(--di-shadow, rgba(0, 0, 0, 0.15));
    }
    .di-ps-detail-menu[hidden] {
        display: none;
    }
    button.di-ps-detail-item {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 14px 6px 10px;
        border: none;
        border-radius: 0;
        background: transparent;
        color: var(--di-link, #007bff);
        font-size: var(--text-sm, 12px);
        text-align: left;
        white-space: nowrap;
        cursor: pointer;
    }
    /* The level chosen has a tick; the others keep its room. */
    button.di-ps-detail-item::before {
        content: "✓";
        width: 12px;
        visibility: hidden;
    }
    button.di-ps-detail-item[aria-checked="true"]::before {
        visibility: visible;
    }
    button.di-ps-detail-item[aria-checked="true"] {
        font-weight: 600;
    }
    .di-ps-detail button.di-ps-detail-item:hover,
    .di-ps-detail button.di-ps-detail-item:active,
    .di-ps-detail button.di-ps-detail-item:focus-visible {
        background: var(--di-bg-tertiary, #f0f0f0);
        box-shadow: none;
    }
    .di-ps-label {
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #666);
        text-transform: uppercase;
        letter-spacing: 0.5px;
    }
    /* Never clamped: the full text must be readable without hovering
       (a tooltip is undiscoverable and absent on touch). The card grows to
       the tallest pane instead. */
    .di-ps-text {
        font-size: var(--text-sm, 12px);
        line-height: 1.4;
        color: var(--di-text, #333);
    }
    .di-ps-link,
    .di-ps-flag {
        text-decoration: none;
        font-weight: 600;
    }
    .di-ps-link { color: var(--di-link, #007bff); }
    /* Tag links in Danbooru's category colours (same values as the
       dashboard's pie/legend: copyright purple, character green). */
    .di-ps-tag--copyright { color: #a800aa; }
    .di-ps-tag--character { color: #00ab2c; }
    [data-di-theme="dark"] .di-ps-tag--copyright { color: #c797ff; }
    [data-di-theme="dark"] .di-ps-tag--character { color: #35c64a; }
    /* Tone colours for both plain parts and flag links. Within each theme
       the four share one relative luminance (light ≈0.15 / 5.2:1 on white,
       dark ≈0.47 / 8.5:1 on the dark bg): text sitting side by side reads
       as the same weight and size only when its brightness matches: a
       dimmer colour looks thinner and smaller next to a brighter one. */
    .di-ps-tone--good { color: #1a7f37; font-weight: 600; }
    .di-ps-tone--info { color: #0969da; }
    .di-ps-tone--warn { color: #976100; font-weight: 600; }
    .di-ps-tone--bad { color: #cf222e; font-weight: 600; }
    [data-di-theme="dark"] .di-ps-tone--good { color: #68cc76; }
    [data-di-theme="dark"] .di-ps-tone--info { color: #7ebbff; }
    [data-di-theme="dark"] .di-ps-tone--warn { color: #edaa11; }
    [data-di-theme="dark"] .di-ps-tone--bad { color: #ff9c95; }
    .di-ps-link:hover,
    .di-ps-flag:hover { text-decoration: underline; }
    /* At a glance's tag card (ui/tag-rank-card.ts): the tag's
       uploader ranking, at viewport coordinates over the summary. */
    .di-trc-card {
        position: fixed;
        z-index: 2147483647;
        width: 300px;
        max-width: calc(100vw - 16px);
        box-sizing: border-box;
        padding: 10px 12px;
        background: var(--di-bg, #fff);
        color: var(--di-text, #333);
        border: 1px solid var(--di-border, #e1e4e8);
        border-radius: 8px;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
        font-family: -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
        font-size: var(--text-xs, 11px);
        line-height: 1.4;
        text-align: left;
    }
    .di-trc-card-title {
        font-size: var(--text-sm, 12px);
        font-weight: 600;
        color: var(--di-text-heading, #24292e);
        margin-bottom: 2px;
    }
    .di-trc-card-share { margin-bottom: 8px; }
    .di-trc-card-head {
        color: var(--di-text-muted, #666);
        margin-bottom: 4px;
    }
    .di-trc-card-note { color: var(--di-text-muted, #666); }
    .di-trc-rows {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) 72px auto;
        column-gap: 6px;
        row-gap: 2px;
        align-items: center;
    }
    .di-trc-row { display: contents; }
    .di-trc-row--me > * {
        font-weight: 600;
        color: var(--di-link, #007bff);
    }
    .di-trc-pos {
        text-align: right;
        color: var(--di-text-muted, #666);
        font-variant-numeric: tabular-nums;
    }
    .di-trc-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .di-trc-bar {
        height: 8px;
        border-radius: 2px;
        background: var(--di-bg-tertiary, #eef1f4);
        overflow: hidden;
    }
    .di-trc-bar-fill {
        display: block;
        height: 100%;
        min-width: 2px;
        background: var(--di-text-faint, #999);
        forced-color-adjust: none;
    }
    .di-trc-row--me .di-trc-bar-fill { background: var(--di-link, #007bff); }
    .di-trc-posts {
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
    .di-trc-gap {
        grid-column: 1 / -1;
        text-align: center;
        color: var(--di-text-muted, #666);
        line-height: 1;
    }
    .di-play-pause-btn {
        position: absolute;
        top: 10px;
        right: 10px;
        background: none;
        border: none;
        cursor: pointer;
        /* Explicit colour: the SVG strokes currentColor, and a bare <button>
           inherits the UA's black buttontext, invisible on dark themes. */
        color: var(--di-text-secondary, #666666);
        opacity: 0.7;
        transition: opacity 0.2s;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 4px;
        border-radius: 4px;
    }
    .di-play-pause-btn:hover {
        opacity: 1;
        background-color: var(--di-bg-tertiary, #f0f0f0);
    }

    /* -- Pie Chart Tabs -- */
    .di-pie-tab {
        background: var(--di-btn-bg, #eeeeee);
        color: var(--di-btn-text, #555555);
        border: none;
        padding: 2px 10px;
        border-radius: 12px;
        font-size: 11px;
        cursor: pointer;
        transition: all 0.2s;
    }
    .di-pie-tab:hover { background: var(--di-btn-hover-bg, #dddddd); }
    .di-pie-tab.active, button.di-pie-tab.active:not(:disabled):hover { background: var(--di-btn-active-bg, #005ac3); color: var(--di-btn-active-text, #ffffff); box-shadow: 0 1px 3px var(--di-shadow, rgba(0, 0, 0, 0.2)); }
    .di-pie-tab:not(.active):hover { background: var(--di-btn-hover-bg, #dddddd); }
    /* "Refreshing counts" pill on the pie header: signals the current tab's
       per-tag counts are being revalidated in the background so a briefly
       stale cached value isn't mistaken for final. Toggled via .is-active.

       Overlaid (absolute, right-centred in the tab header) rather than laid
       out: as a flex sibling its appearance narrowed the tab column, so every
       toggle re-wrapped the tab rows and the whole header jumped. Out of the
       flow, the tabs keep one arrangement whether it is showing or not. The
       trade-off is that on narrow widths it can sit over a tab's right edge:
       it is opaque enough to stay readable, transient, and pointer-events:none
       so the tab underneath still takes the click. */
    .di-pie-updating-badge {
        display: none;
        position: absolute;
        right: 0;
        top: 50%;
        transform: translateY(-50%);
        align-items: center;
        gap: 5px;
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #888);
        background: var(--di-bg-tertiary, #f0f0f0);
        border-radius: 10px;
        padding: 2px 8px;
        white-space: nowrap;
        pointer-events: none;
    }
    .di-pie-updating-badge.is-active { display: inline-flex; }
    .di-pie-updating-badge .di-pie-updating-spin {
        display: inline-block;
        animation: di-spin 0.9s linear infinite;
    }

    /* Pie widget (apps/user-widgets/pie-render.ts). Properties that code writes
       later (tab colours, transforms, opacity, the pie content's flex
       alignment, the snapshot's opacity) stay inline. */
    .di-pie-frame {
        width: 100%;
        display: flex;
        flex-direction: column;
    }
    .di-pie-header {
        position: relative;
        display: flex;
        align-items: center;
        margin-bottom: 10px;
        width: 100%;
    }
    .di-pie-tabs {
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-width: 100%;
    }
    .di-pie-tabs-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    /* Six written-out names to a row of the half-width card. */
    @media (pointer: fine) {
        .di-pie-tabs-row button.di-pie-tab { padding: 2px 8px; }
    }
    /* A row wraps in a narrow card, but a date never at its hyphens. */
    .di-timeline-row .di-card-muted { white-space: nowrap; }
    .di-pie-content {
        flex: 1;
        min-height: 160px;
    }
    .di-pie-message {
        color: var(--di-text-muted, #888);
        padding: 30px;
        text-align: center;
    }
    .di-pie-message-progress {
        margin-top: 6px;
        font-size: var(--text-sm, 12px);
    }
    .di-pie-loading {
        color: var(--di-chart-axis-secondary, #666);
    }
    /* The disc is 140px of the 220px drawing: a little of the blank over
       and under it goes to the card's label. */
    .di-pie-chart {
        margin: -10px 0;
        cursor: pointer;
    }
    .di-pie-chart--3d {
        transform-style: preserve-3d;
    }
    .di-pie-shadow {
        position: absolute;
        top: 50%;
        left: 50%;
        width: 140px;
        height: 140px;
        border-radius: 50%;
        background: var(--di-shadow, rgba(0,0,0,0.2));
        filter: blur(5px);
        transition: opacity 0.15s ease-out;
    }
    .di-pie-svg {
        overflow: visible;
    }
    .di-pie-slice {
        cursor: pointer;
        stroke-width: 1px;
    }
    .di-pie-legend {
        display: flex;
        flex-direction: column;
        min-width: 150px;
        margin-left: 20px;
        /* The drawing's height: ten slices and Others fit in it (the rows'
           line height is set for that), so the legend neither scrolls nor
           makes the card taller than the pie needs. */
        max-height: 220px;
        overflow-y: auto;
        padding-right: 5px;
    }
    .di-pie-legend-row {
        display: flex;
        align-items: center;
        font-size: var(--text-sm, 12px);
        line-height: 16px;
        margin-bottom: 2px;
    }
    /* One row's own chart is shown: it is the row the chart is of. */
    .di-pie-legend:has(.di-pie-legend-row--shown)
      .di-pie-legend-row:not(.di-pie-legend-row--shown) {
        opacity: 0.35;
    }
    .di-pie-legend-swatch {
        width: 12px;
        height: 12px;
        border-radius: 2px;
        margin-right: 8px;
        border: 1px solid var(--di-shadow-light, rgba(0,0,0,0.1));
        flex-shrink: 0;
    }
    /* As wide as the longest name of the list, up to a cap that keeps the
       legend beside the pie. In a narrow card the names give way, not the
       shares after them. */
    .di-pie-legend-name {
        color: var(--di-text-secondary, #666);
        min-width: 60px;
        max-width: 170px;
        margin-right: 10px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    a.di-pie-legend-link,
    a.di-pie-legend-link:link,
    a.di-pie-legend-link:visited,
    a.di-pie-legend-link:hover,
    a.di-pie-legend-link:active {
        color: var(--di-text-secondary, #666);
        min-width: 60px;
        max-width: 170px;
        margin-right: 10px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        text-decoration: none;
    }
    .di-pie-legend-count {
        font-weight: bold;
        color: var(--di-text, #333);
        margin-left: auto;
    }
    /* A slice that closes as the tab changes takes no pointer. */
    .di-pie-slice--leaving {
        pointer-events: none;
    }
    /* The chart's copy only holds the legend's copy in place. */
    .di-pie-snapshot-chart {
        visibility: hidden;
    }
    .di-pie-snapshot {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        transform-style: preserve-3d;
        pointer-events: none;
        opacity: 1;
        /* The time is TRANSITION_MS of runTabCrossfade (pie-sweep.ts). */
        transition: opacity 350ms ease;
    }
    .di-pie-snapshot--out {
        opacity: 0;
    }
    /* The legend's copy is placed against the content it covers. */
    .di-pie-content--fading {
        position: relative;
    }
    .di-pie-tooltip {
        background: rgba(30, 30, 30, 0.95);
        color: #fff;
        padding: 8px 12px;
        border-radius: 6px;
        font-size: var(--text-sm, 12px);
    }
    .di-pie-tip-row {
        display: flex;
        gap: 12px;
        align-items: start;
    }
    .di-pie-tip-thumb {
        width: 80px;
        height: 80px;
        border-radius: 4px;
        overflow: hidden;
        background: #333;
        flex-shrink: 0;
        box-shadow: 0 2px 4px rgba(0,0,0,0.3);
    }
    .di-pie-tip-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    .di-pie-tip-text--narrow {
        max-width: 180px;
    }
    .di-pie-tip-label {
        font-weight: bold;
        margin-bottom: 4px;
        font-size: var(--text-md, 14px);
        color: #fff;
    }
    /* The slice's colour beside its name, not on it: most are too dark for
       text on the tooltip. The ring keeps the darkest apart from it. */
    .di-pie-tip-swatch {
        display: inline-block;
        width: 10px;
        height: 10px;
        margin-right: 6px;
        border-radius: 2px;
        box-shadow: 0 0 0 1px rgba(255,255,255,0.4);
        forced-color-adjust: none;
    }
    .di-pie-tip-label--wrap {
        word-wrap: break-word;
    }
    .di-pie-tip-line {
        font-size: var(--text-xs, 11px);
        color: #ccc;
    }
    .di-pie-tip-value {
        color: #fff;
    }

    /* -- User Rankings (Tag Analytics) -- */
    .di-ranking-username:hover { font-weight: bold; }
    /* A name of a ranking row: all the row but the count, cut only when it
       is longer than that. */
    .di-ranking-name {
        flex: 1;
        min-width: 0;
        margin-right: 8px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .user-admin { color: var(--di-level-admin, #ed2426); } .user-admin:hover { color: #ff5a5b; }
    .user-moderator { color: var(--di-level-moderator, #00ab2c); } .user-moderator:hover { color: #35c64a; }
    .user-builder { color: #a800aa; } .user-builder:hover { color: #d700d9; }
    .user-platinum { color: var(--di-level-platinum, #777892); } .user-platinum:hover { color: #9192a7; }
    .user-gold { color: var(--di-level-gold, #fd9200); } .user-gold:hover { color: #ffc5a5; }
    .user-member { color: var(--di-level-member, #0075f8); } .user-member:hover { color: #5091fa; }
    .user-janitor { color: var(--di-text, #333333); } .user-janitor:hover { color: var(--di-text-secondary, #666666); }
    /* Danbooru's dark-theme level colours (040_colors.scss, dark-theme). */
    [data-di-theme="dark"] .user-admin { color: #ff8a8b; } [data-di-theme="dark"] .user-admin:hover { color: #ffc3c3; }
    [data-di-theme="dark"] .user-moderator { color: #35c64a; } [data-di-theme="dark"] .user-moderator:hover { color: #93e49a; }
    [data-di-theme="dark"] .user-builder { color: #c797ff; } [data-di-theme="dark"] .user-builder:hover { color: #ddc9fb; }
    [data-di-theme="dark"] .user-platinum { color: #ababbc; } [data-di-theme="dark"] .user-platinum:hover { color: #d1d1da; }
    [data-di-theme="dark"] .user-gold { color: #ead084; } [data-di-theme="dark"] .user-gold:hover { color: #f7e7c3; }
    [data-di-theme="dark"] .user-member { color: #009be6; } [data-di-theme="dark"] .user-member:hover { color: #4bb4ff; }

    /* A link in a level's colour. Danbooru's a.user-gold (0,1,1) outranks
       the class alone, and its colour follows the page's theme, not the
       dashboard's: a Gold name read 2.3:1 on the light dashboard. Named
       inside our containers only: a bare a.user-gold would recolour
       Danbooru's own names. The id also outranks Danbooru's :hover colour,
       so a link keeps its colour under the mouse. */
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #di-tag-rank-card):not([data-di-theme="dark"]) a.user-admin { color: var(--di-level-admin, #c00004); }
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #di-tag-rank-card):not([data-di-theme="dark"]) a.user-moderator { color: var(--di-level-moderator, #006e19); }
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #di-tag-rank-card):not([data-di-theme="dark"]) a.user-builder { color: #a800aa; }
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #di-tag-rank-card):not([data-di-theme="dark"]) a.user-platinum { color: var(--di-level-platinum, #686980); }
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #di-tag-rank-card):not([data-di-theme="dark"]) a.user-gold { color: var(--di-level-gold, #8d4f00); }
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal,
        #di-tag-rank-card):not([data-di-theme="dark"]) a.user-member { color: var(--di-level-member, #005ac3); }

    /* -- Hover Utilities -- */
    .di-hover-translate-up { transition: transform 0.2s; }

    .di-hover-scale { transition: transform 0.2s; }

    .di-hover-underline { text-decoration: none; }

    .di-hover-text-primary { transition: color 0.2s; }

    /* -- Layout Utilities -- */
    /* The look of every card of both dashboards; a widget of the user
       dashboard that is its own card has .di-widget-card, one with a title
       over it has its own frame. */
    .di-card,
    .di-card-sm,
    .di-widget-card,
    .di-ps-card,
    .di-created-tags-card,
    .di-scatter-box,
    .di-sig-frame,
    .di-tag-cloud-card,
    .di-taste-frame,
    .di-utype-frame,
    .di-distribution-card,
    #history-chart-monthly.di-history {
        background: var(--di-bg, #ffffff);
        border: 1px solid var(--di-border-light, #eeeeee);
        border-radius: 8px;
        box-sizing: border-box;
        padding: 15px;
    }
    .di-flex-col-between { display: flex; flex-direction: column; justify-content: space-between; }

    /* -- Tag Cloud Widget -- */
    .di-tag-cloud-word {
        cursor: pointer;
        transition: opacity 0.2s, font-size 0.15s ease;
    }
    .di-tag-cloud-container {
        display: flex;
        justify-content: center;
        align-items: center;
        min-height: 200px;
    }

    /* The two titles of a widget, on both dashboards. Over a full-width one's
       card: its name, a thin line, its tabs at the right (sectionHead in
       ui/dom.ts). In a card of half the width or less: grey capitals. */
    .di-section-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 6px 10px;
        margin-bottom: 15px;
        padding-bottom: 10px;
        border-bottom: 1px solid var(--di-border-light, #eee);
        color: var(--di-chart-axis, #333);
    }
    .di-section-title {
        margin: 0;
        font-size: var(--text-lg, 16px);
        color: var(--di-chart-axis, #333);
    }
    /* Not the muted grey: on the window that is under 4.5:1. */
    .di-section-count {
        font-size: var(--text-sm, 12px);
        font-weight: normal;
        color: var(--di-text-secondary, #666);
    }
    /* On the window, not on a card: the plain tab's grey is the window's. */
    .di-section-head button.di-pie-tab:not(.active):not(:hover),
    .di-section-head button.rank-tab[aria-pressed="false"]:not(:hover) {
        background: var(--di-bg, #fff);
        box-shadow: inset 0 0 0 1px var(--di-border-input, #ddd);
    }
    .di-card-label {
        margin: 0 0 6px;
        font-size: var(--text-sm, 12px);
        font-weight: normal;
        color: var(--di-text-secondary, #666);
        text-transform: uppercase;
        letter-spacing: 0.5px;
    }

    /* Tag Cloud (ui/tag-cloud-widget.ts). */
    .di-tag-cloud-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
    }
    .di-tag-cloud-stage {
        position: relative;
    }
    .di-tag-cloud-layer {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
    }
    .di-tag-cloud-layer--loading {
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .di-tag-cloud-svg {
        overflow: hidden;
    }
    .di-tag-cloud-glyph {
        font-family: sans-serif;
        pointer-events: all;
        paint-order: stroke;
        stroke: transparent;
        stroke-width: 0px;
    }
    .di-tag-cloud-glyph--touch {
        stroke-width: 8px;
    }
    .di-tag-cloud-mobile-tooltip {
        background: rgba(30,30,30,0.95);
        color: #fff;
        padding: 8px 12px;
        border-radius: 6px;
        font-size: var(--text-sm, 12px);
        transition: opacity 0.15s;
        white-space: nowrap;
    }
    .di-tag-cloud-tooltip {
        background: rgba(30, 30, 30, 0.95);
        color: #fff;
        padding: 5px 10px;
        border-radius: 6px;
        font-size: var(--text-sm, 12px);
        white-space: nowrap;
    }
    .di-tag-cloud-error {
        color: #c00;
    }
    .di-tag-cloud-error--sm {
        font-size: var(--text-sm, 12px);
    }
    .di-tag-cloud-loading-text {
        color: var(--di-text-muted, #888);
        font-size: var(--text-sm, 12px);
    }

    /* -- Dashboard layout editor --
       A popover on <body> (#di-layout-editor). Its buttons are named through
       the id, which outranks Danbooru's button rules (hover 0,2,1). */
    .di-layout-editor {
        /* The dashboard modal's font: it opens over the dashboard. */
        font-family: -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
    }
    /* A popover's name: the layout editor's, and each ⚙ popover's. */
    .di-layout-editor-title,
    .di-popover-title {
        font-size: var(--text-md, 14px);
        font-weight: 600;
        color: var(--di-text-heading, var(--di-text, #333333));
    }
    .di-popover-title {
        margin-bottom: 8px;
    }
    .di-layout-editor-hint {
        margin: 4px 0 8px;
        font-size: var(--text-xs, 11px);
        line-height: 1.4;
        color: var(--di-text-secondary, #666666);
    }
    .di-layout-editor-list {
        list-style: none;
        margin: 0;
        padding: 0;
    }
    .di-layout-editor-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px;
        padding: 4px 0;
        border-top: 1px solid var(--di-border-light, #eeeeee);
    }
    .di-layout-editor-label {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: var(--text-sm, 12px);
        color: var(--di-text, #333333);
        cursor: pointer;
    }
    .di-layout-editor-row--off .di-layout-editor-name {
        opacity: 0.5;
    }
    input.di-layout-editor-switch {
        margin: 0;
        cursor: pointer;
    }
    .di-layout-editor-lock-icon {
        width: 13px;
        text-align: center;
    }
    .di-layout-editor-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .di-layout-editor-new {
        padding: 0 4px;
        border-radius: 3px;
        background: #d73a49;
        color: #ffffff;
        font-size: var(--text-xxs, 9px);
        font-weight: 700;
    }
    .di-layout-editor-moves {
        display: inline-flex;
        gap: 2px;
    }
    .di-layout-editor-moves[hidden] {
        display: none;
    }
    /* The list, and beside it a map of the dashboard (layout-editor-map.ts),
       left out on a narrow window. */
    .di-layout-editor-body {
        display: flex;
        align-items: flex-start;
        gap: 16px;
    }
    .di-layout-editor-main {
        flex: 1 1 auto;
        min-width: 0;
    }
    .di-layout-editor-map {
        flex: 0 0 176px;
    }
    .di-layout-editor-map[hidden] {
        display: none;
    }
    /* "Shown · 8", "Hidden · 2" and the map's title. */
    .di-layout-editor-group {
        margin: 8px 0 4px;
        font-size: var(--text-xxs, 9px);
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--di-text-secondary, #666666);
    }
    .di-layout-editor-group[hidden] {
        display: none;
    }
    .di-layout-map {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .di-layout-map-row {
        display: flex;
        gap: 3px;
    }
    .di-layout-map-block {
        position: relative;
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        overflow: hidden;
        border: 1px solid var(--di-border, #e1e4e8);
        border-radius: 3px;
        background: var(--di-bg-secondary, #f6f8fa);
    }
    .di-layout-map-block--active {
        border-color: var(--di-accent, #4a90e2);
        box-shadow: 0 0 0 1px var(--di-accent, #4a90e2);
    }
    .di-layout-map-img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: left top;
        opacity: 0.85;
    }
    .di-layout-map-block--active .di-layout-map-img {
        opacity: 1;
    }
    /* A row's drag handle (ui/layout-editor-drag.ts); ↑ ↓ while focused.
       Only the handle keeps a finger from scrolling the page. */
    #di-layout-editor button.di-layout-editor-handle {
        font-family: inherit;
        width: 28px;
        height: 22px;
        padding: 0;
        border: 1px solid var(--di-border-light, #eeeeee);
        border-radius: 4px;
        background: var(--di-bg, #ffffff);
        color: var(--di-text-secondary, #666666);
        font-size: var(--text-md, 14px);
        line-height: 1;
        cursor: grab;
        touch-action: none;
    }
    #di-layout-editor button.di-layout-editor-handle:hover {
        background: var(--di-bg-tertiary, #f0f0f0);
        color: var(--di-text, #333333);
    }
    /* While a row is dragged: the others slide aside, the dragged one is
       lifted over them and follows the pointer, then slides into its gap. */
    .di-layout-editor-list--sorting {
        user-select: none;
        -webkit-user-select: none;
    }
    .di-layout-editor-list--sorting > .di-layout-editor-row {
        transition: transform 150ms ease;
    }
    .di-layout-editor-list--sorting > .di-layout-editor-row--dragging {
        position: relative;
        z-index: 1;
        background: var(--di-bg, #ffffff);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
        transition: none;
    }
    .di-layout-editor-list--sorting > .di-layout-editor-row--settling {
        transition: transform 150ms ease;
    }
    #di-layout-editor .di-layout-editor-row--dragging button.di-layout-editor-handle {
        cursor: grabbing;
    }
    /* The ⓘ that opens a row's card (a click, a tap, or a mouse resting). */
    #di-layout-editor button.di-layout-editor-info {
        font-family: inherit;
        width: 24px;
        height: 22px;
        padding: 0;
        border: 1px solid var(--di-border-light, #eeeeee);
        border-radius: 4px;
        background: var(--di-bg, #ffffff);
        color: var(--di-text-secondary, #666666);
        font-size: var(--text-sm, 12px);
        cursor: pointer;
    }
    #di-layout-editor button.di-layout-editor-info[aria-expanded="true"] {
        border-color: var(--di-link, #007bff);
        color: var(--di-link, #007bff);
    }
    /* The widget card (ui/layout-editor-preview.ts): inside the editor,
       fixed to the window beside it. The picture is 400px wide. */
    .di-layout-preview {
        position: fixed;
        z-index: 1;
        box-sizing: border-box;
        width: 422px;
        max-width: calc(100vw - 16px);
        padding: 10px;
        border: 1px solid var(--di-border, #e1e4e8);
        border-radius: 6px;
        background: var(--di-bg, #ffffff);
        box-shadow: 0 4px 16px var(--di-shadow, rgba(0,0,0,0.2));
        color: var(--di-text, #333333);
    }
    .di-layout-preview[hidden] {
        display: none;
    }
    /* A mouse passes through it to the rows; a tap on it closes it. */
    @media (hover: hover) {
        .di-layout-preview {
            pointer-events: none;
        }
    }
    .di-layout-preview-title {
        font-size: var(--text-sm, 12px);
        font-weight: 600;
        color: var(--di-text-heading, var(--di-text, #333333));
    }
    .di-layout-preview-text,
    .di-layout-preview-lock {
        margin: 4px 0 0;
        font-size: var(--text-xs, 11px);
        line-height: 1.4;
        color: var(--di-text-secondary, #666666);
    }
    .di-layout-preview-lock {
        color: var(--di-text-muted, #888888);
    }
    .di-layout-preview-img {
        display: block;
        width: 100%;
        height: auto;
        margin-top: 8px;
        border: 1px solid var(--di-border-light, #eeeeee);
        border-radius: 4px;
    }
    .di-layout-editor-lock {
        flex-basis: 100%;
        padding-left: 19px;
        font-size: var(--text-xs, 11px);
        line-height: 1.4;
        color: var(--di-text-muted, #888888);
    }
    .di-layout-editor-footer {
        display: flex;
        justify-content: space-between;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--di-border-light, #eeeeee);
    }
    #di-layout-editor button.di-layout-editor-btn {
        font-family: inherit;
        padding: 3px 10px;
        border: 1px solid var(--di-border-input, #dddddd);
        border-radius: 4px;
        background: var(--di-bg, #ffffff);
        color: var(--di-text, #333333);
        font-size: var(--text-xs, 11px);
        cursor: pointer;
    }
    #di-layout-editor button.di-layout-editor-btn:hover {
        background: var(--di-bg-tertiary, #f0f0f0);
    }
    #di-layout-editor button.di-layout-editor-btn--done {
        border-color: var(--di-accent, #4a90e2);
        background: var(--di-accent, #4a90e2);
        color: #ffffff;
    }
    #di-layout-editor button.di-layout-editor-btn--done:hover {
        background: var(--di-accent, #4a90e2);
        opacity: 0.9;
    }

    /* -- Created Tags Widget -- */
    .di-created-tags-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm, 12px);
    }
    .di-created-tags-table th {
        text-align: left;
        color: var(--di-text-secondary, #666666);
        font-weight: 600;
        padding: 6px 8px;
        border-bottom: 2px solid var(--di-border, #e1e4e8);
        font-size: var(--text-xs, 11px);
        text-transform: uppercase;
        letter-spacing: 0.3px;
    }
    /* Sortable column header: the whole label + single ▲/▼ arrow is one
       clickable target, with a little padding to enlarge the hit area. */
    .di-cts-th {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        padding: 2px 4px;
        margin: -2px -4px;
        border-radius: 4px;
        user-select: none;
        transition: background 0.12s, color 0.12s;
    }
    .di-cts-th:hover {
        background: var(--di-table-row-hover, #f6f8fa);
    }
    .di-cts-th--active {
        color: var(--di-text, #333);
    }
    /* One arrow per column. Hidden until the header is hovered (keeps the row
       clean); the active sort's arrow overrides this and stays lit + accent. */
    .di-cts-arrow {
        opacity: 0;
        font-size: var(--text-xxs, 9px);
        color: var(--di-text-muted, #888);
        transition: opacity 0.12s, color 0.12s;
    }
    .di-cts-th:hover .di-cts-arrow {
        opacity: 0.6;
    }
    .di-cts-arrow--active {
        opacity: 1;
        color: var(--di-link, #007bff);
    }
    .di-created-tags-table td {
        padding: 5px 8px;
        border-bottom: 1px solid var(--di-table-border, #f0f0f0);
    }
    .di-created-tags-row:hover {
        background: var(--di-table-row-hover, #f6f8fa);
    }
    .di-created-tags-row a {
        text-decoration: none;
    }
    .di-created-tags-row a:hover {
        text-decoration: underline;
    }
    .di-created-tags-status {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        font-size: var(--text-xs, 11px);
        padding: 1px 6px;
        border-radius: 8px;
    }

    /* Created Tags (apps/user-widgets/created-tags-render.ts). Table-cell
       rules are scoped under the table so they still beat
       \`.di-created-tags-table th/td\` (0,1,1); links list the visited /
       hover / active states because Danbooru's \`a:visited\`, \`a:hover\`
       outrank a single class. */
    .di-created-tags-status--alias {
        color: #9000df;
        background: #f3e8ff;
    }
    .di-created-tags-status--deprecated {
        color: #cf222e;
        background: #ffebe9;
    }
    .di-created-tags-status--empty {
        color: var(--di-text-muted, #888);
        background: var(--di-bg-tertiary, #f0f0f0);
    }
    .di-created-tags-status--active {
        color: #1a7f37;
        background: #dafbe1;
    }
    a.di-created-tags-alias-link,
    a.di-created-tags-alias-link:visited,
    a.di-created-tags-alias-link:hover,
    a.di-created-tags-alias-link:active {
        color: #9000df;
    }
    /* On the dark card: the same hues as text on a dim tint of them. */
    [data-di-theme="dark"] .di-created-tags-status--alias {
        color: #c797ff;
        background: rgba(199, 151, 255, 0.16);
    }
    [data-di-theme="dark"] .di-created-tags-status--deprecated {
        color: #ff8a8b;
        background: rgba(255, 138, 139, 0.16);
    }
    [data-di-theme="dark"] .di-created-tags-status--active {
        color: #35c64a;
        background: rgba(53, 198, 74, 0.16);
    }
    [data-di-theme="dark"] a.di-created-tags-alias-link,
    [data-di-theme="dark"] a.di-created-tags-alias-link:visited,
    [data-di-theme="dark"] a.di-created-tags-alias-link:hover,
    [data-di-theme="dark"] a.di-created-tags-alias-link:active {
        color: #c797ff;
    }
    a.di-created-tags-link,
    a.di-created-tags-link:visited,
    a.di-created-tags-link:hover,
    a.di-created-tags-link:active {
        color: var(--di-link, #007bff);
    }
    .di-created-tags-table th.di-created-tags-th-right {
        text-align: right;
    }
    .di-created-tags-table td.di-created-tags-posts {
        text-align: right;
        font-variant-numeric: tabular-nums;
    }
    .di-created-tags-table td.di-created-tags-date {
        color: var(--di-text-muted, #888);
        font-size: var(--text-xs, 11px);
    }
    .di-created-tags-pager {
        display: flex;
        justify-content: center;
        gap: 4px;
        margin-top: 10px;
    }
    .di-pie-tab.di-created-tags-page-btn {
        min-width: 28px;
    }
    .di-created-tags-loading {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 30px;
        color: var(--di-text-muted, #888);
    }
    .di-spinner.di-created-tags-spinner {
        width: 24px;
        height: 24px;
        border-width: 3px;
        margin-right: 10px;
    }
    .di-created-tags-message {
        color: var(--di-text-muted, #888);
        text-align: center;
        padding: 20px;
        font-size: var(--text-sm, 12px);
    }
    /* shared/load-failed.ts: a request that failed, with its retry. */
    .di-load-failed {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        padding: 20px;
        color: var(--di-text-secondary, #666);
        font-size: var(--text-sm, 12px);
        text-align: center;
    }
    button.di-load-failed-retry,
    button.di-load-failed-retry:not(:disabled):hover {
        background: var(--di-bg-tertiary, #f0f0f0);
        padding: 4px 12px;
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 4px;
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
        cursor: pointer;
    }
    /* As wide as its line, also at the window's edge. */
    .tag-pie-tooltip {
      width: max-content;
      max-width: calc(100vw - 32px);
    }
    /* The tag pie's tooltip while a tap holds it open (its base is inline). */
    .di-tag-pie-tappable { pointer-events: auto !important; cursor: pointer; }
    /* A milestone, its picture at the right (absolute). */
    .di-milestone-card {
        position: relative;
        min-height: 80px;
        padding: 10px 80px 10px 10px;
        background: var(--di-bg, #ffffff);
        border: 1px solid var(--di-border-light, #eeeeee);
        border-radius: 8px;
    }
    /* The milestone the tag has not reached yet. */
    .di-tag-next-milestone {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 80px;
        padding: 10px;
        border: 1px dashed var(--di-border-input, #d0d7de);
        border-radius: 8px;
        background: var(--di-card-bg, #f6f8fa);
        color: var(--di-text-secondary, #57606a);
    }
    button.di-dash-retry,
    button.di-dash-retry:not(:disabled):hover {
        background: var(--di-btn-active-bg, #005ac3);
        color: var(--di-btn-active-text, #ffffff);
        cursor: pointer;
    }
    /* Under a tooltip a first tap showed (ui/two-step-tap.ts). */
    .di-tap-hint {
        margin-top: 4px;
        font-size: var(--text-xs, 11px);
        opacity: 0.8;
    }
    .di-created-tags-load {
        text-align: center;
        padding: 20px;
    }
    button.di-created-tags-load-btn {
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 6px;
        padding: 8px 16px;
        cursor: pointer;
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
        transition: background 0.2s;
    }
    .di-created-tags-load-hint {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #888);
        margin-top: 6px;
    }

    /* -- User Analytics Charts -- */
    .month-column .column-overlay { transition: fill 0.2s; }
    .star-shiny {
        font-size: 15px;
        stroke-width: 0.1px !important;
    }

    /* Taste Timeline (apps/user-widgets/taste-timeline-render.ts). */
    .di-taste-tabs {
        display: flex;
        gap: 6px;
    }
    /* The note, and the switch that compares the years at its right. */
    .di-taste-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 4px 14px;
    }
    .di-taste-top .di-switch-label {
        flex: none;
        padding: 0;
    }
    .di-taste-sub, .di-taste-note {
        margin: 0 0 8px;
        font-size: var(--text-sm, 12px);
        color: var(--di-text-muted, #666);
    }
    .di-taste-scroll {
        overflow-x: auto;
        overflow-y: hidden;
    }
    .di-taste-svg {
        display: block;
    }
    .di-taste-grid {
        stroke: var(--di-border-light, #eee);
    }
    .di-taste-axis {
        fill: var(--di-text-muted, #666);
        font-size: 11px;
    }
    .di-taste-column {
        cursor: pointer;
    }
    .di-taste-seg {
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 1;
    }
    .di-taste-column:hover .di-taste-seg {
        opacity: 0.85;
    }
    /* A legend item marks its series: the rest dimmed. */
    .di-taste-seg, .di-taste-share, .di-taste-legend li {
        transition: opacity 0.15s;
    }
    .di-taste-svg--focus .di-taste-seg:not(.di-taste-on),
    .di-taste-svg--focus .di-taste-share:not(.di-taste-on) {
        opacity: 0.2;
    }
    .di-taste-svg--focus .di-taste-share.di-taste-share--under {
        opacity: 0;
    }
    /* A tapped item's link opens with the next tap. */
    @media (hover: none) {
        .di-taste-legend li.di-taste-on a::after { content: ' ↗'; }
    }
    .di-taste-legend--focus li:not(.di-taste-on) {
        opacity: 0.5;
    }
    .di-taste-share {
        fill: #fff;
        font-size: 11px;
        font-weight: 700;
        pointer-events: none;
    }
    .di-taste-total {
        fill: var(--di-text, #333);
        font-size: 11px;
        pointer-events: none;
        transition: opacity 0.15s;
    }
    .di-taste-svg--focus .di-taste-total {
        opacity: 0;
    }
    /* A marked series' uploads of the year, over its segment. */
    .di-taste-marked-count {
        fill: var(--di-text, #333);
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 3px;
        stroke-linejoin: round;
        paint-order: stroke;
        font-size: 11px;
        font-weight: 700;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.15s;
    }
    .di-taste-marked-count.di-taste-on {
        opacity: 1;
    }
    .di-taste-years {
        display: flex;
        position: relative;
        margin-top: 4px;
    }
    /* Behind the chosen year: it slides from one to the next. */
    .di-taste-year-marker {
        position: absolute;
        top: 0;
        bottom: 0;
        border-radius: 4px;
        background: var(--di-btn-active-bg, #005ac3);
        transition: transform 0.3s cubic-bezier(0.3, 0.7, 0.2, 1);
    }
    button.di-taste-year {
        flex: none;
        padding: 2px 0;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: var(--di-text-secondary, #555);
        font-size: var(--text-xs, 11px);
        cursor: pointer;
        /* Over the marker. */
        position: relative;
        transition: color 0.2s ease;
    }
    /* Danbooru's button:not(:disabled):hover (0,2,1) paints a hovered
       button in its page theme's light grey, the dashboard's theme or not;
       this outranks it (0,3,1). */
    .di-taste-years button.di-taste-year:hover,
    .di-taste-years button.di-taste-year:active {
        background: var(--di-bg-tertiary, #f0f0f0);
        box-shadow: none;
    }
    .di-taste-years button.di-taste-year[aria-pressed="true"] {
        background: transparent;
        color: var(--di-btn-active-text, #fff);
        font-weight: 700;
    }
    .di-taste-legend {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        list-style: none;
        margin: 10px 0 0;
        padding: 0;
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #555);
    }
    .di-taste-legend li {
        display: flex;
        align-items: center;
        gap: 5px;
    }
    .di-taste-swatch {
        width: 10px;
        height: 10px;
        border-radius: 2px;
        forced-color-adjust: none;
    }
    a.di-taste-link,
    a.di-taste-link:visited,
    a.di-taste-link:hover,
    a.di-taste-link:active {
        color: var(--di-link, #007bff);
        text-decoration: none;
    }
    .di-taste-detail {
        display: flex;
        flex-wrap: wrap;
        gap: 10px 28px;
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid var(--di-border-light, #eee);
        font-size: var(--text-sm, 12px);
        color: var(--di-text, #333);
    }
    /* Another year's detail comes in from the side the year lies on, one
       part after another. */
    .di-taste-detail--later > .di-taste-detail-part,
    .di-taste-detail--earlier > .di-taste-detail-part {
        animation: di-taste-detail-in 0.32s ease-out backwards;
    }
    .di-taste-detail--later { --di-taste-from: 12px; }
    .di-taste-detail--earlier { --di-taste-from: -12px; }
    .di-taste-detail > .di-taste-detail-part:nth-child(2) { animation-delay: 0.05s; }
    .di-taste-detail > .di-taste-detail-part:nth-child(3) { animation-delay: 0.1s; }
    .di-taste-detail > .di-taste-detail-part:nth-child(4) { animation-delay: 0.15s; }
    @keyframes di-taste-detail-in {
        from { opacity: 0; transform: translateX(var(--di-taste-from)); }
        to { opacity: 1; transform: none; }
    }
    .di-taste-detail-key {
        margin-bottom: 3px;
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #666);
        text-transform: uppercase;
        letter-spacing: 0.04em;
    }
    /* Among the detail's words a link needs more than its colour
       (axe link-in-text-block). */
    .di-taste-detail a.di-taste-link {
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    a.di-taste-detail-count {
        font-size: var(--text-md, 14px);
        font-weight: 700;
    }

    /* Signature Characters (apps/user-widgets/signature-render.ts,
       signature-map.ts). */
    .di-sig-tabs {
        display: flex;
        gap: 6px;
    }
    .di-sig-frame {
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
    }
    .di-sig-note {
        margin: 0;
        color: var(--di-text-muted, #666);
    }
    a.di-sig-link,
    a.di-sig-link:visited,
    a.di-sig-link:hover,
    a.di-sig-link:active {
        color: var(--di-link, #007bff);
        text-decoration: none;
    }
    /* Among a sentence's words a link needs more than its colour
       (axe link-in-text-block). */
    .di-sig-lead a,
    .di-sig-none-closest a.di-sig-link {
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    /* The lead tag: its picture beside the share in a sentence. */
    .di-sig-hero {
        display: flex;
        align-items: center;
        gap: 16px;
    }
    a.di-sig-picture {
        flex: 0 0 124px;
        width: 124px;
        height: 124px;
        border-radius: 8px;
        overflow: hidden;
        background: var(--di-bg-tertiary, #f0f0f0);
    }
    .di-sig-img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top;
    }
    .di-sig-hero-text {
        flex: 1 1 0;
        min-width: 0;
    }
    .di-sig-big {
        font-size: var(--text-xxl, 28px);
        font-weight: 700;
        line-height: 1.1;
        color: var(--di-link, #007bff);
    }
    .di-sig-lead {
        margin: 4px 0 10px;
        font-size: var(--text-md, 14px);
        line-height: 1.45;
        color: var(--di-text, #333);
    }
    /* The account's name in its level's colour, not a link: no hover
       colour either (the .user-* rules have one). */
    .di-sig-user {
        font-weight: 700;
        pointer-events: none;
    }
    .di-sig-bar, .di-sig-rowbar {
        display: block;
        height: 8px;
        border-radius: 4px;
        background: var(--di-bg-tertiary, #f0f0f0);
        overflow: hidden;
    }
    .di-sig-bar {
        max-width: 420px;
    }
    .di-sig-fill {
        display: block;
        height: 100%;
        min-width: 2px;
        border-radius: 4px;
        background: var(--di-link, #007bff);
        forced-color-adjust: none;
    }
    .di-sig-facts {
        margin: 8px 0 0;
        color: var(--di-text-muted, #666);
    }
    .di-sig-strong {
        color: var(--di-text, #333);
    }
    /* How many tags each list holds, and the uploads they are on. */
    .di-sig-totals {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 10px;
        margin-top: 14px;
    }
    .di-sig-total {
        display: flex;
        flex-direction: column;
        gap: 1px;
        padding: 8px 12px;
        border: 1px solid var(--di-border-light, #eee);
        border-radius: 6px;
    }
    .di-sig-total-value {
        font-size: var(--text-xl, 21px);
        line-height: 1.2;
        color: var(--di-text, #333);
    }
    .di-sig-total-what {
        color: var(--di-text, #333);
    }
    .di-sig-total-note {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #666);
    }
    /* The two lists. */
    .di-sig-list {
        margin-top: 16px;
    }
    .di-sig-list-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 4px 12px;
        flex-wrap: wrap;
        padding-bottom: 4px;
        border-bottom: 1px solid var(--di-border-light, #eee);
    }
    .di-sig-list-title {
        margin: 0;
        font-size: var(--text-sm, 12px);
        font-weight: 700;
        color: var(--di-text, #333);
    }
    .di-sig-list-count {
        font-weight: 400;
        color: var(--di-text-muted, #666);
    }
    .di-sig-list-rule {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #666);
    }
    .di-sig-rows {
        margin: 0;
        padding: 0;
        list-style: none;
    }
    .di-sig-row {
        display: grid;
        grid-template-columns: 22px minmax(0, 1.2fr) minmax(40px, 1fr) 44px 120px;
        align-items: center;
        gap: 10px;
        min-height: 30px;
        border-bottom: 1px solid var(--di-border-light, #eee);
    }
    .di-sig-no {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: var(--di-btn-active-bg, #005ac3);
        color: var(--di-btn-active-text, #fff);
        font-size: var(--text-xs, 11px);
        font-weight: 700;
        forced-color-adjust: none;
    }
    /* A row's place in the whole list's window, where no map is numbered. */
    .di-sig-place {
        text-align: right;
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #666);
        font-variant-numeric: tabular-nums;
    }
    .di-sig-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .di-sig-pct {
        text-align: right;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
    }
    .di-sig-of {
        text-align: right;
        color: var(--di-text-muted, #666);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    button.di-sig-more,
    button.di-sig-map-toggle {
        margin-top: 6px;
        padding: 3px 10px;
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 4px;
        background: var(--di-bg-tertiary, #f0f0f0);
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
        cursor: pointer;
    }
    /* Danbooru's button:not(:disabled):hover / :active (0,2,1) paint the
       button in its page theme's hover grey with a glow, under our text
       colour (a phone keeps the hover after a tap); these outrank it. */
    button.di-sig-more:not(:disabled):hover,
    button.di-sig-more:not(:disabled):active,
    button.di-sig-map-toggle:not(:disabled):hover,
    button.di-sig-map-toggle:not(:disabled):active {
        background: var(--di-bg-tertiary, #f0f0f0);
        box-shadow: none;
    }
    /* The whole list's window (ui/list-dialog.ts). */
    dialog.di-list-dialog {
        position: fixed;
        inset: 0;
        box-sizing: border-box;
        width: min(640px, calc(100vw - 24px));
        max-width: none;
        height: fit-content;
        max-height: min(720px, calc(100vh - 48px));
        max-height: min(720px, calc(100dvh - 48px));
        margin: auto;
        padding: 0;
        flex-direction: column;
        overflow: hidden;
        border: 1px solid var(--di-border, #e1e4e8);
        border-radius: 8px;
        background: var(--di-bg, #fff);
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    }
    dialog.di-list-dialog[open] {
        display: flex;
    }
    dialog.di-list-dialog::backdrop {
        background: rgba(0, 0, 0, 0.5);
    }
    .di-list-dialog-head {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 10px;
        padding: 8px 8px 8px 14px;
        border-bottom: 1px solid var(--di-border-light, #eee);
    }
    .di-list-dialog-head .di-sig-list-head {
        padding-bottom: 0;
        border-bottom: 0;
    }
    .di-list-dialog-body {
        flex: 1 1 auto;
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 0 14px 10px;
    }
    /* Room for a whole name, on two lines where it needs them. */
    .di-list-dialog-body .di-sig-name {
        padding: 5px 0;
        white-space: normal;
        overflow-wrap: anywhere;
    }
    button.di-list-dialog-close,
    button.di-list-dialog-close:not(:disabled):hover,
    button.di-list-dialog-close:not(:disabled):active {
        width: 36px;
        height: 36px;
        padding: 0;
        border: 0;
        border-radius: 4px;
        background: none;
        box-shadow: none;
        color: var(--di-text-muted, #666);
        font-size: var(--text-xl, 21px);
        line-height: 1;
        cursor: pointer;
    }
    button.di-list-dialog-close:not(:disabled):hover {
        color: var(--di-text, #333);
    }
    /* The map: closed behind its button on a narrow screen only. */
    .di-sig-map {
        margin-top: 18px;
    }
    button.di-sig-map-toggle {
        display: none;
    }
    .di-sig-map-key {
        margin: 0 0 6px;
        color: var(--di-text-muted, #666);
    }
    .di-sig-key {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-right: 10px;
        white-space: nowrap;
    }
    .di-sig-swatch {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        forced-color-adjust: none;
    }
    /* The dots' own colours (.di-sig-dot below). */
    .di-sig-swatch--on {
        background: var(--di-btn-active-bg, #005ac3);
    }
    [data-di-theme="dark"] .di-sig-swatch--on {
        background: var(--di-link, #58a6ff);
    }
    .di-sig-swatch--off {
        background: var(--di-text-faint, #999);
        opacity: 0.85;
    }
    /* The area where a tag is listed (.di-sig-area, .di-sig-edge). */
    .di-sig-swatch--area {
        box-sizing: border-box;
        width: 14px;
        border: 1px dashed var(--di-link, #007bff);
        border-radius: 0;
    }
    .di-sig-map-box {
        position: relative;
    }
    .di-sig-svg {
        display: block;
    }
    .di-sig-plot {
        fill: none;
        stroke: var(--di-border-light, #eee);
    }
    .di-sig-grid, .di-sig-tick {
        stroke: var(--di-border-light, #eee);
    }
    .di-sig-axis {
        fill: var(--di-text-muted, #666);
        font-size: 11px;
    }
    .di-sig-area {
        fill: var(--di-link, #007bff);
        fill-opacity: 0.07;
    }
    .di-sig-edge {
        fill: none;
        stroke: var(--di-link, #007bff);
        stroke-opacity: 0.7;
        stroke-dasharray: 4 4;
    }
    /* Every mark of the map is 3:1 or more against the frame, the tinted
       area included, on both themes: the grey dots 3.2 (light) and 4.4, the
       listed ones 6.5 and 6.7, the area's edge 3.5 and 4.0. The chosen-tab
       blue the light theme's listed dots take is 2.6 on the dark frame, so
       there they take the link blue, and their numbers the frame's colour
       (6.7 on it, where white is 2.5). */
    .di-sig-dot {
        fill: var(--di-text-faint, #999);
        fill-opacity: 0.85;
    }
    .di-sig-dot--on {
        fill: var(--di-btn-active-bg, #005ac3);
        fill-opacity: 1;
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 1.5;
    }
    [data-di-theme="dark"] .di-sig-dot--on {
        fill: var(--di-link, #58a6ff);
    }
    .di-sig-dot:hover {
        fill-opacity: 1;
        stroke: var(--di-text, #333);
        stroke-width: 1.5;
    }
    .di-sig-dot-no {
        fill: var(--di-btn-active-text, #fff);
        font-size: 11px;
        font-weight: 700;
        pointer-events: none;
    }
    [data-di-theme="dark"] .di-sig-dot-no {
        fill: var(--di-chart-bg, #1a1a2e);
    }
    .di-sig-tip {
        position: absolute;
        z-index: 2;
        display: flex;
        flex-direction: column;
        gap: 2px;
        max-width: 260px;
        padding: 6px 9px;
        border-radius: 4px;
        background: rgba(30, 30, 30, 0.95);
        color: #fff;
        font-size: var(--text-xs, 11px);
        pointer-events: none;
    }
    .di-sig-tip[hidden] {
        display: none;
    }
    /* A kind without a tag in either list. */
    .di-sig-none-title {
        margin: 0 0 4px;
        font-size: var(--text-md, 14px);
        font-weight: 700;
    }
    .di-sig-none-rule {
        margin: 0;
        color: var(--di-text-muted, #666);
    }
    .di-sig-main {
        margin-top: 14px;
    }
    .di-sig-none-closest {
        margin: 8px 0 0;
    }
    @media (max-width: 768px) {
        .di-sig-hero {
            align-items: flex-start;
            gap: 12px;
        }
        a.di-sig-picture {
            flex-basis: 84px;
            width: 84px;
            height: 84px;
        }
        .di-sig-row {
            grid-template-columns: 22px minmax(0, 1fr) 44px var(--di-sig-counts, auto);
            gap: 8px;
        }
        .di-sig-rowbar {
            display: none;
        }
        button.di-sig-map-toggle {
            display: inline-block;
            margin-top: 0;
        }
        .di-sig-map--closed .di-sig-map-key,
        .di-sig-map--closed .di-sig-map-box {
            display: none;
        }
        .di-sig-map-key {
            margin-top: 8px;
        }
    }

    /* Uploader Type (apps/user-widgets/uploader-type-render.ts). */
    .di-utype-frame {
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
        --di-utype-explorer: #1baf7a;
        --di-utype-archivist: #4a3aa7;
        --di-utype-curator: #2a78d6;
        --di-utype-devotee: #eb6834;
        /* The same as words: dark enough to read (AA). */
        --di-utype-explorer-text: #0f7d55;
        --di-utype-archivist-text: #4a3aa7;
        --di-utype-curator-text: #1f68c1;
        --di-utype-devotee-text: #b9430e;
    }
    [data-di-theme="dark"] .di-utype-frame {
        --di-utype-explorer: #17a67c;
        --di-utype-archivist: #7a5cf0;
        --di-utype-curator: #53a0f2;
        --di-utype-devotee: #e8672a;
        --di-utype-explorer-text: #17a67c;
        --di-utype-archivist-text: #9a83f5;
        --di-utype-curator-text: #53a0f2;
        --di-utype-devotee-text: #ee7a42;
    }
    .di-utype--explorer {
        --di-utype: var(--di-utype-explorer);
        --di-utype-text: var(--di-utype-explorer-text);
    }
    .di-utype--archivist {
        --di-utype: var(--di-utype-archivist);
        --di-utype-text: var(--di-utype-archivist-text);
    }
    .di-utype--curator {
        --di-utype: var(--di-utype-curator);
        --di-utype-text: var(--di-utype-curator-text);
    }
    .di-utype--devotee {
        --di-utype: var(--di-utype-devotee);
        --di-utype-text: var(--di-utype-devotee-text);
    }
    .di-utype-cols {
        display: flex;
        gap: 24px;
    }
    .di-utype-words {
        flex: 0 0 300px;
        min-width: 0;
    }
    .di-utype-side {
        flex: 1 1 0;
        min-width: 0;
    }
    .di-utype-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 6px 14px;
        margin-bottom: 10px;
    }
    .di-utype-tabs {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 6px;
    }
    .di-switch-label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin: 0;
        padding: 4px 0;
        font-size: var(--text-sm, 12px);
        font-weight: 400;
        color: var(--di-text, #333);
        cursor: pointer;
    }
    input.di-switch {
        appearance: none;
        flex: none;
        position: relative;
        width: 30px;
        height: 16px;
        margin: 0;
        border: 1px solid var(--di-text-muted, #666);
        border-radius: 8px;
        background: var(--di-bg-tertiary, #f0f0f0);
        cursor: pointer;
        transition: background-color 200ms ease-out, border-color 200ms ease-out;
    }
    input.di-switch::before {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: var(--di-text-muted, #666);
        transition: transform 200ms ease-out, background-color 200ms ease-out;
    }
    input.di-switch:checked {
        border-color: var(--di-btn-active-bg, #005ac3);
        background: var(--di-btn-active-bg, #005ac3);
    }
    input.di-switch:checked::before {
        background: var(--di-btn-active-text, #fff);
        transform: translateX(14px);
    }
    .di-utype-chart {
        position: relative;
    }
    .di-utype-big {
        font-size: var(--text-xxl, 28px);
        font-weight: 700;
        line-height: 31px;
    }
    .di-utype-big::before {
        content: "";
        display: inline-block;
        width: 16px;
        height: 16px;
        margin-right: 8px;
        border-radius: 50%;
        background: var(--di-utype);
        forced-color-adjust: none;
    }
    .di-utype-lead {
        margin: 4px 0 0;
        font-size: var(--text-md, 14px);
        line-height: 20px;
    }
    .di-utype-note {
        margin: 6px 0 0;
        color: var(--di-text-muted, #666);
    }
    .di-utype-definition {
        margin: 2px 0 0;
    }
    /* How the chart is asked, right under it. */
    .di-utype-hint {
        margin: 6px 0 0;
    }
    .di-utype-axis {
        margin-top: 18px;
    }
    .di-utype-value {
        margin: 0;
    }
    .di-utype-share {
        font-size: var(--text-xl, 21px);
        font-weight: 700;
    }
    a.di-utype-link, a.di-utype-link:visited,
    a.di-utype-link:hover, a.di-utype-link:active {
        color: var(--di-link, #007bff);
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    .di-utype-user {
        font-weight: 700;
        pointer-events: none;
    }
    /* The uploaders nearest on the chart, under the measures. */
    .di-utype-similar {
        margin-top: 18px;
        padding-top: 12px;
        border-top: 1px solid var(--di-border-light, #eee);
    }
    /* Whole pixels high, as its rows: the widgets below start on one. */
    .di-utype-similar-title {
        margin: 0;
        line-height: 20px;
        color: var(--di-text, #333);
        font-size: var(--text-md, 14px);
        font-weight: 700;
    }
    .di-utype-similar-whose {
        margin-left: 6px;
        color: var(--di-text-muted, #666);
        font-size: var(--text-xs, 11px);
        font-weight: 400;
    }
    .di-utype-similar-list {
        list-style: none;
        margin: 6px 0 0;
        padding: 0;
    }
    /* The swatch beside two lines: who, then their numbers. */
    .di-utype-similar-row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        column-gap: 6px;
        padding: 2px 0;
    }
    /* The name has the line but for its level: the numbers are under it. */
    .di-utype-similar-who {
        display: flex;
        align-items: baseline;
        gap: 6px;
        min-width: 0;
        line-height: 20px;
    }
    .di-utype-similar-nums {
        grid-column: 2;
        color: var(--di-text-muted, #666);
        font-size: var(--text-xs, 11px);
        line-height: 15px;
    }
    .di-utype-similar-num {
        display: inline-block;
        white-space: pre;
    }
    a.di-utype-similar-user {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 600;
    }
    .di-utype-similar-level {
        flex: none;
        color: var(--di-text-muted, #666);
        font-size: var(--text-xs, 11px);
    }
    /* How many stand as near as the listed ones, under the list. */
    .di-utype-crowd {
        margin: 8px 0 0;
        font-size: var(--text-sm, 12px);
        line-height: 17px;
    }
    /* Where the account stands among the others, the middle marked. */
    .di-utype-track {
        position: relative;
        height: 8px;
        margin: 8px 6px 4px;
        border-radius: 4px;
        background: linear-gradient(var(--di-text-faint, #999), var(--di-text-faint, #999)) center / 2px 100% no-repeat var(--di-bg-tertiary, #f0f0f0);
        forced-color-adjust: none;
    }
    .di-utype-mark {
        position: absolute;
        top: -2px;
        width: 12px;
        height: 12px;
        margin-left: -6px;
        border-radius: 50%;
        background: var(--di-utype);
        box-shadow: 0 0 0 2px var(--di-chart-bg, #fff);
    }
    .di-utype-ends {
        display: flex;
        justify-content: space-between;
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #666);
    }
    .di-utype-svg {
        display: block;
        /* A large dot at the edge is drawn whole. */
        overflow: visible;
    }
    .di-utype-plot {
        fill: none;
        stroke: var(--di-border-light, #ddd);
    }
    .di-utype-mid {
        stroke: var(--di-text-faint, #999);
        stroke-opacity: 0.6;
    }
    /* The account's own quarter, and with the switch on all four. Faint: on
       a stronger orange the small blue dots read as green. */
    .di-utype-quarter {
        fill: var(--di-utype);
        fill-opacity: 0;
        transition: fill-opacity 350ms ease-out;
    }
    .di-utype-quarter--here, .di-utype-chart--all .di-utype-quarter {
        fill-opacity: 0.16;
    }
    .di-utype-name {
        fill: var(--di-utype-text);
        font-size: 14px;
        font-weight: 700;
    }
    .di-utype-label {
        fill: var(--di-text-muted, #666);
        font-size: 11px;
    }
    /* Grey, but those of the account's own type (with the switch on, of
       every type) and those the mouse is on,
       which take their user level's colour (the level class's color). No
       pointer events: the chart finds the dot itself, and the level class's
       hover colour would come at once, not over the transition. */
    .di-utype-dot {
        fill: var(--di-text-faint, #999);
        fill-opacity: 0.22;
        stroke: var(--di-text-faint, #999);
        stroke-opacity: 0.6;
        transition: fill 350ms ease-out, fill-opacity 350ms ease-out,
            stroke 350ms ease-out, stroke-opacity 350ms ease-out;
        pointer-events: none;
    }
    .di-utype-dot--lit {
        fill: currentColor;
        fill-opacity: 0.9;
        stroke: currentColor;
    }
    .di-utype-dot--same,
    .di-utype-chart--all .di-utype-dot:not(.di-utype-dot--near) {
        fill: currentColor;
        fill-opacity: 0.9;
        stroke: var(--di-chart-bg, #fff);
        stroke-opacity: 1;
    }
    .di-utype-dot--near {
        fill: currentColor;
        fill-opacity: 0.9;
        stroke: var(--di-text, #333);
        stroke-opacity: 1;
        stroke-width: 1.5;
    }
    /* A level marked from the key: its dots in its colour, the rest faint
       (after the rules above, which the switch and the own type set). */
    .di-utype-chart--pick .di-utype-dot:not(.di-utype-dot--pick):not(.di-utype-dot--near):not(.di-utype-dot--lit) {
        fill: var(--di-text-faint, #999);
        fill-opacity: 0.08;
        stroke: var(--di-text-faint, #999);
        stroke-opacity: 0.3;
    }
    .di-utype-chart--pick .di-utype-dot--pick:not(.di-utype-dot--near) {
        fill: currentColor;
        fill-opacity: 0.9;
        stroke: var(--di-text, #333);
        stroke-opacity: 1;
    }
    .di-utype-ring {
        fill: var(--di-text, #333);
    }
    /* Danbooru's one purple for these three, in three depths (told apart by
       colour-blind readers too). After the level classes, whose color they
       replace. */
    .di-utype-lv--builder.user-builder { color: #d870c8; }
    .di-utype-lv--contributor.user-builder { color: #a800aa; }
    .di-utype-lv--approver.user-builder { color: #3d1785; }
    [data-di-theme="dark"] .di-utype-lv--builder.user-builder { color: #ffaef0; }
    [data-di-theme="dark"] .di-utype-lv--contributor.user-builder { color: #b87aff; }
    [data-di-theme="dark"] .di-utype-lv--approver.user-builder { color: #7349f5; }
    .di-utype-key {
        position: relative;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 2px 4px;
        margin-top: 4px;
    }
    /* Each level a switch that marks its dots on the chart. */
    button.di-utype-key-item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-height: 24px;
        padding: 2px 5px;
        border: none;
        border-radius: 12px;
        background: transparent;
        color: inherit;
        font: inherit;
        cursor: pointer;
    }
    /* Over Danbooru's button:not(:disabled):hover (0,2,1). */
    .di-utype-key button.di-utype-key-item:hover,
    .di-utype-key button.di-utype-key-item:active {
        background: var(--di-bg-tertiary, #f0f0f0);
        /* The note's muted grey is under AA on this background. */
        color: var(--di-text, #333);
        box-shadow: none;
    }
    /* A finger leaves its hover on the level it has just let go. */
    @media (hover: none) {
        .di-utype-key button.di-utype-key-item:not([aria-pressed="true"]):hover {
            background: transparent;
            color: inherit;
        }
    }
    .di-utype-key button.di-utype-key-item[aria-pressed="true"] {
        background: var(--di-btn-active-bg, #005ac3);
        color: var(--di-btn-active-text, #fff);
    }
    button.di-utype-key-item[aria-pressed="true"] > .di-utype-key-dot {
        box-shadow: 0 0 0 1.5px var(--di-btn-active-text, #fff);
    }
    .di-utype-key-dot, .di-utype-similar-dot {
        flex: none;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        background: currentColor;
        forced-color-adjust: none;
        pointer-events: none;
    }
    /* Danbooru draws its focus ring inside the control (outline-offset
       -2px), where a chosen one's blue hides it. */
    input.di-switch:focus-visible,
    button.di-utype-key-item:focus-visible,
    button.di-pie-tab:focus-visible {
        outline-offset: 2px;
    }
    /* No level is drawn in the text's colour. */
    .di-utype-you {
        fill: var(--di-text, #333);
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 2.5;
    }
    .di-utype-you-name {
        fill: var(--di-text, #333);
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 4;
        paint-order: stroke;
        font-size: 12px;
        font-weight: 700;
    }
    .di-utype-tip, .di-utype-key-tip {
        position: absolute;
        /* Where it is measured from, before the script places it. */
        left: 0;
        z-index: 2;
        max-width: 230px;
        padding: 6px 9px;
        border-radius: 4px;
        background: rgba(30, 30, 30, 0.95);
        color: #fff;
        font-size: var(--text-xs, 11px);
        white-space: pre-line;
        pointer-events: none;
    }
    .di-utype-tip[hidden], .di-utype-key-tip[hidden] {
        display: none;
    }
    /* The dots a tap could have meant: a panel of links in the dashboard's
       own colours, as the dots are. */
    .di-utype-tip--list {
        box-sizing: border-box;
        width: 320px;
        max-width: 100%;
        padding: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        border: 1px solid var(--di-border, #e1e4e8);
        background: var(--di-chart-bg, #fff);
        box-shadow: 0 2px 8px var(--di-shadow, rgba(0, 0, 0, 0.2));
        color: var(--di-text, #333);
        white-space: normal;
        pointer-events: auto;
    }
    .di-utype-list-title {
        margin: 0;
        padding: 8px 10px;
        color: var(--di-text-muted, #666);
    }
    a.di-utype-list-row, a.di-utype-list-row:visited,
    a.di-utype-list-row:hover, a.di-utype-list-row:active {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-top: 1px solid var(--di-border-light, #eee);
        color: var(--di-text, #333);
        text-decoration: none;
    }
    a.di-utype-list-row:active {
        background: var(--di-border-light, #eee);
    }
    .di-utype-list-place {
        display: flex;
        flex: 0 0 24px;
        justify-content: center;
    }
    .di-utype-list-dot {
        border-radius: 50%;
        background: currentColor;
        forced-color-adjust: none;
    }
    .di-utype-list-words {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .di-utype-list-words b {
        font-size: var(--text-md, 14px);
    }
    .di-utype-list-numbers {
        display: block;
        color: var(--di-text-muted, #666);
    }
    .di-utype-tip-name {
        display: block;
        overflow-wrap: anywhere;
    }
    .di-utype-chart--link {
        cursor: pointer;
    }
    /* A finger's second tap may land on the tip: on a phone, and on a
       laptop's touch screen (the tip a tap has shown). */
    .di-utype-tip--tap {
        pointer-events: auto;
    }
    @media (hover: none) {
        .di-utype-tip {
            pointer-events: auto;
        }
    }
    /* One column while the chart's would be under its 240px: the dashboard
       is 80% of the window from 769px, and the words take 300px of it. */
    @media (max-width: 1000px) {
        .di-utype-cols {
            flex-direction: column;
        }
        .di-utype-words {
            flex: none;
        }
        .di-utype-side {
            flex: none;
        }
        .di-utype-tabs {
            justify-content: flex-start;
        }
    }

    /* Monthly Activity (apps/user-widgets/monthly-render.ts). */
    .di-monthly-ratings {
        display: flex;
        align-items: center;
        gap: 12px;
        font-size: var(--text-sm, 12px);
        color: var(--di-text, #333);
    }
    .di-monthly-rating {
        display: flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
        user-select: none;
    }
    .di-monthly-rating-dot {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--di-rating-color);
        box-shadow: 0 1px 3px var(--di-shadow, rgba(0,0,0,0.2));
        transition: background 0.3s, opacity 0.3s;
        forced-color-adjust: none;
    }
    .di-monthly-rating[aria-pressed="false"] .di-monthly-rating-dot {
        background: var(--di-rating-off, #e0e0e0);
        opacity: 0.7;
    }
    .di-monthly-segs {
        display: none;
        pointer-events: none;
    }
    .di-monthly-chart--rating .di-monthly-segs {
        display: inline;
    }
    .di-monthly-chart--rating .di-monthly-column .monthly-bar {
        fill: transparent;
    }
    .di-monthly-chart--rating .di-monthly-column--active .di-monthly-segs {
        opacity: 0.75;
    }
    .di-monthly-card {
        border: 1px solid var(--di-border-light, #eee);
        border-radius: 8px;
        background-color: var(--di-chart-bg, #fff);
        overflow: hidden;
    }
    .di-monthly-card > .di-period-strip {
        margin-top: 8px;
    }
    .di-monthly-frame {
        display: flex;
        width: 100%;
        position: relative;
    }
    .di-monthly-y-axis {
        flex-shrink: 0;
        border-right: 1px solid var(--di-bg-tertiary, #f0f0f0);
        z-index: 5;
        background-color: var(--di-chart-bg, #fff);
    }
    .di-monthly-scroll {
        flex: 1;
        overflow-x: auto;
        overflow-y: hidden;
    }
    /* The running total: a line over the bars, its axis at the right and
       its key before the rating switches, all in the one colour. */
    .di-monthly-total-axis {
        flex-shrink: 0;
        border-left: 1px solid var(--di-bg-tertiary, #f0f0f0);
        z-index: 5;
        background-color: var(--di-chart-bg, #fff);
    }
    /* Switched off by the key, the line and its axis fade out in place: the
       axis keeps its room, so the months do not move. */
    .di-monthly-total-line,
    .di-monthly-total-axis svg {
        transition: opacity 0.25s ease;
    }
    .di-monthly-total-axis {
        transition: border-color 0.25s ease;
    }
    .di-monthly-chart--no-total .di-monthly-total-line,
    .di-monthly-chart--no-total .di-monthly-total-axis svg {
        opacity: 0;
    }
    .di-monthly-chart--no-total .di-monthly-total-axis {
        border-left-color: transparent;
    }
    .di-monthly-total-line {
        fill: none;
        stroke: var(--di-history-total, #c2185b);
        stroke-width: 2;
        stroke-linejoin: round;
        pointer-events: none;
    }
    .di-monthly-total-dot {
        display: none;
        fill: var(--di-history-total, #c2185b);
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 2;
        pointer-events: none;
    }
    .di-monthly-total-dot--shown {
        display: inline;
    }
    .di-monthly-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 16px;
    }
    button.di-monthly-total-key {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 2px 4px;
        border: none;
        background: transparent;
        font-size: var(--text-sm, 12px);
        color: var(--di-text, #333);
        cursor: pointer;
    }
    /* Over Danbooru's button:not(:disabled):hover (0,2,1). */
    .di-monthly-controls button.di-monthly-total-key:hover,
    .di-history-key button.di-history-total-btn:hover {
        background: transparent;
        box-shadow: none;
    }
    button.di-monthly-total-key[aria-pressed="false"] .di-monthly-total-swatch,
    button.di-history-total-btn[aria-pressed="false"] .di-history-key-line {
        border-top-color: var(--di-text-faint, #999);
        opacity: 0.6;
    }
    .di-monthly-total-swatch {
        width: 18px;
        border-top: 2px solid var(--di-history-total, #c2185b);
        forced-color-adjust: none;
    }
    .di-monthly-column {
        cursor: pointer;
    }
    /* A month's total: Danbooru's azure-4, apart from the four rating
       colours its cut and the switches use (General's green above all). */
    .di-monthly-column .monthly-bar {
        fill: var(--di-chart-bar, #009be6);
        pointer-events: none;
    }
    /* The month a tooltip is shown for: the hover's look, for a keyboard
       focus or a tap as well. */
    .di-monthly-column--active .column-overlay { fill: rgba(0, 123, 255, 0.05); }
    /* With every rating on, the month shown is drawn cut by rating. */
    .di-monthly-column--active .di-monthly-segs { display: inline; }
    .di-monthly-column--active .monthly-bar { visibility: hidden; }
    .di-monthly-tooltip {
        position: absolute;
        z-index: 2147483647;
        opacity: 0;
        pointer-events: none;
        background: rgba(30, 30, 30, 0.95);
        color: #fff;
        padding: 5px 10px;
        border-radius: 6px;
        font-size: var(--text-sm, 12px);
        white-space: nowrap;
        transition: opacity 0.15s;
    }
    .di-monthly-tooltip--shown {
        opacity: 1;
    }
    /* On a phone the tooltip is what a tap opens the month's search from. */
    .di-monthly-tooltip--touch.di-monthly-tooltip--shown {
        pointer-events: auto;
        cursor: pointer;
    }
    .di-monthly-star {
        filter: drop-shadow(0px 1px 1px rgba(0,0,0,0.3));
    }
    /* Every 10,000th upload's star (user and tag dashboards): the other
       stars' shadow under a gold glow that swells and fades. After
       .di-monthly-star, whose shadow it replaces; the tag dashboard sets
       no inline filter on this star. Without motion it holds a steady
       glow. The shadow alone would hide it. */
    .star-shiny,
    .di-monthly-star.star-shiny {
        filter: drop-shadow(0px 1px 1px rgba(0,0,0,0.3))
            drop-shadow(0 0 5px #ffd700);
        animation: di-star-shine 2.4s ease-in-out infinite;
    }
    @keyframes di-star-shine {
        0%, 100% {
            filter: drop-shadow(0px 1px 1px rgba(0,0,0,0.3))
                drop-shadow(0 0 2px #ffd700);
        }
        50% {
            filter: drop-shadow(0px 1px 1px rgba(0,0,0,0.3))
                drop-shadow(0 0 7px #ffd700) drop-shadow(0 0 3px #fff3b0);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .star-shiny,
        .di-monthly-star.star-shiny {
            animation: none;
        }
    }
    .di-monthly-star--passive {
        pointer-events: none;
    }
    .di-monthly-star-link {
        cursor: pointer;
        pointer-events: all;
    }

    /* -- Tag Analytics Dashboard --
       Static styles extracted from tag-analytics-app.ts template literals
       (Task 3). Dynamic values remain inline at
       the call site. Runtime DOM .style.X = ... overrides in the same file
       (e.g. rank-tab and pie-tab toggling) are intentionally untouched. */

    /* The two dashboards' settings popovers (ui/popover-utils.ts): groups
       under a heading, each setting its name, its control and what it does. */
    .di-setting-group + .di-setting-group {
        margin-top: 12px;
        padding-top: 10px;
        border-top: 1px solid var(--di-border-light, #eeeeee);
    }
    .di-setting-heading {
        margin-bottom: 6px;
        color: var(--di-text-muted, #757575);
        font-size: var(--text-xxs, 9px);
        font-weight: bold;
        letter-spacing: 0.08em;
        text-transform: uppercase;
    }
    .di-setting + .di-setting {
        margin-top: 10px;
    }
    .di-setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    label.di-setting-label {
        display: inline-block;
        margin: 0;
        font-size: var(--text-xs, 11px);
        font-weight: bold;
    }
    .di-setting-value {
        display: flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
    }
    input.di-setting-input {
        width: 56px;
        padding: 3px;
        border: 1px solid var(--di-border-input, #dddddd);
        border-radius: 3px;
        background: var(--di-input-bg, #ffffff);
        color: var(--di-text, #333333);
        text-align: right;
    }
    select.di-setting-select {
        width: 100%;
        margin-top: 4px;
        padding: 3px;
        border: 1px solid var(--di-border-input, #dddddd);
        border-radius: 3px;
        background: var(--di-bg, #ffffff);
        color: var(--di-text, #333333);
        font-size: var(--text-xs, 11px);
    }
    .di-setting-hint {
        margin-top: 3px;
        color: var(--di-text-muted, #757575);
        line-height: 1.4;
    }
    /* A value that cannot be taken (ui/field-error.ts). */
    input[aria-invalid="true"] {
        outline: 2px solid var(--di-status-error, #cc0000);
    }
    .di-field-error {
        margin: 3px 0;
        color: var(--di-status-error, #cc0000);
        font-size: var(--text-xs, 11px);
        line-height: 15px;
        text-align: right;
    }
    .threshold-row + .di-field-error {
        margin: -2px 0 6px;
    }
    /* Whose levels the graph's settings show. */
    .di-level-note {
        margin: -4px 0 8px;
        color: var(--di-text-secondary, #666666);
        font-size: var(--text-xs, 11px);
        line-height: 15px;
    }
    button.di-level-shared {
        padding: 0;
        border: 0;
        background: none;
        color: var(--di-link, #0075f8);
        font: inherit;
        cursor: pointer;
    }
    button.di-level-shared:hover {
        text-decoration: underline;
    }
    /* The popovers' Version group (ui/update-notice.ts). */
    .di-update-current,
    .di-update-newest {
        font-weight: bold;
    }
    .di-update .di-setting-row + .di-setting-row {
        margin-top: 3px;
    }
    /* "Install" and "Check again", equal halves of one row; a check that
       failed is said under them, so they stay put whatever it says. */
    .di-update-actions {
        display: flex;
        gap: 8px;
        margin-top: 8px;
    }
    .di-update-actions > * {
        flex: 1 1 0;
    }
    .di-update-state {
        margin-top: 8px;
        line-height: 16px;
        color: var(--di-text-muted, #757575);
    }
    .di-update-state--read {
        position: absolute;
        width: 1px;
        height: 1px;
        margin: 0;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }
    button.di-update-again,
    a.di-update-install {
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 26px;
        line-height: 16px;
        white-space: nowrap;
    }
    button.di-update-again {
        background: none;
        border: 1px solid var(--di-border-input, #dddddd);
        color: var(--di-text, #333333);
    }
    /* Danbooru's own hover for a button is of the site's theme. */
    button.di-update-again:not(:disabled):hover {
        background: var(--di-bg-tertiary, #f0f0f0);
        box-shadow: none;
    }
    button.di-update-again[aria-disabled="true"] {
        opacity: 0.5;
        cursor: default;
    }
    a.di-update-install,
    a.di-update-install:visited,
    a.di-update-install:hover,
    a.di-update-install:active {
        background: var(--di-btn-active-bg, #005ac3);
        border: 1px solid var(--di-btn-active-bg, #005ac3);
        color: var(--di-btn-active-text, #ffffff);
        text-decoration: none;
    }
    a.di-update-install[href]:hover {
        filter: brightness(1.1);
    }
    /* Nothing newer to install: as Save while nothing is changed. */
    a.di-update-install:not([href]) {
        opacity: 0.4;
        cursor: not-allowed;
    }
    .di-update-notes {
        display: inline-block;
        margin-left: 4px;
    }
    .di-update-notes[hidden] {
        display: none;
    }
    a.di-update-notes,
    a.di-update-notes:visited,
    a.di-update-notes:hover,
    a.di-update-notes:active {
        color: var(--di-link, #0075f8);
    }
    .di-update-host {
        position: relative;
    }
    .di-update-dot {
        position: absolute;
        top: -2px;
        right: -4px;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #d73a49;
    }
    /* Taller than the screen's room for it (ui/popover-utils.ts). */
    .di-popover--scrolls {
        overflow-y: auto;
        overscroll-behavior: contain;
    }
    /* Popover Save/Cancel action row (shared: UserAnalyticsApp sync popover
       + TagAnalyticsApp settings popover). Save commits all edits at once;
       Cancel (or outside click) discards them. */
    .di-popover-actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
        margin-top: 12px;
        padding-top: 8px;
        border-top: 1px solid var(--di-border-light, #eeeeee);
    }
    .di-popover-btn {
        border-radius: 4px;
        cursor: pointer;
        padding: 4px 12px;
        font-size: 11px;
        font-weight: 600;
    }
    .di-popover-btn-save {
        background: #006e19;
        border: 1px solid #006e19;
        color: #ffffff;
    }
    .di-popover-btn-save:disabled {
        opacity: 0.4;
        cursor: not-allowed;
    }
    .di-popover-btn-cancel {
        background: none;
        border: 1px solid #dc3545;
        color: #dc3545;
    }
    /* On the dark popover that red is 3.8:1; Danbooru's red-4 is 5.6:1. */
    [data-di-theme="dark"] .di-popover-btn-cancel {
        border-color: #ff5a5b;
        color: #ff5a5b;
    }

    /* Tag analytics entry button (icon-container in createButton) */
    .di-tag-analytics-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        background: var(--di-bg-secondary, #f9f9f9);
        border: 1px solid var(--di-border, #e1e4e8);
        border-radius: 6px;
        transition: all 0.2s;
    }
    /* The button stands on Danbooru's page, outside our themed containers. */
    body[data-di-page-theme="dark"] .di-tag-analytics-icon {
        background: #2a2a44;
        border-color: #3a3a55;
    }

    /* Modal scaffold (createModal) */
    #tag-analytics-modal > div {
        /* As the user dashboard's window looks: a grey behind white cards. */
        background: var(--di-window, #e8e8ea);
        border-radius: 8px;
        width: 80%;
        max-width: 800px;
        /* 100dvh handles iOS address-bar collapse; replaces 90vh which left
           a gap that exposed the underlying profile page. */
        max-height: 100dvh;
        position: relative;
        display: flex;
        flex-direction: column;
    }
    /* A <button>, as the user dashboard's: the id outranks Danbooru's
       button rules, whose padding would lay it over the control beside it.
       It stands in the gap .di-tag-header-controls leaves, clear of a
       scrollbar. */
    button#tag-analytics-close {
        position: absolute;
        top: 14px;
        right: 17px;
        width: 30px;
        height: 30px;
        padding: 0;
        margin: 0;
        background: none;
        border: 0;
        border-radius: 0;
        box-shadow: none;
        color: var(--di-text, #333);
        font-family: inherit;
        font-size: 24px;
        line-height: 1;
        cursor: pointer;
        z-index: 10;
    }
    #tag-analytics-content {
        padding: 20px;
        overflow-y: auto;
        flex: 1;
        min-height: 0;
        -webkit-overflow-scrolling: touch;
    }

    /* Dashboard header (buildDashboardHeader) */
    .di-tag-header {
        border-bottom: 1px solid var(--di-border-light, #eeeeee);
        padding-bottom: 15px;
        margin-bottom: 20px;
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 10px;
    }
    /* Beside the window's close button. */
    .di-tag-header-controls {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: -6px 34px 0 0;
        white-space: nowrap;
    }
    /* The tag's name, in Danbooru's colour of its category. */
    .di-tag-title {
        margin: 0 0 5px 0;
        font-size: var(--text-xl, 21px);
        color: var(--di-text, #333333);
    }
    .di-tag-title[data-category="1"] { color: #c00004; }
    .di-tag-title[data-category="3"] { color: #a800aa; }
    .di-tag-title[data-category="4"] { color: #008a24; }
    [data-di-theme="dark"] .di-tag-title[data-category="1"] { color: #ff8a8b; }
    [data-di-theme="dark"] .di-tag-title[data-category="3"] { color: #c797ff; }
    [data-di-theme="dark"] .di-tag-title[data-category="4"] { color: #35c64a; }
    .di-tag-pie-counting {
        text-transform: none;
        letter-spacing: normal;
    }
    .di-tag-pie-counting,
    .di-tag-refreshing {
        font-size: var(--text-xs, 11px);
        font-weight: normal;
        color: var(--di-text-secondary, #666666);
    }
    .di-tag-header-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
    }
    .di-category-badge {
        background: var(--di-btn-bg, #eeeeee);
        padding: 2px 8px;
        border-radius: 4px;
        font-size: 0.8em;
        color: var(--di-btn-text, #555555);
    }
    .di-tag-header-date {
        font-size: 0.9em;
        color: var(--di-text-secondary, #666666);
        white-space: nowrap;
    }
    .di-tag-header-date-updated {
        border-left: 1px solid var(--di-border-input, #dddddd);
        padding-left: 10px;
    }
    /* On a line of its own the divider would divide nothing. */
    @media (max-width: 600px) {
        .di-tag-header-date-updated { border-left: none; padding-left: 0; }
    }
    .di-tag-header-nsfw {
        display: flex;
        align-items: center;
        font-size: 0.9em;
        color: var(--di-btn-text, #555555);
        cursor: pointer;
        user-select: none;
    }
    .di-tag-header-nsfw input[type="checkbox"] {
        margin-right: 6px;
    }

    /* NSFW monitor cards (latest / trending / trending NSFW).
       The :not(.di-milestone-card) carve-out mirrors the existing mobile
       override at line 773: milestone cards re-use .di-nsfw-monitor only for
       the shared NSFW visibility logic (data-rating attribute), but their
       layout is block-style with an absolute-positioned thumbnail, not the
       column-thumb pattern of latest/trending cards. */
    .di-nsfw-monitor:not(.di-milestone-card) {
        display: flex;
        flex-direction: column;
        align-items: center;
        width: 106px;
        flex-shrink: 0;
    }
    #trending-post-nsfw {
        display: none;
    }
    .di-nsfw-monitor-thumb {
        padding: 2px;
        border-radius: 4px;
        background: var(--di-bg, #ffffff);
        width: 100%;
        aspect-ratio: 1/1;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
    }
    .di-nsfw-monitor-thumb-latest {
        border: 1px solid var(--di-border-input, #dddddd);
    }
    .di-nsfw-monitor-thumb-trending {
        border: 1px solid #ffd700;
        box-shadow: 0 0 5px rgba(255, 215, 0, 0.3);
    }
    .di-nsfw-monitor-thumb-trending-nsfw {
        border: 1px solid #ff4444;
        box-shadow: 0 0 5px rgba(255, 0, 0, 0.3);
    }
    .di-nsfw-monitor-thumb a {
        display: block;
        width: 100%;
        height: 100%;
    }
    .di-nsfw-monitor-thumb img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    .di-nsfw-monitor-label {
        font-size: 0.8em;
        font-weight: bold;
        color: var(--di-btn-text, #555555);
        margin-top: 5px;
    }
    .di-nsfw-monitor-label-trending {
        font-size: 0.75em;
        font-weight: bold;
        color: var(--di-tag-trending, #8a6100);
        margin-top: 5px;
    }
    .di-nsfw-monitor-label-trending-nsfw {
        font-size: 0.75em;
        font-weight: bold;
        color: var(--di-status-error, #cc0000);
        margin-top: 5px;
    }
    .di-nsfw-monitor-sublabel {
        font-size: 0.7em;
        color: var(--di-text-faint, #999999);
    }

    /* Main grid: summary card + distribution card (buildMainGrid) */
    .di-summary-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 15px;
        margin-bottom: 30px;
    }
    .di-summary-card {
        position: relative;
    }
    .di-summary-card-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
    }
    .di-summary-stat-value {
        font-size: 2.2em;
        font-weight: bold;
        color: var(--di-link, #007bff);
        line-height: 1.1;
    }
    .di-summary-stat-trend {
        font-size: 0.8em;
        color: #28a745;
        margin-top: 5px;
    }
    .di-summary-stat-trend-meta {
        color: var(--di-text-faint, #999999);
        font-weight: normal;
    }
    .di-summary-card-thumbs {
        display: flex;
        gap: 10px;
        flex-wrap: wrap;
        justify-content: flex-end;
    }

    /* -- User dashboard widgets (apps/dashboard-widget.ts, apps/user-widgets/) --
       Every user dashboard text size is one of
       Danbooru's steps, var(--text-xxs … --text-xxl), with the step's px as
       the fallback for a page without Danbooru's stylesheet. A
       grid row of half-width widgets; every row goes to one column at
       768px and below (the mobile rules). */
    /* Cards stand 15px apart, and a title 30px under the card before it:
       the space is the list's, so any order of the widgets keeps it. */
    .di-widget-list {
        display: flex;
        flex-direction: column;
        gap: 15px;
    }
    .di-widget-list > :not(.di-widget-row, :first-child):has(.di-section-head) {
        padding-top: 15px;
    }
    /* A widget that has drawn nothing gives its gap back. It stays in the
       flow: a chart about to be drawn measures its width there. */
    .di-widget-list > :empty {
        margin-top: -15px;
    }
    .di-widget-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 15px;
    }
    /* User dashboard Milestones (apps/user-widgets/milestones-render.ts). The
       grid keeps its initial max-height inline (the toggle writes it later)
       and the toggle button keeps background / display inline. */
    .di-milestones-controls {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    select.di-milestones-step {
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 4px;
        padding: 2px 4px;
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #666);
        background-color: var(--di-bg-tertiary, #f0f0f0);
    }
    button.di-milestones-toggle {
        border: none;
        color: var(--di-link, #007bff);
        cursor: pointer;
        font-size: var(--text-sm, 12px);
    }
    .di-milestones-empty {
        color: var(--di-text-muted, #888);
        font-size: var(--text-sm, 12px);
    }
    .di-milestones-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: 10px;
        overflow: hidden;
        transition: max-height 0.3s ease;
    }
    /* Link: Danbooru's a:visited / a:hover / a:active outrank a single class. */
    a.di-milestones-card,
    a.di-milestones-card:visited,
    a.di-milestones-card:hover,
    a.di-milestones-card:active {
        display: flex;
        justify-content: space-between;
        align-items: center;
        text-decoration: none;
        color: inherit;
        background: var(--di-chart-bg, #fff);
        border: 1px solid var(--di-border-light, #eee);
        border-radius: 6px;
        padding: 10px;
    }
    .di-milestones-id {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #888);
        letter-spacing: 0.5px;
    }
    .di-milestones-type {
        font-size: var(--text-lg, 16px);
        font-weight: bold;
        color: var(--di-link, #007bff);
        margin-top: 4px;
    }
    .di-milestones-date {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-secondary, #666);
        margin-top: 2px;
    }
    .di-milestones-score {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-faint, #999);
        margin-top: 4px;
    }
    .di-milestones-thumb {
        width: 60px;
        height: 60px;
        margin-left: 10px;
        flex-shrink: 0;
        background: var(--di-bg-tertiary, #f0f0f0);
        border-radius: 4px;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .di-milestones-thumb-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    .di-milestones-next {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: var(--di-bg-tertiary, #f0f0f0);
        border: 1px dashed var(--di-border-input, #ddd);
        border-radius: 6px;
        padding: 10px;
        color: var(--di-text-secondary, #666);
    }
    .di-milestones-next-label {
        font-size: var(--text-xxs, 9px);
        color: var(--di-text-secondary, #666);
        letter-spacing: 0.5px;
        text-transform: uppercase;
    }
    .di-milestones-next-value {
        font-size: var(--text-lg, 16px);
        font-weight: bold;
        color: var(--di-text-secondary, #666);
        margin-top: 4px;
    }
    .di-milestones-next-remaining {
        font-size: var(--text-xs, 11px);
        color: var(--di-chart-axis-secondary, #666);
        margin-top: 6px;
    }
    .di-milestones-next-progress {
        margin-top: 8px;
    }
    .di-milestones-next-track {
        height: 6px;
        background: var(--di-border-light, #eee);
        border-radius: 3px;
        overflow: hidden;
    }
    .di-milestones-next-fill {
        height: 100%;
        background: var(--di-link, #007bff);
    }
    .di-milestones-next-pct {
        font-size: var(--text-xxs, 9px);
        color: var(--di-text-secondary, #666);
        margin-top: 3px;
        text-align: right;
    }
    .di-widget-card--column {
        display: flex;
        flex-direction: column;
    }
    .di-widget-card--row {
        display: flex;
        align-items: flex-start;
    }

    /* Popular Post (apps/user-widgets/popular-render.ts). background / color of
       the tab buttons and of the icon buttons stay inline (Danbooru's
       button hover rule; the tabs are also restyled by updateTabs), and so
       does display on the elements a mode switch shows and hides.
       .di-popular-tabs .di-popular-tab (0,2,0) outranks the phone
       .top-post-tab rule (0,1,0, no !important). A focusable control's
       rule names its element (select.di-…, button.di-…): Danbooru's
       :focus-visible (0,1,0) sets outline and border-color and would beat
       a bare class. */
    .di-popular-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 10px;
    }
    .di-popular-picker {
        font-size: var(--text-sm, 12px);
        color: var(--di-chart-axis-secondary, #666);
        letter-spacing: 0.5px;
        display: flex;
        align-items: center;
        gap: 5px;
    }
    select.di-popular-select {
        border: none;
        background: transparent;
        color: var(--di-chart-axis-secondary, #666);
        cursor: pointer;
        text-transform: uppercase;
        font-size: var(--text-sm, 12px);
        outline: none;
    }
    button.di-popular-icon-btn {
        border: none;
        cursor: pointer;
        padding: 0 4px;
        filter: grayscale(100%);
        opacity: 0.6;
    }
    button.di-popular-icon-btn--refresh {
        font-size: var(--text-md, 14px);
        margin-left: 5px;
    }
    button.di-popular-icon-btn--link {
        font-size: var(--text-md, 14px);
        margin-left: 2px;
        color: var(--di-text-secondary, #666);
        opacity: 1;
    }
    .di-popular-tabs {
        display: flex;
        gap: 0px;
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 6px;
        overflow: hidden;
    }
    .di-popular-tabs .di-popular-tab {
        border: none;
        padding: 2px 8px;
        font-size: var(--text-xs, 11px);
        cursor: pointer;
        transition: background 0.5s, color 0.5s;
    }
    .di-popular-tabs .di-popular-tab--sep {
        border-left: 1px solid var(--di-border-input, #ddd);
    }
    .di-popular-loading {
        color: var(--di-chart-axis-secondary, #666);
        font-size: var(--text-sm, 12px);
    }
    .di-popular-empty {
        color: var(--di-text-muted, #888);
        padding: 20px 0;
    }
    .di-popular-layout {
        display: flex;
        gap: 15px;
        align-items: flex-start;
    }
    .di-popular-thumb {
        display: block;
        width: 150px;
        height: 150px;
        flex-shrink: 0;
        background: var(--di-bg-tertiary, #f0f0f0);
        border-radius: 4px;
        overflow: hidden;
        position: relative;
    }
    .di-popular-thumb-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
    .di-popular-info {
        flex: 1;
    }
    .di-popular-title {
        font-weight: bold;
        font-size: var(--text-lg, 16px);
        color: var(--di-link, #007bff);
        margin-bottom: 4px;
    }
    /* Link: Danbooru's a:visited / a:hover / a:active outrank a single class. */
    a.di-popular-title-link,
    a.di-popular-title-link:visited,
    a.di-popular-title-link:hover,
    a.di-popular-title-link:active {
        text-decoration: none;
        color: inherit;
    }
    .di-popular-details {
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #666);
        line-height: 1.5;
    }
    a.di-popular-uploader {
        font-weight: bold;
        text-decoration: none;
        overflow-wrap: anywhere;
    }
    a.di-popular-uploader:hover {
        text-decoration: underline;
    }
    .di-popular-tags {
        margin-top: 8px;
        border-top: 1px solid var(--di-border-light, #eee);
        padding-top: 6px;
    }
    a.di-popular-tag,
    a.di-popular-tag:visited,
    a.di-popular-tag:hover,
    a.di-popular-tag:active {
        color: var(--di-cat-artist, #a00);
        text-decoration: none;
        /* A tag has no space to break at. */
        overflow-wrap: anywhere;
    }
    a.di-popular-tag.di-popular-tag--copyright {
        color: var(--di-cat-copyright, #a800aa);
    }
    /* Darker than the Tag Cloud's green, which is 3:1 on white: this is
       small text. */
    a.di-popular-tag.di-popular-tag--character {
        color: var(--di-cat-character, #006e19);
    }
    a.di-popular-tag:hover {
        text-decoration: underline;
    }
    /* Scatter plot (apps/user-widgets/scatter-render.ts). What stays inline: the
       display of the downvote bar, reset button, year label, Y=10 hit area
       and tooltip, selection box, range label and popover (all written
       later), the rating dots' colour, the downvote buttons' border /
       background / color / cursor (disabled state, borderColor written
       later), the toggle buttons' and reset button's background and the
       popover's close / load-more button backgrounds (Danbooru's button
       hover rule). Buttons name their element (button.di-…): Danbooru's
       :focus-visible (0,1,0) sets outline and border-color and
       would beat a bare class. The phone rules on .di-scatter-toggle /
       -filter / -downvote win over these with !important. */
    .di-scatter-box {
        position: relative;
    }
    .di-scatter-toggle-bar {
        position: absolute;
        top: 15px;
        left: 15px;
        z-index: 5;
        display: flex;
        gap: 10px;
        font-size: var(--text-sm, 12px);
    }
    button.di-scatter-toggle-btn {
        border: 1px solid var(--di-border-input, #d0d7de);
        border-radius: 20px;
        padding: 2px 10px;
        cursor: pointer;
        transition: all 0.2s;
        font-size: var(--text-sm, 12px);
        display: flex;
        align-items: center;
        gap: 5px;
    }
    /* A key that is on or off, as the ratings are: no pill. */
    button.di-scatter-band-btn {
        display: flex;
        align-items: center;
        gap: 5px;
        margin-left: 6px;
        padding: 2px 4px;
        border: none;
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
        cursor: pointer;
    }
    button.di-scatter-band-btn[aria-pressed="false"] .di-scatter-band-swatch {
        color: var(--di-text-faint, #999);
        opacity: 0.6;
    }
    .di-scatter-band-swatch {
        color: var(--di-link, #007bff);
        display: inline-block;
        width: 14px;
        height: 8px;
        border-radius: 2px;
        background: color-mix(in srgb, currentColor 30%, transparent);
        border-top: 2px solid currentColor;
        border-bottom: none;
        box-sizing: border-box;
    }
    .di-scatter-toggle-help {
        cursor: help;
        font-size: var(--text-xs, 11px);
        opacity: 0.8;
    }
    .di-scatter-downvote-bar {
        position: absolute;
        top: 45px;
        right: 15px;
        z-index: 5;
        align-items: center;
        gap: 5px;
        background: var(--di-bg-glass, rgba(255, 255, 255, 0.9));
        padding: 2px 8px;
        border-radius: 12px;
        border: 1px solid var(--di-border-light, #eee);
    }
    .di-scatter-downvote-label {
        font-size: var(--text-xs, 11px);
        margin-right: 3px;
    }
    button.di-scatter-downvote-btn {
        border-radius: 12px;
        padding: 1px 8px;
        font-size: var(--text-xs, 11px);
        transition: all 0.2s;
    }
    /* Lies in the canvas's blank bottom, under the years, and leaves the
       clicks on those to the canvas. */
    .di-scatter-foot {
        position: relative;
        z-index: 5;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 10px;
        min-height: 17px;
        margin-top: -26px;
        font-size: var(--text-sm, 12px);
        color: var(--di-text-muted, #666);
        pointer-events: none;
    }
    .di-scatter-lines {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 14px;
        margin-left: auto;
    }
    .di-scatter-line-key {
        display: inline-flex;
        align-items: center;
        gap: 6px;
    }
    .di-scatter-line-mark {
        height: 12px;
        border-left: 2px dashed;
        forced-color-adjust: none;
    }
    button.di-scatter-reset {
        margin: -3px 0;
        pointer-events: auto;
        border: 1px solid var(--di-border-input, #ddd);
        color: var(--di-text, #333);
        border-radius: 4px;
        padding: 2px 8px;
        cursor: pointer;
        font-size: var(--text-xs, 11px);
    }
    .di-scatter-year {
        font-weight: bold;
        color: var(--di-text, #333);
    }
    .di-scatter-filter-bar {
        position: absolute;
        top: 15px;
        right: 15px;
        z-index: 5;
        background: var(--di-bg-glass, rgba(255, 255, 255, 0.9));
        padding: 2px 8px;
        border-radius: 12px;
        border: 1px solid var(--di-border-light, #eee);
        display: flex;
        align-items: center;
        gap: 15px;
    }
    .di-scatter-count {
        font-size: var(--text-sm, 12px);
        font-weight: bold;
        color: var(--di-text, #333);
        margin-right: 5px;
    }
    .di-scatter-rating {
        display: flex;
        align-items: center;
        cursor: pointer;
        user-select: none;
        gap: 4px;
    }
    .di-scatter-rating-label {
        font-weight: normal;
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
    }
    .di-scatter-rating-dot {
        width: 16px;
        height: 16px;
        border-radius: 50%;
        box-shadow: 0 1px 3px var(--di-shadow, rgba(0,0,0,0.2));
        transition: background 0.3s, transform 0.3s;
    }
    .di-scatter-canvas-box {
        width: 100%;
        height: 300px;
        position: relative;
    }
    .di-scatter-canvas {
        width: 100%;
        height: 100%;
    }
    .di-scatter-overlay {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
    }
    .di-scatter-overlay-line {
        position: absolute;
        width: 4px;
        cursor: help;
        pointer-events: auto;
    }
    .di-scatter-y10-hit {
        position: absolute;
        left: 0;
        width: 36px;
        height: 18px;
        cursor: pointer;
        z-index: 6;
    }
    .di-scatter-grid-hits {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: 6;
    }
    .di-scatter-grid-hit {
        position: absolute;
        left: 0;
        height: 18px;
        pointer-events: auto;
        cursor: pointer;
    }
    .di-scatter-y10-tooltip {
        position: absolute;
        background: rgba(30,30,30,0.95);
        color: #fff;
        padding: 10px 14px;
        border-radius: 6px;
        font-size: var(--text-sm, 12px);
        z-index: 10001;
        box-shadow: 0 4px 12px rgba(0,0,0,0.2);
        min-width: 200px;
    }
    .di-scatter-y10-title {
        font-weight: bold;
        margin-bottom: 6px;
        border-bottom: 1px solid rgba(255,255,255,0.2);
        padding-bottom: 4px;
    }
    .di-scatter-y10-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
    }
    .di-scatter-y10-row--spaced {
        margin-bottom: 4px;
    }
    .di-scatter-y10-label {
        color: #ccc;
    }
    /* Link: Danbooru's a:visited / a:hover / a:active outrank a single class. */
    a.di-scatter-y10-link,
    a.di-scatter-y10-link:visited,
    a.di-scatter-y10-link:hover,
    a.di-scatter-y10-link:active {
        color: #5dade2;
        font-weight: bold;
        text-decoration: none;
    }
    .di-scatter-selection {
        position: absolute;
        border: 1px dashed #007bff;
        background-color: rgba(0, 123, 255, 0.2);
        pointer-events: none;
    }
    .di-scatter-range-label {
        position: absolute;
        top: -38px;
        left: 0;
        right: 0;
        text-align: center;
        font-size: var(--text-xs, 11px);
        color: #fff;
        background: rgba(0,0,0,0.75);
        padding: 3px 10px;
        border-radius: 4px;
        pointer-events: none;
        white-space: nowrap;
        width: fit-content;
        margin: 0 auto;
        line-height: 1.5;
    }
    .di-scatter-progress {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-secondary, #666);
        margin-left: 6px;
    }
    .di-scatter-popover {
        position: fixed;
        z-index: 10000;
        background: var(--di-bg, #fff);
        border: 1px solid var(--di-border, #e1e4e8);
        border-radius: 4px;
        box-shadow: 0 4px 12px var(--di-shadow, rgba(0,0,0,0.2));
        max-height: 300px;
        width: 320px;
        flex-direction: column;
        font-family: sans-serif;
        color: var(--di-text, #333);
    }
    .di-scatter-pop-item {
        padding: 8px 15px;
        border-bottom: 1px solid var(--di-table-border, #f0f0f0);
        display: flex;
        align-items: center;
        cursor: pointer;
        transition: bg 0.2s;
    }
    .di-scatter-pop-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        margin-right: 10px;
    }
    .di-scatter-pop-id {
        width: 60px;
        color: var(--di-link, #007bff);
        font-weight: 500;
        font-size: var(--text-sm, 12px);
        margin-right: 10px;
    }
    .di-scatter-pop-date {
        flex: 1;
        color: var(--di-text-secondary, #666);
        font-size: var(--text-sm, 12px);
    }
    .di-scatter-pop-val {
        font-weight: bold;
        color: var(--di-text, #333);
        font-size: var(--text-sm, 12px);
    }
    .di-scatter-pop-head {
        padding: 10px 15px;
        background: var(--di-bg-secondary, #f9f9f9);
        border-bottom: 1px solid var(--di-border-light, #eee);
        display: flex;
        justify-content: space-between;
        align-items: start;
    }
    .di-scatter-pop-head-col {
        display: flex;
        flex-direction: column;
    }
    .di-scatter-pop-range {
        font-weight: 600;
        font-size: var(--text-sm, 12px);
        color: var(--di-text, #333);
    }
    .di-scatter-pop-sub {
        font-size: var(--text-xs, 11px);
        color: var(--di-text-secondary, #666);
        margin-top: 2px;
    }
    .di-scatter-pop-head-side {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-top: 2px;
    }
    .di-scatter-pop-count {
        font-size: var(--text-sm, 12px);
        color: var(--di-text-muted, #888);
    }
    button.di-scatter-pop-close {
        border: none;
        color: var(--di-text-faint, #999);
        font-size: var(--text-lg, 16px);
        cursor: pointer;
        line-height: 1;
        padding: 0;
    }
    .di-scatter-pop-list {
        flex: 1;
        overflow-y: auto;
    }
    .di-scatter-pop-more {
        padding: 10px;
        text-align: center;
        border-top: 1px solid var(--di-border-light, #eee);
        background: var(--di-bg, #fff);
    }
    button.di-scatter-pop-more-btn {
        width: 100%;
        padding: 6px;
        border: none;
        border-radius: 4px;
        color: var(--di-text-secondary, #666);
        cursor: pointer;
        font-size: var(--text-sm, 12px);
    }
    .di-pie-host {
        color: var(--di-text-muted, #888);
    }
    .di-card-body {
        flex: 1;
        min-width: 0;
    }
    .di-card-detail {
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #666);
    }
    .di-card-muted {
        color: var(--di-text-muted, #888);
    }
    .di-detail-column {
        display: flex;
        flex-direction: column;
        gap: 4px;
        border-left: 2px solid var(--di-border-light, #eee);
        padding-left: 12px;
    }
    /* The timeline takes the height its row has and asks for little itself:
       a long one scrolls instead of stretching the card beside it. */
    .di-history-host > .di-card-body,
    .di-history-host .di-card-detail {
        display: flex;
        flex-direction: column;
    }
    .di-history-host > .di-card-body {
        align-self: stretch;
    }
    .di-history-host .di-card-detail,
    .di-history-host .di-user-history-wrap {
        flex: 1;
    }
    .di-history-host .di-user-history-wrap {
        min-height: 92px;
    }
    .di-user-history-timeline {
        position: absolute;
        inset: 0;
        overflow-y: auto;
    }
    /* Rows keep their height; the box scrolls. */
    .di-user-history-timeline > .di-timeline-row {
        flex-shrink: 0;
    }
    .di-uploads-card {
        overflow: hidden;
        position: relative;
        min-height: 106px;
    }
    .di-uploads-stack {
        position: relative;
        flex-grow: 1;
        display: grid;
        height: 100%;
    }
    .di-uploads-number {
        font-size: var(--text-xl, 21px);
        font-weight: bold;
        color: var(--di-text, #333);
    }
    /* The line at its left stands between a number and its details. */
    .di-uploads-detail--bare .di-detail-column {
        border-left: none;
        padding-left: 0;
    }
    .di-upload-card-pane {
        grid-area: 1 / 1;
    }
    .di-upload-card-inner {
        display: flex;
        align-items: center;
        gap: 12px;
    }
    /* -- Dashboard credit footer (ui/dashboard-footer.ts), both dashboards --
       A link's colour is set for :visited, :hover and :active too:
       Danbooru's a:visited / a:hover rules outrank a single class. */
    .di-dashboard-footer {
        margin-top: 30px;
        padding: 16px 0 8px;
        border-top: 1px solid var(--di-border-light, #eee);
        text-align: center;
        font-size: 11px;
        color: var(--di-text-secondary, #666);
        line-height: 1.5;
    }
    a.di-dashboard-footer-link,
    a.di-dashboard-footer-link:visited,
    a.di-dashboard-footer-link:hover,
    a.di-dashboard-footer-link:active {
        color: var(--di-text-secondary, #666);
        text-decoration: none;
    }
    .di-dashboard-footer-sep {
        margin: 0 6px;
        opacity: 0.6;
    }
    .di-dashboard-footer-note {
        margin-top: 4px;
    }
    .di-distribution-card {
        min-height: 180px;
        position: relative;
        display: flex;
        flex-direction: column;
    }
    .di-distribution-tabs {
        margin-bottom: 10px;
    }
    #status-pie-chart-wrapper {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        opacity: 0;
        transition: opacity 0.5s;
    }
    #status-pie-chart {
        width: 120px;
        height: 120px;
        flex-shrink: 0;
    }
    #status-pie-legend {
        margin-left: 15px;
        flex: 1;
        min-width: 140px;
        /* Ten slices and Others. */
        max-height: 200px;
        overflow-y: auto;
        padding-right: 10px;
        display: grid;
        grid-template-columns: 10px minmax(0, 1fr) auto;
        gap: 4px 8px;
        align-items: center;
        font-size: var(--text-sm, 12px);
        color: var(--di-text-secondary, #666666);
    }
    .di-tag-pie-swatch {
        width: 10px;
        height: 10px;
        border-radius: 2px;
    }
    #status-pie-legend .di-tag-pie-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: inherit;
        text-decoration: none;
    }
    .di-tag-pie-share {
        padding-left: 10px;
        text-align: right;
        color: var(--di-text, #333333);
    }
    #status-pie-loading {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        color: var(--di-text-muted, #888888);
        font-size: 0.8em;
    }

    /* User rankings section (buildRankingsSection) */
    .di-rankings-section {
        margin-bottom: 30px;
    }
    .di-rank-tabs {
        display: flex;
        gap: 4px;
    }
    /* The chosen look of every tab (.di-pie-tab.active). */
    button.rank-tab {
        border: none;
        border-radius: 12px;
        background: var(--di-btn-bg, #eeeeee);
        color: var(--di-btn-text, #555555);
        font-size: var(--text-xs, 11px);
        cursor: pointer;
        padding: 5px 10px;
    }
    button.rank-tab[aria-pressed="true"],
    button.rank-tab[aria-pressed="true"]:not(:disabled):hover {
        background: var(--di-btn-active-bg, #005ac3);
        color: var(--di-btn-active-text, #ffffff);
    }
    #ranking-container {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 15px;
    }

    /* Top Artists + Popular Posts row (apps/tag-widgets/). Two halves
       after User Rankings; one column at 768px and below (media rule). */
    .di-tag-widget-row {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 15px;
        margin-bottom: 30px;
    }
    .di-tag-widget-row:empty {
        display: none;
    }
    /* An artist's page has no Top Artists beside Popular Posts. */
    .di-tag-widget:only-child {
        grid-column: 1 / -1;
    }
    .di-tag-widget > .di-card-sm {
        height: 100%;
        box-sizing: border-box;
    }
    .di-top-artist-row {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        font-size: var(--text-sm, 12px);
        padding: 3px 5px;
        border-bottom: 1px solid var(--di-border-light, #f5f5f5);
        background: linear-gradient(90deg, var(--di-ranking-row-fill, rgba(0,0,0,0.06)) var(--di-row-fill, 0%), transparent var(--di-row-fill, 0%));
    }
    .di-top-artist-name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
    }
    a.di-top-artist-link,
    a.di-top-artist-link:visited,
    a.di-top-artist-link:hover,
    a.di-top-artist-link:active {
        color: var(--di-artist, #c00004);
        text-decoration: none;
    }
    a.di-top-artist-link:hover {
        text-decoration: underline;
    }
    .di-top-artist-count {
        flex-shrink: 0;
        color: var(--di-chart-axis-secondary, #666);
    }
    .di-top-artist-share {
        color: var(--di-text-muted, #757575);
    }
    .di-top-artists-note {
        margin-top: 6px;
        font-size: var(--text-xs, 11px);
        color: var(--di-text-muted, #757575);
    }
    .di-top-artists-empty {
        text-align: center;
        color: var(--di-text-muted, #757575);
        font-size: var(--text-sm, 12px);
        padding: 20px 8px;
    }
    /* The four rating tabs go under the menu, at the right, where a
       narrow card has no room for both in a line. */
    .di-tag-popular-head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 6px 8px;
        margin-bottom: 10px;
    }
    .di-tag-popular-picker {
        display: flex;
        align-items: center;
        gap: 4px;
    }
    .di-tag-popular [hidden] {
        display: none;
    }
    button.di-tag-popular-icon,
    a.di-tag-popular-icon,
    a.di-tag-popular-icon:visited,
    a.di-tag-popular-icon:hover,
    a.di-tag-popular-icon:active {
        border: none;
        background: transparent;
        cursor: pointer;
        padding: 0 4px;
        font-size: var(--text-md, 14px);
        color: var(--di-chart-axis-secondary, #666);
        text-decoration: none;
    }
    /* Over Danbooru's hover rule for buttons (0,2,1), as the year buttons. */
    .di-tag-popular-head button.di-tag-popular-icon:hover,
    .di-tag-popular-head button.di-tag-popular-icon:active {
        background: transparent;
        box-shadow: none;
        color: var(--di-text, #333);
    }
    .di-tag-popular-tabs {
        display: flex;
        flex: none;
        margin-left: auto;
        border: 1px solid var(--di-border-input, #ddd);
        border-radius: 6px;
        overflow: hidden;
    }
    .di-tag-popular-tabs button.di-tag-popular-tab {
        border: none;
        padding: 2px 8px;
        font-size: var(--text-xs, 11px);
        cursor: pointer;
        background: var(--di-bg-tertiary, #f0f0f0);
        color: var(--di-text, #333);
    }
    .di-tag-popular-tabs button.di-tag-popular-tab + button.di-tag-popular-tab {
        border-left: 1px solid var(--di-border-input, #ddd);
    }
    .di-tag-popular-tabs button.di-tag-popular-tab[aria-pressed="true"] {
        background: var(--di-btn-active-bg, #005ac3);
        color: var(--di-btn-active-text, #fff);
    }
    .di-tag-popular-content--loading {
        opacity: 0.5;
    }
    .di-tag-popular .di-popular-thumb {
        width: 130px;
        height: 130px;
    }

    /* Milestones + charts containers (buildBottomSections) */
    #tag-analytics-milestones {
        margin-bottom: 30px;
        display: none;
    }
    #tag-milestones-toggle {
        background: none;
        border: none;
        color: var(--di-link, #007bff);
        cursor: pointer;
        font-size: 0.9em;
        display: none;
    }
    #milestones-loading {
        color: var(--di-text-secondary, #666666);
        text-align: center;
        padding: 20px;
    }
    .milestones-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: 15px;
        max-height: 120px;
        overflow: hidden;
        transition: max-height 0.3s ease;
    }
    #tag-analytics-charts {
        margin-bottom: 30px;
    }
    #chart-loading {
        color: var(--di-text-secondary, #666666);
        text-align: center;
        padding: 20px;
    }
    #history-chart-monthly {
        width: 100%;
    }

    /* The strip of the whole period over a monthly chart that scrolls
       (ui/period-strip.ts), on both dashboards. */
    .di-period-strip {
        display: block;
        margin-bottom: 4px;
        cursor: pointer;
        touch-action: pan-y;
        user-select: none;
    }
    .di-period-strip-area {
        fill: var(--di-history-total, #c2185b);
        fill-opacity: 0.16;
    }
    .di-period-strip-line {
        fill: none;
        stroke: var(--di-history-total, #c2185b);
        stroke-width: 1.5;
    }
    /* With the running total off, the strip is only the period's outline. */
    .di-period-strip-area,
    .di-period-strip-line {
        transition: fill 0.25s ease, stroke 0.25s ease;
    }
    .di-history--no-total .di-period-strip-area,
    .di-monthly-chart--no-total .di-period-strip-area {
        fill: var(--di-text-muted, #888);
    }
    .di-history--no-total .di-period-strip-line,
    .di-monthly-chart--no-total .di-period-strip-line {
        stroke: var(--di-text-muted, #888);
    }
    .di-period-strip-tick {
        stroke: var(--di-text-muted, #888);
        stroke-opacity: 0.25;
    }
    .di-period-strip-year {
        fill: var(--di-text-secondary, #666);
        font-size: 10px;
    }
    .di-period-strip-window {
        fill: var(--di-link, #007bff);
        fill-opacity: 0.1;
        stroke: var(--di-link, #007bff);
    }

    /* The Post History chart (apps/tag-history-chart.ts): monthly bars on
       the left axis, the running total over them on the right one, and a
       strip of the whole period above while the bars scroll. */
    .di-history-key {
        color: var(--di-text-secondary, #666);
        font-size: var(--text-sm, 12px);
        font-weight: normal;
        white-space: nowrap;
    }
    .di-history-key-bar,
    .di-history-key-line {
        display: inline-block;
        margin: 0 5px 0 12px;
        vertical-align: middle;
        forced-color-adjust: none;
    }
    .di-history-key-bar {
        width: 10px;
        height: 10px;
        border-radius: 1px;
        background: var(--di-chart-bar, #009be6);
    }
    .di-history-key-line {
        width: 18px;
        border-top: 2px solid var(--di-history-total, #c2185b);
    }
    /* The running total's key is its switch, as on the user dashboard. */
    button.di-history-total-btn {
        margin-left: 8px;
        padding: 2px 4px;
        border: none;
        background: transparent;
        color: inherit;
        font-size: inherit;
        cursor: pointer;
    }
    .di-history-total-btn > .di-history-key-line {
        margin-left: 0;
    }
    .di-history-line,
    .di-history-axis--total svg {
        transition: opacity 0.25s ease;
    }
    .di-history--no-total .di-history-line,
    .di-history--no-total .di-history-axis--total svg {
        opacity: 0;
    }
    .di-history-frame {
        display: flex;
        position: relative;
        width: 100%;
    }
    /* No background: the axes stand beside the scroll box, not over it, and
       the window's colour changes with the season. */
    .di-history-axis {
        flex-shrink: 0;
        z-index: 5;
    }
    .di-history-axis--total {
        color: var(--di-history-total, #c2185b);
    }
    .di-history-axis svg,
    .di-history-scroll svg {
        display: block;
    }
    .di-history-scroll {
        flex: 1;
        min-width: 0;
        overflow-x: auto;
        overflow-y: hidden;
    }
    .di-history-grid {
        stroke-opacity: 0.05;
    }
    .di-history-hit {
        fill: transparent;
        cursor: pointer;
        pointer-events: all;
    }
    .di-history-hit--active {
        fill: rgba(0, 123, 255, 0.05);
    }
    .di-history-bar {
        fill: var(--di-chart-bar, #009be6);
        pointer-events: none;
    }
    .di-history-bar--active {
        fill: var(--di-chart-bar-active, #0081c0);
    }
    .di-history-line {
        fill: none;
        stroke: var(--di-history-total, #c2185b);
        stroke-width: 2;
        stroke-linejoin: round;
        pointer-events: none;
    }
    .di-history-guide,
    .di-history-dot {
        display: none;
        pointer-events: none;
    }
    .di-history-guide {
        stroke: var(--di-text-muted, #888);
        stroke-dasharray: 3 3;
    }
    .di-history-dot {
        fill: var(--di-history-total, #c2185b);
        stroke: var(--di-chart-bg, #fff);
        stroke-width: 2;
    }
    .di-history-mark--shown {
        display: inline;
    }
    .di-milestone-stars a {
        text-decoration: none;
    }
    .di-history-star {
        cursor: pointer;
        pointer-events: all;
    }
    .di-history-star:not(.star-shiny) {
        filter: drop-shadow(0px 1px 1px rgba(0,0,0,0.3));
    }
    .di-history-tooltip {
        position: absolute;
        z-index: 11000;
        opacity: 0;
        pointer-events: none;
        padding: 8px;
        border-radius: 4px;
        background: rgba(0, 0, 0, 0.8);
        color: #fff;
        font-size: var(--text-sm, 12px);
        line-height: 1.5;
        white-space: nowrap;
        transition: opacity 0.15s;
    }
    .di-history-tooltip--shown {
        opacity: 1;
    }
    /* On a phone the tooltip is what a tap opens the month's search from. */
    .di-history-tooltip--touch.di-history-tooltip--shown {
        pointer-events: auto;
        cursor: pointer;
    }

    /* ===== Mobile Responsive ===== */

    @media (max-width: 768px) {
      .di-tag-widget-row {
        grid-template-columns: minmax(0, 1fr);
      }
      /* The pie's two tab rows wrap one after the other on a narrow screen,
         so a row's leftover room is not left empty before the next one. */
      .di-pie-tabs {
        flex-direction: row;
        flex-wrap: wrap;
      }
      .di-pie-tabs-row {
        display: contents;
      }
      #danbooru-grass-modal-window {
        width: 100% !important;
        height: 100% !important;
        max-width: none !important;
        border-radius: 0 !important;
      }
      #danbooru-grass-modal-content {
        padding: 20px !important;
        overflow-y: auto !important;
        -webkit-overflow-scrolling: touch !important;
      }
      #tag-analytics-modal > div {
        width: 100% !important;
        height: 100% !important;
        max-width: none !important;
        max-height: 100vh !important;
        border-radius: 0 !important;
      }
      #tag-analytics-content {
        padding-top: 50px !important;
      }

      /* Pie chart + legend vertical */
      .pie-content {
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .danbooru-grass-legend-scroll {
        margin-left: 0 !important;
        margin-top: 10px !important;
        width: 100% !important;
      }

      /* Summary cards single column. Every user dashboard row of
         half-width widgets too, wherever the layout puts it. The column
         may shrink below a card's widest line, which gives way inside. */
      .di-summary-grid,
      .di-widget-row {
        grid-template-columns: minmax(0, 1fr) !important;
      }

      /* One column: no card beside it to fill, so as tall as its rows. */
      .di-history-host .di-user-history-wrap {
        min-height: 0;
      }
      .di-history-host .di-user-history-timeline {
        position: static;
        max-height: 160px;
      }

      .di-top-post-thumb {
        width: 120px !important;
        height: 120px !important;
      }

      /* Tag analytics header wrap */
      .di-tag-header {
        flex-direction: column !important;
        align-items: flex-start !important;
        gap: 10px !important;
      }

      /* Trending thumbnails smaller (exclude milestone cards) */
      .di-nsfw-monitor:not(.di-milestone-card) {
        width: 60px !important;
      }

      /* Scatter plot controls unstacked */
      .di-scatter-toggle {
        position: static !important;
        margin-bottom: 5px !important;
      }
      .di-scatter-filter {
        position: static !important;
        width: fit-content !important;
        margin: 5px 0 5px auto !important;
      }
      .di-scatter-downvote {
        position: static !important;
        width: fit-content !important;
        margin: 0 0 5px auto !important;
      }

      /* Rankings horizontal swipe */
      #ranking-container {
        display: flex !important;
        overflow-x: auto !important;
        scroll-snap-type: x mandatory !important;
        -webkit-overflow-scrolling: touch !important;
      }
      #ranking-container > .di-card-sm {
        scroll-snap-align: start !important;
        /* Short of the full width: the next list shows at the edge. */
        flex: 0 0 82% !important;
        box-sizing: border-box;
      }

      /* Created tags table scroll */
      .di-created-tags-wrap {
        overflow-x: auto !important;
      }

      /* Grass wrapper: stack vertically on mobile so stats reclaims full width */
      #danbooru-grass-wrapper {
        flex-direction: column !important;
      }
      #danbooru-grass-wrapper > :first-child {
        max-width: 100% !important;
        overflow: visible !important;
      }
      #danbooru-grass-column {
        flex-basis: 100% !important;
      }

      /* Grass containers must not overflow viewport on mobile.
         Inline min-width / padding from graph-renderer.ts assume desktop
         layout; force border-box + clamp so the wrapper's right edge stays
         inside the viewport instead of triggering a body horizontal scroll. */
      #danbooru-grass-column,
      #danbooru-grass-container,
      #danbooru-grass-panel {
        box-sizing: border-box !important;
        min-width: 0 !important;
        max-width: 100% !important;
      }
      #danbooru-grass-container {
        padding: 10px !important;
      }
      #danbooru-grass-panel {
        width: 100% !important;
      }

      /* Grass handles hide on mobile */
      .di-grass-handle {
        display: none !important;
      }

      /* Settings flyout reposition */
      #danbooru-grass-flyout {
        left: auto !important;
        right: 10px !important;
        max-width: calc(100vw - 20px) !important;
      }

      /* Fix 11: Modal content no horizontal scroll */
      #danbooru-grass-modal-content {
        overflow-x: hidden !important;
      }
      #tag-analytics-content {
        overflow-x: hidden !important;
      }

      /* The user dashboard's controls go under its title, as a row of
         their own: beside it the label wrapped, and the reset button stood
         a few pixels under the close button. */
      .di-dash-header {
        flex-direction: column;
        align-items: stretch;
        gap: 10px;
      }
      .di-dash-header > div:first-child {
        padding-right: 44px;
      }
      #analytics-header-controls {
        justify-content: space-between;
      }
      .di-dash-nsfw-label {
        white-space: nowrap;
        min-height: 36px;
      }

      /* A row of their own under the dates. */
      .di-tag-header-controls {
        margin: 0;
      }

      /* The two dashboards' close button stays while the content scrolls
         under it, and there is no margin for it on a phone: a disc of its
         own keeps it readable over a picture or a tab. The disc is drawn
         inside the 44px a finger gets. */
      button#danbooru-grass-modal-close,
      button#tag-analytics-close {
        top: 8px;
        right: 8px;
        width: 44px;
        height: 44px;
        padding: 0;
        font-size: 24px;
        line-height: 1;
        background: radial-gradient(
          circle closest-side,
          var(--di-bg, #ffffff) 80%,
          var(--di-border-input, #dddddd) 82%,
          var(--di-border-input, #dddddd) 86%,
          transparent 88%
        );
      }

      /* Fix 2: TagAnalytics milestones grid - 2 columns on mobile. A
         column may shrink below a card's longest line (an uploader's name,
         cut with an ellipsis): a plain 1fr grew to it and pushed the right
         column past the window's edge. */
      .milestones-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
      }

      /* UserAnalytics milestones: 2 columns on mobile */
      #analytics-milestone-container {
        grid-template-columns: repeat(2, 1fr) !important;
        gap: 6px !important;
      }
      #analytics-milestone-container > a,
      #analytics-milestone-container > .di-next-milestone-card {
        padding: 8px !important;
      }
      /* Only size the thumbnail wrapper (second div), not the text div
         when the thumbnail is hidden for NSFW posts. */
      #analytics-milestone-container > a > div:last-child:not(:first-child) {
        width: 45px !important;
        height: 45px !important;
      }
      /* Fix 10: Created Tags pagination wrap */
      .di-created-tags-wrap > div:last-child {
        flex-wrap: wrap !important;
        justify-content: center !important;
      }
    }

    @media (hover: hover) {
      .di-hover-translate-up:hover { transform: translateY(-3px) !important; }
      .di-hover-scale:hover { transform: scale(1.02) !important; }
      .di-hover-underline:hover { text-decoration: underline !important; }
      .di-hover-text-primary:hover { color: var(--di-link, #007bff) !important; }
      .month-column:hover .column-overlay { fill: rgba(0, 123, 255, 0.05); }
      .month-column:hover .monthly-bar { fill: var(--di-chart-bar-active, #0081c0); }
    }

    @media (pointer: coarse) {
      .di-pie-tab {
        padding: 6px 12px;
        font-size: 13px;
        min-height: 36px;
      }
      button#danbooru-grass-modal-close,
      button#tag-analytics-close {
        min-width: 44px;
        min-height: 44px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      /* Its 44px reach the control beside it from any further in. */
      button#tag-analytics-close {
        top: 8px;
        right: 8px;
      }
      /* Small controls grow to a finger's size (36px). */
      .top-post-tab {
        padding: 4px 12px;
        font-size: 12px;
        min-height: 36px;
      }
      /* These three sit in a line of text: the room to touch reaches over
         the lines above and below instead of pushing them apart, and the
         icons stay together. */
      .di-status-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 36px;
        margin: -10px 0;
      }
      .di-status-layout-dot,
      .di-status-btn > .di-update-dot {
        top: 6px;
        right: 2px;
      }
      a.di-update-install,
      button.di-update-again {
        min-height: 36px;
      }
      /* The room to touch reaches over the lines around it. */
      a.di-update-notes {
        padding: 10px 0;
        margin: -10px 0 -10px 4px;
      }
      .di-scatter-rating,
      .di-monthly-rating {
        min-width: 32px;
        min-height: 36px;
        justify-content: center;
      }
      /* The room to touch reaches into the card's padding, above and at
         the right, so the head stays as tall as its label. */
      .di-ps-detail {
        margin: -14px -10px -7px 0;
      }
      button.di-ps-detail-btn {
        width: 36px;
        height: 36px;
      }
      button.di-ps-detail-item {
        min-height: 40px;
        padding: 8px 20px 8px 12px;
        font-size: var(--text-md, 14px);
      }
      .di-scatter-filter-bar,
      .di-monthly-ratings {
        gap: 6px;
      }
      .di-scatter-downvote-bar {
        top: 60px;
      }
      button.di-scatter-toggle-btn,
      button.di-scatter-band-btn,
      button.di-monthly-total-key,
      button.di-history-total-btn,
      button.di-scatter-downvote-btn,
      button.di-scatter-reset,
      button.di-taste-year,
      button.di-utype-key-item,
      button.di-sig-more,
      button.di-sig-map-toggle,
      button.di-load-failed-retry,
      .di-tag-popular-tabs button.di-tag-popular-tab {
        min-height: 36px;
      }
      button.di-scatter-downvote-btn,
      button.di-scatter-reset,
      button.di-scatter-pop-close,
      button.di-popular-icon-btn {
        min-width: 36px;
      }
      button.di-scatter-pop-close,
      button.di-popular-icon-btn {
        min-height: 36px;
      }
      .di-taste-legend li {
        min-height: 32px;
      }
      .di-switch-label {
        min-height: 36px;
      }
      #danbooru-grass-settings,
      #danbooru-grass-toggle-panel {
        box-sizing: border-box;
        min-width: 36px;
        min-height: 36px;
        justify-content: center;
      }
      #danbooru-grass-container select,
      #danbooru-grass-settings-popover select,
      #danbooru-grass-settings-popover .threshold-input,
      button.di-dash-btn,
      button.di-created-tags-load-btn,
      button.di-milestones-toggle,
      #tag-milestones-toggle,
      select.di-milestones-step,
      select.di-popular-select,
      button.rank-tab {
        min-height: 36px;
      }
      button.rank-tab {
        padding: 5px 14px;
      }
      /* Its links stand one under the other. */
      .di-popular-tags {
        line-height: 2;
      }
      .di-popular-tabs .di-popular-tab,
      .di-tag-popular-tabs button.di-tag-popular-tab {
        min-width: 32px;
      }
      /* The menu gives way to the wider buttons beside it. */
      .di-popular-tabs {
        flex: none;
      }
      .di-popular-picker,
      select.di-popular-select {
        min-width: 0;
      }
      .di-play-pause-btn {
        top: 2px;
        right: 2px;
        width: 36px;
        height: 36px;
      }
      button.di-tag-popular-icon,
      a.di-tag-popular-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 36px;
        min-height: 36px;
      }
      /* The settings popovers of the two dashboards. */
      .di-popover-btn,
      input.di-setting-input,
      select.di-setting-select,
      .di-season-toggle {
        box-sizing: border-box;
        min-height: 36px;
      }
      #danbooru-grass-settings-popover .di-autotune-btn,
      #danbooru-grass-settings-popover #grass-purge-btn {
        min-width: 36px;
        min-height: 36px;
      }
      .di-popover-btn {
        min-width: 72px;
        font-size: 13px;
      }
      /* The layout editor: a row is a finger high all over, since a miss
         on its label switches the widget. */
      .di-layout-editor-row {
        padding: 2px 0;
      }
      .di-layout-editor-label {
        min-height: 36px;
      }
      input.di-layout-editor-switch,
      .di-layout-editor-lock-icon {
        width: 18px;
        height: 18px;
      }
      #di-layout-editor button.di-layout-editor-info,
      #di-layout-editor button.di-layout-editor-handle {
        width: 36px;
        height: 36px;
      }
      #di-layout-editor button.di-layout-editor-btn {
        min-width: 72px;
        min-height: 36px;
        font-size: 13px;
      }
      /* Room for a finger on the name, its numbers close under it. */
      .di-utype-similar-who,
      a.di-utype-similar-user {
        line-height: 28px;
      }
    }

    /* ── Toast Notifications ── */
    .di-toast-container {
      position: fixed;
      bottom: 16px;
      right: 16px;
      z-index: 2147483646;
      display: flex;
      flex-direction: column-reverse;
      gap: 8px;
      pointer-events: none;
      max-width: 380px;
    }
    .di-toast {
      pointer-events: auto;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: 6px;
      font-size: var(--text-md, 14px);
      line-height: 1.4;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      color: #fff;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
      opacity: 0;
      transform: translateX(40px);
      transition: opacity 0.25s ease, transform 0.25s ease;
    }
    .di-toast.di-toast-visible {
      opacity: 1;
      transform: translateX(0);
    }
    .di-toast.di-toast-exit {
      opacity: 0;
      transform: translateX(40px);
    }
    /* White text on each is 4.5:1 or more. Green and orange are Danbooru's
       green-6 and orange-6. */
    .di-toast-success { background: #006e19; }
    .di-toast-error   { background: #c93c37; }
    .di-toast-warn    { background: #8d4f00; }
    .di-toast-info    { background: #2563a8; }
    .di-toast-message {
      flex: 1;
      word-break: break-word;
    }
    /* The buttons add no colour under their text, so it keeps the toast's
       contrast; the hover states outrank Danbooru's button:hover. */
    button.di-toast-close,
    button.di-toast-action {
      flex-shrink: 0;
      min-height: 24px;
      background: transparent;
      color: #fff;
      cursor: pointer;
      line-height: 1;
    }
    button.di-toast-close {
      min-width: 24px;
      margin-right: -6px;
      padding: 0;
      border: none;
      border-radius: 3px;
      font-size: 18px;
    }
    button.di-toast-action {
      padding: 3px 10px;
      border: 1px solid rgba(255, 255, 255, 0.7);
      border-radius: 3px;
      font-size: var(--text-sm, 12px);
      font-weight: 600;
    }
    button.di-toast-close:not(:disabled):hover,
    button.di-toast-action:not(:disabled):hover {
      background: rgba(0, 0, 0, 0.25);
      box-shadow: none;
    }
    button.di-toast-close:focus-visible,
    button.di-toast-action:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 1px;
    }
    @media (pointer: coarse) {
      button.di-toast-close,
      button.di-toast-action {
        min-height: 36px;
        margin-block: -4px;
      }
      button.di-toast-close {
        min-width: 36px;
      }
    }
    @media (max-width: 480px) {
      .di-toast-container {
        left: 8px;
        right: 8px;
        bottom: 8px;
        max-width: none;
      }
    }

    /* A question about the graph, in the graph's card (ui/grass-notice.ts). */
    #danbooru-grass-notice {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border: 1px solid var(--grass-scrollbar-thumb, #d0d7de);
      border-radius: 6px;
      color: var(--grass-text, #24292f);
      font-size: var(--text-sm, 12px);
      line-height: 1.4;
    }
    .di-grass-notice-text { flex: 1 1 220px; }
    .di-grass-notice-buttons { display: flex; gap: 8px; }
    /* In the heatmap's place when its data could not be loaded. */
    #danbooru-grass-error {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 140px;
      color: var(--grass-text, #24292f);
      text-align: center;
    }
    .di-grass-error-title {
      margin-bottom: 8px;
      font-weight: bold;
    }
    .di-grass-error-detail {
      margin-bottom: 12px;
      font-size: var(--text-sm, 12px);
    }
    /* Light whatever the theme, as the graph's other controls. */
    button.di-grass-notice-btn,
    button.di-grass-notice-btn:not(:disabled):hover {
      min-height: 26px;
      padding: 2px 12px;
      background: #f6f8fa;
      border: 1px solid #d0d7de;
      border-radius: 6px;
      color: #24292f;
      font-size: var(--text-sm, 12px);
      cursor: pointer;
    }
    button.di-grass-notice-btn:not(:disabled):hover { filter: brightness(0.95); }
    @media (pointer: coarse) {
      button.di-grass-notice-btn { min-height: 36px; }
    }

    /* Threshold auto-tune button (settings popover header). */
    .di-autotune-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      padding: 0;
      background: transparent;
      border: 1px solid var(--di-border-input, #ddd);
      border-radius: 4px;
      color: var(--di-btn-text, #555);
      cursor: pointer;
      transition: background 0.15s, color 0.15s, border-color 0.15s;
    }
    .di-autotune-btn:hover {
      background: var(--di-bg-tertiary, #f0f0f0);
      color: var(--di-link, #007bff);
      border-color: var(--di-link, #007bff);
    }
    .di-autotune-btn[disabled] {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .di-autotune-btn svg {
      width: 14px;
      height: 14px;
      display: block;
    }

    /* Threshold preview modal. */
    .di-tt-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 10010;
      animation: di-tt-fade-in 0.12s ease-out;
    }
    @keyframes di-tt-fade-in {
      from { opacity: 0; }
      to   { opacity: 1; }
    }
    .di-tt-modal {
      background: var(--di-bg, #fff);
      color: var(--di-text, #333);
      border: 1px solid var(--di-border-input, #ddd);
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
      padding: 18px 20px 14px;
      min-width: 320px;
      max-width: 90vw;
    }
    .di-tt-modal-header {
      font-size: 14px;
      font-weight: 600;
      color: var(--di-text-heading, #444);
      margin-bottom: 10px;
    }
    .di-tt-modal-body {
      font-size: 12px;
      margin-bottom: 16px;
    }
    .di-tt-modal-intro {
      color: var(--di-text-muted, #888);
      margin-bottom: 10px;
    }
    .di-tt-modal-foot {
      color: var(--di-text-muted, #888);
      font-size: 11px;
      line-height: 1.45;
      margin-top: 10px;
    }
    .di-tt-modal-table {
      display: grid;
      grid-template-columns: 18px 1fr auto auto auto;
      gap: 4px 12px;
      align-items: center;
      padding: 8px 10px;
      background: var(--di-bg-tertiary, #f6f6f8);
      border: 1px solid var(--di-border-light, #eee);
      border-radius: 6px;
    }
    .di-tt-modal-trow {
      display: contents;
      color: var(--di-text, #333);
    }
    .di-tt-modal-trow-head .di-tt-modal-tcol-val {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--di-text-muted, #888);
      padding-bottom: 2px;
      border-bottom: 1px solid var(--di-border-light, #eee);
    }
    .di-tt-modal-tcol-swatch {
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .di-tt-modal-swatch {
      display: inline-block;
      width: 12px;
      height: 12px;
      border-radius: 3px;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.08) inset;
    }
    .di-tt-modal-tcol-label {
      font-weight: 500;
    }
    .di-tt-modal-tcol-tune {
      font-weight: 400;
      font-size: 11px;
      color: var(--di-text-muted, #888);
      font-variant-numeric: tabular-nums;
    }
    .di-tt-modal-tcol-val {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-variant-numeric: tabular-nums;
      text-align: right;
      min-width: 32px;
    }
    .di-tt-modal-tcol-before {
      color: var(--di-text-muted, #888);
    }
    .di-tt-modal-tcol-after {
      font-weight: 700;
      color: var(--di-text-heading, #222);
    }
    .di-tt-modal-tcol-arrow {
      font-size: 12px;
      width: 14px;
      text-align: center;
      color: var(--di-text-muted, #888);
    }
    .di-tt-modal-arrow-up   { color: #2d8a4e; }
    .di-tt-modal-arrow-down { color: #c93c37; }
    .di-tt-modal-trow-unchanged .di-tt-modal-tcol-after {
      color: var(--di-text-muted, #888);
      font-weight: 500;
    }
    .di-tt-modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .di-tt-modal-btn {
      padding: 6px 16px;
      font-size: 12px;
      font-weight: 500;
      border-radius: 5px;
      border: 1px solid var(--di-border-input, #ddd);
      cursor: pointer;
      line-height: 1;
    }
    /* Restate background/color/border on every state so Danbooru's
       global button:hover (and similar) can't repaint our buttons mid
       interaction. !important guards against host stylesheets that
       outrank our class selector. */
    .di-tt-modal-btn-secondary,
    .di-tt-modal-btn-secondary:hover,
    .di-tt-modal-btn-secondary:focus,
    .di-tt-modal-btn-secondary:active {
      background: transparent !important;
      color: var(--di-btn-text, #555) !important;
      border-color: var(--di-border-input, #ddd) !important;
    }
    .di-tt-modal-btn-secondary:hover {
      background: var(--di-bg-tertiary, #f0f0f0) !important;
    }
    .di-tt-modal-btn-primary,
    .di-tt-modal-btn-primary:hover,
    .di-tt-modal-btn-primary:focus,
    .di-tt-modal-btn-primary:active {
      background: var(--di-link, #007bff) !important;
      border-color: var(--di-link, #007bff) !important;
      color: #ffffff !important;
    }
    .di-tt-modal-btn-primary:hover {
      filter: brightness(1.1);
    }
    .di-tt-modal-btn-primary:focus-visible {
      outline: 2px solid var(--di-link, #007bff);
      outline-offset: 2px;
    }

    /* Sub-tag breakdown tooltip (Copy / Fav_Copy / Char legend hover/tap) */
    .di-subtag-tooltip {
      position: absolute;
      min-width: 180px;
      /* Cap to 280px on roomy viewports, but shrink to viewport width
       * minus 16px on narrow screens so mobile centred placement keeps
       * an 8px gutter on each side (matches showSubtagTooltip's mobile
       * branch which centres the measured width). */
      max-width: min(280px, calc(100vw - 16px));
      /* Cap height so a long sub list (gundam: 10+ subs) doesn't flow
       * past the viewport and hide its trailing Others row. Scroll the
       * list region (di-subtag-tooltip-list): the heading stays
       * pinned. 80vh keeps a small margin against the very top/bottom. */
      max-height: 80vh;
      display: flex;
      flex-direction: column;
      padding: 8px 10px;
      background: var(--di-bg-glass, rgba(40, 40, 50, 0.97));
      color: var(--di-text, #e0e0e0);
      border: 1px solid var(--di-border, #3a3a55);
      border-radius: 8px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
      font-size: 12px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.12s ease-out;
    }
    .di-subtag-tooltip-heading {
      font-weight: 600;
      color: var(--di-text-heading, #d0d0d0);
      margin-bottom: 5px;
      padding-bottom: 5px;
      border-bottom: 1px solid var(--di-border-light, #2e2e48);
      /* Pinned above the scrollable list: never participate in the
       * flex remainder. */
      flex: 0 0 auto;
    }
    .di-subtag-tooltip-list {
      display: flex;
      flex-direction: column;
      /* min-height: 0 is required for overflow-y to actually clip:
       * by default a flex items min-height is auto, which sizes to
       * the intrinsic content, defeating the parents max-height cap.
       * flex: 1 1 auto claims the remaining vertical space inside
       * the tooltip so the scrollbar appears in the list region. */
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      /* Slim scrollbar matching the dashboard legend's style. */
      scrollbar-width: thin;
    }
    .di-subtag-tooltip-list::-webkit-scrollbar { width: 6px; }
    .di-subtag-tooltip-list::-webkit-scrollbar-track { background: transparent; }
    .di-subtag-tooltip-list::-webkit-scrollbar-thumb {
      background: var(--di-border, #3a3a55);
      border-radius: 3px;
    }
    .di-subtag-tooltip-item {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      padding: 3px 6px;
      border-radius: 4px;
      color: var(--di-text, #e0e0e0);
      text-decoration: none;
    }
    a.di-subtag-tooltip-item:hover {
      background: var(--di-bg-tertiary, #2a2a44);
      color: var(--di-link, #007bff);
    }
    .di-subtag-tooltip-item--other {
      color: var(--di-text-muted, #888888);
      cursor: default;
    }
    .di-subtag-tooltip-swatch {
      flex: 0 0 auto;
      margin-right: 0;
    }
    .di-subtag-tooltip-item-name {
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .di-subtag-tooltip-item-share {
      flex: 0 0 auto;
      min-width: 46px;
      text-align: right;
      font-variant-numeric: tabular-nums;
      font-weight: 500;
      color: var(--di-text-secondary, #aaaaaa);
    }
    .di-subtag-tooltip-item-count {
      flex: 0 0 auto;
      min-width: 52px;
      text-align: right;
      font-variant-numeric: tabular-nums;
      color: var(--di-text-muted, #888888);
      font-size: 0.9em;
    }

    /* ----- Grass month-label popover ----- */
    /* Base chrome (bg/border/shadow/padding/width) comes from
       applyPopoverChrome; palette vars from applyPopoverPalette. The 200ms
       here must match FADE_MS in grass-month-popover.ts. */
    #danbooru-grass-footer {
        padding: 5px 20px 10px 0;
    }
    @media (pointer: coarse) {
      /* The legend ends where the graph above it does. */
      #danbooru-grass-footer {
        padding-right: 0;
      }
    }
    #danbooru-grass-legend {
        gap: 4px;
    }
    .di-grass-legend-cell {
        width: 10px;
        height: 10px;
        border-radius: 2px;
    }
    /* On touch a cell takes a tap in the room around it, unpainted. That
       room is also the gap between the cells, 4px as in the hours' legend.
       The radius counts from the padding's edge: 2px of it is the cell's. */
    #danbooru-grass-legend.di-grass-legend--touch {
        gap: 0;
    }
    .di-grass-legend--touch > .di-grass-legend-cell {
        box-sizing: content-box;
        padding: 8px 2px;
        border-radius: 4px / 10px;
        background-clip: content-box;
    }
    .di-grass-month-popover {
      transition: opacity 200ms ease;
      line-height: 1.45;
    }
    .di-grass-month-popover--fading {
      opacity: 0;
    }
    .di-gmp-caret {
      position: absolute;
      top: -6px;
      width: 12px;
      height: 12px;
      background: var(--di-bg, #fff);
      border-left: 1px solid var(--di-border, #e1e4e8);
      border-top: 1px solid var(--di-border, #e1e4e8);
      transform: translateX(-50%) rotate(45deg);
    }
    .di-gmp-header {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: var(--di-text-muted, #888);
      margin-bottom: 8px;
    }
    /* The months of the year, last year's grey bars beside this year's. */
    .di-gmp-year {
      margin: 10px 0 8px;
    }
    .di-gmp-year-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
      font-size: 10px;
      color: var(--di-text-muted, #888);
    }
    .di-gmp-year-head > :first-child {
      flex: 1;
      font-weight: 600;
    }
    .di-gmp-year-key {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .di-gmp-year-swatch {
      width: 8px;
      height: 8px;
      border-radius: 1px;
      background: var(--grass-level-2, #40c463);
      forced-color-adjust: none;
    }
    .di-gmp-year-swatch--before {
      background: var(--di-text-muted, #888);
      opacity: 0.35;
    }
    .di-gmp-year-chart {
      display: block;
      width: 100%;
      height: auto;
    }
    .di-gmp-year-base {
      stroke: var(--di-border, #e1e4e8);
    }
    .di-gmp-year-bar {
      fill: var(--grass-level-2, #40c463);
    }
    .di-gmp-year-bar--now {
      fill: var(--grass-level-4, #216e39);
    }
    .di-gmp-year-before {
      fill: var(--di-text-muted, #888);
      opacity: 0.35;
    }
    .di-gmp-year-before--now {
      opacity: 0.6;
    }
    .di-gmp-year-label {
      font-size: 9px;
      text-anchor: middle;
      fill: var(--di-text-muted, #888);
    }
    .di-gmp-year-label--now {
      font-weight: 700;
      fill: var(--di-text, #333);
    }
    /* Headline row: total + MoM on the left, sparkline on the right. */
    .di-gmp-headline {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 8px;
    }
    .di-gmp-headline-main {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 8px;
      min-width: 0;
    }
    .di-gmp-spark {
      flex: 0 0 auto;
      display: block;
      overflow: visible;
    }
    /* Same palette bridge as .di-gmp-bar-fill; the busiest day sits one level
       darker so it matches the day named in the "Busiest" row. */
    .di-gmp-spark rect {
      fill: var(--grass-level-2, #40c463);
    }
    .di-gmp-spark rect.di-gmp-spark-peak {
      fill: var(--grass-level-4, #216e39);
    }
    .di-gmp-total {
      font-size: 20px;
      font-weight: 700;
      color: var(--di-text, #333);
    }
    .di-gmp-deltas {
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin-bottom: 8px;
    }
    /* A line of its own only when it says something. */
    .di-gmp-deltas:empty {
      display: none;
    }
    /* What the change is measured against, after it. */
    .di-gmp-mom-before {
      font-weight: 400;
      color: var(--di-text-muted, #888);
    }
    .di-gmp-mom {
      white-space: nowrap;
      font-size: 11px;
      font-weight: 600;
    }
    .di-gmp-mom--up {
      color: #2ea043;
    }
    .di-gmp-mom--down {
      color: #cf222e;
    }
    .di-gmp-mom--flat,
    .di-gmp-mom--new {
      color: var(--di-text-muted, #888);
    }
    .di-gmp-rows {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .di-gmp-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 11px;
    }
    .di-gmp-k {
      color: var(--di-text-muted, #888);
    }
    .di-gmp-v {
      color: var(--di-text, #333);
      font-weight: 500;
    }
    .di-gmp-bar {
      height: 4px;
      border-radius: 2px;
      background: var(--di-border-light, #eee);
      overflow: hidden;
      margin: 2px 0 4px;
    }
    .di-gmp-bar-fill {
      height: 100%;
      /* Bridge to the active grass palette (level 2 ≈ #40c463 in the default
         theme) so the bar matches Sakura/Ember/etc. instead of a fixed green.
         --grass-level-* live on :root, set by SettingsManager.setTheme. */
      background: var(--grass-level-2, #40c463);
    }
    .di-gmp-empty {
      font-size: 11px;
      color: var(--di-text-muted, #888);
      padding: 4px 0;
    }

    /* ----- Dashboard preview popover ----- */
    /* Transient (hover) dismiss fades out; FADE_MS in the popover module must
       match this duration so display:none lands exactly as opacity hits 0. */
    .di-preview-popover {
      transition: opacity 350ms ease;
    }
    .di-preview-popover--fading {
      opacity: 0;
    }
    .di-preview-caret {
      position: absolute;
      top: -6px;
      width: 12px;
      height: 12px;
      background: var(--di-bg, #fff);
      border-left: 1px solid var(--di-border, #e1e4e8);
      border-top: 1px solid var(--di-border, #e1e4e8);
      transform: translateX(-50%) rotate(45deg);
    }
    .di-preview-body {
      padding: 12px;
    }
    /* Profile card: white text over a dark veil on the
       user's best rating:g upload, whatever the theme. */
    .di-pcard {
      position: relative;
      isolation: isolate;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 6px;
      box-sizing: border-box;
      min-height: 150px; /* more when the badges need a row of their own */
      padding: 12px 14px 8px;
      margin-bottom: 12px;
      border-radius: 6px;
      overflow: hidden;
      background: #2c2d3f;
      color: #ffffff;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
      font-size: var(--text-xs, 11px);
      line-height: 1.45;
    }
    .di-pcard-art {
      position: absolute;
      inset: 0;
      z-index: -1;
      background-position: center 25%;
      background-size: cover;
      opacity: 0;
      transition: opacity 300ms ease;
    }
    .di-pcard-art--shown {
      opacity: 1;
    }
    .di-pcard-art--logo {
      opacity: 1;
      background: url("/images/danbooru-logo-500x500.png") right 16px center / 120px 120px no-repeat;
    }
    .di-pcard-veil {
      position: absolute;
      inset: 0;
      z-index: -1;
      background: linear-gradient(90deg, rgba(12, 14, 28, 0.86) 0%, rgba(12, 14, 28, 0.66) 100%);
    }
    /* Not positioned, nor is anything down to a badge: a badge's note is
       placed from the card. */
    .di-pcard-top {
      display: grid;
      grid-template: auto 1fr / minmax(0, 1fr) auto;
      column-gap: 12px;
      align-items: start;
    }
    .di-pcard-who {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .di-pcard-name {
      font-size: var(--text-lg, 16px);
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .di-pcard-line {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .di-pcard-line--tags {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      white-space: normal;
    }
    a.di-pcard-link, a.di-pcard-link:visited, a.di-pcard-link:hover, a.di-pcard-link:active {
      color: #ffffff;
      font-weight: 700;
      text-decoration: none;
    }
    a.di-pcard-link:hover, a.di-pcard-link:focus-visible {
      text-decoration: underline;
    }
    .di-pcard-mix {
      grid-area: 1 / 2 / span 2;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      flex-shrink: 0;
      text-align: right;
    }
    .di-pcard-bar {
      display: flex;
      width: 150px;
      height: 6px;
      border-radius: 3px;
      overflow: hidden;
      background: rgba(255, 255, 255, 0.25);
      forced-color-adjust: none;
    }
    .di-pcard-seg--g { background: #28a745; }
    .di-pcard-seg--s { background: #fd7e14; }
    .di-pcard-seg--q { background: #8250df; }
    .di-pcard-seg--e { background: #dc3545; }
    .di-pcard-keys {
      display: flex;
      gap: 7px;
      margin-top: 3px;
      font-size: var(--text-xxs, 9px);
    }
    .di-pcard-standout-counts {
      font-size: var(--text-xxs, 9px);
    }
    a.di-pcard-link.di-pcard-credit {
      font-weight: 400;
      font-size: var(--text-xxs, 9px);
      opacity: 0.85;
    }
    /* The signature character's badges: a chip in its tier's colours, the
       higher tiers with an effect (below). Its note lies over the card's monthly line. */
    .di-badges {
      grid-area: 2 / 1;
      display: flex;
      flex-wrap: wrap;
      gap: 5px 6px;
      margin-top: 4px;
    }
    /* A phone's card: the left column holds one badge, the row all three. */
    @media (max-width: 480px) {
      .di-pcard-mix { grid-area: 1 / 2; }
      .di-badges { grid-area: 2 / 1 / auto / span 2; }
    }
    /* Four badges are wider than the left column on any card. */
    .di-pcard-top--wide .di-pcard-mix { grid-area: 1 / 2; }
    .di-pcard-top--wide .di-badges { grid-area: 2 / 1 / auto / span 2; }
    .di-badge {
      cursor: help;
      border-radius: 9px;
    }
    .di-badge:focus-visible {
      outline: 2px solid #ffffff;
      outline-offset: 2px;
    }
    .di-badge-body {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .di-badge-chip {
      --di-badge-rim: transparent;
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 0 8px 0 6px;
      height: 18px;
      border-radius: 9px;
      overflow: hidden;
      box-shadow: inset 0 0 0 1px var(--di-badge-rim);
      font-size: var(--text-xs, 11px);
      font-weight: 700;
      line-height: 18px;
      text-shadow: none;
      white-space: nowrap;
      forced-color-adjust: none;
    }
    .di-badge-icon {
      display: block;
      width: 12px;
      height: 12px;
      fill: currentColor;
    }
    .di-badge--bronze .di-badge-chip {
      background: linear-gradient(180deg, #f7cfa8, #d08d55 55%, #b87440);
      color: #2e1400;
    }
    .di-badge--silver .di-badge-chip {
      background: linear-gradient(180deg, #ffffff, #cdd6e0 55%, #9fabb9);
      color: #1d2733;
    }
    .di-badge--gold .di-badge-chip {
      background: linear-gradient(180deg, #ffe9a3, #f0b63a 55%, #d8921c);
      color: #3a2400;
    }
    .di-badge--platinum .di-badge-chip {
      --di-badge-rim: #6fe3e6;
      background: linear-gradient(180deg, #1b7f89, #136a75 55%, #0d505a);
      color: #ffffff;
    }
    .di-badge--emerald .di-badge-chip {
      --di-badge-rim: #5fe39a;
      background: linear-gradient(180deg, #198049, #116a3a 55%, #0b4f2a);
      color: #ffffff;
    }
    .di-badge--diamond .di-badge-chip {
      --di-badge-rim: #a5c3ff;
      --di-badge-flow: #2b52bd, #14708f, #5a48c8, #2b52bd, #2b52bd;
      color: #ffffff;
    }
    .di-badge--master .di-badge-chip {
      --di-badge-rim: #ecc2ff;
      --di-badge-flow: #6f30c6, #a92fae, #4747d6, #6f30c6, #6f30c6;
      color: #ffffff;
    }
    /* Major: the blue and gold of the game's top rank, the crown gold, and a
       gloss along the top of the chip. */
    .di-badge--major .di-badge-chip {
      --di-badge-rim: #ffd257;
      background: linear-gradient(180deg, #2272b2, #15548f 55%, #0c3c6c);
      color: #ffffff;
    }
    .di-badge--major .di-badge-icon {
      color: #ffd257;
    }
    .di-badge--major .di-badge-chip::before {
      content: "";
      position: absolute;
      inset: 1px 3px auto;
      height: 7px;
      border-radius: 8px 8px 5px 5px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.3), rgba(255, 255, 255, 0.02));
      pointer-events: none;
    }
    /* Self-made, in Major's place: black with gold, pink and violet flowing
       through it. */
    .di-badge--selfmade .di-badge-chip {
      --di-badge-rim: #ffd9a8;
      --di-badge-flow: #15111c, #6b4a12, #7a2f5e, #3b2a7a, #15111c, #15111c;
      color: #ffffff;
    }
    /* Original: a still slip of yellowed paper, browned towards its edges; the
       words set as in a book. */
    .di-badge--original {
      border-radius: 3px;
    }
    .di-badge--original .di-badge-chip {
      gap: 3px;
      padding: 0 6px 0 4px;
      border-radius: 3px;
      background: radial-gradient(120% 160% at 50% 45%, #f8efd9 45%, #e6d2a6 85%, #d3b67e);
      box-shadow: inset 0 0 4px 0 rgba(120, 76, 24, 0.5);
      color: #33241a;
      font-family: Georgia, "Noto Serif", serif;
    }
    /* The effects. Each badge, spark and ember is on a clock of its own:
       card-badges.ts draws the length of its round and where in it it
       starts. At rest (reduced motion) the chips and their glow stay. */
    /* Diamond, master and self-made: the colour flows through the chip, the
       gradient ending as it begins so that a round has no seam. */
    .di-badge--diamond .di-badge-chip,
    .di-badge--master .di-badge-chip,
    .di-badge--selfmade .di-badge-chip {
      background:
        linear-gradient(180deg, rgba(255, 255, 255, 0.1), transparent 45%, rgba(0, 0, 0, 0.16)) 0 0 / 100% 100%,
        linear-gradient(90deg, var(--di-badge-flow)) 0 0 / 200% 100%;
      animation: di-badge-flow var(--di-badge-round, 7s) linear var(--di-badge-start, 0s) infinite;
    }
    @keyframes di-badge-flow {
      from { background-position: 0 0, 200% 0; }
      to { background-position: 0 0, 0 0; }
    }
    /* Emerald, diamond and self-made: a soft glow. Master: a stronger one
       that breathes. */
    .di-badge--emerald .di-badge-body::before,
    .di-badge--diamond .di-badge-body::before,
    .di-badge--selfmade .di-badge-body::before,
    .di-badge--master .di-badge-body::before {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 9px;
      box-shadow: 0 0 7px 1px rgba(120, 165, 255, 0.75);
    }
    .di-badge--emerald .di-badge-body::before {
      box-shadow: 0 0 7px 1px rgba(70, 220, 135, 0.6);
    }
    .di-badge--selfmade .di-badge-body::before {
      box-shadow: 0 0 7px 1px rgba(255, 170, 200, 0.6);
    }
    .di-badge--master .di-badge-body::before {
      box-shadow: 0 0 9px 2px rgba(196, 120, 255, 0.9);
      opacity: 0.7;
      animation: di-badge-glow 3s ease-in-out infinite alternate;
    }
    @keyframes di-badge-glow {
      from { opacity: 0.35; }
      to { opacity: 1; }
    }
    /* Master: embers rise from behind the chip. */
    .di-badge-ember {
      position: absolute;
      bottom: 14px;
      width: 2.5px;
      height: 2.5px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 0 4px 1px rgba(196, 120, 255, 0.9);
      opacity: 0;
      pointer-events: none;
      animation: di-badge-ember var(--di-badge-round, 3s) linear var(--di-badge-start, 0s) infinite;
    }
    @keyframes di-badge-ember {
      0% { opacity: 0; transform: none; }
      15% { opacity: 1; }
      100% { opacity: 0; transform: translate(var(--di-badge-drift, 0), -16px) scale(0.4); }
    }
    /* Major and self-made: sparks twinkle along the edge. Self-made: the
       crown flashes too. */
    .di-badge-spark {
      position: absolute;
      z-index: 1;
      width: 9px;
      height: 9px;
      background:
        radial-gradient(closest-side, #ffffff 0 18%, transparent 19%),
        linear-gradient(#ffffff, #ffffff) 50% / 1px 100% no-repeat,
        linear-gradient(#ffffff, #ffffff) 50% / 100% 1px no-repeat;
      opacity: 0;
      pointer-events: none;
      animation: di-badge-spark var(--di-badge-round, 4s) ease-in-out var(--di-badge-start, 0s) infinite;
    }
    @keyframes di-badge-spark {
      0%, 16%, 100% { opacity: 0; transform: scale(0.2) rotate(45deg); }
      7% { opacity: 1; transform: scale(1.15) rotate(20deg); }
    }
    .di-badge--selfmade .di-badge-icon {
      animation: di-badge-flash var(--di-badge-round, 6s) ease-in-out var(--di-badge-start, 0s) infinite;
    }
    @keyframes di-badge-flash {
      0%, 20%, 100% { transform: none; filter: none; }
      6% {
        transform: scale(1.35) rotate(-10deg);
        filter: drop-shadow(0 0 4px #fff0b8) brightness(1.6);
      }
      12% {
        transform: scale(1.1) rotate(7deg);
        filter: drop-shadow(0 0 3px #fff0b8) brightness(1.2);
      }
    }
    .di-badge-note {
      display: none;
      pointer-events: none; /* a mouse on a badge it reaches stays on it */
      position: absolute;
      z-index: 2;
      left: 14px;
      right: 14px;
      bottom: 6px;
      padding: 6px 9px;
      border: 1px solid rgba(255, 255, 255, 0.35);
      border-radius: 6px;
      background: #15172a;
      color: #ffffff;
      font-size: var(--text-xs, 11px);
      line-height: 1.4;
      text-shadow: none;
    }
    @media (hover: hover) {
      .di-badge:hover .di-badge-note,
      .di-badge:focus-visible .di-badge-note {
        display: block;
      }
    }
    .di-badge--open .di-badge-note {
      display: block;
    }
    .di-pcard-trend--note {
      padding-top: 8px;
      border-top: 1px dashed rgba(255, 255, 255, 0.4);
    }
    .di-pcard-trend-label {
      font-size: var(--text-xxs, 9px);
      opacity: 0.85;
    }
    .di-sparkline {
      display: block;
      width: 100%;
      overflow: visible;
    }
    .di-sparkline-area {
      fill: currentColor;
      fill-opacity: 0.18;
    }
    .di-sparkline-line {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
    }
    .di-preview-section-label {
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--di-text-muted, #888);
      margin: 0 0 6px;
    }
    /* Section A header: label + "?" legend hug the left, NSFW toggle pushed to
       the right (margin-left:auto on the toggle), NOT space-between, which
       would strand the "?" in the dead centre. */
    .di-preview-section-head {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      gap: 8px;
    }
    .di-preview-section-head .di-preview-section-label {
      margin-bottom: 6px;
    }
    .di-preview-nsfw-toggle {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 9px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: var(--di-text-muted, #888);
      cursor: pointer;
      user-select: none;
      margin-bottom: 6px;
      margin-left: auto; /* push to the far right of the section head */
    }
    .di-preview-nsfw-toggle input {
      margin: 0;
      cursor: pointer;
    }
    .di-preview-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 4px;
    }
    .di-preview-cell {
      position: relative;
      display: block;
      text-decoration: none;
    }
    .di-preview-thumb,
    .di-preview-thumb--empty {
      display: block;
      width: 100%;
      aspect-ratio: 1 / 1;
      object-fit: cover;
      background: var(--di-bg-tertiary, #f0f0f0);
      border: 2px solid transparent;
      border-radius: 4px;
      box-sizing: border-box;
    }
    /* NSFW filter: blur q/e thumbnails (mirrors TagAnalyticsApp). The label
       below stays readable: only the thumbnail is obscured. */
    .di-preview-thumb--nsfw {
      filter: blur(10px) grayscale(100%);
      opacity: 0.3;
    }
    .di-preview-label {
      font-size: 9px;
      line-height: 1.3;
      text-align: center;
      color: var(--di-text-muted, #888);
      padding: 1px 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .di-preview-label--flag {
      color: #e5484d;
      font-weight: 700;
    }
    /* Mintagged: the uploader added few tags. Amber, a milder warning than
       the red --flag (heavily downvoted); readable on light + dark bodies. */
    .di-preview-label--mintag {
      color: #e8950c;
      font-weight: 700;
    }
    /* "?" colour legend in the section-A header: a hover/tap-revealed key for
       the thumbnail border colours + label colours. */
    .di-preview-legend-wrap {
      position: relative;
      display: inline-flex;
      margin-bottom: 6px; /* match the label/NSFW baseline in the section head */
    }
    .di-preview-legend-icon {
      cursor: help;
      width: 14px;
      height: 14px;
      border: 1px solid var(--di-border, #ccc);
      border-radius: 50%;
      color: var(--di-text-muted, #888);
      font-size: 9px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      user-select: none;
    }
    .di-preview-legend-pop {
      display: none;
      position: absolute;
      top: 100%;
      left: 0;
      z-index: 1;
      margin-top: 4px;
      padding: 6px 8px;
      min-width: 180px;
      background: var(--di-bg, #fff);
      border: 1px solid var(--di-border, #ddd);
      border-radius: 6px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
      font-size: 10px;
      color: var(--di-text, #333);
      white-space: nowrap;
    }
    /* Hover/focus reveal only where a real hover exists: on a phone a tap
       leaves a sticky :hover and focus on the "?", which would keep the
       popup up after the tap toggle closed it. Touch uses the --open class. */
    @media (hover: hover) {
      .di-preview-legend-wrap:hover .di-preview-legend-pop,
      .di-preview-legend-wrap:focus-within .di-preview-legend-pop {
        display: block;
      }
    }
    .di-preview-legend-wrap--open .di-preview-legend-pop {
      display: block;
    }
    .di-preview-legend-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 1px 0;
    }
    .di-preview-legend-swatch {
      display: inline-block;
      width: 12px;
      height: 12px;
      box-sizing: border-box;
      border-radius: 2px;
      flex: none;
      text-align: center;
      line-height: 12px;
      font-size: 12px;
    }
    .di-preview-skeleton {
      aspect-ratio: 1 / 1;
      background: var(--di-bg-tertiary, #f0f0f0);
      border-radius: 4px;
      animation: di-preview-pulse 1.2s ease-in-out infinite;
    }
    @keyframes di-preview-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }
    .di-preview-msg {
      grid-column: 1 / -1;
      text-align: center;
      color: var(--di-text-muted, #888);
      padding: 16px 8px;
      font-size: 11px;
    }
    /* ----- Section B: activity distribution ----- */
    .di-activity-section {
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid var(--di-border, #e1e4e8);
    }
    .di-activity-strip {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-height: 14px;
      padding: 1px;
      border-radius: 3px;
      background: var(--di-bg-tertiary, #f0f0f0);
    }
    .di-activity-row {
      display: flex;
      gap: 1px;
      height: 13px;
    }
    .di-activity-seg {
      flex: 1 1 0;
      min-width: 0;
      border-radius: 1px;
      transition: opacity 0.1s ease;
    }
    /* Malicious-looking item: near-black fill + red inset border so it stays
       visible on dark themes too. Also applied to the legend swatch. */
    .di-activity-seg--flag {
      box-shadow: inset 0 0 0 1.5px #e5484d;
    }
    /* Peer-highlight: cells of a non-hovered type fade so the hovered
       activity type's cells stand out together. */
    .di-activity-seg--mute {
      opacity: 0.2;
    }
    .di-activity-loading {
      animation: di-preview-pulse 1.2s ease-in-out infinite;
    }
    .di-activity-legend {
      position: relative; /* anchors .di-activity-help-pop */
      display: flex;
      flex-wrap: wrap;
      gap: 4px 10px;
      margin-top: 8px;
      font-size: 10px;
      color: var(--di-text-secondary, #666);
    }
    /* Suspicious legend item + its "?" kept on one row. */
    .di-activity-legend-group {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      white-space: nowrap;
    }
    /* No position here on purpose: the note anchors to the legend, spanning
       its full width just above it, so it never overflows the popover's right
       edge (phones) or its bottom (the legend is the popover's last row). */
    .di-activity-help {
      display: inline-flex;
    }
    .di-activity-help-pop {
      display: none;
      position: absolute;
      left: 0;
      right: 0;
      bottom: 100%;
      z-index: 1;
      margin-bottom: 6px;
      padding: 6px 8px;
      background: var(--di-bg, #fff);
      border: 1px solid var(--di-border, #ddd);
      border-radius: 6px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
      font-size: 11px;
      line-height: 1.4;
      color: var(--di-text, #333);
      white-space: normal;
    }
    /* Same (hover: hover) gating as the section-A "?" legend above. */
    @media (hover: hover) {
      .di-activity-help:hover .di-activity-help-pop,
      .di-activity-help:focus-within .di-activity-help-pop {
        display: block;
      }
    }
    .di-activity-help--open .di-activity-help-pop {
      display: block;
    }
    .di-activity-legend-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    /* Peer-highlight: the legend label of the hovered type (strip cell or the
       label itself) goes bold to echo the dimmed strip. The label reserves its
       *bold* width up front (a hidden bold ghost stacked in the same grid cell)
       so toggling the weight on hover never reflows the row. */
    .di-activity-legend-item__text {
      display: inline-grid;
    }
    .di-activity-legend-item__text > span,
    .di-activity-legend-item__text::after {
      grid-area: 1 / 1;
    }
    .di-activity-legend-item__text::after {
      content: attr(data-text);
      font-weight: 700;
      height: 0;
      overflow: hidden;
      visibility: hidden;
      pointer-events: none;
    }
    .di-activity-legend-item--active .di-activity-legend-item__text {
      font-weight: 700;
    }
    .di-activity-legend-item--link {
      cursor: pointer;
    }
    .di-activity-legend-item--link:hover {
      text-decoration: underline;
    }
    .di-activity-swatch {
      width: 9px;
      height: 9px;
      border-radius: 2px;
      flex: 0 0 auto;
    }
    .di-activity-empty {
      color: var(--di-text-muted, #888);
      font-size: 11px;
      padding: 4px 0;
    }
    /* A note under the legend's items takes a line of its own. */
    .di-activity-legend > .di-activity-empty {
      flex-basis: 100%;
    }

    /* -- Forced colours --
       In a high-contrast mode (Windows contrast themes) the browser paints
       our colours over with the system's few. A colour that is the
       meaning, a key matched against a chart that keeps its colours, keeps
       its own; a selected tab, whose only sign was its background, is
       drawn in the system's highlight (!important: the tab's colours are
       inline; forced-color-adjust: none, or the text's backplate, in the
       Canvas colour, hides the HighlightText on it). */
    @media (forced-colors: active) {
        .di-pie-legend-swatch, .di-scatter-rating-dot, .di-scatter-pop-dot,
        .di-tt-modal-swatch, .di-preview-legend-swatch, .di-activity-swatch,
        .di-activity-seg, .di-status-layout-dot, .di-update-dot {
            forced-color-adjust: none;
        }
        button.di-pie-tab {
            border: 1px solid ButtonText;
        }
        button:is(.di-pie-tab, .di-scatter-toggle-btn, .di-scatter-band-btn,
            .di-taste-year, .di-scatter-downvote-btn, .di-popular-tab,
            .di-monthly-total-key, .di-history-total-btn,
            .di-utype-key-item, .di-tag-popular-tab):is(.active, [aria-pressed="true"],
            [aria-current="page"]) {
            forced-color-adjust: none;
            background: Highlight !important;
            color: HighlightText !important;
            border-color: Highlight !important;
        }
        input.di-switch {
            forced-color-adjust: none;
            border-color: ButtonText;
            background: Canvas;
        }
        input.di-switch::before { background: ButtonText; }
        input.di-switch:checked {
            border-color: Highlight;
            background: Highlight;
        }
        input.di-switch:checked::before { background: HighlightText; }
    }

    /* -- Seasonal backdrop (ui/seasonal-backdrop.ts) --
       While a season runs (core/seasons.ts) the dashboard window shows a
       drawing beside the header (--di-season-art, a background of the
       content box that scrolls with it) and pieces falling in the side
       margins behind the content; the window also takes the season's colour
       (--di-season-bg) behind its widgets and cards, which keep the theme:
       nothing here sets the colours they read. */
    #danbooru-grass-modal-window[data-di-season],
    #tag-analytics-window[data-di-season] {
        /* The falling layer (z-index -1) stays above the window's
           background and under the content. */
        isolation: isolate;
    }
    #danbooru-grass-modal-window[data-di-season],
    #tag-analytics-modal > #tag-analytics-window[data-di-season] {
        background: var(--di-season-bg);
    }
    /* The light theme's muted grey (#757575) is 4.6:1 on white but not on a
       tinted backdrop; #6b6b6b is 4.7:1 or more on every season's. */
    :is(#danbooru-grass-modal-overlay, #tag-analytics-modal):not([data-di-theme="dark"]) > [data-di-season] {
        --di-text-muted: #6b6b6b;
        --di-text-faint: #6b6b6b;
    }
    [data-di-season] > #danbooru-grass-modal-content,
    [data-di-season] > #tag-analytics-content {
        /* The drawing, and a birthday's line of flags behind it, along the
           whole top. */
        background-image: var(--di-season-art), var(--di-season-garland, none);
        background-repeat: no-repeat, repeat-x;
        background-attachment: local;
    }
    [data-di-season] > #danbooru-grass-modal-content {
        background-size: 320px 118px, auto;
        background-position: right 200px top 0, 0 0;
    }
    /* Smaller, to stay within the tag header, left of its controls. */
    [data-di-season] > #tag-analytics-content {
        background-size: 190px 70px, 168px 23px;
        background-position: right 265px top 8px, 0 0;
    }
    /* Danbooru's birthday: the link over the drawing's box (siteDayLinkHtml),
       placed from the content box as the drawing is, 156-243 px into its 320
       and 23 px down, and at the tag dashboard's smaller scale. */
    .di-siteday-link {
        display: none;
    }
    [data-di-season="siteday"] > #danbooru-grass-modal-content,
    [data-di-season="siteday"] > #tag-analytics-content {
        position: relative;
    }
    @media (min-width: 1121px) {
        [data-di-season="siteday"] > #danbooru-grass-modal-content .di-siteday-link {
            display: block;
            position: absolute;
            top: 23px;
            right: 277px;
            width: 87px;
            height: 87px;
            border-radius: 8px;
        }
    }
    @media (min-width: 1001px) {
        [data-di-season="siteday"] > #tag-analytics-content .di-siteday-link {
            display: block;
            position: absolute;
            top: 22px;
            right: 311px;
            width: 52px;
            height: 52px;
            border-radius: 8px;
        }
    }
    .di-season-fall {
        position: absolute;
        inset: 0;
        z-index: -1;
        overflow: hidden;
        border-radius: inherit;
        pointer-events: none;
    }
    /* A lane is as tall as the window; sliding it from -100% to 0 carries
       the piece at its foot from above the window to its bottom. */
    .di-season-lane {
        position: absolute;
        top: 0;
        height: 100%;
        width: 12px;
        animation-name: di-season-fall;
        animation-timing-function: linear;
        animation-iteration-count: infinite;
    }
    /* Pieces farther away: smaller, fainter, and slower (the lane's own
       duration). The sway is inside the scale, so it shrinks with them. */
    .di-season-lane--mid {
        opacity: 0.85;
    }
    .di-season-lane--mid > .di-season-piece {
        scale: 0.7;
    }
    .di-season-lane--far {
        opacity: 0.7;
    }
    .di-season-lane--far > .di-season-piece {
        scale: 0.45;
    }
    .di-season-piece {
        position: absolute;
        bottom: 0;
        left: 0;
        animation-name: di-season-sway;
        animation-timing-function: ease-in-out;
        animation-iteration-count: infinite;
        animation-direction: alternate;
        forced-color-adjust: none;
    }
    .di-season-piece--petal {
        width: 11px;
        height: 8px;
        border-radius: 100% 0 100% 0;
        opacity: 0.8;
    }
    .di-season-piece--leaf {
        width: 10px;
        height: 10px;
        border-radius: 0 60% 0 60%;
        opacity: 0.7;
    }
    .di-season-piece--snow {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        opacity: 0.85;
    }
    .di-season-piece--spark {
        width: 3px;
        height: 3px;
        border-radius: 50%;
        box-shadow: 0 0 6px 2px currentColor;
        opacity: 0.8;
    }
    /* Paper cuts of three shapes, turning over as they fall. */
    .di-season-piece--confetti {
        width: 6px;
        height: 11px;
        rotate: 25deg;
        opacity: 0.85;
        animation-name: di-season-flutter;
    }
    .di-season-lane:nth-child(3n) > .di-season-piece--confetti {
        width: 8px;
        height: 8px;
        border-radius: 50%;
    }
    .di-season-lane:nth-child(3n + 1) > .di-season-piece--confetti {
        width: 9px;
        height: 7px;
        rotate: -35deg;
    }
    @keyframes di-season-flutter {
        from { transform: translateX(-6px) rotate(-40deg) rotateX(0deg); }
        to { transform: translateX(6px) rotate(70deg) rotateX(540deg); }
    }
    @keyframes di-season-fall {
        from { transform: translateY(-100%); }
        to { transform: translateY(0); }
    }
    @keyframes di-season-sway {
        from { transform: translateX(-4px) rotate(-25deg); }
        to { transform: translateX(4px) rotate(35deg); }
    }
    /* A narrow window has no room beside the title for the drawing, which
       would lie under its words (a dashboard is 80% of the browser's
       width); the flags and the falling pieces stay. The link over the box
       goes by the same widths (.di-siteday-link above). */
    @media (max-width: 1120px) {
        [data-di-season] > #danbooru-grass-modal-content {
            background-image: none, var(--di-season-garland, none);
        }
    }
    @media (max-width: 1000px) {
        [data-di-season] > #tag-analytics-content {
            background-image: none, var(--di-season-garland, none);
        }
    }
    /* The header stands 20px from the top there: smaller flags. */
    @media (max-width: 768px) {
        [data-di-season] > #danbooru-grass-modal-content,
        [data-di-season] > #tag-analytics-content {
            background-size: auto, 126px 17px;
        }
    }
    /* The theme popovers' switch for it. */
    .di-season-toggle {
        display: flex;
        align-items: center;
        gap: 5px;
        margin: 0;
        font-weight: bold;
        cursor: pointer;
    }
    .di-season-toggle input {
        margin: 0;
    }

    /* -- Reduced motion --
       For a viewer whose system asks for less motion, every transition and
       animation in our markup (MOTION_SCOPE) ends at once.
       0.01ms, not 0 or none: code that waits for transitionend or
       animationend still gets it. :where() keeps the selector at zero
       specificity, so the exceptions after it win. d3 transitions, which
       no stylesheet reaches, ask ui/motion.ts. */
    @media (prefers-reduced-motion: reduce) {
        ${MOTION_SCOPE_RULE} {
            transition-duration: 0.01ms !important;
            transition-delay: 0s !important;
            animation-duration: 0.01ms !important;
            animation-delay: 0s !important;
            animation-iteration-count: 1 !important;
        }
        /* Spinners say "still loading": they keep turning. */
        .di-spinner {
            animation-duration: 1s !important;
            animation-iteration-count: infinite !important;
        }
        .di-pie-updating-badge .di-pie-updating-spin {
            animation-duration: 0.9s !important;
            animation-iteration-count: infinite !important;
        }
        /* The upload card still turns its panes (and pauses), without the
           slide: each pane appears where the slide's midpoint was. */
        .di-upload-card-pane {
            animation-duration: 15s !important;
            animation-iteration-count: infinite !important;
        }
        .di-upload-card-pane--a { animation-name: di-swap-a; }
        .di-upload-card-pane--b { animation-name: di-swap-b; }
        .di-upload-card-pane--c { animation-name: di-swap-c; }
        /* The seasonal pieces stay where they are, scattered down the
           margins (each lane's --di-rest). */
        .di-season-lane,
        .di-season-piece {
            animation: none !important;
        }
        .di-season-lane {
            transform: translateY(var(--di-rest, -50%));
        }
    }
    @keyframes di-swap-a {
        0%, 30.4% { opacity: 1; }
        30.5%, 97.4% { opacity: 0; }
        97.5%, 100% { opacity: 1; }
    }
    @keyframes di-swap-b {
        0%, 30.4% { opacity: 0; }
        30.5%, 63.4% { opacity: 1; }
        63.5%, 100% { opacity: 0; }
    }
    @keyframes di-swap-c {
        0%, 63.4% { opacity: 0; }
        63.5%, 97.4% { opacity: 1; }
        97.5%, 100% { opacity: 0; }
    }
  `;

/**
 * Injects the global stylesheet into the document head exactly once.
 */
export function injectGlobalStyles() {
  if (document.getElementById('danbooru-insights-global-css')) return;
  const style = document.createElement('style');
  style.id = 'danbooru-insights-global-css';
  style.textContent = GLOBAL_CSS;
  document.head.appendChild(style);
}
