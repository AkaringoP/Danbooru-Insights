// @vitest-environment jsdom

import {afterEach, describe, it, expect, beforeEach, vi} from 'vitest';
import {showDiagnostic} from '../../src/dev/diagnostic';
import {clearCapturedLogs, installLogCapture} from '../../src/dev/log-capture';

// jsdom has no indexedDB, so the panel takes its "DB open failed" path and
// builds only the System + Logs sections — exactly the DB-independent part
// this spec covers.

function button(label: string): HTMLButtonElement {
  const btn = Array.from(document.querySelectorAll('button')).find(
    b => b.textContent === label,
  );
  if (!btn) throw new Error(`no ${label} button`);
  return btn;
}

function sectionTitles(): string[] {
  const content = document.querySelector('.di-diag-panel')!.children[1];
  return Array.from(content.children).map(w =>
    (w.children[0].textContent ?? '').replace(/^[▶▼]\s*/, ''),
  );
}

describe('diagnostic panel Logs section', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    installLogCapture();
    clearCapturedLogs();
  });

  it('shows warnings logged after the panel was built, on reopen', async () => {
    await showDiagnostic();
    console.warn('[DI:Analytics:Worker] WARN Page fetch attempt failed', {
      page: 210,
      error: 'HTTP 429',
    });

    button('DI').click(); // reopen → refreshers run
    const text = document.querySelector('.di-diag-panel')!.textContent ?? '';
    expect(text).toContain('Captured: 1 lines (0 error, 1 warn)');
    expect(text).toContain('{"page":210,"error":"HTTP 429"}');
  });

  it('Refresh rebuilds sections without duplicating them', async () => {
    await showDiagnostic();
    const before = sectionTitles();
    expect(before).toContain('Logs');

    const refresh = button('Refresh');
    refresh.click();
    expect(refresh.textContent).toBe('Refreshing…');
    await waitFor(() => !refresh.disabled);

    expect(sectionTitles()).toEqual(before);
  });
});

describe('diagnostic panel Copy', () => {
  const writeText = vi.fn(async (_text: string) => {});
  let now = 0;

  beforeEach(() => {
    document.body.innerHTML = '';
    writeText.mockClear();
    now = new Date('2026-12-26T10:00:00Z').getTime();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    vi.stubGlobal('navigator', {userAgent: 'test', clipboard: {writeText}});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"counts":{"posts":1}}')),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('copies a reading just taken as it is', async () => {
    await showDiagnostic();
    button('Copy').click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain('Copied: ');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('takes an old reading again before it copies', async () => {
    // A report copied after a sync held the sections read at page load.
    await showDiagnostic();
    now += 60_000;
    const copy = button('Copy');
    copy.click();
    expect(copy.textContent).toBe('Reading…');
    expect(writeText).not.toHaveBeenCalled();
    await waitFor(() => writeText.mock.calls.length > 0);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(copy.textContent).toBe('Copied!');
    expect(sectionTitles()).toEqual(['System', 'Logs']);
  });

  it('asks for a second press when the reading outlasted the first', async () => {
    await showDiagnostic();
    now += 60_000;
    vi.mocked(fetch).mockImplementationOnce(async () => {
      now += 4000;
      return new Response('{"counts":{"posts":1}}');
    });
    const copy = button('Copy');
    copy.click();
    await waitFor(() => copy.textContent === 'Tap to copy');
    expect(writeText).not.toHaveBeenCalled();

    now += 30_000;
    copy.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

async function waitFor(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !cond(); i++) {
    await new Promise(r => setTimeout(r, 0));
  }
}
