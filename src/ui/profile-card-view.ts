/**
 * The profile card's DOM (v10 stage 4): drawn at once from what the page
 * already says (name, level, join date, uploads, next milestone), then
 * filled when {@link ProfileCardData} arrives — the picture, the top
 * character and copyright, the ratings and deleted share, the monthly line.
 * DOM nodes only, no HTML strings. White text over a dark veil on the
 * picture, so it reads whatever the picture and the theme.
 */
import {
  CARD_RATINGS,
  type CardRating,
  type CardTrend,
  type ProfileCardData,
} from '../core/profile-card';
import {createSparkline} from './sparkline';

const RATING_NAMES: Record<CardRating, string> = {
  g: 'General',
  s: 'Sensitive',
  q: 'Questionable',
  e: 'Explicit',
};

/** What the page says about the user, drawn before anything loads. */
export interface ProfileCardHeader {
  /** The name as shown. */
  name: string;
  /** The name as searched (`user:<searchName>`). */
  searchName: string;
  level: string | null;
  /** `YYYY-MM-DD`, or null when the profile did not say. */
  joined: string | null;
  total: number | null;
  nextMilestone: number | null;
}

export interface ProfileCardView {
  el: HTMLElement;
  /** Draws the loaded parts. */
  fill(data: ProfileCardData): void;
  /** The card could not load: the logo, and the page's facts only. */
  fail(): void;
}

function div(cls: string, text?: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function bold(text: string): HTMLElement {
  const b = document.createElement('b');
  b.textContent = text;
  return b;
}

function searchLink(tags: string, text: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'di-pcard-link';
  a.href = `/posts?tags=${encodeURIComponent(tags)}`;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  return a;
}

/** A tag as read: underscores as spaces. */
function tagText(tag: string): string {
  return tag.replace(/_/g, ' ');
}

/** "1st", "2nd", "10,000th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n.toLocaleString('en-US')}${suffix}`;
}

/** A share in percent: one decimal under 10%, whole above. */
export function percentText(part: number, whole: number): string {
  if (whole <= 0) return '0%';
  const pct = (part / whole) * 100;
  return pct > 0 && pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

function factsLine(header: ProfileCardHeader): HTMLElement {
  const line = div('di-pcard-line');
  const parts: Array<string | HTMLElement> = [];
  if (header.level) parts.push(header.level);
  if (header.joined) parts.push(`joined ${header.joined}`);
  if (header.total !== null) {
    const span = document.createElement('span');
    span.append(bold(header.total.toLocaleString('en-US')), ' uploads');
    parts.push(span);
  }
  parts.forEach((p, i) => {
    if (i) line.append(' · ');
    line.append(p);
  });
  return line;
}

function milestoneLine(header: ProfileCardHeader): HTMLElement | null {
  const {total, nextMilestone} = header;
  if (total === null || nextMilestone === null || nextMilestone <= total) {
    return null;
  }
  return div(
    'di-pcard-line',
    `${(nextMilestone - total).toLocaleString('en-US')} to the ${ordinal(nextMilestone)} upload`,
  );
}

function tagsLine(data: ProfileCardData, user: string): HTMLElement | null {
  const tags = [data.character, data.copyright].filter((t): t is string => !!t);
  if (!tags.length) return null;
  const line = div('di-pcard-line', 'Most uploaded: ');
  tags.forEach((tag, i) => {
    if (i) line.append(' · ');
    const link = searchLink(`user:${user} ${tag}`, tagText(tag));
    link.classList.add('di-pcard-tag');
    line.append(link);
  });
  return line;
}

function ratingsBlock(
  ratings: Record<CardRating, number>,
  base: number,
): HTMLElement {
  const block = div('di-pcard-ratings');
  const bar = div('di-pcard-bar');
  bar.setAttribute('role', 'img');
  bar.setAttribute(
    'aria-label',
    CARD_RATINGS.map(
      r => `${RATING_NAMES[r]} ${percentText(ratings[r], base)}`,
    ).join(', '),
  );
  const keys = div('di-pcard-keys');
  keys.setAttribute('aria-hidden', 'true');
  for (const r of CARD_RATINGS) {
    if (ratings[r] > 0) {
      const seg = document.createElement('span');
      seg.className = `di-pcard-seg di-pcard-seg--${r}`;
      seg.style.width = `${(ratings[r] / base) * 100}%`;
      bar.appendChild(seg);
    }
    keys.appendChild(
      div(
        'di-pcard-key',
        `${r.toUpperCase()} ${percentText(ratings[r], base)}`,
      ),
    );
  }
  block.append(bar, keys);
  return block;
}

function mixBlock(data: ProfileCardData, user: string): HTMLElement {
  const mix = div('di-pcard-mix');
  const base = data.base;
  if (data.ratings && base) mix.appendChild(ratingsBlock(data.ratings, base));
  if (data.deleted !== null && base) {
    const line = div('di-pcard-line');
    const link = searchLink(
      `user:${user} status:deleted`,
      percentText(data.deleted, base),
    );
    line.append('Deleted ', link, ` (${data.deleted.toLocaleString('en-US')})`);
    mix.appendChild(line);
  }
  if (data.background) {
    const a = document.createElement('a');
    a.className = 'di-pcard-link di-pcard-credit';
    a.href = `/posts/${data.background.postId}`;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = `Picture: post #${data.background.postId}`;
    mix.appendChild(a);
  }
  return mix;
}

function monthText(entry: {date: string}): string {
  return entry.date.slice(0, 7);
}

function trendBlock(trend: CardTrend): HTMLElement {
  const box = div('di-pcard-trend');
  if (trend.state === 'locked') {
    box.classList.add('di-pcard-trend--note');
    box.textContent = '🔒 Monthly uploads need a login. Log in to see them.';
    return box;
  }
  if (trend.state === 'failed') {
    box.classList.add('di-pcard-trend--note');
    box.textContent = 'Danbooru did not return the monthly uploads.';
    return box;
  }
  const {months} = trend;
  if (!months.length) return box;
  const first = monthText(months[0]);
  const last = monthText(months[months.length - 1]);
  let peak = months[0];
  for (const m of months) if (m.count > peak.count) peak = m;
  const label = div(
    'di-pcard-trend-label',
    `Uploads a month · ${first} to ${last}`,
  );
  label.setAttribute('aria-hidden', 'true');
  box.append(
    label,
    createSparkline(
      months.map(m => m.count),
      {
        height: 30,
        label: `Uploads a month from ${first} to ${last}, most in ${monthText(peak)} (${peak.count.toLocaleString('en-US')})`,
      },
    ),
  );
  return box;
}

/** Shows `url` behind the card once it has loaded; the logo if it fails. */
function showPicture(art: HTMLElement, url: string | null): void {
  if (!url) {
    art.classList.add('di-pcard-art--logo');
    return;
  }
  const img = new Image();
  img.onload = () => {
    art.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
    art.classList.add('di-pcard-art--shown');
  };
  img.onerror = () => art.classList.add('di-pcard-art--logo');
  img.src = url;
}

/** The card for `header`, its loaded parts still to come. */
export function createProfileCard(header: ProfileCardHeader): ProfileCardView {
  const el = document.createElement('section');
  el.className = 'di-pcard';
  el.setAttribute('aria-label', `${header.name}'s profile card`);
  el.dataset.state = 'loading';
  const art = div('di-pcard-art');
  art.setAttribute('aria-hidden', 'true');
  const veil = div('di-pcard-veil');
  veil.setAttribute('aria-hidden', 'true');
  const top = div('di-pcard-top');
  const who = div('di-pcard-who');
  who.append(div('di-pcard-name', header.name), factsLine(header));
  const milestone = milestoneLine(header);
  if (milestone) who.appendChild(milestone);
  top.appendChild(who);
  const trend = div('di-pcard-trend di-pcard-trend--note', 'Loading…');
  el.append(art, veil, top, trend);

  return {
    el,
    fill(data) {
      el.dataset.state = 'ready';
      const tags = tagsLine(data, header.searchName);
      if (tags) who.insertBefore(tags, milestone);
      top.appendChild(mixBlock(data, header.searchName));
      trend.replaceWith(trendBlock(data.trend));
      showPicture(art, data.background?.url ?? null);
    },
    fail() {
      el.dataset.state = 'failed';
      trend.textContent = '';
      showPicture(art, null);
    },
  };
}
