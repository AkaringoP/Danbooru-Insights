// @vitest-environment jsdom
/**
 * The dashboard layout editor (v10 stage 3): rows in the layout's order,
 * switches, moves, locks, NEW marks, reset, and how it closes.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest';
import {
  closeLayoutEditor,
  isLayoutEditorOpen,
  type LayoutEditorItem,
  type LayoutEditorOptions,
  type LayoutEditorState,
  toggleLayoutEditor,
} from '../src/ui/dashboard-layout-editor';

const ITEMS: LayoutEditorItem[] = [
  {id: 'glance', title: 'At a glance', icon: '🔎'},
  {id: 'pie', title: 'Distribution', icon: '🥧'},
  {
    id: 'cloud',
    title: 'Tag Cloud',
    icon: '🏷️',
    lockedMessage: 'Tag cloud unlocks at 100 uploads.',
  },
];

function open(over: Partial<LayoutEditorOptions> = {}) {
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  const changes: LayoutEditorState[] = [];
  toggleLayoutEditor({
    anchor,
    items: ITEMS,
    state: {order: ['glance', 'pie', 'cloud'], hidden: new Set()},
    fresh: new Set(),
    dark: false,
    onChange: state => changes.push(state),
    ...over,
  });
  const editor = document.getElementById('di-layout-editor')!;
  const rows = () =>
    Array.from(editor.querySelectorAll<HTMLLIElement>('li')).map(
      li => li.dataset.id,
    );
  const row = (id: string) =>
    editor.querySelector<HTMLLIElement>(`li[data-id="${id}"]`)!;
  const move = (id: string, dir: 'up' | 'down') =>
    row(id).querySelector<HTMLButtonElement>(`[data-dir="${dir}"]`)!;
  return {anchor, editor, changes, rows, row, move};
}

beforeEach(() => {
  closeLayoutEditor();
  document.body.innerHTML = '';
});

describe('layout editor — rows', () => {
  it('lists the widgets in the layout order', () => {
    const {rows, editor} = open({
      state: {order: ['pie', 'cloud', 'glance'], hidden: new Set()},
    });
    expect(rows()).toEqual(['pie', 'cloud', 'glance']);
    expect(editor.getAttribute('role')).toBe('dialog');
  });

  it('shows a switch for each unlocked widget, off for a hidden one', () => {
    const {row} = open({
      state: {order: ['glance', 'pie', 'cloud'], hidden: new Set(['pie'])},
    });
    const sw = (id: string) =>
      row(id).querySelector<HTMLInputElement>('input[role="switch"]');
    expect(sw('glance')?.checked).toBe(true);
    expect(sw('pie')?.checked).toBe(false);
    expect(row('pie').classList.contains('di-layout-editor-row--off')).toBe(
      true,
    );
  });

  it("shows a lock and why in place of a locked widget's switch", () => {
    const {row} = open();
    expect(row('cloud').querySelector('input')).toBeNull();
    expect(row('cloud').textContent).toContain('🔒');
    expect(row('cloud').textContent).toContain(
      'Tag cloud unlocks at 100 uploads.',
    );
  });

  it('marks the fresh widgets NEW', () => {
    const {row} = open({fresh: new Set(['pie'])});
    expect(row('pie').textContent).toContain('NEW');
    expect(row('glance').textContent).not.toContain('NEW');
  });

  it('follows the dark theme on <body>', () => {
    const {editor} = open({dark: true});
    expect(editor.getAttribute('data-di-theme')).toBe('dark');
  });
});

describe('layout editor — changes', () => {
  it('hands on a widget switched off, then on again', () => {
    const {row, changes} = open();
    const sw = row('pie').querySelector<HTMLInputElement>('input')!;
    sw.click();
    expect([...changes[0].hidden]).toEqual(['pie']);
    sw.click();
    expect([...changes[1].hidden]).toEqual([]);
  });

  it('moves a widget and keeps the keyboard on it', () => {
    const {move, rows, changes} = open();
    move('glance', 'down').click();
    expect(rows()).toEqual(['pie', 'glance', 'cloud']);
    expect(changes[0].order).toEqual(['pie', 'glance', 'cloud']);
    expect(document.activeElement).toBe(move('glance', 'down'));
  });

  it('turns to the other arrow once a widget reaches an end', () => {
    const {move} = open();
    move('pie', 'up').click();
    expect(move('pie', 'up').disabled).toBe(true);
    expect(document.activeElement).toBe(move('pie', 'down'));
  });

  it('cannot move the first widget up or the last one down', () => {
    const {move} = open();
    expect(move('glance', 'up').disabled).toBe(true);
    expect(move('cloud', 'down').disabled).toBe(true);
    expect(move('pie', 'up').disabled).toBe(false);
  });

  it('can move a locked widget', () => {
    const {move, rows} = open();
    move('cloud', 'up').click();
    expect(rows()).toEqual(['glance', 'cloud', 'pie']);
  });

  it('resets to the default order with every widget on', () => {
    const {editor, rows, changes} = open({
      state: {order: ['cloud', 'pie', 'glance'], hidden: new Set(['pie'])},
    });
    editor
      .querySelector<HTMLButtonElement>(
        '.di-layout-editor-btn:not(.di-layout-editor-btn--done)',
      )!
      .click();
    expect(rows()).toEqual(['glance', 'pie', 'cloud']);
    expect(changes[0].order).toEqual(['glance', 'pie', 'cloud']);
    expect(changes[0].hidden.size).toBe(0);
  });
});

describe('layout editor — opening and closing', () => {
  it('closes on a second toggle', () => {
    const {anchor} = open();
    expect(anchor.getAttribute('aria-expanded')).toBe('true');
    toggleLayoutEditor({
      anchor,
      items: ITEMS,
      state: {order: [], hidden: new Set()},
      fresh: new Set(),
      dark: false,
      onChange: vi.fn(),
    });
    expect(isLayoutEditorOpen()).toBe(false);
    expect(anchor.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape, gives the focus back, and keeps the event from the modal', () => {
    const {anchor} = open();
    const modalHeard = vi.fn();
    document.addEventListener('keydown', modalHeard);
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}),
    );
    document.removeEventListener('keydown', modalHeard);
    expect(isLayoutEditorOpen()).toBe(false);
    expect(document.activeElement).toBe(anchor);
    expect(modalHeard).not.toHaveBeenCalled();
  });

  it('closes on Done', () => {
    const {editor} = open();
    editor
      .querySelector<HTMLButtonElement>('.di-layout-editor-btn--done')!
      .click();
    expect(isLayoutEditorOpen()).toBe(false);
  });

  it('stays open after a move or a reset (their buttons stay in the document)', async () => {
    const {move, editor} = open();
    await new Promise(resolve => setTimeout(resolve, 0));
    move('glance', 'down').click();
    expect(isLayoutEditorOpen()).toBe(true);
    editor
      .querySelector<HTMLButtonElement>(
        '.di-layout-editor-btn:not(.di-layout-editor-btn--done)',
      )!
      .click();
    expect(isLayoutEditorOpen()).toBe(true);
  });

  it('closes on a click outside, not on one inside', async () => {
    const {row} = open();
    await new Promise(resolve => setTimeout(resolve, 0));
    row('glance').click();
    expect(isLayoutEditorOpen()).toBe(true);
    document.body.click();
    expect(isLayoutEditorOpen()).toBe(false);
  });
});
