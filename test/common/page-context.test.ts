/**
 * @vitest-environment jsdom
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {pageFetch} from '../../src/page-context';

/**
 * Where a request is sent from. In Danbooru's page it is the script's own
 * `fetch`; in a userscript manager's sandbox on Firefox it must be the
 * page's (issue 83), whose stand-in here is a window with its own `fetch`,
 * `JSON` and `AbortController`.
 */

type Sandboxed = Window & {wrappedJSObject?: unknown};

/** A page whose fetch answers with `answer`, until its signal aborts. */
function pageAnswering(answer: () => Promise<Response>) {
  return {
    JSON: {parse: vi.fn(JSON.parse), stringify: JSON.stringify},
    AbortController,
    fetch: vi.fn(
      (_url: string, options: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          options.signal?.addEventListener('abort', () =>
            reject({name: 'AbortError', message: 'The page aborted.'}),
          );
          answer().then(resolve, reject);
        }),
    ),
  };
}

const ownFetch = vi.fn();

beforeEach(() => {
  ownFetch.mockReset();
  vi.stubGlobal('fetch', ownFetch);
});

afterEach(() => {
  delete (window as Sandboxed).wrappedJSObject;
  vi.unstubAllGlobals();
});

describe('pageFetch in the page', () => {
  it('is the script’s own fetch, its options and answer untouched', async () => {
    const answer = new Response('[]');
    ownFetch.mockResolvedValue(answer);
    const options = {headers: {Accept: 'application/json'}};
    expect(await pageFetch('/posts.json', options)).toBe(answer);
    expect(ownFetch).toHaveBeenCalledWith('/posts.json', options);
  });

  it('is so too where the manager calls the page itself unsafeWindow', async () => {
    vi.stubGlobal('unsafeWindow', window);
    ownFetch.mockResolvedValue(new Response('[]'));
    await pageFetch('/posts.json');
    expect(ownFetch).toHaveBeenCalledTimes(1);
  });
});

describe('pageFetch in a sandbox', () => {
  it('sends through the page and keeps status, headers and body', async () => {
    const page = pageAnswering(async () =>
      Promise.resolve(
        new Response('{"counts":{"posts":3}}', {
          status: 429,
          headers: {'X-Rate-Limit': '{"rate":1}'},
        }),
      ),
    );
    (window as Sandboxed).wrappedJSObject = page;
    const answer = await pageFetch('/counts/posts.json?tags=1girl', {
      headers: {Accept: 'application/json'},
    });
    expect(ownFetch).not.toHaveBeenCalled();
    expect(page.fetch.mock.calls[0][0]).toBe('/counts/posts.json?tags=1girl');
    expect(answer.status).toBe(429);
    expect(answer.ok).toBe(false);
    expect(answer.headers.get('x-rate-limit')).toBe('{"rate":1}');
    expect(await answer.json()).toEqual({counts: {posts: 3}});
  });

  it('hands the page only objects the page made', async () => {
    const page = pageAnswering(() => Promise.resolve(new Response('[]')));
    (window as Sandboxed).wrappedJSObject = page;
    const options = {headers: {Accept: 'application/json'}};
    await pageFetch('/posts.json', options);
    const sent = page.fetch.mock.calls[0][1];
    expect(sent).toBe(page.JSON.parse.mock.results[0].value);
    expect(sent.headers).toEqual(options.headers);
    expect(sent.headers).not.toBe(options.headers);
  });

  it('uses unsafeWindow where the window has no wrappedJSObject', async () => {
    const page = pageAnswering(() => Promise.resolve(new Response('[1]')));
    vi.stubGlobal('unsafeWindow', page);
    expect(await (await pageFetch('/posts.json')).json()).toEqual([1]);
    expect(ownFetch).not.toHaveBeenCalled();
  });

  it('ends the page’s request when the script’s signal aborts', async () => {
    const page = pageAnswering(() => new Promise<Response>(() => {}));
    (window as Sandboxed).wrappedJSObject = page;
    const controller = new AbortController();
    const waiting = pageFetch('/posts.json', {signal: controller.signal});
    controller.abort();
    await expect(waiting).rejects.toMatchObject({name: 'AbortError'});
    expect(page.fetch.mock.calls[0][1].signal?.aborted).toBe(true);
  });

  it('gives a network failure as a TypeError, as fetch does', async () => {
    const page = pageAnswering(() =>
      Promise.reject({name: 'TypeError', message: 'NetworkError'}),
    );
    (window as Sandboxed).wrappedJSObject = page;
    const failure = await pageFetch('/posts.json').catch(e => e);
    expect(failure).toBeInstanceOf(TypeError);
    expect(failure.message).toBe('NetworkError');
  });

  it('gives an answer without a body', async () => {
    const page = pageAnswering(() =>
      Promise.resolve(new Response(null, {status: 204})),
    );
    (window as Sandboxed).wrappedJSObject = page;
    expect((await pageFetch('/posts.json')).status).toBe(204);
  });
});
