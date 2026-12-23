import {DataManager} from '../core/data-manager';
import {GraphRenderer} from '../ui/graph-renderer';
import {createLogger} from '../core/logger';
import {hideGrassNotice, showGrassNotice} from '../ui/grass-notice';
import {showToast} from '../ui/toast';
import {
  computeAutoThresholds,
  detectSaturation,
  dismissSuggestion,
  fetchActiveDayCounts,
  MIN_ACTIVE_DAYS,
  mostRecentBoundary,
  wasDismissed,
  wouldTuningImprove,
} from '../core/threshold-tuner';
import {GrassLoadGate} from '../core/grass-load-gate';
import type {RateLimitedFetch} from '../core/rate-limiter';
import type {Database} from '../core/database';
import type {SettingsManager} from '../core/settings';
import type {ProfileContext} from '../core/profile-context';
import type {Metric, Threshold4} from '../types';

const log = createLogger('GrassApp');

/** How long after opening a profile the daily Grass cache sweep waits. */
const GRASS_SWEEP_DELAY_MS = 10_000;

/**
 * GrassApp: Encapsulates the contribution graph visualization logic.
 * Manages data fetching, processing, and rendering of the GitHub-style grass graph.
 */
export class GrassApp {
  db: Database;
  settings: SettingsManager;
  context: ProfileContext;
  rateLimiter: RateLimitedFetch;
  /** On while the current view loads; holds the report button (G-7). */
  readonly loadGate: GrassLoadGate;

  /**
   * Initializes the GrassApp default instance.
   * @param {Database} db - The shared Dexie database instance.
   * @param {SettingsManager} settings - The settings manager instance.
   * @param {ProfileContext} context - The current profile context containing target user info.
   * @param {RateLimitedFetch} rateLimiter - The tab's shared rate limiter.
   * @param {GrassLoadGate=} loadGate - Shared with UserAnalyticsApp so its
   *     report button waits for the graph.
   */
  constructor(
    db: Database,
    settings: SettingsManager,
    context: ProfileContext,
    rateLimiter: RateLimitedFetch,
    loadGate: GrassLoadGate = new GrassLoadGate(),
  ) {
    this.db = db;
    this.settings = settings;
    this.context = context;
    this.rateLimiter = rateLimiter;
    this.loadGate = loadGate;
  }

  /**
   * Main entry point to execute the contribution graph logic.
   * Handles UI injection, data loading, and interactive rendering.
   * @return {Promise<void>} Resolves when the initial render is complete.
   */
  async run(): Promise<void> {
    const context = this.context;
    const targetUser = context.targetUser;
    if (!targetUser) return;

    const dataManager = new DataManager(this.db, this.rateLimiter);
    // We pass the Shared Settings instance to GraphRenderer
    const renderer = new GraphRenderer(this.settings, this.db);

    const userId = targetUser.id || targetUser.name;
    const injected = await renderer.injectSkeleton(dataManager, userId);
    if (!injected) {
      return;
    }

    // This visit, then — once a day, after the first paint has had its
    // turn — other users' Grass caches unopened for 90 days (T-606, G-6).
    void dataManager.noteGrassVisit(targetUser);
    setTimeout(() => {
      void dataManager.sweepGrassCache(userId);
    }, GRASS_SWEEP_DELAY_MS);

    let currentYear = new Date().getFullYear();
    let currentMetric: Metric = (this.settings.getLastMode(userId) ||
      'uploads') as Metric;

    const joinYear = targetUser.joinDate.getFullYear();
    const years: number[] = [];
    const startYear = Math.max(joinYear, 2005);
    for (let y = currentYear; y >= startYear; y--) years.push(y);

    // Supersede token for updateView (issue #4). Every run captures its
    // generation up front; selecting another metric/year starts a fresh
    // run with a higher one. A run that resumes from an await and finds
    // itself superseded stops touching the DOM — without this, the slower
    // fetch repainted the grass with the previous selection's data under
    // the new dropdown labels, and the post-render auto-tune prompt fired
    // once per stacked run. The superseded fetch is deliberately not
    // aborted: its pages keep flowing into the IndexedDB cache, so
    // returning to that metric/year later paints instantly.
    let viewGeneration = 0;

    const updateView = async () => {
      const gen = ++viewGeneration;
      const isCurrent = () => gen === viewGeneration;
      // Snapshot the selection this run serves — the shared bindings are
      // mutated by the dropdown handlers while this run is awaiting.
      const metric = currentMetric;
      let year = currentYear;

      let availableYears = [...years]; // Default full list

      // Filter years for Approvals based on promotion date (UI Only)
      if (metric === 'approvals') {
        const promoDate = await dataManager.fetchPromotionDate(targetUser.name);
        if (!isCurrent()) return;
        if (promoDate) {
          const promoYear = parseInt(promoDate.slice(0, 4), 10);
          availableYears = availableYears.filter(y => y >= promoYear);
          // Safety: If the year is older than promoYear, switch to promoYear
          if (year < promoYear) {
            year = promoYear;
            currentYear = promoYear; // keep the shared dropdown state in sync
          }
        }
      }

      const onYearChange = (y: number) => {
        currentYear = y;
        void updateView();
      };

      renderer.setLoading(true);
      // The gate follows this spinner: on now, off in `finally` only if this
      // run is still the current one (a superseded run keeps fetching into
      // the cache, but the report button must not wait for it).
      this.loadGate.set(true);
      try {
        // Initial render for layout (skeleton — scroll deferred to final render)
        await renderer.renderGraph(
          {},
          year,
          metric,
          targetUser,
          availableYears,
          onYearChange,
          async () => {
            renderer.setLoading(true);
            await dataManager.clearCache(currentMetric, targetUser);
            void updateView();
          },
          /* skipScroll */ true,
        );
        if (!isCurrent()) return;

        renderer.updateControls(
          availableYears,
          year,
          metric,
          onYearChange,
          newMetric => {
            currentMetric = newMetric as Metric;
            // A suggestion on screen was about the metric before.
            hideGrassNotice();
            // Save the new mode preference
            this.settings.setLastMode(userId, currentMetric);
            void updateView();
          },
          /* onRefresh */
          async () => {
            renderer.setLoading(true);
            await dataManager.clearCache(currentMetric, targetUser);
            void updateView();
          },
        );

        const onProgress = (count: number) => {
          // A superseded run's progress must not overwrite the newer
          // run's loading message.
          if (isCurrent())
            renderer.setLoading(true, `Fetching... ${count} items`);
        };

        const data = await dataManager.getMetricData(
          metric,
          targetUser,
          year,
          onProgress,
        );
        if (!isCurrent()) return;

        await renderer.renderGraph(
          data,
          year,
          metric,
          targetUser,
          availableYears,
          onYearChange,
          async () => {
            renderer.setLoading(true);
            await dataManager.clearCache(currentMetric, targetUser);
            void updateView();
          },
        );
        if (!isCurrent()) return;

        // Signal the diagnostic panel (if gated on) that the cache
        // is now up to date so it can read post-sync DB state. The
        // listener in main.ts uses `{once: true}`; subsequent
        // year/metric changes re-dispatch harmlessly.
        window.dispatchEvent(new CustomEvent('di:sync-complete'));

        // Order matters: scheduled sweep runs first. If it applies, the
        // saturation prompt sees hasProfileThresholds=true (or a fresh
        // tune time) and skips so the user isn't double-prompted.
        void (async () => {
          const refresh = () => void updateView();
          const ran = await this.maybeRunScheduledAutoTune(
            userId,
            refresh,
            isCurrent,
          );
          if (!ran) {
            await this.maybeSuggestAutoTune(userId, metric, refresh, isCurrent);
          }
        })();
      } catch (e: unknown) {
        log.error('Failed to render grass graph', {error: e});
        if (!isCurrent()) return;
        const message =
          e instanceof Error ? e.message : 'Unknown error occurred';
        // A suggestion on screen was about a graph no longer there.
        hideGrassNotice();
        renderer.renderError(message, () => void updateView());
      } finally {
        // A superseded run must not clear the spinner the newer run owns.
        if (isCurrent()) {
          renderer.setLoading(false);
          this.loadGate.set(false);
        }
      }
    };

    // Initial Load
    void updateView();
  }

  /**
   * The thresholds worth suggesting for the just-rendered grass, or null:
   * the active-day distribution is saturated *and* a tuning would
   * meaningfully redistribute it. Null too when the profile already has an
   * override, or the viewer said no (this page, or within a month).
   */
  private async suggestedThresholds(
    userId: string,
    metric: Metric,
  ): Promise<Threshold4 | null> {
    if (this.settings.hasProfileThresholds(userId, metric)) return null;
    if (wasDismissed(userId)) return null;
    if (this.settings.isTuneSnoozed(userId, metric)) return null;

    const samples = await fetchActiveDayCounts(this.db, userId, metric);
    if (samples.length < MIN_ACTIVE_DAYS) return null;

    const current = this.settings.getThresholdsForView(userId, metric);
    if (detectSaturation(samples, current) === null) return null;

    const proposed = computeAutoThresholds(samples);
    if (proposed === null) return null;
    return wouldTuningImprove(samples, current, proposed) ? proposed : null;
  }

  /**
   * Offers, under the graph, to apply per-profile thresholds when they would
   * help ({@link suggestedThresholds}), and takes an earlier offer away when
   * they would not. `isCurrent` false (another year or metric was chosen
   * meanwhile) leaves the graph's notice to the newer run.
   */
  async maybeSuggestAutoTune(
    userId: string,
    metric: Metric,
    refreshView: () => void,
    isCurrent: () => boolean = () => true,
  ): Promise<void> {
    try {
      const proposed = await this.suggestedThresholds(userId, metric);
      if (!isCurrent()) return;
      if (proposed === null) {
        hideGrassNotice();
        return;
      }

      // Don't re-prompt for a month: the viewer said no.
      const decline = () => {
        dismissSuggestion(userId);
        this.settings.snoozeTune(userId, metric);
      };
      showGrassNotice({
        message:
          "This user's activity doesn't fit the current thresholds well. Tune for this profile?",
        actions: [
          {
            label: 'Apply',
            onClick: () => {
              // hasProfileThresholds was already false at this point (the
              // guard above returned early otherwise), so Undo restores
              // the bare global fallback by clearing the override.
              this.settings.setProfileThresholds(userId, metric, proposed);
              this.settings.setProfileTuneTime(userId, metric, Date.now());
              refreshView();
              showToast({
                type: 'success',
                message: 'Thresholds tuned for this profile.',
                actions: [
                  {
                    label: 'Undo',
                    onClick: () => {
                      this.settings.clearProfileThreshold(userId, metric);
                      decline();
                      refreshView();
                    },
                  },
                ],
              });
            },
          },
          {label: 'Dismiss', onClick: decline},
        ],
      });
    } catch (e: unknown) {
      log.warn('Auto-tune suggestion check failed', {error: e});
    }
  }

  /**
   * Periodic-cadence auto-tune sweep. When the user has enabled the
   * scheduler, this checks all three metrics for the current profile and
   * — if the active period boundary has passed without a recorded
   * decision — collects the metrics whose proposed values would actually
   * change. If any candidates remain, shows a single notice under the graph
   * that applies (or skips) all of them in one go.
   *
   * Returns true when a scheduler-driven prompt was shown OR the period
   * was silently marked as handled (no-op tuning), so the caller can skip
   * the saturation prompt to avoid asking twice.
   */
  async maybeRunScheduledAutoTune(
    userId: string,
    refreshView: () => void,
    isCurrent: () => boolean = () => true,
  ): Promise<boolean> {
    try {
      const schedule = this.settings.getAutoTuneSchedule();
      if (!schedule.enabled) return false;
      // Shared session-dismiss memory with the saturation prompt: a "no" to
      // either is not followed by the other on the same page.
      if (wasDismissed(userId)) return false;

      const boundaryMs = mostRecentBoundary(
        new Date(),
        schedule.interval,
      ).getTime();
      const metrics: Metric[] = ['uploads', 'approvals', 'notes'];

      type Candidate = {
        metric: Metric;
        previous: Threshold4;
        proposed: Threshold4;
        hadOverride: boolean;
        changed: boolean;
      };
      const candidates: Candidate[] = [];

      for (const metric of metrics) {
        // Already decided this period for this metric.
        if (this.settings.getProfileTuneTime(userId, metric) >= boundaryMs) {
          continue;
        }
        const samples = await fetchActiveDayCounts(this.db, userId, metric);
        if (samples.length < MIN_ACTIVE_DAYS) continue;
        const proposed = computeAutoThresholds(samples);
        if (proposed === null) continue;
        const previous = this.settings.getThresholdsForView(userId, metric);
        const hadOverride = this.settings.hasProfileThresholds(userId, metric);
        const changed = !proposed.every((v, i) => v === previous[i]);
        candidates.push({metric, previous, proposed, hadOverride, changed});
      }

      // Another year or metric was chosen meanwhile: its run asks.
      if (!isCurrent()) return true;
      if (candidates.length === 0) return false;

      const changing = candidates.filter(c => c.changed);
      // If everything would be a no-op, mark the period as handled silently
      // so we don't re-check on every page load.
      if (changing.length === 0) {
        const now = Date.now();
        for (const c of candidates) {
          this.settings.setProfileTuneTime(userId, c.metric, now);
        }
        hideGrassNotice();
        return true;
      }

      const labelMap: Record<Metric, string> = {
        uploads: 'Uploads',
        approvals: 'Approvals',
        notes: 'Notes',
      };
      const labelList = changing.map(c => labelMap[c.metric]).join(', ');

      showGrassNotice({
        message: `Scheduled auto-tune ready: ${labelList}. Apply for this profile?`,
        actions: [
          {
            label: 'Apply',
            onClick: () =>
              this.applyScheduledTune(userId, changing, refreshView),
          },
          {
            label: 'Dismiss',
            onClick: () => {
              // Mark every candidate (including no-op ones) as decided
              // for this period so we don't re-prompt until the next
              // boundary passes.
              const now = Date.now();
              for (const c of candidates) {
                this.settings.setProfileTuneTime(userId, c.metric, now);
              }
              dismissSuggestion(userId);
            },
          },
        ],
      });
      return true;
    } catch (e: unknown) {
      log.warn('Scheduled auto-tune check failed', {error: e});
      return false;
    }
  }

  /** Applies a batch of scheduled tunings and shows a combined Undo toast. */
  private applyScheduledTune(
    userId: string,
    changing: Array<{
      metric: Metric;
      previous: Threshold4;
      proposed: Threshold4;
      hadOverride: boolean;
    }>,
    refreshView: () => void,
  ): void {
    const now = Date.now();
    for (const c of changing) {
      // Type narrowing: proposed is non-null in the changing list.
      this.settings.setProfileThresholds(userId, c.metric, c.proposed);
      this.settings.setProfileTuneTime(userId, c.metric, now);
    }
    refreshView();
    showToast({
      type: 'success',
      message: `Auto-tuned ${changing.length} metric${changing.length === 1 ? '' : 's'} for this profile.`,
      actions: [
        {
          label: 'Undo',
          onClick: () => {
            for (const c of changing) {
              if (c.hadOverride) {
                this.settings.setProfileThresholds(
                  userId,
                  c.metric,
                  c.previous,
                );
              } else {
                this.settings.clearProfileThreshold(userId, c.metric);
              }
              // Tune time stays — period remains "handled" so we don't
              // immediately re-prompt the user who just walked it back.
            }
            dismissSuggestion(userId);
            refreshView();
          },
        },
      ],
    });
  }
}
