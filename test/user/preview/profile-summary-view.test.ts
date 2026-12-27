// @vitest-environment jsdom
import {beforeEach, describe, expect, it} from 'vitest';
import {
  mountProfileSummaryCard,
  renderSummaryText,
  updateProfileSummaryCard,
} from '../../../src/ui/profile-summary-view';
import type {ProfileSummary} from '../../../src/types';

const summary: ProfileSummary = {
  lines: [
    [
      {text: 'Uploading since 2021-03. Across all 1,000 uploads: '},
      {
        text: '25% deleted',
        href: '/posts?tags=user%3Ax%20status%3Adeleted',
        severity: 'bad',
        title: 'slots',
      },
      {text: ' (+1 more)', title: '10% heavily downvoted'},
      {text: '.'},
    ],
    [
      {text: 'Still centred on '},
      {
        text: 'blue archive',
        href: '/posts?tags=user%3Ax%20blue_archive',
        category: 'copyright',
      },
      {text: '; '},
      {text: 'on a 9-day streak', severity: 'good'},
      {text: '.'},
    ],
  ],
  overflow: [],
};

describe('mountProfileSummaryCard', () => {
  let parent: HTMLElement;
  beforeEach(() => {
    parent = document.createElement('div');
    parent.innerHTML = '<div class="di-summary-grid"></div>';
  });

  it('inserts the card above the summary grid', () => {
    const card = mountProfileSummaryCard(parent, summary);
    expect(parent.firstElementChild).toBe(card);
    expect(card?.nextElementSibling?.className).toBe('di-summary-grid');
    expect(card?.querySelector('.di-ps-label')?.textContent).toBe(
      'At a glance',
    );
  });

  it('skips an empty summary', () => {
    expect(mountProfileSummaryCard(parent, {lines: [], overflow: []})).toBe(
      null,
    );
    expect(parent.querySelector('.di-ps-card')).toBeNull();
  });

  it('updates the mounted card in place', () => {
    const card = mountProfileSummaryCard(parent, summary);
    updateProfileSummaryCard(parent, {
      lines: [[{text: 'Fresh.'}]],
      overflow: [],
    });
    expect(parent.querySelector('.di-ps-card')).toBe(card);
    expect(parent.querySelector('.di-ps-text')?.textContent).toBe('Fresh.');
  });
});

describe('the menu of how much the card says', () => {
  const options = [
    {value: 'brief', label: 'Brief'},
    {value: 'standard', label: 'Standard'},
    {value: 'detailed', label: 'Detailed'},
  ] as const;

  const mount = (value: 'brief' | 'standard' | 'detailed' = 'detailed') => {
    const parent = document.createElement('div');
    document.body.replaceChildren(parent);
    const chosen: string[] = [];
    mountProfileSummaryCard(parent, summary, {
      value,
      options,
      change: next => chosen.push(next),
    });
    const button = parent.querySelector<HTMLButtonElement>(
      '.di-ps-head button.di-ps-detail-btn',
    )!;
    const list = parent.querySelector<HTMLElement>('.di-ps-detail-menu')!;
    const items = [
      ...list.querySelectorAll<HTMLButtonElement>('button.di-ps-detail-item'),
    ];
    return {parent, chosen, button, list, items};
  };
  const key = (target: EventTarget, name: string) => {
    const event = new KeyboardEvent('keydown', {
      key: name,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
  };

  it('is not drawn without a menu', () => {
    const parent = document.createElement('div');
    mountProfileSummaryCard(parent, summary);
    expect(parent.querySelector('.di-ps-detail')).toBeNull();
  });

  it('is an arrow that names the level chosen, its list closed', () => {
    const {parent, button, list, items} = mount();
    expect(button.getAttribute('aria-label')).toBe(
      'How much At a glance says: Detailed',
    );
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(list.hidden).toBe(true);
    expect(list.getAttribute('role')).toBe('menu');
    expect(items.map(item => item.textContent)).toEqual([
      'Brief',
      'Standard',
      'Detailed',
    ]);
    expect(items.map(item => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
    ]);
    // The label stays the head's first child, the menu after it.
    expect(
      parent.querySelector('.di-ps-head')?.firstElementChild?.className,
    ).toBe('di-ps-label');
  });

  it('opens on the level chosen and reports another', () => {
    const {chosen, button, list, items} = mount();
    button.click();
    expect(list.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(items[2]);

    items[0].click();
    expect(chosen).toEqual(['brief']);
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-label')).toBe(
      'How much At a glance says: Brief',
    );
    expect(items[0].getAttribute('aria-checked')).toBe('true');
    expect(items[2].getAttribute('aria-checked')).toBe('false');

    // The level it already has: closed, nothing reported.
    button.click();
    items[0].click();
    expect(chosen).toEqual(['brief']);
    expect(list.hidden).toBe(true);
  });

  it('moves with the arrow keys, Home and End', () => {
    const {button, items} = mount('standard');
    button.click();
    expect(document.activeElement).toBe(items[1]);
    key(items[1], 'ArrowDown');
    expect(document.activeElement).toBe(items[2]);
    key(items[2], 'ArrowDown');
    expect(document.activeElement).toBe(items[0]);
    key(items[0], 'ArrowUp');
    expect(document.activeElement).toBe(items[2]);
    key(items[2], 'Home');
    expect(document.activeElement).toBe(items[0]);
    key(items[0], 'End');
    expect(document.activeElement).toBe(items[2]);
  });

  it('closes on Escape, which goes no further, and on a press elsewhere', () => {
    const {chosen, button, list, items} = mount();
    let reached = 0;
    const outer = () => reached++;
    document.addEventListener('keydown', outer);
    button.click();
    const escape = key(items[2], 'Escape');
    document.removeEventListener('keydown', outer);
    expect(list.hidden).toBe(true);
    expect(escape.defaultPrevented).toBe(true);
    expect(reached).toBe(0);
    expect(document.activeElement).toBe(button);

    button.click();
    document.body.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    expect(list.hidden).toBe(true);
    // A second click on the arrow closes it too, the focus back on it.
    button.click();
    button.click();
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(chosen).toEqual([]);

    // Closed, Escape is the dashboard's again.
    expect(key(document.body, 'Escape').defaultPrevented).toBe(false);
  });
});

describe('the menu under a pointer', () => {
  it('keeps the focus where it is on a press, so that the click still lands', () => {
    // Safari gives a pressed button no focus: it went to the dashboard's
    // window, and the list closed before the click chose anything.
    const parent = document.createElement('div');
    document.body.replaceChildren(parent);
    const chosen: string[] = [];
    mountProfileSummaryCard(parent, summary, {
      value: 'standard',
      options: [
        {value: 'brief', label: 'Brief'},
        {value: 'standard', label: 'Standard'},
        {value: 'detailed', label: 'Detailed'},
      ],
      change: next => chosen.push(next),
    });
    const button = parent.querySelector<HTMLElement>('.di-ps-detail-btn')!;
    const items = [
      ...parent.querySelectorAll<HTMLElement>('.di-ps-detail-item'),
    ];
    button.click();
    for (const pressed of [button, items[0]]) {
      const press = new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
      });
      pressed.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    }
    items[0].click();
    expect(chosen).toEqual(['brief']);
  });
});

describe('renderSummaryText', () => {
  let box: HTMLElement;
  beforeEach(() => {
    box = document.createElement('div');
    renderSummaryText(box, summary);
  });

  it('renders one line per summary line, never clamped behind a tooltip', () => {
    expect(box.querySelectorAll('br')).toHaveLength(1);
    expect(box.title).toBe('');
  });

  it('puts an empty line between the lines of a spaced summary', () => {
    renderSummaryText(box, {...summary, spaced: true});
    expect(box.querySelectorAll('br')).toHaveLength(
      2 * (summary.lines.length - 1),
    );
    renderSummaryText(box, summary);
    expect(box.querySelectorAll('br')).toHaveLength(summary.lines.length - 1);
  });

  it('renders flags as toned links that open in a new tab', () => {
    const flag = box.querySelector('a.di-ps-flag.di-ps-tone--bad');
    expect(flag?.textContent).toBe('25% deleted');
    expect(flag?.getAttribute('href')).toBe(
      '/posts?tags=user%3Ax%20status%3Adeleted',
    );
    expect(flag?.getAttribute('target')).toBe('_blank');
    expect(flag?.getAttribute('rel')).toBe('noopener');
    expect((flag as HTMLElement).title).toBe('slots');
  });

  it('colours tag links by category and plain toned parts by tone', () => {
    expect(
      box.querySelector('a.di-ps-link.di-ps-tag--copyright')?.textContent,
    ).toBe('blue archive');
    const good = box.querySelector('span.di-ps-tone--good');
    expect(good?.textContent).toBe('on a 9-day streak');
    const more = [...box.querySelectorAll('span')].find(s =>
      s.textContent?.includes('+1 more'),
    );
    expect(more?.title).toBe('10% heavily downvoted');
  });

  it('never parses part text as markup', () => {
    renderSummaryText(box, {
      lines: [
        [{text: '<img src=x onerror=alert(1)>', href: '/x', title: '"q'}],
      ],
      overflow: [],
    });
    const a = box.querySelector('a') as HTMLAnchorElement;
    expect(a.querySelector('img')).toBeNull();
    expect(a.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(a.title).toBe('"q');
  });
});
