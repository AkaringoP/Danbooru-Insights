// @vitest-environment jsdom
/**
 * The diagnostic panel's System section on a real IndexedDB
 * (fake-indexeddb): the "Old copy trace" line (T-806). The panel reads the
 * database raw, without Dexie (rule 13).
 */
import 'fake-indexeddb/auto';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {showDiagnostic} from '../src/dev/diagnostic';

const DB_NAME = 'DanbooruGrassDB';

/** A database at `version` holding `stores` (no indexes, no rows). */
function createDb(version: number, stores: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, version);
    req.onupgradeneeded = () => {
      for (const s of stores) req.result.createObjectStore(s, {keyPath: 'id'});
    };
    req.onsuccess = () => {
      req.result.close();
      resolve();
    };
    req.onerror = () => reject(req.error);
  });
}

function deleteDb(): Promise<void> {
  return new Promise(resolve => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

/** The value of a System line, as the panel renders "label: value". */
function line(label: string): string | undefined {
  const lines = Array.from(document.querySelectorAll('.di-diag-panel div'))
    .map(d => d.textContent ?? '')
    .filter(t => t.startsWith(`${label}:`));
  return lines
    .at(-1)
    ?.slice(label.length + 1)
    .trim();
}

describe('diagnostic panel: old copy trace', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(async () => {
    document.body.innerHTML = '';
    await deleteDb();
  });

  it('reads none for a database only this build has opened', async () => {
    await createDb(130, ['posts', 'uploads']);
    await showDiagnostic();
    expect(line('DB version')).toBe('130');
    expect(line('Old copy trace')).toBe('none');
  });

  it('names what an old copy left', async () => {
    await createDb(131, ['posts', 'uploads', 'bubble_data']);
    await showDiagnostic();
    expect(line('DB version')).toBe('131');
    expect(line('Old copy trace')).toBe(
      'version not a multiple of 10, bubble_data present — remove the older copy from the userscript manager',
    );
  });
});
