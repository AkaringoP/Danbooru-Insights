import {CONFIG} from './config';
import {injectGlobalStyles} from './styles';
import {Database} from './core/database';
import {SettingsManager, migrateNsfwKey} from './core/settings';
import {applyDashboardTheme, markPageTheme} from './ui/theme-palette';
import {RateLimitedFetch} from './core/rate-limiter';
import {TabCoordinator} from './core/tab-coordinator';
import {GrassLoadGate} from './core/grass-load-gate';
import {ProfileContext} from './core/profile-context';
import {GrassApp} from './apps/grass-app';
import {UserAnalyticsApp} from './apps/user-analytics-app';
import {TagAnalyticsApp} from './apps/tag-analytics-app';
import {scheduleUpdateCheck} from './core/update-check';
import {shouldRunDiagnostic, showDiagnostic} from './dev/diagnostic';
import {installLogCapture} from './dev/log-capture';

// Reserved path segments that are not tag show pages
const WIKI_RESERVED = new Set(['search', 'show_or_new', 'new']);

/* --- Helper: Tag Detection --- */
/**
 * Detects the current tag name from the page URL.
 * Supports Wiki pages and Artist pages.
 * @return {string|null} The tag name, or null if not on a tag page.
 */
export function detectCurrentTag(): string | null {
  const path = window.location.pathname;

  // 1. Wiki Page: /wiki_pages/TAG_NAME (show page only)
  if (path.startsWith('/wiki_pages/')) {
    const segments = path.split('/').filter(s => s !== '');
    // Only /wiki_pages/TAG_NAME is valid (exactly 2 segments)
    if (segments.length !== 2) return null;
    const rawName = segments[1];
    // Exclude reserved action names
    if (WIKI_RESERVED.has(rawName)) return null;
    return decodeURIComponent(rawName);
  }

  // 2. Artist Page: /artists/NUMERIC_ID (show page only)
  if (path.startsWith('/artists/')) {
    const segments = path.split('/').filter(s => s !== '');
    // Only /artists/NUMERIC_ID is valid (exactly 2 segments, numeric ID)
    if (segments.length !== 2 || !/^\d+$/.test(segments[1])) return null;

    // 2a. Data Attribute (Primary)
    if (document.body.dataset.artistName) {
      return document.body.dataset.artistName;
    }

    // 2b. "View posts" Link (Fallback)
    const postLink = document.querySelector('a[href^="/posts?tags="]');
    if (postLink) {
      const urlParams = new URLSearchParams(
        (postLink as HTMLAnchorElement).search,
      );
      return urlParams.get('tags');
    }
  }

  return null;
}

/**
 * Marks the page's theme, now and whenever Danbooru's toggles, for what
 * stands on the page itself, and updates the dashboard containers with it
 * (auto mode only).
 */
function observeDanbooruTheme(settings: SettingsManager): void {
  markPageTheme();
  const observer = new MutationObserver(() => {
    markPageTheme();
    // A graph without a theme of its own goes with the page.
    settings.applyTheme(settings.getTheme());
    if (settings.getDarkMode() !== 'auto') return;
    applyDashboardTheme(settings);
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['data-current-user-theme'],
  });
}

/**
 * Syncs dashboard theme across tabs. When another tab changes the theme
 * preference in localStorage, the `storage` event fires here (not in the
 * originating tab), and we re-read settings + re-apply the theme.
 */
function observeCrossTabSettings(settings: SettingsManager): void {
  const settingsKey = `${CONFIG.STORAGE_PREFIX}settings`;
  window.addEventListener('storage', e => {
    if (e.key !== settingsKey) return;
    // Reload settings from localStorage and re-apply theme
    settings.settings = settings.load();
    applyDashboardTheme(settings);
  });
}

/**
 * Main entry point for the script.
 * Initializes context, database, settings, and applications.
 */
async function main(): Promise<void> {
  // Diagnostic panel: defer opening until the first app sync + render
  // completes, so the panel's DB reads reflect post-sync state rather
  // than a stale pre-sync snapshot. GrassApp dispatches
  // `di:sync-complete` on successful initial render; a timeout fallback
  // covers pages where GrassApp doesn't run (tag pages, error pages)
  // and unusually slow syncs.
  if (shouldRunDiagnostic()) {
    // Mirror console output into the panel's Logs section. Installed before
    // any app starts so a sync failure later in the session is captured:
    // mobile browsers have no DevTools to read it from otherwise.
    installLogCapture();
    let fired = false;
    const openDiag = () => {
      if (fired) return;
      fired = true;
      void showDiagnostic();
    };
    window.addEventListener('di:sync-complete', openDiag, {once: true});
    setTimeout(openDiag, 6000);
  }

  // Guard: skip non-Danbooru pages (nginx/CDN error pages like 429, 502, etc.)
  // Real Danbooru pages always have body classes (e.g., "c-users a-show").
  // Error pages served by nginx have a bare <body> with no classes.
  if (document.body.classList.length === 0) return;

  // Inject styles only on valid Danbooru pages
  injectGlobalStyles();

  // One-time NSFW localStorage key migration. Idempotent.
  migrateNsfwKey();

  // Shared Singletons
  const db = new Database();
  const settings = new SettingsManager();

  // Dashboard theme: observe Danbooru's theme for 'auto' mode
  observeDanbooruTheme(settings);
  observeCrossTabSettings(settings);

  // Shared rate limiter: one per tab, coordinated across tabs
  const rl = CONFIG.RATE_LIMITER;
  const rateLimiter = new RateLimitedFetch(
    rl.concurrency,
    rl.jitter,
    rl.rps,
    rl.burst,
  );

  // Cross-tab coordination
  const coordinator = new TabCoordinator();
  coordinator.onTabCountChange = count => {
    // Not floored: the rate may be fractional (4.5), and flooring a split
    // would quietly drop the tabs' total below the configured rate.
    const rps = Math.max(1, rl.rps / count);
    const conc = Math.max(1, Math.floor(rl.concurrency / count));
    rateLimiter.updateLimits(rps, conc, count);
  };
  coordinator.onBackoffReceived = until => {
    rateLimiter.setBackoff(until);
  };
  rateLimiter.onBackoff = until => {
    coordinator.broadcastBackoff(until);
  };
  rateLimiter.onBusyChange = busy => coordinator.setBusy(busy);
  coordinator.start();

  // Routing
  const targetTagName = detectCurrentTag();

  if (targetTagName) {
    scheduleUpdateCheck(rateLimiter);
    // Tag Analytics Mode (Wiki or Artist)
    const tagAnalytics = new TagAnalyticsApp(
      db,
      settings,
      targetTagName,
      rateLimiter,
    );
    // Fire-and-forget: top-level app entry; errors logged inside.
    void tagAnalytics.run();
  } else {
    // Profile Mode
    const context = new ProfileContext();
    if (!context.isValidProfile()) {
      return;
    }
    scheduleUpdateCheck(rateLimiter);

    // Grass first: the report button waits while the graph loads.
    const grassGate = new GrassLoadGate();
    const grass = new GrassApp(db, settings, context, rateLimiter, grassGate);
    const userAnalytics = new UserAnalyticsApp(
      db,
      settings,
      context,
      rateLimiter,
      grassGate,
    );

    // Execution (fire-and-forget): top-level app entries.
    void grass.run();
    void userAnalytics.run();
  }
}

// Run
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => void main());
} else {
  void main();
}
