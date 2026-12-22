/**
 * The layout editor's map of the dashboard: each widget it will draw, in
 * order, as a small picture of itself, so the viewer sees at a glance what
 * goes where and how much room it takes. The blocks are the widgets'
 * example pictures (the cards' pictures) cut to the widget's shape; the
 * details are too small to read on purpose: the map says which widget,
 * not what is in it.
 *
 * It follows the dashboard's own arrangement (`arrangeHosts` in
 * apps/dashboard-widget.ts): two half widgets in a row share it, a half
 * widget without a partner takes the whole row (the row's grid fits its
 * columns to what it holds), and a row is as tall as its taller widget.
 * Heights are the widgets' on a 1280px-wide desktop dashboard; a phone
 * stacks every widget in one column, and the editor leaves the map out
 * there.
 */

export type MapWidth = 'full' | 'half';

/** One widget the map draws. */
export interface MapEntry {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly width: MapWidth;
  /** CSS px on a 1280px-wide dashboard. */
  readonly height: number;
  /** The widget's example picture (a data URL). */
  readonly picture?: string;
}

/** The dashboard's content width at which the heights were measured. */
const DASHBOARD_WIDTH = 920;
/** The smallest block drawn, so a short widget stays visible. */
const MIN_BLOCK = 14;

/**
 * The map's rows: the entries in order, consecutive halves two to a row,
 * as the dashboard arranges its hosts.
 */
export function mapRows<E extends {readonly width: MapWidth}>(
  entries: readonly E[],
): E[][] {
  const rows: E[][] = [];
  let pair: E[] | null = null;
  for (const entry of entries) {
    if (entry.width === 'half') {
      if (!pair || pair.length === 2) {
        pair = [];
        rows.push(pair);
      }
      pair.push(entry);
    } else {
      pair = null;
      rows.push([entry]);
    }
  }
  return rows;
}

/**
 * Draws `entries` into `container`, `mapWidth` px wide, marking the block
 * of `activeId` (the row under the mouse or the keyboard).
 */
export function drawLayoutMap(
  container: HTMLElement,
  entries: readonly MapEntry[],
  mapWidth: number,
  activeId: string | null,
): void {
  const scale = mapWidth / DASHBOARD_WIDTH;
  const rows = mapRows(entries).map(row => {
    const line = document.createElement('div');
    line.className = 'di-layout-map-row';
    const height = Math.max(
      MIN_BLOCK,
      Math.round(Math.max(...row.map(e => e.height)) * scale),
    );
    for (const entry of row) {
      const block = document.createElement('div');
      block.className = 'di-layout-map-block';
      block.dataset.id = entry.id;
      block.title = entry.title;
      block.style.height = `${height}px`;
      if (entry.id === activeId) {
        block.classList.add('di-layout-map-block--active');
      }
      if (entry.picture) {
        const img = document.createElement('img');
        img.className = 'di-layout-map-img';
        img.alt = '';
        img.src = entry.picture;
        block.append(img);
      }
      const icon = document.createElement('span');
      icon.className = 'di-layout-map-icon';
      icon.textContent = entry.icon;
      block.append(icon);
      line.append(block);
    }
    return line;
  });
  container.replaceChildren(...rows);
}

/** Moves the active mark to `id`'s block (none for `null`). */
export function markLayoutMap(container: HTMLElement, id: string | null): void {
  for (const block of container.querySelectorAll<HTMLElement>(
    '.di-layout-map-block',
  )) {
    block.classList.toggle(
      'di-layout-map-block--active',
      block.dataset.id === id,
    );
  }
}
