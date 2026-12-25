/**
 * An entry of its own in the browser's history for a popover, so that a
 * phone's back button or gesture closes it and not the page (the full-screen
 * modals and the list window keep theirs: ui/modal.ts, ui/list-dialog.ts).
 *
 * Unlike under those, the page can be scrolled while the popover is open,
 * and going back would scroll it to where it was: the page's entry is set
 * not to restore its scroll until it is the current one again.
 */

/** Marks the entry in `history.state`. */
const MARK = 'diPopoverOpen';

/**
 * Whether the current entry is a popover's. What opens over a popover (a
 * modal) takes the entry over instead of adding one, which would leave one
 * back press that does nothing.
 */
export const isPopoverEntry = (): boolean => !!history.state?.[MARK];

export interface BackEntry {
  /** The popover opened: the next back press is its own. */
  take(): void;
  /** It closed some other way: its entry goes. */
  drop(): void;
  /**
   * It closed and the entry stays: something else takes it over, or the
   * page is being left (going back could call that off).
   */
  release(): void;
}

/** `onBack`: the viewer went back while the popover held its entry. */
export function createBackEntry(onBack: () => void): BackEntry {
  let held = false;
  /** `history.back()` was asked for and its popstate has not come yet. */
  let leaving = false;
  let listening = false;
  let restoring: ReturnType<typeof setTimeout> | undefined;

  const push = () => {
    clearTimeout(restoring);
    if (history.scrollRestoration === 'auto') {
      history.scrollRestoration = 'manual';
    }
    history.pushState({...history.state, [MARK]: true}, '', location.href);
    // The new entry has a scroll of its own to come back to.
    if (history.scrollRestoration) history.scrollRestoration = 'auto';
  };

  const onPopState = () => {
    if (isPopoverEntry()) return;
    // An entry of what took this one over: the page's is still below.
    if (history.state?.diModalOpen) return;
    if (leaving) {
      leaving = false;
      if (held) {
        // Opened again before the browser had gone back.
        push();
        return;
      }
    }
    window.removeEventListener('popstate', onPopState);
    listening = false;
    if (history.scrollRestoration === 'manual') {
      // Not at once: a browser may restore the scroll after this event.
      restoring = setTimeout(() => {
        history.scrollRestoration = 'auto';
      }, 100);
    }
    if (!held) return;
    held = false;
    onBack();
  };

  return {
    take() {
      if (held) return;
      held = true;
      if (!listening) window.addEventListener('popstate', onPopState);
      listening = true;
      if (!isPopoverEntry()) push();
    },
    drop() {
      if (!held) return;
      held = false;
      if (leaving || !isPopoverEntry()) return;
      leaving = true;
      history.back();
    },
    release() {
      held = false;
    },
  };
}
