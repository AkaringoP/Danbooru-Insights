// @vitest-environment jsdom
/**
 * The dashboard layout editor (v10 stage 3): rows in the layout's order,
 * switches, moves (drag and keys), locks, NEW marks, reset, and how it closes.
 */
import {describe, it, expect, vi, beforeEach} from 'vitest';
import {
  closeLayoutEditor,
  isLayoutEditorOpen,
  type LayoutEditorItem,
  type LayoutEditorOptions,
  type LayoutEditorState,
  toggleLayoutEditor,
} from '../../../src/ui/dashboard-layout-editor';

const ITEMS: LayoutEditorItem[] = [
  {id: 'glance', title: 'At a glance'},
  {id: 'pie', title: 'Distribution'},
  {
    id: 'cloud',
    title: 'Tag Cloud',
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
  const handle = (id: string) =>
    row(id).querySelector<HTMLButtonElement>('.di-layout-editor-handle')!;
  const press = (id: string, key: string) =>
    handle(id).dispatchEvent(
      new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}),
    );
  return {anchor, editor, changes, rows, row, handle, press};
}

beforeEach(() => {
  closeLayoutEditor();
  document.body.innerHTML = '';
  // A mouse screen. jsdom has no matchMedia, so the editor would take it
  // for a touch screen, and it counts the opening focus as :focus-visible,
  // which opens the first row's card; a tap on a row then only closes it.
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({matches: false})),
  );
});

describe('layout editor: rows', () => {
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

describe('layout editor: changes', () => {
  it('hands on a widget switched off, then on again', () => {
    const {row, changes} = open();
    const sw = row('pie').querySelector<HTMLInputElement>('input')!;
    sw.click();
    expect([...changes[0].hidden]).toEqual(['pie']);
    sw.click();
    expect([...changes[1].hidden]).toEqual([]);
  });

  it('moves a widget with ↑ ↓ on its handle and keeps the keyboard on it', () => {
    const {press, handle, rows, changes} = open();
    expect(handle('glance').getAttribute('aria-label')).toBe(
      'Move At a glance',
    );
    press('glance', 'ArrowDown');
    expect(rows()).toEqual(['pie', 'glance', 'cloud']);
    expect(changes[0].order).toEqual(['pie', 'glance', 'cloud']);
    expect(document.activeElement).toBe(handle('glance'));
    press('glance', 'ArrowUp');
    expect(rows()).toEqual(['glance', 'pie', 'cloud']);
  });

  it('does not move the first widget up or the last one down', () => {
    const {press, rows, changes} = open();
    press('glance', 'ArrowUp');
    press('cloud', 'ArrowDown');
    press('pie', 'Enter');
    expect(rows()).toEqual(['glance', 'pie', 'cloud']);
    expect(changes).toEqual([]);
  });

  it('can move a locked widget', () => {
    const {press, rows} = open();
    press('cloud', 'ArrowUp');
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

  it('undoes a reset, until something else is changed', () => {
    const {editor, press, rows, changes} = open({
      state: {order: ['cloud', 'pie', 'glance'], hidden: new Set(['pie'])},
    });
    const reset = editor.querySelector<HTMLButtonElement>(
      '.di-layout-editor-btn:not(.di-layout-editor-btn--done)',
    )!;
    reset.click();
    expect(reset.textContent).toBe('Undo reset');
    reset.click();
    expect(reset.textContent).toBe('Reset to default');
    expect(changes.at(-1)!.order).toEqual(['cloud', 'pie', 'glance']);
    expect([...changes.at(-1)!.hidden]).toEqual(['pie']);

    reset.click();
    press('glance', 'ArrowDown');
    expect(reset.textContent).toBe('Reset to default');
    reset.click();
    expect(rows()).toEqual(['glance', 'pie', 'cloud']);
  });
});

describe('layout editor: opening and closing', () => {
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
    const {handle, press, editor} = open();
    await new Promise(resolve => setTimeout(resolve, 0));
    handle('glance').click();
    press('glance', 'ArrowDown');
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

describe('layout editor: shown and hidden groups', () => {
  const ids = (list: Element) =>
    Array.from(list.querySelectorAll<HTMLLIElement>('li')).map(
      li => li.dataset.id,
    );
  const groups = (editor: HTMLElement) => {
    const [shown, off] = editor.querySelectorAll('ol');
    return {shown: ids(shown), off: ids(off)};
  };
  const heads = (editor: HTMLElement) =>
    Array.from(
      editor.querySelectorAll<HTMLElement>(
        '.di-layout-editor-groups .di-layout-editor-group',
      ),
    ).map(h => (h.hidden ? null : h.textContent));

  it('lists hidden widgets apart, under their own heading', () => {
    const {editor} = open({
      state: {order: ['glance', 'pie', 'cloud'], hidden: new Set(['pie'])},
    });
    expect(groups(editor)).toEqual({shown: ['glance', 'cloud'], off: ['pie']});
    expect(heads(editor)).toEqual(['Shown · 2', 'Hidden · 1']);
  });

  it('leaves the hidden heading out while nothing is hidden', () => {
    const {editor} = open();
    expect(heads(editor)).toEqual(['Shown · 3', null]);
  });

  it('moves a row between the groups and back to its place, keeping the focus', () => {
    const {editor, row} = open();
    const sw = row('glance').querySelector<HTMLInputElement>('input')!;
    sw.click();
    expect(groups(editor)).toEqual({shown: ['pie', 'cloud'], off: ['glance']});
    expect(document.activeElement).toBe(sw);
    sw.click();
    expect(groups(editor)).toEqual({
      shown: ['glance', 'pie', 'cloud'],
      off: [],
    });
  });

  it('gives a hidden widget no handle', () => {
    const {row} = open({
      state: {order: ['glance', 'pie', 'cloud'], hidden: new Set(['pie'])},
    });
    const moves = (id: string) =>
      row(id).querySelector<HTMLElement>('.di-layout-editor-moves')!;
    expect(moves('pie').hidden).toBe(true);
    expect(moves('glance').hidden).toBe(false);
  });

  it('moves a widget past a hidden one, which keeps its place', () => {
    const {press, changes} = open({
      state: {order: ['glance', 'pie', 'cloud'], hidden: new Set(['pie'])},
    });
    press('cloud', 'ArrowDown');
    expect(changes).toEqual([]);
    press('cloud', 'ArrowUp');
    expect(changes.at(-1)?.order).toEqual(['cloud', 'pie', 'glance']);
  });
});

describe('layout editor: map of the dashboard', () => {
  const MAP_ITEMS: LayoutEditorItem[] = [
    {
      id: 'glance',
      title: 'At a glance',
      width: 'full',
      height: 100,
    },
    {id: 'uploads', title: 'Uploads', width: 'half', height: 140},
    {id: 'pie', title: 'Distribution', width: 'half', height: 300},
    {
      id: 'cloud',
      title: 'Tag Cloud',
      width: 'full',
      height: 380,
      lockedMessage: 'Tag cloud unlocks at 100 uploads.',
    },
  ];
  const mapRowsOf = (editor: HTMLElement) =>
    Array.from(editor.querySelectorAll('.di-layout-map-row')).map(r =>
      Array.from(r.querySelectorAll<HTMLElement>('.di-layout-map-block')).map(
        b => b.dataset.id,
      ),
    );
  const openMap = (hidden: string[] = []) =>
    open({
      items: MAP_ITEMS,
      state: {order: MAP_ITEMS.map(i => i.id), hidden: new Set(hidden)},
    });

  it('draws the shown widgets as the dashboard arranges them, the locked left out', () => {
    const {editor} = openMap();
    expect(mapRowsOf(editor)).toEqual([['glance'], ['uploads', 'pie']]);
    const map = editor.querySelector('.di-layout-editor-map')!;
    expect(map.getAttribute('aria-hidden')).toBe('true');
  });

  it('follows a switch at once', () => {
    const {editor, row} = openMap();
    row('uploads').querySelector<HTMLInputElement>('input')!.click();
    expect(mapRowsOf(editor)).toEqual([['glance'], ['pie']]);
  });

  it('marks the block of the row under the mouse', () => {
    const {editor, row} = openMap();
    row('pie').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    const active = () =>
      Array.from(
        editor.querySelectorAll<HTMLElement>('.di-layout-map-block--active'),
      ).map(b => b.dataset.id);
    expect(active()).toEqual(['pie']);
    // A redraw keeps the mark.
    row('glance')
      .querySelector<HTMLButtonElement>('.di-layout-editor-handle')!
      .dispatchEvent(
        new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}),
      );
    row('pie').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    expect(active()).toEqual(['pie']);
    editor
      .querySelector('.di-layout-editor-groups')!
      .dispatchEvent(new MouseEvent('mouseleave'));
    expect(active()).toEqual([]);
  });

  it('is left out on a narrow window', () => {
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      value: 400,
      configurable: true,
    });
    try {
      const {editor} = openMap();
      expect(
        editor.querySelector<HTMLElement>('.di-layout-editor-map')!.hidden,
      ).toBe(true);
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        value: width,
        configurable: true,
      });
    }
  });
});

describe('layout editor: drag', () => {
  /** The shown rows 30px tall from 100px down, as a browser would lay out. */
  const layOut = (editor: HTMLElement) => {
    const list = editor.querySelector('ol')!;
    Array.from(list.children).forEach((li, i) => {
      li.getBoundingClientRect = () =>
        ({top: 100 + i * 30, height: 30}) as DOMRect;
    });
  };
  const pointer = (type: string, clientY: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientY,
    });
  const settled = () => new Promise(resolve => setTimeout(resolve, 200));
  const transform = (li: HTMLElement) => li.style.transform;

  it('drops a row where its centre has passed a neighbour, and saves it', async () => {
    const {editor, handle, row, rows, changes} = open();
    layOut(editor);
    handle('glance').dispatchEvent(pointer('pointerdown', 110));
    document.dispatchEvent(pointer('pointermove', 150));
    const list = editor.querySelector('ol')!;
    expect(list.classList.contains('di-layout-editor-list--sorting')).toBe(
      true,
    );
    // The row follows the pointer; the one it passed slides up.
    expect(transform(row('glance'))).toBe('translateY(40px)');
    expect(transform(row('pie'))).toBe('translateY(-30px)');
    expect(transform(row('cloud'))).toBe('');
    document.dispatchEvent(pointer('pointerup', 150));
    expect(changes).toEqual([]);
    await settled();
    expect(rows()).toEqual(['pie', 'glance', 'cloud']);
    expect(changes[0].order).toEqual(['pie', 'glance', 'cloud']);
    expect(transform(row('glance'))).toBe('');
    expect(transform(row('pie'))).toBe('');
    expect(list.classList.contains('di-layout-editor-list--sorting')).toBe(
      false,
    );
  });

  it('drags among the shown rows, a hidden widget keeping its place', async () => {
    const {editor, handle, changes} = open({
      state: {order: ['glance', 'pie', 'cloud'], hidden: new Set(['pie'])},
    });
    layOut(editor);
    handle('cloud').dispatchEvent(pointer('pointerdown', 140));
    document.dispatchEvent(pointer('pointermove', 100));
    document.dispatchEvent(pointer('pointerup', 100));
    await settled();
    expect(changes[0].order).toEqual(['cloud', 'pie', 'glance']);
  });

  it('slides the row home on Escape, and the editor stays open', async () => {
    const {editor, handle, rows, row, changes} = open();
    layOut(editor);
    handle('glance').dispatchEvent(pointer('pointerdown', 110));
    document.dispatchEvent(pointer('pointermove', 180));
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}),
    );
    expect(isLayoutEditorOpen()).toBe(true);
    // The pointer let go after the cancel moves nothing.
    document.dispatchEvent(pointer('pointerup', 180));
    await settled();
    expect(rows()).toEqual(['glance', 'pie', 'cloud']);
    expect(changes).toEqual([]);
    expect(transform(row('glance'))).toBe('');
  });

  it('starts only on a handle', () => {
    const {editor, row} = open();
    layOut(editor);
    row('glance')
      .querySelector('.di-layout-editor-name')!
      .dispatchEvent(pointer('pointerdown', 110));
    expect(
      editor
        .querySelector('ol')!
        .classList.contains('di-layout-editor-list--sorting'),
    ).toBe(false);
  });

  it('ends a drag when the editor closes', () => {
    const {editor, handle, row} = open();
    layOut(editor);
    handle('glance').dispatchEvent(pointer('pointerdown', 110));
    document.dispatchEvent(pointer('pointermove', 150));
    closeLayoutEditor();
    expect(transform(row('pie'))).toBe('');
    // The document no longer hears it.
    document.dispatchEvent(pointer('pointermove', 200));
    expect(transform(row('glance'))).toBe('');
  });
});
