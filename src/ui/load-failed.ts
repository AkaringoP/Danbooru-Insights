/**
 * What a widget shows in place of data a request did not bring: that it
 * failed, not that there is nothing, and a button that asks again.
 * `reason` null leaves the cause out (a widget that threw while drawing).
 */
export function loadFailedView(
  what: string,
  retry: () => void,
  reason: string | null = 'Danbooru did not answer.',
): HTMLElement {
  const box = document.createElement('div');
  box.className = 'di-load-failed';
  box.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = [`Could not load ${what}.`, reason]
    .filter(Boolean)
    .join(' ');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'di-load-failed-retry';
  button.textContent = 'Try again';
  button.addEventListener('click', e => {
    // The box is on its way out; a widget's own click handler is not for it.
    e.stopPropagation();
    retry();
  });
  box.append(text, button);
  return box;
}
