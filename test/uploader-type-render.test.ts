/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  sampleDots,
  type TypePlane,
  type UploaderType,
} from '../src/core/uploader-type';
import {
  placeWords,
  renderUploaderType,
  type UploaderTypeState,
} from '../src/apps/user-widgets/uploader-type-render';

const WORKS: TypePlane = {
  plane: 'works',
  uploads: 7000,
  type: 'Archivist',
  closeTo: 'Explorer',
  tag: 'fate_(series)',
  focus: {share: 0.41, place: 0.56, typical: 0.33},
  rare: {share: 0.004, place: 0.8, typical: 0.13},
};
const ORIGINAL: TypePlane = {
  plane: 'original',
  uploads: 1000,
  type: 'Curator',
  closeTo: null,
  tag: 'some_artist',
  focus: {share: 0.07, place: 0.28, typical: 0.12},
  rare: {share: 0.05, place: 0.2, typical: 0.17},
};
/** An account with one plane: too few original works for theirs. */
const DATA: UploaderType = {
  uploads: 8000,
  original: {share: 0.125, place: 0.6, typical: 0.076},
  planes: [WORKS],
};
const BOTH: UploaderType = {...DATA, planes: [WORKS, ORIGINAL]};

function draw(
  state: UploaderTypeState,
  names = new Map<number, string>(),
  userId = 1,
): HTMLElement {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  renderUploaderType(host, state, {
    userId,
    userName: 'some_one',
    names,
    userLabel: 'some one',
    userHref: '/users/1',
    levelClass: 'user-gold',
    listen: () => {},
  });
  return host;
}

const text = (host: HTMLElement) => host.textContent!.replace(/\s+/g, ' ');

describe('the words for a place', () => {
  it('count in tenths, from the side the account is on', () => {
    expect(placeWords(0.8)).toBe('higher than 8 in 10 uploaders');
    expect(placeWords(0.2)).toBe('lower than 8 in 10 uploaders');
    expect(placeWords(0.52)).toBe('about the middle uploader');
    expect(placeWords(1)).toBe('higher than almost every uploader');
    expect(placeWords(0)).toBe('lower than almost every uploader');
  });
});

describe('Uploader Type', () => {
  // A mouse, unless a test says otherwise.
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({matches: false})));
  afterEach(() => vi.unstubAllGlobals());

  it('names the type, what it means and the measures', () => {
    const host = draw({kind: 'data', data: DATA});
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');
    expect(text(host)).toContain('some one: focused on one copyright');
    expect(text(host)).toContain('Close to the line with Explorer.');
    expect(text(host)).toContain('13% of the uploads are original works');
    expect(text(host)).toContain(
      '41% of the other uploads are of fate (series)',
    );
    expect(text(host)).toContain(
      '<1% of those with a character have one with under 100 posts',
    );
    expect(
      [...host.querySelectorAll<HTMLAnchorElement>('a.di-utype-link')].map(
        a => a.search,
      ),
    ).toEqual([
      '?tags=user%3Asome_one%20original',
      '?tags=user%3Asome_one%20fate_(series)',
    ]);
    // One plane: nothing to change it to.
    expect(host.querySelector('.di-utype-tabs')).toBeNull();
    expect(text(host)).not.toContain('By the');
  });

  it('changes the plane by the tabs of an account with both', async () => {
    const host = draw({kind: 'data', data: BOTH});
    await Promise.resolve();
    const tabs = () => [
      ...host.querySelectorAll<HTMLButtonElement>('.di-utype-tabs button'),
    ];
    expect(
      tabs().map(t => [t.textContent, t.getAttribute('aria-pressed')]),
    ).toEqual([
      ['Other works · 88%', 'true'],
      ['Original works · 13%', 'false'],
    ]);
    expect(text(host)).toContain("some one's other works: focused on one");
    expect(text(host)).toContain(
      'By the original works (13% of the uploads), a Curator.',
    );
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(120);

    tabs()[1].click();
    await Promise.resolve();
    expect(tabs().map(t => t.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
    ]);
    expect(document.activeElement).toBe(tabs()[1]);
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Curator');
    expect(host.querySelector('.di-utype--curator')).not.toBeNull();
    expect(text(host)).toContain(
      "some one's original works: many artists, and few little-known ones.",
    );
    expect(text(host)).toContain(
      'By the other works (88% of the uploads), an Archivist.',
    );
    expect(text(host)).toContain(
      '7% of the original uploads are by some artist',
    );
    expect(text(host)).toContain(
      '5% of the original uploads are by an artist with under 50 posts',
    );
    expect(text(host)).toContain('13% of the uploads are original works');
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(120);
    expect(text(host)).toContain('Many artists ↔ One artist');
    expect(text(host)).toMatch(
      /All uploads of some one, among the \d+ uploaders with 200 or more uploads from \S+ to \S+, at least 100 of them original works\./,
    );

    // Its dots speak of artists.
    const box = host.querySelector<HTMLElement>('.di-utype-chart')!;
    const dot = host.querySelector('.di-utype-dot')!;
    box.dispatchEvent(
      new MouseEvent('pointermove', {
        clientX: Number(dot.getAttribute('cx')) + 3,
        clientY: Number(dot.getAttribute('cy')),
      }),
    );
    expect(host.querySelector('.di-utype-tip')!.textContent).toMatch(
      /by one artist\n\S+ by a little-known artist$/,
    );
  });

  it('draws the 120 uploaders, the account on top, and its corner', async () => {
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(120);
    expect(host.querySelectorAll('.di-utype-you')).toHaveLength(1);
    // Each name in its own type's colour; the filled quadrant is the account's.
    expect(
      [...host.querySelectorAll('.di-utype-name')].map(e => [
        e.textContent,
        e.getAttribute('class'),
      ]),
    ).toEqual(
      ['Explorer', 'Archivist', 'Curator', 'Devotee'].map(name => [
        name,
        `di-utype-name di-utype--${name.toLowerCase()}`,
      ]),
    );
    // A dot carries its user level's class, coloured in the account's quarter.
    const same = [...host.querySelectorAll('.di-utype-dot--same')];
    expect(same.length).toBeGreaterThan(10);
    expect(same.length).toBeLessThan(60);
    expect(same.every(e => /\buser-\w+/.test(e.getAttribute('class')!))).toBe(
      true,
    );
    // The key names the levels in that quarter, the three purples apart.
    const levelOf = (e: Element) =>
      /di-utype-lv--(\w+)/.exec(e.getAttribute('class')!)![1];
    const key = [...host.querySelectorAll('.di-utype-key-dot')].map(levelOf);
    expect([...key].sort()).toEqual([...new Set(same.map(levelOf))].sort());
    expect(text(host)).toMatch(/User levels: .*ApproverContributorBuilder/);
    const here = host.querySelector('.di-utype-quarter--here')!;
    const plot = host.querySelector('.di-utype-plot')!;
    expect(Number(here.getAttribute('x'))).toBeGreaterThan(
      Number(plot.getAttribute('x')),
    );
    expect(here.getAttribute('y')).toBe(plot.getAttribute('y'));
  });

  it('colours every quarter by a switch, kept over a change of plane', async () => {
    const host = draw({kind: 'data', data: BOTH});
    await Promise.resolve();
    const all = () => !!host.querySelector('.di-utype-chart--all');
    const input = () => host.querySelector<HTMLInputElement>('[role=switch]')!;
    const levels = () => host.querySelectorAll('.di-utype-key-dot').length;
    expect(host.querySelectorAll('.di-utype-quarter')).toHaveLength(4);
    expect(host.querySelectorAll('.di-utype-quarter--here')).toHaveLength(1);
    expect(input().closest('label')!.textContent).toBe('Color all');
    expect(input().checked).toBe(false);
    expect(all()).toBe(false);
    const own = levels();

    const chart = host.querySelector('.di-utype-svg');
    input().click();
    expect(all()).toBe(true);
    // The key names the levels of every quarter; the chart is not redrawn.
    expect(levels()).toBeGreaterThan(own);
    expect(host.querySelector('.di-utype-svg')).toBe(chart);

    host.querySelectorAll<HTMLElement>('.di-utype-tabs button')[1].click();
    expect(input().checked).toBe(true);
    expect(all()).toBe(true);
    input().click();
    expect(all()).toBe(false);
  });

  it('says the numbers of the dot nearest to the pointer', async () => {
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    const box = host.querySelector<HTMLElement>('.di-utype-chart')!;
    const dot = host.querySelector('.di-utype-dot')!;
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    expect(tip.hidden).toBe(true);
    box.dispatchEvent(
      new MouseEvent('pointermove', {
        clientX: Number(dot.getAttribute('cx')) + 3,
        clientY: Number(dot.getAttribute('cy')),
      }),
    );
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toMatch(
      /^\w+ · (?:Explorer|Archivist|Curator|Devotee)\nAbout [\d,]+ uploads that year\n\S+ of one copyright\n\S+ with a rare character$/,
    );
    box.dispatchEvent(new MouseEvent('mouseleave'));
    expect(tip.hidden).toBe(true);
    expect(host.querySelector('.di-utype-dot--near')).toBeNull();
  });

  /** The pointer beside the `n`-th dot, as a mouse or as a finger. */
  const at = (host: HTMLElement, type: string, n = 0) => {
    const dot = host.querySelectorAll('.di-utype-dot')[n];
    host.querySelector('.di-utype-chart')!.dispatchEvent(
      new MouseEvent(type, {
        clientX: Number(dot.getAttribute('cx')),
        clientY: Number(dot.getAttribute('cy')),
      }),
    );
  };
  it('names the dot, and opens its profile with a click', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const {id} = sampleDots('works')[0];
    const host = draw({kind: 'data', data: DATA}, new Map([[id, 'large <b>']]));
    await Promise.resolve();
    at(host, 'pointermove');
    expect(host.querySelector('.di-utype-tip-name')!.textContent).toBe(
      'large <b>',
    );
    expect(host.querySelector('.di-utype-chart--link')).not.toBeNull();
    at(host, 'click');
    expect(open).toHaveBeenCalledExactlyOnceWith(
      `/users/${id}`,
      '_blank',
      'noopener',
    );
  });

  it('opens it with a second tap, on the dot or on its tip', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    at(host, 'click');
    expect(open).not.toHaveBeenCalled();
    // Its name is not in yet: the numbers alone, and the way on.
    expect(tip.querySelector('.di-utype-tip-name')).toBeNull();
    expect(tip.textContent).toContain('Tap again to open');
    // Another dot is shown first, too.
    at(host, 'click', 1);
    expect(open).not.toHaveBeenCalled();
    at(host, 'click', 1);
    tip.click();
    const url = `/users/${sampleDots('works')[1].id}`;
    expect(open.mock.calls.map(call => call[0])).toEqual([url, url]);
  });

  it('does not draw the account among the others too', async () => {
    const {id} = sampleDots('works')[5];
    const host = draw({kind: 'data', data: DATA}, new Map(), id);
    await Promise.resolve();
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(119);
    expect(text(host)).toContain('Each dot is one of 119 of these');
  });

  it('lights the dots a mouse touches where they are, and none for a finger', async () => {
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    const box = host.querySelector<HTMLElement>('.di-utype-chart')!;
    const circles = [...host.querySelectorAll<SVGElement>('.di-utype-dot')];
    const lit = () => [...host.querySelectorAll('.di-utype-dot--lit')];
    const move = (pointerType: string) => {
      const event = new MouseEvent('pointermove', {
        clientX: Number(circles[0].getAttribute('cx')) + 2,
        clientY: Number(circles[0].getAttribute('cy')),
      });
      Object.defineProperty(event, 'pointerType', {value: pointerType});
      box.dispatchEvent(event);
    };

    move('touch');
    expect(lit()).toHaveLength(0);
    expect(host.querySelector('.di-utype-dot--near')).toBeNull();

    move('mouse');
    expect(lit()).toContain(host.querySelector('.di-utype-dot--near'));
    expect(lit().length).toBeLessThan(20);
    // No dot moves or grows.
    expect(circles.filter(c => c.getAttribute('style'))).toHaveLength(0);

    box.dispatchEvent(new MouseEvent('mouseleave'));
    expect(lit()).toHaveLength(0);
  });

  it('says why it is not drawn, and tries again after a failure', () => {
    expect(text(draw({kind: 'loading'}))).toContain('Counting…');
    expect(text(draw({kind: 'none', updating: true}))).toContain('Updating');
    expect(text(draw({kind: 'none', updating: false}))).toContain('Sync');
    const retry = vi.fn();
    draw({kind: 'failed', retry}).querySelector('button')!.click();
    expect(retry).toHaveBeenCalledOnce();
  });
});
