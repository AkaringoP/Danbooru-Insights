// @vitest-environment jsdom
/** What the diagnostic panel says of the set-up the script runs in. */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  libraryLine,
  requestLine,
  scriptManagerLines,
  sentWithLogin,
  storageKeyLines,
  viewerLine,
} from '../../src/dev/environment';

type Loose = Record<string, unknown>;

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.body.dataset.currentUserLevel;
});

describe('scriptManagerLines', () => {
  it('names the manager, its version and where it runs the script', () => {
    vi.stubGlobal('GM_info', {
      scriptHandler: 'Tampermonkey',
      version: '5.4.1',
      sandboxMode: 'js',
      script: {grant: ['none']},
      scriptMetaStr: '// ==UserScript== …',
    });
    expect(scriptManagerLines()).toEqual([
      ['Script manager', 'Tampermonkey 5.4.1'],
      ['Sandbox mode', 'js'],
      ['Granted', 'none'],
    ]);
  });

  it('reads Violentmonkey’s word for it, and GM.info without GM_info', () => {
    vi.stubGlobal('GM', {
      info: {
        scriptHandler: 'Violentmonkey',
        version: '2.31',
        injectInto: 'content',
      },
    });
    expect(scriptManagerLines()).toEqual([
      ['Script manager', 'Violentmonkey 2.31'],
      ['Inject into', 'content'],
    ]);
  });

  it('says so when the manager gives nothing', () => {
    expect(scriptManagerLines()).toEqual([
      ['Script manager', 'unknown (it gives no GM_info)'],
    ]);
  });
});

describe('libraryLine', () => {
  it('names what is missing', () => {
    expect(libraryLine()).toBe(
      'd3 MISSING, d3-cloud MISSING, cal-heatmap MISSING, Dexie MISSING',
    );
  });

  it('gives the versions of those that have one', () => {
    // Here the script's globals are the window's; a sandbox, where they are
    // not, is checked in a real Firefox (page-context.ts).
    vi.stubGlobal('d3', {version: '7.9.0', layout: {cloud: () => {}}});
    vi.stubGlobal(
      'Dexie',
      Object.assign(() => {}, {semVer: '4.4.7'}),
    );
    expect(libraryLine()).toBe(
      'd3 7.9.0, d3-cloud, cal-heatmap MISSING, Dexie 4.4.7',
    );
  });
});

describe('sentWithLogin', () => {
  it('reads the buckets Danbooru counted the request against', () => {
    const header = (limits: Loose) =>
      JSON.stringify({action: 'counts:posts', rate: 1, burst: 15, limits});
    expect(sentWithLogin(header({'users/7': 14, 'ip/1.2.3.0/24': 14}))).toBe(
      true,
    );
    expect(sentWithLogin(header({'ip/1.2.3.0/24': 14}))).toBe(false);
    expect(sentWithLogin(header({}))).toBeNull();
    expect(sentWithLogin(null)).toBeNull();
    expect(sentWithLogin('<html>')).toBeNull();
  });
});

describe('requestLine', () => {
  const answer = (limits: Loose, status = 200) =>
    vi.fn(
      async () =>
        new Response('{"counts":{"posts":1}}', {
          status,
          headers: {'x-rate-limit': JSON.stringify({limits})},
        }),
    );

  it('says a request went out with the login', async () => {
    document.body.dataset.currentUserLevel = '30';
    vi.stubGlobal('fetch', answer({'users/7': 14}));
    expect(await requestLine()).toMatch(
      /^HTTP 200 in \d+ ms, sent with the login$/,
    );
    expect(viewerLine()).toBe('logged in (level 30)');
  });

  it('flags a request sent without the login of a logged-in page', async () => {
    // What a sandbox's own fetch does (issue 83).
    document.body.dataset.currentUserLevel = '30';
    vi.stubGlobal('fetch', answer({'ip/1.2.3.0/24': 14}));
    expect(await requestLine()).toContain(
      'sent WITHOUT the login, though the page is logged in',
    );
  });

  it('is plain about a logged-out viewer', async () => {
    document.body.dataset.currentUserLevel = '0';
    vi.stubGlobal('fetch', answer({'ip/1.2.3.0/24': 14}));
    expect(await requestLine()).toContain('sent logged out');
    expect(viewerLine()).toBe('logged out');
  });

  it('gives the error of a request that could not be sent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('/counts/posts.json is not a valid URL.');
      }),
    );
    expect(await requestLine()).toBe(
      'FAILED (TypeError: /counts/posts.json is not a valid URL.)',
    );
  });
});

describe('storageKeyLines', () => {
  it('counts the keys of other users and does not name them', () => {
    const lines = storageKeyLines(
      [
        ['danbooru_grass_last_sync_42', '2026-12-26T10:00:00Z'],
        ['danbooru_grass_last_sync_1054326', '2026-12-01T10:00:00Z'],
        ['danbooru_grass_last_sync_366482', '2026-11-01T10:00:00Z'],
        ['di.nsfw_enabled', 'true'],
        ['di_post_metadata_v2_52664', '1'],
        ['di.grass.dec.42.uploads.2026', '310'],
        ['di.grass.dec.366482.uploads.2026', '12'],
        ['danbooru_grass_last_sync_2026', '2026-10-01T10:00:00Z'],
      ],
      ['42'],
    );
    expect(lines).toEqual([
      ['  danbooru_grass_last_sync_42', '2026-12-26T10:00:00Z'],
      ['  di.grass.dec.42.uploads.2026', '310'],
      ['  di.nsfw_enabled', 'true'],
      ['  danbooru_grass_last_sync_<id>', '3 other users'],
      ['  di_post_metadata_v2_<id>', '1 other user'],
      ['  di.grass.dec.<id>.uploads.<id>', '1 other user'],
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/1054326|366482|52664/);
  });
});
