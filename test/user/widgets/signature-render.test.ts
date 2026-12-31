// @vitest-environment jsdom
/**
 * Signature Characters' drawing: the lead tag's sentence, the totals, the
 * two lists with "Show all", the tabs, the map's dots and the states
 * without data.
 */
import {describe, expect, it, vi} from 'vitest';
import type {
  SignatureData,
  SignatureKindData,
  SignatureTag,
} from '../../../src/core/signature-tags';
import {drawSignatureMap} from '../../../src/apps/user-widgets/signature-map';
import {
  renderSignature,
  type SignatureState,
  type SignatureViewOptions,
} from '../../../src/apps/user-widgets/signature-render';
import {sharePercent, tagLabel} from '../../../src/utils';

const tag = (name: string, uploads: number, posts: number): SignatureTag => ({
  name,
  uploads,
  posts,
  share: uploads / posts,
  first: '2022-09-22',
});

const kind = (over: Partial<SignatureKindData> = {}): SignatureKindData => ({
  kind: 'character',
  signature: [],
  nearlyAll: [],
  others: [],
  covered: 0,
  closest: null,
  main: null,
  pictureIds: [],
  capped: false,
  ...over,
});

const characters = () =>
  kind({
    signature: [
      tag('oma_kokichi', 2511, 9831),
      tag('saihara_shuichi', 1281, 8000),
      tag('gavis_bettel', 617, 982),
      tag('fourth_(series)', 300, 1000),
      tag('fifth', 120, 400),
    ],
    nearlyAll: [tag('small_one', 54, 62)],
    others: [tag('big_one', 400, 90000), tag('tiny', 25, 3000)],
    covered: 4274,
    pictureIds: [[77, 78]],
  });

const optionsOf = (
  over: Partial<SignatureViewOptions> = {},
): SignatureViewOptions => ({
  userName: 'mochi_dango',
  userLabel: 'Mochi Dango',
  levelClass: 'user-gold',
  signal: new AbortController().signal,
  listen: () => {},
  loadPicture: async () => null,
  loadRank: async () => null,
  ...over,
});

function draw(
  state: SignatureState,
  over: Partial<SignatureViewOptions> = {},
): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  renderSignature(host, state, optionsOf(over));
  return host;
}

const data = (
  kinds: SignatureData['kinds'],
  uploads = 10165,
): SignatureState => ({
  kind: 'data',
  data: {uploads, kinds},
});

const text = (host: HTMLElement, selector: string) =>
  host.querySelector(selector)?.textContent ?? null;
const texts = (host: HTMLElement, selector: string) =>
  [...host.querySelectorAll(selector)].map(e => e.textContent);
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('sharePercent', () => {
  it('writes whole numbers from 10% and a decimal below, never rounded up', () => {
    expect(sharePercent(0.2554)).toBe('25%');
    expect(sharePercent(0.999)).toBe('99%');
    expect(sharePercent(1)).toBe('100%');
    expect(sharePercent(0.0999)).toBe('9.9%');
    expect(sharePercent(0.0304)).toBe('3%');
    expect(sharePercent(0.0005)).toBe('<0.1%');
    expect(sharePercent(0)).toBe('0%');
    // 57 / 100 * 100 falls just short of 57.
    expect(sharePercent(57 / 100)).toBe('57%');
    expect(sharePercent(1991 / 1992)).toBe('99%');
  });
});

describe('tagLabel', () => {
  it("capitalises a character's name, not what is in brackets", () => {
    const label = (tag: string) => tagLabel(tag, 'character');
    expect(label('haru_haru_(koikoko)')).toBe('Haru Haru (koikoko)');
    expect(label('artoria_pendragon_(swimsuit_ruler)_(fate)')).toBe(
      'Artoria Pendragon (swimsuit ruler) (fate)',
    );
    expect(label('hatsune_miku')).toBe('Hatsune Miku');
    expect(label('c.c.')).toBe('C.C.');
    expect(label('2b_(nier:automata)')).toBe('2b (nier:automata)');
  });

  it('leaves copyrights and artists as Danbooru writes them', () => {
    expect(tagLabel('blue_archive', 'copyright')).toBe('blue archive');
    expect(tagLabel('some_artist', 'artist')).toBe('some artist');
  });
});

describe('the lead tag', () => {
  it('is said in a sentence that ends with the user in their level colour', () => {
    const host = draw(data({character: characters()}));
    expect(text(host, '.di-sig-big')).toBe('25%');
    expect(text(host, '.di-sig-lead')).toBe(
      'of everything Danbooru has of Oma Kokichi was uploaded by Mochi Dango.',
    );
    // The colour alone, no link: the profile is the page underneath.
    const user = host.querySelector('.di-sig-user');
    expect(user?.classList.contains('user-gold')).toBe(true);
    expect(user?.tagName).toBe('SPAN');
    const link = host.querySelector<HTMLAnchorElement>(
      '.di-sig-lead .di-sig-link',
    );
    expect(link?.getAttribute('href')).toBe(
      '/posts?tags=user%3Amochi_dango%20oma_kokichi',
    );
    expect(link?.getAttribute('data-di-rank-tag')).toBe('oma_kokichi');
  });

  it('gives its uploads, posts and first upload, and the rank once known', async () => {
    const host = draw(data({character: characters()}), {
      loadRank: async () => 2,
    });
    expect(text(host, '.di-sig-facts')).toBe(
      '2,511 of 9,831 posts · first one 2022-09-22',
    );
    await settle();
    expect(text(host, '.di-sig-facts')).toBe(
      '2,511 of 9,831 posts · first one 2022-09-22 · #2 uploader of the character',
    );
  });

  it('keeps the facts as they are when the rank cannot be had', async () => {
    const host = draw(data({character: characters()}), {
      loadRank: () => Promise.reject(new Error('403')),
    });
    await settle();
    expect(text(host, '.di-sig-facts')).not.toContain('#');
  });

  it('shows the first picture Danbooru gives, linked to its post', async () => {
    const loadPicture = vi.fn(async () => ({
      id: 78,
      url: 'https://cdn.donmai.us/720x720/78.webp',
    }));
    const host = draw(data({character: characters()}), {loadPicture});
    await settle();
    expect(loadPicture).toHaveBeenCalledWith([[77, 78]]);
    const picture = host.querySelector<HTMLAnchorElement>('.di-sig-picture');
    expect(picture?.getAttribute('href')).toBe('/posts/78');
    expect(picture?.querySelector('img')?.getAttribute('alt')).toBe(
      'An upload of Oma Kokichi',
    );
  });

  it('takes the picture box away when no post has an image', async () => {
    const host = draw(data({character: characters()}));
    expect(host.querySelector('.di-sig-picture')).not.toBeNull();
    await settle();
    expect(host.querySelector('.di-sig-picture')).toBeNull();
  });
});

describe('the totals', () => {
  it('count each list and the uploads with one of their tags', () => {
    const host = draw(data({character: characters()}));
    expect(texts(host, '.di-sig-total-value')).toEqual(['5', '1', '4,274']);
    expect(texts(host, '.di-sig-total-what')).toEqual([
      'signature characters',
      'mostly theirs',
      'uploads with one of them',
    ]);
    expect(texts(host, '.di-sig-total-note')[2]).toBe('42% of all uploads');
    // A tag that meets both rules is in the first list, and the note says so.
    expect(texts(host, '.di-sig-total-note')[1]).toBe(
      '50+ uploads, 50%+ of the posts, not a signature',
    );
  });

  it('leave out a list that has no tag', () => {
    const host = draw(
      data({
        character: kind({nearlyAll: [tag('small_one', 54, 62)], covered: 54}),
      }),
    );
    expect(texts(host, '.di-sig-total-what')).toEqual([
      'mostly theirs',
      'uploads with one of them',
    ]);
    expect(texts(host, '.di-sig-list-title')).toEqual(['Mostly theirs · 1']);
    expect(text(host, '.di-sig-big')).toBe('87%');
  });
});

describe('the lists', () => {
  it('show three rows, the whole list in a window of its own', () => {
    // jsdom has no modal dialogs.
    const proto = HTMLDialogElement.prototype;
    proto.showModal = function () {
      this.setAttribute('open', '');
    };
    proto.close = function () {
      this.removeAttribute('open');
    };
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const host = draw(data({character: characters()}));
    const list = host.querySelectorAll('.di-sig-list')[0];
    expect(list.querySelectorAll('.di-sig-row')).toHaveLength(3);
    const all = host.querySelector<HTMLButtonElement>('.di-sig-more')!;
    expect(all.textContent).toBe('Show all 5');
    expect(all.getAttribute('aria-haspopup')).toBe('dialog');
    all.click();
    const dialog = host.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-label')).toBe('Signature characters');
    expect(dialog.querySelector('.di-sig-list-title')?.textContent).toBe(
      'Signature characters · 5',
    );
    expect(texts(dialog, '.di-sig-place')).toEqual(['1', '2', '3', '4', '5']);
    expect(texts(dialog, '.di-sig-link').slice(-2)).toEqual([
      'Fourth (series)',
      'Fifth',
    ]);
    // The widget itself stays as it was.
    expect(list.querySelectorAll('.di-sig-row')).toHaveLength(3);

    // Its own history entry, which closing by hand takes back.
    expect(history.state.diListDialog).toBe(true);
    dialog.querySelector<HTMLButtonElement>('.di-list-dialog-close')!.click();
    expect(host.querySelector('dialog')).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);

    // A click on what is left of the dialog around its box closes it; a
    // drag that began in the list and ended there does not.
    all.click();
    const open = () => host.querySelector('dialog')!;
    open()
      .querySelector('.di-list-dialog-body')!
      .dispatchEvent(new Event('pointerdown', {bubbles: true}));
    open().dispatchEvent(new MouseEvent('click'));
    expect(open().open).toBe(true);
    open().dispatchEvent(new Event('pointerdown'));
    open().dispatchEvent(new MouseEvent('click'));
    expect(host.querySelector('dialog')).toBeNull();
    expect(back).toHaveBeenCalledTimes(2);
    back.mockClear();
    all.click();
    open().querySelector<HTMLButtonElement>('.di-list-dialog-close')!.click();

    // The browser's back has taken it already.
    all.click();
    history.replaceState(null, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(host.querySelector('dialog')).toBeNull();
    expect(back).toHaveBeenCalledTimes(1);

    // A drawing that comes while it is open leaves it.
    all.click();
    renderSignature(host, {kind: 'loading'}, optionsOf());
    expect(host.querySelector('dialog')?.open).toBe(true);
    expect(host.querySelectorAll('.di-sig-frame')).toHaveLength(1);
    history.replaceState(null, '');
    window.dispatchEvent(new PopStateEvent('popstate'));
    back.mockRestore();
  });

  it('give the counts one width in both, the longest of all rows', () => {
    const host = draw(data({character: characters()}));
    const widths = [...host.querySelectorAll<HTMLElement>('.di-sig-rows')].map(
      l => l.style.getPropertyValue('--di-sig-counts'),
    );
    // "2,511 of 9,831": eight digits, two commas, " of ".
    expect(widths).toEqual(['12.2ch', '12.2ch']);
  });

  it('have no "Show all" for three rows or fewer', () => {
    const host = draw(data({character: characters()}));
    expect(host.querySelectorAll('.di-sig-more')).toHaveLength(1);
  });

  it('number the rows shown at first, the second list counting on', () => {
    const host = draw(data({character: characters()}));
    expect(texts(host, '.di-sig-no')).toEqual(['1', '2', '3', '4']);
  });

  it('give each tag its share and its uploads of the posts', () => {
    const host = draw(data({character: characters()}));
    const row = host.querySelectorAll('.di-sig-row')[2];
    expect(row.querySelector('.di-sig-name')?.textContent).toBe('Gavis Bettel');
    expect(row.querySelector('.di-sig-pct')?.textContent).toBe('62%');
    expect(row.querySelector('.di-sig-of')?.textContent).toBe('617 of 982');
    expect(row.querySelector<HTMLElement>('.di-sig-fill')?.style.width).toBe(
      '62.8%',
    );
  });
});

describe('the tabs', () => {
  const copyright = kind({
    kind: 'copyright',
    signature: [tag('danganronpa_(series)', 5000, 40000)],
    covered: 5000,
  });
  const artist = kind({kind: 'artist', others: [tag('someone', 30, 900)]});

  it('are drawn for every kind, with a tag in a list or not', () => {
    const host = draw(data({character: characters(), copyright, artist}));
    expect(texts(host, '.di-sig-tabs button')).toEqual([
      'Character',
      'Copyright',
      'Artist',
    ]);
    expect(
      host.querySelector('.di-sig-tabs button')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('show what it takes, and the map, for a kind with nothing listed', async () => {
    const host = draw(data({character: characters(), artist}));
    host.querySelectorAll<HTMLButtonElement>('.di-sig-tabs button')[1].click();
    await settle();
    expect(text(host, '.di-sig-none-title')).toBe('No signature artists yet.');
    expect(text(host, '.di-sig-none-rule')).toMatch(
      /^An artist becomes one at .+ An artist of more than 1,000 posts /,
    );
    expect(host.querySelector('.di-sig-map-toggle')).not.toBeNull();
    expect(host.querySelectorAll('.di-sig-map-box [data-dot]')).toHaveLength(1);
  });

  it('draw the other kind in its own words', () => {
    const host = draw(data({character: characters(), copyright}));
    host.querySelectorAll<HTMLButtonElement>('.di-sig-tabs button')[1].click();
    expect(text(host, '.di-sig-lead')).toBe(
      'of everything Danbooru has of danganronpa (series) was uploaded by Mochi Dango.',
    );
    expect(texts(host, '.di-sig-list-title')).toEqual([
      'Signature copyrights · 1',
    ]);
    expect(
      host
        .querySelectorAll('.di-sig-tabs button')[1]
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('keep the keyboard on the tab chosen, which was drawn anew', () => {
    const host = draw(data({character: characters(), copyright}));
    const second = () =>
      host.querySelectorAll<HTMLButtonElement>('.di-sig-tabs button')[1];
    second().focus();
    second().click();
    expect(document.activeElement).toBe(second());
  });

  it('stay on the kind being read when the data is drawn again', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const options = optionsOf();
    const state = data({character: characters(), copyright});
    renderSignature(host, state, options);
    host.querySelectorAll<HTMLButtonElement>('.di-sig-tabs button')[1].click();
    // The stored posts' update ended: the same widget, new data.
    renderSignature(host, data({character: characters(), copyright}), options);
    expect(
      host
        .querySelectorAll('.di-sig-tabs button')[1]
        .getAttribute('aria-pressed'),
    ).toBe('true');
    // A kind the new data does not hold falls back to the first.
    renderSignature(host, data({character: characters(), artist}), options);
    expect(texts(host, '.di-sig-list-title')[0]).toBe(
      'Signature characters · 5',
    );
  });

  it('ask for a picture once, however often its tab is shown', async () => {
    const loadPicture = vi.fn(async () => ({
      id: 9,
      url: 'https://cdn.donmai.us/x.jpg',
    }));
    const host = draw(data({character: characters(), copyright}), {
      loadPicture,
    });
    const tab = (n: number) =>
      host.querySelectorAll<HTMLButtonElement>('.di-sig-tabs button')[n];
    await settle();
    tab(1).click();
    await settle();
    tab(0).click();
    await settle();
    // One lookup a kind: the characters' is not made a second time.
    expect(loadPicture).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.di-sig-img')).not.toBeNull();
  });

  it('open on the first kind that has a list', () => {
    const host = draw(data({character: kind(), copyright}));
    expect(text(host, '.di-sig-big')).toBe('12%');
    expect(texts(host, '.di-sig-tabs [aria-pressed="true"]')).toEqual([
      'Copyright',
    ]);
    expect(texts(host, '.di-sig-tabs button')).toEqual([
      'Character',
      'Copyright',
    ]);
  });

  it('open on the characters when no kind has one', () => {
    const host = draw(data({character: kind(), artist}));
    expect(texts(host, '.di-sig-tabs [aria-pressed="true"]')).toEqual([
      'Character',
    ]);
  });

  it('say "by" for an artist', () => {
    const host = draw(
      data({
        artist: kind({kind: 'artist', signature: [tag('someone', 200, 400)]}),
      }),
    );
    expect(text(host, '.di-sig-lead')).toBe(
      'of everything Danbooru has by someone was uploaded by Mochi Dango.',
    );
  });
});

describe('without a tag in either list', () => {
  it('says what it takes and names the closest tag', () => {
    const host = draw(
      data({
        character: kind({
          others: [tag('near', 41, 68)],
          closest: tag('near', 41, 68),
        }),
      }),
    );
    expect(text(host, '.di-sig-none-title')).toBe(
      'No signature characters yet.',
    );
    expect(text(host, '.di-sig-none-rule')).toBe(
      'A character becomes one at 100 uploads that are 10% or more of its posts on Danbooru, or at 50 uploads that are 50% or more. A character of more than 1,000 posts needs less than 10%: 5% at 10,000 posts, 3.3% at 100,000, and 2.5% at 1,000,000.',
    );
    expect(text(host, '.di-sig-none-closest')).toBe(
      'The closest is Near: 41 of 68 posts (60%).',
    );
    expect(host.querySelector('.di-sig-hero')).toBeNull();
    expect(host.querySelector('.di-sig-totals')).toBeNull();
  });

  it('shows the main character in its place, as a share of the uploads', async () => {
    const miku = tag('hatsune_miku', 435, 152_000);
    const loadPicture = vi.fn(async () => ({id: 9, url: 'https://x/9.webp'}));
    const host = draw(
      data(
        {
          character: kind({
            others: [miku],
            closest: miku,
            main: miku,
            pictureIds: [[9]],
          }),
          artist: kind({kind: 'artist', nearlyAll: [tag('ryono', 95, 124)]}),
        },
        1458,
      ),
      {loadPicture, loadRank: async () => 12},
    );
    await settle();
    // Its tab is there, and the first one shown.
    expect(texts(host, '.di-sig-tabs button')).toEqual(['Character', 'Artist']);
    expect(text(host, '.di-sig-big')).toBe('29%');
    expect(text(host, '.di-sig-lead')).toBe(
      'of the uploads by Mochi Dango are of Hatsune Miku.',
    );
    expect(text(host, '.di-sig-facts')).toBe(
      '435 of 1,458 uploads · first one 2022-09-22 · #12 uploader of the character',
    );
    expect(text(host, '.di-sig-none-rule')).toBe(
      '100+ uploads, 15%+ of all their uploads. A signature character of 152,000 posts on Danbooru takes 3.1% of them; here it is 0.2%.',
    );
    expect(loadPicture).toHaveBeenCalledWith([[9]]);
    expect(host.querySelector('.di-sig-totals')).toBeNull();
  });

  it('names none when no tag has a post count', () => {
    const host = draw(data({character: kind()}));
    expect(host.querySelector('.di-sig-none-closest')).toBeNull();
  });

  it('keeps the map whatever it holds: what it takes, and who is on the way', async () => {
    const mapOf = async (others: SignatureTag[]) => {
      const host = draw(data({character: kind({others})}));
      await settle();
      expect(host.querySelector('.di-sig-map-toggle')).not.toBeNull();
      expect(host.querySelector('.di-sig-area')).not.toBeNull();
      expect(host.querySelectorAll('.di-sig-dot')).toHaveLength(others.length);
      return text(host, '.di-sig-map-key');
    };
    expect(await mapOf([])).toBe(
      'No character with 5+ uploads · signature character',
    );
    expect(await mapOf([tag('near', 41, 68)])).toBe(
      'The 1 character with 20+ uploads, by their posts on Danbooru and the share uploaded here · signature character',
    );
    expect(await mapOf([tag('next', 9, 68)])).toBe(
      'The 1 character with 5+ uploads, by their posts on Danbooru and the share uploaded here · signature character',
    );
    expect(await mapOf([tag('near', 41, 68), tag('next', 9, 68)])).toBe(
      'The 2 most uploaded characters with 5+ uploads, by their posts on Danbooru and the share uploaded here · signature character',
    );
  });

  it('runs an empty map up to the sizes the condition eases at', async () => {
    const host = draw(data({character: kind()}));
    await settle();
    expect(host.querySelectorAll('.di-sig-tick')).toHaveLength(3); // to 100,000
  });

  it('has no map beside a list of one or two tags', () => {
    const host = draw(
      data({character: kind({signature: [tag('sig', 300, 1000)]})}),
    );
    expect(host.querySelector('.di-sig-map')).toBeNull();
  });
});

describe('without data', () => {
  it('says the counting is under way', () => {
    const host = draw({kind: 'loading'});
    expect(text(host, '.di-sig-note')).toBe('Counting…');
    expect(text(host, '.di-section-title')).toBe('Signature Characters');
  });

  it('says what the rows wait for', () => {
    expect(
      text(draw({kind: 'unavailable', updating: true}), '.di-sig-note'),
    ).toBe('Shown once the stored posts are updated.');
    expect(
      text(draw({kind: 'unavailable', updating: false}), '.di-sig-note'),
    ).toBe('Shown once the stored posts are complete and up to date.');
  });

  it('says a failed load failed, with a retry', () => {
    const retry = vi.fn();
    const host = draw({kind: 'failed', retry});
    expect(host.querySelector('.di-load-failed')?.textContent).toContain(
      'Could not load the signature characters.',
    );
    host.querySelector<HTMLButtonElement>('.di-load-failed-retry')!.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('the map', () => {
  const shown = characters();
  const numbered = [...shown.signature.slice(0, 3), ...shown.nearlyAll];
  const map = drawSignatureMap(shown, numbered, 900);

  it('has a dot for every tag, the listed ones marked', () => {
    expect(map.svg.querySelectorAll('.di-sig-dot')).toHaveLength(8);
    expect(map.svg.querySelectorAll('.di-sig-dot--on')).toHaveLength(6);
    expect(map.dots).toHaveLength(8);
  });

  it("numbers the dots of the lists' first rows", () => {
    expect(
      [...map.svg.querySelectorAll('.di-sig-dot-no')]
        .map(e => e.textContent)
        .sort(),
    ).toEqual(['1', '2', '3', '4']);
  });

  it('puts a larger tag further right and a larger share higher', () => {
    const at = (name: string) => map.dots.find(d => d.tag.name === name)!;
    expect(at('big_one').x).toBeGreaterThan(at('oma_kokichi').x);
    expect(at('small_one').x).toBeLessThan(at('gavis_bettel').x);
    expect(at('small_one').y).toBeLessThan(at('gavis_bettel').y);
    expect(at('gavis_bettel').y).toBeLessThan(at('big_one').y);
  });

  it('is hidden from assistive technology: the lists hold the same tags', () => {
    expect(map.svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('is drawn in the widget from three tags', async () => {
    const host = draw(data({character: characters()}));
    await settle();
    expect(host.querySelectorAll('.di-sig-map .di-sig-dot')).toHaveLength(8);
    expect(text(host, '.di-sig-map-key')).toContain(
      'The 8 characters with 20+ uploads',
    );
  });

  it('stays as the viewer left it when the widget is drawn again', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const options = optionsOf();
    const state = () => data({character: characters()});
    renderSignature(host, state(), options);
    const section = () => host.querySelector('.di-sig-map')!;
    const toggle = () =>
      host.querySelector<HTMLButtonElement>('.di-sig-map-toggle')!;
    const open = () => !section().classList.contains('di-sig-map--closed');
    // Closed at first (a narrow screen shows the button).
    expect(open()).toBe(false);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    toggle().click();
    expect(open()).toBe(true);
    // The stored posts' update ended: the same widget, new data.
    renderSignature(host, state(), options);
    await settle();
    expect(open()).toBe(true);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('Hide the map ▴');

    toggle().click();
    renderSignature(host, state(), options);
    expect(open()).toBe(false);
  });

  it('says so when it holds the most uploaded tags only', async () => {
    const host = draw(data({character: {...characters(), capped: true}}));
    await settle();
    expect(text(host, '.di-sig-map-key')).toContain(
      'The 8 most uploaded characters with 20+ uploads',
    );
  });

  it('names the dot nearest to the pointer, a finger reaching further', async () => {
    const host = draw(data({character: characters()}));
    await settle();
    const box = host.querySelector<HTMLElement>('.di-sig-map-box')!;
    const tip = host.querySelector<HTMLElement>('.di-sig-tip')!;
    // `tiny`: a grey dot, 3.2px in radius.
    const dots = [...box.querySelectorAll('.di-sig-dot')];
    const grey = dots.find(d => !d.classList.contains('di-sig-dot--on'))!;
    const cx = Number(grey.getAttribute('cx'));
    const cy = Number(grey.getAttribute('cy'));
    const others = dots
      .filter(d => d !== grey)
      .map(d => ({
        x: Number(d.getAttribute('cx')),
        y: Number(d.getAttribute('cy')),
      }));
    // A side of the dot no other dot is nearer on.
    const side = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ].find(([dx, dy]) =>
      others.every(
        o => Math.hypot(o.x - (cx + 20 * dx), o.y - (cy + 20 * dy)) > 45,
      ),
    )!;
    const press = (type: string, away: number, pointerType = '') => {
      const event = new MouseEvent(type, {
        clientX: cx + away * side[0],
        clientY: cy + away * side[1],
        bubbles: true,
      });
      Object.defineProperty(event, 'pointerType', {value: pointerType});
      box.dispatchEvent(event);
    };
    press('pointermove', 10, 'mouse');
    expect(tip.hidden).toBe(false);
    press('pointermove', 20, 'mouse');
    expect(tip.hidden).toBe(true);
    press('click', 20, 'touch');
    expect(tip.hidden).toBe(false);
    press('click', 40, 'touch');
    expect(tip.hidden).toBe(true);
    // A press outside the map closes the tip, as a scroll does.
    press('click', 20, 'touch');
    document.body.dispatchEvent(new Event('pointerdown', {bubbles: true}));
    expect(tip.hidden).toBe(true);
    press('click', 20, 'touch');
    window.dispatchEvent(new Event('scroll'));
    expect(tip.hidden).toBe(true);
  });

  it('leaves out an axis label that would run into the one before', () => {
    const wide = [tag('huge', 400, 5_000_000), tag('tiny', 25, 300)];
    const labels = (width: number) =>
      [
        ...drawSignatureMap(
          kind({others: wide}),
          [],
          width,
        ).svg.querySelectorAll('.di-sig-axis'),
      ]
        .map(e => e.textContent ?? '')
        .filter(t => /^[\d,]+$/.test(t));
    expect(labels(900)).toEqual(['1,000', '10,000', '100,000', '1,000,000']);
    expect(labels(300).length).toBeLessThan(4);
    expect(labels(300)[0]).toBe('1,000');
  });
});
