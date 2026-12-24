// How the collector paces its requests and reacts to a refusal (pure).
//
// Danbooru has no Rails limit on `/posts.json` (`rate_limit_for_read`,
// danbooru `f7128f8`); what refuses a fast reader is the edge in front of
// it, which was seen to refuse from about 180 requests a minute. The
// collector stays far below: one request at a time, a full pause after
// every answer, and a refusal makes it slower for the rest of the run and
// ends the run when it repeats.

export interface PacingConfig {
  /** The pause after every answer before the next request. */
  intervalMs: number;
  /** The interval never grows past this. */
  maxIntervalMs: number;
  /** Waits before asking again after a 5xx, a timeout or a lost connection. */
  transientWaitsMs: readonly number[];
  /** The first wait after a refusal (429) without a `Retry-After`. */
  refusalWaitMs: number;
  /** No wait after a refusal is longer, whatever the server says. */
  maxRefusalWaitMs: number;
  /** The run ends at this many refusals. */
  maxRefusals: number;
}

export const DEFAULT_PACING: PacingConfig = {
  intervalMs: 1000,
  maxIntervalMs: 8000,
  transientWaitsMs: [5000, 15_000, 45_000],
  refusalWaitMs: 60_000,
  maxRefusalWaitMs: 900_000,
  maxRefusals: 3,
};

/** What the collector needs of a response. `status` 0: no response. */
export interface ResponseInfo {
  status: number;
  /** The `Retry-After` header. */
  retryAfter?: string;
  /** Cloudflare's `cf-mitigated` header (`challenge` on a refusal). */
  cfMitigated?: string;
  /** Danbooru's `X-Rate-Limit` header. */
  rateLimit?: string;
}

export interface PacingState {
  /** The pause in force. */
  intervalMs: number;
  /** Refusals so far in this run. */
  refusals: number;
}

export type Decision =
  | {kind: 'ok'; waitMs: number}
  | {kind: 'retry'; waitMs: number; why: string}
  | {kind: 'stop'; why: string};

export function initialPacing(config: PacingConfig): PacingState {
  return {intervalMs: config.intervalMs, refusals: 0};
}

/** A refusal: a 429, or any answer Cloudflare marks as a challenge. */
function isRefusal(response: ResponseInfo): boolean {
  return response.status === 429 || Boolean(response.cfMitigated);
}

function retryAfterMs(value: string | undefined): number | null {
  if (!value) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
}

/**
 * How long Danbooru's own bucket needs before the next request leaves it
 * with a point to spare. 0 without the header (an unlimited action), or
 * when it cannot be read.
 */
export function bucketWaitMs(rateLimit: string | undefined): number {
  if (!rateLimit) return 0;
  try {
    const parsed = JSON.parse(rateLimit) as {
      cost?: number;
      rate?: number;
      limits?: Record<string, number>;
    };
    const points = Object.values(parsed.limits ?? {});
    const rate = parsed.rate ?? 0;
    if (!points.length || !(rate > 0)) return 0;
    const short = (parsed.cost ?? 1) + 1 - Math.min(...points);
    return short > 0 ? Math.ceil((short / rate) * 1000) : 0;
  } catch {
    return 0;
  }
}

/**
 * Decides what follows a response. `attempt` counts the tries of this one
 * request, from 1. A refusal changes `state` for the rest of the run: the
 * pause doubles and the refusal is counted.
 */
export function decide(
  response: ResponseInfo,
  attempt: number,
  state: PacingState,
  config: PacingConfig,
): {decision: Decision; state: PacingState} {
  if (isRefusal(response)) {
    const refusals = state.refusals + 1;
    const next = {
      intervalMs: Math.min(state.intervalMs * 2, config.maxIntervalMs),
      refusals,
    };
    if (refusals >= config.maxRefusals) {
      const why = `refused ${refusals} times (HTTP ${response.status})`;
      return {decision: {kind: 'stop', why}, state: next};
    }
    const asked = retryAfterMs(response.retryAfter);
    const backoff = config.refusalWaitMs * 2 ** (refusals - 1);
    const waitMs = Math.min(
      Math.max(asked ?? 0, backoff),
      config.maxRefusalWaitMs,
    );
    const why = `refused (HTTP ${response.status})`;
    return {decision: {kind: 'retry', waitMs, why}, state: next};
  }
  if (response.status === 200) {
    const waitMs = Math.max(state.intervalMs, bucketWaitMs(response.rateLimit));
    return {decision: {kind: 'ok', waitMs}, state};
  }
  if (response.status === 0 || response.status >= 500) {
    const waitMs = config.transientWaitsMs[attempt - 1];
    const what = response.status ? `HTTP ${response.status}` : 'no response';
    if (waitMs === undefined) {
      return {
        decision: {kind: 'stop', why: `${what} after ${attempt} tries`},
        state,
      };
    }
    return {decision: {kind: 'retry', waitMs, why: what}, state};
  }
  return {decision: {kind: 'stop', why: `HTTP ${response.status}`}, state};
}
