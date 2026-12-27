import {describe, expect, it} from 'vitest';
import {
  compareUploaders,
  countPosts,
  notDrawnSource,
  parseNotDrawn,
  percentiles,
  type Tally,
  twoFigures,
} from '../../scripts/collector/type-sample';
import {createSignatureScan} from '../../src/core/signature-tags';
import {
  buildUploaderType,
  uploaderTypeSample,
} from '../../src/core/uploader-type';
import type {PostRecord} from '../../src/types';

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
      uploaderTypeSample(rows, true, 0),
      sizes,
    )!;

    expect(compared.uploads).toEqual([245]);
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

  it('keeps an upload count to two figures', () => {
    expect([204, 12_892, 58_400].map(twoFigures)).toEqual([
      200, 13_000, 58_000,
    ]);
  });
});

describe('the list of uploaders not drawn', () => {
  it('reads a user id a line, with notes and empty lines', () => {
    expect([
      ...parseNotDrawn('# asked by DMail\n123\n\n  456  # 2026-12-25\r\n123\n'),
    ]).toEqual([123, 456]);
    // A list of nobody: a note alone.
    expect(parseNotDrawn('# nobody yet\n').size).toBe(0);
  });

  it('refuses anything that is not the list', () => {
    // An error page or a login form must not pass for a list of nobody.
    for (const text of [
      '<!DOCTYPE html>',
      '404: Not Found',
      '12a',
      '0',
      '-5',
      '1,2',
    ]) {
      expect(() => parseNotDrawn(text)).toThrow(/line 1 is no user id/);
    }
    expect(() => parseNotDrawn('7\nsomebody\n')).toThrow(/line 2/);
  });

  it('refuses an empty answer, which is no list of nobody', () => {
    for (const text of ['', '\n', '  \r\n\t']) {
      expect(() => parseNotDrawn(text)).toThrow(/is empty/);
    }
  });

  it('reads where the list is kept', () => {
    expect(notDrawnSource('none')).toEqual({kind: 'none'});
    expect(notDrawnSource(' lists/not-drawn.txt ')).toEqual({
      kind: 'file',
      path: 'lists/not-drawn.txt',
    });
    expect(notDrawnSource('C:\\lists\\not-drawn.txt').kind).toBe('file');
    // A space pasted before the address, and capitals in the scheme.
    expect(notDrawnSource('  HTTPS://host.example/a/b/raw/list.txt\n')).toEqual(
      {kind: 'url', url: 'HTTPS://host.example/a/b/raw/list.txt'},
    );
    for (const none of [undefined, '', '   ']) {
      expect(() => notDrawnSource(none)).toThrow(/is required/);
    }
  });

  it('never repeats the address it refuses', () => {
    const revision = 'a'.repeat(40);
    for (const address of [
      'http://host.example/SECRET/raw/list.txt',
      'ftp://host.example/SECRET',
      `https://host.example/SECRET/raw/${revision}/list.txt`,
      `https://host.example/SECRET/raw/${revision}`,
    ]) {
      let message = '';
      try {
        notDrawnSource(address);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).not.toBe('');
      expect(message).not.toContain('SECRET');
      expect(message).not.toContain('host.example');
    }
    // The address without a revision is the one to give.
    expect(
      notDrawnSource('https://host.example/SECRET/raw/list.txt').kind,
    ).toBe('url');
  });
});
