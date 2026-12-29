/**
 * Loading-spinner progress reporting types and helpers.
 *
 * Used by both `UserAnalyticsApp` and `TagAnalyticsApp` to surface what
 * the data layer is currently doing while the dashboard loads. Without
 * this, the spinner shows a static "Analyzing contributions and trends"
 * message: fine for a load of ~1-2 s, surprisingly long on the 5-15 s
 * paths that refresh counts past their count-cache TTL.
 *
 * Design:
 *   - The user dashboard's resource store (`dashboard-resources.ts`)
 *     formats the high-level label as `"Loading dashboard · <done>/<total>"`,
 *     one step per resource, and the detail line as the resource at work
 *     (`<resource>: <message>`, from the data layer's `reportSubStatus`).
 *   - The spinner consumes a flat `ProgressState` of `{label, detail?}`
 *     (last wins).
 */

/** Snapshot of the loading spinner UI state. */
export interface ProgressState {
  /** High-level phase label, e.g. `"Distributions · 5/9"`. */
  label: string;
  /**
   * Optional low-level detail emitted by the data layer's
   * `reportSubStatus` calls, e.g. `"Fetching Count: identity_v"`.
   */
  detail?: string;
}

/** Callback shape every loading flow expects. */
export type ReportProgress = (state: ProgressState) => void;
