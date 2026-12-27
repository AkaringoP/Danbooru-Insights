/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  countLevels,
  crowdAround,
  drawDots,
  similarUploaders,
  typeAt,
  typesNear,
  type TypePlane,
  type UploaderType,
} from '../../../src/core/uploader-type';
import {UPLOADER_TYPE_SAMPLE} from '../../../src/core/uploader-type-sample';
import {
  nameUploaders,
  placeWords,
  renderUploaderType,
  type UploaderTypeState,
} from '../../../src/apps/user-widgets/uploader-type-render';
import {betweenDots, dotsOf} from '../../helpers/between-dots';

const {from, to} = UPLOADER_TYPE_SAMPLE.period;
const WORKS: TypePlane = {
  plane: 'works',
  uploads: 7000,
  type: 'Archivist',
  near: ['Explorer', 'Archivist'],
  tag: 'fate_(series)',
  focus: {share: 0.41, place: 0.56, typical: 0.33},
  rare: {share: 0.004, place: 0.8, typical: 0.13},
};
const ORIGINAL: TypePlane = {
  plane: 'original',
  uploads: 1000,
  type: 'Curator',
  near: ['Curator'],
  tag: 'some_artist',
  focus: {share: 0.07, place: 0.28, typical: 0.12},
  rare: {share: 0.05, place: 0.2, typical: 0.17},
};
/** An account with one plane: too few original works for theirs. */
const DATA: UploaderType = {
  period: 'year',
  uploads: 8000,
  planes: [WORKS],
};
const BOTH: UploaderType = {...DATA, planes: [WORKS, ORIGINAL]};

const DOTS = {
  works: drawDots('works', 1, () => 0.5),
  original: drawDots('original', 1, () => 0.5),
};

const LEVELS = {
  works: countLevels('works', 1),
  original: countLevels('original', 1),
};

function draw(
  state: UploaderTypeState,
  names = new Map<number, string>(),
): HTMLElement {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  renderUploaderType(host, state, {
    dots: DOTS,
    levels: LEVELS,
    userName: 'some_one',
    userId: 1,
    names,
    userLabel: 'some one',
    levelClass: 'user-gold',
    signal: new AbortController().signal,
  });
  return host;
}

/** The dots of a plane: the 120 drawn and the similar ones not among them. */
const dotCount = (plane: TypePlane) =>
  120 +
  similarUploaders(plane, 1).filter(
    near => !DOTS[plane.plane].some(dot => dot.id === near.id),
  ).length;

const text = (host: HTMLElement) => host.textContent!.replace(/\s+/g, ' ');

describe('the words for a place', () => {
  it('count in tenths, from the side the account is on', () => {
    expect(placeWords(0.8)).toBe('higher than 8 in 10 uploaders');
    expect(placeWords(0.2)).toBe('lower than 8 in 10 uploaders');
    expect(placeWords(0.52)).toBe('near the middle of the uploaders');
    // The band the sentence calls "about average": one verdict, not two.
    expect(placeWords(0.57)).toBe('near the middle of the uploaders');
    expect(placeWords(0.43)).toBe('near the middle of the uploaders');
    expect(placeWords(0.59)).toBe('higher than 6 in 10 uploaders');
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
    expect(text(host)).toContain(
      'some one: about average focus on one copyright, and more rare characters than most.',
    );
    expect(text(host)).toContain(
      'Similar to an Explorer, but slightly more focused on one copyright.',
    );
    // Two measures, the chart's two axes.
    expect(host.querySelectorAll('.di-utype-axis')).toHaveLength(2);
    expect(text(host)).toContain(
      '41% of the franchise uploads are of fate (series)',
    );
    expect(text(host)).toContain(
      '<1% of those with a character have one with under 100 posts',
    );
    expect(
      [...host.querySelectorAll<HTMLAnchorElement>('a.di-utype-link')].map(
        a => a.search,
      ),
    ).toEqual([
      `?tags=user%3Asome_one%20fate_(series)%20date%3A${from}..${to}`,
    ]);
    expect(text(host)).toContain(`Uploads from ${from} to ${to}.`);
    // The kind without a plane is named under the chart.
    expect(text(host)).toContain(
      "Original uploads (13% of that year's uploads) are left out.",
    );
    // One plane: nothing to change it to.
    expect(host.querySelector('.di-utype-tabs')).toBeNull();
    expect(text(host)).not.toContain('By the');
  });

  it('says when it is of all time, with too few uploads that year', () => {
    const host = draw({kind: 'data', data: {...BOTH, period: 'all'}});
    expect(text(host)).toContain(
      `Uploads of all time: there are too few from ${from} to ${to}.`,
    );
    expect(text(host)).toContain('(13% of all uploads) make them');
    expect(text(host)).toContain(
      "some one's uploads of all time, placed among the ",
    );
    expect(text(host)).toContain(`200 or more uploads from ${from} to ${to},`);
    expect(
      host.querySelector<HTMLAnchorElement>('a.di-utype-link')!.search,
    ).toBe('?tags=user%3Asome_one%20fate_(series)');
  });

  it.each([
    [
      [0.2, 0.55],
      'many copyrights, and an average number of rare characters.',
      'a Curator, but with slightly more rare characters.',
      'an Explorer, close to a Curator.',
    ],
    [
      [0.45, 0.2],
      'about average focus on one copyright, and few rare characters.',
      'a Devotee, but slightly less focused on one copyright.',
      'a Curator, close to a Devotee.',
    ],
    [
      [0.8, 0.45],
      'focused on one copyright, and an average number of rare characters.',
      'an Archivist, but with slightly fewer rare characters.',
      'a Devotee, close to an Archivist.',
    ],
    [
      [0.55, 0.45],
      'about average focus on one copyright, and an average number of rare characters.',
      'all four types, but slightly more focused on one copyright and with slightly fewer rare characters.',
      'a Devotee, close to the middle.',
    ],
  ])(
    'says which way it leans about the middle (%j)',
    (at, words, lean, type) => {
      const [focus, rare] = at;
      const plane = {
        ...WORKS,
        near: typesNear(focus, rare),
        type: typeAt(focus, rare),
        focus: {...WORKS.focus, place: focus},
        rare: {...WORKS.rare, place: rare},
      };
      const host = draw({
        kind: 'data',
        data: {period: 'year', uploads: 7000, planes: [plane]},
      });
      expect(text(host)).toContain(words);
      expect(text(host)).toContain(`Similar to ${lean}`);

      const other = {...ORIGINAL, uploads: 7500};
      const both = draw({
        kind: 'data',
        data: {period: 'year', uploads: 14500, planes: [other, plane]},
      });
      expect(text(both)).toContain(
        `Their franchise uploads (48% of that year's uploads) make them ${type}`,
      );
    },
  );

  it('says the same of the original uploads, by their artists', () => {
    const plane = {
      ...ORIGINAL,
      near: typesNear(0.45, 0.45),
      type: typeAt(0.45, 0.45),
      focus: {...ORIGINAL.focus, place: 0.45},
      rare: {...ORIGINAL.rare, place: 0.45},
    };
    const host = draw({
      kind: 'data',
      data: {period: 'year', uploads: 900, planes: [plane]},
    });
    expect(text(host)).toContain(
      'about average focus on one artist, and an average number of little-known ones.',
    );
    expect(text(host)).toContain(
      'Similar to all four types, but slightly less focused on one artist and with slightly fewer little-known artists.',
    );
  });

  it('speaks of all the uploads when hardly any are of the other kind', () => {
    const works = {...WORKS, uploads: 7900};
    const host = draw({
      kind: 'data',
      data: {period: 'year', uploads: 8000, planes: [works]},
    });
    expect(text(host)).toContain('41% of the uploads are of fate (series)');
    expect(text(host)).toContain(
      "Original uploads (1% of that year's uploads) are left out.",
    );

    const original = {...ORIGINAL, uploads: 990};
    const other = draw({
      kind: 'data',
      data: {period: 'year', uploads: 1000, planes: [original]},
    });
    expect(text(other)).toContain('7% of the uploads are by some artist');
    expect(text(other)).toContain(
      '5% of the uploads are by an artist with under 50 posts',
    );
    expect(text(other)).toContain(
      "Franchise uploads (1% of that year's uploads) are left out.",
    );

    // With a plane for each kind, the words name the kind however few.
    const both = draw({
      kind: 'data',
      data: {
        period: 'year',
        uploads: 22000,
        planes: [{...WORKS, uploads: 21000}, ORIGINAL],
      },
    });
    expect(text(both)).toContain('41% of the franchise uploads are of fate');

    const all = draw({
      kind: 'data',
      data: {period: 'year', uploads: 7000, planes: [WORKS]},
    });
    expect(text(all)).not.toContain('left out');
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
      ['Franchise · 88%', 'true'],
      ['Original · 13%', 'false'],
    ]);
    expect(text(host)).toContain(
      "some one's franchise uploads: about average focus on one",
    );
    expect(text(host)).toContain(
      "Their original uploads (13% of that year's uploads) make them a Curator.",
    );
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(
      dotCount(WORKS),
    );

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
      "some one's original uploads: many artists, and few little-known ones.",
    );
    expect(text(host)).toContain(
      "Their franchise uploads (88% of that year's uploads) make them an Archivist, close to an Explorer.",
    );
    expect(text(host)).toContain(
      '7% of the original uploads are by some artist',
    );
    expect(text(host)).toContain(
      '5% of the original uploads are by an artist with under 50 posts',
    );
    expect(host.querySelectorAll('.di-utype-axis')).toHaveLength(2);
    expect(text(host)).not.toContain('left out');
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(
      dotCount(ORIGINAL),
    );
    expect(text(host)).toContain('Many artists ↔ One artist');
    expect(text(host)).toMatch(
      /some one's uploads from \S+ to \S+, placed among the \d+ uploaders with 200 or more uploads in that time, at least 100 of them original uploads\./,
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
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(
      dotCount(WORKS),
    );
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
    // The key names the levels of every dot (a mouse colours any of them),
    // the three purples apart.
    const levelOf = (e: Element) =>
      /di-utype-lv--(\w+)/.exec(e.getAttribute('class')!)![1];
    const key = [...host.querySelectorAll('.di-utype-key-dot')].map(levelOf);
    expect([...key].sort()).toEqual(
      [
        ...new Set([...host.querySelectorAll('.di-utype-dot')].map(levelOf)),
      ].sort(),
    );
    expect(text(host)).toMatch(/User levels:.*ApproverContributorBuilder/);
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
    const named = levels();

    const chart = host.querySelector('.di-utype-svg');
    input().click();
    expect(all()).toBe(true);
    // The key stays as it is; the chart is not redrawn.
    expect(levels()).toBe(named);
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
    // Named by its number until the names are in.
    expect(tip.textContent).toMatch(
      /^User #\d+\w+ · (?:Explorer|Archivist|Curator|Devotee)\nAbout [\d,]+ uploads that year\n\S+ of one copyright\n\S+ with a rare character$/,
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
    const {id} = DOTS.works[0];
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
    // Its name is not in yet: its number, and the way on.
    const name = tip.querySelector('.di-utype-tip-name')!;
    expect(name.textContent).toBe(`User #${DOTS.works[0].id}`);
    expect(tip.textContent).toContain('Tap again to open');
    // The name that comes in meanwhile is written into the open tip.
    nameUploaders(host, new Map([[DOTS.works[0].id, 'late name']]));
    expect(name.textContent).toBe('late name');
    // Another dot is shown first, too.
    at(host, 'click', 1);
    expect(open).not.toHaveBeenCalled();
    at(host, 'click', 1);
    tip.click();
    const url = `/users/${DOTS.works[1].id}`;
    expect(open.mock.calls.map(call => call[0])).toEqual([url, url]);
  });

  it('lists a neighbour tapped after the dot shown, and does not open that one', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    const dots = dotsOf(host);
    /** How far a tap at `a`'s centre is from `b`'s edge, less from its own. */
    const further = (a: number, b: number) =>
      Math.hypot(dots[a].x - dots[b].x, dots[a].y - dots[b].y) -
      dots[b].r +
      dots[a].r;
    // A dot a tap at its centre shows alone, and a neighbour whose own
    // centre is within a finger's doubt of it.
    let pair: [number, number] | null = null;
    for (let a = 0; a < dots.length && !pair; a++) {
      if (dots.some((_, b) => b !== a && further(a, b) < 6)) continue;
      const b = dots.findIndex(
        (_, n) =>
          n !== a &&
          further(n, a) < 6 &&
          !dots.some((_, c) => c !== n && c !== a && further(n, c) < 6),
      );
      if (b >= 0) pair = [a, b];
    }
    expect(pair).not.toBeNull();
    const [a, b] = pair!;
    at(host, 'click', a);
    expect(tip.classList.contains('di-utype-tip--list')).toBe(false);
    expect(tip.hidden).toBe(false);
    at(host, 'click', b);
    expect(open).not.toHaveBeenCalled();
    expect(tip.querySelectorAll('a.di-utype-list-row')).toHaveLength(2);
  });

  it('closes an open tip by Escape, and keeps the key from the dashboard', async () => {
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    const escape = () => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      host.dispatchEvent(event);
      return event;
    };
    const reached = vi.fn();
    document.addEventListener('keydown', reached);
    at(host, 'pointermove');
    expect(tip.hidden).toBe(false);
    expect(escape().defaultPrevented).toBe(true);
    expect(tip.hidden).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    // With nothing open the key is the dashboard's.
    expect(escape().defaultPrevented).toBe(false);
    expect(reached).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', reached);
  });

  it('keeps what the viewer set when the counts are drawn again', async () => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const options = {
      dots: DOTS,
      levels: LEVELS,
      userName: 'some_one',
      userId: 1,
      names: new Map<number, string>(),
      userLabel: 'some one',
      levelClass: 'user-gold',
      signal: new AbortController().signal,
    };
    const tab = () =>
      host.querySelector('.di-utype-tabs [aria-pressed="true"]')!.textContent;
    const kept = () =>
      host.querySelector('.di-utype-key-item[aria-pressed="true"]')
        ?.textContent ?? null;
    const level = (name: string) =>
      [...host.querySelectorAll<HTMLElement>('.di-utype-key-item')].find(
        item => item.textContent === name,
      )!;
    const all = () =>
      host.querySelector<HTMLInputElement>('[role=switch]')!.checked &&
      !!host.querySelector('.di-utype-chart--all');
    renderUploaderType(host, {kind: 'data', data: BOTH}, options);
    expect(tab()).toContain('Franchise');

    host
      .querySelector<HTMLButtonElement>(
        '.di-utype-tabs [aria-pressed="false"]',
      )!
      .click();
    host.querySelector<HTMLInputElement>('[role=switch]')!.click();
    const name = host.querySelector('.di-utype-key-item')!.textContent!;
    level(name).click();
    expect([tab(), all(), kept()]).toEqual([
      expect.stringContaining('Original'),
      true,
      name,
    ]);

    // The stored posts' update ended: the same widget, counted again.
    renderUploaderType(host, {kind: 'data', data: {...BOTH}}, options);
    // (The chart is drawn once its box is in the page.)
    await Promise.resolve();
    expect(tab()).toContain('Original');
    expect(all()).toBe(true);
    expect(kept()).toBe(name);
    expect(host.querySelectorAll('.di-utype-dot--pick').length).toBeGreaterThan(
      0,
    );

    // A level is kept on its plane only, Color all over the change.
    host
      .querySelector<HTMLButtonElement>(
        '.di-utype-tabs [aria-pressed="false"]',
      )!
      .click();
    expect(tab()).toContain('Franchise');
    expect(kept()).toBeNull();
    expect(all()).toBe(true);

    // A plane the new counts no longer have falls back to the first.
    renderUploaderType(host, {kind: 'data', data: DATA}, options);
    expect(host.querySelector('.di-utype-tabs')).toBeNull();
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');
  });

  it('says so when the original uploads cannot be read yet', () => {
    expect(text(draw({kind: 'unread', updating: true}))).toContain(
      'Updating the stored posts. This is counted when that ends.',
    );
    const waiting = text(draw({kind: 'unread', updating: false}));
    expect(waiting).toContain('read by their artists');
    expect(waiting).not.toContain('Too few');
    expect(waiting).not.toContain('Sync this profile');
  });

  it('adds no listener with a change of plane, and ends them with the next drawing', async () => {
    const onDocument = vi.spyOn(document, 'addEventListener');
    const onWindow = vi.spyOn(window, 'addEventListener');
    const added = {
      mock: {
        get calls() {
          return [...onDocument.mock.calls, ...onWindow.mock.calls];
        },
      },
      mockRestore: () => {
        onDocument.mockRestore();
        onWindow.mockRestore();
      },
    };
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const options = {
      dots: DOTS,
      levels: LEVELS,
      userName: 'some_one',
      userId: 1,
      names: new Map<number, string>(),
      userLabel: 'some one',
      levelClass: 'user-gold',
      signal: new AbortController().signal,
    };
    renderUploaderType(host, {kind: 'data', data: BOTH}, options);
    const first = added.mock.calls.length;
    // The document's two and the window's three (resize, scroll, keydown).
    expect(first).toBe(5);
    const signals = added.mock.calls.map(
      call => (call[2] as AddEventListenerOptions).signal!,
    );
    for (let i = 0; i < 4; i++) {
      host
        .querySelector<HTMLButtonElement>(
          '.di-utype-tabs [aria-pressed="false"]',
        )!
        .click();
    }
    expect(added.mock.calls.length).toBe(first);
    expect(signals.every(signal => !signal.aborted)).toBe(true);
    renderUploaderType(host, {kind: 'data', data: BOTH}, options);
    expect(signals.every(signal => signal.aborted)).toBe(true);
    added.mockRestore();
  });

  /** Taps the chart between the two dots nearest to each other. */
  const tapBetween = (host: HTMLElement) => {
    const {x, y} = betweenDots(dotsOf(host));
    host
      .querySelector('.di-utype-chart')!
      .dispatchEvent(new MouseEvent('click', {clientX: x, clientY: y}));
  };

  it('lists the dots a tap could have meant, each a link', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const names = new Map(DOTS.works.map(d => [d.id, `name ${d.id}`]));
    names.delete(DOTS.works[0].id);
    const host = draw({kind: 'data', data: DATA}, names);
    await Promise.resolve();
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    tapBetween(host);
    const rows = [...tip.querySelectorAll<HTMLAnchorElement>('a')];
    expect(rows.length).toBeGreaterThan(1);
    expect(tip.textContent).toContain(`${rows.length} uploaders here.`);
    expect(host.querySelectorAll('.di-utype-dot--near')).toHaveLength(
      rows.length,
    );
    for (const row of rows) {
      const id = /^\/users\/(\d+)$/.exec(row.pathname)![1];
      expect(row.target).toBe('_blank');
      expect(row.textContent).toMatch(
        new RegExp(
          `^(name |User #)${id} \\w+ · \\w+About [\\d,]+ uploads that year` +
            '\\S+ of one copyright · \\S+ with a rare character$',
        ),
      );
    }
    // The rows open by themselves, and the list stays for another.
    rows[0].addEventListener('click', e => e.preventDefault());
    rows[0].click();
    expect(open).not.toHaveBeenCalled();
    expect(tip.hidden).toBe(false);
  });

  it('gives a mouse the nearest dot alone', async () => {
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    tapBetween(host);
    expect(host.querySelectorAll('.di-utype-dot--near')).toHaveLength(1);
    expect(host.querySelector('.di-utype-list-row')).toBeNull();
  });

  it('closes the tip by a press elsewhere or a scroll, not the list by its own', async () => {
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    const host = draw({kind: 'data', data: DATA});
    await Promise.resolve();
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    tapBetween(host);
    tip.dispatchEvent(new Event('scroll'));
    tip.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    expect(tip.hidden).toBe(false);
    host.dispatchEvent(new Event('scroll'));
    expect(tip.hidden).toBe(true);
    expect(host.querySelector('.di-utype-dot--near')).toBeNull();

    tapBetween(host);
    expect(tip.hidden).toBe(false);
    document.body.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    expect(tip.hidden).toBe(true);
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

  it('marks the dots of a level from the key, and says how many are drawn', async () => {
    vi.useFakeTimers();
    const host = draw({kind: 'data', data: BOTH});
    await Promise.resolve();
    const chart = host.querySelector('.di-utype-chart')!;
    const tip = host.querySelector<HTMLElement>('.di-utype-key-tip')!;
    const item = (level: string) =>
      [...host.querySelectorAll<HTMLElement>('.di-utype-key-item')].find(
        b => b.textContent === level,
      )!;
    const marked = () => [...host.querySelectorAll('.di-utype-dot--pick')];
    const over = (el: HTMLElement, type: string, pointerType = 'mouse') => {
      const event = new MouseEvent(type);
      Object.defineProperty(event, 'pointerType', {value: pointerType});
      el.dispatchEvent(event);
    };
    const builders = DOTS.works.filter(dot => dot.level === 'Builder').length;
    expect(builders).toBeGreaterThan(0);
    expect(item('Builder').getAttribute('aria-pressed')).toBe('false');

    // A mouse on a level marks its dots at once, the numbers after a rest.
    over(item('Builder'), 'pointerenter');
    expect(chart.classList.contains('di-utype-chart--pick')).toBe(true);
    expect(marked()).toHaveLength(builders);
    expect(
      marked().every(c =>
        /di-utype-lv--builder/.test(c.getAttribute('class')!),
      ),
    ).toBe(true);
    expect(tip.hidden).toBe(true);
    vi.advanceTimersByTime(300);
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe(
      `Builder: ${builders} of ${LEVELS.works.get('Builder')} shown on this chart`,
    );
    expect(item('Builder').getAttribute('aria-describedby')).toBe(tip.id);
    over(item('Builder'), 'pointerleave');
    expect(marked()).toHaveLength(0);
    expect(chart.classList.contains('di-utype-chart--pick')).toBe(false);
    expect(tip.hidden).toBe(true);
    expect(item('Builder').hasAttribute('aria-describedby')).toBe(false);

    // A click keeps it; a mouse on another shows that one meanwhile.
    item('Builder').click();
    expect(item('Builder').getAttribute('aria-pressed')).toBe('true');
    over(item('Member'), 'pointerenter');
    expect(
      marked().every(c => /di-utype-lv--member/.test(c.getAttribute('class')!)),
    ).toBe(true);
    over(item('Member'), 'pointerleave');
    expect(marked()).toHaveLength(builders);
    // Another level takes its place, a second click lets go.
    item('Member').click();
    expect(item('Builder').getAttribute('aria-pressed')).toBe('false');
    expect(item('Member').getAttribute('aria-pressed')).toBe('true');
    over(item('Member'), 'pointerleave');
    item('Member').click();
    over(item('Member'), 'pointerleave');
    expect(marked()).toHaveLength(0);
    expect(host.querySelector('[aria-pressed="true"].di-utype-key-item')).toBe(
      null,
    );

    // A finger's tap marks and tells at once; a press elsewhere (the start
    // of a scroll up to the chart, too) closes the tip and keeps the level.
    const tapOn = (target: EventTarget, at?: {x: number; y: number}) => {
      const tap = new MouseEvent('click', {
        bubbles: true,
        clientX: at?.x,
        clientY: at?.y,
      });
      Object.defineProperty(tap, 'pointerType', {value: 'touch'});
      target.dispatchEvent(tap);
    };
    tapOn(item('Builder'));
    expect(marked()).toHaveLength(builders);
    expect(tip.hidden).toBe(false);
    document.body.dispatchEvent(new MouseEvent('pointerdown', {bubbles: true}));
    expect(tip.hidden).toBe(true);
    expect(marked()).toHaveLength(builders);
    window.dispatchEvent(new Event('scroll'));
    expect(marked()).toHaveLength(builders);

    // A tap on one of its dots names it, the level still marked.
    const dot = marked()[0];
    tapOn(chart, {
      x: Number(dot.getAttribute('cx')),
      y: Number(dot.getAttribute('cy')),
    });
    expect(host.querySelector<HTMLElement>('.di-utype-tip')!.hidden).toBe(
      false,
    );
    expect(marked()).toHaveLength(builders);
    // A mouse's click elsewhere leaves it: a mouse lets go on the key.
    document.body.click();
    expect(marked()).toHaveLength(builders);
    // A finger's tap anywhere else lets go: the chart as it was drawn.
    tapOn(host.querySelector('.di-utype-big')!);
    expect(marked()).toHaveLength(0);
    expect(chart.classList.contains('di-utype-chart--pick')).toBe(false);
    expect(item('Builder').getAttribute('aria-pressed')).toBe('false');
    // So does a tap on the chart that means no dot.
    tapOn(item('Builder'));
    expect(marked()).toHaveLength(builders);
    tapOn(chart, {x: -500, y: -500});
    expect(marked()).toHaveLength(0);
    expect(item('Builder').getAttribute('aria-pressed')).toBe('false');
    vi.useRealTimers();
  });

  it('counts the levels of everybody compared, the account left out', () => {
    const all = [...LEVELS.works.values()].reduce((a, b) => a + b, 0);
    expect(all).toBeGreaterThan(DOTS.works.length);
    for (const dot of DOTS.works) {
      expect(LEVELS.works.get(dot.level)).toBeGreaterThan(0);
    }
    const [id] = DOTS.works.map(dot => dot.id);
    const without = [...countLevels('works', id).values()];
    expect(without.reduce((a, b) => a + b, 0)).toBe(
      [...countLevels('works', -1).values()].reduce((a, b) => a + b, 0) - 1,
    );
  });

  it('lists the nearest uploaders of the type, each with its dot on the chart', async () => {
    const similar = similarUploaders(WORKS, 1);
    expect(similar.length).toBeGreaterThan(0);
    expect(similar.length).toBeLessThanOrEqual(5);
    // Of the account's own type, the nearest first, none far away.
    const away = (dot: {x: number; y: number}) =>
      Math.hypot(dot.x - WORKS.focus.place, dot.y - WORKS.rare.place);
    expect(similar.every(dot => dot.type === WORKS.type)).toBe(true);
    expect(similar.map(away)).toEqual([...similar.map(away)].sort());
    expect(away(similar[similar.length - 1])).toBeLessThanOrEqual(0.08);
    expect(similar.some(dot => dot.id === 1)).toBe(false);

    const names = new Map([[similar[0].id, 'near one']]);
    const host = draw({kind: 'data', data: DATA}, names);
    await Promise.resolve();
    const rows = [...host.querySelectorAll('.di-utype-similar-row')];
    expect(rows).toHaveLength(similar.length);
    const links = rows.map(row => row.querySelector('a')!);
    expect(links[0].textContent).toBe('near one');
    expect(links[0].getAttribute('href')).toBe(`/users/${similar[0].id}`);
    expect(links[0].target).toBe('_blank');
    expect(links[0].className).toMatch(/\buser-\w+/);
    // Who, the year's uploads, and the two measures to read against the
    // account's own.
    const share = (n: number) => `${Math.round(n * 100)}%`;
    expect(rows[0].textContent).toBe(
      `near one${similar[0].level}` +
        `≈${similar[0].uploads.toLocaleString('en-US')} uploads that year` +
        `${share(similar[0].focusShare)} one copyright · ` +
        `${share(similar[0].rareShare)} rare characters`,
    );
    expect(text(host)).toContain(
      `Similar uploadersthe nearest ${WORKS.type}s on the chart`,
    );
    // Each has a dot, drawn at random or not.
    expect(dotCount(WORKS)).toBeGreaterThanOrEqual(120);
    expect(host.querySelectorAll('.di-utype-dot')).toHaveLength(
      dotCount(WORKS),
    );

    // A mouse on a name shows its dot's tip; names that come later are
    // written in.
    const tip = host.querySelector<HTMLElement>('.di-utype-tip')!;
    const over = (el: HTMLElement, type: string) => {
      const event = new MouseEvent(type);
      Object.defineProperty(event, 'pointerType', {value: 'mouse'});
      el.dispatchEvent(event);
    };
    over(links[0], 'pointerenter');
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toContain('near one');
    expect(host.querySelectorAll('.di-utype-dot--near')).toHaveLength(1);
    over(links[0], 'pointerleave');
    expect(tip.hidden).toBe(true);
    if (links.length > 1) {
      expect(links[1].textContent).toBe(`User #${similar[1].id}`);
      nameUploaders(host, new Map([[similar[1].id, 'near two']]));
      expect(links[1].textContent).toBe('near two');
    }
  });

  it('says under the list how many stand that near, against the usual', () => {
    const crowd = crowdAround(WORKS, 1);
    // Whatever their type, so never fewer than the listed ones.
    expect(crowd.near).toBeGreaterThanOrEqual(
      similarUploaders(WORKS, 1).length,
    );
    expect(crowd.usual).toBeGreaterThan(0);
    const host = draw({kind: 'data', data: DATA});
    const line = host.querySelector('.di-utype-similar .di-utype-crowd')!;
    const against = {
      high: `more than around most (${crowd.usual})`,
      low: `fewer than around most (${crowd.usual})`,
      middle: 'about as many as around most',
    }[crowd.side];
    expect(line.textContent).toBe(
      `${crowd.near} uploaders are this near on the chart in all, ${against}.`,
    );

    // The plane's crowded corner and its emptiest one fall on either side.
    const at = (focus: number, rare: number): TypePlane => ({
      ...WORKS,
      focus: {...WORKS.focus, place: focus},
      rare: {...WORKS.rare, place: rare},
    });
    const spots = [];
    for (let x = 0.05; x < 1; x += 0.1) {
      for (let y = 0.05; y < 1; y += 0.1) spots.push(crowdAround(at(x, y), -1));
    }
    const sides = new Set(spots.map(spot => spot.side));
    expect(sides).toEqual(new Set(['low', 'middle', 'high']));
    for (const spot of spots) {
      if (spot.side === 'high') expect(spot.near).toBeGreaterThan(spot.usual);
      if (spot.side === 'low') expect(spot.near).toBeLessThan(spot.usual);
    }
    // The account itself is not one of those near it.
    const dot = similarUploaders({...at(0.5, 0.5), type: 'Curator'}, -1)[0];
    const there = at(dot.x, dot.y);
    expect(crowdAround(there, dot.id).near).toBe(
      crowdAround(there, -1).near - 1,
    );
  });

  it('leaves the list out when nobody of the type is near', () => {
    const corner: TypePlane = {
      ...WORKS,
      focus: {...WORKS.focus, place: 0.999},
      rare: {...WORKS.rare, place: 0.001},
      type: 'Explorer',
    };
    expect(similarUploaders(corner, 1)).toEqual([]);
    const host = draw({kind: 'data', data: {...DATA, planes: [corner]}});
    expect(host.querySelector('.di-utype-similar')).toBeNull();
  });

  it('says under the chart how it is asked, by the pointer at hand', () => {
    const hint = () =>
      draw({kind: 'data', data: DATA}).querySelector(
        '.di-utype-side .di-utype-chart + .di-utype-hint',
      )?.textContent;
    expect(hint()).toBe(
      'Point at a dot to see the uploader, or click a level to mark its dots.',
    );
    vi.stubGlobal('matchMedia', () => ({matches: true}));
    expect(hint()).toBe(
      'Tap a dot to see the uploader, or a level to mark its dots.',
    );
    // Whose uploads are counted is in the note under the key.
    expect(text(draw({kind: 'data', data: DATA}))).toContain(
      'Deleted and banned uploads are not counted for anyone.',
    );
  });

  it('puts the tabs over the words in one column, over the chart beside them', () => {
    let narrow = false;
    let changed = () => {};
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return query === '(max-width: 1000px)' && narrow;
      },
      addEventListener: (_: string, listener: () => void) => {
        if (query === '(max-width: 1000px)') changed = listener;
      },
    }));
    const host = draw({kind: 'data', data: BOTH});
    const place = () => {
      const tabs = host.querySelector('.di-utype-tabs')!;
      return [
        tabs.parentElement!.className.split(' ')[0],
        tabs.nextElementSibling!.className,
      ];
    };
    expect(place()).toEqual(['di-utype-bar', 'di-utype-all']);
    // The window narrows: the same tabs move, nothing is drawn again.
    const chart = host.querySelector('.di-utype-chart');
    narrow = true;
    changed();
    expect(place()).toEqual(['di-utype-cols', 'di-utype-words']);
    expect(host.querySelector('.di-utype-chart')).toBe(chart);
    // A plane chosen there is drawn the same way, the focus on its tab.
    host
      .querySelector<HTMLButtonElement>(
        '.di-utype-tabs [aria-pressed="false"]',
      )!
      .click();
    expect(place()).toEqual(['di-utype-cols', 'di-utype-words']);
    expect(document.activeElement?.textContent).toContain('Original');
    expect(host.querySelector('.di-utype-bar .di-utype-all')).not.toBeNull();
    // An account with one plane has no tabs to place.
    expect(
      draw({kind: 'data', data: DATA}).querySelector('.di-utype-tabs'),
    ).toBeNull();
  });

  it("writes the account's name in its level's colour, without a link", () => {
    const host = draw({kind: 'data', data: DATA});
    const user = host.querySelector('.di-utype-user');
    expect(user?.tagName).toBe('SPAN');
    expect(user?.className).toMatch(/\buser-\w+/);
  });

  it('offers the account itself the DMail form, nobody else', () => {
    const drawWith = (ask?: string) => {
      const host = document.createElement('div');
      document.body.replaceChildren(host);
      renderUploaderType(
        host,
        {kind: 'data', data: DATA},
        {
          dots: DOTS,
          levels: LEVELS,
          userName: 'some_one',
          userId: 1,
          names: new Map(),
          userLabel: 'some one',
          levelClass: 'user-gold',
          signal: new AbortController().signal,
          ask,
        },
      );
      return host;
    };
    expect(drawWith().querySelector('.di-utype-ask')).toBeNull();
    const line = drawWith('/dmails/new?a');
    expect(text(line)).toContain(
      "Rather not be a dot on other people's charts? Ask by DMail. " +
        "It takes effect with the script's next release.",
    );
    const links = [
      ...line.querySelectorAll<HTMLAnchorElement>('.di-utype-ask a'),
    ];
    // Danbooru's own form, in a tab of its own: the dashboard stays open.
    expect(links.map(a => [a.getAttribute('href'), a.target, a.rel])).toEqual([
      ['/dmails/new?a', '_blank', 'noopener'],
    ]);
  });

  it('says why it is not drawn, and tries again after a failure', () => {
    expect(text(draw({kind: 'loading'}))).toContain('Counting…');
    expect(text(draw({kind: 'none', updating: true}))).toContain('Updating');
    expect(text(draw({kind: 'none', updating: false}))).toContain('Sync');
    expect(text(draw({kind: 'few'}))).toContain(
      'Too few uploads to place: this takes 100 franchise uploads or 100 ' +
        'original ones that are neither deleted nor banned.',
    );
    const retry = vi.fn();
    draw({kind: 'failed', retry}).querySelector('button')!.click();
    expect(retry).toHaveBeenCalledOnce();
  });
});
