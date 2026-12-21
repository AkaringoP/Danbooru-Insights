/**
 * Drag to reorder the layout editor's shown rows (v10), by the handle at a
 * row's right end, with a mouse, a finger or a pen alike (Pointer Events).
 *
 * The lifted row follows the pointer and its neighbours slide aside to open
 * a gap where its centre has passed theirs; transforms only, so the DOM
 * order stays put until the row has settled into the gap. Then the
 * transforms are cleared and `onDrop` reorders the rows in the same task,
 * so nothing jumps. Row positions are taken once, in page coordinates, so
 * they stay right while the page scrolls under a pointer held near the
 * window's top or bottom edge. Escape, or a cancelled pointer, slides the
 * row home.
 *
 * The handle alone has `touch-action: none` (styles.ts), so a finger
 * anywhere else on a row still scrolls the page.
 */
import {motionMs} from './motion';

const HANDLE = '.di-layout-editor-handle';
const SORTING = 'di-layout-editor-list--sorting';
const DRAGGING = 'di-layout-editor-row--dragging';
const SETTLING = 'di-layout-editor-row--settling';
/** How close to the window's edge the pointer scrolls the page, and how far
 * a frame. */
const EDGE_PX = 48;
const SCROLL_PX = 12;
/** The row's slide into its gap (the CSS transition's length). */
const SETTLE_MS = 150;

interface Slot {
  readonly row: HTMLElement;
  readonly top: number;
  readonly height: number;
}

interface Drag {
  readonly row: HTMLElement;
  readonly slots: readonly Slot[];
  readonly from: number;
  to: number;
  readonly pointerId: number;
  /** Where the pointer went down, in page coordinates. */
  readonly startY: number;
  /** The pointer's latest position, in the window. */
  y: number;
  frame: number;
  dragging: boolean;
}

/**
 * Lets the rows of `list` be dragged by their handles. `onDrop` gets the
 * row's index among them before and after (only when it moved), after the
 * transforms are cleared. Returns the teardown, which also ends a drag.
 */
export function attachRowDrag(
  list: HTMLElement,
  onDrop: (from: number, to: number) => void,
): () => void {
  let drag: Drag | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  /** Slides the other rows to open the gap at `d.to`; returns the offset
   * that puts the dragged row into it. */
  const layout = (d: Drag): number => {
    const self = d.slots[d.from];
    d.slots.forEach((slot, i) => {
      if (i === d.from) return;
      let shift = 0;
      if (d.from < i && i <= d.to) shift = -self.height;
      if (d.to <= i && i < d.from) shift = self.height;
      slot.row.style.transform = shift ? `translateY(${shift}px)` : '';
    });
    const target = d.slots[d.to];
    const top =
      d.to > d.from ? target.top + target.height - self.height : target.top;
    return top - self.top;
  };

  const track = (d: Drag) => {
    const self = d.slots[d.from];
    const offset = d.y + window.scrollY - d.startY;
    const centre = self.top + self.height / 2 + offset;
    let to = d.from;
    d.slots.forEach((slot, i) => {
      const middle = slot.top + slot.height / 2;
      if (i > d.from && middle < centre) to = Math.max(to, i);
      if (i < d.from && middle > centre) to = Math.min(to, i);
    });
    d.to = to;
    layout(d);
    d.row.style.transform = `translateY(${offset}px)`;
  };

  /** Back to rest: the transition dropped first, so clearing the
   * transforms does not animate. */
  const finish = (d: Drag) => {
    list.classList.remove(SORTING);
    for (const {row} of d.slots) row.style.transform = '';
    d.row.classList.remove(DRAGGING, SETTLING);
  };

  const settle = (d: Drag, after: () => void) => {
    const offset = layout(d);
    d.row.classList.add(SETTLING);
    d.row.style.transform = offset ? `translateY(${offset}px)` : '';
    settleTimer = setTimeout(() => {
      finish(d);
      drag = null;
      after();
    }, motionMs(SETTLE_MS));
  };

  const ours = (e: PointerEvent) =>
    drag !== null && drag.dragging && e.pointerId === drag.pointerId;

  const onMove = (e: PointerEvent) => {
    if (!ours(e)) return;
    drag!.y = e.clientY;
    track(drag!);
  };

  const autoScroll = () => {
    const d = drag;
    if (!d || !d.dragging) return;
    if (d.y < EDGE_PX) {
      window.scrollBy(0, -SCROLL_PX);
      track(d);
    } else if (d.y > window.innerHeight - EDGE_PX) {
      window.scrollBy(0, SCROLL_PX);
      track(d);
    }
    d.frame = requestAnimationFrame(autoScroll);
  };

  const release = (d: Drag) => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    cancelAnimationFrame(d.frame);
    d.dragging = false;
  };

  function onUp(e: PointerEvent) {
    if (!ours(e)) return;
    const d = drag!;
    release(d);
    settle(d, () => {
      if (d.from !== d.to) onDrop(d.from, d.to);
    });
  }

  const cancel = () => {
    const d = drag;
    if (!d || !d.dragging) return;
    release(d);
    d.to = d.from;
    settle(d, () => {});
  };

  function onCancel(e: PointerEvent) {
    if (ours(e)) cancel();
  }

  // On the window in the capture phase: ahead of the editor's own Escape
  // (on the document), which would close it.
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  }

  const onDown = (e: PointerEvent) => {
    const handle =
      e.target instanceof Element ? e.target.closest(HANDLE) : null;
    if (!handle || drag || !e.isPrimary || e.button !== 0) return;
    const rows = Array.from(list.children) as HTMLElement[];
    const row = handle.closest('li');
    const from = rows.indexOf(row as HTMLElement);
    if (from < 0) return;
    // No text selection, no focus ring from a press.
    e.preventDefault();
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      // Not supported: the document listeners still hear the moves.
    }
    const scroll = window.scrollY;
    const slots = rows.map(r => {
      const rect = r.getBoundingClientRect();
      return {row: r, top: rect.top + scroll, height: rect.height};
    });
    list.classList.add(SORTING);
    rows[from].classList.add(DRAGGING);
    drag = {
      row: rows[from],
      slots,
      from,
      to: from,
      pointerId: e.pointerId,
      startY: e.clientY + scroll,
      y: e.clientY,
      frame: 0,
      dragging: true,
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    drag.frame = requestAnimationFrame(autoScroll);
  };
  list.addEventListener('pointerdown', onDown);

  return () => {
    list.removeEventListener('pointerdown', onDown);
    clearTimeout(settleTimer);
    if (drag) {
      if (drag.dragging) release(drag);
      finish(drag);
      drag = null;
    }
  };
}
