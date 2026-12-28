/**
 * Runtime palette for contexts where CSS variables cannot be used directly
 * (Canvas2D fillStyle/strokeStyle, computed color checks).
 *
 * All values are resolved from the live CSS custom properties defined in
 * styles.ts, so they automatically reflect the current dark/light mode.
 * Call `getPalette()` each time you need colors — the result is a fresh
 * snapshot of the current computed values.
 *
 * Also exposes the dashboard-theme application helpers (previously living
 * in `src/main.ts`). Apps and popovers consume these directly without
 * back-importing from the entry-point.
 */
import {currentSeason} from '../core/seasons';
import type {SettingsManager} from '../core/settings';
import type {DarkModePreference} from '../types';
import {applySeasonalBackdrop} from './seasonal-backdrop';

export interface ThemePalette {
  /* Surface */
  bg: string;
  bgSecondary: string;
  bgTertiary: string;

  /* Text */
  text: string;
  textSecondary: string;
  textMuted: string;
  textFaint: string;
  textHeading: string;

  /* Border */
  border: string;
  borderLight: string;

  /* Interactive */
  link: string;

  /* Chart-specific */
  chartBg: string;
  chartGrid: string;
  chartAxis: string;
  chartAxisSecondary: string;

  /* Shadow */
  shadow: string;

  /* Table */
  tableRowHover: string;
}

/** Map of CSS variable name → ThemePalette key. */
const VAR_MAP: Record<keyof ThemePalette, string> = {
  bg: '--di-bg',
  bgSecondary: '--di-bg-secondary',
  bgTertiary: '--di-bg-tertiary',
  text: '--di-text',
  textSecondary: '--di-text-secondary',
  textMuted: '--di-text-muted',
  textFaint: '--di-text-faint',
  textHeading: '--di-text-heading',
  border: '--di-border',
  borderLight: '--di-border-light',
  link: '--di-link',
  chartBg: '--di-chart-bg',
  chartGrid: '--di-chart-grid',
  chartAxis: '--di-chart-axis',
  chartAxisSecondary: '--di-chart-axis-secondary',
  shadow: '--di-shadow',
  tableRowHover: '--di-table-row-hover',
};

/** Fallback light-mode values (match the var() fallbacks in styles.ts). */
const LIGHT_FALLBACK: ThemePalette = {
  bg: '#ffffff',
  bgSecondary: '#f9f9f9',
  bgTertiary: '#f0f0f0',
  text: '#333',
  textSecondary: '#666',
  textMuted: '#888',
  textFaint: '#999',
  textHeading: '#444',
  border: '#e1e4e8',
  borderLight: '#eee',
  link: '#007bff',
  chartBg: '#fff',
  chartGrid: '#eee',
  chartAxis: '#333',
  chartAxisSecondary: '#666',
  shadow: 'rgba(0,0,0,0.2)',
  tableRowHover: '#f6f8fa',
};

/**
 * Returns a snapshot of the current theme palette for a given element.
 * Resolves CSS variables from the element's computed style so the palette
 * reflects the closest ancestor's `[data-di-theme]` attribute.
 * Falls back to light-mode values when variables are unset.
 */
export function getPalette(el?: Element): ThemePalette {
  const target = el ?? document.documentElement;
  const style = getComputedStyle(target);
  const palette = {} as ThemePalette;
  for (const [key, cssVar] of Object.entries(VAR_MAP)) {
    const v = style.getPropertyValue(cssVar).trim();
    (palette as unknown as Record<string, string>)[key] =
      v || (LIGHT_FALLBACK as unknown as Record<string, string>)[key];
  }
  return palette;
}

// ---------------------------------------------------------------------------
// Dashboard theme application
// ---------------------------------------------------------------------------

/**
 * All top-level container IDs that receive the dashboard theme attribute.
 * The two analytics modals are the primary recipients; popovers and the
 * hover card piggy-back when they exist on the page.
 */
const DASHBOARD_CONTAINERS = [
  'danbooru-grass-modal-overlay',
  'tag-analytics-modal',
  'scatter-popover-ui',
  'danbooru-grass-sync-settings',
  'tag-analytics-settings-popover',
  'di-post-hover-card',
];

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
function isPageDark(): boolean {
  const background = getComputedStyle(document.body)
    .getPropertyValue('--theme-background')
    .trim();
  if (background) return background === 'dark';
  const theme = document.body.getAttribute('data-current-user-theme');
  return theme !== null && DANBOORU_DARK_THEMES.has(theme);
}

/**
 * Marks `<body>` with `data-di-page-theme="dark"` on a dark page, for the
 * rules of what stands on Danbooru's page itself (the status lines), which
 * follow the page and not the dashboards' own theme.
 */
export function markPageTheme(): void {
  if (isPageDark()) document.body.setAttribute('data-di-page-theme', 'dark');
  else document.body.removeAttribute('data-di-page-theme');
}

/**
 * Resolves the effective dashboard theme from the user preference and
 * Danbooru's current page theme (for 'auto' mode).
 */
export function resolveEffectiveDashboardTheme(
  pref: DarkModePreference,
): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  return isPageDark() ? 'dark' : 'light';
}

/**
 * Sets or removes `data-di-theme="dark"` on all existing dashboard
 * containers, and puts today's seasonal backdrop (when it is on) on the
 * dashboard windows in that theme. Called when the dashboard theme
 * setting changes, when Danbooru's page theme toggles (auto mode) and
 * when a dashboard opens. The user dashboard's window carries its user's
 * join date (`data-di-joined`), whose anniversary has a backdrop.
 *
 * @param opening The id of the dashboard window that is opening, if one is.
 */
export function applyDashboardTheme(
  settings: SettingsManager,
  opening?: string,
): void {
  const effective = resolveEffectiveDashboardTheme(settings.getDarkMode());
  for (const id of DASHBOARD_CONTAINERS) {
    const el = document.getElementById(id);
    if (el) {
      if (effective === 'dark') {
        el.setAttribute('data-di-theme', 'dark');
      } else {
        el.removeAttribute('data-di-theme');
      }
    }
  }
  const joined = document.getElementById('danbooru-grass-modal-window')?.dataset
    .diJoined;
  applySeasonalBackdrop(
    settings.getSeasonalBackdrop() ? currentSeason(Date.now(), joined) : null,
    effective,
    opening,
  );
}

/** The theme choices of a settings popover, applied only on its Save. */
export interface DashboardThemeChoice {
  /** Whether the select or the switch differs from the saved settings. */
  changed(): boolean;
  /** Saves what changed and applies it to the open dashboards. */
  save(): void;
}

/**
 * Binds the `DASHBOARD_THEME_SELECT_HTML` block inside `popover`: shows
 * the saved theme and seasonal switch and calls `onChange` (the popover's
 * dirty check) when either moves. Nothing is saved before `save()`.
 */
export function bindDashboardThemeChoice(
  popover: HTMLElement,
  settings: SettingsManager,
  onChange: () => void,
): DashboardThemeChoice {
  const theme = settings.getDarkMode();
  const seasonal = settings.getSeasonalBackdrop();
  const select = popover.querySelector<HTMLSelectElement>('#dark-mode-select');
  const toggle = popover.querySelector<HTMLInputElement>(
    '#seasonal-backdrop-toggle',
  );
  if (select) select.value = theme;
  if (toggle) toggle.checked = seasonal;
  select?.addEventListener('change', onChange);
  toggle?.addEventListener('change', onChange);
  const themeChanged = () => !!select && select.value !== theme;
  const seasonalChanged = () => !!toggle && toggle.checked !== seasonal;
  return {
    changed: () => themeChanged() || seasonalChanged(),
    save: () => {
      if (!themeChanged() && !seasonalChanged()) return;
      if (select && themeChanged()) {
        settings.setDarkMode(select.value as DarkModePreference);
      }
      if (toggle && seasonalChanged()) {
        settings.setSeasonalBackdrop(toggle.checked);
      }
      applyDashboardTheme(settings);
    },
  };
}
