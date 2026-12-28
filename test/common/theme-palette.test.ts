// @vitest-environment jsdom

import {afterEach, describe, expect, it} from 'vitest';
import {injectGlobalStyles} from '../../src/styles';
import {
  markPageTheme,
  resolveEffectiveDashboardTheme,
} from '../../src/ui/theme-palette';

const setPageTheme = (theme: string | null): void => {
  if (theme === null) {
    document.body.removeAttribute('data-current-user-theme');
  } else {
    document.body.setAttribute('data-current-user-theme', theme);
  }
};

/** Danbooru's stylesheet, as far as it says which themes are dark. */
const addDanbooruSheet = (...dark: string[]): void => {
  const style = document.createElement('style');
  style.textContent =
    '[data-current-user-theme] { --theme-background: light; }' +
    dark
      .map(
        t => `[data-current-user-theme="${t}"] { --theme-background: dark; }`,
      )
      .join('');
  document.head.append(style);
};

describe('the page theme', () => {
  afterEach(() => {
    setPageTheme(null);
    document.head.innerHTML = '';
    document.body.removeAttribute('data-di-page-theme');
  });

  it("follows Danbooru's own word, whatever the theme is called", () => {
    addDanbooruSheet('dark', 'a_dark_theme_added_later');
    setPageTheme('a_dark_theme_added_later');
    expect(resolveEffectiveDashboardTheme('auto')).toBe('dark');
    setPageTheme('a_light_theme_added_later');
    expect(resolveEffectiveDashboardTheme('auto')).toBe('light');
    // Before the names known here: Danbooru could draw one of them light.
    setPageTheme('halloween_night');
    expect(resolveEffectiveDashboardTheme('auto')).toBe('light');
  });

  it("gives the status lines the dark page's colours, and takes them back", () => {
    injectGlobalStyles();
    addDanbooruSheet('a_dark_theme_added_later');
    const line = document.createElement('span');
    line.id = 'danbooru-grass-modal-header-status';
    document.body.append(line);
    const ok = () =>
      getComputedStyle(line).getPropertyValue('--di-status-ok').trim();

    setPageTheme('a_dark_theme_added_later');
    markPageTheme();
    expect(ok()).toBe('#00ab2c');
    setPageTheme('light');
    markPageTheme();
    expect(ok()).toBe('');
    line.remove();
  });

  // Without the sheet: Danbooru's `enum :theme` (app/models/user.rb); `auto`
  // is replaced on the page by one of the others before any userscript runs.
  it.each([
    ['dark', 'dark'],
    ['halloween_night', 'dark'],
    ['christmas_night', 'dark'],
    ['light', 'light'],
    ['pumpkin_spice', 'light'],
    ['candy_cane', 'light'],
    ['auto', 'light'],
    ['a_theme_added_later', 'light'],
  ] as const)(
    'auto goes by the names known: %s → %s',
    (pageTheme, expected) => {
      setPageTheme(pageTheme);
      expect(resolveEffectiveDashboardTheme('auto')).toBe(expected);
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
