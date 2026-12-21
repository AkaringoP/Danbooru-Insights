/**
 * The viewer's "reduce motion" setting, for motion drawn from script.
 *
 * CSS transitions and animations inside our markup are cut to an instant by
 * the `@media (prefers-reduced-motion: reduce)` block in styles.ts. A d3
 * transition interpolates attributes from script, which no stylesheet
 * reaches, and a timer that waits for a fade to end would leave a blank
 * when the fade is instant: those ask here.
 */

/** Whether the viewer asked the system for less motion. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** `ms`, or 0 when the viewer asked for less motion. */
export function motionMs(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}
