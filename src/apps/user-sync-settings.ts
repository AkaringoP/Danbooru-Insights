/**
 * The popover of the status line's ⚙: the sync settings, the dashboard's theme
 * and how the preview opens.
 */
import {
  bindDashboardThemeChoice,
  resolveEffectiveDashboardTheme,
} from '../ui/theme-palette';
import {closeLayoutEditor} from '../ui/dashboard-layout-editor';
import {getCountCacheTtlMin, setCountCacheTtlMin} from '../core/settings';
import {
  applyPopoverChrome,
  placePopoverBeside,
  createClickOutsideHandler,
  DASHBOARD_THEME_SELECT_HTML,
  countRefreshSettingHtml,
  numberSettingHtml,
  PREVIEW_OPEN_SELECT_HTML,
  settingsGroupHtml,
} from '../ui/popover-utils';
import {isTouchDevice} from '../ui/two-step-tap';
import {showToast} from '../ui/toast';
import {updateNoticeGroup} from '../ui/update-notice';
import type {PreviewOpenMode} from '../types';
import type {UserAnalyticsApp} from './user-analytics-app';

/**
 * Shows the Sync Settings Popover.
 * @param {HTMLElement} target The settings button element.
 * @param {boolean} byKeyboard Opened with Enter / Space: the focus moves
 *     into the popover, and back to the button when it closes. A mouse
 *     open leaves the focus alone (an input given the focus draws its
 *     ring).
 */
export function showSyncSettingsPopover(
  app: UserAnalyticsApp,
  target: HTMLElement,
  byKeyboard: boolean,
) {
  // Toggle: if already open, close and return
  const existing = document.getElementById('danbooru-grass-sync-settings');
  if (existing) {
    existing.remove();
    return;
  }
  closeLayoutEditor();

  // The page's own settings, not a second copy: the dashboard reads this
  // one when it opens, and a save through another would be undone by the
  // next save through this one (each writes the whole object).
  const settingsManager = app.settings;
  const currentVal = settingsManager.getSyncThreshold();
  const currentCountTtl = getCountCacheTtlMin();

  const popover = document.createElement('div');
  popover.id = 'danbooru-grass-sync-settings';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Settings');
  // Sync dashboard theme (popover is appended to body, outside dashboard containers)
  if (
    resolveEffectiveDashboardTheme(settingsManager.getDarkMode()) === 'dark'
  ) {
    popover.setAttribute('data-di-theme', 'dark');
  }
  applyPopoverChrome(popover, {width: '260px'});

  const syncSettings = settingsGroupHtml(
    'Sync',
    numberSettingHtml({
      id: 'sync-thresh-input',
      label: 'Open without syncing',
      value: currentVal,
      min: 0,
      unit: 'uploads',
      hint: 'The dashboard opens at once while no more than this many uploads are missing. With more missing, it syncs first; an account of 1,200 uploads or fewer always does.',
    }) + countRefreshSettingHtml(currentCountTtl),
  );
  // A touch screen has the 📋 alone: nothing to choose there.
  const previewSettings = isTouchDevice() ? '' : PREVIEW_OPEN_SELECT_HTML;
  const currentPreviewOpen = settingsManager.getPreviewOpen();
  popover.innerHTML = `
    <div class="di-popover-title">Settings</div>
    ${syncSettings}
    ${previewSettings}
    ${DASHBOARD_THEME_SELECT_HTML}
    <div class="di-popover-actions">
      <button id="popover-cancel-btn" class="di-popover-btn di-popover-btn-cancel">Cancel</button>
      <button id="popover-save-btn" class="di-popover-btn di-popover-btn-save" disabled>Save</button>
    </div>
  `;

  popover
    .querySelector('.di-popover-actions')
    ?.before(updateNoticeGroup(app.rateLimiter));

  document.body.appendChild(popover);
  placePopoverBeside(popover, target);

  const syncThreshInput = popover.querySelector(
    '#sync-thresh-input',
  ) as HTMLInputElement;
  const countTtlInput = popover.querySelector(
    '#count-ttl-input',
  ) as HTMLInputElement;

  const saveBtn = popover.querySelector(
    '#popover-save-btn',
  ) as HTMLButtonElement;
  const cancelBtn = popover.querySelector(
    '#popover-cancel-btn',
  ) as HTMLButtonElement;

  const previewSelect = popover.querySelector<HTMLSelectElement>(
    '#preview-open-select',
  );
  if (previewSelect) previewSelect.value = currentPreviewOpen;
  const previewChanged = () =>
    !!previewSelect && previewSelect.value !== currentPreviewOpen;

  const checkDirty = (): void => {
    const isDirty =
      syncThreshInput.value !== String(currentVal) ||
      countTtlInput.value !== String(currentCountTtl) ||
      previewChanged() ||
      themeChoice.changed();
    saveBtn.disabled = !isDirty;
  };
  syncThreshInput.addEventListener('input', checkDirty);
  countTtlInput.addEventListener('input', checkDirty);
  previewSelect?.addEventListener('change', checkDirty);
  const themeChoice = bindDashboardThemeChoice(
    popover,
    settingsManager,
    checkDirty,
  );

  const closeHandler = createClickOutsideHandler(
    popover,
    () => closePopover(),
    {ignore: target},
  );
  setTimeout(() => document.addEventListener('click', closeHandler), 0);

  const closePopover = (): void => {
    const hadFocus = popover.contains(document.activeElement);
    popover.remove();
    document.removeEventListener('click', closeHandler);
    // The status line may have been rebuilt meanwhile, with a new ⚙.
    if (hadFocus) (target.isConnected ? target : app.settingBtn)?.focus();
  };
  popover.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    // The dashboard's Escape (ui/modal.ts) is not open under it, but the
    // page may have its own.
    e.stopPropagation();
    closePopover();
  });
  if (byKeyboard) syncThreshInput.focus();

  cancelBtn.onclick = closePopover;

  saveBtn.onclick = () => {
    const syncThreshVal = parseInt(syncThreshInput.value, 10);
    const countTtlVal = parseInt(countTtlInput.value, 10);
    if (isNaN(syncThreshVal) || syncThreshVal < 0) {
      showToast({
        type: 'warn',
        message: '“Open without syncing” must be 0 or more.',
      });
      return;
    }
    if (isNaN(countTtlVal) || countTtlVal < 1) {
      showToast({
        type: 'warn',
        message: '“Refresh counts after” must be 1 minute or more.',
      });
      return;
    }

    let needsHeaderRefresh = false;
    if (syncThreshVal !== currentVal) {
      settingsManager.setSyncThreshold(syncThreshVal);
      needsHeaderRefresh = true;
    }
    if (countTtlVal !== currentCountTtl) {
      setCountCacheTtlMin(countTtlVal);
    }
    if (previewSelect && previewChanged()) {
      // The status line is drawn again with or without its 📋.
      settingsManager.setPreviewOpen(previewSelect.value as PreviewOpenMode);
      app.previewPopover?.hide();
      app.nameReportButton();
      needsHeaderRefresh = true;
    }
    themeChoice.save();

    closePopover();
    if (needsHeaderRefresh) {
      void app.updateHeaderStatus();
    }
  };
}
