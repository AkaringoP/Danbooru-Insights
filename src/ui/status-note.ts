/**
 * A progress note on a status line: it takes the line's place while
 * something loads, and what the line held comes back when it ends, unless
 * somebody rewrote the line meanwhile (a sync's progress, a new status).
 */

export interface StatusNote {
  /** Writes the note's two rows; an empty second row keeps its height. */
  set(head: string, sub: string): void;
  /** Gives the line back. */
  end(): void;
}

/** Puts a note on `line`, in `color`. */
export function showStatusNote(line: HTMLElement, color: string): StatusNote {
  const held = [...line.childNodes];
  const before = {color: line.style.color, title: line.title};
  // The button pressed is in the line: it gets the focus back with it.
  const focused = line.contains(document.activeElement)
    ? (document.activeElement as HTMLElement)
    : null;
  const note = document.createElement('div');
  note.className = 'di-status-note';
  note.setAttribute('role', 'status');
  const head = document.createElement('div');
  head.className = 'di-status-note-head';
  const sub = document.createElement('div');
  sub.className = 'di-status-note-sub';
  note.append(head, sub);
  line.replaceChildren(note);
  line.style.color = color;
  line.removeAttribute('title');
  return {
    set(headText, subText) {
      head.textContent = headText;
      // A non-breaking space: an empty row would let the line shrink.
      sub.textContent = subText || '\u00a0';
    },
    end() {
      if (note.parentNode !== line) return;
      line.replaceChildren(...held);
      line.style.color = before.color;
      if (before.title) line.title = before.title;
      const lost =
        !document.activeElement || document.activeElement === document.body;
      if (focused && lost) focused.focus({preventScroll: true});
    },
  };
}
