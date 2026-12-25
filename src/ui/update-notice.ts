/**
 * The update notice of both dashboards' settings popovers: the running
 * version, and, when the author has announced a newer one
 * (`core/update-check.ts`), a link that installs it and a link to its
 * announcement. The ⚙ that opens the popover carries a dot meanwhile.
 */
import {
  availableUpdate,
  onUpdateChecked,
  SCRIPT_INSTALL_URL,
  updateCheckKnown,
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

/**
 * The popover's Version group, as the settings groups are built: the
 * running version, then "up to date" or the newer version with its links.
 */
export function updateNoticeGroup(): HTMLElement {
  const group = el('div', 'di-setting-group di-update');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Version');
  const heading = el('div', 'di-setting-heading', 'Version');
  heading.setAttribute('aria-hidden', 'true');
  group.append(heading);

  const update = availableUpdate();
  const row = el('div', 'di-setting-row');
  row.append(
    el('span', 'di-update-current', `Danbooru Insights ${APP_VERSION}`),
  );
  if (!update && updateCheckKnown()) {
    row.append(el('span', 'di-update-state', 'Up to date'));
  }
  group.append(row);
  if (!update) return group;

  group.dataset.update = update.version;
  group.append(
    el('div', 'di-update-new', `Version ${update.version} is available.`),
  );
  const actions = el('div', 'di-update-actions');
  actions.append(
    newTabLink(
      'di-update-install',
      SCRIPT_INSTALL_URL,
      `Install ${update.version}`,
    ),
  );
  // No post to point at when the version was named in a post since gone.
  if (update.postId > 0) {
    actions.append(
      newTabLink(
        'di-update-notes',
        `/forum_posts/${update.postId}`,
        "What's new",
      ),
    );
  }
  group.append(
    actions,
    el(
      'div',
      'di-setting-hint',
      'Your userscript manager asks to install it in a new tab. Reload this page afterwards.',
    ),
  );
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
 * Marks a ⚙ with a dot while a newer version is announced, now and when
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
