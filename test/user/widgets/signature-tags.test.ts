import {describe, expect, it} from 'vitest';
import {
  buildSignatureKind,
  createSignatureScan,
  leadTag,
  pickSignaturePictures,
  shareNeeded,
  signatureShare,
  mapCandidates,
  signatureCandidates,
  signatureCounts,
  SIGNATURE_MAX_TAGS,
} from '../../../src/core/signature-tags';
import type {PostRecord} from '../../../src/types';

let nextId = 1;
function row(over: Partial<PostRecord> = {}): PostRecord {
  return {
    id: nextId++,
    uploader_id: 1,
    no: 0,
    created_at: '2024-05-01T10:00:00.000-04:00',
    score: 0,
    rating: 'g',
    tag_count_general: 20,
    ...over,
  } as PostRecord;
}

/** `n` rows with the same fields. */
function rowsOf(n: number, over: Partial<PostRecord>): PostRecord[] {
  return Array.from({length: n}, () => row(over));
}

function scan(rows: PostRecord[]) {
  const s = createSignatureScan();
  rows.forEach(r => s.add(r));
  return s.result();
}

const all = () => true;

describe('the scan', () => {
  it('counts the uploads of each tag by kind', () => {
    const rows = scan([
      row({chr: 'a b', cpy: 'w', art: 'x'}),
      row({chr: 'a', cpy: 'w v', art: 'x'}),
      row({chr: '', cpy: 'w', art: 'y'}),
    ]);
    expect([...signatureCounts(rows, 'character')]).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect(signatureCounts(rows, 'copyright').get('w')).toBe(3);
    expect(signatureCounts(rows, 'copyright').get('v')).toBe(1);
    expect(signatureCounts(rows, 'artist').get('x')).toBe(2);
  });

  it('reads a row without the artist field as a row without artists', () => {
    const rows = scan([row({chr: 'a', cpy: 'w'}), row({chr: 'a', art: 'x'})]);
    expect(signatureCounts(rows, 'character').get('a')).toBe(2);
    expect([...signatureCounts(rows, 'artist')]).toEqual([['x', 1]]);
  });

  it('leaves out the artist tags that name no artist', () => {
    const rows = scan([
      row({art: 'banned_artist x'}),
      row({art: 'unknown_artist'}),
    ]);
    expect([...signatureCounts(rows, 'artist').keys()]).toEqual(['x']);
  });

  it('keeps the day of the first upload of a tag, whatever the order', () => {
    const rows = scan([
      row({chr: 'a', created_at: '2024-05-01T10:00:00.000-04:00'}),
      row({chr: 'a', created_at: '2022-01-09T23:00:00.000-05:00'}),
      row({chr: 'a', created_at: '2023-03-03T01:00:00.000-05:00'}),
    ]);
    const data = buildSignatureKind('character', rows, new Map(), all);
    expect(data.others).toEqual([]);
    expect(rows.first[rows.names.indexOf('a')].slice(0, 10)).toBe('2022-01-09');
  });
});

describe('the tags whose post counts are asked', () => {
  it('are those with 20 uploads or more, the most uploaded first', () => {
    const counts = new Map([
      ['few', 19],
      ['some', 20],
      ['many', 300],
    ]);
    expect(signatureCandidates(counts)).toEqual(['many', 'some']);
  });

  it('are filled up to ten for the map, from 5 uploads', () => {
    const counts = new Map([
      ['many', 300],
      ['four', 4],
      ...Array.from({length: 12}, (_, i): [string, number] => [
        `t${i}`,
        19 - i,
      ]),
    ]);
    const names = mapCandidates(counts);
    expect(names).toHaveLength(10);
    expect(names.slice(0, 3)).toEqual(['many', 't0', 't1']);
    expect(
      mapCandidates(
        new Map([
          ['five', 5],
          ['four', 4],
        ]),
      ),
    ).toEqual(['five']);
    // Ten with 20 uploads and more need no filling.
    const enough = new Map(
      Array.from({length: 12}, (_, i): [string, number] => [`t${i}`, 11 + i]),
    );
    enough.set('a', 40).set('b', 40);
    for (let i = 0; i < 9; i++) enough.set(`u${i}`, 30);
    expect(mapCandidates(enough)).toEqual(signatureCandidates(enough));
  });

  it('are capped', () => {
    const counts = new Map(
      Array.from({length: SIGNATURE_MAX_TAGS + 30}, (_, i) => [
        `t${i}`,
        20 + i,
      ]),
    );
    const names = signatureCandidates(counts);
    expect(names).toHaveLength(SIGNATURE_MAX_TAGS);
    expect(names[0]).toBe(`t${SIGNATURE_MAX_TAGS + 29}`);
  });
});

describe('the two lists', () => {
  // Uploads / posts on Danbooru.
  const rows = scan([
    ...rowsOf(100, {chr: 'sig_edge'}), // 100 / 1000 = 10%: signature
    ...rowsOf(99, {chr: 'short_of_100'}), // 99 / 400 = 25%: neither
    ...rowsOf(150, {chr: 'thin'}), // 150 / 2400 = 6%, of the 7% it takes: neither
    ...rowsOf(50, {chr: 'near_edge'}), // 50 / 100 = 50%: nearly all
    ...rowsOf(49, {chr: 'short_of_50'}), // 49 / 49: neither
    ...rowsOf(120, {chr: 'both'}), // 120 / 150 = 80%: signature
    ...rowsOf(60, {chr: 'costume_(swimsuit)'}), // 60 / 60, implies another
    ...rowsOf(30, {chr: 'unsized'}),
  ]);
  const sizes = new Map([
    ['sig_edge', 1000],
    ['short_of_100', 400],
    ['thin', 2400],
    ['near_edge', 100],
    ['short_of_50', 40],
    ['both', 150],
    ['costume_(swimsuit)', 60],
  ]);
  const data = buildSignatureKind(
    'character',
    rows,
    sizes,
    tag => tag !== 'costume_(swimsuit)',
  );

  it('take a tag at exactly the conditions', () => {
    expect(data.signature.map(t => t.name)).toEqual(['both', 'sig_edge']);
    expect(data.nearlyAll.map(t => t.name)).toEqual(['near_edge']);
  });

  it('put a tag that meets both in the first', () => {
    expect(data.nearlyAll.some(t => t.name === 'both')).toBe(false);
  });

  it('are in the order of uploads × share, and the first tag leads', () => {
    expect(data.signature.map(t => t.uploads)).toEqual([120, 100]);
    expect(leadTag(data)?.name).toBe('both');

    // The most uploaded is a small part of its tag; the largest share is
    // of a small tag. Neither leads.
    const mixed = buildSignatureKind(
      'character',
      scan([
        ...rowsOf(400, {chr: 'most_uploaded'}), // 400 / 3200 = 12.5%: 50
        ...rowsOf(300, {chr: 'much_of_it'}), // 300 / 900 = 33%: 100
        ...rowsOf(110, {chr: 'largest_share'}), // 110 / 160 = 69%: 76
        ...rowsOf(90, {chr: 'near_more'}), // 90 / 180 = 50%: 45
        ...rowsOf(70, {chr: 'near_whole'}), // 70 / 70: 70
      ]),
      new Map([
        ['most_uploaded', 3200],
        ['much_of_it', 900],
        ['largest_share', 160],
        ['near_more', 180],
        ['near_whole', 70],
      ]),
      all,
    );
    expect(mixed.signature.map(t => t.name)).toEqual([
      'much_of_it',
      'largest_share',
      'most_uploaded',
    ]);
    expect(mixed.nearlyAll.map(t => t.name)).toEqual([
      'near_whole',
      'near_more',
    ]);
    expect(leadTag(mixed)?.name).toBe('much_of_it');
  });

  it('leave the rest to the map, without a tag that implies another or has no post count', () => {
    expect(data.others.map(t => t.name).sort()).toEqual([
      'short_of_100',
      'short_of_50',
      'thin',
    ]);
  });

  it('leave out a tag Danbooru has emptied, which would read as 100%', () => {
    const rows = scan([
      ...rowsOf(150, {chr: 'old_name'}),
      ...rowsOf(150, {chr: 'miku'}),
    ]);
    const kind = buildSignatureKind(
      'character',
      rows,
      new Map([
        ['old_name', 0],
        ['miku', 300],
      ]),
      all,
    );
    expect(leadTag(kind)?.name).toBe('miku');
    expect(
      [...kind.signature, ...kind.nearlyAll, ...kind.others].map(t => t.name),
    ).toEqual(['miku']);
  });

  it('never give a share above 100%', () => {
    const t = data.others.find(o => o.name === 'short_of_50');
    expect(t).toMatchObject({uploads: 49, posts: 49, share: 1});
  });

  it('count the uploads with a listed tag once each', () => {
    expect(data.covered).toBe(100 + 50 + 120);
    const overlap = scan([
      ...rowsOf(100, {chr: 'a b'}),
      ...rowsOf(20, {chr: 'a'}),
      ...rowsOf(5, {chr: 'c'}),
    ]);
    const both = buildSignatureKind(
      'character',
      overlap,
      new Map([
        ['a', 200],
        ['b', 200],
      ]),
      all,
    );
    expect(both.signature.map(t => t.name)).toEqual(['a', 'b']);
    expect(both.covered).toBe(120);
  });

  it('name no closest tag while a list has one', () => {
    expect(data.closest).toBeNull();
  });
});

describe('without a tag in either list', () => {
  it('names the tag with most of the uploads it takes', () => {
    const rows = scan([
      ...rowsOf(40, {chr: 'small_whole'}), // 40 / 40, takes 50: 80%
      ...rowsOf(90, {chr: 'large_part'}), // 90 / 200, takes 100: 90%
      ...rowsOf(80, {chr: 'thin'}), // 80 / 8000, takes 420: 19%
    ]);
    const data = buildSignatureKind(
      'character',
      rows,
      new Map([
        ['small_whole', 40],
        ['large_part', 200],
        ['thin', 8000],
      ]),
      all,
    );
    expect(leadTag(data)).toBeNull();
    expect(data.closest?.name).toBe('large_part');
    expect(data.covered).toBe(0);
    expect(data.pictureIds).toEqual([]);
  });

  it('does not name a very large tag for its uploads alone', () => {
    const rows = scan([
      // The larger uploads × share, and 13,415 uploads to go to.
      ...rowsOf(3750, {cpy: 'huge_game'}),
      ...rowsOf(75, {cpy: 'small_group'}), // takes 101
    ]);
    const data = buildSignatureKind(
      'copyright',
      rows,
      new Map([
        ['huge_game', 495_700],
        ['small_group', 1024],
      ]),
      all,
    );
    expect(data.closest?.name).toBe('small_group');
  });

  it('has a main character: a large part of the uploads, the most uploaded', () => {
    const rows = scan([
      ...rowsOf(150, {chr: 'miku', cpy: 'vocaloid'}),
      ...rowsOf(120, {chr: 'teto', cpy: 'vocaloid'}),
      ...rowsOf(230, {chr: 'other', cpy: 'x'}),
      ...rowsOf(500, {chr: ''}),
    ]);
    const sizes = new Map([
      ['miku', 150_000],
      ['teto', 40_000],
      ['other', 90_000],
      ['vocaloid', 200_000],
    ]);
    const main = (denied: string) =>
      buildSignatureKind('character', rows, sizes, t => t !== denied).main;
    expect(main('')).toMatchObject({name: 'other', uploads: 230});
    // A form is left out; 12% of the uploads is not enough.
    expect(main('other')?.name).toBe('miku');
    // Characters alone have one, and none beside a signature character.
    expect(buildSignatureKind('copyright', rows, sizes, all).main).toBeNull();
    sizes.set('teto', 900);
    expect(main('')).toBeNull();
  });

  it('holds the next most uploaded tags, but beside a list', () => {
    const few = [
      ...rowsOf(12, {chr: 'next'}), // 12 / 12, takes 50
      ...rowsOf(6, {chr: 'last'}),
    ];
    const sizes = new Map([
      ['thin', 8000],
      ['next', 12],
      ['last', 300],
      ['sig', 200],
    ]);
    const names = (rows: PostRecord[]) => {
      const data = buildSignatureKind('character', scan(rows), sizes, all);
      return [data.others.map(t => t.name), data.closest?.name];
    };
    const thin = rowsOf(30, {chr: 'thin'});
    expect(names([...thin, ...few])).toEqual([
      ['thin', 'next', 'last'],
      'next',
    ]);
    expect(names(few)).toEqual([['next', 'last'], 'next']);
    expect(names([...thin, ...few, ...rowsOf(100, {chr: 'sig'})])).toEqual([
      ['thin'],
      undefined,
    ]);
  });

  it('has none to name when no tag has a post count', () => {
    const rows = scan(rowsOf(30, {chr: 'a'}));
    expect(
      buildSignatureKind('character', rows, new Map(), all).closest,
    ).toBeNull();
  });
});

describe("the lead tag's picture", () => {
  const home = {cpy: 'series series_2'};
  it('is of the character alone, its own work before a better scored crossover', () => {
    const posts = [
      row({id: 9001, chr: 'hero', ...home, score: 10}),
      row({
        id: 9002,
        chr: 'hero',
        cpy: 'series series_2 other_film',
        score: 90,
      }),
      row({id: 9003, chr: 'hero friend', ...home, score: 80}),
      row({id: 9004, chr: 'hero', ...home, score: 30}),
      ...rowsOf(6, {chr: 'hero', ...home, score: 1, rating: 's'}),
    ];
    expect(pickSignaturePictures(scan(posts), 'character', 'hero')).toEqual([
      [9004, 9001],
      [9002],
    ]);
  });

  it('counts a costume tag as the same character', () => {
    const posts = [
      row({id: 9101, chr: 'hero hero_(swimsuit)', ...home, score: 50}),
      row({id: 9102, chr: 'hero rival', ...home, score: 70}),
    ];
    expect(pickSignaturePictures(scan(posts), 'character', 'hero')[0]).toEqual([
      9101,
    ]);
  });

  it('counts a tag that implies the character as the same one', () => {
    // Every Rover post carries male_rover or female_rover.
    const posts = [
      row({id: 9501, chr: 'zani_(ww) male_rover_(ww) rover_(ww)', score: 113}),
      row({id: 9502, chr: 'female_rover_(ww) rover_(ww)', score: 99}),
      row({
        id: 9503,
        chr: 'male_rover_(spark)_(ww) male_rover_(ww) rover_(ww)',
        score: 100,
      }),
    ];
    const pick = (forms?: Set<string>) =>
      pickSignaturePictures(scan(posts), 'character', 'rover_(ww)', forms);
    // Two character tags before three, better scored as that one is.
    expect(pick(new Set(['male_rover_(ww)', 'female_rover_(ww)']))).toEqual([
      [9502, 9503],
    ]);
    // Not known to be Rover's: nobody else's picture instead.
    expect(pick()).toEqual([]);
  });

  it('offers the posts with fewer character tags first', () => {
    // `chartags:2` before `chartags:3`, whatever the scores.
    const posts = [
      row({
        id: 9601,
        chr: 'female_sensei_(ba) female_sensei_(ba)_(vivo) sensei_(ba)',
        score: 48,
      }),
      row({id: 9602, chr: 'doodle_sensei_(ba) sensei_(ba)', score: 22}),
      row({id: 9603, chr: 'sensei_(ba) sensei_(ba_the_animation)', score: 42}),
      row({id: 9604, chr: 'sensei_(ba) mob_(ba)', score: 92}),
    ];
    const forms = new Set([
      'female_sensei_(ba)',
      'doodle_sensei_(ba)',
      'sensei_(ba_the_animation)',
    ]);
    expect(
      pickSignaturePictures(scan(posts), 'character', 'sensei_(ba)', forms),
    ).toEqual([[9603, 9602, 9601]]);
  });

  it('takes no post that is not rating g or is banned', () => {
    const posts = [
      row({id: 9201, chr: 'hero', score: 99, rating: 'e'}),
      row({id: 9202, chr: 'hero', score: 98, is_banned: true}),
      row({id: 9203, chr: 'hero', score: 1}),
    ];
    expect(pickSignaturePictures(scan(posts), 'character', 'hero')).toEqual([
      [9203],
    ]);
  });

  it('is the best scored, then the newer, for a copyright or an artist', () => {
    const posts = [
      row({id: 9301, cpy: 'w', chr: 'a b', score: 5}),
      row({id: 9302, cpy: 'w', score: 7}),
      row({id: 9303, cpy: 'w', score: 7}),
      row({id: 9304, cpy: 'v', score: 50}),
    ];
    expect(pickSignaturePictures(scan(posts), 'copyright', 'w')).toEqual([
      [9303],
      [9302],
      [9301],
    ]);
  });
});

describe('the share a tag needs', () => {
  it('follows the lower of the two conditions', () => {
    expect(shareNeeded(49)).toBe(1); // 50 uploads do not fit
    expect(shareNeeded(50)).toBe(1); // 50 of 50
    expect(shareNeeded(80)).toBeCloseTo(50 / 80);
    expect(shareNeeded(100)).toBe(0.5);
    expect(shareNeeded(200)).toBe(0.5); // 100 of 200: both meet here
    expect(shareNeeded(400)).toBe(0.25); // 100 of 400
    expect(shareNeeded(1000)).toBe(0.1);
  });

  it('falls for a tag of more than 1,000 posts', () => {
    expect(signatureShare(500)).toBe(0.1);
    expect(signatureShare(1000)).toBe(0.1);
    expect(signatureShare(10_000)).toBeCloseTo(0.05);
    expect(signatureShare(100_000)).toBeCloseTo(0.1 / 3);
    expect(signatureShare(1_000_000)).toBeCloseTo(0.025);
    expect(shareNeeded(10_000)).toBeCloseTo(0.05);
    expect(shareNeeded(1_000_000)).toBeCloseTo(0.025);
  });

  it('still takes more uploads of a larger tag', () => {
    let last = 0;
    for (let posts = 1000; posts <= 10_000_000; posts *= 1.5) {
      const uploads = posts * shareNeeded(posts);
      expect(uploads).toBeGreaterThan(last);
      last = uploads;
    }
  });
});

describe('a large tag', () => {
  const kindOf = (kind: 'character' | 'copyright', sizes: [string, number][]) =>
    buildSignatureKind(
      kind,
      scan([
        ...rowsOf(520, {chr: 'held', cpy: 'held'}),
        ...rowsOf(480, {chr: 'short', cpy: 'original'}),
      ]),
      new Map(sizes),
      () => true,
    );

  it('is a signature one at less than 10% of its posts', () => {
    // 10,000 posts take 5%: 520 are over it, 480 under.
    const data = kindOf('character', [
      ['held', 10_000],
      ['short', 10_000],
    ]);
    expect(data.signature.map(t => t.name)).toEqual(['held']);
    expect(data.others.map(t => t.name)).toEqual(['short']);
  });

  it('lists original by the rule of every other copyright', () => {
    // 10,000 posts take 5%: 480 are under it, 520 over.
    const under = kindOf('copyright', [
      ['held', 10_000],
      ['original', 10_000],
    ]);
    expect(under.signature.map(t => t.name)).toEqual(['held']);
    expect(under.others.map(t => t.name)).toEqual(['original']);

    // 480 of 4,800 is 10%, over the 5.9% it takes; its uploads times its
    // share are more than the other's, so it leads.
    const over = kindOf('copyright', [
      ['held', 10_000],
      ['original', 4800],
    ]);
    expect(over.signature.map(t => t.name)).toEqual(['original', 'held']);
    expect(leadTag(over)?.name).toBe('original');
  });
});
