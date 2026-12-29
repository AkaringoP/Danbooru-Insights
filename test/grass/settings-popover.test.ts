// @vitest-environment jsdom

import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';

// Mocks for downstream side-effecting deps that would otherwise drag in
// IndexedDB / d3 / toast DOM that's irrelevant to popover structure.
vi.mock('../../src/ui/toast', () => ({
  showToast: vi.fn(),
}));
vi.mock('../../src/ui/threshold-preview-modal', () => ({
  showThresholdPreviewModal: vi.fn(),
}));
vi.mock('../../src/core/threshold-tuner', () => ({
  computeAutoThresholds: vi.fn(() => [1, 5, 10, 20]),
  dismissSuggestion: vi.fn(),
  fetchActiveDayCounts: vi.fn(async () => []),
  MIN_ACTIVE_DAYS: 14,
}));

import {createSettingsPopover} from '../../src/ui/settings-popover';
import {SettingsManager} from '../../src/core/settings';
import {CONFIG} from '../../src/config';
import {showToast} from '../../src/ui/toast';
import {showThresholdPreviewModal} from '../../src/ui/threshold-preview-modal';
import {
  computeAutoThresholds,
  dismissSuggestion,
} from '../../src/core/threshold-tuner';
import type {Database} from '../../src/core/database';

const TARGET_USER_ID = '999';

function makeSettingsBtn(): HTMLElement {
  const btn = document.createElement('button');
  btn.id = 'di-test-settings-btn';
  document.body.appendChild(btn);
  return btn;
}

function makePopover(metric = 'uploads') {
  const settingsManager = new SettingsManager();
  const closeSettings = vi.fn();
  const onRefresh = vi.fn();
  const settingsBtn = makeSettingsBtn();
  const result = createSettingsPopover({
    settingsManager,
    // The popover only forwards `db` into fetchActiveDayCounts, which is
    // mocked above. A plain cast lets us avoid a Dexie instance in the
    // JSDOM environment.
    db: {} as Database,
    metric,
    settingsBtn,
    targetUserId: TARGET_USER_ID,
    closeSettings,
    onRefresh,
  });
  document.body.appendChild(result.popover);
  return {...result, settingsManager, closeSettings, onRefresh, settingsBtn};
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('createSettingsPopover - DOM structure', () => {
  it('creates the popover with the canonical id', () => {
    const {popover} = makePopover();
    expect(popover.id).toBe('danbooru-grass-settings-popover');
    expect(document.getElementById('danbooru-grass-settings-popover')).toBe(
      popover,
    );
  });

  it('renders one theme icon per CONFIG.THEMES entry', () => {
    const {popover} = makePopover();
    const icons = popover.querySelectorAll('.theme-icon');
    expect(icons.length).toBe(Object.keys(CONFIG.THEMES).length);
  });

  it('marks the currently selected theme as active', () => {
    const sm = new SettingsManager();
    sm.chooseTheme('ocean');
    const settingsBtn = makeSettingsBtn();
    const {popover} = createSettingsPopover({
      settingsManager: sm,
      db: {} as Database,
      metric: 'uploads',
      settingsBtn,
      targetUserId: TARGET_USER_ID,
      closeSettings: () => {},
      onRefresh: () => {},
    });
    document.body.appendChild(popover);

    const active = popover.querySelectorAll('.theme-icon.active');
    expect(active.length).toBe(1);
    expect((active[0] as HTMLElement).title).toBe(CONFIG.THEMES.ocean.name);
  });

  it('renders a metric <select> with the three canonical options', () => {
    const {popover} = makePopover();
    const select = popover.querySelector(
      'select.popover-select',
    ) as HTMLSelectElement;
    expect(select).not.toBeNull();
    const optionValues = Array.from(select.options).map(o => o.value);
    expect(optionValues).toEqual(['uploads', 'approvals', 'notes']);
  });

  it('preselects the metric option matching the metric prop', () => {
    const {popover} = makePopover('approvals');
    const select = popover.querySelector(
      'select.popover-select',
    ) as HTMLSelectElement;
    expect(select.value).toBe('approvals');
  });

  it('renders four threshold inputs for the initial metric', () => {
    const {popover} = makePopover();
    const inputs = popover.querySelectorAll('input.threshold-input');
    expect(inputs.length).toBe(4);
  });

  it('renders a snap-to-edge checkbox', () => {
    const {popover} = makePopover();
    const snap = popover.querySelector(
      '#di-snap-to-edge',
    ) as HTMLInputElement | null;
    expect(snap).not.toBeNull();
    expect(snap!.type).toBe('checkbox');
  });
});

describe('createSettingsPopover - threshold editor behaviour', () => {
  it('writes back to global thresholds when no per-profile override exists', () => {
    const {settingsManager, popover} = makePopover();
    const input = popover.querySelectorAll(
      'input.threshold-input',
    )[0] as HTMLInputElement;
    input.value = '7';
    input.dispatchEvent(new Event('change'));

    const stored = settingsManager.getThresholds('uploads');
    expect(stored[0]).toBe(7);
    // No per-profile entry should have been written.
    expect(
      settingsManager.hasProfileThresholds(TARGET_USER_ID, 'uploads'),
    ).toBe(false);
  });

  it.each(['', '-', 'e'])('an input left at %j keeps its value', left => {
    const {settingsManager, popover, close, closeSettings} = makePopover();
    settingsManager.setThresholds('uploads', [2, 6, 11, 21]);
    const input = popover.querySelectorAll<HTMLInputElement>(
      'input.threshold-input',
    )[1];
    input.value = '7';
    input.dispatchEvent(new Event('change'));
    const before = settingsManager.getThresholds('uploads');

    input.value = left;
    input.dispatchEvent(new Event('change'));
    expect(input.value).toBe('7');
    expect(settingsManager.getThresholds('uploads')).toEqual(before);
    // What a reload reads: a NaN would be saved as null and cost all four.
    expect(new SettingsManager().getThresholds('uploads')).toEqual(before);
    close();
    expect(closeSettings).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('writes back to per-profile thresholds when an override is already set', () => {
    const sm = new SettingsManager();
    sm.setProfileThresholds(TARGET_USER_ID, 'uploads', [2, 8, 16, 32]);
    const settingsBtn = makeSettingsBtn();
    const {popover} = createSettingsPopover({
      settingsManager: sm,
      db: {} as Database,
      metric: 'uploads',
      settingsBtn,
      targetUserId: TARGET_USER_ID,
      closeSettings: () => {},
      onRefresh: () => {},
    });
    document.body.appendChild(popover);

    const input = popover.querySelectorAll(
      'input.threshold-input',
    )[2] as HTMLInputElement;
    input.value = '99';
    input.dispatchEvent(new Event('change'));

    expect(sm.getThresholdsForView(TARGET_USER_ID, 'uploads')[2]).toBe(99);
    // Global default for uploads should remain untouched.
    expect(sm.getThresholds('uploads')[2]).toBe(25);
  });

  it('re-renders threshold inputs when the metric select changes', () => {
    const {settingsManager, popover} = makePopover('uploads');
    // Seed distinct thresholds so we can spot the swap.
    settingsManager.setThresholds('approvals', [3, 9, 18, 27]);

    const select = popover.querySelector(
      'select.popover-select',
    ) as HTMLSelectElement;
    select.value = 'approvals';
    select.dispatchEvent(new Event('change'));

    const inputs = popover.querySelectorAll(
      'input.threshold-input',
    ) as NodeListOf<HTMLInputElement>;
    expect(Array.from(inputs).map(i => i.value)).toEqual([
      '3',
      '9',
      '18',
      '27',
    ]);
  });
});

describe('createSettingsPopover - close() validation', () => {
  it('hides the popover and fires closeSettings when thresholds are valid', () => {
    const {popover, close, closeSettings} = makePopover();
    popover.style.display = 'block';

    // Mark settings dirty by editing a threshold so closeSettings is invoked.
    const input = popover.querySelectorAll(
      'input.threshold-input',
    )[0] as HTMLInputElement;
    input.value = String(parseInt(input.value) + 0); // no-op edit
    input.dispatchEvent(new Event('change'));

    close();

    expect(popover.style.display).toBe('none');
    expect(closeSettings).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('stays open and says which level is out of order, under it', () => {
    const {settingsManager, popover, close, closeSettings} = makePopover();
    popover.style.display = 'block';
    settingsManager.setThresholds('notes', [10, 5, 6, 7]);

    close();

    expect(popover.style.display).toBe('block');
    expect(closeSettings).not.toHaveBeenCalled();
    // Its metric is shown, whichever was.
    expect(
      popover.querySelector<HTMLSelectElement>('select.popover-select')!.value,
    ).toBe('notes');
    const [first] = popover.querySelectorAll('input.threshold-input');
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute('aria-invalid')).toBe('true');
    const notes = popover.querySelectorAll('.di-field-error');
    expect([...notes].map(note => note.textContent)).toEqual([
      'Must be less than Level 2 (5).',
    ]);
    expect(notes[0].previousElementSibling).toBe(first.parentElement);
  });

  it('says so at the edit, until the levels are in order again', () => {
    const {popover} = makePopover();
    const [, second, third] = popover.querySelectorAll<HTMLInputElement>(
      'input.threshold-input',
    );
    const enter = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('change'));
    };
    const said = () => popover.querySelector('.di-field-error')?.textContent;
    enter(second, '30');
    expect(said()).toBe('Must be less than Level 3 (25).');
    // Another field may put it right.
    enter(third, '40');
    expect(said()).toBeUndefined();
  });

  it('says whose levels they are, and goes back to the shared ones', () => {
    const {settingsManager, popover, refresh, closeSettings} = makePopover();
    const note = () => popover.querySelector('.di-level-note')!;
    expect(note().textContent).toBe('Shared by every profile.');
    settingsManager.setProfileThresholds(
      TARGET_USER_ID,
      'uploads',
      [2, 6, 11, 19],
    );
    refresh();
    expect(note().textContent).toBe(
      'For this profile only. Use the shared levels',
    );
    note().querySelector('button')!.click();
    expect(note().textContent).toBe('Shared by every profile.');
    expect(
      settingsManager.hasProfileThresholds(TARGET_USER_ID, 'uploads'),
    ).toBe(false);
    expect(
      [...popover.querySelectorAll<HTMLInputElement>('.threshold-input')].map(
        input => input.value,
      ),
    ).toEqual(['1', '10', '25', '50']);
    expect(closeSettings).toHaveBeenCalledTimes(1);
  });
});

describe('createSettingsPopover - refresh()', () => {
  it('repaints input values from the latest settings', () => {
    const {settingsManager, popover, refresh} = makePopover('uploads');

    // External mutation while popover is "closed": refresh() must pick it up.
    settingsManager.setProfileThresholds(
      TARGET_USER_ID,
      'uploads',
      [4, 14, 24, 34],
    );

    refresh();

    const inputs = popover.querySelectorAll(
      'input.threshold-input',
    ) as NodeListOf<HTMLInputElement>;
    expect(Array.from(inputs).map(i => i.value)).toEqual([
      '4',
      '14',
      '24',
      '34',
    ]);
  });

  it('switches the metric select when a metric argument is given', () => {
    const {popover, refresh} = makePopover('uploads');
    refresh('notes');
    const select = popover.querySelector(
      'select.popover-select',
    ) as HTMLSelectElement;
    expect(select.value).toBe('notes');
  });
});

describe('createSettingsPopover - themes', () => {
  const icon = (popover: HTMLElement, key: string) =>
    popover.querySelector<HTMLElement>(
      `.theme-icon[title="${CONFIG.THEMES[key].name}"]`,
    )!;
  const flyout = () =>
    document.getElementById('danbooru-grass-flyout') as HTMLElement;
  const setWidth = (width: number) =>
    Object.defineProperty(window, 'innerWidth', {
      value: width,
      configurable: true,
    });
  afterEach(() => setWidth(1024));

  it('applies a theme on a click, marks it, and takes its palette', () => {
    const {popover, settingsManager} = makePopover();
    expect(popover.style.getPropertyValue('--di-bg')).toBe('#ffffff');
    icon(popover, 'ocean').click();
    expect(settingsManager.getTheme()).toBe('ocean');
    const active = popover.querySelectorAll('.theme-icon.active');
    expect([...active]).toEqual([icon(popover, 'ocean')]);
    expect(popover.style.getPropertyValue('--di-bg')).toBe('#1a1a2e');
    expect(flyout().style.getPropertyValue('--di-bg')).toBe('#1a1a2e');
  });

  it('is used with a keyboard, and closed by Escape', () => {
    const {popover, settingsManager, settingsBtn} = makePopover();
    popover.style.display = 'block';
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}),
      );
    icon(popover, 'ocean').focus();
    press('Enter');
    expect(settingsManager.getTheme()).toBe('ocean');
    // On to the colours of the theme, and back to it with one of them.
    const colours = [...flyout().querySelectorAll('[role="button"]')];
    expect(document.activeElement).toBe(colours[0]);
    (colours[1] as HTMLElement).focus();
    press(' ');
    expect(settingsManager.getGrassIndex('ocean')).toBe(1);
    expect(document.activeElement).toBe(icon(popover, 'ocean'));

    // Escape closes the colours, then the settings.
    press('Enter');
    press('Escape');
    expect(flyout().style.display).toBe('none');
    expect(popover.style.display).toBe('block');
    press('Escape');
    expect(popover.style.display).toBe('none');
    expect(document.activeElement).toBe(settingsBtn);
  });

  it('is dark under every dark theme and light under every light one', () => {
    const {popover} = makePopover();
    const dark = Object.keys(CONFIG.THEMES).filter(key => {
      icon(popover, key).click();
      return popover.style.getPropertyValue('--di-bg') !== '#ffffff';
    });
    // By the theme's own background, so a theme renamed or added is caught.
    const darkByBackground = Object.keys(CONFIG.THEMES).filter(key => {
      const hex = /#([0-9a-f]{6})/i.exec(CONFIG.THEMES[key].bg)![1];
      const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
      return (r * 299 + g * 587 + b * 114) / 1000 < 128;
    });
    expect(darkByBackground).toHaveLength(6);
    expect(dark).toEqual(darkByBackground);
  });

  it("offers the theme's grass colours and saves the one picked", () => {
    const {popover, settingsManager} = makePopover();
    const {grassOptions} = CONFIG.THEMES.ocean;
    icon(popover, 'ocean').click();
    expect(flyout().style.display).toBe('flex');
    const rows = [...flyout().children].slice(1) as HTMLElement[];
    expect(rows.map(r => r.textContent)).toEqual(
      grassOptions!.map((o, i) => (i === 0 ? `★ ${o.name}` : o.name)),
    );
    // A cell a level, the empty one left out.
    expect(rows[1].firstElementChild!.children).toHaveLength(
      grassOptions![1].levels.length - 1,
    );
    rows[1].click();
    expect(settingsManager.getGrassIndex('ocean')).toBe(1);
    expect(flyout().style.display).toBe('none');
  });

  it('closes the colours on a second click on the same theme', () => {
    const {popover} = makePopover();
    icon(popover, 'ocean').click();
    icon(popover, 'ocean').click();
    expect(flyout().style.display).toBe('none');
    icon(popover, 'ocean').click();
    expect(flyout().style.display).toBe('flex');
  });

  it('closes the colours on a click elsewhere in the popover', () => {
    const {popover} = makePopover();
    icon(popover, 'ocean').click();
    popover.querySelector<HTMLElement>('.popover-header')!.click();
    expect(flyout().style.display).toBe('none');
  });

  it('puts the colours beside the popover, under the theme on a phone', () => {
    const {popover} = makePopover();
    const at = (r: Partial<DOMRect>) => () => r as DOMRect;
    popover.getBoundingClientRect = at({right: 300, top: 40});
    icon(popover, 'ocean').getBoundingClientRect = at({bottom: 120});
    icon(popover, 'ocean').click();
    expect(flyout().style.left).toBe('308px');
    expect(flyout().style.top).toBe('40px');
    icon(popover, 'ocean').click();
    setWidth(400);
    icon(popover, 'ocean').click();
    expect(flyout().style.left).toBe('10px');
    expect(flyout().style.top).toBe('124px');
  });
});

describe('createSettingsPopover - staying and closing', () => {
  it('closes on a click outside, not on one on its button', () => {
    const {popover, settingsBtn} = makePopover();
    popover.style.display = 'block';
    settingsBtn.click();
    expect(popover.style.display).toBe('block');
    document.body.click();
    expect(popover.style.display).toBe('none');
  });

  it('follows its button when the page scrolls', () => {
    const {popover, settingsBtn} = makePopover();
    settingsBtn.getBoundingClientRect = () =>
      ({left: 50, bottom: 80}) as DOMRect;
    document.dispatchEvent(new Event('scroll'));
    expect(popover.style.left).toBe('');
    popover.style.display = 'block';
    document.dispatchEvent(new Event('scroll'));
    expect(popover.style.left).toBe('50px');
    expect(popover.style.top).toBe('84px');
  });

  it('stands over its button when only there it fits', () => {
    const {popover, settingsBtn} = makePopover();
    vi.stubGlobal('innerHeight', 800);
    Object.defineProperty(popover, 'offsetHeight', {get: () => 500});
    popover.style.display = 'block';
    const at = (top: number) => {
      settingsBtn.getBoundingClientRect = () =>
        ({left: 50, top, bottom: top + 36}) as DOMRect;
      document.dispatchEvent(new Event('scroll'));
      return popover.style.top;
    };
    expect(at(700)).toBe('196px');
    expect(at(100)).toBe('140px');
    // Neither side has the room: under it, where the page can scroll.
    expect(at(400)).toBe('440px');
  });

  it('saves the snap switch', () => {
    const {popover, settingsManager} = makePopover();
    const snap = popover.querySelector<HTMLInputElement>('#di-snap-to-edge')!;
    const before = settingsManager.getSnapToEdge();
    expect(snap.checked).toBe(before);
    snap.click();
    expect(settingsManager.getSnapToEdge()).toBe(!before);
  });
});

describe('createSettingsPopover - the auto-tune button', () => {
  type Shown = {
    type: string;
    message: string;
    actions?: {label: string; onClick: () => void}[];
  };
  const lastToast = () => vi.mocked(showToast).mock.calls.at(-1)![0] as Shown;
  const tune = async (popover: HTMLElement) => {
    const btn = popover.querySelector<HTMLButtonElement>('.di-autotune-btn')!;
    btn.click();
    expect(btn.disabled).toBe(true);
    await vi.waitFor(() => expect(btn.disabled).toBe(false));
  };
  const values = (popover: HTMLElement) =>
    [
      ...popover.querySelectorAll<HTMLInputElement>('input.threshold-input'),
    ].map(i => Number(i.value));

  it('says so when there is too little activity', async () => {
    vi.mocked(computeAutoThresholds).mockReturnValueOnce(null);
    const {popover} = makePopover('notes');
    await tune(popover);
    expect(lastToast()).toMatchObject({
      type: 'warn',
      message:
        'Not enough activity data for Notes (need ≥14 active days in last 180).',
    });
    expect(showThresholdPreviewModal).not.toHaveBeenCalled();
  });

  it('says so when nothing would change', async () => {
    const {popover, settingsManager} = makePopover();
    settingsManager.setThresholds('uploads', [1, 5, 10, 20]);
    await tune(popover);
    expect(lastToast().message).toContain('already match');
    expect(showThresholdPreviewModal).not.toHaveBeenCalled();
  });

  const apply = async (popover: HTMLElement) => {
    await tune(popover);
    const args = vi.mocked(showThresholdPreviewModal).mock.calls.at(-1)![0];
    args.onApply(args.proposed);
    return args;
  };

  it('applies what the preview confirms, and takes it back', async () => {
    const {popover, settingsManager, closeSettings} = makePopover();
    const before = values(popover);
    const args = await apply(popover);
    expect(args).toMatchObject({
      metric: 'uploads',
      current: before,
      proposed: [1, 5, 10, 20],
    });
    expect(values(popover)).toEqual([1, 5, 10, 20]);
    expect(
      settingsManager.hasProfileThresholds(TARGET_USER_ID, 'uploads'),
    ).toBe(true);
    expect(closeSettings).toHaveBeenCalledTimes(1);

    const [undo] = lastToast().actions!;
    expect(undo.label).toBe('Undo');
    undo.onClick();
    expect(values(popover)).toEqual(before);
    expect(
      settingsManager.hasProfileThresholds(TARGET_USER_ID, 'uploads'),
    ).toBe(false);
    expect(dismissSuggestion).toHaveBeenCalledWith(TARGET_USER_ID);
    expect(closeSettings).toHaveBeenCalledTimes(2);
  });

  it("goes back to the profile's own values where it had some", async () => {
    const {popover, settingsManager, refresh} = makePopover();
    settingsManager.setProfileThresholds(
      TARGET_USER_ID,
      'uploads',
      [2, 4, 6, 8],
    );
    refresh();
    await apply(popover);
    lastToast().actions![0].onClick();
    expect(
      settingsManager.getThresholdsForView(TARGET_USER_ID, 'uploads'),
    ).toEqual([2, 4, 6, 8]);
  });
});

describe('createSettingsPopover - the auto-tune schedule', () => {
  const parts = (popover: HTMLElement) => ({
    on: popover.querySelector<HTMLInputElement>('#di-autotune-schedule')!,
    every: popover.querySelector<HTMLSelectElement>(
      'select:not(.popover-select)',
    )!,
    help: popover.querySelector<HTMLElement>(
      '[aria-label="Schedule interval reference"]',
    )!,
    tip: [...document.body.children].find(el =>
      el.textContent!.startsWith('Monthly'),
    ) as HTMLElement,
  });

  it('saves the switch and the interval', () => {
    const {popover, settingsManager} = makePopover();
    const {on, every} = parts(popover);
    const start = settingsManager.getAutoTuneSchedule().enabled;
    expect(on.checked).toBe(start);
    expect(every.disabled).toBe(!start);
    on.click();
    expect(settingsManager.getAutoTuneSchedule().enabled).toBe(!start);
    expect(every.disabled).toBe(start);
    every.value = 'yearly';
    every.dispatchEvent(new Event('change'));
    expect(settingsManager.getAutoTuneSchedule().interval).toBe('yearly');
  });

  it('explains the intervals by a hover, a click or a key', () => {
    const {popover} = makePopover();
    const {help, tip} = parts(popover);
    const key = (k: string) =>
      help.dispatchEvent(new KeyboardEvent('keydown', {key: k}));
    help.dispatchEvent(new Event('mouseenter'));
    expect(tip.style.display).toBe('block');
    help.dispatchEvent(new Event('mouseleave'));
    expect(tip.style.display).toBe('none');
    help.click();
    expect(tip.style.display).toBe('block');
    help.click();
    expect(tip.style.display).toBe('none');
    key('Enter');
    expect(tip.style.display).toBe('block');
    key('Escape');
    expect(tip.style.display).toBe('none');
  });

  it('keeps the explanation and the popover on a click in it', () => {
    const {popover} = makePopover();
    popover.style.display = 'block';
    const {help, tip} = parts(popover);
    help.click();
    (tip.firstElementChild as HTMLElement).click();
    expect(tip.style.display).toBe('block');
    expect(popover.style.display).toBe('block');
    document.body.click();
    expect(tip.style.display).toBe('none');
  });
});

describe('createSettingsPopover - the cache', () => {
  const table = (counts: {uploads: number}) =>
    ({
      uploads: {count: async () => counts.uploads},
      approvals: {count: async () => 20},
      notes: {count: async () => 3},
    }) as unknown as Database;
  const popoverOf = (db: Database, onRefresh = vi.fn()) => {
    const {popover} = createSettingsPopover({
      settingsManager: new SettingsManager(),
      db,
      metric: 'uploads',
      settingsBtn: makeSettingsBtn(),
      targetUserId: TARGET_USER_ID,
      closeSettings: vi.fn(),
      onRefresh,
    });
    document.body.appendChild(popover);
    popover.style.display = 'block';
    return {popover, onRefresh};
  };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('counts what is stored, again while it is shown', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {
      storage: {estimate: async () => ({usage: 3 * 1024 * 1024})},
    });
    const counts = {uploads: 100};
    const {popover} = popoverOf(table(counts));
    const link = popover.querySelector<HTMLElement>('#grass-cache-trigger')!;
    const content = popover.querySelector<HTMLElement>('#grass-cache-content')!;
    const stored = () =>
      [...content.querySelectorAll('tr')[1].cells].map(c => c.textContent);

    link.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(link.textContent).toBe('[ Hide stats ]');
    expect(content.style.display).toBe('block');
    expect(stored()).toEqual(['IndexedDB', '123', '3 MB']);

    counts.uploads = 200;
    await vi.advanceTimersByTimeAsync(100);
    expect(stored()[1]).toBe('223');

    link.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(link.textContent).toBe('[ Show stats ]');
    expect(content.style.display).toBe('none');
    counts.uploads = 300;
    await vi.advanceTimersByTimeAsync(500);
    expect(stored()[1]).toBe('223');

    link.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(content.style.display).toBe('block');
    expect(stored()[1]).toBe('323');
  });

  it('stops counting once the popover is closed', async () => {
    vi.useFakeTimers();
    const {popover} = popoverOf(table({uploads: 1}));
    popover.querySelector<HTMLElement>('#grass-cache-trigger')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
    popover.style.display = 'none';
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is emptied only once the viewer agrees', () => {
    const ask = vi.fn(() => false);
    vi.stubGlobal('confirm', ask);
    const {popover, onRefresh} = popoverOf(table({uploads: 1}));
    const purge = popover.querySelector<HTMLElement>('#grass-purge-btn')!;
    purge.click();
    expect(ask).toHaveBeenCalledOnce();
    expect(onRefresh).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    purge.click();
    expect(onRefresh).toHaveBeenCalledOnce();
  });
});
