// @vitest-environment jsdom
/**
 * Keyed toasts: a message shown again while it is still on screen keeps the
 * one toast up instead of stacking a copy (the 📊 lock toast, clicked again
 * and again while Grass loads).
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';

type ToastModule = typeof import('../../src/ui/toast');

let showToast: ToastModule['showToast'];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0));
  document.body.innerHTML = '';
  // Fresh module state (container, active and keyed toasts) per test.
  vi.resetModules();
  ({showToast} = await import('../../src/ui/toast'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const toasts = () => document.querySelectorAll('.di-toast');

describe('showToast — key', () => {
  it('shows one toast for repeated calls with the same key', () => {
    showToast({type: 'info', message: 'Wait.', key: 'lock'});
    showToast({type: 'info', message: 'Wait.', key: 'lock'});
    showToast({type: 'info', message: 'Wait.', key: 'lock'});

    expect(toasts()).toHaveLength(1);
  });

  it('a repeat restarts the timer of the one on screen', () => {
    showToast({type: 'info', message: 'Wait.', key: 'lock', duration: 3000});
    vi.advanceTimersByTime(2000);
    showToast({type: 'info', message: 'Wait.', key: 'lock', duration: 3000});

    vi.advanceTimersByTime(2000); // 4 s after the first, 2 s after the repeat
    expect(toasts()).toHaveLength(1);

    vi.advanceTimersByTime(1000 + 350); // the repeat's 3 s, then the exit
    expect(toasts()).toHaveLength(0);
  });

  it('a repeat brings its message up to date', () => {
    showToast({type: 'info', message: 'Preparing (10%).', key: 'p'});
    showToast({type: 'info', message: 'Preparing (60%).', key: 'p'});
    expect(toasts()).toHaveLength(1);
    expect(document.querySelector('.di-toast-message')?.textContent).toBe(
      'Preparing (60%).',
    );
  });

  it('shows a new one once the keyed toast is gone', () => {
    showToast({type: 'info', message: 'Wait.', key: 'lock', duration: 1000});
    vi.advanceTimersByTime(1000 + 350);
    expect(toasts()).toHaveLength(0);

    showToast({type: 'info', message: 'Wait.', key: 'lock', duration: 1000});
    expect(toasts()).toHaveLength(1);
  });

  it('stacks toasts without a key, and different keys apart', () => {
    showToast({type: 'info', message: 'A.'});
    showToast({type: 'info', message: 'A.'});
    showToast({type: 'info', message: 'B.', key: 'b'});
    showToast({type: 'info', message: 'C.', key: 'c'});

    expect(toasts()).toHaveLength(4);
  });
});

describe('showToast — for screen readers', () => {
  it('reads an error out at once and the rest politely', () => {
    showToast({type: 'error', message: 'Sync failed.'});
    showToast({type: 'warn', message: 'Slow.'});
    showToast({type: 'success', message: 'Saved.'});

    expect([...toasts()].map(t => t.getAttribute('role'))).toEqual([
      'alert',
      'status',
      'status',
    ]);
  });

  it('names its close button', () => {
    showToast({type: 'info', message: 'Hi.'});

    expect(
      document.querySelector('.di-toast-close')?.getAttribute('aria-label'),
    ).toBe('Dismiss');
  });
});

describe('showToast — how long it stays', () => {
  /** How long the toast is on screen, to 100 ms (its exit left out). */
  const stays = (options: Parameters<ToastModule['showToast']>[0]): number => {
    showToast(options);
    const el = [...toasts()].at(-1)!;
    let ms = 0;
    while (!el.classList.contains('di-toast-exit') && ms < 60_000) {
      vi.advanceTimersByTime(100);
      ms += 100;
    }
    return ms;
  };

  it('follows the length of the message, between 5 and 10 seconds', () => {
    expect(stays({type: 'success', message: 'Data cleared.'})).toBe(5000);
    expect(stays({type: 'warn', message: 'x'.repeat(100)})).toBe(8000);
    expect(stays({type: 'warn', message: 'x'.repeat(300)})).toBe(10_000);
  });

  it('gives an error and a toast with a button ten seconds', () => {
    expect(stays({type: 'error', message: 'No.'})).toBe(10_000);
    const actions = [{label: 'Undo', onClick: () => {}}];
    expect(stays({type: 'success', message: 'Tuned.', actions})).toBe(10_000);
  });
});

describe('showToast — the timer waits', () => {
  const only = () => document.querySelector<HTMLElement>('.di-toast');
  const setHidden = (hidden: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  };
  afterEach(() => vi.restoreAllMocks());

  it('while the tab is out of sight, so a toast shown there is seen', () => {
    setHidden(true);
    showToast({type: 'warn', message: 'Sync incomplete.'});
    vi.advanceTimersByTime(600_000);
    expect(toasts()).toHaveLength(1);

    setHidden(false);
    vi.advanceTimersByTime(4900);
    expect(toasts()).toHaveLength(1);
    vi.advanceTimersByTime(100 + 350);
    expect(toasts()).toHaveLength(0);
  });

  it('while the pointer is on any toast, for all of them', () => {
    showToast({type: 'info', message: 'A.'});
    showToast({type: 'info', message: 'B.'});
    vi.advanceTimersByTime(4900);
    only()!.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(60_000);
    expect(toasts()).toHaveLength(2);

    // Two seconds at least once it leaves, not the 100 ms that were left.
    only()!.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(1900);
    expect(toasts()).toHaveLength(2);
    vi.advanceTimersByTime(100 + 350);
    expect(toasts()).toHaveLength(0);
  });

  it('while the keyboard focus is on its button', () => {
    showToast({
      type: 'success',
      message: 'Tuned.',
      actions: [{label: 'Undo', onClick: () => {}}],
    });
    const undo = document.querySelector<HTMLElement>('.di-toast-action')!;
    undo.focus();
    vi.advanceTimersByTime(60_000);
    expect(toasts()).toHaveLength(1);

    undo.blur();
    vi.advanceTimersByTime(10_000 + 350);
    expect(toasts()).toHaveLength(0);
  });

  it('goes on for the others when the toast under the pointer is closed', () => {
    showToast({type: 'info', message: 'A.'});
    showToast({type: 'info', message: 'B.'});
    only()!.dispatchEvent(new Event('pointerenter'));
    only()!.querySelector<HTMLElement>('.di-toast-close')!.click();
    vi.advanceTimersByTime(5000 + 350);
    expect(toasts()).toHaveLength(0);
  });

  it('runs an action once however often it is clicked', () => {
    const onClick = vi.fn();
    const onClose = vi.fn();
    showToast({
      type: 'success',
      message: 'Tuned.',
      onClose,
      actions: [{label: 'Undo', onClick}],
    });
    const undo = document.querySelector<HTMLElement>('.di-toast-action')!;
    undo.click();
    undo.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});
