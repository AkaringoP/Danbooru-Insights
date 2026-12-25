/**
 * Asking not to be drawn on other people's Uploader Type charts, or to be
 * drawn again: a DMail to the script's author, which only the account itself
 * can send, so the request is known to be its own. The script sends nothing:
 * it gives the address of Danbooru's own form, filled in
 * (`DmailsController#new` takes `dmail[to_id]`, `dmail[title]` and
 * `dmail[body]`; danbooru `f7128f8`), and the account presses Send.
 *
 * The author then adds the user id to the list the sample's script reads
 * (`scripts/build-uploader-type-sample.ts --not-drawn`), or takes it off.
 */
import {APP_AUTHOR_ID} from '../version';

export type ChartRequestKind = 'hide' | 'show';

const TEXT: Readonly<Record<ChartRequestKind, {title: string; body: string}>> =
  {
    hide: {
      title: 'DanbooruInsights: leave me out of Uploader Type',
      body:
        "Please do not draw my account on other people's Uploader Type " +
        'charts, or list it among their similar uploaders.',
    },
    show: {
      title: 'DanbooruInsights: draw me in Uploader Type again',
      body: "Please draw my account on other people's Uploader Type charts again.",
    },
  };
const NOTE =
  '\n\n(Written by the DanbooruInsights userscript. Sending this DMail is ' +
  'the request: it shows with the next release.)';

/** Danbooru's new-DMail form, filled in for the request. */
export function chartRequestUrl(kind: ChartRequestKind): string {
  const query = new URLSearchParams({
    'dmail[to_id]': String(APP_AUTHOR_ID),
    'dmail[title]': TEXT[kind].title,
    'dmail[body]': TEXT[kind].body + NOTE,
  });
  return `/dmails/new?${query}`;
}

/** The logged-in viewer's user id, null for a logged-out one. */
export function viewerUserId(): number | null {
  const id = Number(document.body?.dataset.currentUserId);
  return Number.isInteger(id) && id > 0 ? id : null;
}
