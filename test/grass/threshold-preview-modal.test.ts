/**
 * @vitest-environment jsdom
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {showThresholdPreviewModal} from '../../src/ui/threshold-preview-modal';
import type {Threshold4} from '../../src/types';

function open(themeKey = 'light') {
  const onApply = vi.fn();
  const proposed: Threshold4 = [1, 8, 10, 40];
  showThresholdPreviewModal({
    metric: 'approvals',
    current: [1, 5, 12, 30],
    proposed,
    themeKey,
    onApply,
  });
  const modal = document.querySelector<HTMLElement>('.di-tt-modal-backdrop')!;
  const button = (label: string) =>
    [...modal.querySelectorAll('button')].find(b => b.textContent === label)!;
  return {modal, onApply, proposed, button};
}

const isOpen = () => !!document.querySelector('.di-tt-modal-backdrop');

describe('the auto-tune preview', () => {
  beforeEach(() => document.body.replaceChildren());

  it('sets each level now beside the one proposed', () => {
    const {modal, button} = open();
    expect(modal.textContent).toContain('Auto-tune Approvals');
    const rows = [
      ...modal.querySelectorAll(
        '.di-tt-modal-trow:not(.di-tt-modal-trow-head)',
      ),
    ].map(r => [...r.children].slice(1).map(c => c.textContent));
    expect(rows).toEqual([
      ['Level 1 (≥1)', '1', '=', '1'],
      ['Level 2 (P40)', '5', '↑', '8'],
      ['Level 3 (P70)', '12', '↓', '10'],
      ['Level 4 (P90)', '30', '↑', '40'],
    ]);
    expect(modal.querySelectorAll('.di-tt-modal-trow-unchanged')).toHaveLength(
      1,
    );
    expect(document.activeElement).toBe(button('Apply'));
  });

  it('takes the palette of the theme', () => {
    expect(open('ocean').modal.style.getPropertyValue('--di-bg')).toBe(
      '#1a1a2e',
    );
  });

  it('applies the proposal and closes', () => {
    const {button, onApply, proposed} = open();
    button('Apply').click();
    expect(onApply).toHaveBeenCalledExactlyOnceWith(proposed);
    expect(isOpen()).toBe(false);
  });

  it('closes without applying by Cancel, Escape or the backdrop', () => {
    const ways: ((o: ReturnType<typeof open>) => void)[] = [
      o => o.button('Cancel').click(),
      () =>
        document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'})),
      o => o.modal.click(),
    ];
    for (const close of ways) {
      const opened = open();
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'a'}));
      opened.modal.querySelector<HTMLElement>('.di-tt-modal-body')!.click();
      expect(isOpen()).toBe(true);
      close(opened);
      expect(isOpen()).toBe(false);
      expect(opened.onApply).not.toHaveBeenCalled();
    }
  });

  it('keeps its clicks from what is under it', () => {
    const outside = vi.fn();
    document.addEventListener('click', outside);
    const {modal} = open();
    modal.querySelector<HTMLElement>('.di-tt-modal')!.click();
    modal.click();
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener('click', outside);
  });
});
