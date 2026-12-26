/**
 * The page, for a script that may run apart from it.
 *
 * With `@grant none` the script normally runs in Danbooru's page. A
 * userscript manager on Firefox can run it in the extension's sandbox all
 * the same (issue 83, Firefox 162). There the script's own `fetch` is the
 * extension's: it knows no page to read `/posts.json` against ("… is not a
 * valid URL"), and given a whole address it goes out without Danbooru's
 * SameSite=Lax session cookie, so the viewer reads as logged out. The
 * page's own `fetch` has neither fault.
 *
 * To try the script there without Firefox's own reasons for it, set
 * `@grant GM_info` in the installed copy's header.
 */

/** What the page's window lends a sandboxed script. */
interface PageWindow {
  fetch(url: string, options?: object): Promise<Response>;
  JSON: JSON;
  AbortController: typeof AbortController;
}

/** The page's window as the manager hands it over, when it does. */
declare const unsafeWindow: PageWindow | undefined;

/**
 * @return the page's window when the script runs in Firefox's sandbox, null
 *     when it runs in the page. `wrappedJSObject` exists in the sandbox
 *     only: it is the page's window as the page sees it.
 */
function pageWindow(): PageWindow | null {
  // The unit tests of the rate limiter run without a page at all.
  if (typeof window === 'undefined') return null;
  const own = window as Window & {wrappedJSObject?: PageWindow};
  if (own.wrappedJSObject) return own.wrappedJSObject;
  if (
    typeof unsafeWindow === 'object' &&
    unsafeWindow &&
    (unsafeWindow as unknown) !== window
  ) {
    return unsafeWindow;
  }
  return null;
}

/** Whether the script runs in Firefox's sandbox, apart from the page. */
export function isSandboxed(): boolean {
  return pageWindow() !== null;
}

/** An error of the page's as one of the script's, its name kept. */
function ownError(error: unknown): Error {
  const {name, message} = (error ?? {}) as {name?: string; message?: string};
  if (name === 'AbortError') {
    return new DOMException(message ?? 'Aborted', 'AbortError');
  }
  return new TypeError(message ?? String(error));
}

/** Statuses a Response may not be given a body with. */
const NO_BODY = new Set([204, 205, 304]);

/**
 * Asks through the page's `fetch` and answers with a Response of the
 * script's own, its body read: what the page makes stays the page's, and
 * the script would meet its objects as another's.
 */
async function fetchAsPage(
  page: PageWindow,
  url: string,
  options: RequestInit,
): Promise<Response> {
  const {signal, ...rest} = options;
  // Firefox lets a page read no object of the script's, so the page's own
  // JSON makes the options and the page's own controller ends the request.
  const pageOptions = page.JSON.parse(JSON.stringify(rest)) as RequestInit;
  const controller = new page.AbortController();
  pageOptions.signal = controller.signal;
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  try {
    const answer = await page.fetch(url, pageOptions);
    const headers = new Headers();
    answer.headers.forEach((value, name) => headers.append(name, value));
    const body = await answer.text();
    return new Response(NO_BODY.has(answer.status) ? null : body, {
      status: answer.status,
      statusText: answer.statusText,
      headers,
    });
  } catch (error: unknown) {
    throw ownError(error);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Sends a request as the page does, wherever the script runs. Only the rate
 * limiter and the diagnostic panel call it; everything else goes through
 * `rateLimiter.fetch()`.
 * @param url The address, relative to the page.
 * @param options As `fetch` takes them; plain values and a `signal`.
 */
export function pageFetch(
  url: string,
  options?: RequestInit,
): Promise<Response> {
  const page = pageWindow();
  return page ? fetchAsPage(page, url, options ?? {}) : fetch(url, options);
}
