// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {syncLockHeld, withSyncLock} from '../../../src/core/sync-lock';

const request = vi.fn();
const query = vi.fn();

beforeEach(() => {
  request.mockReset();
  query.mockReset();
  vi.stubGlobal('navigator', {locks: {request, query}});
});

afterEach(() => {
  delete (window as Window & {wrappedJSObject?: unknown}).wrappedJSObject;
  vi.unstubAllGlobals();
});

describe('withSyncLock', () => {
  it('runs the job under the user’s lock', async () => {
    request.mockImplementation((_name, _options, run) => run({}));
    expect(await withSyncLock('sync', 42, async () => 'done')).toEqual({
      held: true,
      value: 'done',
    });
    expect(request.mock.calls[0][0]).toBe('di-sync-42');
  });

  it('runs nothing while another tab has it', async () => {
    request.mockImplementation((_name, _options, run) => run(null));
    const job = vi.fn();
    expect(await withSyncLock('sync', 42, job)).toEqual({held: false});
    expect(job).not.toHaveBeenCalled();
  });

  it('runs without a lock in Firefox’s sandbox, whose locks refuse', async () => {
    (window as Window & {wrappedJSObject?: unknown}).wrappedJSObject = {};
    request.mockRejectedValue(
      new Error('Permission denied to access property "then"'),
    );
    expect(await withSyncLock('sync', 42, async () => 'done')).toEqual({
      held: true,
      value: 'done',
    });
    expect(request).not.toHaveBeenCalled();
    expect(await syncLockHeld(42)).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });
});
