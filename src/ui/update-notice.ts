/**
 * The update notice of both dashboards' settings popovers: the running
 * version beside the newest one the author's forum post lists
 * (`core/update-check.ts`), a button that asks again, and, for a newer
 * one, a link that installs it and a link to its CHANGELOG section. The ⚙ that opens the popover carries a dot meanwhile.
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

function newTabLink(className: string, href: string, text: string) {
  const a = el('a', className, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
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
  const update = availableUpdate();
  if (update) return `Version ${update.version} is available.`;
  if (checking) return 'Checking…';
  if (updateCheckFailed()) return 'Could not check just now. Try again later.';
  return newestVersion() ? 'You have the newest version.' : '';
}

/**
 * The popover's Version group, as the settings groups are built: the
 * running version and the newest one, whether they are the same, the newer
 * one's links and a "Check again". Building it asks when the last answer
 * is more than five minutes old, and the answer is written in as it comes.
 */
export function updateNoticeGroup(rateLimiter: RateLimitedFetch): HTMLElement {
  const group = el('div', 'di-setting-group di-update');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Version');
  const heading = el('div', 'di-setting-heading', 'Version');
  heading.setAttribute('aria-hidden', 'true');
  const newest = versionRow('Newest version', 'di-update-newest', '');
  const state = el('div', 'di-update-state');
  state.setAttribute('role', 'status');
  const line = el('div', 'di-update-line');
  line.append(state);
  const actions = el('div', 'di-update-actions');
  // One button throughout: drawn anew it would drop the focus.
  const again = el('button', 'di-popover-btn di-update-again', 'Check again');
  again.type = 'button';
  actions.append(again);
  const hint = el(
    'div',
    'di-setting-hint',
    'Your userscript manager asks to install it in a new tab. Reload this page afterwards.',
  );
  group.append(
    heading,
    versionRow('Your version', 'di-update-current', APP_VERSION),
    newest,
    line,
    actions,
    hint,
  );

  let checking = false;
  const fill = () => {
    const update = availableUpdate();
    newest.lastElementChild!.textContent =
      newestVersion() ?? (checking ? '…' : 'Unknown');
    state.textContent = stateWords(checking);
    // Not `disabled`, which would take the focus off it.
    again.setAttribute('aria-disabled', String(checking));
    if (group.dataset.update !== update?.version) {
      group.querySelectorAll('a').forEach(link => link.remove());
      if (update) {
        const {version} = update;
        line.append(
          newTabLink('di-update-notes', releaseNotesUrl(version), "What's new"),
        );
        again.before(
          newTabLink(
            'di-popover-btn di-update-install',
            SCRIPT_INSTALL_URL,
            `Install ${version}`,
          ),
        );
      }
    }
    if (update) group.dataset.update = update.version;
    else delete group.dataset.update;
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
