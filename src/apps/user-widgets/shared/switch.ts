/** An on/off switch with its label before it. */
export function drawSwitch(
  text: string,
  on: boolean,
  change: (on: boolean) => void,
): HTMLLabelElement {
  const label = document.createElement('label');
  label.className = 'di-switch-label';
  label.textContent = text;
  const input = document.createElement('input');
  input.className = 'di-switch';
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = on;
  input.addEventListener('change', () => change(input.checked));
  label.append(input);
  return label;
}
