/**
 * The scripts' way to Danbooru: one request at a time through the system's
 * curl (its edge is known to refuse Node's own client on some requests),
 * paced and retried by `pacing.ts`.
 */
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {
  decide,
  DEFAULT_PACING,
  initialPacing,
  type PacingConfig,
  type PacingState,
  type ResponseInfo,
} from './pacing.ts';

export const ORIGIN = 'https://danbooru.donmai.us';
const REQUEST_TIMEOUT_S = 30;
export const MIN_INTERVAL_MS = 1000;
/**
 * Names the collector and where its code is, so Danbooru's operators can
 * tell whose requests these are.
 */
export const USER_AGENT =
  'DanbooruInsights-collector/1 (github.com/AkaringoP/Danbooru-Insights)';
const HEADER_FORMAT =
  '\n%{http_code}\n%header{retry-after}\n%header{cf-mitigated}\n%header{x-rate-limit}';

const run = promisify(execFile);
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Ends the run: Danbooru refused, or a request kept failing. */
export class StopRun extends Error {}

export interface Session {
  config: PacingConfig;
  pacing: PacingState;
  userAgent: string;
  /** No request starts before this time (ms since the epoch). */
  nextAt: number;
  requests: number;
}

async function curl(url: string, userAgent: string) {
  const args = ['-sS', '-g', '--compressed', '-m', `${REQUEST_TIMEOUT_S}`];
  args.push('-A', userAgent, '-w', HEADER_FORMAT, url);
  try {
    const {stdout} = await run('curl', args, {maxBuffer: 256 * 1024 * 1024});
    const lines = stdout.split('\n');
    const [status, retryAfter, cfMitigated, rateLimit] = lines.slice(-4);
    const info: ResponseInfo = {
      status: Number(status) || 0,
      retryAfter: retryAfter || undefined,
      cfMitigated: cfMitigated || undefined,
      rateLimit: rateLimit || undefined,
    };
    return {info, body: lines.slice(0, -4).join('\n')};
  } catch {
    return {info: {status: 0} as ResponseInfo, body: ''};
  }
}

export function newSession(
  intervalMs = MIN_INTERVAL_MS,
  userAgent = USER_AGENT,
): Session {
  const config = {...DEFAULT_PACING, intervalMs};
  return {
    config,
    pacing: initialPacing(config),
    userAgent,
    nextAt: 0,
    requests: 0,
  };
}

/** One GET, paced and retried. Returns the parsed JSON of a 200. */
export async function getJson(session: Session, url: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    await sleep(Math.max(0, session.nextAt - Date.now()));
    const answer = await curl(url, session.userAgent);
    session.requests++;
    // A 200 that is not JSON (a maintenance page, an interstitial) is no
    // answer: tried again as a request that got none. Its other marks stay:
    // a challenge page with a 200 is still a refusal.
    let parsed: unknown;
    let info = answer.info;
    if (info.status === 200) {
      try {
        parsed = JSON.parse(answer.body);
      } catch {
        info = {...info, status: 0};
      }
    }
    const {decision, state} = decide(
      info,
      attempt,
      session.pacing,
      session.config,
    );
    session.pacing = state;
    if (decision.kind === 'stop') throw new StopRun(decision.why);
    session.nextAt = Date.now() + decision.waitMs;
    if (decision.kind === 'ok') return parsed;
    const seconds = Math.round(decision.waitMs / 1000);
    console.warn(`  ${decision.why}: waiting ${seconds} s (try ${attempt})`);
  }
}
