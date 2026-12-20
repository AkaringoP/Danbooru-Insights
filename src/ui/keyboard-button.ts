/**
 * Lets a keyboard use an element drawn as a button that is not a
 * `<button>`: the status line's 📊 and ⚙ are `<span>`s (another userscript,
 * Danbooru Profile Customizer, finds the 📊 by its tag and class, so it
 * stays one). The element gets `role="button"` unless it has a role, a
 * place in the Tab order, and Enter and Space click it, as they would a
 * `<button>`.
 */
export function actAsButton(el: HTMLElement, label?: string): void {
  if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
  if (label !== undefined) el.setAttribute('aria-label', label);
  el.tabIndex = 0;
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // Space would scroll the page, and a held key would repeat.
    e.preventDefault();
    if (!e.repeat) el.click();
  });
}
