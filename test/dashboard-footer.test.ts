// @vitest-environment jsdom
// (escapeHtml builds a DOM element.)
import {describe, expect, it} from 'vitest';
import {dashboardFooterHtml} from '../src/ui/dashboard-footer';

describe('dashboardFooterHtml', () => {
  it('has no note line unless one is given (the user dashboard)', () => {
    expect(dashboardFooterHtml()).not.toContain('di-dashboard-footer-note');
  });

  it('names the author without a link: the version alone is one', () => {
    const footer = document.createElement('div');
    footer.innerHTML = dashboardFooterHtml();
    expect(footer.textContent).toContain('made by AkaringoP');
    expect(footer.querySelectorAll('a')).toHaveLength(1);
    expect(footer.querySelector('a')?.textContent).toContain(
      'DanbooruInsights v',
    );
  });

  it('adds the note as escaped text (the tag dashboard UTC line)', () => {
    const html = dashboardFooterHtml('Months are UTC <b>calendar</b> months');
    expect(html).toContain('di-dashboard-footer-note');
    expect(html).toContain('Months are UTC &lt;b&gt;calendar&lt;/b&gt; months');
  });
});
