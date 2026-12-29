/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {showApprovalsDetail} from '../../src/ui/approval-detail-popover';
import {hidePostHoverCard} from '../../src/ui/post-hover-card';
import type {Database} from '../../src/core/database';
import type {DanbooruPost} from '../../src/types';

const DAY = '2026-01-02';
const ids = (n: number) => Array.from({length: n}, (_, i) => 5000 + i);

/** Boxes jsdom does not lay out: by element id, or its class. */
let boxes: Record<string, Partial<DOMRect>> = {};

async function show(
  posts: number[] | null | undefined,
  {x = 100, y = 200, fetchPost = undefined as unknown} = {},
) {
  const get = vi.fn(async () =>
    posts === undefined ? undefined : {post_list: posts},
  );
  await showApprovalsDetail(
    {approvals_detail: {get}} as unknown as Database,
    DAY,
    42,
    {pageX: x, pageY: y} as MouseEvent,
    fetchPost as (id: number) => Promise<DanbooruPost | null>,
  );
  const pop = document.getElementById('danbooru-approvals-popover')!;
  const links = () =>
    [...pop.querySelectorAll<HTMLElement>('.post-link')].map(
      a => a.textContent,
    );
  const press = (selector: string) =>
    pop.querySelector<HTMLElement>(selector)!.click();
  return {pop, get, links, press};
}

describe('the popover of a day of approvals', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    boxes = {};
    // A mouse, not a touch screen (which gets no hover cards).
    vi.stubGlobal('matchMedia', () => ({matches: false}));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const box = boxes[this.id] ?? boxes[this.className] ?? {};
        return {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          ...box,
        } as DOMRect;
      },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lists the posts, and searches the page shown', async () => {
    const {pop, get, links} = await show([11, 22]);
    expect(get).toHaveBeenCalledWith(`42_${DAY}`);
    expect(pop.style.display).toBe('block');
    expect(pop.querySelector('.header-title')!.textContent).toBe(
      `${DAY} Approvals (2)`,
    );
    expect(links()).toEqual(['#11', '#22']);
    expect(pop.querySelector('.gallery-btn')!.getAttribute('href')).toBe(
      '/posts?tags=id:11,22',
    );
  });

  it('stays closed for a day without posts or without a record', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const posts of [undefined, null, []]) {
      const {pop} = await show(posts);
      expect(pop.style.display).toBe('');
      expect(pop.innerHTML).toBe('');
    }
  });

  it('turns pages of a hundred', async () => {
    const {pop, links, press} = await show(ids(250));
    const at = () => pop.querySelector('.pagination span')!.textContent;
    const off = (id: string) =>
      pop.querySelector<HTMLButtonElement>(id)!.disabled;
    expect([at(), links().length, off('#popover-prev')]).toEqual([
      '1 / 3',
      100,
      true,
    ]);
    press('#popover-next');
    press('#popover-next');
    expect([at(), links().length, off('#popover-next')]).toEqual([
      '3 / 3',
      50,
      true,
    ]);
    expect(links()[0]).toBe('#5200');
    press('#popover-prev');
    expect(at()).toBe('2 / 3');
  });

  it('stands beside the pointer, inside the window', async () => {
    const size = {width: 300, height: 200};
    boxes['danbooru-approvals-popover'] = size;
    const place = async (x: number, y: number) => {
      const {pop} = await show([1], {x, y});
      return [pop.style.left, pop.style.top];
    };
    expect(await place(100, 200)).toEqual(['110px', '180px']);
    // To the pointer's left and above it, at the window's far corner.
    expect(await place(1000, 760)).toEqual(['690px', '550px']);
    // Never past the window's near edges.
    expect(await place(0, 0)).toEqual(['10px', '10px']);
  });

  it('closes by its × and by a press outside', async () => {
    const {pop, press} = await show([1]);
    press('.close-btn');
    expect(pop.style.display).toBe('none');

    await show([1]);
    vi.advanceTimersByTime(100);
    const down = (el: Element) =>
      el.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}));
    down(pop.firstElementChild!);
    expect(pop.style.display).toBe('block');
    down(document.body);
    expect(pop.style.display).toBe('none');
  });

  describe("a post's card", () => {
    const post = (more: Partial<DanbooruPost> = {}) =>
      ({
        id: 7,
        created_at: '2026-01-02T03:04:05Z',
        score: 12,
        fav_count: 34,
        rating: 'q',
        tag_string_artist: 'some_artist other',
        tag_string_copyright: '',
        tag_string_character: 'hatsune_miku',
        preview_file_url: 'https://cdn.donmai.us/7.jpg',
        ...more,
      }) as unknown as DanbooruPost;
    const card = () => document.getElementById('di-post-hover-card');
    const hover = async (link: Element, ms = 100) => {
      link.dispatchEvent(new Event('mouseenter'));
      await vi.advanceTimersByTimeAsync(ms);
    };
    // The cards are kept for the page: each test takes ids of its own.
    let next = 9000;
    const open = async (answer: () => Promise<DanbooruPost | null>) => {
      const fetchPost = vi.fn(answer);
      const id = next++;
      const {pop, press} = await show([id], {fetchPost});
      return {pop, press, fetchPost, link: pop.querySelector('.post-link')!};
    };

    it('comes after the pointer rests, and is asked for once', async () => {
      const {link, fetchPost} = await open(async () => post());
      await hover(link, 99);
      expect(fetchPost).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(card()!.style.display).toBe('block');
      const text = card()!.textContent!.replace(/\s+/g, ' ');
      expect(text).toContain('Post #7');
      expect(text).toContain('2026-01-02');
      expect(text).toContain('Score: 12');
      expect(text).toContain('Rating: Questionable');
      expect(text).toContain('Artist: some artist');
      expect(text).toContain('Character: Hatsune Miku');
      expect(text).not.toContain('Copyright:');
      expect(card()!.querySelector('img')!.src).toContain('7.jpg');
      link.dispatchEvent(new Event('mouseleave'));
      expect(card()!.style.display).toBe('none');
      await hover(link);
      expect(card()!.style.display).toBe('block');
      expect(fetchPost).toHaveBeenCalledTimes(1);
    });

    it('is not asked for when the pointer only passes', async () => {
      const {link, fetchPost} = await open(async () => post());
      await hover(link, 50);
      link.dispatchEvent(new Event('mouseleave'));
      await vi.advanceTimersByTimeAsync(200);
      expect(fetchPost).not.toHaveBeenCalled();
    });

    it('does not open when its answer comes after the pointer left', async () => {
      let answer = (_: DanbooruPost | null) => {};
      const {link} = await open(() => new Promise(r => (answer = r)));
      await hover(link);
      link.dispatchEvent(new Event('mouseleave'));
      answer(post());
      await vi.advanceTimersByTimeAsync(0);
      expect(card()?.style.display ?? 'none').toBe('none');
    });

    it('asks again for a post that did not come', async () => {
      const {link, fetchPost} = await open(async () => null);
      await hover(link);
      expect(card()?.style.display ?? 'none').toBe('none');
      await hover(link);
      expect(fetchPost).toHaveBeenCalledTimes(2);
    });

    it('asks again after a request that threw', async () => {
      const answers = [Promise.reject(new Error('lost')), post()];
      answers.forEach(a => void Promise.resolve(a).catch(() => {}));
      const {link, fetchPost} = await open(async () => answers.shift()!);
      await hover(link);
      expect(card()?.style.display ?? 'none').toBe('none');
      await hover(link);
      expect(fetchPost).toHaveBeenCalledTimes(2);
      expect(card()!.style.display).toBe('block');
    });

    it('writes what is missing as unknown, and markup as text', async () => {
      const {link} = await open(async () =>
        post({
          created_at: undefined,
          score: undefined,
          fav_count: undefined,
          rating: undefined,
          tag_string_artist: '<b>x</b>',
          tag_string_character: '',
          preview_file_url: undefined,
        }),
      );
      await hover(link);
      expect(card()!.textContent).toMatch(/Post #7\s*\?\s*Score/);
      expect(card()!.textContent).toContain('Score: ?');
      expect(card()!.textContent).toContain('<b>x</b>');
      expect(card()!.querySelector('b, img')).toBeNull();
    });

    it('stands on the side of the popover with room', async () => {
      const {link} = await open(async () => post());
      const place = async (pop: Partial<DOMRect>, top: number) => {
        boxes['di-post-hover-card'] = {width: 300, height: 120};
        boxes['danbooru-approvals-popover'] = pop;
        boxes['post-link'] = {top};
        await hover(link);
        return [card()!.style.left, card()!.style.top];
      };
      // The window is 1024 by 768.
      expect(await place({left: 100, right: 400}, 50)).toEqual([
        '410px',
        '50px',
      ]);
      expect(await place({left: 600, right: 900}, 740)).toEqual([
        '290px',
        '640px',
      ]);
      // Room on neither: the wider side, kept inside the window.
      expect(await place({left: 100, right: 800}, -30)).toEqual([
        '716px',
        '8px',
      ]);
      expect(await place({left: 250, right: 1000}, 50)).toEqual([
        '8px',
        '50px',
      ]);
    });

    it('goes with the popover', async () => {
      const {link, press} = await open(async () => post());
      await hover(link);
      press('.close-btn');
      expect(card()!.style.display).toBe('none');
      hidePostHoverCard();
      expect(card()!.style.display).toBe('none');
    });
  });
});
