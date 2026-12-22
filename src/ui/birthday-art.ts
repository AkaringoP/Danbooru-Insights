/**
 * The drawings of the two birthday backdrops (v10, `core/seasons.ts`): the
 * user's join day, a birthday cake and a partying blob, and Danbooru's own birthday, the box of
 * its logo; the cake and the box wear a birthday sash, and both hang a line of flags across the
 * top of the window. Drawn as SVG strings for `ui/seasonal-backdrop.ts`, in
 * its `680 0 320 118` view.
 */

type Mode = 'light' | 'dark';

/** The colours of the flags and the confetti. */
export const PARTY_COLORS: Readonly<Record<Mode, readonly string[]>> = {
  light: ['#e8505b', '#f5a623', '#f7d154', '#4caf7a', '#3f8fd9', '#a56cc9'],
  dark: ['#e5656f', '#e8a03c', '#ecd06a', '#5cb888', '#5a9fe0', '#b483d6'],
};

/**
 * The sash's words, 本日の主役 ("the star of the day"), a pen hand as
 * outlines: a viewer's machine may lack a Japanese font. One path a
 * character, 100 units tall, centred on the origin (traced from Klee
 * One, SIL Open Font License 1.1).
 */
const SASH_WORDS: readonly string[] = [
  'M3 27l19-1 2-1 0-1-2-3-3-1-16 1 0-32 11 15 16 16 13 9 3-1 3-2-21-1' +
    '5-10-11-13-16 31-1 3-1-1-2-5-4-30 3 0-20-2-2-5-1-1 0 1 5 0 18-30 2' +
    '-3-1-1 2 2 3 4 1 25-1-8 13-9 11-11 12-11 10-1 1 3 0 6-4 14-11 11-1' +
    '3 9-13 0 30-19 0 0 1 1 3 2 2 16 0 0 18 1 2 3 1 2-1 1-2z',
  'M-19 39l47-2-3-5 3-63-1-2-3-1-45 2-6-2-3 0 2 9 2 67 2 3 3 1 2 0 0-' +
    '3zM21 -28l-1 26-40 2-1-26zM20 4l-1 28-38 1-1-27z',
  'M4 -24l11 2 7 4 5 6 2 10-1 11-6 9-10 10-15 9 1 1 2 0 8-2 12-6 8-8 ' +
    '5-8 3-9-1-12-3-10-7-7-10-4-14-1-12 3-11 6-6 6-4 5-3 6-2 7 1 5 1 6 ' +
    '4 7 5 5 3 1 4 0 3-3 4-6 8-17 6-21 0-3-2-2zM-5 -23l0 8-6 16-6 15-5 ' +
    '5-5-5-3-5-1-6 2-6 4-7 6-7 6-5z',
  'M10 -25l3-4-1-3-24-11-3 0-1 3 1 1zM-35 42l77-3 3-1-2-3-4-3-6 1-30 ' +
    '1 0-23 25-1 2-2-1-2-4-2-22 1 0-21 30-1 1-1 0-1-3-4-2-1-5 1-53 3-5 ' +
    '0-2 0 1 3 4 3 27-1 0 21-26 0 2 4 2 2 22-1 0 23-34 2-6-1 0 3 2 3z',
  'M-14 -35l1-2-2-2-3-2-2 0-2 6-6 9-15 17 0 1 1 0 5-2 11-9zM18 -12l1 ' +
    '5 6 2 12-1 3-1 1-3 1-12-1-5-1 1-4 14-4 1-8 0 1-23-1-1-3-1-17 1-8-2' +
    ' 1 10 0 9-4 9-8 9 0 1 2 0 8-5 6-8 2-8 1-10 14-1zM-30 10l0 34 1 2 2' +
    ' 2 2 0 1-1 0-44 8-12 1-5-4-3-2 0-2 5-6 11-18 23-1 2 1 1 5-3zM-1 7l' +
    '24-1-4 8-7 9-12-13-2-1-2 2-1 1 2 3 11 12-11 9-14 9-1 2 5-1 9-4 8-5' +
    ' 8-6 17 11 13 5 4-2 1-2-1-1-17-7-13-8 12-15 3-8 0-3-4-1-30 2-6-1 1' +
    ' 3 2 2z',
];

/** How far each character leans, degrees, and sits off the line, a share of
 * its height: written by hand, not set. */
const SASH_HAND: ReadonlyArray<readonly [number, number]> = [
  [-5, 0.04],
  [3, -0.05],
  [-4, 0.05],
  [4, -0.03],
  [-3, 0.04],
];

type Point = readonly [number, number];

/** A draped sash: the line its middle follows and what is on it. */
interface Sash {
  /** From the shoulder, by a control point, to the hip. */
  from: Point;
  by: Point;
  to: Point;
  width: number;
  /** The characters' height, and the shares of the line's
   * length where the first and the last stand. */
  size: number;
  words: readonly [number, number];
}

const at = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/**
 * A birthday sash hanging along a curve: white cloth with a thin red
 * stripe inside each edge, folds where it turns at the shoulder and is
 * gathered at the hip, and a soft shadow under it.
 */
function sash({from, by, to, width, size, words}: Sash): string {
  /** The point `off` px across the band at `t` of its length. */
  const across = (
    t: number,
    off: number,
  ): {x: number; y: number; a: number} => {
    const u = 1 - t;
    const pos = (i: 0 | 1) =>
      u * u * from[i] + 2 * u * t * by[i] + t * t * to[i];
    const dir = (i: 0 | 1) => u * (by[i] - from[i]) + t * (to[i] - by[i]);
    const [dx, dy] = [dir(0), dir(1)];
    const len = Math.hypot(dx, dy);
    return {
      x: pos(0) - (dy / len) * off,
      y: pos(1) + (dx / len) * off,
      a: (Math.atan2(dy, dx) * 180) / Math.PI,
    };
  };
  // Where on the curve a share of its length is: the characters stand
  // evenly along the cloth, not along the curve's parameter.
  const steps = Array.from({length: 41}, (_, i) => across(i / 40, 0));
  const lengths = [0];
  for (let i = 1; i < steps.length; i++) {
    const [p, q] = [steps[i - 1], steps[i]];
    lengths.push(lengths[i - 1] + Math.hypot(q.x - p.x, q.y - p.y));
  }
  const alongAt = (share: number) => {
    const goal = share * lengths[40];
    const i = Math.max(
      1,
      lengths.findIndex(l => l >= goal),
    );
    const part = (goal - lengths[i - 1]) / (lengths[i] - lengths[i - 1]);
    return (i - 1 + part) / 40;
  };
  // The cloth is widest over the chest and gathered towards the hip.
  const half = (t: number) => (width / 2) * (1 - 0.3 * t ** 4);
  const line = (share: number, t1 = 0, t2 = 1) => {
    const points: string[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = t1 + ((t2 - t1) * i) / 12;
      const p = across(t, half(t) * share);
      points.push(at(p.x, p.y));
    }
    return points;
  };
  const band = `M${line(-1).join('L')}L${line(1).reverse().join('L')}z`;
  const stroke = (points: string[], color: string, w: number, more = '') =>
    `<path d="M${points.join('L')}" fill="none" stroke="${color}" stroke-width="${(width * w).toFixed(2)}" stroke-linecap="round"${more}/>`;
  const fold = (share: number, t1: number, t2: number, opacity: number) =>
    stroke(line(share, t1, t2), '#6b5a70', 0.07, ` opacity="${opacity}"`);
  const letters = SASH_WORDS.map((d, i) => {
    const step = (words[1] - words[0]) / (SASH_WORDS.length - 1);
    const t = alongAt(words[0] + step * i);
    const [lean, off] = SASH_HAND[i];
    const p = across(t, off * size);
    return `<path transform="translate(${at(p.x, p.y)}) rotate(${(p.a + lean).toFixed(1)}) scale(${size / 100})" d="${d}"/>`;
  }).join('');
  return (
    `<path d="${band}" transform="translate(${at(-width * 0.05, width * 0.12)})" fill="#3a2030" opacity=".25"/>` +
    `<path d="${band}" fill="#fffdfa"/>` +
    stroke(line(-0.8), '#d6232c', 0.06) +
    stroke(line(0.8), '#d6232c', 0.06) +
    fold(-0.45, 0, 0.13, 0.3) +
    fold(0.35, 0, 0.09, 0.25) +
    fold(-0.35, 0.86, 1, 0.35) +
    fold(0.1, 0.8, 1, 0.3) +
    fold(0.5, 0.88, 1, 0.35) +
    // Slightly thicker than drawn: the strokes are hair-thin at this size.
    `<g fill="#c8141e" stroke="#c8141e" stroke-width="3.5" stroke-linejoin="round">${letters}</g>`
  );
}

/**
 * The knot at the hip, `r` its half width: the sash's two ends hanging out
 * of a small red rosette.
 */
function rosette(x: number, y: number, r: number): string {
  const tail = (d: string, stripe: string) =>
    `<path d="${d}" fill="#fffdfa" stroke="#b9a9b0" stroke-width=".06"/>` +
    `<path d="${stripe}" fill="none" stroke="#d6232c" stroke-width=".13"/>`;
  const petals = Array.from(
    {length: 9},
    (_, i) =>
      `<ellipse cy="-.62" rx=".34" ry=".42" fill="${i % 2 ? '#e0323b' : '#c8141e'}" transform="rotate(${i * 40})"/>`,
  ).join('');
  return (
    `<g transform="translate(${x} ${y}) scale(${r})">` +
    tail(
      'M-.5 .2C-.7 1-1.3 1.5-1.2 2.3L-.7 2.1-.3 2.5C-.3 1.7 .1 1 .2 .3z',
      'M-.3 .4C-.5 1.1-.9 1.6-.85 2.1',
    ) +
    tail(
      'M-.1 .3C0 1 .3 1.4 .3 2.2L.7 1.9 1.2 2C1.2 1.4 .7 .9 .5 .2z',
      'M.2 .4C.35 1 .75 1.4 .8 1.9',
    ) +
    petals +
    '<circle r=".5" fill="#fff3d0"/><circle r=".34" fill="#f2c94c"/>' +
    '</g>'
  );
}

/** A scalloped line of icing from `x1` to `x2`, `n` drips deep `d`. */
function icing(x1: number, x2: number, y: number, n: number, d: number) {
  const w = (x2 - x1) / n;
  let path = `M${x1} ${y}`;
  for (let i = 0; i < n; i++) {
    const deep = i % 2 ? d * 0.6 : d;
    path += `v${deep}a${w / 2} ${w / 2} 0 0 0 ${w} 0v${-deep}`;
  }
  return path + 'z';
}

/**
 * A blob in a party hat blowing a horn, its top left at (`x`, `y`), drawn
 * 540 units wide: a redraw of the partying face of the blob emoji (Google's
 * Noto Emoji and its community sets, Apache License 2.0).
 */
function blob(x: number, y: number, scale: number): string {
  const blush = (cx: number, cy: number) =>
    `<circle cx="${cx}" cy="${cy}" r="66" fill="url(#h)"/>`;
  const bits = [
    [223, 48, 24, 17, 50, '#ff4040'],
    [363, 60, 34, 16, -38, '#18d8f0'],
    [102, 352, 26, 13, 60, '#2456f0'],
    [72, 430, 26, 11, 0, '#7cc8ee'],
    [482, 344, 28, 11, -35, '#14b814'],
    [410, 478, 15, 24, 0, '#f540bc'],
  ]
    .map(
      ([cx, cy, rx, ry, a, c]) =>
        `<ellipse rx="${rx}" ry="${ry}" fill="${c}" transform="translate(${cx} ${cy}) rotate(${a})"/>`,
    )
    .join('');
  const stripes = [0, 1, 2, 3]
    .map(i => `M${20 + i * 14} ${62 + i * 42}l170 -56v21l-170 56z`)
    .join('');
  return (
    `<g transform="translate(${x} ${y}) scale(${scale})">` +
    '<radialGradient id="h"><stop offset="0" stop-color="#f0785a" stop-opacity=".8"/><stop offset="1" stop-color="#f0785a" stop-opacity="0"/></radialGradient>' +
    '<path d="M250 35C105 35 33 135 33 242C33 295 52 322 52 358C52 392 27 392 27 426C27 482 130 523 275 523C420 523 523 482 522 424C526 350 524 290 500 222C462 105 375 35 250 35z" fill="#fcc21b"/>' +
    blush(166, 272) +
    blush(402, 198) +
    '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M169 233Q172 196 200 196Q224 197 231 215M317 188Q320 151 348 150Q372 151 379 171M295 275Q331 264 330 290Q329 311 322 311Q348 318 341 337Q335 350 321 353" stroke="#422b0d" stroke-width="29"/>' +
    '<path d="M388 296L472 271C514 256 520 208 490 188C462 170 432 196 444 222C454 246 490 238 480 210Q474 198 463 203" stroke="#3b93ea" stroke-width="19"/>' +
    '</g>' +
    '<path d="M340 299l42 -12 6 18 -42 12z" fill="#7d0096"/>' +
    '<clipPath id="p"><path d="M26 26L208 88Q196 172 105 201z"/></clipPath>' +
    '<g clip-path="url(#p)">' +
    '<path d="M0 0h220v210h-220z" fill="#ff4747"/>' +
    `<path d="${stripes}" fill="#ff9d9d"/>` +
    '</g>' +
    '<circle cx="26" cy="26" r="19" fill="#c93636"/>' +
    bits +
    '</g>'
  );
}

/** The user's join day: a birthday cake in its sash and a partying blob. */
export function cakeBand(mode: Mode): string {
  const dark = mode === 'dark';
  const cream = dark ? '#f3e4d6' : '#fff8ef';
  const line = dark ? '#c79aa8' : '#d79aa6';
  const pink = dark ? '#e58aa4' : '#f59ab2';
  const colors = PARTY_COLORS[mode];
  const candles = [-24, -12, 0, 12, 24]
    .map((dx, i) => {
      const x = 880 + dx;
      return (
        (dark
          ? `<circle cx="${x}" cy="23" r="7" fill="#ffcf6b" opacity=".22"/>`
          : '') +
        `<path d="M${x} 18q4 5 0 9q-4 -4 0 -9z" fill="#f59a23"/>` +
        `<rect x="${x - 1.8}" y="28" width="3.6" height="12" rx="1" fill="${colors[(i * 2 + 3) % 6]}"/>`
      );
    })
    .join('');
  const sprinkles = [
    [846, 60],
    [914, 52],
    [917, 66],
    [830, 90],
    [838, 103],
    [856, 105],
    [930, 84],
    [903, 80],
  ]
    .map(
      ([x, y], i) =>
        `<rect x="${x - 2.5}" y="${y - 1}" width="5" height="2" rx="1" fill="${colors[i % 6]}" transform="rotate(${i * 50} ${x} ${y})"/>`,
    )
    .join('');
  // The cake's outline: two tiers.
  const body =
    'M846 40h68a4 4 0 0 1 4 4v28h16a4 4 0 0 1 4 4v34h-116v-34a4 4 0 0 1 4 -4h16v-28a4 4 0 0 1 4 -4z';
  return (
    blob(738, 34, 0.155) +
    '<g transform="translate(92 11.6) scale(.9)">' +
    `<ellipse cx="880" cy="111" rx="72" ry="5" fill="${dark ? '#8f86a0' : '#c9bfcf'}"/>` +
    candles +
    `<clipPath id="k"><path d="${body}"/></clipPath>` +
    `<path d="${body}" fill="${cream}"/>` +
    '<g clip-path="url(#k)">' +
    `<path d="${icing(842, 918, 40, 7, 6)}" fill="${pink}"/>` +
    `<path d="${icing(822, 938, 72, 11, 6)}" fill="${pink}"/>` +
    sprinkles +
    sash({
      from: [838, 46],
      by: [862, 92],
      to: [938, 100],
      width: 18.5,
      size: 11.5,
      words: [0.23, 0.68],
    }) +
    '</g>' +
    `<path d="${body}" fill="none" stroke="${line}" stroke-width="1.5"/>` +
    rosette(927, 97, 6.5) +
    '</g>'
  );
}

/** Danbooru's birthday: the box of its logo in the same sash. */
export function boxBand(mode: Mode): string {
  const halo = mode === 'dark' ? 0.95 : 1;
  const ring = (a: number, b: number, fill: string) =>
    `<ellipse rx="${a}" ry="${b}" fill="${fill}" transform="translate(250 250) rotate(-45)"/>`;
  const fade = (id: string, color: string) =>
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="-171" x2="0" y2="171"><stop offset=".25" stop-color="${color}"/><stop offset=".85" stop-color="${color}" stop-opacity="0"/></linearGradient>`;
  return (
    // The logo is 500 px wide; 0.27 of it is the band's height.
    `<g transform="translate(812 -8) scale(.27)" opacity="${halo}">` +
    fade('a', '#ff8f3a') +
    fade('b', '#fa760c') +
    ring(234, 171, 'url(#a)') +
    ring(218, 155, 'url(#b)') +
    ring(202, 139, 'url(#a)') +
    '<g stroke="#000000" stroke-width="16" stroke-linejoin="round">' +
    '<path d="M102 196l78 -78h204l-78 78z" fill="#69492b"/>' +
    '<path d="M306 196l78 -78v204l-78 78z" fill="#b38f6b"/>' +
    '<path d="M102 196h204v204h-204z" fill="#b38f6b"/>' +
    '</g>' +
    '<clipPath id="k"><path d="M102 188h196q16 0 16 16v188q0 16 -16 16h-188q-16 0 -16 -16v-196q0 -8 8 -8z"/></clipPath>' +
    '<g clip-path="url(#k)">' +
    sash({
      from: [84, 206],
      by: [150, 345],
      to: [330, 380],
      width: 66,
      size: 37,
      words: [0.25, 0.7],
    }) +
    '</g>' +
    rosette(300, 370, 25) +
    '</g>'
  );
}

/** The flag line's tile, px: one swag of the rope. */
const BUNTING_WIDTH = 252;
const BUNTING_HEIGHT = 34;

/**
 * A line of flags across the window's top, as a CSS `url(…)` of one swag
 * that repeats along it.
 */
export function buntingUrl(mode: Mode): string {
  const colors = PARTY_COLORS[mode];
  const flags = 9;
  const step = BUNTING_WIDTH / flags;
  // The rope: a parabola from (0, 3) down to 11 and up again.
  const sag = (x: number) => {
    const t = x / BUNTING_WIDTH;
    return 3 + 32 * t * (1 - t);
  };
  let out = '';
  for (let i = 0; i < flags; i++) {
    const x1 = i * step + 3;
    const x2 = (i + 1) * step - 3;
    const mid = (x1 + x2) / 2;
    out += `<path d="M${x1.toFixed(1)} ${sag(x1).toFixed(1)}L${x2.toFixed(1)} ${sag(x2).toFixed(1)}L${mid.toFixed(1)} ${(sag(mid) + 20).toFixed(1)}z" fill="${colors[(i * 5) % 6]}"/>`;
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BUNTING_WIDTH}" height="${BUNTING_HEIGHT}">` +
    out +
    `<path d="M0 3Q${BUNTING_WIDTH / 2} 19 ${BUNTING_WIDTH} 3" stroke="${mode === 'dark' ? '#b9b2c6' : '#8a7f78'}" stroke-width="1.5" fill="none"/>` +
    '</svg>';
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
