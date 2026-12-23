/**
 * Toast notification component for Danbooru Insights.
 *
 * Displays non-blocking, auto-dismissing messages in the bottom-right corner.
 * Replaces alert() calls with a consistent in-page notification system.
 *
 * Usage:
 *   import { showToast } from '../ui/toast';
 *   showToast({ type: 'success', message: 'Settings saved.' });
 *   showToast({ type: 'error', message: 'Sync failed.', duration: 8000 });
 *
 * A toast says that something happened. A question about something on the
 * page belongs beside that thing (the graph's: `grass-notice.ts`), and so
 * does a fact that stays true.
 */

type ToastType = 'success' | 'error' | 'warn' | 'info';

interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  type: ToastType;
  message: string;
  /**
   * Override the auto-dismiss time in ms (by default long enough to read,
   * see `readingTime`). 0 disables it. The time runs only while the tab is
   * on screen and no toast has the pointer or the keyboard focus.
   */
  duration?: number;
  /**
   * Inline action buttons rendered between the message and the close (×).
   * Clicking an action invokes `onClick` and dismisses the toast.
   */
  actions?: ToastAction[];
  /**
   * Fires when the toast is dismissed via the close (×) button or the
   * auto-dismiss timer. NOT fired when an action button is clicked — the
   * action's own `onClick` carries that intent. Useful for distinguishing
   * "user explicitly walked away from this prompt" from "user took an
   * action," e.g. session-level dismissal of recurring suggestions.
   */
  onClose?: () => void;
  /**
   * At most one toast per key on screen: while one is shown, another call
   * with the same key puts its message in that one and restarts its
   * auto-dismiss timer instead of stacking a copy (a button clicked again
   * and again while it is locked).
   */
  key?: string;
}

/** Bounds of the time a toast stays, and the time a character takes. */
const MIN_DURATION_MS = 5000;
const MAX_READING_MS = 10_000;
const MS_PER_CHARACTER = 80;

/** A toast with a button (Undo), or an error, stays at least this long. */
const LONG_DURATION_MS = 10_000;

/** What a toast has left at least once the pointer or the focus leaves. */
const MIN_RESUME_MS = 2000;

const MAX_TOASTS = 5;

/** How long `options`' toast stays by default. */
function readingTime(options: ToastOptions): number {
  if (options.type === 'error' || options.actions?.length) {
    return LONG_DURATION_MS;
  }
  return Math.min(
    MAX_READING_MS,
    Math.max(MIN_DURATION_MS, options.message.length * MS_PER_CHARACTER),
  );
}

/** A toast on screen and its auto-dismiss timer. */
interface ActiveToast {
  el: HTMLElement;
  key?: string;
  /** The pointer is on it. */
  hovered: boolean;
  /** Time left when the timer last stopped; 0 for a toast that stays. */
  remaining: number;
  /** When the timer last started; null while it is stopped. */
  startedAt: number | null;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** The full time again, with a new message (a repeat of its key). */
  restart(message: string): void;
  expire(): void;
}

/** The toasts on screen, oldest first; one sliding out is not in it. */
const activeToasts: ActiveToast[] = [];

let container: HTMLElement | null = null;

function getContainer(): HTMLElement {
  if (container && document.body.contains(container)) return container;
  // A tab out of sight stops the timers, so a toast shown there is still up
  // when the viewer comes back.
  if (!container) document.addEventListener('visibilitychange', updateTimers);
  container = document.createElement('div');
  container.className = 'di-toast-container';
  document.body.appendChild(container);
  return container;
}

/** Whether every toast waits: nobody looks, or somebody is on one of them. */
function isHeld(): boolean {
  if (document.hidden) return true;
  return activeToasts.some(
    t => t.hovered || t.el.contains(document.activeElement),
  );
}

/**
 * Starts or stops every toast's timer. All of them together: one that left
 * would move the others under the pointer.
 */
function updateTimers(): void {
  const held = isHeld();
  for (const toast of activeToasts) {
    if (toast.remaining <= 0) continue;
    if (held && toast.startedAt !== null) {
      clearTimeout(toast.timer);
      const left = toast.remaining - (Date.now() - toast.startedAt);
      toast.remaining = Math.max(MIN_RESUME_MS, left);
      toast.startedAt = null;
    } else if (!held && toast.startedAt === null) {
      toast.startedAt = Date.now();
      toast.timer = setTimeout(toast.expire, toast.remaining);
    }
  }
}

function removeToast(toast: ActiveToast): void {
  const idx = activeToasts.indexOf(toast);
  if (idx === -1) return;
  activeToasts.splice(idx, 1);
  clearTimeout(toast.timer);
  const {el} = toast;
  el.classList.remove('di-toast-visible');
  el.classList.add('di-toast-exit');
  const onEnd = () => {
    el.removeEventListener('transitionend', onEnd);
    el.remove();
  };
  el.addEventListener('transitionend', onEnd);
  // Fallback removal if transitionend doesn't fire (e.g. display:none)
  setTimeout(onEnd, 350);
  // It may have been the one that held the others.
  updateTimers();
}

/**
 * Show a toast notification.
 */
export function showToast(options: ToastOptions): void {
  const {type, message, key} = options;

  const shown =
    key === undefined ? undefined : activeToasts.find(t => t.key === key);
  if (shown && document.body.contains(shown.el)) {
    shown.restart(message);
    return;
  }

  const parent = getContainer();

  // Evict oldest toasts beyond the max.
  while (activeToasts.length >= MAX_TOASTS) removeToast(activeToasts[0]);

  const el = document.createElement('div');
  el.className = `di-toast di-toast-${type}`;
  // Read out when it appears: an error at once, the rest when the reader
  // is idle.
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');

  const msgSpan = document.createElement('span');
  msgSpan.className = 'di-toast-message';
  msgSpan.textContent = message;
  el.appendChild(msgSpan);

  const duration = options.duration ?? readingTime(options);
  const toast: ActiveToast = {
    el,
    key,
    hovered: false,
    remaining: duration,
    startedAt: null,
    timer: undefined,
    restart: text => {
      if (msgSpan.textContent !== text) msgSpan.textContent = text;
      clearTimeout(toast.timer);
      toast.remaining = duration;
      toast.startedAt = null;
      updateTimers();
    },
    expire: () => {
      options.onClose?.();
      removeToast(toast);
    },
  };

  for (const action of options.actions ?? []) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'di-toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      // A second click while it slides out must not act twice.
      if (!activeToasts.includes(toast)) return;
      action.onClick();
      removeToast(toast);
    });
    el.appendChild(btn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'di-toast-close';
  closeBtn.textContent = '\u00d7'; // ×
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.addEventListener('click', () => {
    if (activeToasts.includes(toast)) toast.expire();
  });
  el.appendChild(closeBtn);

  // Pointer events, not mouse ones: a finger leaves when it lifts, where a
  // tap's emulated mouse would stay on the toast and hold it for good.
  const hover = (on: boolean) => () => {
    toast.hovered = on;
    updateTimers();
  };
  el.addEventListener('pointerenter', hover(true));
  el.addEventListener('pointerleave', hover(false));
  el.addEventListener('pointercancel', hover(false));
  el.addEventListener('focusin', updateTimers);
  // The focus has not moved yet when focusout fires.
  el.addEventListener('focusout', () => setTimeout(updateTimers, 0));

  parent.appendChild(el);
  activeToasts.push(toast);

  // Trigger enter animation on next frame.
  requestAnimationFrame(() => {
    el.classList.add('di-toast-visible');
  });

  updateTimers();
}
