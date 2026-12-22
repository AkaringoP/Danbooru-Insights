/**
 * The fields backfill's progress as a line of text (v10 stage 3), for a
 * user dashboard with no scatter plot to show it: the scatter is switched
 * off, locked, or has no points. The dashboard header holds the line.
 */

/** Starts a backfill run, or joins one, and reports its progress. */
export type BackfillRun = (
  onProgress: (current: number, total: number) => void,
) => Promise<void>;

/** The line's text at `current` of `total` (0 of 0 before the first page). */
export function backfillStatusText(current: number, total: number): string {
  if (total <= 0) return 'Updating stored posts…';
  const pct = Math.min(100, Math.round((current / total) * 100));
  return `Updating stored posts · ${pct}%`;
}

/**
 * Shows `run`'s progress in `line` while it runs. The line goes when the
 * run ends; after a failure it says so and stays. The returned promise
 * settles with the run and never rejects (the run's caller logs a failure).
 */
export async function showBackfillStatus(
  line: HTMLElement,
  run: BackfillRun,
): Promise<void> {
  line.textContent = backfillStatusText(0, 0);
  line.hidden = false;
  try {
    await run((current, total) => {
      line.textContent = backfillStatusText(current, total);
    });
    line.hidden = true;
    line.textContent = '';
  } catch {
    line.textContent =
      'Stored posts could not be updated; it tries again later.';
  }
}
