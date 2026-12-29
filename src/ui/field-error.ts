/**
 * What is wrong with a value, said right under its field: the field is marked
 * (`aria-invalid`, a red outline in `GLOBAL_CSS`) until it is typed in again.
 */
import {el} from './dom';

/** Takes the mark and the message off a field. */
export function clearFieldError(input: HTMLInputElement): void {
  const id = input.getAttribute('aria-errormessage');
  if (id) document.getElementById(id)?.remove();
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-errormessage');
}

/** Marks `input` and says `message` under `row`, the line it stands in. */
export function showFieldError(
  input: HTMLInputElement,
  row: Element,
  message: string,
): void {
  clearFieldError(input);
  const note = el('div', 'di-field-error', message);
  note.id = `${input.id}-error`;
  note.setAttribute('role', 'alert');
  row.after(note);
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-errormessage', note.id);
  input.addEventListener('input', () => clearFieldError(input), {once: true});
}

/**
 * The whole numbers of settings built by `numberSettingHtml`, or null when
 * one is under its `min` or no number: each such field says so, and the first
 * takes the focus.
 */
export function readNumberSettings(
  inputs: readonly HTMLInputElement[],
): number[] | null {
  const values = inputs.map(input => parseInt(input.value, 10));
  const wrong = inputs.filter((input, i) => !(values[i] >= Number(input.min)));
  for (const input of wrong) {
    showFieldError(
      input,
      input.closest('.di-setting-row') ?? input,
      `Must be ${input.min} or more.`,
    );
  }
  wrong[0]?.focus();
  return wrong.length > 0 ? null : values;
}
