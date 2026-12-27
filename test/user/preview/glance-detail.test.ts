// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  GLANCE_DETAIL_KEY,
  GLANCE_DETAILS,
  readGlanceDetail,
  saveGlanceDetail,
} from '../../../src/core/glance-detail';

describe('the saved At a glance level', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('is standard until one is chosen', () => {
    expect(readGlanceDetail()).toBe('standard');
  });

  it('keeps the level chosen', () => {
    for (const {value} of GLANCE_DETAILS) {
      saveGlanceDetail(value);
      expect(localStorage.getItem(GLANCE_DETAIL_KEY)).toBe(value);
      expect(readGlanceDetail()).toBe(value);
    }
  });

  it('reads a value it does not know as standard', () => {
    localStorage.setItem(GLANCE_DETAIL_KEY, 'verbose');
    expect(readGlanceDetail()).toBe('standard');
  });

  it('survives a storage that refuses', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readGlanceDetail()).toBe('standard');
    expect(() => saveGlanceDetail('brief')).not.toThrow();
  });

  it('lists the levels from the shortest', () => {
    expect(GLANCE_DETAILS.map(d => d.value)).toEqual([
      'brief',
      'standard',
      'detailed',
    ]);
  });
});
