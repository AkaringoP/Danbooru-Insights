import {afterEach, describe, it, expect, vi} from 'vitest';
import {
  buildSearchQuery,
  pictureUrl,
} from '../../../src/apps/user-widgets/pie-helpers';
import type {PieDetails} from '../../../src/apps/user-analytics-data';

const USER = 'akaringo';

describe('buildSearchQuery: rating', () => {
  it.each(['g', 's', 'q', 'e'] as const)('returns user:NAME rating:%s', r => {
    const details: PieDetails = {kind: 'rating', rating: r, count: 1};
    expect(buildSearchQuery(details, 'X', USER, 'rating')).toBe(
      `user:akaringo rating:${r}`,
    );
  });

  it('returns null when rating is empty', () => {
    const details: PieDetails = {kind: 'rating', rating: '', count: 1};
    expect(buildSearchQuery(details, 'X', USER, 'rating')).toBeNull();
  });
});

describe('buildSearchQuery: status', () => {
  it('returns user:NAME status:active', () => {
    const details: PieDetails = {kind: 'status', name: 'active', count: 5};
    expect(buildSearchQuery(details, 'Active', USER, 'status')).toBe(
      'user:akaringo status:active',
    );
  });

  it('returns null when status name is empty', () => {
    const details: PieDetails = {kind: 'status', name: '', count: 5};
    expect(buildSearchQuery(details, 'X', USER, 'status')).toBeNull();
  });
});

describe('buildSearchQuery: tag (default)', () => {
  it('uses tagName when present', () => {
    const details: PieDetails = {
      kind: 'tag',
      tagName: 'one_piece',
      count: 50,
    };
    expect(buildSearchQuery(details, 'One Piece', USER, 'copyright')).toBe(
      'user:akaringo one_piece',
    );
  });

  it('prefers originalTag over tagName when both set', () => {
    const details: PieDetails = {
      kind: 'tag',
      originalTag: 'a OR b',
      tagName: 'a',
      count: 1,
    };
    expect(buildSearchQuery(details, 'A', USER, 'gender')).toBe(
      'user:akaringo a OR b',
    );
  });

  it('expands untagged_commentary sentinel', () => {
    const details: PieDetails = {
      kind: 'tag',
      tagName: 'untagged_commentary',
      count: 1,
    };
    expect(buildSearchQuery(details, 'X', USER, 'commentary')).toBe(
      'user:akaringo has:commentary -commentary -commentary_request',
    );
  });

  it('expands untagged_translation sentinel', () => {
    const details: PieDetails = {
      kind: 'tag',
      tagName: 'untagged_translation',
      count: 1,
    };
    expect(buildSearchQuery(details, 'X', USER, 'translation')).toBe(
      'user:akaringo *_text -english_text -translation_request -translated',
    );
  });

  it('falls back to normalized label when tagName missing', () => {
    const details: PieDetails = {kind: 'tag', count: 1};
    expect(buildSearchQuery(details, 'Long Hair', USER, 'hair_length')).toBe(
      'user:akaringo long_hair',
    );
  });

  it('returns null when no tag and label empty', () => {
    const details: PieDetails = {kind: 'tag', count: 0};
    expect(buildSearchQuery(details, '', USER, 'character')).toBeNull();
  });
});

describe('buildSearchQuery: Others', () => {
  const others = (otherThan?: string[]): PieDetails => ({
    kind: 'tag',
    tagName: '',
    isOther: true,
    count: 7,
    otherThan,
  });
  const as = (level: string) =>
    vi.stubGlobal('document', {body: {dataset: {currentUserLevel: level}}});
  afterEach(() => vi.unstubAllGlobals());

  it('leaves out every tag drawn, for a viewer without a limit', () => {
    as('30');
    const details = others(['touhou', 'fate_(series)', 'original']);
    expect(buildSearchQuery(details, 'Others', USER, 'copyright')).toBe(
      'user:akaringo -touhou -fate_(series) -original',
    );
  });

  it("is no search over the viewer's tag limit", () => {
    const details = others(['touhou', 'fate_(series)', 'original']);
    for (const level of ['0', '20']) {
      as(level);
      expect(buildSearchQuery(details, 'Others', USER, 'copyright')).toBeNull();
    }
  });

  it('never searches a tag called "others"', () => {
    as('30');
    for (const tab of ['artist', 'fav_copyright', 'source']) {
      expect(buildSearchQuery(others(), 'Others', USER, tab)).toBeNull();
    }
  });
});

describe('buildSearchQuery: fav_copyright (special prefix)', () => {
  it('uses ordfav: prefix instead of user:', () => {
    const details: PieDetails = {
      kind: 'tag',
      tagName: 'naruto',
      count: 100,
    };
    expect(buildSearchQuery(details, 'Naruto', USER, 'fav_copyright')).toBe(
      'ordfav:akaringo naruto',
    );
  });

  it('falls back to raw label (not normalized) for fav_copyright', () => {
    const details: PieDetails = {kind: 'tag', count: 1};
    expect(
      buildSearchQuery(details, 'Some Series', USER, 'fav_copyright'),
    ).toBe('ordfav:akaringo Some Series');
  });
});

describe('buildSearchQuery: guards', () => {
  it('returns null when targetName is empty', () => {
    const details: PieDetails = {kind: 'rating', rating: 'g', count: 1};
    expect(buildSearchQuery(details, 'General', '', 'rating')).toBeNull();
  });
});

describe('pictureUrl', () => {
  afterEach(() => vi.unstubAllGlobals());

  const viewer = (level: number) =>
    vi.stubGlobal('document', {
      body: {dataset: {currentUserLevel: String(level)}},
    });
  const sensei: PieDetails = {
    kind: 'tag',
    tagName: 'sensei_(blue_archive)',
    count: 9,
    thumb: 'https://cdn.donmai.us/180x180/3.jpg',
    thumbPost: 3,
    thumbTerms: 'chartags:2 solo',
  };
  const read = (details: PieDetails, tab = 'character') => {
    const url = pictureUrl(details, 'X', USER, tab);
    const [path, query] = (url ?? '').split('?');
    return [path, new URLSearchParams(query).get('q')];
  };

  it('opens the post with the search that finds it', () => {
    viewer(32);
    expect(read(sensei)).toEqual([
      '/posts/3',
      'user:akaringo sensei_(blue_archive) chartags:2 solo order:score rating:g',
    ]);
  });

  it("keeps to the viewer's tag limit", () => {
    viewer(20);
    expect(read(sensei)[1]).toBe(
      'user:akaringo sensei_(blue_archive) order:score rating:g',
    );
    viewer(0);
    expect(read(sensei)[1]).toBe(
      'user:akaringo sensei_(blue_archive) rating:g',
    );
  });

  it('orders favourites by score, as their picture was picked', () => {
    viewer(32);
    const touhou = {...sensei, tagName: 'touhou', thumbTerms: undefined};
    expect(read(touhou, 'fav_copyright')[1]).toBe(
      'fav:akaringo touhou order:score rating:g',
    );
  });

  it('is null without a post or a picture', () => {
    viewer(32);
    expect(
      pictureUrl({...sensei, thumbPost: undefined}, 'X', USER, 'character'),
    ).toBeNull();
    expect(
      pictureUrl({...sensei, thumb: null}, 'X', USER, 'character'),
    ).toBeNull();
  });
});
