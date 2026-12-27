// @vitest-environment jsdom
/**
 * `createModal`'s `dialog` option: the window is a labelled modal dialog,
 * takes the focus when the modal opens, keeps Tab inside it, and gives the
 * focus back on close.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createModal, type ModalHandle} from '../../src/ui/modal';

let seq = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0));
  // jsdom lays nothing out: every element counts as drawn.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue({
    length: 1,
  } as DOMRectList);
  document.body.innerHTML = '<button id="opener">open</button>';
  history.replaceState(null, '');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A modal with a close button, a link and an input; ids unique per test. */
function open(fade = false): {modal: ModalHandle; win: HTMLElement} {
  const id = `m${++seq}`;
  const modal = createModal({
    id,
    useFadeTransition: fade,
    dialog: {windowId: `${id}-win`, label: 'Report'},
    innerHtml: `
      <div id="${id}-win">
        <button id="${id}-close">x</button>
        <a href="#">link</a>
        <input id="${id}-last">
      </div>`,
  });
  document.getElementById('opener')!.focus();
  modal.toggle(true);
  return {modal, win: document.getElementById(`${id}-win`)!};
}

/** Closes without going through history.back() (jsdom's is async). */
function close(modal: ModalHandle): void {
  history.replaceState(null, '');
  modal.toggle(false);
}

function tab(shift = false): KeyboardEvent {
  const e = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey: shift,
    bubbles: true,
    cancelable: true,
  });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
}

describe('createModal — dialog', () => {
  it('marks the window as a labelled modal dialog', () => {
    const {win} = open();

    expect(win.getAttribute('role')).toBe('dialog');
    expect(win.getAttribute('aria-modal')).toBe('true');
    expect(win.getAttribute('aria-label')).toBe('Report');
    expect(win.tabIndex).toBe(-1);
  });

  it('moves the focus into the window on open and back on close', () => {
    const {modal, win} = open();
    expect(document.activeElement).toBe(win);

    close(modal);

    expect(document.activeElement?.id).toBe('opener');
  });

  it('gives the focus back once a fading modal has faded', () => {
    const {modal} = open(true);
    close(modal);
    expect(document.activeElement?.id).not.toBe('opener');

    vi.advanceTimersByTime(200);

    expect(document.activeElement?.id).toBe('opener');
  });

  it('wraps Tab from the last element to the first, and back', () => {
    const {win} = open();
    const items = win.querySelectorAll<HTMLElement>('button, a, input');
    items[2].focus();

    expect(tab().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[0]);

    expect(tab(true).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[2]);
  });

  it('sends Shift+Tab from the window itself to the last element', () => {
    const {win} = open();
    tab(true);

    expect(document.activeElement?.id).toBe(
      `${win.id.replace('-win', '')}-last`,
    );
  });

  it('leaves Tab alone between elements, and once the modal is closed', () => {
    const {modal, win} = open();
    win.querySelector<HTMLElement>('button')!.focus();
    expect(tab().defaultPrevented).toBe(false);

    close(modal);
    expect(tab().defaultPrevented).toBe(false);
  });

  it('closed twice at once, goes back one entry, not off the page', () => {
    const {modal} = open();
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});

    modal.toggle(false);
    modal.toggle(false);
    expect(back).toHaveBeenCalledTimes(1);

    // The popstate of that one arrives; opened again, it closes again.
    history.replaceState(null, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    modal.toggle(true);
    modal.toggle(false);
    expect(back).toHaveBeenCalledTimes(2);
  });

  it('without `dialog`, leaves the focus where it was', () => {
    const modal = createModal({id: `m${++seq}`, innerHtml: '<div>x</div>'});
    document.getElementById('opener')!.focus();
    modal.toggle(true);

    expect(document.activeElement?.id).toBe('opener');
  });
});
