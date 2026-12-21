/**
 * The layout editor's widget card: what a widget shows, in a sentence or
 * two, and an example picture of it.
 *
 * A mouse resting on a row for HOVER_DELAY_MS opens the row's card; once a
 * card is open, another row's opens at once, and leaving the list closes it
 * after LEAVE_DELAY_MS (so crossing the gap between rows does not flicker).
 * A keyboard focus on a row's controls opens it at once. On a touch screen,
 * where nothing hovers, each row has an ⓘ button that opens and closes it:
 * the widget's name is the label of its switch, so a tap there switches the
 * widget. While a card is open, a tap on a row (its switch, name or
 * arrows) only closes the card, so a tap meant to dismiss it never switches
 * or moves a widget; another row's ⓘ opens that row's card.
 *
 * The card lives inside the editor (removed with it, themed with it, and
 * inside its outside-click check), placed beside the editor where the
 * window has room, else over the list next to the row.
 */
import {isTouchDevice} from './two-step-tap';

/** What the card shows for one row. */
export interface WidgetPreviewContent {
  readonly title: string;
  readonly icon: string;
  readonly description: string;
  /** The example picture's URL (a data URL). */
  readonly picture?: string;
  /** Set when the widget is locked for this account. */
  readonly lockedMessage?: string;
}

export const HOVER_DELAY_MS = 300;
const LEAVE_DELAY_MS = 150;
const CARD_ID = 'di-layout-preview';
const GAP = 8;
const MARGIN = 8;
/** The card's width (the stylesheet's), and the narrowest kept beside. */
const CARD_WIDTH = 422;
const MIN_SIDE_WIDTH = 300;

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
 * The card's width: its full width, or the widest room beside the editor
 * when that is narrower but still takes a readable card, else (a phone)
 * the full width, which the stylesheet keeps inside the window.
 */
export function widgetPreviewWidth(
  editor: {left: number; right: number},
  viewportWidth: number,
): number {
  const room = Math.max(
    editor.left - GAP - MARGIN,
    viewportWidth - editor.right - GAP - MARGIN,
  );
  if (room >= CARD_WIDTH) return CARD_WIDTH;
  return room >= MIN_SIDE_WIDTH ? Math.floor(room) : CARD_WIDTH;
}

/**
 * Where the card goes: beside the editor (left, else right) level with
 * the row, or, with no room on either side, below the row (above it when
 * it does not fit below). Viewport coordinates: the card is `fixed`.
 */
export function placeWidgetPreview(
  editor: DOMRect,
  row: DOMRect,
  card: {width: number; height: number},
  viewport: {width: number; height: number},
): {top: number; left: number} {
  const clampTop = (top: number) =>
    Math.max(MARGIN, Math.min(top, viewport.height - card.height - MARGIN));
  const leftSide = editor.left - GAP - card.width;
  if (leftSide >= MARGIN) return {top: clampTop(row.top), left: leftSide};
  const rightSide = editor.right + GAP;
  if (rightSide + card.width <= viewport.width - MARGIN) {
    return {top: clampTop(row.top), left: rightSide};
  }
  const left = Math.max(
    MARGIN,
    Math.min(
      row.left + (row.width - card.width) / 2,
      viewport.width - card.width - MARGIN,
    ),
  );
  const below = row.bottom + GAP;
  const top =
    below + card.height <= viewport.height - MARGIN
      ? below
      : row.top - GAP - card.height;
  return {top: clampTop(top), left};
}

/**
 * Wires the card to the editor's rows (`li[data-id]` in `list`). Returns
 * the card's teardown, for when the editor closes.
 */
export function attachWidgetPreviews(
  editor: HTMLElement,
  list: HTMLElement,
  contentOf: (id: string) => WidgetPreviewContent,
): () => void {
  const card = el('div', 'di-layout-preview');
  card.id = CARD_ID;
  card.setAttribute('role', 'tooltip');
  card.hidden = true;
  editor.append(card);

  let shownFor: HTMLElement | null = null;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  const clearTimers = () => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
  };

  const fill = (content: WidgetPreviewContent) => {
    const title = el('div', 'di-layout-preview-title');
    const icon = el('span', 'di-layout-preview-icon', content.icon);
    icon.setAttribute('aria-hidden', 'true');
    title.append(icon, el('span', '', content.title));
    const parts: HTMLElement[] = [
      title,
      el('p', 'di-layout-preview-text', content.description),
    ];
    if (content.lockedMessage !== undefined) {
      parts.push(
        el('p', 'di-layout-preview-lock', `🔒 ${content.lockedMessage}`),
      );
    }
    if (content.picture) {
      const img = el('img', 'di-layout-preview-img');
      img.alt = '';
      img.src = content.picture;
      img.addEventListener('load', () => place(), {once: true});
      parts.push(img);
    }
    card.replaceChildren(...parts);
  };

  const place = () => {
    if (!shownFor) return;
    const viewport = {
      width: document.documentElement.clientWidth || window.innerWidth,
      height: window.innerHeight,
    };
    const editorRect = editor.getBoundingClientRect();
    // Narrowed to the room beside the editor when that is all there is
    // (its picture shrinks with it), so it covers neither list nor map.
    card.style.width = `${widgetPreviewWidth(editorRect, viewport.width)}px`;
    const rect = card.getBoundingClientRect();
    const {top, left} = placeWidgetPreview(
      editorRect,
      shownFor.getBoundingClientRect(),
      {width: rect.width, height: rect.height},
      viewport,
    );
    card.style.top = `${top}px`;
    card.style.left = `${left}px`;
  };

  /** Points the row's controls at the card, for a screen reader. */
  const describe = (row: HTMLElement | null, on: boolean) => {
    for (const control of row?.querySelectorAll('input, button') ?? []) {
      if (on) control.setAttribute('aria-describedby', CARD_ID);
      else control.removeAttribute('aria-describedby');
    }
  };

  const show = (row: HTMLElement) => {
    clearTimers();
    if (shownFor === row) return;
    shownFor
      ?.querySelector('.di-layout-editor-info')
      ?.setAttribute('aria-expanded', 'false');
    describe(shownFor, false);
    shownFor = row;
    fill(contentOf(row.dataset.id!));
    card.hidden = false;
    describe(row, true);
    row
      .querySelector('.di-layout-editor-info')
      ?.setAttribute('aria-expanded', 'true');
    place();
  };
  const hide = () => {
    clearTimers();
    if (!shownFor) return;
    shownFor
      .querySelector('.di-layout-editor-info')
      ?.setAttribute('aria-expanded', 'false');
    describe(shownFor, false);
    shownFor = null;
    card.hidden = true;
  };
  const rowOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element
      ? target.closest<HTMLElement>('li[data-id]')
      : null;

  const cleanups: Array<() => void> = [];
  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (e: HTMLElementEventMap[K]) => void,
  ) => {
    target.addEventListener(type, handler);
    cleanups.push(() => target.removeEventListener(type, handler));
  };

  if (isTouchDevice()) {
    for (const row of list.querySelectorAll<HTMLElement>('li[data-id]')) {
      const content = contentOf(row.dataset.id!);
      const info = el('button', 'di-layout-editor-info', 'ⓘ');
      info.type = 'button';
      info.setAttribute('aria-label', `About ${content.title}`);
      info.setAttribute('aria-expanded', 'false');
      info.setAttribute('aria-controls', CARD_ID);
      row.querySelector('.di-layout-editor-moves')?.before(info);
    }
    // While a card is open, a tap on a row but on an ⓘ only closes it: the
    // switch is not switched (the default action, a label's included, is
    // cancelled) and the arrows do not move (the tap stops here, before
    // their handlers). Taken in the capture phase, ahead of them.
    const dismiss = (e: MouseEvent) => {
      if (!shownFor || !(e.target instanceof Element)) return;
      if (e.target.closest('.di-layout-editor-info')) return;
      if (!rowOf(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      hide();
    };
    editor.addEventListener('click', dismiss, true);
    cleanups.push(() => editor.removeEventListener('click', dismiss, true));
    // Any other tap in the editor closes the card; an ⓘ toggles it.
    on(editor, 'click', e => {
      const info =
        e.target instanceof Element
          ? e.target.closest('.di-layout-editor-info')
          : null;
      const row = rowOf(info);
      if (row && row !== shownFor) show(row);
      else hide();
    });
  } else {
    on(list, 'mouseover', e => {
      const row = rowOf(e.target);
      if (!row) return;
      clearTimeout(hideTimer);
      if (row === shownFor) return;
      if (shownFor) {
        show(row);
        return;
      }
      clearTimeout(showTimer);
      showTimer = setTimeout(() => show(row), HOVER_DELAY_MS);
    });
    on(list, 'mouseleave', () => {
      clearTimeout(showTimer);
      hideTimer = setTimeout(hide, LEAVE_DELAY_MS);
    });
  }
  // A keyboard focus on a row's switch or arrows shows its card at once.
  on(list, 'focusin', e => {
    const target = e.target as HTMLElement;
    const row = rowOf(target);
    if (row && target.matches(':focus-visible')) show(row);
  });
  // Only a focus that moves somewhere else closes it: a tap on the card or
  // the editor's text drops the focus (no new target), and that tap is
  // the click handler's to judge.
  on(list, 'focusout', e => {
    const next = e.relatedTarget as Node | null;
    if (next && !list.contains(next)) hide();
  });
  // The card is `fixed`: it would stay put while the page and the editor
  // scroll away.
  const onScroll = () => hide();
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);

  return () => {
    clearTimers();
    for (const cleanup of cleanups) cleanup();
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', onScroll);
    card.remove();
  };
}
