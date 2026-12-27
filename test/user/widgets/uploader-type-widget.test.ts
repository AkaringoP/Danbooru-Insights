/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {UserWidgetContext} from '../../../src/apps/user-widgets/shared/context';
import {uploaderTypeWidget} from '../../../src/apps/user-widgets/uploader-type';
import type {TypePlane, UploaderType} from '../../../src/core/uploader-type';

const WORKS: TypePlane = {
  plane: 'works',
  uploads: 7000,
  type: 'Archivist',
  near: ['Archivist'],
  tag: 'fate_(series)',
  focus: {share: 0.41, place: 0.7, typical: 0.33},
  rare: {share: 0.3, place: 0.8, typical: 0.13},
};
const ORIGINAL: TypePlane = {
  plane: 'original',
  uploads: 1000,
  type: 'Curator',
  near: ['Curator'],
  tag: 'some_artist',
  focus: {share: 0.07, place: 0.28, typical: 0.12},
  rare: {share: 0.05, place: 0.2, typical: 0.17},
};
const DATA: UploaderType = {period: 'year', uploads: 8000, planes: [WORKS]};

/** A promise settled from outside, as an answer that takes its time. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Mounts the widget. `answers` are what each load gets, in turn; with
 * `backfill` the stored posts' update is under way, ended by `done` /
 * `failed`.
 */
function mount(
  answers: Array<Promise<UploaderType | null>>,
  options: {backfill?: boolean} = {},
) {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const getUploaderType = vi.fn(() => answers.shift()!);
  const getUserNames = vi.fn(
    async (ids: number[]) => new Map(ids.map(id => [id, `name ${id}`])),
  );
  const ends: {done?: () => void; failed?: () => void} = {};
  const lifetime = new AbortController();
  const ctx = {
    user: {id: '1', name: 'some one', normalizedName: 'some_one'},
    signal: lifetime.signal,
    dataManager: {getUploaderType, getUserNames},
    backfill: options.backfill
      ? {
          watch: (
            _progress: unknown,
            done: () => void,
            _signal: unknown,
            failed: () => void,
          ) => {
            ends.done = done;
            ends.failed = failed;
          },
        }
      : null,
  } as unknown as UserWidgetContext;
  void uploaderTypeWidget.mount(host, ctx);
  const text = () => host.textContent!.replace(/\s+/g, ' ');
  return {host, text, ends, getUploaderType, getUserNames, lifetime};
}

describe('the Uploader Type widget', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({matches: false})));
  afterEach(() => vi.unstubAllGlobals());

  it('counts, then draws the type and asks the names once', async () => {
    const answer = later<UploaderType | null>();
    const {host, text, getUserNames} = mount([answer.promise]);
    expect(text()).toContain('Counting…');

    answer.resolve(DATA);
    await settle();

    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');
    expect(getUserNames).toHaveBeenCalledTimes(1);
    const asked = getUserNames.mock.calls[0][0];
    expect(asked.length).toBeGreaterThan(100);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('says what is missing: a sync, the update, or uploads', async () => {
    // The rows cannot stand for the uploads.
    const unsynced = mount([Promise.resolve(null)]);
    await settle();
    expect(unsynced.text()).toContain('This needs all uploads synced');

    // The same while the stored posts are being updated.
    const updating = mount([Promise.resolve(null)], {backfill: true});
    await settle();
    expect(updating.text()).toContain('Updating the stored posts');

    // Neither kind has 100 uploads.
    const few = mount([
      Promise.resolve({period: 'year', uploads: 150, planes: []}),
    ]);
    await settle();
    expect(few.text()).toContain('Too few uploads to place');
    expect(few.getUserNames).not.toHaveBeenCalled();
  });

  it('does not call original works it cannot read yet too few', async () => {
    const unread: UploaderType = {
      period: 'year',
      uploads: 3060,
      planes: [],
      unread: true,
    };
    const {text, ends} = mount(
      [Promise.resolve(unread), Promise.resolve({...DATA, planes: [ORIGINAL]})],
      {backfill: true},
    );
    await settle();
    expect(text()).toContain('Updating the stored posts');
    expect(text()).not.toContain('Too few');

    // The update ended: counted again, with the artists.
    ends.done!();
    await settle();
    expect(text()).toContain('Curator');

    // An update that failed leaves them unread, and says so.
    const failed = mount([Promise.resolve(unread), Promise.resolve(unread)], {
      backfill: true,
    });
    await settle();
    failed.ends.failed!();
    await settle();
    expect(failed.text()).toContain('read by their artists');
    expect(failed.text()).not.toContain('Too few');
  });

  it('shows the later of two loads, whichever answers last', async () => {
    const first = later<UploaderType | null>();
    const second = later<UploaderType | null>();
    const {host, ends} = mount([first.promise, second.promise], {
      backfill: true,
    });
    // The update ends while the first count is still under way.
    ends.done!();
    second.resolve({...DATA, planes: [ORIGINAL]});
    await settle();
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Curator');

    first.resolve(DATA);
    await settle();
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Curator');
  });

  it('keeps what is drawn while it is counted again, and when that fails', async () => {
    const again = later<UploaderType | null>();
    const {host, text, ends} = mount([Promise.resolve(DATA), again.promise], {
      backfill: true,
    });
    await settle();
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');

    ends.done!();
    await settle();
    // No "Counting…" over the type being read.
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');
    expect(text()).not.toContain('Counting…');

    again.reject(new Error('HTTP 500'));
    await settle();
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');
    expect(text()).not.toContain('Could not load');
  });

  it('offers a retry when the first count fails', async () => {
    const {text, host, getUploaderType} = mount([
      Promise.reject(new Error('HTTP 500')),
      Promise.resolve(DATA),
    ]);
    await settle();
    expect(text()).toContain('Could not load the uploader type');

    host.querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    expect(getUploaderType).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.di-utype-big')!.textContent).toBe('Archivist');
  });

  it('asks only for the names it does not know yet', async () => {
    const {ends, getUserNames} = mount(
      [
        Promise.resolve(DATA),
        Promise.resolve({...DATA, planes: [WORKS, ORIGINAL]}),
      ],
      {backfill: true},
    );
    await settle();
    const known = new Set(getUserNames.mock.calls[0][0]);

    ends.done!();
    await settle();

    // The new plane's similar uploaders, when the dots did not hold them.
    for (const call of getUserNames.mock.calls.slice(1)) {
      expect(call[0].some(id => known.has(id))).toBe(false);
    }
    expect(getUserNames.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('draws nothing once the widget is gone', async () => {
    const answer = later<UploaderType | null>();
    const {host, lifetime, getUserNames} = mount([answer.promise]);
    lifetime.abort();
    answer.resolve(DATA);
    await settle();
    expect(host.querySelector('.di-utype-big')).toBeNull();
    expect(getUserNames).not.toHaveBeenCalled();
  });
});
