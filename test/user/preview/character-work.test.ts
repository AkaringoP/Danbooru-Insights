/** The work a character is from, read from the copyrights on its uploads. */
import {describe, expect, it} from 'vitest';
import {findWork} from '../../../src/core/character-work';

/** The tags that imply another; every lookup is recorded. */
function implying(...parts: string[]) {
  const asked: string[][] = [];
  const topLevel = async (names: string[]) => {
    asked.push(names);
    return new Map(names.map(n => [n, !parts.includes(n)]));
  };
  return {asked, topLevel};
}

describe('findWork', () => {
  it('is the copyright on the uploads, whatever they cross over with', async () => {
    const {asked, topLevel} = implying('project_sekai');
    const work = await findWork(
      [
        {name: 'project_sekai', share: 0.2},
        {name: 'vocaloid', share: 1},
        {name: 'pokemon', share: 0.05},
      ],
      topLevel,
    );
    expect(work).toBe('vocaloid');
    // Nothing goes with it: no lookup.
    expect(asked).toEqual([]);
  });

  it('is the part of a series, not the series on the same uploads', async () => {
    const {asked, topLevel} = implying('honkai:_star_rail');
    const work = await findWork(
      [
        {name: 'honkai_(series)', share: 1},
        {name: 'honkai:_star_rail', share: 0.98},
        {name: 'genshin_impact', share: 0.01},
      ],
      topLevel,
    );
    expect(work).toBe('honkai:_star_rail');
    expect(asked).toEqual([['honkai_(series)', 'honkai:_star_rail']]);
  });

  it('is the series when no part of it is on nearly all of them', async () => {
    const {topLevel} = implying('fate/grand_order', 'fate/stay_night');
    const work = await findWork(
      [
        {name: 'fate_(series)', share: 1},
        {name: 'fate/grand_order', share: 0.68},
        {name: 'fate/stay_night', share: 0.3},
      ],
      topLevel,
    );
    expect(work).toBe('fate_(series)');
  });

  it('is unknown without a copyright on half of the uploads', async () => {
    const {topLevel} = implying();
    expect(await findWork([], topLevel)).toBeNull();
    const scattered = [{name: 'tomodachi_life', share: 0.39}];
    expect(await findWork(scattered, topLevel)).toBeNull();
  });
});
