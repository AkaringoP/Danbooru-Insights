import {describe, expect, it} from 'vitest';
import {
  compareUploaders,
  countPosts,
  type Measured,
  percentiles,
  pickDots,
  type Tally,
  twoFigures,
} from '../scripts/collector/type-sample';
import {createSignatureScan} from '../src/core/signature-tags';
import {buildUploaderType, uploaderTypeSample} from '../src/core/uploader-type';
import type {PostRecord} from '../src/types';

const known = {
  characters: new Set(['famous', 'famous_(coat)_(work)']),
  artists: new Set(['large']),
};
const posts = (n: number, chr: string, cpy: string, art: string, user = 7) =>
  Array.from({length: n}, () => ({
    uploaderId: user,
    characters: chr.split(' ').filter(Boolean),
    copyrights: cpy.split(' ').filter(Boolean),
    artists: art.split(' ').filter(Boolean),
  }));
const ACCOUNT = [
  ...posts(90, 'famous', 'work series', 'x'),
  ...posts(20, 'famous famous_(swimsuit)', 'work', 'x'),
  ...posts(10, 'rare famous', 'series', 'x'),
  ...posts(5, '', '', 'x'),
  ...posts(80, 'oc', 'original', 'large'),
  ...posts(30, '', 'original', 'small'),
  ...posts(10, '', 'original', 'banned_artist'),
];

describe('the archive counted for Uploader Type', () => {
  it('gives the measures the widget gives the same uploads', () => {
    const tally: Tally = new Map();
    countPosts(tally, ACCOUNT, known);
    const compared = compareUploaders(tally, 200);

    const scan = createSignatureScan();
    ACCOUNT.forEach((post, i) =>
      scan.add({
        id: i + 1,
        created_at: '2026-05-01T10:00:00.000-04:00',
        score: 0,
        rating: 'g',
        chr: post.characters.join(' '),
        cpy: post.copyrights.join(' '),
        art: post.artists.join(' '),
      } as PostRecord),
    );
    const rows = scan.result();
    const sizes = new Map([
      ['famous', 5000],
      ['famous_(swimsuit)', 20],
      ['rare', 10],
      ['large', 900],
      ['small', 30],
    ]);
    const data = buildUploaderType(
      rows,
      uploaderTypeSample(rows, true),
      sizes,
    )!;

    expect(compared.uploads).toEqual([245]);
    expect(compared.originalShare[0]).toBeCloseTo(data.original.share);
    for (const plane of data.planes) {
      const [counted] = compared[plane.plane];
      expect(counted.focus).toBeCloseTo(plane.focus.share);
      expect(counted.rare).toBeCloseTo(plane.rare.share);
      expect(plane.rare.share).toBeGreaterThan(0);
    }
    expect(data.planes).toHaveLength(2);
  });

  it('adds the days up, and leaves out who uploads little', () => {
    const tally: Tally = new Map();
    for (let day = 0; day < 4; day++) {
      countPosts(tally, posts(60, 'famous', 'work', 'x', 1), known);
      countPosts(tally, posts(40, 'famous', 'work', 'x', 2), known);
      countPosts(tally, posts(20, '', 'original', 'large', 1), known);
    }
    const compared = compareUploaders(tally, 200);
    expect(compared.uploads).toEqual([320]);
    expect(compared.works.map(user => user.id)).toEqual([1]);
    // 80 original works are too few for that plane.
    expect(compared.original).toEqual([]);
  });

  it('takes 101 percentiles', () => {
    const values = Array.from({length: 501}, (_, i) => 500 - i);
    const p = percentiles(values);
    expect(p).toHaveLength(101);
    expect([p[0], p[50], p[100]]).toEqual([0, 250, 500]);
  });

  it('draws dots from each quarter in proportion, always the same', () => {
    const all: Measured[] = Array.from({length: 900}, (_, i) => ({
      id: i,
      uploads: 200 + ((i * 37) % 900),
      focus: ((i * 7) % 900) / 900,
      rare: ((i * 11) % 900) / 900,
    }));
    const dots = pickDots(all, 120, 0.5);
    expect(new Set(dots.map(d => d.id)).size).toBe(120);
    expect(dots).toEqual(pickDots([...all].reverse(), 120, 0.5));
    const part = (list: Measured[]) =>
      list.filter(d => d.focus > 0.5 && d.rare > 0.5).length / list.length;
    expect(part(dots)).toBeCloseTo(part(all), 1);
    expect(pickDots(all.slice(0, 50), 120, 0.5)).toHaveLength(50);
  });

  it('keeps an upload count to two figures', () => {
    expect([204, 12_892, 58_400].map(twoFigures)).toEqual([
      200, 13_000, 58_000,
    ]);
  });
});
