/**
 * The seasonal backdrop of the user and tag dashboards (v10). While a
 * season of `core/seasons.ts` runs, the dashboard window shows a drawing
 * beside the header (a CSS background of the content box that scrolls with
 * it) and small pieces falling in the side margins (petals, sparks,
 * leaves, snow), in a layer behind the content; the user dashboard's
 * window also takes the season's colour behind its widgets. The widgets
 * keep the dashboard's light or dark theme. The tag dashboard keeps its
 * colour, since its sections sit on the window itself. Everything is
 * drawn here: an SVG data URL and plain elements, no image requests
 * (Danbooru's CSP allows `data:` images). A birthday (the user's join day,
 * Danbooru's own; `ui/birthday-art.ts`) also hangs a line of flags across
 * the window's top, and its pieces are confetti.
 */
import {
  greetSiteDay,
  type Backdrop,
  type SeasonId,
  type SiteDayGuest,
} from '../core/seasons';
import {PARTY_COLORS, boxBand, buntingUrl, cakeBand} from './birthday-art';

/**
 * The link over the box on Danbooru's birthday, to the post whose day it is.
 * The drawing is a background and takes no clicks, so both dashboards'
 * headers carry this; styles.ts shows it on that day only, where the
 * drawing is.
 */
export function siteDayLinkHtml(): string {
  const label = "Danbooru's first post";
  return `<a class="di-siteday-link" href="/posts/1" target="_blank" rel="noopener" title="${label}" aria-label="${label} (opens in a new tab)"></a>`;
}

type Mode = 'light' | 'dark';

/**
 * The dashboard windows. `middle`: pieces fall across the middle too,
 * behind the content, so they show in the header and between the widgets
 * (the user dashboard's widgets are opaque cards). The tag dashboard's
 * sections sit on the window itself, so its pieces keep to the margins.
 */
const WINDOWS: ReadonlyArray<{
  window: string;
  content: string;
  middle: boolean;
}> = [
  {
    window: 'danbooru-grass-modal-window',
    content: 'danbooru-grass-modal-content',
    middle: true,
  },
  {
    window: 'tag-analytics-window',
    content: 'tag-analytics-content',
    middle: false,
  },
];

/** Lanes across the middle, for every one in the margins: most fall
 * hidden behind the widgets. */
const MIDDLE_SHARE = 1;

/** A lane's width (`.di-season-lane`), kept off the window's right edge. */
const LANE_WIDTH = 12;

const FALL_CLASS = 'di-season-fall';

/**
 * How far away a piece is drawn, each piece one of the three by the
 * season's fixed draw (about a third each): the farther, the
 * smaller and fainter (`.di-season-lane--mid` / `--far`) and the slower
 * (`slow` times a near piece's fall).
 */
const DEPTHS = [
  {name: 'far', slow: 1.7},
  {name: 'mid', slow: 1.3},
  {name: 'near', slow: 1},
] as const;

/** One season's falling pieces. */
interface Pieces {
  shape: 'petal' | 'spark' | 'leaf' | 'snow' | 'confetti';
  colors: readonly string[];
  count: number;
}

interface Art {
  /** SVG content in a `680 0 320 118` view: the header band's right part. */
  band(mode: Mode, guest: SiteDayGuest): string;
  pieces(mode: Mode): Pieces | null;
  /** A drawing repeated along the window's top, as a CSS `url(…)`. */
  garland?(mode: Mode): string;
}

/** A pseudo-random sequence, the same on every open (no Math.random). */
function sequence(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

const fixed = (n: number) => n.toFixed(1);

function flower(
  x: number,
  y: number,
  r: number,
  fill: string,
  core: string,
  rot: number,
): string {
  const petals = [0, 72, 144, 216, 288]
    .map(
      a =>
        `<ellipse cy="${fixed(-r * 0.55)}" rx="${fixed(r * 0.42)}" ry="${fixed(r * 0.6)}" fill="${fill}" transform="rotate(${a})"/>`,
    )
    .join('');
  return `<g transform="translate(${x} ${y}) rotate(${rot})">${petals}<circle r="${fixed(r * 0.22)}" fill="${core}"/></g>`;
}

function sakuraBand(mode: Mode): string {
  const dark = mode === 'dark';
  const branch = dark ? '#5a3a4e' : '#7a4a3a';
  const petal = dark ? '#f7a8c0' : '#ffb7c9';
  const petal2 = dark ? '#e87fa3' : '#ff8fb0';
  const core = dark ? '#ffd6e2' : '#e0245e';
  const flowers: Array<[number, number, number]> = [
    [930, 30, 15],
    [880, 48, 12],
    [835, 26, 13],
    [790, 58, 11],
    [745, 40, 12],
    [960, 72, 11],
    [905, 90, 10],
    [770, 82, 9],
  ];
  const moon = dark
    ? '<circle cx="715" cy="80" r="28" fill="#f6e7c8" opacity=".12"/>' +
      '<circle cx="715" cy="80" r="18" fill="#f6e7c8" opacity=".85"/>'
    : '';
  return (
    moon +
    `<path d="M1000 10 C 930 25, 860 30, 800 45 S 760 60, 720 66 M 860 30 C 880 60, 900 80, 915 95 M 800 45 C 780 30, 760 22, 740 18" stroke="${branch}" stroke-width="5" fill="none" stroke-linecap="round"/>` +
    flowers
      .map(([x, y, r], i) =>
        flower(x, y, r, i % 3 ? petal : petal2, core, i * 23),
      )
      .join('')
  );
}

function burst(
  x: number,
  y: number,
  r: number,
  c1: string,
  c2: string,
  n = 22,
): string {
  let out = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = i % 2 ? c1 : c2;
    const x2 = fixed(x + Math.cos(a) * r);
    const y2 = fixed(y + Math.sin(a) * r);
    out +=
      `<line x1="${fixed(x + Math.cos(a) * r * 0.3)}" y1="${fixed(y + Math.sin(a) * r * 0.3)}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` +
      `<circle cx="${x2}" cy="${y2}" r="2.2" fill="${c}"/>`;
  }
  return out;
}

function lanterns(dark: boolean): string {
  const glow = dark ? '#ffcf6b' : '#f3b23a';
  let out = `<path d="M690 6 Q 840 28 990 6" stroke="${dark ? '#8a90b8' : '#6b7299'}" stroke-width="1.5" fill="none"/>`;
  for (const [x, y] of [
    [720, 12],
    [780, 19],
    [840, 21],
    [900, 19],
    [960, 12],
  ]) {
    out +=
      `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 6}" stroke="#555555"/>` +
      (dark
        ? `<ellipse cx="${x}" cy="${y + 18}" rx="16" ry="18" fill="${glow}" opacity=".25"/>`
        : '') +
      `<rect x="${x - 7}" y="${y + 5}" width="14" height="3" fill="#333333"/>` +
      `<ellipse cx="${x}" cy="${y + 18}" rx="10" ry="12" fill="#d9363e"/>` +
      `<path d="M${x - 9} ${y + 14}h18M${x - 10} ${y + 19}h20M${x - 9} ${y + 24}h18" stroke="#9e1f26"/>` +
      `<rect x="${x - 7}" y="${y + 29}" width="14" height="3" fill="#333333"/>`;
  }
  return out;
}

function waves(color: string, y0: number): string {
  let out = '';
  for (let row = 0; row < 3; row++) {
    for (let x = 700 + (row % 2) * 22; x < 1000; x += 44) {
      const y = y0 + row * 11;
      for (const r of [18, 13, 8]) {
        out += `<path d="M${x - r} ${y} A ${r} ${r} 0 0 1 ${x + r} ${y}" stroke="${color}" stroke-width="2" fill="none"/>`;
      }
    }
  }
  return out;
}

function fireworksBand(mode: Mode): string {
  if (mode === 'light') {
    return (
      waves('#b9c4e8', 92) +
      burst(720, 64, 15, '#f08a3c', '#e2557e', 20) +
      burst(960, 62, 13, '#4f64c9', '#f0b43c') +
      lanterns(false)
    );
  }
  const next = sequence(11);
  let stars = '';
  for (let i = 0; i < 12; i++) {
    stars += `<circle cx="${fixed(690 + next() * 305)}" cy="${fixed(40 + next() * 70)}" r="${fixed(0.8 + next() * 1.2)}" fill="#ffffff" opacity=".7"/>`;
  }
  return (
    stars +
    burst(860, 78, 24, '#ffa65c', '#ffd27a', 26) +
    burst(950, 82, 18, '#ff7eb6', '#ffd27a') +
    burst(740, 80, 16, '#7ee0ff', '#ff7eb6') +
    lanterns(true)
  );
}

function pumpkin(x: number, y: number, s: number, dark: boolean): string {
  const lobes = [-14, 0, 14]
    .map(
      (dx, i) =>
        `<ellipse cx="${dx}" rx="${i === 1 ? 14 : 13}" ry="20" fill="${dark ? '#d9822b' : '#e8913a'}" stroke="${dark ? '#a85d15' : '#c06a1a'}" stroke-width="1.5"/>`,
    )
    .join('');
  const face = dark
    ? '<path d="M-14 -5 l5 -7 5 7z M4 -5 l5 -7 5 7z M-12 6 q12 10 24 0 l-4 0 -2 3 -3 -3 -4 3 -3 -3 -2 3z" fill="#ffd36b"/>'
    : '<path d="M-14 -5 l5 -7 5 7z M4 -5 l5 -7 5 7z M-12 6 q12 10 24 0z" fill="#5a3410"/>';
  return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-2 -22 q2 -8 8 -10" stroke="#4d6b2a" stroke-width="4" fill="none" stroke-linecap="round"/>${lobes}${face}</g>`;
}

function bat(x: number, y: number, s: number, color: string): string {
  return `<path transform="translate(${x} ${y}) scale(${s})" d="M0 0 q-6 -8 -16 -6 q4 3 2 7 q-5 -2 -9 2 q8 1 12 6 q5 -4 11 -3 q6 -1 11 3 q4 -5 12 -6 q-4 -4 -9 -2 q-2 -4 2 -7 q-10 -2 -16 6z" fill="${color}"/>`;
}

function halloweenBand(mode: Mode): string {
  const dark = mode === 'dark';
  // A crescent: the moon's disc less a disc beside it.
  const moon = dark
    ? '<path d="M705 18 a22 22 0 1 0 19.3 32.4 a20 20 0 1 1 0 -24.8 a22 22 0 0 0 -19.3 -7.6z" fill="#f3e3b8" opacity=".8"/>'
    : '';
  const leaves = dark
    ? ''
    : ['#c8682a', '#a5522a', '#d99a3a']
        .map(
          (c, i) =>
            `<path transform="translate(${700 + i * 40} ${92 - i * 14}) rotate(${i * 40})" d="M0 -9 l3 5 5 -1 -2 5 4 3 -5 1 0 5 -5 -3 -5 3 0 -5 -5 -1 4 -3 -2 -5 5 1z" fill="${c}" opacity=".8"/>`,
        )
        .join('');
  const batColor = dark ? '#0f0b14' : '#6b5a4a';
  return (
    moon +
    leaves +
    bat(760, 30, 1, batColor) +
    bat(810, 16, 0.7, batColor) +
    bat(720, 64, 0.6, batColor) +
    pumpkin(880, 88, 1.1, dark) +
    pumpkin(940, 98, 0.8, dark) +
    pumpkin(820, 100, 0.6, dark)
  );
}

function christmasBand(mode: Mode): string {
  const dark = mode === 'dark';
  const g1 = dark ? '#2f7a4f' : '#1f6b3c';
  const g2 = dark ? '#245f3d' : '#185730';
  const balls: Array<[number, number, string]> = [
    [-8, 30, '#d9363e'],
    [9, 36, '#f2c94c'],
    [-14, 56, '#f2c94c'],
    [12, 60, '#d9363e'],
    [-20, 84, '#d9363e'],
    [0, 74, '#e9edf2'],
    [20, 86, '#f2c94c'],
    [-3, 50, '#e9edf2'],
  ];
  const tree =
    '<g transform="translate(900 6)">' +
    `<polygon points="0,6 -22,40 22,40" fill="${g1}"/>` +
    `<polygon points="0,26 -30,66 30,66" fill="${g2}"/>` +
    `<polygon points="0,48 -38,94 38,94" fill="${g1}"/>` +
    '<rect x="-6" y="94" width="12" height="12" fill="#6b4a2a"/>' +
    '<path d="M0 -4 l3 7 7 0 -6 4 2 7 -6 -4 -6 4 2 -7 -6 -4 7 0z" fill="#f2c94c"/>' +
    balls
      .map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${c}"/>`)
      .join('') +
    '</g>';
  const gifts =
    '<rect x="940" y="90" width="22" height="18" fill="#d9363e"/>' +
    '<rect x="949" y="90" width="4" height="18" fill="#f2c94c"/>' +
    `<rect x="845" y="94" width="18" height="14" fill="${dark ? '#e9c46a' : '#1f6b3c'}"/>` +
    `<rect x="852" y="94" width="4" height="14" fill="${dark ? '#b3262d' : '#f2c94c'}"/>`;
  const holly =
    '<g transform="translate(720 40)">' +
    `<path d="M0 0 q10 -12 22 -4 q-6 2 -4 8 q-8 -2 -12 4z" fill="${g1}"/>` +
    `<path d="M0 0 q-10 -12 -22 -4 q6 2 4 8 q8 -2 12 4z" fill="${g2}"/>` +
    '<circle cx="-3" cy="3" r="3.5" fill="#d9363e"/>' +
    '<circle cx="3" cy="4" r="3.5" fill="#d9363e"/>' +
    '</g>';
  return holly + tree + gifts;
}

/** Both birthdays' confetti. */
const confetti = (mode: Mode): Pieces => ({
  shape: 'confetti',
  colors: PARTY_COLORS[mode],
  count: 48,
});

const ART: Readonly<Record<SeasonId, Art>> = {
  sakura: {
    band: sakuraBand,
    pieces: mode => ({
      shape: 'petal',
      colors: mode === 'dark' ? ['#f7a8c0', '#e87fa3'] : ['#ffb7c9', '#ff9cb8'],
      count: 27,
    }),
  },
  fireworks: {
    band: fireworksBand,
    pieces: mode =>
      mode === 'dark'
        ? {shape: 'spark', colors: ['#ffd27a', '#ffa65c', '#ff7eb6'], count: 21}
        : null,
  },
  halloween: {
    band: halloweenBand,
    pieces: mode => ({
      shape: 'leaf',
      colors:
        mode === 'dark'
          ? ['#8a5a2a', '#6e4a2a']
          : ['#d07a34', '#b8562a', '#d9a03a'],
      count: 18,
    }),
  },
  christmas: {
    band: christmasBand,
    pieces: mode => ({
      shape: 'snow',
      colors: mode === 'dark' ? ['#f4f7fa'] : ['#c9d6e3', '#b7c7d8'],
      count: 39,
    }),
  },
  joinday: {band: cakeBand, pieces: confetti, garland: buntingUrl},
  siteday: {band: boxBand, pieces: confetti, garland: buntingUrl},
};

/** The header drawing of a season, as a CSS `url(…)` value. */
export function seasonBandUrl(
  id: SeasonId,
  mode: Mode,
  guest: SiteDayGuest = 'woah',
): string {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="680 0 320 118" width="320" height="118">' +
    ART[id].band(mode, guest) +
    '</svg>';
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * The falling layer: each piece rides a lane as tall as the window that
 * slides from above it to its bottom, inside a side margin of `gutter`
 * px, and with `middle` also across the width between the margins.
 * Delays are negative so the pieces start spread over the height.
 */
function buildFall(
  pieces: Pieces,
  gutter: number,
  middle: boolean,
): HTMLElement {
  const layer = document.createElement('div');
  layer.className = FALL_CLASS;
  layer.setAttribute('aria-hidden', 'true');
  const next = sequence(pieces.count * 31 + gutter);
  const room = Math.max(gutter - 14, 2);
  const inMargins = pieces.count;
  const total =
    inMargins + (middle ? Math.round(pieces.count * MIDDLE_SHARE) : 0);
  for (let i = 0; i < total; i++) {
    const lane = document.createElement('div');
    const depth = DEPTHS[Math.floor(next() * DEPTHS.length)];
    lane.className =
      depth.name === 'near'
        ? 'di-season-lane'
        : `di-season-lane di-season-lane--${depth.name}`;
    if (i < inMargins) {
      const offset = `${Math.round(3 + next() * room)}px`;
      lane.style.setProperty(i % 2 ? 'right' : 'left', offset);
    } else {
      // Anywhere between the margins, spread evenly with a jitter.
      const slot = (i - inMargins + next()) / (total - inMargins);
      lane.style.left = `calc(${gutter}px + ${slot.toFixed(3)} * (100% - ${2 * gutter + LANE_WIDTH}px))`;
    }
    const fall = (9 + next() * 8) * depth.slow;
    lane.style.animationDuration = `${fixed(fall)}s`;
    lane.style.animationDelay = `${fixed(-next() * fall)}s`;
    // Where it rests when motion is reduced: anywhere down the margin.
    lane.style.setProperty('--di-rest', `${Math.round(-90 + next() * 85)}%`);
    const piece = document.createElement('i');
    piece.className = `di-season-piece di-season-piece--${pieces.shape}`;
    piece.style.backgroundColor = pieces.colors[i % pieces.colors.length];
    piece.style.color = pieces.colors[i % pieces.colors.length];
    piece.style.animationDuration = `${fixed(2.5 + next() * 2)}s`;
    piece.style.animationDelay = `${fixed(-next() * 4)}s`;
    lane.appendChild(piece);
    layer.appendChild(lane);
  }
  return layer;
}

/** Puts a season's backdrop on one dashboard window, or takes it off. */
function applyToWindow(
  win: HTMLElement,
  content: HTMLElement | null,
  middle: boolean,
  season: Backdrop | null,
  mode: Mode,
): void {
  win.querySelector(`:scope > .${FALL_CLASS}`)?.remove();
  if (!season) {
    win.removeAttribute('data-di-season');
    win.style.removeProperty('--di-season-bg');
    win.style.removeProperty('--di-season-art');
    win.style.removeProperty('--di-season-garland');
    return;
  }
  win.setAttribute('data-di-season', season.id);
  win.style.setProperty('--di-season-bg', season.backdrop[mode]);
  const guest = win.dataset.diGuest === 'cheer' ? 'cheer' : 'woah';
  win.style.setProperty(
    '--di-season-art',
    seasonBandUrl(season.id, mode, guest),
  );
  const garland = ART[season.id].garland?.(mode);
  if (garland) win.style.setProperty('--di-season-garland', garland);
  else win.style.removeProperty('--di-season-garland');
  const pieces = ART[season.id].pieces(mode);
  if (!pieces) return;
  const gutter = content
    ? parseFloat(getComputedStyle(content).paddingLeft) || 20
    : 20;
  win.prepend(buildFall(pieces, gutter, middle));
}

/**
 * Puts the season's backdrop (null: none) on every dashboard window that
 * exists, in the given theme. Called with the theme whenever the
 * dashboards' theme is applied (`applyDashboardTheme`).
 *
 * @param opening The id of the window this is an open of, if it is one: who
 *     is there on Danbooru's birthday is settled then, and stays while the
 *     window is open.
 */
export function applySeasonalBackdrop(
  season: Backdrop | null,
  mode: Mode,
  opening?: string,
): void {
  const opened = opening && document.getElementById(opening);
  if (opened) {
    if (season?.id === 'siteday') opened.dataset.diGuest = greetSiteDay();
    else delete opened.dataset.diGuest;
  }
  for (const ids of WINDOWS) {
    const win = document.getElementById(ids.window);
    if (!win) continue;
    applyToWindow(
      win,
      document.getElementById(ids.content),
      ids.middle,
      season,
      mode,
    );
  }
}
