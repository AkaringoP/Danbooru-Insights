/** The builders of a widget's elements, for every module that draws one. */

const SVG_NS = 'http://www.w3.org/2000/svg';

/** An element with its class and, when given, its text (never markup). */
export function el<K extends keyof HTMLElementTagNameMap>(
  name: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(name);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * A full-width widget's title over its card, on both dashboards: the name at
 * the left over a thin line, its tabs or switches at the right. A card of
 * half the width or less has a `di-card-label` as its first line instead.
 */
export function sectionHead(title: string, ...controls: Node[]): HTMLElement {
  const head = el('div', 'di-section-head');
  head.append(el('h3', 'di-section-title', title), ...controls);
  return head;
}

/** An SVG element with its attributes and, when given, its class and text. */
export function svgEl<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
  className?: string,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (className) node.setAttribute('class', className);
  if (text !== undefined) node.textContent = text;
  return node;
}
