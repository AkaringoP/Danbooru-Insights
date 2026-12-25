/**
 * Shared chrome for full-screen overlay modals.
 *
 * Both `UserAnalyticsApp` and `TagAnalyticsApp` previously hand-rolled
 * near-identical lifecycle plumbing: history.pushState on open, popstate
 * to close on browser back, Escape key to close, click-outside on the
 * backdrop to close, lockBodyScroll/unlockBodyScroll. The DOM content
 * inside the overlay differs per app (and stays caller-owned via
 * `innerHtml`), but the lifecycle is identical.
 *
 * One nuance preserved as a knob: `UserAnalyticsApp` fades the overlay
 * via `.visible` CSS class with a 200ms transition, while `TagAnalyticsApp`
 * toggles `display` directly. The helper carries both flows behind
 * `useFadeTransition`.
 *
 * With `dialog`, the overlay's window is a modal dialog for assistive
 * technology and the keyboard: `role="dialog"`, `aria-modal` and a label;
 * opening moves the focus into it, Tab and Shift+Tab stay inside it, and
 * closing puts the focus back where it was when the modal opened.
 */
import {lockBodyScroll, unlockBodyScroll} from '../core/scroll-lock';
import {isPopoverEntry} from './back-entry';

export interface ModalOptions {
  /**
   * Overlay element id. Also used as the `history.state.diModalOpen`
   * sentinel so multiple modals on the same page can each route their
   * own browser-back close.
   */
  id: string;

  /** HTML inserted into the overlay (window, close button, content area). */
  innerHtml: string;

  /**
   * Returns the effective theme for `data-di-theme`. Called once at
   * create-time. Omit to skip theme attribution.
   */
  resolveTheme?: () => 'light' | 'dark';

  /**
   * Use the `.visible` CSS-class fade transition (200ms) instead of
   * toggling `style.display` directly. Default: false.
   */
  useFadeTransition?: boolean;

  /** Synchronous hook fired before the hide path begins. */
  onBeforeClose?: () => void;

  /**
   * Hook fired after the hide completes (after the fade delay when
   * `useFadeTransition` is set).
   */
  onAfterClose?: () => void;

  /** Makes the overlay's window a modal dialog (see the file comment). */
  dialog?: {
    /** Id of the window element inside `innerHtml`. */
    windowId: string;
    /** Its accessible name. */
    label: string;
  };
}

export interface ModalHandle {
  overlay: HTMLElement;
  toggle: (show: boolean) => void;
  /** Whether it is open now (not while it fades out). */
  isOpen: () => boolean;
}

const FADE_MS = 200;
const handles = new WeakMap<HTMLElement, ModalHandle>();

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), ' +
  'select:not([disabled]), textarea:not([disabled]), ' +
  '[tabindex]:not([tabindex="-1"])';

/** The keyboard-reachable elements in `root` that are drawn, in order. */
function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    el => el.getClientRects().length > 0,
  );
}

/**
 * Keeps Tab inside `win`: from its last element (or from the window itself
 * going back) focus wraps round to the other end. Focus outside the window
 * (a popover on <body>) is left alone.
 */
function keepTabInside(e: KeyboardEvent, win: HTMLElement): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !win.contains(active)) return;
  const items = focusablesIn(win);
  if (items.length === 0) {
    e.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (active === first || active === win)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Creates (or returns) the overlay for a modal with the given options.
 * Idempotent: subsequent calls for the same `id` reuse the existing
 * handle, so wiring listeners or duplicate elements is impossible.
 */
export function createModal(options: ModalOptions): ModalHandle {
  const existingEl = document.getElementById(options.id);
  if (existingEl) {
    const existingHandle = handles.get(existingEl);
    if (existingHandle) return existingHandle;
  }

  const overlay =
    (existingEl as HTMLElement | null) ?? document.createElement('div');
  if (!existingEl) {
    overlay.id = options.id;
    if (options.resolveTheme?.() === 'dark') {
      overlay.setAttribute('data-di-theme', 'dark');
    }
    overlay.innerHTML = options.innerHtml;
    document.body.appendChild(overlay);
  }

  const win = options.dialog
    ? document.getElementById(options.dialog.windowId)
    : null;
  if (win && options.dialog) {
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-modal', 'true');
    win.setAttribute('aria-label', options.dialog.label);
    win.tabIndex = -1;
  }
  /** What had the focus when the modal opened, to give it back on close. */
  let opener: HTMLElement | null = null;
  const giveFocusBack = (): void => {
    const target = opener;
    opener = null;
    if (target && target.isConnected) target.focus({preventScroll: true});
  };

  const isCurrentlyVisible = (): boolean =>
    options.useFadeTransition
      ? overlay.classList.contains('visible')
      : overlay.style.display !== 'none' && overlay.style.display !== '';

  /** `history.back()` was asked for and its popstate has not come yet: a
   *  second close now would go back once more, off the page. */
  let leaving = false;

  /** Shown last, not closed since. The `visible` class comes a frame late. */
  let open = false;

  const toggle = (show: boolean): void => {
    if (show) {
      open = true;
      if (history.state?.diModalOpen !== options.id) {
        const entry = {diModalOpen: options.id};
        // Opened from a popover with an entry of its own: that one is taken
        // over, so that one back press leads to the page.
        if (isPopoverEntry()) history.replaceState(entry, '', location.href);
        else history.pushState(entry, '', location.href);
      }
      overlay.style.display = 'flex';
      if (options.useFadeTransition) {
        requestAnimationFrame(() => overlay.classList.add('visible'));
      }
      lockBodyScroll();
      if (win) {
        const active = document.activeElement;
        if (active instanceof HTMLElement && !win.contains(active)) {
          opener = active;
        }
        win.focus({preventScroll: true});
      }
      return;
    }

    // Route through history.back() so the URL stays in sync; the
    // popstate listener re-enters this branch with state cleared.
    if (history.state?.diModalOpen === options.id) {
      if (leaving) return;
      leaving = true;
      history.back();
      return;
    }

    open = false;
    options.onBeforeClose?.();

    if (options.useFadeTransition) {
      overlay.classList.remove('visible');
      setTimeout(() => {
        overlay.style.display = 'none';
        unlockBodyScroll();
        giveFocusBack();
        options.onAfterClose?.();
      }, FADE_MS);
    } else {
      overlay.style.display = 'none';
      unlockBodyScroll();
      giveFocusBack();
      options.onAfterClose?.();
    }
  };

  // Close when the backdrop itself receives the click (children pass through).
  overlay.addEventListener('click', e => {
    if (e.target === overlay) toggle(false);
  });

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!isCurrentlyVisible()) return;
    if (e.key === 'Escape') toggle(false);
    else if (e.key === 'Tab' && win) keepTabInside(e, win);
  });

  window.addEventListener('popstate', () => {
    leaving = false;
    if (isCurrentlyVisible() && history.state?.diModalOpen !== options.id) {
      toggle(false);
    }
  });

  const handle: ModalHandle = {overlay, toggle, isOpen: () => open};
  handles.set(overlay, handle);
  return handle;
}
