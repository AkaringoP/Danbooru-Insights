/**
 * Draws the profile card's badges (`core/signature-badges.ts`): a crown for a
 * major character ("Self-made" in its place when half of the character's
 * posts or more are the user's), a pen nib on yellowed paper for a user of original
 * works, a star for the signature character's uploads and a pair of heads for
 * how many characters could be the signature one (the note calls them
 * candidates: the card names one), the last two in their tier's colours. The
 * exact numbers and what the next tier takes are in a badge's note: a mouse
 * or a keyboard focus shows it, a tap on a touch screen.
 */
import {
  MAJOR_MIN_POSTS,
  ORIGINAL_MIN_SHARE,
  ORIGINAL_MIN_UPLOADS,
  SELF_MADE_SHARE,
  cardBadges,
  type BadgeOriginal,
  type BadgeSignature,
  type BadgeTier,
  type CardBadge,
} from '../core/signature-badges';
import {SIGNATURE_RULE_WORDS} from '../core/signature-tags';
import {characterLabel, sharePercent} from '../utils';
import {attachTapTooltip} from './tap-tooltip';
import {isTouchDevice} from './two-step-tap';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Each badge's icon, on a 24 × 24 grid. */
const ICONS: Record<CardBadge['kind'], string> = {
  major:
    'M3 18.5 1.8 7.6l5.6 4L12 4l4.6 7.6 5.6-4L21 18.5zM4 19.6h16a1.2 1.2 0 0 1 0 2.4H4a1.2 1.2 0 0 1 0-2.4z',
  original:
    'M8 1.5h8l1.2 5.2c1.9 2.3 2.6 4.6 1.9 6.9L12.7 23v-8.2a2 2 0 1 0-1.4 0V23L4.9 13.6c-.7-2.3 0-4.6 1.9-6.9z',
  uploads:
    'm12 2 3 6.6 7.2.8-5.4 4.8 1.6 7.1L12 17.6l-6.4 3.7 1.6-7.1L1.8 9.4 9 8.6z',
  characters:
    'M8.5 3.3a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4zM1 21c0-5 3.2-7.6 7.5-7.6S16 16 16 21zM14.5 3.7a4.2 4.2 0 1 1 .8 7.5 7 7 0 0 0-.8-7.5zM18 21c0-3-.9-5.5-2.6-7.2 4.3-.6 7.6 2 7.6 7.2z',
};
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
function chipText(badge: CardBadge): string {
  if (badge.kind === 'major') return badge.selfMade ? 'Self-made' : 'Major';
  if (badge.kind === 'original') return 'Original';
  const {from} = badge;
  return from >= 1000 ? `${from / 1000}K+` : `${from}+`;
}

function originalNote({uploads, total}: BadgeOriginal): string {
  const share = `${ORIGINAL_MIN_SHARE * 100}%+`;
  return `Original: ${fmt(ORIGINAL_MIN_UPLOADS)}+ uploads of original works, ${share} of all uploads. ${fmt(uploads)} of ${fmt(total)} (${sharePercent(uploads / total)}).`;
}

function signatureNote(
  badge: Exclude<CardBadge, {kind: 'original'}>,
  {uploads, posts}: BadgeSignature,
  character: string,
): string {
  const name = characterLabel(character);
  if (badge.kind === 'major' && badge.selfMade) {
    const half = `${SELF_MADE_SHARE * 100}%+`;
    return `Self-made Major: ${half} of the posts of a character with ${fmt(MAJOR_MIN_POSTS)}+. ${name}: ${fmt(uploads)} of ${fmt(posts)} (${sharePercent(uploads / posts)}).`;
  }
  if (badge.kind === 'major') {
    return `Major: a character with ${fmt(MAJOR_MIN_POSTS)}+ posts on Danbooru. ${name} has ${fmt(posts)}.`;
  }
  const {kind, tier, count, next} = badge;
  const what =
    kind === 'uploads'
      ? `${fmt(count)} uploads of ${name}.`
      : `${fmt(count)} candidates for signature character (${SIGNATURE_RULE_WORDS}).`;
  const above = next ? ` ${capital(next.tier)} from ${fmt(next.from)}.` : '';
  return `${capital(tier)}: ${what}${above}`;
}

type Look = BadgeTier | 'major' | 'selfmade' | 'original';

/** How long a round of each look's own effect takes, in seconds. */
const ROUND_S: Partial<Record<Look, readonly [min: number, max: number]>> = {
  diamond: [6, 9], // the flowing colour
  master: [6, 9],
  selfmade: [6, 9], // the flowing colour and the crown's flash
};

const between = (min: number, max: number) => min + Math.random() * (max - min);

/** Puts `el`'s effect on a clock of its own, entered somewhere in a round. */
function scatter(el: HTMLElement, [min, max]: readonly [number, number]): void {
  const round = between(min, max);
  el.style.setProperty('--di-badge-round', `${round.toFixed(2)}s`);
  el.style.setProperty(
    '--di-badge-start',
    `${(-Math.random() * round).toFixed(2)}s`,
  );
}

/** Where a major or self-made badge's sparks twinkle: across it in %, down it in px. */
const SPARKS = [
  [10, -5],
  [38, 11],
  [66, -5],
  [88, 9],
] as const;
/** A master badge's embers. */
const EMBERS = 6;

/** The points of light of a major, a self-made or a master badge. */
function lights(look: Look): HTMLElement[] {
  const light = (cls: string, across: number) => {
    const el = document.createElement('span');
    el.className = cls;
    el.style.left = `${across.toFixed(1)}%`;
    return el;
  };
  if (look === 'major' || look === 'selfmade') {
    return SPARKS.map(([across, down]) => {
      const el = light('di-badge-spark', across + between(-5, 5));
      el.style.top = `${down}px`;
      scatter(el, [3, 6]);
      return el;
    });
  }
  if (look !== 'master') return [];
  return Array.from({length: EMBERS}, (_, i) => {
    const el = light('di-badge-ember', 8 + i * 15 + between(0, 8));
    el.style.setProperty('--di-badge-drift', `${between(-4, 4).toFixed(1)}px`);
    scatter(el, [2.4, 4]);
    return el;
  });
}

function lookOf(badge: CardBadge): Look {
  if (badge.kind === 'major') return badge.selfMade ? 'selfmade' : 'major';
  return badge.kind === 'original' ? 'original' : badge.tier;
}

function badgeEl(badge: CardBadge, note: string): HTMLElement {
  const look = lookOf(badge);
  const el = document.createElement('span');
  el.className = `di-badge di-badge--${look}`;
  el.dataset.badge = badge.kind;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', `${chipText(badge)}. ${note}`);
  el.tabIndex = 0;
  const round = ROUND_S[look];
  if (round) scatter(el, round);
  const body = document.createElement('span');
  body.className = 'di-badge-body';
  const chip = document.createElement('span');
  chip.className = 'di-badge-chip';
  chip.append(
    svg('di-badge-icon', '0 0 24 24', ICONS[badge.kind]),
    chipText(badge),
  );
  // Before the chip, which covers the embers until they rise over it.
  body.append(...lights(look), chip);
  const tip = document.createElement('span');
  tip.className = 'di-badge-note';
  tip.setAttribute('aria-hidden', 'true');
  tip.textContent = note;
  el.append(body, tip);
  if (isTouchDevice()) attachTapTooltip(el, el, 'di-badge--open');
  return el;
}

/** What the card knows that badges are given for. */
export interface BadgeFacts {
  /** The user's signature character, a tag name. */
  signature?: BadgeSignature & {character: string};
  original?: BadgeOriginal;
}

/** The row of the user's badges, null without one. */
export function createBadges({
  signature,
  original,
}: BadgeFacts): HTMLElement | null {
  const badges = cardBadges(signature, original);
  if (!badges.length) return null;
  const note = (badge: CardBadge): string => {
    if (badge.kind !== 'original') {
      return signature
        ? signatureNote(badge, signature, signature.character)
        : '';
    }
    return original ? originalNote(original) : '';
  };
  const row = document.createElement('div');
  row.className = 'di-badges';
  row.append(...badges.map(b => badgeEl(b, note(b))));
  return row;
}
