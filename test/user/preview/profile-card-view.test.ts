// @vitest-environment jsdom
import {ordinal} from '../../../src/utils';
import {describe, expect, it} from 'vitest';
import type {ProfileCardData} from '../../../src/core/profile-card';
import {
  createProfileCard,
  percentText,
  type ProfileCardHeader,
} from '../../../src/ui/profile-card-view';
import {createSparkline, sparklinePoints} from '../../../src/ui/sparkline';

const HEADER: ProfileCardHeader = {
  name: 'some user',
  searchName: 'some_user',
  total: 9_600,
  nextMilestone: 10_000,
};

function data(over: Partial<ProfileCardData> = {}): ProfileCardData {
  return {
    character: 'hatsune_miku',
    copyright: 'vocaloid',
    background: {postId: 42, url: ''},
    trend: {
      state: 'ready',
      months: [
        {date: '2024-01-01', count: 3, cumulative: 3},
        {date: '2024-02-01', count: 9, cumulative: 12},
        {date: '2024-03-01', count: 1, cumulative: 13},
      ],
    },
    ratings: {g: 50, s: 30, q: 15, e: 5},
    copyrightUploads: {count: 31, estimated: false},
    base: 100,
    source: 'local',
    partial: false,
    ...over,
  };
}

describe('ordinal', () => {
  it('suffixes numbers as read', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(112)).toBe('112th');
    expect(ordinal(10_000)).toBe('10,000th');
    expect(ordinal(1_001)).toBe('1,001st');
  });
});

describe('percentText', () => {
  it('keeps one decimal under 10% only', () => {
    expect(percentText(5, 100)).toBe('5.0%');
    expect(percentText(81, 1000)).toBe('8.1%');
    expect(percentText(46, 100)).toBe('46%');
    expect(percentText(0, 100)).toBe('0%');
    expect(percentText(3, 0)).toBe('0%');
  });
});

describe('sparklinePoints', () => {
  it('spans the width and puts the largest value at the top', () => {
    const pts = sparklinePoints([0, 10, 5], 30);
    expect(pts.map(p => p[0])).toEqual([0, 500, 1000]);
    expect(pts[1][1]).toBe(1);
    expect(pts[0][1]).toBe(29);
    expect(pts[2][1]).toBe(15);
  });

  it('centres a single value and flattens all-zero series', () => {
    expect(sparklinePoints([4], 20)).toEqual([[500, 1]]);
    expect(sparklinePoints([0, 0], 20).map(p => p[1])).toEqual([19, 19]);
    expect(sparklinePoints([], 20)).toEqual([]);
  });

  it('draws a labelled line and area', () => {
    const svg = createSparkline([1, 2], {height: 30, label: 'two months'});
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe('two months');
    expect(svg.querySelector('.di-sparkline-line')).not.toBeNull();
    expect(svg.querySelector('.di-sparkline-area')).not.toBeNull();
  });
});

describe('createProfileCard', () => {
  it('draws the page facts before anything loads', () => {
    const card = createProfileCard(HEADER);
    expect(card.el.dataset.state).toBe('loading');
    expect(card.el.getAttribute('aria-label')).toBe("some user's profile card");
    const text = card.el.textContent ?? '';
    // The level, join date and uploads are on the profile page beside it.
    expect(text).not.toContain('Gold');
    expect(text).not.toContain('joined');
    expect(text).toContain('400 to the 10,000th upload');
    expect(text).toContain('Loading…');
  });

  it('fills the tags, ratings, credit and trend', () => {
    const card = createProfileCard(HEADER);
    card.fill(data());
    expect(card.el.dataset.state).toBe('ready');
    const tags = [
      ...card.el.querySelectorAll<HTMLAnchorElement>('.di-pcard-tag'),
    ];
    expect(tags.map(a => a.textContent)).toEqual(['Hatsune Miku', 'vocaloid']);
    expect(decodeURIComponent(tags[0].href)).toContain(
      'tags=user:some_user hatsune_miku',
    );
    const bar = card.el.querySelector('.di-pcard-bar')!;
    expect(bar.getAttribute('aria-label')).toBe(
      'General 50%, Sensitive 30%, Questionable 15%, Explicit 5.0%',
    );
    expect(bar.querySelectorAll('.di-pcard-seg')).toHaveLength(4);
    expect(card.el.textContent).not.toContain('Deleted');
    expect(
      card.el.querySelector<HTMLAnchorElement>('.di-pcard-credit')!.href,
    ).toContain('/posts/42');
    expect(
      card.el.querySelector('.di-sparkline')!.getAttribute('aria-label'),
    ).toBe('Uploads a month from 2024-01 to 2024-03, most in 2024-02 (9)');
    // No picture URL: the logo stands in.
    expect(
      card.el
        .querySelector('.di-pcard-art')!
        .classList.contains('di-pcard-art--logo'),
    ).toBe(true);
  });

  it('says which tag is the most uploaded and which the signature', () => {
    const line = (over: Partial<ProfileCardData>) => {
      const card = createProfileCard(HEADER);
      card.fill(data(over));
      return card.el.querySelector('.di-pcard-line--tags')?.textContent;
    };
    expect(line({})).toBe('Most uploaded: Hatsune Miku · vocaloid');
    expect(line({signature: {uploads: 5, posts: 9}})).toBe(
      'Signature: Hatsune Miku · vocaloid',
    );
    expect(line({signature: {uploads: 5, posts: 9}, copyright: null})).toBe(
      'Signature: Hatsune Miku',
    );
    expect(line({mainUploads: {count: 30, estimated: false}})).toBe(
      'Main character: Hatsune Miku · vocaloid',
    );
    // The work follows, so the name does not say it too.
    const columbina = {
      character: 'columbina_(genshin_impact)',
      copyright: 'genshin_impact',
    };
    const signature = {uploads: 5, posts: 9};
    expect(line({...columbina, signature})).toBe(
      'Signature: Columbina · genshin impact',
    );
    expect(line(columbina)).toBe(
      'Most uploaded: Columbina (genshin impact) · genshin impact',
    );
    expect(line({character: null})).toBe('Most uploaded: vocaloid');
  });

  it('says how much of the signature character is theirs', () => {
    const standout = (over: Partial<ProfileCardData>) => {
      const card = createProfileCard(HEADER);
      card.fill(data(over));
      const box = card.el.querySelector('.di-pcard-standout');
      return box && [...box.children].map(line => line.textContent);
    };
    const signature = {uploads: 1234, posts: 5100};
    // 24.196…%: rounded down, as Signature Characters writes it.
    expect(standout({signature})).toEqual([
      'Signature share: 24%',
      '1,234 of 5,100 on Danbooru',
    ]);
    // Without a signature character: the main one, of the user's uploads.
    expect(standout({mainUploads: {count: 30, estimated: false}})).toEqual([
      'Character share: 30%',
      '30 of 100 uploads',
    ]);
    expect(standout({mainUploads: {count: 30, estimated: true}})).toEqual([
      'Character share: ≈30%',
      '≈30 of 100 uploads',
    ]);
    // Without either: the most uploaded copyright.
    expect(standout({})).toEqual(['Copyright share: 31%', '31 of 100 uploads']);
    // Estimated from the related tags, never past the uploads.
    expect(standout({copyrightUploads: {count: 104, estimated: true}})).toEqual(
      ['Copyright share: ≈100%', '≈100 of 100 uploads'],
    );
    expect(standout({copyrightUploads: null})).toBeNull();
    expect(standout({base: null, ratings: null})).toBeNull();
  });

  it('says why the trend is missing', () => {
    const locked = createProfileCard(HEADER);
    locked.fill(data({trend: {state: 'locked'}, ratings: null, base: null}));
    expect(locked.el.textContent).toContain('Monthly uploads need a login');
    expect(locked.el.querySelector('.di-pcard-bar')).toBeNull();
    const failed = createProfileCard(HEADER);
    failed.fill(data({trend: {state: 'failed'}}));
    expect(failed.el.textContent).toContain('did not return the monthly');
  });

  it('keeps the page facts when the card fails', () => {
    const card = createProfileCard(HEADER);
    card.fail();
    expect(card.el.dataset.state).toBe('failed');
    expect(card.el.textContent).not.toContain('Loading…');
    expect(card.el.textContent).toContain('400 to the 10,000th upload');
  });
});
