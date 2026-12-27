import {describe, expect, it} from 'vitest';

import {sameCharacter, shownPicture} from '../../../src/core/character-picture';

const reply = (
  id: number,
  rest: {
    score?: number;
    tags?: number;
    solo?: boolean;
    image?: boolean;
  } = {},
) => ({
  id,
  score: rest.score,
  tag_count_character: rest.tags,
  tag_string_general: rest.solo === false ? '1girl 1boy' : '1girl solo',
  preview_file_url: rest.image === false ? undefined : `p${id}.jpg`,
});

describe('sameCharacter', () => {
  it('takes a costume and a form for the character', () => {
    const isOwn = sameCharacter('rover_(ww)', new Set(['male_rover_(ww)']));
    expect(isOwn('rover_(ww)')).toBe(true);
    expect(isOwn('rover_(swimsuit)_(ww)')).toBe(true);
    expect(isOwn('male_rover_(spark)_(ww)')).toBe(true);
    expect(isOwn('zani_(ww)')).toBe(false);
  });
});

describe('shownPicture', () => {
  it('is the first solo post offered, else the first', () => {
    const posts = [reply(1, {solo: false}), reply(2), reply(3)];
    expect(shownPicture([[1, 2, 3]], posts)).toEqual({id: 2, url: 'p2.jpg'});
    const none = [reply(1, {solo: false}), reply(2, {solo: false})];
    expect(shownPicture([[1, 2]], none)?.id).toBe(1);
  });

  it('goes by the scores Danbooru has now, not the order offered', () => {
    // Offered by the scores of the sync, 2 then 1; a vote since turned them.
    const posts = [
      reply(1, {score: 46, tags: 1}),
      reply(2, {score: 45, tags: 1}),
    ];
    expect(shownPicture([[2, 1]], posts)?.id).toBe(1);
  });

  it('keeps fewer character tags before a better score', () => {
    const posts = [
      reply(1, {score: 48, tags: 3}),
      reply(2, {score: 22, tags: 2}),
      reply(3, {score: 42, tags: 2, solo: false}),
    ];
    expect(shownPicture([[3, 2, 1]], posts)?.id).toBe(2);
  });

  it('moves on to the next group only when a group has no image', () => {
    const posts = [reply(1, {image: false}), reply(2, {score: 1})];
    expect(shownPicture([[1], [2]], posts)?.id).toBe(2);
    expect(shownPicture([[1]], posts)).toBeNull();
  });
});
