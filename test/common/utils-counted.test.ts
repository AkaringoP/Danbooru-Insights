import {describe, expect, it} from 'vitest';
import {counted} from '../../src/utils';

describe('counted', () => {
  it('writes one in the singular, any other number in the plural', () => {
    expect(counted(1, 'upload')).toBe('1 upload');
    expect(counted(0, 'upload')).toBe('0 uploads');
    expect(counted(2, 'note')).toBe('2 notes');
  });

  it('separates the thousands', () => {
    expect(counted(8000, 'approval')).toBe('8,000 approvals');
  });
});
