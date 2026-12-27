/** The main character of a user without a signature one. */
import {describe, expect, it} from 'vitest';
import {
  findMainCharacter,
  MAIN_MIN_UPLOADS,
} from '../../../src/core/main-character';

const asked: string[][] = [];
const topLevel =
  (...forms: string[]) =>
  async (names: string[]) => {
    asked.push(names);
    return new Map(names.map(n => [n, !forms.includes(n)]));
  };

describe('findMainCharacter', () => {
  it('needs enough uploads and a large enough part of them', async () => {
    const find = (uploads: number, base: number) =>
      findMainCharacter([{name: 'miku', uploads}], base, topLevel());
    expect(await find(MAIN_MIN_UPLOADS, 600)).toEqual({
      name: 'miku',
      uploads: MAIN_MIN_UPLOADS,
    });
    expect(await find(MAIN_MIN_UPLOADS - 1, 100)).toBeNull();
    expect(await find(149, 1000)).toBeNull();
    expect(await find(150, 1000)).not.toBeNull();
  });

  it('asks nothing when no character meets the conditions', async () => {
    asked.length = 0;
    await findMainCharacter([{name: 'a', uploads: 20}], 100, topLevel());
    expect(asked).toEqual([]);
  });

  it('takes the most uploaded, a form left out for its character', async () => {
    const characters = [
      {name: 'b', uploads: 180},
      {name: 'a_(swimsuit)', uploads: 200},
      {name: 'a', uploads: 200},
    ];
    const main = await findMainCharacter(
      characters,
      600,
      topLevel('a_(swimsuit)'),
    );
    expect(main).toEqual({name: 'a', uploads: 200});
  });
});
