/**
 * @vitest-environment jsdom
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {createBackEntry, isPopoverEntry} from '../../src/ui/back-entry';

/** jsdom goes back in a task of its own, as a browser does. */
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

describe('createBackEntry', () => {
  beforeEach(() => history.pushState({page: true}, ''));

  it('gives the back press to the popover, once', async () => {
    const onBack = vi.fn();
    createBackEntry(onBack).take();
    expect(isPopoverEntry()).toBe(true);
    history.back();
    await settle();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(history.state).toEqual({page: true});
  });

  it('takes its entry away when closed some other way', async () => {
    const onBack = vi.fn();
    const back = vi.spyOn(history, 'back');
    const entry = createBackEntry(onBack);
    entry.take();
    entry.drop();
    entry.drop();
    await settle();
    expect(back).toHaveBeenCalledTimes(1);
    expect(onBack).not.toHaveBeenCalled();
    expect(history.state).toEqual({page: true});
    back.mockRestore();
  });

  it('keeps an entry when opened again before the browser went back', async () => {
    const onBack = vi.fn();
    const entry = createBackEntry(onBack);
    entry.take();
    entry.drop();
    entry.take();
    await settle();
    expect(onBack).not.toHaveBeenCalled();
    expect(isPopoverEntry()).toBe(true);
    history.back();
    await settle();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('leaves the entry to what comes next when released', async () => {
    const onBack = vi.fn();
    const entry = createBackEntry(onBack);
    entry.take();
    entry.release();
    entry.drop();
    await settle();
    expect(isPopoverEntry()).toBe(true);
    // The next open uses the entry left behind.
    const length = history.length;
    entry.take();
    expect(history.length).toBe(length);
    history.back();
    await settle();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
