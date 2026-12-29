/**
 * Whether the Danbooru page around the script is dark.
 */

/**
 * The values of `<body data-current-user-theme>` that Danbooru drew with its
 * dark palette in December 2026, asked only of a page that does not set
 * `--theme-background` ({@link isPageDark}). A theme Danbooru adds later
 * need not be named here.
 */
const DANBOORU_DARK_THEMES: ReadonlySet<string> = new Set([
  'dark',
  'halloween_night',
  'christmas_night',
]);

/**
 * Whether Danbooru draws the page dark. Each of its themes says so itself,
 * `--theme-background: light` or `dark` on `<body>` (`040_colors.css`), which
 * its own `CurrentUser.darkMode()` reads too (danbooru `957c3be`).
 */
export function isPageDark(): boolean {
  const background = getComputedStyle(document.body)
    .getPropertyValue('--theme-background')
    .trim();
  if (background) return background === 'dark';
  const theme = document.body.getAttribute('data-current-user-theme');
  return theme !== null && DANBOORU_DARK_THEMES.has(theme);
}
