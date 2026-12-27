// @vitest-environment jsdom
/**
 * The signature character of a user not synced (`core/remote-signature.ts`):
 * found from one `/related_tag.json`, counted only where that is a sample.
 */
import {afterEach, describe, expect, it} from 'vitest';
import {
  LEADS_COUNTED,
  RELATED_SAMPLE,
  remoteCharacters,
  remotePictures,
  type RemoteSignatureRequests,
} from '../../../src/core/remote-signature';

type Character = [name: string, uploads: number, posts: number];

function setUp(
  uploads: number,
  characters: Character[],
  over: Partial<RemoteSignatureRequests> = {},
) {
  const counted: string[] = [];
  const urls: string[] = [];
  const requests: RemoteSignatureRequests = {
    fetchJson: async url => {
      urls.push(decodeURIComponent(url).replace(/\+/g, ' '));
      return {
        post_count: uploads,
        related_tags: characters.map(([name, own, posts]) => ({
          tag: {name, post_count: posts},
          frequency: own / uploads,
        })),
      };
    },
    count: async tags => {
      counted.push(tags);
      return 0;
    },
    topLevel: async names => new Map(names.map(n => [n, true])),
    formsOf: async () => undefined,
    ...over,
  };
  return {requests, counted, urls};
}

afterEach(() => {
  document.body.removeAttribute('data-current-user-level');
});

describe('remoteCharacters', () => {
  it('finds both characters in one request, up to the sample size', async () => {
    const {requests, urls, counted} = setUp(2989, [
      ['elysia', 300, 9000],
      ['sara', 101, 168],
    ]);
    const found = await remoteCharacters('u', 2989, requests);
    expect(found).toMatchObject({
      most: 'elysia',
      signature: {name: 'sara', uploads: 101, posts: 168, characters: 1},
      partial: false,
    });
    expect(urls).toEqual([expect.stringContaining('query]=user:u&')]);
    expect(counted).toEqual([]);
  });

  it('has no signature character when none meets the conditions', async () => {
    const {requests} = setUp(2000, [
      ['many', 300, 9000],
      ['few', 49, 49],
      // 99 uploads, under half of its posts.
      ['near', 99, 300],
    ]);
    const found = await remoteCharacters('u', 2000, requests);
    expect(found).toEqual({
      most: 'many',
      signature: null,
      // 15% of the uploads: their main character all the same.
      main: {name: 'many', uploads: 300, estimated: false},
      partial: false,
    });
  });

  it('takes a large character at less than 10% of its posts', async () => {
    // 30,000 posts take 4%: 1,900 uploads are 6.3% of them.
    const {requests} = setUp(4000, [['miku', 1900, 30_000]]);
    const found = await remoteCharacters('u', 4000, requests);
    expect(found.signature).toMatchObject({
      name: 'miku',
      uploads: 1900,
      characters: 1,
    });
    expect(found.main).toBeNull();
  });

  it('has a main character only without a signature one', async () => {
    const both = setUp(2000, [
      ['miku', 600, 150_000],
      ['sara', 101, 168],
    ]);
    const found = await remoteCharacters('u', 2000, both.requests);
    expect(found.signature?.name).toBe('sara');
    expect(found.main).toBeNull();

    // Over the sample size it is an estimate, and no count is sent for it.
    // 2% of its 150,000 posts, which take 3.1%: no signature character.
    const large = setUp(20_000, [['miku', 3000, 150_000]]);
    expect((await remoteCharacters('u', 20_000, large.requests)).main).toEqual({
      name: 'miku',
      uploads: 3000,
      estimated: true,
    });
    expect(large.counted).toEqual([]);
  });

  it('leaves out a costume, whose posts its character has too', async () => {
    const {requests} = setUp(
      2000,
      [
        ['a_(swimsuit)', 200, 200],
        ['a', 210, 400],
      ],
      {
        topLevel: async () =>
          new Map([
            ['a_(swimsuit)', false],
            ['a', true],
          ]),
      },
    );
    const found = await remoteCharacters('u', 2000, requests);
    expect(found.signature?.name).toBe('a');
  });

  it('counts the likely ones when the list is a sample', async () => {
    const exact: Record<string, number> = {'user:u a': 90, 'user:u b': 130};
    const {requests} = setUp(
      RELATED_SAMPLE * 9,
      [
        ['huge', 5000, 900_000],
        ['a', 180, 900],
        // Estimated under 100 uploads, and counted above.
        ['b', 80, 400],
      ],
      {count: async tags => exact[tags]},
    );
    const found = await remoteCharacters('u', 45_000, requests);
    expect(found.signature).toMatchObject({name: 'b', uploads: 130});
    expect(found.partial).toBe(false);
  });

  it(`counts ${LEADS_COUNTED} at most, and says when one was lost`, async () => {
    const asked: string[] = [];
    const {requests} = setUp(
      RELATED_SAMPLE * 2,
      Array.from({length: 9}, (_, i): Character => [`c${i}`, 200 + i, 400]),
      {
        count: async tags => {
          asked.push(tags);
          if (tags === 'user:u c8') throw new Error('HTTP 500');
          return 200;
        },
      },
    );
    const found = await remoteCharacters('u', 10_000, requests);
    expect(asked).toHaveLength(LEADS_COUNTED);
    expect(asked[0]).toBe('user:u c8');
    expect(found.partial).toBe(true);
  });

  it('answers nothing for a search Danbooru could not count', async () => {
    const {requests} = setUp(1, [], {
      fetchJson: async () => ({post_count: null, related_tags: []}),
    });
    const found = await remoteCharacters('u', 90_000, requests);
    expect(found).toEqual({
      most: null,
      signature: null,
      main: null,
      partial: false,
    });
  });
});

describe('remotePictures', () => {
  const post = (id: number, score: number, characters: string) => ({
    id,
    score,
    tag_string_character: characters,
    tag_string_copyright: 'work',
  });
  const posts = [
    post(1, 90, 'sara somebody_else'),
    post(2, 40, 'sara'),
    post(3, 60, 'sara'),
    post(4, 99, 'sara sara_(swimsuit)'),
  ];

  it('are of the character alone, the fewest tags and best score first', async () => {
    document.body.setAttribute('data-current-user-level', '20');
    const urls: string[] = [];
    const {requests} = setUp(1, [], {
      fetchJson: async url => {
        urls.push(decodeURIComponent(url).replace(/\+/g, ' '));
        return posts;
      },
    });
    expect(await remotePictures('u', 'sara', requests)).toEqual([[3, 2, 4]]);
    expect(urls[0]).toContain('user:u sara rating:g status:active order:score');
  });

  it('are searched within the tag limit of a logged-out viewer', async () => {
    document.body.setAttribute('data-current-user-level', '0');
    const urls: string[] = [];
    const {requests} = setUp(1, [], {
      fetchJson: async url => {
        urls.push(decodeURIComponent(url));
        return posts;
      },
    });
    await remotePictures('u', 'sara', requests);
    expect(urls[0]).not.toContain('order:score');
  });
});
