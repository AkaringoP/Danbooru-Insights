// @vitest-environment jsdom
/**
 * The layout editor's widget card: where it goes, and when it opens and
 * closes (a resting mouse, a keyboard focus, an ⓘ tap).
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  attachWidgetPreviews,
  HOVER_DELAY_MS,
  placeWidgetPreview,
  widgetPreviewWidth,
} from '../src/ui/layout-editor-preview';

const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  }) as DOMRect;

describe('placeWidgetPreview', () => {
  const card = {width: 420, height: 300};
  const viewport = {width: 1600, height: 900};

  it('goes left of the editor, level with the row', () => {
    const at = placeWidgetPreview(
      rect(1000, 100, 300, 500),
      rect(1010, 200, 280, 30),
      card,
      viewport,
    );
    expect(at).toEqual({top: 200, left: 1000 - 8 - 420});
  });

  it('goes right of the editor when the left has no room', () => {
    const at = placeWidgetPreview(
      rect(100, 100, 300, 500),
      rect(110, 200, 280, 30),
      card,
      viewport,
    );
    expect(at).toEqual({top: 200, left: 408});
  });

  it('stays inside the window at the bottom', () => {
    const at = placeWidgetPreview(
      rect(1000, 100, 300, 800),
      rect(1010, 850, 280, 30),
      card,
      viewport,
    );
    expect(at.top).toBe(900 - 300 - 8);
  });

  it('goes under the row on a narrow screen, above it when it does not fit', () => {
    const phone = {width: 390, height: 800};
    const small = {width: 374, height: 300};
    const editor = rect(8, 50, 374, 600);
    expect(
      placeWidgetPreview(editor, rect(16, 100, 358, 30), small, phone),
    ).toEqual({top: 138, left: 8});
    expect(
      placeWidgetPreview(editor, rect(16, 600, 358, 30), small, phone),
    ).toEqual({top: 600 - 8 - 300, left: 8});
  });
});

describe('widgetPreviewWidth', () => {
  it('keeps the full width where a side has room', () => {
    expect(widgetPreviewWidth({left: 1000, right: 1300}, 1600)).toBe(422);
  });

  it('narrows to the room beside the editor', () => {
    expect(widgetPreviewWidth({left: 422, right: 920}, 1280)).toBe(406);
  });

  it('keeps the full width where neither side takes a readable card', () => {
    expect(widgetPreviewWidth({left: 124, right: 430}, 412)).toBe(422);
  });
});

describe('attachWidgetPreviews', () => {
  let editor: HTMLElement;
  let list: HTMLElement;
  let detach: () => void;

  const stubHover = (hoverNone: boolean) =>
    vi.stubGlobal(
      'matchMedia',
      vi.fn((q: string) => ({matches: q === '(hover: none)' && hoverNone})),
    );

  const build = () => {
    editor = document.createElement('div');
    list = document.createElement('ul');
    for (const id of ['glance', 'pie']) {
      const li = document.createElement('li');
      li.dataset.id = id;
      const input = document.createElement('input');
      input.type = 'checkbox';
      const moves = document.createElement('span');
      moves.className = 'di-layout-editor-moves';
      li.append(input, moves);
      list.append(li);
    }
    editor.append(list);
    document.body.append(editor);
    detach = attachWidgetPreviews(editor, list, id => ({
      title: id === 'pie' ? 'Distribution' : 'At a glance',
      icon: '🥧',
      description: `About ${id}`,
      picture: 'data:image/webp;base64,AAAA',
      lockedMessage: id === 'pie' ? 'Locked for now.' : undefined,
    }));
  };
  const row = (id: string) =>
    list.querySelector<HTMLElement>(`li[data-id="${id}"]`)!;
  const card = () => document.getElementById('di-layout-preview')!;

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    detach();
    editor.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('with a mouse', () => {
    beforeEach(() => {
      stubHover(false);
      build();
    });

    it('opens after the mouse rests on a row, not before', () => {
      row('glance').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      vi.advanceTimersByTime(HOVER_DELAY_MS - 1);
      expect(card().hidden).toBe(true);
      vi.advanceTimersByTime(1);
      expect(card().hidden).toBe(false);
      expect(card().textContent).toContain('About glance');
      expect(card().querySelector('img')?.getAttribute('alt')).toBe('');
      expect(
        row('glance').querySelector('input')!.getAttribute('aria-describedby'),
      ).toBe('di-layout-preview');
    });

    it('does not open for a mouse passing over', () => {
      row('glance').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      vi.advanceTimersByTime(100);
      list.dispatchEvent(new MouseEvent('mouseleave'));
      vi.advanceTimersByTime(1000);
      expect(card().hidden).toBe(true);
    });

    it('moves to another row at once, and closes after leaving the list', () => {
      row('glance').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      vi.advanceTimersByTime(HOVER_DELAY_MS);
      row('pie').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      expect(card().textContent).toContain('About pie');
      expect(card().textContent).toContain('🔒 Locked for now.');
      expect(
        row('glance').querySelector('input')!.hasAttribute('aria-describedby'),
      ).toBe(false);
      list.dispatchEvent(new MouseEvent('mouseleave'));
      vi.advanceTimersByTime(149);
      expect(card().hidden).toBe(false);
      vi.advanceTimersByTime(1);
      expect(card().hidden).toBe(true);
    });

    it('adds no ⓘ buttons', () => {
      expect(list.querySelector('.di-layout-editor-info')).toBeNull();
    });

    it('closes on a scroll, and the teardown removes the card', () => {
      row('glance').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      vi.advanceTimersByTime(HOVER_DELAY_MS);
      window.dispatchEvent(new Event('scroll'));
      expect(card().hidden).toBe(true);
      detach();
      expect(document.getElementById('di-layout-preview')).toBeNull();
      detach = () => {};
    });
  });

  describe('with a keyboard', () => {
    beforeEach(() => {
      stubHover(false);
      build();
    });

    it('opens at once on a keyboard focus and closes when the focus leaves', () => {
      const input = row('pie').querySelector('input')!;
      const matches = vi
        .spyOn(input, 'matches')
        .mockImplementation(q => q === ':focus-visible');
      input.dispatchEvent(new FocusEvent('focusin', {bubbles: true}));
      expect(card().hidden).toBe(false);
      expect(card().textContent).toContain('About pie');
      const elsewhere = document.createElement('button');
      editor.append(elsewhere);
      input.dispatchEvent(
        new FocusEvent('focusout', {bubbles: true, relatedTarget: elsewhere}),
      );
      expect(card().hidden).toBe(true);
      matches.mockRestore();
    });

    it('stays open when the focus is only dropped (a tap on the card)', () => {
      const input = row('pie').querySelector('input')!;
      vi.spyOn(input, 'matches').mockImplementation(
        q => q === ':focus-visible',
      );
      input.dispatchEvent(new FocusEvent('focusin', {bubbles: true}));
      input.dispatchEvent(
        new FocusEvent('focusout', {bubbles: true, relatedTarget: null}),
      );
      expect(card().hidden).toBe(false);
    });

    it('does not open on a mouse press focus', () => {
      const input = row('pie').querySelector('input')!;
      input.dispatchEvent(new FocusEvent('focusin', {bubbles: true}));
      expect(card().hidden).toBe(true);
    });
  });

  describe('on a touch screen', () => {
    beforeEach(() => {
      stubHover(true);
      build();
    });

    it('gives each row an ⓘ that opens and closes its card', () => {
      const info = row('glance').querySelector<HTMLButtonElement>(
        'button.di-layout-editor-info',
      )!;
      expect(info.getAttribute('aria-label')).toBe('About At a glance');
      expect(info.nextElementSibling?.className).toBe('di-layout-editor-moves');
      info.click();
      expect(card().hidden).toBe(false);
      expect(info.getAttribute('aria-expanded')).toBe('true');
      info.click();
      expect(card().hidden).toBe(true);
      expect(info.getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on a tap on the card itself, the editor staying open', () => {
      row('pie').querySelector<HTMLButtonElement>('button')!.click();
      card().querySelector('p')!.click();
      expect(card().hidden).toBe(true);
      expect(editor.isConnected).toBe(true);
    });

    it('closes on a tap on a row, without switching or moving it', () => {
      const arrow = document.createElement('button');
      const moved = vi.fn();
      arrow.addEventListener('click', moved);
      row('glance').querySelector('.di-layout-editor-moves')!.append(arrow);
      const open = () =>
        row('pie')
          .querySelector<HTMLButtonElement>('button.di-layout-editor-info')!
          .click();

      open();
      const input = row('glance').querySelector('input')!;
      input.click();
      expect(card().hidden).toBe(true);
      expect(input.checked).toBe(false);

      open();
      arrow.click();
      expect(card().hidden).toBe(true);
      expect(moved).not.toHaveBeenCalled();

      open();
      row('glance').click();
      expect(card().hidden).toBe(true);

      // With no card open, the row's controls act as usual.
      input.click();
      expect(input.checked).toBe(true);
      arrow.click();
      expect(moved).toHaveBeenCalledOnce();
    });

    it("moves to another row's card on its ⓘ", () => {
      const info = (id: string) =>
        row(id).querySelector<HTMLButtonElement>(
          'button.di-layout-editor-info',
        )!;
      info('pie').click();
      info('glance').click();
      expect(card().hidden).toBe(false);
      expect(info('glance').getAttribute('aria-expanded')).toBe('true');
      expect(info('pie').getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on a tap elsewhere in the editor, which still acts', () => {
      const done = document.createElement('button');
      const clicked = vi.fn();
      done.addEventListener('click', clicked);
      editor.append(done);
      row('pie').querySelector<HTMLButtonElement>('button')!.click();
      done.click();
      expect(card().hidden).toBe(true);
      expect(clicked).toHaveBeenCalledOnce();
    });

    it('ignores the mouse events a tap leaves behind', () => {
      row('glance').dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
      vi.advanceTimersByTime(HOVER_DELAY_MS);
      expect(card().hidden).toBe(true);
    });
  });
});
