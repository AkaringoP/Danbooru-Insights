// @vitest-environment jsdom
import {describe, it, expect} from 'vitest';
import {escapeHtml} from '../../../src/utils';
import {
  processSlices,
  renderPieLegend,
} from '../../../src/apps/user-widgets/pie-render';

describe('escapeHtml', () => {
  it('escapes markup', () => {
    expect(escapeHtml('<b>a & b</b>')).toBe('&lt;b&gt;a &amp; b&lt;/b&gt;');
  });

  it('escapes both kinds of quote, for attribute values', () => {
    expect(escapeHtml('a"b\'c')).toBe('a&quot;b&#39;c');
  });

  it('reads back as the text it was given', () => {
    const text = "x\" y='1' <i>&amp;";
    const el = document.createElement('div');
    el.innerHTML = `<span title="${escapeHtml(text)}">${escapeHtml(text)}</span>`;
    const span = el.firstElementChild!;
    expect(span.getAttribute('title')).toBe(text);
    expect(span.textContent).toBe(text);
    expect(span.attributes).toHaveLength(1);
  });
});

describe('pie legend', () => {
  it('keeps a tag name with a quote inside the title it is written in', () => {
    const tag = 'a"_style="color:red"_data-x="1';
    for (const tab of ['copyright', 'character', 'artist']) {
      const legendDiv = document.createElement('div');
      const slices = processSlices(
        [
          {
            name: tag.replace(/_/g, ' '),
            tagName: tag,
            count: 5,
            frequency: 1,
          },
        ] as never,
        tab,
      );
      renderPieLegend({
        legendDiv,
        processedData: slices,
        currentPieTab: tab,
        pctFor: () => '100%',
        normalizedName: 'bob',
      } as never);
      const link = legendDiv.querySelector('a.di-pie-legend-link')!;
      expect(link, tab).not.toBeNull();
      expect(link.hasAttribute('style'), tab).toBe(false);
      expect(link.hasAttribute('data-x'), tab).toBe(false);
      expect(link.getAttribute('title'), tab).toContain('"');
    }
  });
});
