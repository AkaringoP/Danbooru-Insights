// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {createBadges} from '../../../src/ui/card-badges';
import {closeTapTooltips} from '../../../src/ui/tap-tooltip';

const reimu = {uploads: 17_964, posts: 104_993, characters: 17};
const draw = (signature = reimu) =>
  createBadges({signature: {...signature, character: 'hakurei_reimu'}});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('createBadges', () => {
  it('draws a chip for each, in its tier', () => {
    const badges = [...draw()!.children];
    expect(
      badges.map(b => b.querySelector('.di-badge-chip')!.textContent),
    ).toEqual(['Major', '10K+', '10+']);
    expect(badges.map(b => b.className)).toEqual([
      'di-badge di-badge--major',
      'di-badge di-badge--master',
      'di-badge di-badge--silver',
    ]);
  });

  it('gives the exact numbers and the next tier in the note', () => {
    const row = draw()!;
    const notes = [...row.querySelectorAll('.di-badge-note')];
    expect(notes.map(n => n.textContent)).toEqual([
      'Major: a character with 10,000+ posts on Danbooru. Hakurei Reimu has 104,993.',
      'Master: 17,964 uploads of Hakurei Reimu.',
      'Silver: 17 candidates for signature character (100+ uploads, 10%+ of the posts, less for a large tag). Gold from 20.',
    ]);
    // The same for a screen reader, on something a keyboard reaches.
    const badge = row.children[1] as HTMLElement;
    expect(badge.tabIndex).toBe(0);
    expect(badge.getAttribute('aria-label')).toBe(
      '10K+. Master: 17,964 uploads of Hakurei Reimu.',
    );
  });

  it('puts each effect on a clock of its own', () => {
    const clock = (el: Element) => {
      const {style} = el as HTMLElement;
      const at = (name: string) => parseFloat(style.getPropertyValue(name));
      const [round, start] = [at('--di-badge-round'), at('--di-badge-start')];
      expect(round).toBeGreaterThan(0);
      // Under way already, so the first one is not a whole round off.
      expect(start).toBeLessThanOrEqual(0);
      expect(start).toBeGreaterThanOrEqual(-round);
      return `${round} ${start}`;
    };
    const [major, master, silver] = [...draw()!.children];
    const sparks = [...major.querySelectorAll('.di-badge-spark')];
    const embers = [...master.querySelectorAll('.di-badge-ember')];
    expect(sparks).toHaveLength(4);
    expect(embers).toHaveLength(6);
    const clocks = [master, ...sparks, ...embers].map(clock);
    expect(new Set(clocks).size).toBe(11);
    // A chip that neither flows nor flashes has no clock of its own.
    expect((major as HTMLElement).style.cssText).toBe('');
    expect((silver as HTMLElement).style.cssText).toBe('');
    expect(
      silver.querySelectorAll('[class$=ember], [class$=spark]'),
    ).toHaveLength(0);
  });

  it('draws Self-made in place of Major, with the share in its note', () => {
    const row = draw({uploads: 7_424, posts: 10_957, characters: 104})!;
    const [first, ...rest] = [...row.children];
    expect(first.className).toBe('di-badge di-badge--selfmade');
    expect((first as HTMLElement).dataset.badge).toBe('major');
    expect(first.querySelector('.di-badge-chip')!.textContent).toBe(
      'Self-made',
    );
    expect(first.querySelector('.di-badge-note')!.textContent).toBe(
      'Self-made Major: 50%+ of the posts of a character with 10,000+. Hakurei Reimu: 7,424 of 10,957 (67%).',
    );
    // Major's sparks, and a clock for the flowing colour and the crown.
    expect(first.querySelectorAll('.di-badge-spark')).toHaveLength(4);
    expect(
      (first as HTMLElement).style.getPropertyValue('--di-badge-round'),
    ).not.toBe('');
    // The others as before: still three badges.
    expect(rest.map(b => b.className)).toEqual([
      'di-badge di-badge--diamond',
      'di-badge di-badge--master',
    ]);
  });

  it('draws the original badge, with a signature character or without', () => {
    const original = {uploads: 94_660, total: 293_026};
    const alone = createBadges({original})!;
    expect([...alone.children].map(b => b.className)).toEqual([
      'di-badge di-badge--original',
    ]);
    const badge = alone.children[0] as HTMLElement;
    expect(badge.querySelector('.di-badge-chip')!.textContent).toBe('Original');
    expect(badge.querySelector('.di-badge-note')!.textContent).toBe(
      'Original: 1,000+ uploads of original works, 25%+ of all uploads. 94,660 of 293,026 (32%).',
    );
    // Still: no effect and no clock.
    expect(badge.style.cssText).toBe('');
    expect(
      createBadges({
        signature: {...reimu, character: 'hakurei_reimu'},
        original,
      })!.children,
    ).toHaveLength(4);
  });

  it('is left out when no badge is earned', () => {
    expect(draw({uploads: 240, posts: 900, characters: 2})).toBeNull();
  });

  it('opens a note by a tap, one at a time, and closes with the popover', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('hover: none'),
    }));
    const row = draw()!;
    document.body.append(row);
    const [major, master] = [...row.children] as HTMLElement[];
    const open = () =>
      [...row.children].filter(b => b.classList.contains('di-badge--open'));
    major.click();
    expect(open()).toEqual([major]);
    master.click();
    expect(open()).toEqual([master]);
    master.click();
    expect(open()).toEqual([]);
    major.click();
    closeTapTooltips(document.body);
    expect(open()).toEqual([]);
  });
});
