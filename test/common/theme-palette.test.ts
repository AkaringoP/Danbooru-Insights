// @vitest-environment jsdom

import {afterEach, describe, expect, it} from 'vitest';
import {injectGlobalStyles} from '../../src/styles';
import {resolveEffectiveDashboardTheme} from '../../src/ui/theme-palette';

const setPageTheme = (theme: string | null): void => {
  if (theme === null) {
    document.body.removeAttribute('data-current-user-theme');
  } else {
    document.body.setAttribute('data-current-user-theme', theme);
  }
};

describe('resolveEffectiveDashboardTheme', () => {
  afterEach(() => setPageTheme(null));

  // Danbooru's `enum :theme` (app/models/user.rb); `auto` is replaced on
  // the page by one of the others before any userscript runs.
  it.each([
    ['dark', 'dark'],
    ['halloween_night', 'dark'],
    ['christmas_night', 'dark'],
    ['light', 'light'],
    ['pumpkin_spice', 'light'],
    ['candy_cane', 'light'],
    ['auto', 'light'],
    ['a_theme_added_later', 'light'],
  ] as const)('auto follows the page theme: %s → %s', (pageTheme, expected) => {
    setPageTheme(pageTheme);
    expect(resolveEffectiveDashboardTheme('auto')).toBe(expected);
  });

  it.each(['dark', 'halloween_night', 'christmas_night'])(
    "the status lines take the dark themes' colours: %s",
    theme => {
      injectGlobalStyles();
      const css = [...document.querySelectorAll('style')]
        .map(style => style.textContent)
        .join('\n');
      const [, themes] =
        /body:is\(([^)]*)\)\s*:is\(#danbooru-grass-modal-header-status/.exec(
          css,
        ) ?? [];
      expect(themes).toContain(`[data-current-user-theme="${theme}"]`);
    },
  );

  it('auto is light on a page without the attribute', () => {
    setPageTheme(null);
    expect(resolveEffectiveDashboardTheme('auto')).toBe('light');
  });

  it('an explicit preference wins over the page theme', () => {
    setPageTheme('halloween_night');
    expect(resolveEffectiveDashboardTheme('light')).toBe('light');
    setPageTheme('pumpkin_spice');
    expect(resolveEffectiveDashboardTheme('dark')).toBe('dark');
  });
});
