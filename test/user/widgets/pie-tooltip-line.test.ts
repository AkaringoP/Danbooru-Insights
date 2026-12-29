/**
 * @vitest-environment jsdom
 */
import {describe, expect, it} from 'vitest';
import {buildSliceTooltipHtml} from '../../../src/apps/user-widgets/pie-render';
import type {PieDetails} from '../../../src/apps/user-analytics-data';

const line = (details: object, currentPieTab = 'copyright') => {
  const host = document.createElement('div');
  host.innerHTML = buildSliceTooltipHtml({
    details: {kind: 'tag', ...details} as PieDetails,
    color: '#123456',
    label: 'Touhou',
    currentPieTab,
    percentage: '12.5%',
  });
  const lines = host.querySelectorAll('.di-pie-tip-line');
  expect(lines).toHaveLength(1);
  return lines[0].textContent;
};

describe('pie slice tooltip line', () => {
  it('says the share and the count, one upload in the singular', () => {
    expect(line({count: 1200})).toBe('12.5% · 1,200 uploads');
    expect(line({count: 1})).toBe('12.5% · 1 upload');
    expect(line({kind: 'rating', count: 40}, 'rating')).toBe(
      '12.5% · 40 uploads',
    );
  });

  it('marks an estimate, both its numbers', () => {
    expect(line({count: 40, estimated: true})).toBe('≈12.5% · ≈40 uploads');
  });

  it('leaves out a count it does not have, and that of Others', () => {
    expect(line({count: 0})).toBe('12.5%');
    expect(line({count: 30, isOther: true})).toBe('12.5%');
  });

  it('has the colour in a swatch and not on the name', () => {
    const host = document.createElement('div');
    host.innerHTML = buildSliceTooltipHtml({
      details: {kind: 'tag', count: 2} as PieDetails,
      color: '#123456',
      label: 'Touhou',
      currentPieTab: 'copyright',
      percentage: '12.5%',
    });
    const label = host.querySelector<HTMLElement>('.di-pie-tip-label');
    expect(label?.textContent).toBe('Touhou');
    expect(label?.style.color).toBe('');
    expect(
      host.querySelector<HTMLElement>('.di-pie-tip-swatch')?.style.background,
    ).toBe('rgb(18, 52, 86)');
  });

  it('counts posts on the favorites pie', () => {
    expect(line({count: 3}, 'fav_copyright')).toBe('12.5% · 3 posts');
  });
});
