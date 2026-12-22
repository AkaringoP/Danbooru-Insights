/**
 * The drawings of the two birthday backdrops (v10, `core/seasons.ts`): the
 * user's join day, a partying blob and a birthday cake, and Danbooru's own
 * birthday, the box of its logo; the blob and the box wear a birthday sash,
 * and both hang a line of flags across the top of the window. Drawn as SVG strings for `ui/seasonal-backdrop.ts`, in
 * its `680 0 320 118` view.
 */

import type {SiteDayGuest} from '../core/seasons';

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
 * The partying face of Blobmoji (https://github.com/C1710/blobmoji,
 * `svg/emoji_u1f973.svg`), the community's continuation of Google's blob
 * emoji: Apache License 2.0, a copy in `third_party/blobmoji/`. Changed here:
 * mirrored, given a sash, its numbers rounded, and the parts that do not show
 * or would cover the sash left out. Each part is its colour and its outline,
 * in a 128-unit box; the first is the body.
 */
const BLOB: ReadonlyArray<readonly [string, string]> = [
  [
    '#fcc21b',
    'M63.9,9.6C1.6,9.6 0.1,79.5 0.1,93.3C0.1,107.2 28.7,118.4 63.9,118.4C99.1,118.4 127.7,107.2 127.7,93.3C127.7,79.5 126.2,9.6 63.9,9.6Z',
  ],
  [
    '#2f2f2f',
    'M32,51.9C31.2,53.1 29.5,53.5 28.2,52.8C27,52 26.5,50.4 27.3,49.1C27.4,48.8 31.9,41.5 41.6,41.5C51.4,41.5 55.8,48.8 56,49.1C56.3,49.5 56.4,50 56.4,50.4C56.4,51.9 55.2,53.2 53.7,53.2C52.8,53.2 51.8,52.7 51.3,51.9C51.2,51.6 48.2,46.9 41.6,46.9C35.1,46.9 32.1,51.6 32,51.9ZM100,52.8C99.6,53 99.1,53.2 98.6,53.2C97.7,53.2 96.8,52.7 96.3,51.8C96.2,51.6 93.2,46.9 86.6,46.9C79.9,46.9 77,51.8 76.9,51.8C76.4,52.6 75.5,53.1 74.6,53.1C73.1,53.1 71.9,51.9 71.9,50.4C71.9,49.9 72,49.5 72.2,49.1C72.4,48.8 76.8,41.4 86.6,41.4C96.4,41.4 100.8,48.8 101,49.1C101.7,50.4 101.3,52 100,52.8Z',
  ],
  ['#3183ec', 'M73.2,23.4L107.2,2.5L101.3,42.6C101.3,42.6 87.3,38 73.2,23.4Z'],
  [
    '#ec6a31',
    'M81.4,18.4L74,23L102.5,34.5L103.5,27.3L81.4,18.4ZM95,10L87.5,14.6L104.4,21.4L105.5,14.3L95,10ZM107.2,2.5L100.2,6.8L106.2,9.3L107.2,2.5L107.2,2.5Z',
  ],
  [
    '#fd3353',
    'M21.4,61.2C22.7,61 24.1,61.4 24.6,59.6C25.2,57.9 24.7,55.8 24.7,54C24.7,52.9 24.4,51.8 23.6,51.1C22.8,50.3 21.9,50.4 20.8,50.4C20.1,50.5 19.3,50.3 18.5,50.2C17.8,50.2 17,50.3 16.2,50.3C15.6,50.2 15.7,50.2 15.3,50.6C15.1,50.8 14.9,51.1 14.8,51.4C14.1,53 14.7,55.6 15,57.3C15.2,58.6 14.9,60.8 16.1,61.3C17,61.7 18.2,61.5 19.1,61.4C19.9,61.4 20.7,61.3 21.4,61.2Z',
  ],
  [
    '#50e740',
    'M90.6,7.7C90.9,8 93.2,10.9 93.4,10.6C93.9,9.9 94.5,9.3 95,8.6C95.6,7.8 96.2,6.9 96.9,6.2C97.8,5.4 97.9,4.6 97.6,3.8C97.1,2.7 96,1.8 95.3,1C94.8,0.4 94.2,-0.2 93.6,0.1C92.9,0.4 92.2,1.2 91.7,1.8C91,2.6 90.2,3.4 89.7,4.4C89,5.6 89.7,7 90.6,7.7Z',
  ],
  [
    '#fd3353',
    'M104,25C102.9,25.2 101.9,25.3 100.8,25.6C99.7,25.9 99.3,26.4 99.5,27.7C99.7,28.6 99.7,29.4 99.9,30.3C100.1,31.1 100.4,31.8 100.6,32.6C100.7,33.2 100.7,34.2 101,34.6C101.4,35.3 102.2,35 102.8,34.8C103.5,34.7 104.2,34.7 105,34.5C105.9,34.2 106.8,33.8 107.7,33.5C108.5,33.2 109.6,32.9 110.3,32.4C110.4,32.3 110.6,32.1 110.7,31.9C111.1,31.1 111.2,29.9 111.1,29C111.1,27.9 110.8,26.6 110.5,25.5C110.2,23.7 108.5,24.2 107.4,24.4C106.3,24.6 105.1,24.9 104,25Z',
  ],
  [
    '#50e740',
    'M121.5,36C120.7,36.3 119.8,36.7 119.1,37.3C118.5,37.9 118.7,39.1 118.8,39.9C118.8,40.8 119.1,41.7 119.4,42.5C119.7,43.3 119.9,44.2 120.3,44.9C120.8,45.7 121.2,45.3 121.8,44.9C122.6,44.6 123.3,44.2 124.1,43.9C125.1,43.6 126.3,43.3 127.3,42.9C127.6,42.8 127.8,42.5 127.9,42.1C128.2,40.9 127.5,38.8 127.4,37.9C127.2,37.2 127,35.9 126.6,35.4C126.1,34.9 125.3,35 124.6,35C123.6,35.1 122.6,35.6 121.5,36Z',
  ],
  ['#d84c15', 'M55.1 82.1a5.2 6.8 0 1 0 10.4 0a5.2 6.8 0 1 0 -10.4 0z'],
  [
    '#0083bd',
    'M12.9,66.3C12.5,66.3 12,66.3 11.6,66.4C4.3,67.3 -0.8,74.1 0.1,81.4C0.9,88 6.5,92.9 12.9,93.1C17.8,92.5 17.1,92.6 18,92.5L60.6,87.7C62.8,87.4 63.9,83.6 63.6,81.3C63.3,79 62.2,76.1 60,76.4L41.7,78.7C32.6,79.7 27.7,80.4 20.3,82.9C18.9,83.4 17.9,84.3 16.6,85C15.2,85.8 14.9,85.9 12.6,86C9.8,85.7 7.5,83.5 7.1,80.5C6.7,77 9,73.9 12.5,73.5C15.8,73 17.4,79.4 18.6,79.2L25.4,78C25.3,72.1 19.2,66.1 12.9,66.3L12.9,66.3Z',
  ],
  [
    '#dd82ff',
    'M57.3,76.7L49.1,77.8L49.1,89L57.3,88.1L57.3,76.7ZM42.4,78.6L41.7,78.7C38.9,79 36.4,79.3 34.2,79.6L34.2,90.7L42.4,89.7L42.4,78.6ZM29.9,80.3C27.2,80.8 24.6,81.5 21.7,82.4L21.7,92.1L29.9,91.1L29.9,80.3ZM8.6,83.8L6.4,91.2C8.3,92.4 10.6,93 12.9,93.1C13.8,93 13.8,93 14.4,92.9L16.8,84.9C16.7,85 16.7,85 16.6,85C15.2,85.8 14.9,85.9 12.6,86C11,85.8 9.6,85 8.6,83.8ZM1.9,72.9C0.5,75.3 -0.2,78.1 0.1,80.9L7.8,82.7C7.4,82 7.2,81.3 7.1,80.5C6.8,78.2 7.8,76 9.5,74.7L1.9,72.9ZM20.4,68.9L13.2,73.5C16,74 17.5,79.4 18.6,79.2L19.9,78.9L25.1,75.7C24.4,73.1 22.7,70.7 20.4,68.9L20.4,68.9Z',
  ],
  [
    '#50e740',
    'M7.7,75.4C7.9,75.2 8.1,75.1 8.2,74.9C8.7,74 8,72.7 7.7,71.6C7.3,70.2 7.2,68.7 6.8,67.4C6.3,65.9 5.2,66.1 4.4,66.8C3.4,67.5 2.4,68 1.5,68.7C0.6,69.3 -0.1,69.8 0,71.1C0.1,72.3 0.7,73.4 1.1,74.4C1.9,76.4 2.2,79 4.4,77.9C5.6,77.3 6.6,76.2 7.7,75.4Z',
  ],
];

/** The blob in its sash, its box's top left at (`x`, `y`), facing right. */
function blob(x: number, y: number, scale: number): string {
  const [body, ...rest] = BLOB.map(
    ([fill, d]) => `<path fill="${fill}" d="${d}"/>`,
  );
  const mirrored = (parts: string) =>
    `<g transform="translate(128 0) scale(-1 1)">${parts}</g>`;
  return (
    `<g transform="translate(${x} ${y}) scale(${scale})">` +
    `<clipPath id="b"><path transform="translate(128 0) scale(-1 1)" d="${BLOB[0][1]}"/></clipPath>` +
    mirrored(body) +
    // Under the horn, which the blob holds in front of it.
    '<g clip-path="url(#b)">' +
    sash({
      from: [0, 60],
      by: [26, 106],
      to: [122, 105],
      width: 26,
      size: 16.5,
      words: [0.17, 0.64],
    }) +
    '</g>' +
    mirrored(rest.join('')) +
    rosette(107, 102, 9) +
    '</g>'
  );
}

/** The user's join day: a partying blob in its sash, and a birthday cake. */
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
    [850, 60],
    [866, 55],
    [879, 64],
    [893, 56],
    [909, 62],
    [830, 90],
    [840, 102],
    [854, 89],
    [866, 101],
    [880, 91],
    [893, 102],
    [906, 90],
    [919, 101],
    [930, 89],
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
    blob(740, 40, 0.62) +
    '<g transform="translate(92 11.6) scale(.9)">' +
    `<ellipse cx="880" cy="111" rx="72" ry="5" fill="${dark ? '#8f86a0' : '#c9bfcf'}"/>` +
    candles +
    `<clipPath id="k"><path d="${body}"/></clipPath>` +
    `<path d="${body}" fill="${cream}"/>` +
    '<g clip-path="url(#k)">' +
    `<path d="${icing(842, 918, 40, 7, 6)}" fill="${pink}"/>` +
    `<path d="${icing(822, 938, 72, 11, 6)}" fill="${pink}"/>` +
    sprinkles +
    '</g>' +
    `<path d="${body}" fill="none" stroke="${line}" stroke-width="1.5"/>` +
    '</g>'
  );
}

/**
 * The mouth of Blobmoji's `svg/emoji_u1f604.svg`, its numbers rounded; the
 * faces below are drawn after that one and `emoji_u1f62e.svg`.
 */
const LAUGH =
  'M96.5 68.3c-3.1-2.1-7-.7-10.4 0-9.6 2-18 2-22.1 2s-12.5 0-22-2c-3.5-.7-7.4' +
  '-2.1-10.5 0-3.9 2.6-1 12.1 5.2 18.5 3.7 3.9 12.6 11.4 27.3 11.4s23.6-7.5 2' +
  '7.3-11.4c6.2-6.4 9.1-15.9 5.2-18.5z';

/** The blob staring up at the box, or laughing at it: turned to its right. */
function guestBlob(guest: SiteDayGuest): string {
  const eye = (x: number, y: number) =>
    `<g transform="translate(${x} ${y}) rotate(-8)"><ellipse rx="9" ry="11" fill="#2f2f2f"/><ellipse cx="3.2" cy="-4.2" rx="3" ry="3.8" fill="#fff"/></g>`;
  const shut = (x: number, y: number, w: number, lean: number) =>
    `<path d="M${-w} 5Q0 -11.8 ${w} 5" transform="translate(${x} ${y}) rotate(${lean})" fill="none" stroke="#2f2f2f" stroke-width="5.4" stroke-linecap="round"/>`;
  const blush = (x: number, y: number, rx: number) =>
    `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="15" fill="url(#w)"/>`;
  const face =
    guest === 'woah'
      ? eye(55, 50) +
        eye(98, 42) +
        '<ellipse rx="12.5" ry="10" transform="translate(82 71) rotate(-12)" fill="#ed6c30"/>'
      : '<radialGradient id="w"><stop offset="0" stop-color="#f79329"/><stop offset="1" stop-color="#f79329" stop-opacity="0"/></radialGradient>' +
        `<clipPath id="h"><path d="${BLOB[0][1]}"/></clipPath>` +
        `<g clip-path="url(#h)">${blush(38, 69, 16)}${blush(116, 62, 11)}</g>` +
        shut(54, 47, 11.5, -7) +
        shut(97, 42, 9.5, -4) +
        `<path d="${LAUGH}" transform="translate(79 77) rotate(-6) scale(.82 .92) translate(-64 -83)" fill="#ed6c30"/>`;
  return (
    '<g transform="translate(748 40) scale(.6) rotate(5 64 117)">' +
    `<path d="${BLOB[0][1]}" fill="${BLOB[0][0]}"/>${face}</g>`
  );
}

/** Danbooru's birthday: the box of its logo in the same sash, and a blob. */
export function boxBand(mode: Mode, guest: SiteDayGuest): string {
  const halo = mode === 'dark' ? 0.95 : 1;
  const ring = (a: number, b: number, fill: string) =>
    `<ellipse rx="${a}" ry="${b}" fill="${fill}" transform="translate(250 250) rotate(-45)"/>`;
  const fade = (id: string, color: string) =>
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="-171" x2="0" y2="171"><stop offset=".25" stop-color="${color}"/><stop offset=".85" stop-color="${color}" stop-opacity="0"/></linearGradient>`;
  return (
    // The logo is 500 px wide, drawn at about the size of the cake.
    `<g transform="translate(827 14) scale(.21)" opacity="${halo}">` +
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
      width: 74,
      size: 43,
      words: [0.24, 0.74],
    }) +
    '</g>' +
    rosette(300, 370, 25) +
    '</g>' +
    guestBlob(guest)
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
