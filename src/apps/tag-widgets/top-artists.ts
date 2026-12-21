/**
 * Top Artists (tag dashboard, v10): the artists who drew a copyright or
 * character tag most, as rank / artist / posts (share of the tag). The list
 * comes first as estimates from `/related_tag.json`, then each row is
 * counted (`<tag> <artist>`, ten counts at most) and the list is drawn
 * again in its exact order. The app loads both and keeps them on the
 * cached report; the widget only draws what it is given.
 */

/** One state of the list: estimates, or counted. */
export interface ArtistCounts {
  counts: Record<string, number>;
  exact: boolean;
}

export interface TopArtistsOptions {
  tagName: string;
  /** The tag's post count: each artist's share is of it. */
  total: number;
  /** The list as it is now (cached or estimated); `null` if unavailable. */
  load: () => Promise<ArtistCounts | null>;
  /** The counted list; the estimate again when a count failed. */
  refine: () => Promise<ArtistCounts | null>;
}

const ESTIMATE_NOTE =
  "≈ Estimated from Danbooru's sample of the tag. Counting each artist…";
const PARTIAL_NOTE =
  '≈ Some counts are estimates: Danbooru did not return them. They are counted again on the next analysis.';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function shareText(count: number, total: number): string {
  if (total <= 0) return '';
  const pct = (count / total) * 100;
  return `(${pct < 0.1 ? '<0.1' : pct.toFixed(1)}%)`;
}

function row(
  rank: number,
  artist: string,
  count: number,
  max: number,
  opts: TopArtistsOptions,
): HTMLElement {
  const line = el('div', 'di-top-artist-row');
  const fill = max > 0 ? (count / max) * 100 : 0;
  line.style.setProperty('--di-row-fill', `${fill}%`);

  const name = el('span', 'di-top-artist-name');
  const label = artist.replace(/_/g, ' ');
  name.title = label;
  name.append(`${rank}. `);
  const link = el('a', 'di-top-artist-link', label);
  link.href = `/posts?tags=${encodeURIComponent(`${opts.tagName} ${artist}`)}`;
  link.target = '_blank';
  name.append(link);

  const value = el('span', 'di-top-artist-count');
  value.append(el('b', '', count.toLocaleString()));
  value.append(
    ' ',
    el('span', 'di-top-artist-share', shareText(count, opts.total)),
  );
  line.append(name, value);
  return line;
}

function drawList(
  body: HTMLElement,
  state: ArtistCounts | null,
  opts: TopArtistsOptions,
  counting: boolean,
): void {
  body.replaceChildren();
  if (!state) {
    body.append(
      el(
        'div',
        'di-top-artists-empty',
        'Danbooru did not return the related artists. They are asked again on the next analysis.',
      ),
    );
    return;
  }
  const entries = Object.entries(state.counts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    body.append(el('div', 'di-top-artists-empty', 'No artists found.'));
    return;
  }
  const max = entries[0][1];
  const list = el('div', 'di-top-artists-list');
  entries.forEach(([artist, n], i) =>
    list.append(row(i + 1, artist, n, max, opts)),
  );
  body.append(list);
  if (!state.exact) {
    body.append(
      el('div', 'di-top-artists-note', counting ? ESTIMATE_NOTE : PARTIAL_NOTE),
    );
  }
}

/**
 * Draws Top Artists into `host` and fills it as the app's data arrives.
 * `destroy` empties the host and drops any answer still on its way.
 */
export function mountTopArtists(
  host: HTMLElement,
  opts: TopArtistsOptions,
): {destroy: () => void} {
  let alive = true;
  const card = el('div', 'di-card-sm di-top-artists');
  card.append(el('h4', 'di-top-artists-title', '🎨 Top Artists'));
  const body = el('div', 'di-top-artists-body');
  body.append(el('div', 'di-top-artists-empty', 'Finding artists…'));
  card.append(body);
  host.replaceChildren(card);

  void (async () => {
    const first = await opts.load();
    if (!alive) return;
    drawList(body, first, opts, true);
    if (!first || first.exact || Object.keys(first.counts).length === 0) {
      return;
    }
    const counted = await opts.refine();
    if (!alive) return;
    drawList(body, counted ?? first, opts, false);
  })();

  return {
    destroy() {
      alive = false;
      host.replaceChildren();
    },
  };
}
