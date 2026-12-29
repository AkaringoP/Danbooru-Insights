import {describe, expect, it} from 'vitest';
import {STATUS_BORDER_COLORS} from '../../src/core/dashboard-preview';
import {STATUS_COLORS} from '../../src/core/status-colors';

describe('status colours', () => {
  it('draws a status in the same colour in the pie and in the preview', () => {
    for (const status of [
      'pending',
      'appealed',
      'flagged',
      'deleted',
    ] as const) {
      expect(STATUS_BORDER_COLORS[status]).toBe(STATUS_COLORS[status]);
    }
  });

  it('gives no two statuses the same colour', () => {
    const colours = Object.values(STATUS_COLORS);
    expect(new Set(colours).size).toBe(colours.length);
  });

  it('keeps flagged and deleted apart: Danbooru marks them red and grey', () => {
    expect(STATUS_COLORS.flagged).toBe('#cf222e');
    expect(STATUS_COLORS.deleted).toBe('#6e7781');
  });
});
