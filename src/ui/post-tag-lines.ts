/**
 * The artist, copyright and character tags on a post's card, for Popular
 * Posts of both dashboards.
 */
import type {DanbooruPost} from '../types';
import {el} from './dom';

/** The most tags of a category a card names. */
const MOST = 5;

/**
 * A category's tags as Danbooru writes them, underscores and all, each a link
 * to every post of the tag, whoever uploaded it.
 */
function tagLine(
  label: 'Artist' | 'Copyright' | 'Character',
  tags = '',
): HTMLElement[] {
  const names = tags.split(' ').filter(Boolean);
  if (names.length === 0) return [];
  const line = el('div', '');
  line.append(el('strong', '', `${label}:`));
  names.slice(0, MOST).forEach((name, i) => {
    const link = el(
      'a',
      `di-popular-tag di-popular-tag--${label.toLowerCase()}`,
      name,
    );
    link.href = `/posts?tags=${encodeURIComponent(name)}`;
    link.target = '_blank';
    line.append(i ? ', ' : ' ', link);
  });
  if (names.length > MOST) line.append('…');
  return [line];
}

/** A line for each of the three categories the post has tags of. */
export function postTagLines(post: DanbooruPost): HTMLElement[] {
  return [
    ...tagLine('Artist', post.tag_string_artist),
    ...tagLine('Copyright', post.tag_string_copyright),
    ...tagLine('Character', post.tag_string_character),
  ];
}
