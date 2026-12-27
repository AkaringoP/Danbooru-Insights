// @vitest-environment jsdom
/**
 * At a glance's tag card: what it shows, and when it opens and closes (a
 * resting mouse, a keyboard focus, a first tap on a touch screen).
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {TagRankCardData} from '../../../src/core/tag-uploader-rank';
import {
  RANK_TAG_ATTR,
  attachTagRankCards,
  renderTagRankCard,
} from '../../../src/ui/tag-rank-card';

const okCard: TagRankCardData = {
  tag: 'tag_a',
  tagPosts: 2000,
  userPosts: 50,
  ranking: {
    state: 'ok',
    topPosts: 400,
    lines: [
      {kind: 'row', row: {rank: 1, name: 'top one', posts: 400, isUser: false}},
      {kind: 'gap'},
      {kind: 'outside', name: 'Some User', posts: 50, limit: 200},
    ],
  },
};

function setup(touch = false) {
  window.matchMedia = vi.fn().mockReturnValue({matches: touch});
  const box = document.createElement('div');
  const link = document.createElement('a');
  link.href = '/posts?tags=x';
  link.textContent = 'tag a';
  link.setAttribute(RANK_TAG_ATTR, 'tag_a');
  box.appendChild(link);
  document.body.appendChild(box);
  const load = vi.fn(async () => okCard);
  const handle = attachTagRankCards(box, {load});
  return {box, link, load, handle};
}

const card = () => document.getElementById('di-tag-rank-card');

describe('tag rank card', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.textContent = '';
  });

  it('shows the share, the rows, a gap and the user outside the list', () => {
    const el = document.createElement('div');
    renderTagRankCard(el, 'tag a', okCard);
    expect(el.querySelector('.di-trc-card-share')?.textContent).toBe(
      "2.5% of the tag's 2,000 posts (50)",
    );
    const pos = [...el.querySelectorAll('.di-trc-pos')].map(n => n.textContent);
    expect(pos).toEqual(['1', '>200']);
    expect(el.querySelectorAll('.di-trc-gap')).toHaveLength(1);
    expect(el.querySelector('.di-trc-row--me .di-trc-name')?.textContent).toBe(
      'Some User',
    );
  });

  it('says why a ranking is missing', () => {
    const el = document.createElement('div');
    renderTagRankCard(el, 't', {...okCard, ranking: {state: 'locked'}});
    expect(el.textContent).toContain('need a login');
    renderTagRankCard(el, 't', {...okCard, ranking: {state: 'failed'}});
    expect(el.textContent).toContain('could not return');
  });

  it('opens after the mouse rests on the link and closes after it leaves', async () => {
    const {link, load} = setup();
    link.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    await vi.advanceTimersByTimeAsync(299);
    expect(card()).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(card()).not.toBeNull();
    expect(load).toHaveBeenCalledWith('tag_a');
    expect(link.getAttribute('aria-describedby')).toBe('di-tag-rank-card');
    expect(card()?.textContent).toContain('top one');
    link.dispatchEvent(
      new MouseEvent('mouseout', {bubbles: true, relatedTarget: document.body}),
    );
    await vi.advanceTimersByTimeAsync(150);
    expect(card()).toBeNull();
    expect(link.hasAttribute('aria-describedby')).toBe(false);
  });

  it('stays open while the pointer is on the card', async () => {
    const {link} = setup();
    link.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    await vi.advanceTimersByTimeAsync(300);
    link.dispatchEvent(new MouseEvent('mouseout', {bubbles: true}));
    card()?.dispatchEvent(new MouseEvent('mouseenter'));
    await vi.advanceTimersByTimeAsync(500);
    expect(card()).not.toBeNull();
    card()?.dispatchEvent(new MouseEvent('mouseleave'));
    await vi.advanceTimersByTimeAsync(150);
    expect(card()).toBeNull();
  });

  it('closes on Escape and when the widget goes', async () => {
    const {link, handle} = setup();
    link.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    await vi.advanceTimersByTimeAsync(300);
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    expect(card()).toBeNull();
    link.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    await vi.advanceTimersByTimeAsync(300);
    handle.destroy();
    expect(card()).toBeNull();
  });

  it('keeps Escape from what holds the card, and lets the next one through', async () => {
    const {link} = setup();
    // The dashboard and the pinned popover close on Escape, on `document`.
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    const escape = () =>
      link.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}),
      );
    try {
      link.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      await vi.advanceTimersByTimeAsync(300);
      expect(card()).not.toBeNull();
      escape();
      expect(card()).toBeNull();
      expect(outer).not.toHaveBeenCalled();
      // With no card open the key is the dashboard's again.
      escape();
      expect(outer).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', outer);
    }
  });

  it('opens on the first tap and lets the second follow the link', async () => {
    const {link} = setup(true);
    const first = new MouseEvent('click', {bubbles: true, cancelable: true});
    link.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(true);
    expect(card()).not.toBeNull();
    const second = new MouseEvent('click', {bubbles: true, cancelable: true});
    link.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
    document.body.dispatchEvent(new MouseEvent('click', {bubbles: true}));
    expect(card()).toBeNull();
  });

  it('follows the link on a tap on the card, which keeps the focus', () => {
    const {link} = setup(true);
    link.click();
    const followed: boolean[] = [];
    link.addEventListener('click', e => followed.push(e.defaultPrevented));
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    const hint = card()!.querySelector<HTMLElement>('.di-tap-hint')!;
    hint.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    hint.click();
    expect(followed).toEqual([false]);
  });

  it('leaves a mouse click on the card alone', async () => {
    const {link} = setup();
    link.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
    await vi.advanceTimersByTimeAsync(300);
    const followed = vi.fn();
    link.addEventListener('click', followed);
    card()!.click();
    expect(followed).not.toHaveBeenCalled();
  });
});
