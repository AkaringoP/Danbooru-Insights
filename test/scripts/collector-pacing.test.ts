import {describe, expect, it} from 'vitest';

import {
  bucketWaitMs,
  decide,
  DEFAULT_PACING,
  initialPacing,
} from '../../scripts/collector/pacing';

const config = DEFAULT_PACING;
const fresh = () => initialPacing(config);

describe('decide', () => {
  it('pauses a second after an answer', () => {
    const {decision, state} = decide({status: 200}, 1, fresh(), config);
    expect(decision).toEqual({kind: 'ok', waitMs: 1000});
    expect(state).toEqual({intervalMs: 1000, refusals: 0});
  });

  it('waits a minute after a refusal and halves the pace for the run', () => {
    const first = decide({status: 429}, 1, fresh(), config);
    expect(first.decision).toMatchObject({kind: 'retry', waitMs: 60_000});
    expect(first.state).toEqual({intervalMs: 2000, refusals: 1});

    const ok = decide({status: 200}, 2, first.state, config);
    expect(ok.decision).toEqual({kind: 'ok', waitMs: 2000});

    const second = decide({status: 429}, 1, first.state, config);
    expect(second.decision).toMatchObject({kind: 'retry', waitMs: 120_000});
    expect(second.state).toEqual({intervalMs: 4000, refusals: 2});
  });

  it('ends the run at the third refusal', () => {
    const state = {intervalMs: 4000, refusals: 2};
    const {decision} = decide({status: 429}, 1, state, config);
    expect(decision).toEqual({
      kind: 'stop',
      why: 'refused 3 times (HTTP 429)',
    });
  });

  it('waits as long as the server asks, within a quarter of an hour', () => {
    const asked = decide({status: 429, retryAfter: '300'}, 1, fresh(), config);
    expect(asked.decision).toMatchObject({waitMs: 300_000});
    const short = decide({status: 429, retryAfter: '2'}, 1, fresh(), config);
    expect(short.decision).toMatchObject({waitMs: 60_000});
    const long = decide({status: 429, retryAfter: '86400'}, 1, fresh(), config);
    expect(long.decision).toMatchObject({waitMs: 900_000});
  });

  it('reads a Cloudflare challenge as a refusal whatever its status', () => {
    const response = {status: 403, cfMitigated: 'challenge'};
    const {decision, state} = decide(response, 1, fresh(), config);
    expect(decision).toMatchObject({kind: 'retry', waitMs: 60_000});
    expect(state.refusals).toBe(1);
  });

  it('never slows past the longest pause', () => {
    const state = {intervalMs: 8000, refusals: 0};
    expect(decide({status: 429}, 1, state, config).state.intervalMs).toBe(8000);
  });

  it('retries a failure three times, then stops', () => {
    const waits = [1, 2, 3].map(
      attempt => decide({status: 503}, attempt, fresh(), config).decision,
    );
    expect(waits).toMatchObject([
      {kind: 'retry', waitMs: 5000},
      {kind: 'retry', waitMs: 15_000},
      {kind: 'retry', waitMs: 45_000},
    ]);
    expect(decide({status: 0}, 4, fresh(), config).decision).toEqual({
      kind: 'stop',
      why: 'no response after 4 tries',
    });
    // A failure is not a refusal: the pace stays.
    expect(decide({status: 500}, 1, fresh(), config).state).toEqual(fresh());
  });

  it('takes a challenge page that came as a 200 for a refusal', () => {
    // The client turns a 200 that is not JSON into "no answer" and keeps
    // the answer's other marks.
    const {decision, state} = decide(
      {status: 0, cfMitigated: 'challenge'},
      1,
      fresh(),
      config,
    );
    expect(decision.kind).toBe('retry');
    expect(state.refusals).toBe(1);
    expect(state.intervalMs).toBeGreaterThan(fresh().intervalMs);
  });

  it('stops at once on any other answer', () => {
    for (const status of [403, 404, 410, 422]) {
      expect(decide({status}, 1, fresh(), config).decision).toEqual({
        kind: 'stop',
        why: `HTTP ${status}`,
      });
    }
  });

  it('waits for a bucket Danbooru reports as nearly empty', () => {
    const rateLimit = JSON.stringify({
      cost: 1,
      rate: 1,
      burst: 15,
      limits: {'ip/1.2.3.0': -2.5, 'session/x': 9},
    });
    const {decision} = decide({status: 200, rateLimit}, 1, fresh(), config);
    expect(decision).toEqual({kind: 'ok', waitMs: 4500});
  });
});

describe('bucketWaitMs', () => {
  it('is 0 without a header, with points to spare, or unreadable', () => {
    expect(bucketWaitMs(undefined)).toBe(0);
    expect(bucketWaitMs('not json')).toBe(0);
    expect(bucketWaitMs('{"rate":1,"limits":{}}')).toBe(0);
    expect(bucketWaitMs('{"cost":1,"rate":1,"limits":{"a":14}}')).toBe(0);
  });

  it('follows the slow reports bucket', () => {
    const header = '{"cost":1,"rate":0.3333,"limits":{"a":1}}';
    expect(bucketWaitMs(header)).toBe(3001);
  });
});
