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

/** How long content that a tab or a switch replaced in place fades in. */
const SWAP_FADE_MS = 160;

/**
 * Fades `el` in, to mark content replaced in place: without it a list that
 * changes under a tab looks as if the click did nothing, or as a jump.
 * Nothing waits for it, the new content is there at once, and a viewer who
 * asked for less motion gets no fade.
 */
export function fadeIn(el: Element): void {
  const ms = motionMs(SWAP_FADE_MS);
  // (A stand-in for a browser has no Web Animations.)
  if (ms === 0 || typeof el.animate !== 'function') return;
  el.animate([{opacity: 0}, {opacity: 1}], {duration: ms, easing: 'ease-out'});
}
