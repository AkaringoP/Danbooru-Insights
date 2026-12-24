/**
 * A window over the dashboard for a list too long to stand in its widget
 * (Signature Characters' "Show all"): a title, a × and the list, which
 * scrolls inside it.
 *
 * It is a native modal `<dialog>`: in the top layer whatever box it is put
 * in, the page behind it inert, the focus given back when it closes. It
 * goes inside the widget, so the dashboard's theme and the widget's own
 * delegated listeners reach it. ×, a click outside, Escape and the
 * browser's back close it, and only it: the dashboard under it closes on
 * the last two as well (ui/modal.ts).
 */

export interface ListDialogOptions {
  /** The box the dialog is put in. */
  host: HTMLElement;
  /** Its accessible name. */
  label: string;
  /** What stands at the top, beside the ×. */
  head: Node[];
  /** The list, which scrolls. */
  body: Node;
  /** Closes it (the widget's lifetime). */
  signal: AbortSignal;
}

/** Marks the dialog's own entry in the browser's history. */
const isDialogEntry = (): boolean => !!history.state?.diListDialog;

export function openListDialog(options: ListDialogOptions): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'di-list-dialog';
  dialog.setAttribute('aria-label', options.label);
  const head = document.createElement('div');
  head.className = 'di-list-dialog-head';
  const words = document.createElement('div');
  words.append(...options.head);
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'di-list-dialog-close';
  x.setAttribute('aria-label', 'Close');
  x.textContent = '×';
  head.append(words, x);
  const body = document.createElement('div');
  body.className = 'di-list-dialog-body';
  body.append(options.body);
  dialog.append(head, body);

  const ac = new AbortController();
  const listening = {signal: ac.signal};
  const close = () => {
    if (ac.signal.aborted) return;
    ac.abort();
    if (dialog.open) dialog.close();
    dialog.remove();
    if (isDialogEntry()) history.back();
  };
  x.addEventListener('click', close, listening);
  // Where the press of a click began. A drag that began in the list (a
  // selection, the scroll bar) and ended outside is a click on the dialog
  // too, and is not a click outside.
  let pressed: EventTarget | null = dialog;
  dialog.addEventListener('pointerdown', e => (pressed = e.target), listening);
  dialog.addEventListener(
    'click',
    e => {
      // The head and the body cover the dialog: only its backdrop is left.
      if (e.target === dialog && pressed === dialog) close();
      pressed = dialog;
    },
    listening,
  );
  // A phone's back gesture may come as the dialog's own `cancel`.
  dialog.addEventListener('cancel', close, listening);
  dialog.addEventListener('close', close, listening);
  // Captured, before the dashboard's own Escape. One an open card in the
  // dialog took (ui/tag-rank-card.ts) has its default prevented.
  document.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    },
    {...listening, capture: true},
  );
  window.addEventListener(
    'popstate',
    () => {
      if (!isDialogEntry()) close();
    },
    listening,
  );
  options.signal.addEventListener('abort', close, listening);

  options.host.append(dialog);
  dialog.showModal();
  // The dashboard's entry is kept in it, so going back leaves the
  // dashboard open.
  history.pushState({...history.state, diListDialog: true}, '', location.href);
}
