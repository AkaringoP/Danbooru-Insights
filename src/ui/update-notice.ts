/**
 * The update notice of both dashboards' settings popovers: the running
 * version beside the newest one the author's forum post lists
 * (`core/update-check.ts`), a button that asks again, and, for a newer
 * one, a link that installs it and a link to its CHANGELOG section. The ⚙
 * that opens the popover carries a dot meanwhile.
 */
import type {RateLimitedFetch} from '../core/rate-limiter';
import {
  availableUpdate,
  checkForUpdate,
  checkOnOpen,
  newestVersion,
  onUpdateChecked,
  releaseNotesUrl,
  SCRIPT_INSTALL_URL,
  updateCheckFailed,
} from '../core/update-check';
import {APP_VERSION} from '../version';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A name and its version on one line. */
function versionRow(name: string, className: string, version: string) {
  const row = el('div', 'di-setting-row');
  row.append(
    el('span', 'di-update-name', name),
    el('span', className, version),
  );
  return row;
}

/** What the last check says, or that it is still asking. */
function stateWords(checking: boolean): string {
  if (checking) return 'Checking…';
  if (updateCheckFailed()) return 'Could not check just now. Try again later.';
  const update = availableUpdate();
  if (update) return `Version ${update.version} is available.`;
  return newestVersion() ? 'You have the newest version.' : '';
}

/** What the Install button says: the version it installs, or why it cannot. */
function installWords(): string {
  const update = availableUpdate();
  if (update) return `Install ${update.version}`;
  return newestVersion() && !updateCheckFailed() ? 'Up to date' : 'Install';
}

/**
 * Makes `link` lead to `href` in a new tab, or, for null, one that is there
 * and cannot be used: a link without an address, said to be disabled.
 */
function setLink(link: HTMLAnchorElement, href: string | null): void {
  if (href) {
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.removeAttribute('role');
    link.removeAttribute('aria-disabled');
  } else {
    link.removeAttribute('href');
    link.setAttribute('role', 'link');
    link.setAttribute('aria-disabled', 'true');
  }
}

/**
 * The popover's Version group, as the settings groups are built: the
 * running version and the newest one with its notes, "Install" (disabled
 * and "Up to date" while there is nothing newer) and "Check again", and
 * under them a check that failed. Building it asks when the last answer is more than five
 * minutes old, and the answer is written in as it comes. The two buttons
 * stay where they are whatever it is.
 */
export function updateNoticeGroup(rateLimiter: RateLimitedFetch): HTMLElement {
  const group = el('div', 'di-setting-group di-update');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Version');
  const heading = el('div', 'di-setting-heading', 'Version');
  heading.setAttribute('aria-hidden', 'true');
  const newest = versionRow('Newest version', 'di-update-newest', '');
  const notes = el('a', 'di-update-notes', "What's new");
  newest.firstElementChild!.append(' ', notes);
  const install = el('a', 'di-popover-btn di-update-install');
  const again = el('button', 'di-popover-btn di-update-again', 'Check again');
  again.type = 'button';
  const actions = el('div', 'di-update-actions');
  actions.append(install, again);
  const state = el('div', 'di-update-state');
  state.setAttribute('role', 'status');
  const hint = el(
    'div',
    'di-setting-hint',
    'Your userscript manager asks to install it in a new tab. Reload this page afterwards.',
  );
  group.append(
    heading,
    versionRow('Your version', 'di-update-current', APP_VERSION),
    newest,
    actions,
    state,
    hint,
  );

  let checking = false;
  const fill = () => {
    const update = availableUpdate();
    newest.lastElementChild!.textContent =
      newestVersion() ?? (checking ? '…' : 'Unknown');
    notes.hidden = !update;
    setLink(notes, update && releaseNotesUrl(update.version));
    install.textContent = installWords();
    setLink(install, update && SCRIPT_INSTALL_URL);
    // Not `disabled`, which would take the focus off it.
    again.setAttribute('aria-disabled', String(checking));
    state.textContent = stateWords(checking);
    // The buttons show all but a failure already: read out, not drawn.
    state.classList.toggle(
      'di-update-state--read',
      checking || !updateCheckFailed(),
    );
    hint.hidden = !update;
  };
  const follow = async (check: Promise<void> | null) => {
    checking = check !== null;
    fill();
    if (!check) return;
    await check;
    checking = false;
    fill();
  };
  again.addEventListener('click', () => {
    if (!checking) void follow(checkForUpdate(rateLimiter));
  });
  void follow(checkOnOpen(rateLimiter));
  return group;
}

const HOST_CLASS = 'di-update-host';

function syncDot(button: HTMLElement): void {
  const update = availableUpdate();
  const dot = button.querySelector('.di-update-dot');
  const label = update
    ? `Settings (version ${update.version} is available)`
    : 'Settings';
  button.title = label;
  button.setAttribute('aria-label', label);
  if (!update) {
    dot?.remove();
  } else if (!dot) {
    const added = el('span', 'di-update-dot');
    added.setAttribute('aria-hidden', 'true');
    button.append(added);
  }
}

let listening = false;

/**
 * Marks a ⚙ with a dot while a newer version is listed, now and when
 * a check that is still under way comes back.
 */
export function markUpdateOn(button: HTMLElement): void {
  button.classList.add(HOST_CLASS);
  syncDot(button);
  if (listening) return;
  listening = true;
  onUpdateChecked(() => {
    document.querySelectorAll<HTMLElement>(`.${HOST_CLASS}`).forEach(syncDot);
  });
}
