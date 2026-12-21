/**
 * The dashboard layout editor (v10 stage 3): a popover listing the user
 * dashboard's widgets, where the viewer turns each on or off and moves it up
 * or down. Every change is handed to `onChange` at once (the app saves it and
 * applies it to the open dashboard); "Reset to default" puts the default
 * order back with every widget on.
 *
 * A widget locked for the account (too few uploads) shows 🔒 and why in
 * place of its switch: it is not drawn whatever the switch says, and its
 * saved state is kept for when the lock lifts. It can still be moved.
 *
 * DOM nodes only, no HTML strings: the titles are code constants today, but
 * nothing here has to escape them.
 */
import {
  applyPopoverChrome,
  calcPopoverPositionBelow,
  createClickOutsideHandler,
} from './popover-utils';
import {attachWidgetPreviews} from './layout-editor-preview';
import {
  drawLayoutMap,
  type MapEntry,
  markLayoutMap,
  type MapWidth,
} from './layout-editor-map';

/** One widget as the editor shows it, in the code's default order. */
export interface LayoutEditorItem {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  /** Set when the widget is locked for this account: why, in a sentence. */
  readonly lockedMessage?: string;
  /** What it shows, for the row's card. */
  readonly description?: string;
  /** The card's example picture, in the editor's theme. */
  readonly picture?: string;
  /** How wide the dashboard draws it (default full). */
  readonly width?: MapWidth;
  /** Its height in px on a 1280px-wide dashboard, for the map. */
  readonly height?: number;
}

/** The layout the editor changes. */
export interface LayoutEditorState {
  readonly order: readonly string[];
  readonly hidden: ReadonlySet<string>;
}

export interface LayoutEditorOptions {
  /** The control that opened it; the popover opens below it. */
  readonly anchor: HTMLElement;
  /** Every widget, in the default order. */
  readonly items: readonly LayoutEditorItem[];
  /** The layout as it stands (`resolveLayout`'s, so every item is in it). */
  readonly state: LayoutEditorState;
  /** Widgets to mark NEW: the ones the viewer has not seen in the editor. */
  readonly fresh: ReadonlySet<string>;
  /** Whether the dashboard theme is dark (the popover is on `<body>`). */
  readonly dark: boolean;
  /** Called on every change with the whole new layout. */
  onChange(state: LayoutEditorState): void;
}

const EDITOR_ID = 'di-layout-editor';
const EDITOR_WIDTH = 280;
/** The map of the dashboard beside the list, and the space before it. */
const MAP_WIDTH = 176;
const MAP_GAP = 16;
/** Below this window width the map is left out (a phone's dashboard is
 * one column anyway, and the editor needs the room). */
const MAP_MIN_VIEWPORT = 600;
/** A widget's height on the map when none is given. */
const DEFAULT_HEIGHT = 150;

/** Whether the layout editor is open. */
export function isLayoutEditorOpen(): boolean {
  return document.getElementById(EDITOR_ID) !== null;
}

/** Closes the layout editor if it is open. */
export function closeLayoutEditor(): void {
  document.getElementById(EDITOR_ID)?.dispatchEvent(new Event('di-close'));
}

/**
 * The index of the next widget from `index` in direction `dir` that is
 * shown, or -1: a move swaps a widget with its shown neighbour, past any
 * hidden one (those keep their places, where a switch puts them back).
 */
function shownNeighbour(
  order: readonly string[],
  hidden: ReadonlySet<string>,
  index: number,
  dir: -1 | 1,
): number {
  for (let i = index + dir; i >= 0 && i < order.length; i += dir) {
    if (!hidden.has(order[i])) return i;
  }
  return -1;
}

/** `order` with the widgets at `a` and `b` swapped. */
function swapped(order: readonly string[], a: number, b: number): string[] {
  const next = [...order];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/** A titled group of rows (its title is set by the editor's refresh). */
function addGroup(
  groups: HTMLElement,
  key: string,
): {head: HTMLElement; list: HTMLOListElement} {
  const head = el('div', 'di-layout-editor-group');
  head.id = `di-layout-editor-${key}`;
  const list = el('ol', 'di-layout-editor-list');
  list.setAttribute('aria-labelledby', head.id);
  groups.append(head, list);
  return {head, list};
}

/** The map beside the list: a picture of what the list already says. */
function buildMap(): {map: HTMLElement; mapBlocks: HTMLElement} {
  const map = el('div', 'di-layout-editor-map');
  map.setAttribute('aria-hidden', 'true');
  const mapBlocks = el('div', 'di-layout-map');
  map.append(
    el('div', 'di-layout-editor-group', 'On the dashboard'),
    mapBlocks,
  );
  return {map, mapBlocks};
}

/** The map's widgets: the shown ones but the locked (never drawn). */
function mapEntries(
  shown: readonly string[],
  byId: ReadonlyMap<string, LayoutEditorItem>,
): MapEntry[] {
  return shown.flatMap(id => {
    const item = byId.get(id)!;
    if (item.lockedMessage !== undefined) return [];
    return [
      {
        id,
        title: item.title,
        icon: item.icon,
        width: item.width ?? 'full',
        height: item.height ?? DEFAULT_HEIGHT,
        picture: item.picture,
      },
    ];
  });
}

/**
 * Calls `onChange` with the id of the row under the mouse or holding a
 * keyboard focus in `groups`, and with `null` when there is none.
 */
function watchActiveRow(
  groups: HTMLElement,
  onChange: (id: string | null) => void,
): void {
  const rowId = (target: EventTarget | null) =>
    target instanceof Element
      ? (target.closest<HTMLElement>('li[data-id]')?.dataset.id ?? null)
      : null;
  groups.addEventListener('mouseover', e => onChange(rowId(e.target)));
  groups.addEventListener('mouseleave', () => onChange(null));
  // A keyboard focus only: the editor focuses its first switch on opening,
  // which a mouse user did not ask to mark.
  groups.addEventListener('focusin', e => {
    if ((e.target as Element).matches(':focus-visible')) {
      onChange(rowId(e.target));
    }
  });
  groups.addEventListener('focusout', e => {
    if (!groups.contains(e.relatedTarget as Node | null)) onChange(null);
  });
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Opens the layout editor below `options.anchor`, or closes it when it is
 * already open (a second click on the control that opened it).
 */
export function toggleLayoutEditor(options: LayoutEditorOptions): void {
  if (isLayoutEditorOpen()) {
    closeLayoutEditor();
    return;
  }
  const {anchor, items, fresh} = options;
  const byId = new Map(items.map(item => [item.id, item]));
  let order = options.state.order.filter(id => byId.has(id));
  let hidden = new Set(options.state.hidden);

  const popover = el('div', 'di-layout-editor');
  popover.id = EDITOR_ID;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Dashboard widgets');
  if (options.dark) popover.setAttribute('data-di-theme', 'dark');
  applyPopoverChrome(popover, {width: `${EDITOR_WIDTH}px`});

  const heading = el('div', 'di-layout-editor-title', 'Dashboard widgets');
  const hint = el(
    'div',
    'di-layout-editor-hint',
    'Turn widgets on or off and change their order. Applies to every profile.',
  );
  // The rows in two groups: the widgets shown, in order, and those
  // switched off, below them in the order they hold.
  const groups = el('div', 'di-layout-editor-groups');
  const shownGroup = addGroup(groups, 'shown');
  const hiddenGroup = addGroup(groups, 'hidden');
  const footer = el('div', 'di-layout-editor-footer');
  const reset = el('button', 'di-layout-editor-btn', 'Reset to default');
  reset.type = 'button';
  const done = el(
    'button',
    'di-layout-editor-btn di-layout-editor-btn--done',
    'Done',
  );
  done.type = 'button';
  footer.append(reset, done);
  const main = el('div', 'di-layout-editor-main');
  main.append(heading, hint, groups, footer);
  const {map, mapBlocks} = buildMap();
  const body = el('div', 'di-layout-editor-body');
  body.append(main, map);
  popover.append(body);

  const commit = () => options.onChange({order: [...order], hidden});

  /**
   * One row, built once: a move reorders the rows and a reset updates them,
   * so the button just clicked stays in the document (a rebuilt list would
   * leave the click's target detached, and the outside-click check would
   * take it for a click elsewhere).
   */
  const buildRow = (id: string): HTMLLIElement => {
    const item = byId.get(id)!;
    const row = el('li', 'di-layout-editor-row');
    row.dataset.id = id;
    const locked = item.lockedMessage !== undefined;
    if (locked) row.classList.add('di-layout-editor-row--off');

    const label = el('label', 'di-layout-editor-label');
    if (locked) {
      const lock = el('span', 'di-layout-editor-lock-icon', '🔒');
      lock.setAttribute('aria-hidden', 'true');
      label.append(lock);
    } else {
      const toggle = el('input', 'di-layout-editor-switch');
      toggle.type = 'checkbox';
      toggle.setAttribute('role', 'switch');
      toggle.addEventListener('change', () => {
        hidden = new Set(hidden);
        if (toggle.checked) hidden.delete(id);
        else hidden.add(id);
        refresh();
        commit();
        // The row moved to the other group, which drops the focus.
        toggle.focus();
      });
      label.append(toggle);
    }
    const icon = el('span', 'di-layout-editor-icon', item.icon);
    icon.setAttribute('aria-hidden', 'true');
    label.append(icon, el('span', 'di-layout-editor-name', item.title));
    if (fresh.has(id)) label.append(el('span', 'di-layout-editor-new', 'NEW'));

    const moves = el('span', 'di-layout-editor-moves');
    for (const [dir, glyph, word] of [
      [-1, '▲', 'up'],
      [1, '▼', 'down'],
    ] as const) {
      const btn = el('button', 'di-layout-editor-move', glyph);
      btn.type = 'button';
      btn.dataset.dir = word;
      btn.setAttribute('aria-label', `Move ${item.title} ${word}`);
      btn.addEventListener('click', () => {
        const index = order.indexOf(id);
        const neighbour = shownNeighbour(order, hidden, index, dir);
        if (neighbour < 0) return;
        order = swapped(order, index, neighbour);
        refresh();
        commit();
        // Keep the keyboard on the widget that moved (moving a node drops
        // its focus): the same button, or the other one at an end.
        const other = moves.querySelector<HTMLButtonElement>(
          `[data-dir="${word === 'up' ? 'down' : 'up'}"]`,
        );
        (btn.disabled ? other : btn)?.focus();
      });
      moves.append(btn);
    }

    row.append(label, moves);
    if (locked) {
      row.append(el('div', 'di-layout-editor-lock', item.lockedMessage));
    }
    return row;
  };
  const rows = new Map(order.map(id => [id, buildRow(id)]));

  /** Puts `ids`' rows into `list`, in that order, moving only what moved. */
  const place = (list: HTMLElement, ids: readonly string[]) => {
    ids.forEach((id, index) => {
      const row = rows.get(id)!;
      if (list.children[index] !== row) {
        list.insertBefore(row, list.children[index] ?? null);
      }
    });
  };
  let activeId: string | null = null;
  /**
   * Puts the rows in their groups in `order`, their switches and arrows in
   * step, and draws the map.
   */
  const refresh = () => {
    const shown = order.filter(id => !hidden.has(id));
    const off = order.filter(id => hidden.has(id));
    place(shownGroup.list, shown);
    place(hiddenGroup.list, off);
    shownGroup.head.textContent = `Shown · ${shown.length}`;
    hiddenGroup.head.textContent = `Hidden · ${off.length}`;
    hiddenGroup.head.hidden = off.length === 0;
    order.forEach((id, index) => {
      const row = rows.get(id)!;
      const isHidden = hidden.has(id);
      const toggle = row.querySelector<HTMLInputElement>('input');
      if (toggle) {
        toggle.checked = !isHidden;
        row.classList.toggle('di-layout-editor-row--off', isHidden);
      }
      // A hidden widget has no place on the dashboard to move.
      row.querySelector<HTMLElement>('.di-layout-editor-moves')!.hidden =
        isHidden;
      for (const btn of row.querySelectorAll<HTMLButtonElement>(
        'button[data-dir]',
      )) {
        const dir = btn.dataset.dir === 'up' ? -1 : 1;
        btn.disabled = shownNeighbour(order, hidden, index, dir) < 0;
      }
    });
    drawLayoutMap(mapBlocks, mapEntries(shown, byId), MAP_WIDTH, activeId);
  };
  refresh();

  // The row under the mouse, or holding the keyboard, marks its block.
  watchActiveRow(groups, id => {
    activeId = id;
    markLayoutMap(mapBlocks, id);
  });

  reset.addEventListener('click', () => {
    order = items.map(item => item.id);
    hidden = new Set();
    refresh();
    commit();
  });

  document.body.appendChild(popover);
  // The width set is the content's; the padding and border come on top,
  // and the clamp to the window must count them (a phone otherwise gets
  // the editor's right edge past the screen).
  const frame = Math.max(0, popover.offsetWidth - EDITOR_WIDTH);
  const position = () => {
    const viewport = document.documentElement.clientWidth || window.innerWidth;
    map.hidden = viewport < MAP_MIN_VIEWPORT;
    const content = EDITOR_WIDTH + (map.hidden ? 0 : MAP_GAP + MAP_WIDTH);
    const {top, left, width} = calcPopoverPositionBelow(
      anchor,
      content + frame,
    );
    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;
    popover.style.width = `${width - frame}px`;
  };
  position();

  anchor.setAttribute('aria-expanded', 'true');
  const outside = createClickOutsideHandler(popover, () => close(false), {
    ignore: anchor,
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close(true);
    }
  };
  const detachPreviews = attachWidgetPreviews(popover, groups, id => {
    const item = byId.get(id)!;
    return {
      title: item.title,
      icon: item.icon,
      description: item.description ?? '',
      picture: item.picture,
      lockedMessage: item.lockedMessage,
    };
  });
  const close = (returnFocus: boolean) => {
    detachPreviews();
    popover.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outside);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', position);
    if (returnFocus && anchor.isConnected) anchor.focus();
  };
  popover.addEventListener('di-close', () => close(false));
  done.addEventListener('click', () => close(true));
  // Added after this click has finished bubbling, so it does not close
  // the popover it opened.
  setTimeout(() => document.addEventListener('click', outside), 0);
  // Capture: Escape closes the editor, not the dashboard modal under it.
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', position);
  groups.querySelector<HTMLElement>('input, button:not(:disabled)')?.focus();
}
