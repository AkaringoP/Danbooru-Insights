/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {signatureWidget} from '../../../src/apps/user-widgets/signature';
import {
  createDashboardBackfill,
  type UserWidgetContext,
} from '../../../src/apps/user-widgets/shared/context';
import type {
  SignatureData,
  SignatureTag,
} from '../../../src/core/signature-tags';
import {deferred} from '../../helpers/deferred';

const tag = (name: string, uploads: number, posts: number): SignatureTag => ({
  name,
  uploads,
  posts,
  share: uploads / posts,
  first: '2022-09-22',
});

const dataOf = (name: string): SignatureData => ({
  uploads: 1000,
  kinds: {
    character: {
      kind: 'character',
      signature: [tag(name, 300, 1000)],
      nearlyAll: [tag('small', 54, 62)],
      others: [tag('popular', 30, 90000)],
      covered: 354,
      closest: null,
      main: null,
      pictureIds: [],
      capped: false,
    },
  },
});

const ranking = (rank: number) => ({
  tag: 'x',
  ranking: {
    state: 'ok',
    lines: [
      {kind: 'row', row: {rank: 1, name: 'other', posts: 900, isUser: false}},
      {kind: 'gap'},
      {kind: 'row', row: {rank, name: 'a_b', posts: 300, isUser: true}},
    ],
  },
});

function setUp({withBackfill = false, level = 32} = {}) {
  document.body.dataset.currentUserLevel = String(level);
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const answers: PromiseWithResolvers<SignatureData | null>[] = [];
  const dataManager = {
    getSignatureTags: vi.fn(() => {
      const answer = deferred<SignatureData | null>();
      answers.push(answer);
      return answer.promise;
    }),
    getSignaturePicture: vi.fn(async () => null),
    getTagRankCard: vi.fn(async (): Promise<unknown> => ranking(4)),
  };
  const update = deferred<void>();
  const backfill = withBackfill
    ? createDashboardBackfill(() => update.promise)
    : null;
  void backfill?.run().catch(() => {});
  const life = new AbortController();
  void signatureWidget.mount(host, {
    user: {name: 'a b', normalizedName: 'a_b', level_string: 'Builder'},
    dataManager,
    backfill,
    signal: life.signal,
    listen: (target: EventTarget, type: string, handler: EventListener) =>
      target.addEventListener(type, handler, {signal: life.signal}),
  } as unknown as UserWidgetContext);
  const settle = () => new Promise(resolve => setTimeout(resolve));
  return {host, dataManager, answers, update, life, settle};
}

describe('the Signature Characters widget', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => {
    vi.restoreAllMocks();
    delete document.body.dataset.currentUserLevel;
  });

  it('counts, then shows the lead tag with the place of the user', async () => {
    const {host, answers, dataManager, settle} = setUp();
    expect(host.textContent).toContain('Counting');
    answers[0].resolve(dataOf('oma_kokichi'));
    await settle();
    expect(host.textContent).toContain('Oma Kokichi');
    expect(host.textContent).toContain('#4');
    // Under the name the rank cards are kept by, with the uploads known.
    expect(dataManager.getTagRankCard).toHaveBeenCalledWith(
      'a_b',
      'oma_kokichi',
      300,
    );
  });

  it('asks a logged-out viewer for no ranking', async () => {
    const {host, answers, dataManager, settle} = setUp({level: 0});
    answers[0].resolve(dataOf('oma_kokichi'));
    await settle();
    expect(host.textContent).toContain('Oma Kokichi');
    expect(dataManager.getTagRankCard).not.toHaveBeenCalled();
  });

  it('leaves the place out when the ranking lacks it', async () => {
    const {host, answers, dataManager, settle} = setUp();
    dataManager.getTagRankCard.mockResolvedValue({
      ranking: {state: 'failed'},
    });
    answers[0].resolve(dataOf('oma_kokichi'));
    await settle();
    expect(host.textContent).toContain('Oma Kokichi');
    expect(host.textContent).not.toContain('#4');
  });

  it('says it failed, and counts again when asked', async () => {
    const {host, answers, dataManager, settle} = setUp();
    answers[0].reject(new Error('HTTP 500'));
    await settle();
    expect(host.textContent).toContain('Could not load');
    host.querySelector<HTMLElement>('.di-load-failed-retry')!.click();
    expect(dataManager.getSignatureTags).toHaveBeenCalledTimes(2);
    answers[1].resolve(dataOf('oma_kokichi'));
    await settle();
    expect(host.textContent).toContain('Oma Kokichi');
  });

  it('draws nothing once the widget has gone', async () => {
    const {host, answers, life, settle} = setUp();
    const before = host.innerHTML;
    life.abort();
    answers[0].resolve(dataOf('oma_kokichi'));
    await settle();
    expect(host.innerHTML).toBe(before);
  });

  describe('while the stored posts are updated', () => {
    it('says so, and counts again at the end', async () => {
      const {host, answers, update, dataManager, settle} = setUp({
        withBackfill: true,
      });
      answers[0].resolve(null);
      await settle();
      const waiting = host.textContent;
      expect(host.textContent).not.toContain('Oma Kokichi');
      update.resolve();
      await settle();
      expect(dataManager.getSignatureTags).toHaveBeenCalledTimes(2);
      answers[1].resolve(null);
      await settle();
      // No longer an update to wait for: another sentence.
      expect(host.textContent).not.toBe(waiting);
    });

    it('shows the later of two counts, whichever comes first', async () => {
      const {host, answers, update, settle} = setUp({withBackfill: true});
      update.resolve();
      await settle();
      answers[1].resolve(dataOf('later_one'));
      await settle();
      answers[0].resolve(dataOf('earlier_one'));
      await settle();
      expect(host.textContent).toContain('Later One');
      expect(host.textContent).not.toContain('Earlier One');
    });

    it('keeps what is drawn when the count at the end fails', async () => {
      const {host, answers, update, settle} = setUp({withBackfill: true});
      answers[0].resolve(dataOf('oma_kokichi'));
      await settle();
      update.reject(new Error('stopped'));
      await settle();
      answers[1].reject(new Error('HTTP 500'));
      await settle();
      expect(host.textContent).toContain('Oma Kokichi');
      expect(host.textContent).not.toContain('Could not load');
    });
  });
});
