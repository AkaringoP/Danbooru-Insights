/**
 * A question about the contribution graph, asked in the graph's own card
 * (under its footer) with its answers as buttons.
 *
 * Not a toast: it waits for an answer, so it belongs to what it asks about.
 * It goes under an open dashboard with the graph, moves with the graph when
 * the viewer or another userscript moves it, and there is one place for it,
 * so a question asked again replaces the one before.
 */

const NOTICE_ID = 'danbooru-grass-notice';

interface GrassNotice {
  message: string;
  /** Each one closes the notice, then runs. */
  actions: Array<{label: string; onClick: () => void}>;
}

/** Shows `notice` under the graph, in place of the one there. */
export function showGrassNotice({message, actions}: GrassNotice): void {
  const card = document.getElementById('danbooru-grass-container');
  if (!card) return;

  const notice = document.createElement('div');
  notice.id = NOTICE_ID;
  notice.setAttribute('role', 'group');
  notice.setAttribute('aria-label', 'Graph suggestion');
  const text = document.createElement('span');
  text.className = 'di-grass-notice-text';
  text.textContent = message;
  const buttons = document.createElement('div');
  buttons.className = 'di-grass-notice-buttons';
  notice.append(text, buttons);
  for (const {label, onClick} of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'di-grass-notice-btn';
    button.textContent = label;
    button.addEventListener('click', () => {
      notice.remove();
      onClick();
    });
    buttons.append(button);
  }

  const shown = document.getElementById(NOTICE_ID);
  // Replaced even by the same question: its answers are for the view just
  // drawn.
  if (shown) shown.replaceWith(notice);
  else card.append(notice);
}

/** Takes the notice away: the question no longer applies. */
export function hideGrassNotice(): void {
  document.getElementById(NOTICE_ID)?.remove();
}
