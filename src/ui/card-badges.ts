/**
 * Draws the profile card's badges (`core/signature-badges.ts`): a crown for a
 * major character, a star for its uploads and a pair of heads for how many
 * signature characters there are, the last two in their tier's colours. The
 * exact numbers and what the next tier takes are in a badge's note: a mouse
 * or a keyboard focus shows it, a tap on a touch screen.
 */
import {
  signatureBadges,
  type BadgeSignature,
  type SignatureBadge,
} from '../core/signature-badges';
import {
  SIGNATURE_MIN_SHARE,
  SIGNATURE_MIN_UPLOADS,
} from '../core/signature-tags';
import {characterLabel, sharePercent} from '../utils';
import {attachTapTooltip} from './tap-tooltip';
import {isTouchDevice} from './two-step-tap';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Each badge's icon, on a 24 × 24 grid. */
const ICONS: Record<SignatureBadge['kind'], string> = {
  major:
    'M3 18.5 1.8 7.6l5.6 4L12 4l4.6 7.6 5.6-4L21 18.5zM4 19.6h16a1.2 1.2 0 0 1 0 2.4H4a1.2 1.2 0 0 1 0-2.4z',
  uploads:
    'm12 2 3 6.6 7.2.8-5.4 4.8 1.6 7.1L12 17.6l-6.4 3.7 1.6-7.1L1.8 9.4 9 8.6z',
  characters:
    'M8.5 3.3a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4zM1 21c0-5 3.2-7.6 7.5-7.6S16 16 16 21zM14.5 3.7a4.2 4.2 0 1 1 .8 7.5 7 7 0 0 0-.8-7.5zM18 21c0-3-.9-5.5-2.6-7.2 4.3-.6 7.6 2 7.6 7.2z',
};
/** A master badge's left wing, three feathers. */
const WING =
  'M13.5 17.5C8.5 17 4 13 1 1.5c3 3.8 6 5.5 9.5 6.3M13.5 17.5c-4.5.5-8-1.5-10.3-5.5M13.5 17.5c-3 2-6 1.5-8-1L13.5 8z';

function svg(cls: string, viewBox: string, path: string): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('class', cls);
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', path);
  el.append(shape);
  return el;
}

const fmt = (n: number) => n.toLocaleString('en-US');
const capital = (word: string) => word[0].toUpperCase() + word.slice(1);

/** What a chip says: a tier by what it takes, "500+", "10K+". */
function chipText(badge: SignatureBadge): string {
  if (badge.kind === 'major') return 'Major';
  const {from} = badge;
  return from >= 1000 ? `${from / 1000}K+` : `${from}+`;
}

function noteText(
  badge: SignatureBadge,
  {uploads, posts}: BadgeSignature,
  character: string,
  user: string,
): string {
  const name = characterLabel(character);
  if (badge.kind === 'major') {
    return `Major: ${fmt(posts)} posts of ${name} on Danbooru, ${sharePercent(uploads / posts)} of them by ${user}.`;
  }
  const {kind, tier, count, next} = badge;
  const what =
    kind === 'uploads'
      ? `${fmt(count)} uploads of ${name}.`
      : `${fmt(count)} signature characters (${SIGNATURE_MIN_UPLOADS}+ uploads, ${SIGNATURE_MIN_SHARE * 100}%+ of the posts).`;
  const above = next ? ` ${capital(next.tier)} from ${fmt(next.from)}.` : '';
  return `${capital(tier)}: ${what}${above}`;
}

function badgeEl(badge: SignatureBadge, note: string): HTMLElement {
  const look = badge.kind === 'major' ? 'major' : badge.tier;
  const el = document.createElement('span');
  el.className = `di-badge di-badge--${look}`;
  el.dataset.badge = badge.kind;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', `${chipText(badge)}. ${note}`);
  el.tabIndex = 0;
  const body = document.createElement('span');
  body.className = 'di-badge-body';
  if (look === 'master') {
    body.append(
      svg('di-badge-wing', '0 0 14 20', WING),
      svg('di-badge-wing di-badge-wing--right', '0 0 14 20', WING),
    );
  }
  const chip = document.createElement('span');
  chip.className = 'di-badge-chip';
  chip.append(
    svg('di-badge-icon', '0 0 24 24', ICONS[badge.kind]),
    chipText(badge),
  );
  body.append(chip);
  const tip = document.createElement('span');
  tip.className = 'di-badge-note';
  tip.setAttribute('aria-hidden', 'true');
  tip.textContent = note;
  el.append(body, tip);
  if (isTouchDevice()) attachTapTooltip(el, el, 'di-badge--open');
  return el;
}

/** The row of badges for the user's signature character, null without one. */
export function createBadges(
  signature: BadgeSignature,
  character: string,
  user: string,
): HTMLElement | null {
  const badges = signatureBadges(signature);
  if (!badges.length) return null;
  const row = document.createElement('div');
  row.className = 'di-badges';
  row.append(
    ...badges.map(b => badgeEl(b, noteText(b, signature, character, user))),
  );
  return row;
}
