// @vitest-environment jsdom
/** The fields backfill's progress line (v10 stage 3). */
import {describe, it, expect} from 'vitest';
import {
  backfillStatusText,
  showBackfillStatus,
  type BackfillRun,
} from '../../../src/ui/backfill-status';

describe('backfillStatusText', () => {
  it('has no percentage before the first page', () => {
    expect(backfillStatusText(0, 0)).toBe('Updating stored posts…');
  });
  it('rounds the share done, never past 100', () => {
    expect(backfillStatusText(1, 3)).toBe('Updating stored posts · 33%');
    expect(backfillStatusText(5, 4)).toBe('Updating stored posts · 100%');
  });
});

describe('showBackfillStatus', () => {
  function controlledRun() {
    let report: (current: number, total: number) => void = () => {};
    let settle: {resolve(): void; reject(e: unknown): void} | null = null;
    const run: BackfillRun = onProgress => {
      report = onProgress;
      return new Promise<void>((resolve, reject) => {
        settle = {resolve, reject};
      });
    };
    return {
      run,
      report: (c: number, t: number) => report(c, t),
      resolve: () => settle!.resolve(),
      reject: (e: unknown) => settle!.reject(e),
    };
  }

  it('shows the progress while it runs, then hides the line', async () => {
    const line = document.createElement('p');
    line.hidden = true;
    const ctl = controlledRun();
    const shown = showBackfillStatus(line, ctl.run);
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe('Updating stored posts…');
    ctl.report(2, 8);
    expect(line.textContent).toBe('Updating stored posts · 25%');
    ctl.resolve();
    await shown;
    expect(line.hidden).toBe(true);
    expect(line.textContent).toBe('');
  });

  it('says a failure and stays, without rejecting', async () => {
    const line = document.createElement('p');
    const ctl = controlledRun();
    const shown = showBackfillStatus(line, ctl.run);
    ctl.reject(new Error('429'));
    await expect(shown).resolves.toBeUndefined();
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe(
      'Stored posts could not be updated; it tries again later.',
    );
  });
});
