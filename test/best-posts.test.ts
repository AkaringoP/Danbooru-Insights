/** The posts that picture the pies' slices, and the split tag strings. */
import {describe, expect, it} from 'vitest';
import {bestPostFor, createBestPostPicker} from '../src/core/best-posts';
import {TAG_FLAG_NAMES} from '../src/core/post-tag-flags';
import {tagsOf} from '../src/core/tag-string';
import type {PostRecord} from '../src/types';

const flag = (name: (typeof TAG_FLAG_NAMES)[number]) =>
  TAG_FLAG_NAMES.indexOf(name);

const row = (id: number, score: number, more: Partial<PostRecord> = {}) =>
  ({
    id,
    score,
    rating: 'g',
    chr: 'reimu marisa',
    cpy: 'touhou',
    art: 'zun',
    ...more,
  }) as PostRecord;

function pick(rows: PostRecord[]) {
  const picker = createBestPostPicker();
  rows.forEach(picker.add);
  return picker.result();
}

describe('createBestPostPicker', () => {
  it('keeps the best scored post of each tag, the newer on a tie', () => {
    const best = pick([row(1, 5), row(2, 9, {chr: 'reimu'}), row(3, 5)]);
    expect(bestPostFor(best.characters, 'reimu')).toBe(2);
    expect(bestPostFor(best.characters, 'marisa')).toBe(3);
    expect(bestPostFor(best.copyrights, 'touhou')).toBe(2);
    expect(bestPostFor(best.artists, 'zun')).toBe(2);
    expect(bestPostFor(best.artists, 'nobody')).toBeNull();
  });

  it('pictures a character with the fewest others, whatever the score', () => {
    const best = pick([
      row(1, 69, {chr: 'kotone misuzu temari'}),
      row(2, 40, {chr: 'kotone'}),
      row(3, 50, {chr: 'kotone'}),
      // Every post of rover carries a second tag of theirs.
      row(4, 90, {chr: 'rover male_rover zani'}),
      row(5, 30, {chr: 'rover female_rover'}),
    ]);
    expect(bestPostFor(best.characters, 'kotone')).toBe(3);
    expect(bestPostFor(best.characters, 'rover')).toBe(5);
    // The best scored for the other kinds.
    expect(bestPostFor(best.copyrights, 'touhou')).toBe(4);
  });

  it("picks among the search's posts: rating:g, whatever the status", () => {
    const best = pick([
      row(1, 1),
      row(2, 50, {rating: 's'}),
      row(3, 40, {is_deleted: true}),
      // Danbooru gives no picture of a banned post.
      row(4, 50, {is_banned: true}),
      row(5, 30, {pend: true}),
    ]);
    expect(bestPostFor(best.characters, 'reimu')).toBe(3);
  });

  it('answers a slice of several tags with the best of them all', () => {
    const best = pick([
      row(1, 3, {tf: [flag('bald')]}),
      row(2, 8, {tf: [flag('bald_female')]}),
      row(3, 9, {tf: [flag('long_hair')]}),
    ]);
    expect(bestPostFor(best.flags, '~bald ~bald_female')).toBe(2);
    expect(bestPostFor(best.flags, 'long_hair')).toBe(3);
  });
});

describe('tagsOf', () => {
  it('gives each tag once, whatever the spaces', () => {
    expect(tagsOf(' a  b\ta ')).toEqual(['a', 'b']);
    expect(tagsOf('')).toEqual([]);
    expect(tagsOf(undefined)).toEqual([]);
  });

  it('stays right past the strings it keeps', () => {
    for (let i = 0; i < 5000; i++) tagsOf(`t${i} x`);
    expect(tagsOf('t1 x')).toEqual(['t1', 'x']);
    expect(tagsOf('t4999 x')).toEqual(['t4999', 'x']);
  });
});
