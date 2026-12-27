// @vitest-environment jsdom
/**
 * `actAsButton`: a <span> drawn as a button (the status line's 📊 and ⚙)
 * that a keyboard can reach and press.
 */
import {describe, expect, it, vi} from 'vitest';
import {actAsButton} from '../../src/ui/keyboard-button';

function span(): HTMLSpanElement {
  const el = document.createElement('span');
  document.body.appendChild(el);
  return el;
}

function press(el: HTMLElement, key: string, repeat = false): KeyboardEvent {
  const e = new KeyboardEvent('keydown', {key, repeat, cancelable: true});
  el.dispatchEvent(e);
  return e;
}

describe('actAsButton', () => {
  it('gives the element a button role, a name and a Tab stop', () => {
    const el = span();
    actAsButton(el, 'Sync settings');

    expect(el.getAttribute('role')).toBe('button');
    expect(el.getAttribute('aria-label')).toBe('Sync settings');
    expect(el.tabIndex).toBe(0);
  });

  it('keeps a role the element already has', () => {
    const el = span();
    el.setAttribute('role', 'switch');
    actAsButton(el);

    expect(el.getAttribute('role')).toBe('switch');
    expect(el.hasAttribute('aria-label')).toBe(false);
  });

  it('clicks on Enter and Space, with no click count, and keeps the page still', () => {
    const el = span();
    actAsButton(el);
    const clicks: number[] = [];
    el.addEventListener('click', e => clicks.push(e.detail));

    const enter = press(el, 'Enter');
    const space = press(el, ' ');

    expect(clicks).toEqual([0, 0]);
    expect(enter.defaultPrevented).toBe(true);
    expect(space.defaultPrevented).toBe(true);
  });

  it('does not click again while a key is held, nor on other keys', () => {
    const el = span();
    actAsButton(el);
    const onClick = vi.fn();
    el.addEventListener('click', onClick);

    press(el, 'Enter', true);
    const a = press(el, 'a');

    expect(onClick).not.toHaveBeenCalled();
    expect(a.defaultPrevented).toBe(false);
  });
});
